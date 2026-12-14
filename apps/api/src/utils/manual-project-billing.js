const crypto = require('node:crypto');
const D = require('../finance/db');
const { BillingStatement, Client } = require('../models');
const { createManualBillingDocument } = require('./billing');
const { documentHash } = require('./quotation-response');

const types = [
  { id: 'custom_upgrade', label: 'Custom - Upgrade Existing Application', model: 'project' },
  { id: 'subscription_features', label: 'Subscription - Additional Features', model: 'subscription' }
];
const stageKey = 'milestone:manual_billing';

async function options() {
  const clients = await Client.findAll({
    attributes: ['id', 'clientName', 'clientEmail', 'isActive'],
    order: [['clientName', 'ASC'], ['id', 'ASC']],
    logging: false
  });
  return { clients, types: types.map(({ id, label }) => ({ id, label })) };
}

async function create(input, actor) {
  if (!actor?.id) D.fail('An authorized administrator is required.', 403);
  if (typeof input.clientId !== 'string' || !/^[a-f0-9]{64}$/.test(input.clientId)) D.fail('Choose a registered client.');
  if (typeof input.requestKey !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.requestKey)) D.fail('A unique billing request identifier is required.');
  const type = types.find(item => item.id === input.billingType);
  if (!type) D.fail('Choose a manual billing type.');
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
      title, currency, issuedOn, dueOn: input.dueOn, notes: input.notes, projectFeatures: input.projectFeatures,
      items: [{ description: type.label, quantity: 1, unitPrice: amount }]
    });
    const scope = document.projectFeatures ? { projectFeatures: document.projectFeatures } : {};
    const requestHash = documentHash({ billingType: type.id, title, currency, issuedOn, dueOn: document.dueOn, amount, notes: document.notes, ...scope });
    const existing = await BillingStatement.findOne({ where: { billingKey }, transaction, logging: false });
    if (existing) {
      const saved = await D.one('SELECT configuration FROM finance_projects WHERE id=:id', { id: existing.document.financeProjectId }, transaction);
      if (D.json(saved?.configuration)?.manualBillingRequestHash !== requestHash) D.fail('This billing request was already used for different details.', 409);
      return { statement: existing, projectId: existing.document.financeProjectId, created: false };
    }

    const deleted = await D.one(`
      SELECT id FROM finance_audits WHERE action='billing.deleted'
        AND JSON_UNQUOTE(JSON_EXTRACT(after_value, '$.billingKey'))=:billingKey LIMIT 1
    `, { billingKey }, transaction);
    if (deleted) D.fail('This manual bill was deleted. Start a new bill to create a new project.', 409);

    const projectId = D.id();
    const configuration = {
      title, currency, developmentFee: amount, independentAgreement: true, origin: 'manual_billing',
      manualBillingType: type.id, manualBillingTypeLabel: type.label, manualBillingRequestHash: requestHash, ...scope
    };
    await require('../finance/service').insert('finance_projects', {
      id: projectId, client_id: client.id, document_hash: documentHash(configuration), title, model: type.model,
      currency, contract_value: amount, status: 'approved', shares: JSON.stringify(require('../finance/engine').defaultShares),
      configuration: JSON.stringify(configuration)
    }, transaction);
    for (const owner of await require('../finance/service').owners(transaction)) {
      await D.run('INSERT INTO project_assignments (project_id,user_id) VALUES (:project,:user)', { project: projectId, user: owner.id }, transaction);
    }

    Object.assign(document, {
      clientId: client.id, financeProjectId: projectId, financeStageKey: stageKey, businessModel: type.model,
      billingKind: 'manual_project', billingType: type.id, billingTypeLabel: type.label
    });
    const statement = await BillingStatement.create({ clientId: client.id, period: document.period, billingKey, document }, { transaction, logging: false });
    await D.run('INSERT INTO finance_bill_project_links (billing_id,project_id,stage_key) VALUES (:bill,:project,:stage)', {
      bill: statement.id, project: projectId, stage: stageKey
    }, transaction);
    await require('./record-activity').recordBilling(statement, actor.id, 'billing.created', transaction, {
      title, billingType: type.id, stageKey, amount
    });
    return { statement, projectId, created: true };
  });
}

module.exports = { options, create, stageKey };
