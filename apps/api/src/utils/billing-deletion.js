const { sequelize } = require('../config/database');
const { BillingStatement } = require('../models');
const { recordBilling } = require('./record-activity');
const D = require('../finance/db');
const projects = require('./billing-project-deletion');

async function blockedBillingDeletionIds(rows, transaction) {
  const blocked = new Set(rows.filter(row => row.paidAt || row.paidBy || row.paymentDetails ||
    row.document?.financeAllocation || row.document?.financeReconciliation).map(row => row.id));
  const ids = rows.map(row => row.id).filter(id => !blocked.has(id));
  if (!ids.length) return blocked;
  const financeRecords = await D.rows(`
    SELECT billing_id FROM finance_invoice_payments WHERE billing_id IN (:ids)
    UNION SELECT billing_id FROM finance_billing_confirmations WHERE billing_id IN (:ids)
    UNION SELECT billing_id FROM finance_billing_payment_details WHERE billing_id IN (:ids)
    UNION SELECT billing_id FROM finance_billing_receipt_adjustments WHERE billing_id IN (:ids)
  `, { ids }, transaction);
  for (const record of financeRecords) blocked.add(record.billing_id);
  return blocked;
}

async function requireDeletableBills(rows, transaction) {
  if ((await blockedBillingDeletionIds(rows, transaction)).size) {
    throw fail(409, 'Billing statements with recorded payments or accounting history cannot be deleted.');
  }
}

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
function normalizeBillingDeletionIds(value) {
  if (!Array.isArray(value) || !value.length || value.length > 100 || value.some(id => !/^\d+$/.test(String(id)) || !Number.isSafeInteger(Number(id)) || Number(id) < 1)) throw fail(400, 'Select between 1 and 100 valid billing statements.');
  return [...new Set(value.map(Number))].sort((a, b) => a - b);
}
async function deleteBilling(ids, adminId, confirmed, remarks) {
  if (!adminId) throw fail(401, 'Please sign in again before deleting billing statements.');
  if (confirmed !== true) throw fail(400, 'Confirm deletion of the selected billing statements.');
  const selection = normalizeBillingDeletionIds(ids);
  const remark = remarks == null || remarks === '' ? '' : D.text(remarks, 'deletion remarks', 2000, false);

  const projectIds = await projects.linkedProjectIds(selection);
  return sequelize.transaction({ logging: false }, async transaction => {
    const linkedProjects = await projects.lockProjects(projectIds, transaction);
    const rows = await BillingStatement.findAll({
      where: { id: selection }, order: [['id', 'ASC']], transaction, lock: transaction.LOCK.UPDATE, logging: false
    });
    if (rows.length !== selection.length) throw fail(404, 'One or more billing statements are unavailable. Refresh the list.');
    await requireDeletableBills(rows, transaction);
    for (const row of rows) {
      await recordBilling(row, adminId, 'billing.deleted', transaction, {
        ...(row.document.billingKind === 'manual_project' ? { billingKey: row.billingKey } : {}),
        ...(remark ? { remarks: remark } : {})
      });
    }
    await BillingStatement.destroy({ where: { id: selection }, transaction, logging: false });
    const deletedProjectIds = [];
    for (const project of linkedProjects) {
      if (await projects.removeIfUnused(project, adminId, transaction)) deletedProjectIds.push(project.id);
    }
    const billsMessage = selection.length === 1 ? 'Billing statement deleted.' : `${selection.length} billing statements deleted.`;
    const projectMessage = deletedProjectIds.length === 1 ? ' Linked project deleted.'
      : deletedProjectIds.length > 1 ? ` ${deletedProjectIds.length} linked projects deleted.` : '';
    return { message: billsMessage + projectMessage, deletedIds: selection, deletedProjectIds };
  });
}

module.exports = { blockedBillingDeletionIds, normalizeBillingDeletionIds, deleteBilling };
