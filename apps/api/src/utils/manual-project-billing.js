const crypto = require('node:crypto');
const D = require('../finance/db');
const { BillingStatement, Client } = require('../models');
const { createManualBillingDocument } = require('./billing');
const { documentHash } = require('./quotation-response');
const { quotationTypes } = require('../../../web/src/utils/quotationListStatus.mjs');

const types = [
  ...['project', 'solutions', 'subscription', 'hybrid'].map(model => ({
    id: `upgrade_${model}`, label: `${quotationTypes[model]} - Upgrade Existing`, model, requiresProject: true
  })),
  { id: 'manual', label: 'Manual Billing', model: 'project', requiresProject: false }
];
const legacyTypes = [
  { id: 'custom_upgrade', label: 'Custom - Upgrade Existing Application', model: 'project' },
  { id: 'subscription_features', label: 'Subscription - Additional Features', model: 'subscription' }
];
const stageKey = 'milestone:manual_billing';

function requireClientId(clientId) {
  if (typeof clientId !== 'string' || !/^[a-f0-9]{64}$/.test(clientId)) D.fail('Choose a registered client.');
}

async function options() {
  const clients = await Client.findAll({
    attributes: ['id', 'clientName', 'clientEmail', 'isActive'],
    order: [['clientName', 'ASC'], ['id', 'ASC']],
    logging: false
  });
  return { clients, types };
}

async function projects(clientId) {
  requireClientId(clientId);
  const rows = await D.rows(`
    SELECT p.id, p.title, p.model, p.currency
    FROM finance_projects p JOIN clients c ON c.id=p.client_id
    WHERE p.client_id=:clientId AND p.status<>'closed' AND c.is_active=1 AND c.deleted_at IS NULL
    ORDER BY p.title, p.id
  `, { clientId });
  const { group } = require('../finance/workflow-projects');
  return rows.map(row => ({ ...row, model: group(row.model) }));
}

async function upgradeProject(client, projectId, type, currency, transaction) {
  if (!client.isActive) D.fail('Choose an active project for this client.');
  const target = await D.one(`
    SELECT id, model, currency FROM finance_projects
    WHERE client_id=:clientId AND id=:projectId AND status<>'closed' FOR UPDATE
  `, { clientId: client.id, projectId }, transaction);
  if (!target || require('../finance/workflow-projects').group(target.model) !== type.model) {
    D.fail('Choose an active project for this client that matches the billing type.');
  }
  if (target.currency !== currency) D.fail('Use the selected project’s currency.');
  return target.id;
}

function requestVersion(document, billingType, projectId) {
  const { title, currency, issuedOn, dueOn, notes, projectFeatures } = document;
  const amount = D.money(D.cents(String(document.amountDue)));
  return documentHash({ billingType, title, currency, issuedOn, dueOn, amount, notes,
    ...(projectFeatures ? { projectFeatures } : {}), ...(projectId ? { projectId } : {}) });
}

async function create(input, actor) {
  if (!actor?.id) D.fail('An authorized administrator is required.', 403);
  requireClientId(input.clientId);
  if (typeof input.requestKey !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.requestKey)) D.fail('A unique billing request identifier is required.');
  const type = [...types, ...legacyTypes].find(item => item.id === input.billingType);
  if (!type) D.fail('Choose a manual billing type.');
  const requestedProjectId = input.projectId || '';
  if (type.requiresProject && (typeof requestedProjectId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestedProjectId))) {
    D.fail('Choose an existing project.');
  }
  if (!type.requiresProject && requestedProjectId) D.fail('Choose an upgrade billing type to bill an existing project.');
  const targetId = requestedProjectId.toLowerCase();
  const title = D.text(input.title, 'project title', 180);
  const currency = D.currency(input.currency);
  const issuedOn = require('../finance/entry-controls').actualDate(input.issuedOn);
  const amount = D.money(D.cents(input.amount));
  const billingKey = crypto.createHash('sha256').update('MANUAL-PROJECT-BILL:' + input.clientId + ':' + input.requestKey.toLowerCase()).digest('hex');

  return D.sequelize.transaction({ logging: false }, async transaction => {
    const client = await Client.findByPk(input.clientId, { transaction, lock: transaction.LOCK.UPDATE, logging: false });
    if (!client) D.fail('Choose a registered client.');
    const document = createManualBillingDocument({
      clientName: client.clientName, clientEmail: client.clientEmail || '', clientAddress: client.clientAddress || '',
      title, currency, issuedOn, dueOn: input.dueOn, notes: input.notes, projectFeatures: input.projectFeatures, featurePricing: input.featurePricing,
      items: [{ description: type.label, quantity: 1, unitPrice: amount }]
    });
    const requestHash = requestVersion(document, type.id, targetId);
    const existing = await BillingStatement.findOne({ where: { billingKey }, transaction, logging: false });
    if (existing) {
      const saved = existing.document;
      const projectId = saved.financeProjectId;
      const upgrade = saved.financeStageKey?.startsWith('upgrade:') || false;
      if (requestVersion(saved, saved.billingType, upgrade ? projectId : '') !== requestHash) {
        D.fail('This billing request was already used for different details.', 409);
      }
      return { statement: existing, projectId, created: false, upgrade };
    }

    const deleted = await D.one(`
      SELECT id FROM finance_audits WHERE action='billing.deleted'
        AND JSON_UNQUOTE(JSON_EXTRACT(after_value, '$.billingKey'))=:billingKey LIMIT 1
    `, { billingKey }, transaction);
    if (deleted) D.fail('This manual bill was deleted. Start a new bill.', 409);

    const projectId = targetId ? await upgradeProject(client, targetId, type, currency, transaction) : D.id();
    const billStage = targetId ? `upgrade:${billingKey}` : stageKey;
    if (!targetId) {
      const configuration = {
        title, currency, developmentFee: amount, independentAgreement: true, origin: 'manual_billing',
        manualBillingType: type.id, manualBillingTypeLabel: type.label,
        ...(document.projectFeatures ? { projectFeatures: document.projectFeatures } : {})
      };
      await require('../finance/service').insert('finance_projects', {
        id: projectId, client_id: client.id, document_hash: documentHash(configuration), title, model: type.model,
        currency, contract_value: amount, status: 'approved', shares: JSON.stringify(require('../finance/engine').defaultShares),
        configuration: JSON.stringify(configuration)
      }, transaction);
      for (const owner of await require('../finance/service').owners(transaction)) {
        await D.run('INSERT INTO project_assignments (project_id,user_id) VALUES (:project,:user)', { project: projectId, user: owner.id }, transaction);
      }
    }

    Object.assign(document, {
      clientId: client.id, financeProjectId: projectId, financeStageKey: billStage, businessModel: type.model,
      billingKind: 'manual_project', billingType: type.id, billingTypeLabel: type.label
    });
    const statement = await BillingStatement.create({ clientId: client.id, period: document.period, billingKey, document }, { transaction, logging: false });
    await D.run('INSERT INTO finance_bill_project_links (billing_id,project_id,stage_key) VALUES (:bill,:project,:stage)', {
      bill: statement.id, project: projectId, stage: billStage
    }, transaction);
    await require('./record-activity').recordBilling(statement, actor.id, 'billing.created', transaction, {
      title, billingType: type.id, stageKey: billStage, amount
    });
    return { statement, projectId, created: true, upgrade: Boolean(targetId) };
  });
}

module.exports = { options, projects, create, stageKey };
