const D = require('../finance/db');
const { BillingStatement, Client } = require('../models');

const protectedTables = [
  'finance_bill_project_links', 'finance_project_receipts', 'finance_project_completions', 'finance_expenses',
  'finance_movements', 'finance_revenue', 'finance_distributions', 'finance_payments', 'finance_reserve_movements',
  'finance_distribution_stages', 'finance_journals'
];

async function linkedProjectIds(billIds) {
  const [links, bills] = await Promise.all([
    D.rows('SELECT project_id FROM finance_bill_project_links WHERE billing_id IN (:billIds)', { billIds }),
    BillingStatement.findAll({ where: { id: billIds }, attributes: ['document'], logging: false })
  ]);
  return [...new Set([...links.map(link => link.project_id), ...bills.map(bill => bill.document.financeProjectId)]
    .filter(id => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id)))];
}

async function lockProjects(ids, transaction) {
  if (!ids.length) return [];
  return D.rows(`
    SELECT id, client_id, quotation_id, manual_client_id, configuration, title, completed_on
    FROM finance_projects WHERE id IN (:ids) ORDER BY id FOR UPDATE
  `, { ids }, transaction);
}

async function removeIfUnused(project, actorId, transaction) {
  if (!project || project.quotation_id || project.manual_client_id || project.completed_on) return false;
  const configuration = D.json(project.configuration);
  if (configuration?.origin !== 'manual_billing' || !configuration.manualBillingType || configuration.contractFile) return false;

  const id = project.id;
  const protectedRecords = [
    ...protectedTables.map(table => `SELECT 1 FROM ${table} WHERE project_id=:id`),
    "SELECT 1 FROM billing_statements WHERE JSON_UNQUOTE(JSON_EXTRACT(document, '$.financeProjectId'))=:id",
    "SELECT 1 FROM quotations WHERE deleted_at IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(document, '$.existingProjectId'))=:id"
  ];
  if (await D.one(protectedRecords.join(' UNION ALL ') + ' LIMIT 1', { id }, transaction)) return false;

  const client = await Client.findByPk(project.client_id, {
    attributes: ['clientName'], paranoid: false, transaction, logging: false
  });
  for (const table of ['finance_project_billing_schedules', 'subscription_billing_deliveries', 'project_assignments']) {
    await D.run(`DELETE FROM ${table} WHERE project_id=:id`, { id }, transaction);
  }
  await D.run('DELETE FROM finance_projects WHERE id=:id', { id }, transaction);
  await D.audit({ id: actorId }, 'project.deleted', 'project', id, null, {
    title: project.title, clientName: client?.clientName || 'Client unavailable'
  }, 'Removed after its last unpaid billing statement was deleted.', transaction, id);
  return true;
}

async function removePreviouslyOrphanedProjects() {
  const candidates = await D.rows(`
    SELECT a.project_id AS projectId, a.actor_id AS actorId
    FROM finance_audits a
    JOIN (SELECT MAX(id) AS id FROM finance_audits
          WHERE entity_kind='billing' AND action='billing.deleted' AND project_id IS NOT NULL
          GROUP BY project_id) latest ON latest.id=a.id
    JOIN finance_projects project ON project.id=a.project_id
    WHERE JSON_UNQUOTE(JSON_EXTRACT(project.configuration, '$.origin'))='manual_billing'
    ORDER BY a.project_id
  `);
  let removed = 0;
  for (const candidate of candidates) {
    const deleted = await D.sequelize.transaction({ logging: false }, async transaction => {
      const [project] = await lockProjects([candidate.projectId], transaction);
      return removeIfUnused(project, candidate.actorId, transaction);
    });
    if (deleted) removed++;
  }
  return removed;
}

module.exports = { linkedProjectIds, lockProjects, removeIfUnused, removePreviouslyOrphanedProjects };
