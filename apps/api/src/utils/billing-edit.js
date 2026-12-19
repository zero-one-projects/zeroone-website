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
  const { kind, billingKind, financeProjectId, financeStageKey, items } = row.document;
  const standalone = !row.quotationId && !row.billingKey && !financeProjectId && !financeStageKey &&
    (!billingKind || billingKind === 'manual');
  const upgrade = billingKind === 'manual_project' && financeStageKey?.startsWith('upgrade:');
  return {
    canEdit,
    editVersion: editVersion(row),
    canEditAmount: Boolean(canEdit && kind === 'manual' && items?.length === 1 && Number(items[0].quantity) === 1 && (standalone || upgrade))
  };
}

async function edit(id, input, actorId) {
  if (!/^\d+$/.test(id)) D.fail('Choose a saved billing statement.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) D.fail('Enter valid billing details.');
  const fields = ['title', 'issuedOn', 'dueOn', 'notes', 'amount'];
  if (Object.keys(input).some(field => field !== 'version' && !fields.includes(field))) D.fail('This billing field cannot be edited.');

  return D.sequelize.transaction({ logging: false }, async transaction => {
    const row = await BillingStatement.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE, logging: false });
    if (!row) D.fail('Billing statement not found.', 404);
    const blocked = await blockedBillingDeletionIds([row], transaction);
    const options = editOptions(row, blocked.has(row.id));
    if (!options.canEdit) D.fail('This bill has recorded payments or accounting history and cannot be edited.', 409);
    if (input.version !== options.editVersion) D.fail('This bill has changed. Refresh Billing and try again.', 409);

    const previous = row.document;
    const document = { ...previous };
    if (Object.hasOwn(input, 'title')) document.title = D.text(input.title, 'billing title', 240);
    if (Object.hasOwn(input, 'notes')) document.notes = D.text(input.notes, 'billing notes', 5000, false);
    if (Object.hasOwn(input, 'issuedOn')) document.issuedOn = D.date(input.issuedOn);
    if (Object.hasOwn(input, 'dueOn')) document.dueOn = D.date(input.dueOn);
    if (document.dueOn < document.issuedOn) D.fail('The due date cannot be before the issue date.');

    if (Object.hasOwn(input, 'amount')) {
      if (!options.canEditAmount) D.fail('The amount comes from the linked project or agreement and cannot be edited here.', 409);
      const [item] = previous.items;
      const amount = D.cents(input.amount);
      const { items, subtotal, tax, total, amountDue } = createManualBillingDocument({
        ...document, items: [{ ...item, quantity: 1, unitPrice: D.money(amount) }]
      });
      Object.assign(document, { items: [{ ...item, ...items[0] }], subtotal, tax, total, amountDue });
    }
    const value = (doc, field) => field === 'amount'
      ? Number(doc.items[0].amount ?? doc.items[0].unitPrice) : doc[field] ?? '';
    const changes = fields.filter(field => Object.hasOwn(input, field))
      .map(field => ({ field, before: value(previous, field), after: value(document, field) }))
      .filter(change => change.before !== change.after);
    if (changes.length) {
      await row.update({ document }, { transaction, logging: false });
      await recordBilling(row, actorId, 'billing.updated', transaction, {
        title: document.title, amount: document.amountDue ?? document.total, changes,
        afterSending: Boolean(row.emailSentAt || row.emailSentTo)
      });
    }
    return { statement: { ...serializeBill(row), ...editOptions(row, false) }, message: 'Billing statement updated.' };
  });
}

module.exports = { editOptions, editVersion, edit };
