const { createHash } = require('node:crypto');
const { QueryTypes } = require('sequelize');
const D = require('../finance/db');
const { BillingStatement } = require('../models');
const { serializeBill } = require('../utils/billing');
const { billingStatus } = require('../utils/billing-status');
const { recordBilling } = require('../utils/record-activity');

const version = '004_remove_selected_overdue_bills';
// Compare the full reference, due date, currency and amount without publishing statement details.
const expected = new Map([
  [1, 'fdb026aa92de8f5d3fc4460c48f90e3b3410267b285efd554f1f6d920a9b9a17'],
  [2, '7c5b4ff9fe55125c2e2dca9496bfd61b9abe0d71bf63060be9c0df563ca86a70'],
  [4, '15819482ca4dd73438629e3d84e95aa1a87ded6d6331e6bbc51151ea1c649ed1'],
  [5, '2661823f191ab35c2fb10094cf36338bfcaca4d1635ce0534ef02c6ab992ede6']
]);
const linkedTables = [
  'finance_bill_project_links', 'finance_billing_confirmations',
  'finance_billing_payment_details', 'finance_billing_receipt_adjustments',
  'finance_invoice_payments'
];
const stop = message => D.fail(message, 409);

async function removeSelectedBills() {
  return D.sequelize.transaction({ logging: false }, async transaction => {
    const [, applied] = await D.sequelize.query('INSERT IGNORE INTO finance_schema_migrations (version) VALUES (:version)', {
      replacements: { version }, transaction, type: QueryTypes.INSERT, logging: false
    });
    if (applied === 0) return 0;

    const ids = [...expected.keys()];
    const rows = await BillingStatement.findAll({
      where: { id: ids }, order: [['id', 'ASC']], transaction, lock: transaction.LOCK.UPDATE, logging: false
    });
    if (rows.length !== ids.length) stop('The four approved statements were not all present. No statements were deleted.');
    for (const row of rows) {
      const { reference } = serializeBill(row);
      const { dueOn, currency, amountDue, total, financeProjectId, financeAllocation } = row.document;
      const snapshot = [reference, dueOn, currency, Math.round(Number(amountDue ?? total) * 100)];
      const hash = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
      if (hash !== expected.get(row.id)) stop('A statement differs from the approved reference, due date, currency or amount. No statements were deleted.');
      if (!billingStatus(row).overdue || row.paidAt || row.paidBy || row.paymentDetails || financeProjectId || financeAllocation) {
        stop('A selected statement has payment or project history, or is no longer overdue. No statements were deleted.');
      }
    }

    for (const table of linkedTables) {
      const link = await D.one('SELECT billing_id FROM ' + table + ' WHERE billing_id IN (:ids) LIMIT 1', { ids }, transaction);
      if (link) stop('A selected statement has linked Finance records. No statements were deleted.');
    }

    const owner = await D.one("SELECT user_id FROM owner_profiles WHERE owner_key='alriza'", {}, transaction);
    if (!owner) stop('The Finance owner could not be identified for the audit record. No statements were deleted.');
    for (const row of rows) {
      await recordBilling(row, owner.user_id, 'billing.deleted', transaction, { source: 'owner_requested_production_cleanup' });
    }
    const deleted = await BillingStatement.destroy({ where: { id: ids }, transaction, logging: false });
    if (deleted !== expected.size) stop('Deletion count did not match the approved selection. No statements were deleted.');
    if (await BillingStatement.count({ where: { id: ids }, transaction, logging: false })) {
      stop('Verification found a selected statement still present. No statements were deleted.');
    }
    return deleted;
  });
}

if (require.main === module) {
  Promise.resolve().then(async () => {
    if (process.env.NODE_ENV !== 'production' || process.env.WORKSPACE_MODE !== 'live') {
      throw new Error('This cleanup only runs during live production deployment.');
    }
    const deleted = await removeSelectedBills();
    console.log(deleted ? 'Deleted and verified four approved overdue billing statements.' : 'Approved billing cleanup was already completed.');
  }).catch(error => {
    const message = error.statusCode === 409 ? error.message : 'The overdue billing cleanup failed. The deletion transaction was rolled back.';
    console.error('::error::' + message);
    process.exitCode = 1;
  }).finally(() => D.sequelize.close());
}

module.exports = { removeSelectedBills };
