const D = require('../finance/db');
const { quotationTypes, quotationTypeKey } = require('../../../web/src/utils/quotationListStatus.mjs');

async function list(kind, id, requestedPage, projects = []) {
  const pageSize = 5;
  const values = { kind, id };
  const projectIds = projects.map(project => project.id);
  const quoteProjects = new Map(projects.flatMap(project => Object.entries(project.quotationPaymentVersions || {})
    .map(([quoteId, version]) => [quoteId, { version, title: project.title }])));
  const direct = '(a.entity_kind=:kind AND a.entity_id=:id)';
  const scopes = [direct];
  if (kind === 'project') scopes.push('a.project_id=:id');
  if (kind === 'client') {
    scopes.push("((a.entity_kind IN ('quotation', 'billing') OR a.action='link_client') AND JSON_UNQUOTE(JSON_EXTRACT(a.after_value, '$.clientId'))=:id)");
    scopes.push("(a.entity_kind='billing' AND a.action='billing.sent' AND EXISTS (SELECT 1 FROM billing_statements b WHERE CAST(b.id AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_bin=a.entity_id AND b.client_id=:id))");
    if (projectIds.length) {
      values.projectIds = projectIds;
      scopes.push(`(a.project_id IN (:projectIds) AND (a.entity_kind='billing' OR a.action IN
        ('project.in_person_created', 'project.in_person_updated', 'project.billing_configuration', 'project.billing_schedule_saved',
         'project.pos_rate_approved', 'project.payment_confirmed', 'project.auto_link', 'project.link', 'project.billing_created')
        OR (a.action='cash.record' AND JSON_UNQUOTE(JSON_EXTRACT(a.after_value, '$.kind')) IN ('verified_collection','invoice_collection'))))`);
    }
  }
  if (kind !== 'quotation' && quoteProjects.size) {
    values.quoteIds = [...quoteProjects.keys()];
    scopes.push("(a.entity_kind='quotation' AND a.entity_id IN (:quoteIds))");
  }
  const audits = `SELECT CAST(a.id AS CHAR) AS id, a.created_at AS changedAt, COALESCE(u.name, CONCAT('User #', a.actor_id)) AS changedBy,
    a.action, a.before_value AS prior, a.after_value AS data, a.id AS sortId
    FROM finance_audits a LEFT JOIN users u ON u.id=a.actor_id
    WHERE (${scopes.join(' OR ')})`;
  const versions = [...quoteProjects].map(([quoteId, { version }], index) => {
    values[`quote${index}`] = Number(quoteId);
    values[`version${index}`] = version;
    return `(p.quotation_id=:quote${index} AND p.document_hash=:version${index})`;
  });
  const paymentFilter = kind === 'quotation' ? 'p.quotation_id=:id' : versions.join(' OR ');
  const payments = paymentFilter ? ` UNION ALL
    SELECT p.id, p.verified_at, JSON_UNQUOTE(JSON_EXTRACT(p.verified_by, '$.name')), 'quotation.payment_verified',
    NULL, JSON_OBJECT('quotationId', p.quotation_id, 'quotationCreatedAt', q.created_at, 'amount', p.amount,
      'currency', p.currency, 'paymentDate', p.payment_date, 'reference', p.reference_number, 'projectTitle', JSON_UNQUOTE(JSON_EXTRACT(q.document, '$.title'))), 0
    FROM quotation_payments p JOIN quotations q ON q.id=p.quotation_id
    WHERE p.status='paid' AND (${paymentFilter})` : '';
  const historicalQuotations = kind === 'client' ? ` UNION ALL
    SELECT CONCAT('quotation:', q.id), q.created_at, 'Creator unavailable', 'quotation.created', NULL,
      JSON_OBJECT('quotationId', q.id, 'quotationCreatedAt', q.created_at, 'title', JSON_UNQUOTE(JSON_EXTRACT(q.document, '$.title')),
        'quoteType', JSON_UNQUOTE(JSON_EXTRACT(q.document, '$.quoteType'))), q.id
    FROM quotations q
    WHERE JSON_UNQUOTE(JSON_EXTRACT(q.document, '$.existingClientId'))=:id
      AND NOT EXISTS (SELECT 1 FROM finance_audits a WHERE a.action='quotation.created' AND JSON_UNQUOTE(JSON_EXTRACT(a.after_value, '$.quotationId'))=CAST(q.id AS CHAR))` : '';
  const linkedQuotes = kind === 'quotation' ? 'q.id=:id' : [
    ...(kind === 'client' ? ["JSON_UNQUOTE(JSON_EXTRACT(q.document, '$.existingClientId'))=:id"] : []),
    ...(kind !== 'quotation' && quoteProjects.size ? ['q.id IN (:quoteIds)'] : [])
  ].join(' OR ');
  const signedAt = "JSON_UNQUOTE(JSON_EXTRACT(c.signature, '$.signedAt'))";
  const signedContracts = linkedQuotes ? ` UNION ALL
    SELECT CONCAT('signature:', c.id), CAST(REPLACE(LEFT(${signedAt}, 23), 'T', ' ') AS DATETIME(3)),
      JSON_UNQUOTE(JSON_EXTRACT(c.signature, '$.signerName')), 'quotation.client_signed', NULL,
      JSON_OBJECT('quotationId', q.id, 'quotationCreatedAt', q.created_at, 'title', JSON_UNQUOTE(JSON_EXTRACT(c.document, '$.title'))), 0
    FROM quotation_contracts c JOIN quotations q ON q.id=c.quotation_id
    WHERE (${linkedQuotes}) AND JSON_TYPE(JSON_EXTRACT(c.signature, '$.signedAt'))='STRING'` : '';
  const proofs = linkedQuotes ? ` UNION ALL
    SELECT CONCAT('proof:', p.id), p.created_at, COALESCE(JSON_UNQUOTE(JSON_EXTRACT(p.snapshot, '$.clientName')), JSON_UNQUOTE(JSON_EXTRACT(p.snapshot, '$.document.clientName')), p.client_email),
      'quotation.proof_submitted', NULL,
      JSON_OBJECT('quotationId', q.id, 'quotationCreatedAt', q.created_at, 'fileName', p.file_name,
        'reference', p.transaction_reference, 'payment_date', p.paid_on), 0
    FROM quotation_payment_proofs p JOIN quotations q ON q.id=p.quotation_id
    WHERE (${linkedQuotes})` : '';
  const historicalBilling = kind === 'client' ? ` UNION ALL
    SELECT CONCAT('billing-sent:', b.id), b.email_sent_at, 'Sender unavailable', 'billing.sent', NULL,
      JSON_OBJECT('billingReference', CONCAT('BILL-', DATE_FORMAT(DATE_ADD(b.created_at, INTERVAL 8 HOUR), '%Y-Z01-%Y%m%d-'), b.id),
        'title', JSON_UNQUOTE(JSON_EXTRACT(b.document, '$.title')), 'recipient', b.email_sent_to), b.id
    FROM billing_statements b
    WHERE b.client_id=:id AND b.email_sent_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM finance_audits a
        WHERE a.entity_kind='billing' AND a.action='billing.sent' AND a.entity_id=CAST(b.id AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_bin)` : '';
  const source = `(${audits}${payments}${historicalQuotations}${signedContracts}${proofs}${historicalBilling}) AS activity`;
  const { count } = await D.one(`SELECT COUNT(*) AS count FROM ${source}`, values);
  const total = Number(count);
  const page = Math.min(Math.max(Number.parseInt(requestedPage, 10) || 1, 1), Math.max(Math.ceil(total / pageSize), 1));
  const rows = await D.rows(`SELECT * FROM ${source} ORDER BY changedAt DESC, sortId DESC, id DESC LIMIT :pageSize OFFSET :offset`,
    { ...values, pageSize, offset: (page - 1) * pageSize });
  const entries = rows.map(row => {
    const after = D.json(row.data) || {};
    const isPayment = row.action === 'quotation.payment_verified';
    if (isPayment) after.projectTitle = quoteProjects.get(String(after.quotationId))?.title || after.projectTitle;
    return { id: row.action === 'quotation.created' ? `quotation:${after.quotationId}` : String(row.id).startsWith('billing-sent:') ? row.id : row.sortId || row.id,
      changedAt: row.changedAt, changedBy: row.changedBy || (isPayment ? 'Payment verifier' : 'Client'),
      action: row.action, before: D.json(row.prior) || {}, after };
  });
  return { entries, page, pageSize, total };
}

