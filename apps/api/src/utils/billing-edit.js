const D = require('../finance/db');
const { BillingStatement } = require('../models');
const { createManualBillingDocument, serializeBill } = require('./billing');
const { blockedBillingDeletionIds } = require('./billing-deletion');
const { documentHash } = require('./quotation-response');
const { recordBilling } = require('./record-activity');

function editVersion(row) {
  // A form opened before delivery must be reviewed again after the email goes out.
  return documentHash([row.document, row.emailSentAt ? new Date(row.emailSentAt).toISOString() : null, row.emailSentTo || null]);
}

function editOptions(row, blocked) {
  const canEdit = !blocked;
  const { kind, billingKind, financeProjectId, financeStageKey } = row.document;
  const standalone = !row.quotationId && !row.billingKey && !financeProjectId && !financeStageKey &&
    (!billingKind || billingKind === 'manual');
  const manual = billingKind === 'manual_project' && !row.quotationId;
  const ownProject = manual && financeProjectId && financeStageKey === require('./manual-project-billing').stageKey;
  const upgrade = manual && financeStageKey?.startsWith('upgrade:');
  return {
    canEdit, editVersion: editVersion(row),
    canEditAmount: Boolean(canEdit && kind === 'manual' && (standalone || upgrade || ownProject)),
    canEditCurrency: Boolean(canEdit && kind === 'manual' && (standalone || ownProject)),
    canEditPeriod: Boolean(canEdit && (standalone || manual)),
    updatesManualProject: Boolean(ownProject)
  };
}

const fields = ['title', 'issuedOn', 'dueOn', 'notes', 'amount', 'clientName', 'clientCompany', 'clientAddress',
  'clientEmail', 'period', 'currency', 'items', 'projectFeatures', 'taxRate', 'taxTreatment',
  'advancePayment', 'deductionNote', 'paymentInstructions'];

function revisedDocument(row, input, options) {
  const previous = row.document;
  const { version, amount, ...patch } = input;
  if (amount !== undefined) {
    if (!options.canEditAmount || patch.items || previous.items.length !== 1 || Number(previous.items[0].quantity) !== 1)
      D.fail('Edit the individual billing items instead.', 409);
    patch.items = [{ ...previous.items[0], unitPrice: D.money(D.cents(amount)) }];
  }
  if (!options.canEditCurrency && Object.hasOwn(patch, 'currency')) D.fail('The currency comes from the linked agreement.', 409);
  if (!options.canEditPeriod && Object.hasOwn(patch, 'period')) D.fail('The billing month comes from the linked agreement.', 409);
  if (patch.currency !== undefined && patch.currency !== previous.currency && patch.paymentInstructions === undefined)
    patch.paymentInstructions = '';
  if (patch.clientEmail && (typeof patch.clientEmail !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.clientEmail.trim()))) D.fail('Enter a valid billing email.');
  if (['period', 'currency', 'taxTreatment'].some(key => Object.hasOwn(patch, key) && !patch[key])) D.fail('Choose a billing month and currency.');
  if (patch.items && (!Array.isArray(patch.items) || patch.items.some(item => !item || item.unitPrice === '' || item.unitPrice == null)))
    D.fail('Enter a price for each item.');
  if (!options.canEditAmount && patch.items && (patch.items.length !== previous.items.length ||
    patch.items.some((item, i) => Number(item.quantity) !== Number(previous.items[i].quantity) ||
      Number(item.unitPrice) !== Number(previous.items[i].unitPrice)))) D.fail('Keep the prices and quantities from the agreement.', 409);
  const normalized = createManualBillingDocument({ ...previous, ...patch });
  const document = { ...previous };
  for (const field of Object.keys(patch)) document[field] = normalized[field] ?? [];
  if (!options.canEditAmount && patch.items) {
    document.items = previous.items.map((item, i) => ({ ...item, description: normalized.items[i].description }));
  }
  if (['items', 'taxRate', 'taxTreatment', 'advancePayment'].some(field => Object.hasOwn(patch, field))) {
    if (!options.canEditAmount && (normalized.total !== previous.total || normalized.amountDue !== (previous.amountDue ?? previous.total)
      || normalized.taxRate !== Number(previous.taxRate || 0) || normalized.taxTreatment !== (previous.taxTreatment || 'non_vat')))
      D.fail('Keep the agreed total, tax and amount due for this linked bill.', 409);
    for (const key of ['subtotal', 'tax', 'total', 'amountDue']) document[key] = normalized[key];
    if (options.updatesManualProject && document.agreedCharge != null) document.agreedCharge = document.amountDue;
  }
  return document;
}

