const D = require('./db');
const activity = require('../utils/record-activity');
const { additionalFeatureOptions } = require('../../../web/src/utils/projectExtras.mjs');
const { defaultMilestones } = require('../../../web/src/utils/developmentTerms.mjs');

const labels = {
  title: 'Project name', clientId: 'Client', model: 'Solution type', systemId: 'Subscription system',
  mobileApp: 'Mobile application', currency: 'Currency', developmentFee: 'Setup / development fee',
  monthlyFee: 'Monthly fee', rushFee: 'Rush fee', additionalFeatures: 'Additional features',
  receivingAccountId: 'Receiving bank account', goLiveOn: 'Go-Live date', monthlyMethod: 'Monthly billing location', notes: 'Remarks',
  enabled: 'Automatic billing', firstSendOn: 'First send date', contractFile: 'Contract PDF'
};
const modelLabels = { project: 'Custom Development', solutions: 'Subscription-Based Solutions',
  subscription: 'Custom Subscription System', hybrid: 'Hybrid Solutions' };
const featureLabels = Object.fromEntries(additionalFeatureOptions);
const moneyFields = ['developmentFee', 'monthlyFee', 'rushFee'];
const money = (value, currency) => new Intl.NumberFormat('en-PH', { style: 'currency', currency }).format(Number(value));

function projectChanges(action, before, after, names) {
  const old = before.configuration ? { ...before.configuration, ...before } : before;
  const next = after.configuration ? { ...after.configuration, ...after } : after;
  const changes = [];
  const add = (field, label, previous, updated) => {
    if ((previous ?? '') !== (updated ?? '')) changes.push({ field, label, before: previous ?? '', after: updated ?? '' });
  };
  function display(key, snapshot) {
    const value = snapshot[key];
    if (moneyFields.includes(key)) return money(value || 0, snapshot.currency || next.currency || old.currency || 'PHP');
    if (key === 'clientId') return value ? names.clients.get(value) || 'Client unavailable' : '';
    if (key === 'receivingAccountId') return value ? names.accounts.get(value) || 'Bank account unavailable' : 'Company default';
    if (key === 'systemId') return value ? names.systems.get(value) || 'System unavailable' : '';
    if (key === 'model') return modelLabels[value] || value || '';
    if (key === 'mobileApp') return value === 'included' ? 'Included' : 'None';
    if (key === 'additionalFeatures') return featureLabels[value || 'none'] || value;
    if (key === 'monthlyMethod') return value === 'zeroone' ? 'ZeroOne Billing' : value === 'external' ? 'External billing' : '';
    if (key === 'enabled') return value ? 'On' : 'Off';
    return value ?? '';
  }

  if (action === 'project.billing_schedule_saved') {
    for (const key of ['enabled', 'firstSendOn']) add(key, labels[key], display(key, old), display(key, next));
  } else if (action === 'project.pos_rate_approved') {
    add('monthlyFee', labels.monthlyFee, display('monthlyFee', old), display('monthlyFee', next));
    add('effectiveOn', 'Effective date', '', next.effectiveOn);
    add('quotationReference', 'Quotation', '', next.quotationReference);
  } else if (action === 'project.billing_configuration') {
    for (const key of ['goLiveOn', 'monthlyMethod', 'monthlyFee']) add(key, labels[key], display(key, old), display(key, next));
  } else if (action === 'project.in_person_updated') {
    for (const key of Object.keys(labels)) {
      if (['enabled', 'firstSendOn', 'contractFile'].includes(key)) continue;
      add(key, labels[key], display(key, old), display(key, next));
    }
    for (const milestone of defaultMilestones()) {
      const percentage = snapshot => {
        const saved = snapshot.milestones?.find(item => item.id === milestone.id);
        return saved ? `${saved.percentage}%` : '';
      };
      add(milestone.id, milestone.name, percentage(old), percentage(next));
    }
    if (old.contractFile?.id !== next.contractFile?.id) {
      const previous = old.contractFile?.fileName || '', updated = next.contractFile?.fileName || '';
      add('contractFile', labels.contractFile, previous, updated && updated === previous ? `${updated} (replacement)` : updated);
    }
  } else return undefined;
  return changes;
}

async function history(id, page) {
  const project = await require('./workflow-projects').project(id);
  const result = await activity.list('project', id, page, [project]);
  const clientIds = [...new Set(result.entries.flatMap(row => [row.before.clientId, row.after.clientId]).filter(Boolean))];
  const [clients, systems, accounts] = await Promise.all([
    clientIds.length ? require('../models').Client.findAll({ where: { id: clientIds }, attributes: ['id', 'clientName'], paranoid: false, logging: false }) : [],
    require('../master-data/service').systems(),
    require('./db').rows('SELECT id,name FROM finance_accounts')
  ]);
  const names = { clients: new Map(clients.map(client => [client.id, client.clientName])),
    systems: new Map(systems.map(system => [system.id, system.name])),
    accounts: new Map(accounts.map(account => [account.id, account.name])) };
  return { ...result, entries: result.entries.map(row => activity.entry(row, (action, before, after) => (
    projectChanges(action, before, after, names)
  ), { accounts: names.accounts, projectCurrency: project.currency })) };
}

async function deletionHistory(requestedPage) {
  const pageSize = 10;
  const filter = `WHERE (a.action='project.deleted' AND a.entity_kind='project')
      OR (a.action='client.deleted' AND a.entity_kind='client'
        AND JSON_EXTRACT(a.after_value, '$.projectHistoryRecorded') IS NULL
        AND CAST(JSON_UNQUOTE(JSON_EXTRACT(a.after_value, '$.projectsRemoved')) AS UNSIGNED) > 0)`;
  return D.sequelize.transaction({ readOnly: true, logging: false }, async transaction => {
    const { count } = await D.one(`SELECT COUNT(*) AS count FROM finance_audits a ${filter}`, {}, transaction);
    const total = Number(count);
    const page = Math.min(Math.max(Number.parseInt(requestedPage, 10) || 1, 1), Math.max(Math.ceil(total / pageSize), 1));
    const rows = await D.rows(`
      SELECT CAST(a.id AS CHAR) AS id, a.created_at AS changedAt, a.action, a.after_value AS data,
        COALESCE(u.name, CONCAT('User #', a.actor_id)) AS changedBy, c.client_name AS legacyClientName
      FROM finance_audits a LEFT JOIN users u ON u.id=a.actor_id
      LEFT JOIN clients c ON a.action='client.deleted' AND c.id=a.entity_id
      ${filter}
      ORDER BY a.created_at DESC, a.id DESC LIMIT :pageSize OFFSET :offset
    `, { pageSize, offset: (page - 1) * pageSize }, transaction);
    const entries = rows.map(({ id, changedAt, changedBy, action, data, legacyClientName }) => {
      const snapshot = D.json(data);
      const legacy = action === 'client.deleted';
      return {
        id, changedAt, changedBy, label: legacy ? 'Projects removed with client' : 'Project deleted',
        details: legacy ? [
          { label: 'Client', value: legacyClientName || 'Client unavailable' },
          { label: 'Projects removed', value: snapshot.projectsRemoved }
        ] : [
          { label: 'Project', value: snapshot.title },
          { label: 'Client', value: snapshot.clientName }
        ]
      };
    });
    return { entries, page, pageSize, total };
  });
}

module.exports = { history, deletionHistory };