function entry({ id, changedAt, changedBy, action, before, after }, changes, { accounts, projectCurrency } = {}) {
  const record = { id, changedAt, changedBy };
  if (action === 'quotation.created' || action === 'quotation.payment_verified') {
    const year = new Date(after.quotationCreatedAt).getUTCFullYear();
    const reference = `ZO-${year}-${String(after.quotationId).padStart(5, '0')}`;
    if (action === 'quotation.created') return { ...record, type: 'quotation_created', details: [
      { label: 'Quotation', value: reference, quotationId: after.quotationId },
      { label: 'Project', value: after.title },
      { label: 'Quotation type', value: quotationTypes[quotationTypeKey(after)] }
    ] };
    return { ...record, type: 'payment_verified', details: [
      { label: 'Amount received', value: new Intl.NumberFormat('en-PH', { style: 'currency', currency: after.currency }).format(Number(after.amount)) },
      { label: 'Project', value: after.projectTitle },
      { label: 'Quotation', value: reference, quotationId: after.quotationId },
      { label: 'Payment date', value: after.paymentDate },
      { label: 'Payment reference', value: after.reference }
    ] };
  }
  if (action.endsWith('.work_note')) return { ...record, type: 'work_note', note: after.note };
  if (action === 'billing.updated' && after.changes?.length) {
    const labels = { title: 'Billing title', issuedOn: 'Issue date', dueOn: 'Due date', notes: 'Notes', amount: 'Charge amount',
      clientName: 'Client', clientCompany: 'Company', clientEmail: 'Billing email', clientAddress: 'Address',
      period: 'Billing month', currency: 'Currency', items: 'Line items', projectFeatures: 'Scope and features',
      taxRate: 'VAT rate (%)', taxTreatment: 'Tax treatment', advancePayment: 'Deduction', deductionNote: 'Deduction details',
      paymentInstructions: 'Payment instructions' };
    return { ...record, type: 'field_changes',
      label: `${after.billingReference} edited${after.afterSending ? ' after sending' : ''}`,
      changes: after.changes.map(({ field, before, after: next }) => {
        const display = value => field === 'amount' ? formatAmount(value, after.currency) : value;
        return { field, label: labels[field], before: display(before), after: display(next) };
      })
    };
  }
  const diff = changes?.(action, before, after);
  if (diff) return { ...record, type: 'field_changes', label: actionLabels[action], changes: diff };
  const label = actionLabels[action] || action.split('.').at(-1).replaceAll('_', ' ');
  const source = after.account_id ? after : before.account_id ? before : after;
  const description = action === 'cash.record' ? movementLabels[after.kind] || 'Account movement recorded' : label;
  const amount = after.amount ?? after.net_amount ?? after.netAmount ?? after.amounts?.net;
  return { ...record, type: 'record_action', label: description, details: [
    { label: 'Project', value: after.projectTitle || after.title },
    { label: 'Quotation', quotationId: after.quotationId, value: after.quotationReference || (after.quotationId && `ZO-${new Date(after.quotationCreatedAt).getUTCFullYear()}-${String(after.quotationId).padStart(5, '0')}`) },
    { label: 'Statement', value: after.billingReference },
    { label: 'Payment reference', value: after.reference },
    { label: 'Amount', value: formatAmount(amount, after.currency || before.currency || projectCurrency) },
    { label: 'Account', value: after.accountName || accounts?.get(source.account_id || after.accountId) },
    { label: 'Date', value: after.payment_date || after.transaction_date || after.date },
    { label: 'Status', value: after.status },
    { label: 'File', value: after.fileName },
    { label: 'Client', value: action.startsWith('client.') ? after.name : undefined },
    { label: 'Recipient', value: after.recipient },
    { label: 'Billing item', value: after.stageKey || after.stage_key },
    { label: 'Billing period', value: after.period }
  ].filter(detail => detail.value != null && detail.value !== '') };
}

