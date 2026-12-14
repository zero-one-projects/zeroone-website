const { Op, ForeignKeyConstraintError } = require('sequelize');
const D = require('../finance/db');
const { BillingStatement, Client } = require('../models');
const { roles } = require('../middleware/auth');
const { blockedBillingDeletionIds } = require('./billing-deletion');
const { recordBilling } = require('./record-activity');

const canDeleteClient = actor => actor?.role === roles.SUPERADMIN || actor?.ownerKey === 'alriza';

async function removeClient(id, actor) {
  if (!canDeleteClient(actor)) D.fail('Client deletion requires owner or superadmin access.', 403);
  if (!/^[a-f0-9]{64}$/.test(id)) D.fail('Client record not found.', 404);

  try {
    return await D.sequelize.transaction({ logging: false }, async transaction => {
      const client = await Client.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE, logging: false });
      if (!client) D.fail('Client record not found.', 404);
      const projects = await D.rows(`
        SELECT id, title, quotation_id, configuration FROM finance_projects WHERE client_id=:id ORDER BY id FOR UPDATE
      `, { id }, transaction);

      if (client.registration?.signedOn || client.registration?.contractFileId ||
          projects.some(project => project.quotation_id || D.json(project.configuration)?.contractFile)) {
        D.fail('This client has a linked agreement and cannot be deleted.', 409);
      }

      const ids = projects.map(project => project.id);
      const links = ids.length ? await D.rows(
        'SELECT billing_id FROM finance_bill_project_links WHERE project_id IN (:ids)', { ids }, transaction
      ) : [];
      const bills = await BillingStatement.findAll({
        where: { [Op.or]: [{ clientId: id }, { id: links.map(link => link.billing_id) }] },
        order: [['id', 'ASC']], transaction, lock: transaction.LOCK.UPDATE, logging: false
      });
      const billIds = bills.map(bill => bill.id);
      const otherClient = billIds.length && await D.one(`
        SELECT link.billing_id FROM finance_bill_project_links link
        JOIN finance_projects project ON project.id=link.project_id
        WHERE link.billing_id IN (:billIds) AND NOT (project.client_id <=> :id) LIMIT 1
      `, { billIds, id }, transaction);
      if (otherClient || bills.some(bill => bill.clientId && bill.clientId !== id)) {
        D.fail('A linked bill belongs to another client. Review the billing links before deleting this client.', 409);
      }

      if ((await blockedBillingDeletionIds(bills, transaction)).size ||
          await D.one('SELECT source_id FROM finance_client_links WHERE client_id=:id LIMIT 1', { id }, transaction) ||
          (ids.length && await D.one('SELECT id FROM finance_journals WHERE project_id IN (:ids) LIMIT 1', { ids }, transaction))) {
        D.fail('This client has protected financial history and cannot be deleted.', 409);
      }

      for (const bill of bills) {
        const details = bill.document.billingKind === 'manual_project' ? { billingKey: bill.billingKey } : {};
        await recordBilling(bill, actor.sub, 'billing.deleted', transaction, details);
      }
      if (billIds.length) await BillingStatement.destroy({ where: { id: billIds }, transaction, logging: false });

      if (ids.length) {
        for (const table of ['finance_project_billing_schedules', 'subscription_billing_deliveries', 'project_assignments']) {
          await D.run(`DELETE FROM ${table} WHERE project_id IN (:ids)`, { ids }, transaction);
        }
        for (const project of projects) {
          await D.audit({ id: actor.sub }, 'project.deleted', 'project', project.id, null, {
            title: project.title, clientName: client.clientName
          }, 'Project removed with its client record.', transaction, project.id);
        }
        await D.run('DELETE FROM finance_projects WHERE id IN (:ids)', { ids }, transaction);
      }

      await D.audit({ id: actor.sub }, 'client.deleted', 'client', id, null, {
        clientId: id, billsRemoved: bills.length, projectsRemoved: ids.length, projectHistoryRecorded: true
      }, 'Client deleted with linked unpaid bills and unposted projects.', transaction);
      await client.destroy({ transaction, logging: false });
      return { message: 'Client deleted.' };
    });
  } catch (error) {
    if (error instanceof ForeignKeyConstraintError) {
      D.fail('This client has linked financial or project records that must be retained.', 409);
    }
    throw error;
  }
}

module.exports = { canDeleteClient, removeClient };