function historyValue(doc, field) {
  if (field === 'amount') return Number(doc.items[0].amount ?? doc.items[0].unitPrice);
  if (field === 'items') return doc.items.map(i => `${i.description} — ${i.quantity} × ${doc.currency} ${Number(i.unitPrice).toFixed(2)}`).join('\n');
  if (field === 'projectFeatures') return (doc.projectFeatures || []).map(f =>
    [f.category, f.title, doc.featurePricing && doc.currency + ' ' + Number(f.price).toFixed(2), ...(f.subFeatures || []), f.description].filter(Boolean).join('\n')).join('\n\n');
  return doc[field] ?? '';
}

async function syncManualProject(row, document, project, transaction, preview) {
  const config = D.json(project?.configuration);
  if (config?.origin !== 'manual_billing' || project.client_id !== row.clientId || project.quotation_id || project.completed_on)
    D.fail('The linked project is no longer an editable manual project.', 409);
  D.currency(document.currency);
  D.text(document.title, 'project title', 180);
  const charge = document.amountDue ?? document.total;
  if (charge <= 0) D.fail('The manual project must have a positive balance.');
  const id = project.id;
  if (document.currency !== row.document.currency || charge !== (row.document.amountDue ?? row.document.total)) {
    const linked = await D.one(`SELECT 1 FROM finance_bill_project_links WHERE project_id=:id AND billing_id<>:bill
      UNION ALL SELECT 1 FROM finance_project_receipts WHERE project_id=:id
      UNION ALL SELECT 1 FROM finance_movements WHERE project_id=:id
      UNION ALL SELECT 1 FROM finance_distributions WHERE project_id=:id
      UNION ALL SELECT 1 FROM finance_revenue WHERE project_id=:id
      UNION ALL SELECT 1 FROM finance_journals WHERE project_id=:id
      UNION ALL SELECT 1 FROM finance_expenses WHERE project_id=:id LIMIT 1`, { id, bill: row.id }, transaction);
    if (linked) D.fail('Other bills or financial activity prevent changing the project balance or currency.', 409);
  }
  if (preview) return;
  Object.assign(config, { title: document.title, currency: document.currency, developmentFee: D.money(D.cents(String(charge))),
    projectFeatures: document.projectFeatures || [] });
  await D.run(`UPDATE finance_projects SET title=:title, currency=:currency, contract_value=:charge,
    configuration=:config, document_hash=:hash WHERE id=:id`, { id, title: config.title, currency: config.currency,
    charge, config: JSON.stringify(config), hash: documentHash(config) }, transaction);
}

async function edit(id, input, actorId, { preview = false } = {}) {
  if (!/^\d+$/.test(id)) D.fail('Choose a saved billing statement.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) D.fail('Enter valid billing details.');
  if (Object.keys(input).some(field => field !== 'version' && !fields.includes(field))) D.fail('This billing field cannot be edited.');
  const projects = require('./billing-project-deletion');
  const ids = await projects.linkedProjectIds([Number(id)]);
  return D.sequelize.transaction({ logging: false }, async transaction => {
    const linked = await projects.lockProjects(ids, transaction);
    const row = await BillingStatement.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE, logging: false });
    if (!row) D.fail('Billing statement not found.', 404);
    const blocked = await blockedBillingDeletionIds([row], transaction);
    const options = editOptions(row, blocked.has(row.id));
    if (!options.canEdit) D.fail('This bill has recorded payments or accounting history and cannot be edited.', 409);
    if (input.version !== options.editVersion) D.fail('This bill has changed. Refresh Billing and try again.', 409);
    const previous = row.document;
    const document = revisedDocument(row, input, options);
    const changes = fields.filter(field => Object.hasOwn(input, field) || (field === 'paymentInstructions' && previous.currency !== document.currency))
      .map(field => ({ field, before: historyValue(previous, field), after: historyValue(document, field) }))
      .filter(change => change.before !== change.after);
    if (options.updatesManualProject && changes.some(c => ['title','currency','items','amount','projectFeatures','advancePayment','taxRate'].includes(c.field))) {
      await syncManualProject(row, document, linked.find(p => p.id === previous.financeProjectId), transaction, preview);
    }
    if (preview) return serializeBill({ ...row.get({ plain: true }), document, period: document.period });
    if (changes.length) {
      await row.update({ document, period: document.period }, { transaction, logging: false });
      await recordBilling(row, actorId, 'billing.updated', transaction, {
        title: document.title, amount: document.amountDue ?? document.total, changes,
        afterSending: Boolean(row.emailSentAt || row.emailSentTo)
      });
    }
    return { statement: { ...serializeBill(row), ...editOptions(row, false) }, message: 'Billing statement updated.' };
  });
}

module.exports = { editOptions, editVersion, edit };