const actionLabels = {
  'project.auto_link': 'Project registered', 'project.link': 'Project linked',
  'project.in_person_created': 'In-person project added', 'project.in_person_updated': 'Project details updated',
  'project.update': 'Project updated', 'project.billing_configuration': 'Billing settings updated',
  'project.billing_schedule_saved': 'Automatic billing schedule saved', 'project.pos_rate_approved': 'POS rate approved',
  'project.billing_created': 'Billing statement created', 'project.payment_confirmed': 'Client payment recorded',
  'project.stage_allocation_calculated': 'Payout allocation calculated', 'project.stage_allocation_approved': 'Payout allocation approved',
  'distribution.calculate': 'Payout allocation calculated', 'distribution.approve': 'Payout allocation approved',
  'payment.record': 'Payment recorded', 'expense.submit': 'Expense recorded', 'expense.submit_draft': 'Expense submitted',
  'expense.review': 'Expense reviewed', 'expense.deductible': 'Expense deduction updated',
  'expense.payment_plan': 'Expense payment plan saved', 'expense.personal_card_payment': 'Personal card payment recorded',
  link_client: 'Finance record linked to client',
  'client.created': 'Client added', 'client.restored': 'Client restored', 'client.status_changed': 'Client status changed',
  'client.details_updated': 'Client details updated', 'client.section_transfer': 'Client section transferred',
  'client.billing_profile_saved': 'Client billing profile saved', 'client.register_in_person': 'In-person agreement registered',
  'client.attach_in_person_contract': 'Signed contract uploaded', 'client.attach_existing_contract': 'Existing contract uploaded',
  'billing.created': 'Billing statement created', 'billing.payment_confirmed': 'Billing payment confirmed',
  'billing.payment_details_saved': 'Billing payment details recorded',
  'billing.linked': 'Billing statement linked', 'billing.shared': 'Billing link enabled', 'billing.unshared': 'Billing link disabled',
  'billing.sent': 'Billing statement emailed', 'billing.updated': 'Billing statement updated', 'billing.deleted': 'Billing statement deleted',
  'quotation.updated': 'Quotation updated', 'quotation.shared': 'Quotation link enabled', 'quotation.unshared': 'Quotation link disabled',
  'quotation.contract_confirmed': 'Signed agreement confirmed', 'quotation.client_approved': 'Client approved',
  'quotation.client_signed': 'Client signed agreement', 'quotation.proof_submitted': 'Payment proof submitted',
  'quotation.proof_rejected': 'Receipt rejected', 'quotation.deleted': 'Quotation deleted'
};
const movementLabels = {
  verified_collection: 'Payment allocated to bank', invoice_collection: 'Billing payment allocated to bank',
  project_collection: 'Payment deposited', owner_payout: 'Owner payout recorded'
};

function formatAmount(amount, currency) {
  if (amount == null || !Number.isFinite(Number(amount))) return undefined;
  return /^[A-Z]{3}$/.test(currency || '') ? new Intl.NumberFormat('en-PH', { style: 'currency', currency }).format(Number(amount)) : Number(amount).toFixed(2);
}


async function recordQuotation(row, actorId, action, transaction, details = {}) {
  const { title, quoteType, existingClientId, currency } = row.document;
  const quotationReference = require('./contract-acceptance').reference(row);
  const project = await require('../finance/workflow-projects').projectForQuotationId(row.id, transaction);
  await D.audit({ id: actorId }, action, 'quotation', row.id, null, {
    quotationId: row.id, quotationCreatedAt: row.createdAt, quotationReference, title, quoteType, clientId: existingClientId, currency, ...details
  }, '', transaction, project?.id);
}

async function recordBilling(row, actorId, action, transaction, details = {}) {
  if (!actorId) return;
  const link = await D.one('SELECT project_id FROM finance_bill_project_links WHERE billing_id=:id', { id: row.id }, transaction);
  const projectId = link?.project_id || row.document.financeProjectId ||
    (row.quotationId && (await require('../finance/workflow-projects').projectForQuotationId(row.quotationId, transaction))?.id) || null;
  let clientId = row.clientId;
  if (action === 'billing.deleted' && !clientId) {
    const project = projectId && await D.one('SELECT client_id FROM finance_projects WHERE id=:projectId', { projectId }, transaction);
    clientId = project?.client_id || row.document.clientId || null;
  }
  await D.audit({ id: actorId }, action, 'billing', row.id, null, {
    clientId, billingReference: require('./billing').serializeBill(row).reference,
    currency: row.document.currency, period: row.period,
    ...(action === 'billing.deleted' ? {
      title: row.document.title, clientName: row.document.clientName, amount: row.document.amountDue ?? row.document.total
    } : {}),
    ...details
  }, '', transaction, projectId);
}

module.exports = { list, entry, recordQuotation, recordBilling };
