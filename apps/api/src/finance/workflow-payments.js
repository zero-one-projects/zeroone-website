const D = require('./db'), S = require('./service'), P = require('./workflow-projects'), C = require('./entry-controls');
const { BillingStatement, Client } = require('../models');
const key = input => { if (!/^[a-f0-9-]{36}$/i.test(input || '')) D.fail('A unique request identifier is required.'); return input; };
function oneTimeRemaining(project, receipts) {
  if (receipts.some(r => !r.monthly && !r.upgrade && r.currency !== project.currency)) D.fail('Historical payments use another currency. Review the agreed settlement basis before requesting another payment.');
  return Math.max(0, D.cents(project.total) - receipts.filter(r => !r.monthly && !r.upgrade && r.currency === project.currency).reduce((n, r) => n + D.cents(r.amount), 0));
}
function stage(project, value, on = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })) {
  if (typeof value !== 'string') D.fail('Choose the payment purpose.');
  if (value.startsWith('monthly:')) {
    if (project.manualBillingType) D.fail('This project uses a one-time manual billing statement.');
    const period = value.slice(8);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || project.group === 'project' || project.billingPeriod === 'yearly' || !project.goLiveOn || period < project.goLiveOn.slice(0, 7)) D.fail('Monthly subscription or maintenance starts at official Go-Live. Annual agreements keep their existing billing schedule.');
    if (!D.cents(project.monthlyFee)) D.fail('Save the agreed monthly fee first.');
    return { stageKey: value, monthly: true, amount: require('./workflow-cycle').monthlyRate(project, period, on), name: project.group === 'hybrid' ? 'Monthly maintenance' : 'Monthly subscription', period, cycle: require('./workflow-cycle').monthlyCycle(project.goLiveOn, period) };
  }
  const found = project.milestones.find(m => m.stageKey === value);
  if (!found || D.cents(found.amount) <= 0) D.fail('Choose an agreed setup fee or development milestone.');
  return { ...found, monthly: false };
}
async function monthlyAllowed(project, tx) {
  if (project.manualBillingType || project.group === 'project') return false;
  if (project.monthlyMethod !== 'zeroone') return false;
  if (!project.systemId) return true;
  return Boolean((await D.one('SELECT show_in_billing FROM subscription_systems WHERE id=:id', { id: project.systemId }, tx))?.show_in_billing);
}
async function billProject(bill, tx) {
  const all = await P.projects(tx), link = await D.one('SELECT * FROM finance_bill_project_links WHERE billing_id=:id', { id: bill.id }, tx);
  const p = all.find(p => P.billBelongsTo(p, bill, link));
  return p ? { project: p, stageKey: link?.stage_key || P.billStage(bill, p) } : null;
}
async function bill(actor, projectId, input, existingTransaction = null) {
  if (!actor?.id) D.fail('An authorized administrator is required.', 403);
  const work = async tx => {
    await D.one('SELECT id FROM finance_projects WHERE id=:id FOR UPDATE', { id: projectId }, tx);
    const p = await P.project(projectId, tx), purpose = stage(p, input.stageKey, input.issuedOn);
    if (!p.active) D.fail('Choose an active client project.');
    const existingLink = await D.one('SELECT billing_id FROM finance_bill_project_links WHERE project_id=:id AND stage_key=:stage', { id: p.id, stage: purpose.stageKey }, tx);
    if (existingLink) return BillingStatement.findByPk(existingLink.billing_id, { transaction: tx, logging: false });
    const old = await BillingStatement.findAll({ where: { clientId: p.client_id, quotationId: p.quotation_id }, transaction: tx, logging: false });
    const linkedBills = await D.rows('SELECT billing_id,project_id FROM finance_bill_project_links', {}, tx);
    const configuration = D.json(p.configuration);
    const independent = configuration?.independentAgreement;
    const existing = old.find(b => { const link = linkedBills.find(l => l.billing_id === b.id); return (link ? link.project_id === p.id : !independent && b.document.financeProjectId == null) && P.billStage(b, p) === purpose.stageKey; });
    if (existing) return existing;
    const issuedOn = C.actualDate(input.issuedOn), dueOn = D.date(input.dueOn);
    if (dueOn < issuedOn) D.fail('The due date must be on or after the issue date.');
    if (purpose.monthly && (!await monthlyAllowed(p, tx) || issuedOn < p.goLiveOn)) D.fail('This system handles monthly billing externally, or official Go-Live has not been reached. Record external collections without creating a duplicate bill.');
    const projectReceipts = (await P.collections(await P.projects(tx), tx)).filter(r => r.projectId === p.id);
    const receipts = projectReceipts.filter(r => r.currency === p.currency && r.stageKey === purpose.stageKey);
    const remaining = Math.min(D.cents(String(purpose.amount)) - receipts.reduce((n, r) => n + D.cents(r.amount), 0), purpose.monthly ? Infinity : oneTimeRemaining(p, projectReceipts));
    if (remaining <= 0) D.fail('This payment period or milestone is already fully paid.');
    const period = purpose.period || issuedOn.slice(0, 7);
    const document = require('../utils/billing').createManualBillingDocument({ period, issuedOn, dueOn, clientName: p.clientName, clientEmail: p.clientEmail, clientAddress: p.clientAddress, title: p.title, currency: p.currency, taxRate: 0, taxTreatment: 'non_vat', paymentInstructions: p.paymentInstructions, items: [{ description: purpose.name, quantity: 1, unitPrice: D.money(remaining) }], advancePayment: 0, notes: [input.notes || '', purpose.cycle ? `Service period: ${purpose.cycle.from} to ${purpose.cycle.to}. Billing begins at official Go-Live.` : ''].filter(Boolean).join('\n') });
    Object.assign(document, { clientId: p.client_id, financeProjectId: p.id, financeStageKey: purpose.stageKey, agreedCharge: purpose.amount, billingKind: purpose.monthly ? 'monthly' : purpose.stageKey === 'setup' ? 'setup' : 'milestone', businessModel: p.group, ...(purpose.monthly ? { goLiveOn: p.goLiveOn, serviceFrom: purpose.cycle.from, serviceThrough: purpose.cycle.to, recurringKind: p.group === 'hybrid' ? 'maintenance' : 'subscription' } : purpose.id !== 'setup' ? { milestone: purpose } : {}) });
    if (p.manualBillingType) Object.assign(document, {
      billingKind: 'manual_project', billingType: p.manualBillingType, billingTypeLabel: p.manualBillingTypeLabel,
      ...(configuration?.projectFeatures ? { projectFeatures: configuration.projectFeatures } : {})
    });
    const saved = await BillingStatement.create({ clientId: p.client_id, quotationId: p.quotation_id, period, billingKey: require('crypto').createHash('sha256').update(`PROJECT:${p.id}:${purpose.stageKey}`).digest('hex'), document }, { transaction: tx, logging: false });
    await D.run('INSERT INTO finance_bill_project_links (billing_id,project_id,stage_key) VALUES (:bill,:project,:stage)', { bill: saved.id, project: p.id, stage: purpose.stageKey }, tx);
    await require('../utils/record-activity').recordBilling(saved, actor.id, 'billing.created', tx, { stageKey: purpose.stageKey, amount: D.money(remaining) });
    return saved;
  };
  return existingTransaction ? work(existingTransaction) : D.sequelize.transaction({ logging: false }, work);
}
async function recordUnbilledMonth(actor, projectId, input) {
  return D.sequelize.transaction({ logging: false }, async tx => {
    await D.one('SELECT id FROM finance_projects WHERE id=:id FOR UPDATE', { id: projectId }, tx);
    const project = await P.project(projectId, tx), purpose = stage(project, input.stageKey, input.date);
    const date = C.actualDate(input.date);
    if (!purpose.monthly || date < purpose.cycle.from) D.fail('Record monthly payments only once the service period has started.');
    if (!await monthlyAllowed(project, tx)) D.fail('This project uses external monthly billing. Record the external payment instead.');
    const statement = await bill(actor, projectId, { stageKey: purpose.stageKey, issuedOn: date, dueOn: date }, tx);
    return recordBill(actor, projectId, { ...input, billingId: statement.id }, tx);
  });
}
async function syncBankCollections(actor) {
  C.financeActor(actor);
  const destinations = await require('./corporate-banks').destinations();
  if (!destinations.length) return;
  await P.sync(actor);
  const receipts = await P.collections(await P.projects());
  for (const receipt of receipts) {
    const bank = destinations.find(destination => destination.currency === receipt.currency);
    if (!bank || receipt.allocated || receipt.historical || receipt.adjusted || receipt.reviewWarning) continue;
    // Reuse the existing receipt allocation path and leave blocked receipts in the pending list.
    try {
      await record(actor, receipt.projectId, {
        sourceKey: receipt.key,
        accountId: bank.account_id,
        requestKey: receipt.key.slice(3)
      });
    } catch (error) {
      if (![400, 409].includes(error.statusCode)) throw error;
    }
  }
}
async function record(actor, projectId, input) {
  C.financeActor(actor);
  const banks = require('./corporate-banks');
  if (input.sourceKey) {
    const p = await P.project(projectId), receipt = (await P.collections(await P.projects())).find(r => r.projectId === p.id && r.key === input.sourceKey);
    if (!receipt || receipt.allocated) D.fail('Choose a confirmed payment awaiting account allocation.');
    const common = { ...input, accountId: await banks.receiving(receipt.currency, input.accountId), amount: receipt.amount, date: receipt.date, reference: receipt.reference, requestKey: key(input.requestKey) };
    if (receipt.key.startsWith('QP:')) return S.importCollection(actor, { ...common, paymentId: receipt.key.slice(3) });
    if (receipt.billingId) return S.invoicePayment(actor, { ...common, billingId: receipt.billingId, amount: receipt.unallocatedAmount ?? receipt.amount });
    D.fail('This payment source cannot be allocated here.');
  }
  if (input.billingId) return recordBill(actor, projectId, input);
  const projectCurrency = (await P.project(projectId)).currency;
  input = { ...input, accountId: await banks.receiving(projectCurrency, input.accountId) };
  if (input.createMonthlyBill === true) return recordUnbilledMonth(actor, projectId, input);
  return D.sequelize.transaction({ logging: false }, async tx => {
    await D.one('SELECT id FROM finance_projects WHERE id=:id FOR UPDATE', { id: projectId }, tx);
    const p = await P.project(projectId, tx), purpose = stage(p, input.stageKey, input.date);
    if (!p.active) D.fail('Choose an active registered project.');
    const date = C.actualDate(input.date), amount = D.cents(input.amount), fee = D.cents(input.processingFee || '0');
    if (!amount || fee >= amount) D.fail('Enter a positive payment with a smaller nonnegative processing fee.');
    if (purpose.monthly && (date < p.goLiveOn || await monthlyAllowed(p, tx))) D.fail('Monthly payments start at Go-Live. For ZeroOne-managed monthly billing, select the issued bill or generate it first.');
    const details = { projectId, stageKey: purpose.stageKey, amount: D.money(amount), processingFee: D.money(fee), feeProvider: fee ? D.text(input.feeProvider, 'payment processor', 120) : '', date, accountId: input.accountId, reference: D.text(input.reference, 'payment reference', 180) };
    const hash = require('crypto').createHash('sha256').update(JSON.stringify(details)).digest('hex');
    const requestKey = key(input.requestKey), prior = await D.one('SELECT * FROM finance_project_receipts WHERE request_key=:key', { key: requestKey }, tx);
    if (prior) { if (prior.request_hash !== hash) D.fail('This payment request was already used for different details.', 409); return prior; }
    const projectReceipts = (await P.collections(await P.projects(tx), tx)).filter(r => r.projectId === p.id);
    if (!purpose.monthly && amount > oneTimeRemaining(p, projectReceipts)) D.fail('Payment exceeds the remaining agreed project price. Review the historical milestone breakdown instead of collecting twice.');
    const receipts = projectReceipts.filter(r => r.currency === p.currency && r.stageKey === purpose.stageKey);
    if (receipts.reduce((n, r) => n + D.cents(r.amount), 0) + amount > D.cents(String(purpose.amount))) D.fail('Payment exceeds the remaining agreed milestone, setup fee or monthly charge.');
    const id = D.id(), settings = await D.one('SELECT * FROM finance_settings WHERE id=1', {}, tx), mapping = D.json(settings.mappings);
    const feeCode = input.feeAccountCode || mapping.processing_fee;
    if (fee && (!settings.reviewed || !mapping.client_receipt || !(await D.one('SELECT ledger_code FROM finance_accounts WHERE id=:id', { id: input.accountId }, tx))?.ledger_code)) D.fail('Review Finance Settings and the receiving account ledger before recording a payment with processing fees.');
    if (fee && !await D.one("SELECT code FROM finance_chart_accounts WHERE code=:code AND category='expense' AND is_active=1", { code: feeCode || '' }, tx)) D.fail('Choose a processing-fee expense account.');
    await S.recordMovement(actor, { account_id: input.accountId, project_id: p.id, amount: D.money(amount - fee), currency: p.currency, transaction_date: date, kind: 'project_collection', source_key: `PROJECT-RECEIPT:${id}`, reference: details.reference, description: `${p.clientName} — ${purpose.name}; gross ${details.amount}, fee ${details.processingFee}.` }, tx, mapping.client_receipt || null, input, fee ? { processingFee: D.money(fee), feeAccountCode: feeCode } : null);
    await D.run(`INSERT INTO finance_project_receipts (id,project_id,stage_key,amount,processing_fee,fee_provider,currency,account_id,payment_date,reference,request_key,request_hash,actor_id) VALUES (:id,:projectId,:stageKey,:amount,:processingFee,:feeProvider,:currency,:accountId,:date,:reference,:requestKey,:hash,:actor)`, { id, ...details, currency: p.currency, requestKey, hash, actor: actor.id }, tx);
    await D.audit(actor, 'project.payment_confirmed', 'project_receipt', id, null, details, 'Verified client payment; one shared collection for Client Records, Projects and Income.', tx, p.id);
    return { id };
  });
}
async function recordBill(actor, projectId, input, existingTransaction = null) {
  // Serialize the amount check and ledger allocation with the same project transaction.
  const work = async tx => {
    const billing = await BillingStatement.findByPk(input.billingId, { transaction: tx, lock: tx.LOCK.UPDATE, logging: false });
    if (!billing) D.fail('Billing statement not found.', 404);
    const linked = await billProject(billing, tx);
    if (!linked || linked.project.id !== projectId) D.fail('Choose a bill belonging to this project.');
    await D.one('SELECT id FROM finance_projects WHERE id=:id FOR UPDATE', { id: projectId }, tx);
    const previous = await D.one('SELECT id FROM finance_invoice_payments WHERE request_key=:key', { key: key(input.requestKey) }, tx);
    input = { ...input, accountId: await require('./corporate-banks').receiving(billing.document.currency, input.accountId) };
    if (!previous && !billing.paidAt) {
      if (!P.isUpgradeStage(linked.stageKey)) {
        const purpose = stage(linked.project, linked.stageKey, billing.document.issuedOn || input.date);
        const projectReceipts = (await P.collections(await P.projects(tx), tx)).filter(r => r.projectId === projectId);
        if (!purpose.monthly && D.cents(input.amount) > oneTimeRemaining(linked.project, projectReceipts)) D.fail('Payment exceeds the remaining agreed project price. Review the historical milestone breakdown instead of collecting twice.');
        const received = projectReceipts.filter(r => r.currency === linked.project.currency && r.stageKey === linked.stageKey).reduce((n, r) => n + D.cents(r.amount), 0);
        if (received + D.cents(input.amount) > D.cents(String(purpose.amount))) D.fail('Payment exceeds this agreed milestone or monthly charge.');
      }
      const fee = D.cents(input.processingFee || '0');
      if (fee) {
        const paid = await D.one('SELECT COALESCE(SUM(amount),0) amount FROM finance_invoice_payments WHERE billing_id=:id', { id: billing.id }, tx);
        if (fee >= D.cents(input.amount) || D.cents(input.amount) !== D.cents(String(billing.document.amountDue ?? billing.document.total)) - D.cents(paid.amount)) D.fail('With a processing fee, confirm the full remaining billed payment.');
        const details = { paymentMode: 'bank', paymentDate: C.actualDate(input.date), reference: input.reference, bankName: '', channel: '', notes: 'Confirmed through project Finance.', processingFee: D.money(fee), feeProvider: D.text(input.feeProvider, 'payment processor', 120) };
        await billing.update({ paidAt: new Date(), paidBy: String(actor.id), paymentDetails: details }, { transaction: tx, logging: false });
        await require('../utils/billing-finance').confirmBillingCollection(billing, tx);
      }
    }
    // invoicePayment owns its transaction; the bill lock is retained by its shared transaction parameter.
    const payment = await S.invoicePayment(actor, { ...input, billingId: billing.id }, tx);
    const paid = await D.one('SELECT COALESCE(SUM(amount),0) amount FROM finance_invoice_payments WHERE billing_id=:id', { id: billing.id }, tx);
    if (!billing.paidAt && D.cents(paid.amount) >= D.cents(String(billing.document.amountDue ?? billing.document.total))) {
      await billing.update({ paidAt: new Date(), paidBy: String(actor.id), paymentDetails: { paymentMode: 'bank', paymentDate: input.date, reference: input.reference, bankName: (await D.one('SELECT name FROM finance_accounts WHERE id=:id', { id: input.accountId }, tx))?.name || '', channel: '', notes: 'Confirmed through project Finance.' } }, { transaction: tx, logging: false });
      await require('../utils/billing-finance').confirmBillingCollection(billing, tx);
    }
    return payment;
  };
  return existingTransaction ? work(existingTransaction) : D.sequelize.transaction({ logging: false }, work);
}
async function configure(actor, projectId, input) {
  C.financeActor(actor);
  return D.sequelize.transaction({ logging: false }, async tx => {
    const current = await D.one('SELECT * FROM finance_projects WHERE id=:id FOR UPDATE', { id: projectId }, tx);
    if (!current) D.fail('Project not found.', 404);
    const p = await P.project(projectId, tx), goLiveOn = input.goLiveOn ? D.date(input.goLiveOn) : p.goLiveOn;
    if (p.manualBillingType) D.fail('This project uses a one-time manual billing statement.', 409);
    if (input.goLiveOn && p.goLiveOn && p.goLiveOn !== input.goLiveOn && (await P.collections(await P.projects(tx), tx)).some(r => r.projectId === p.id && r.monthly)) D.fail('Monthly payments already use the recorded Go-Live date. Preserve it and review a correction.', 409);
    const monthlyFee = D.money(D.cents(input.monthlyFee ?? p.monthlyFee));
    if ((p.quotation_id || p.rateSchedule.length) && D.cents(monthlyFee) !== D.cents(p.monthlyFee)) D.fail('The monthly price belongs to an approved quotation. Use an approved upgrade or amendment to change it.');
    if (p.group === 'project' && D.cents(monthlyFee)) D.fail('Custom Development has no subscription; use an agreed Hybrid maintenance system.');
    const monthlyMethod = input.monthlyMethod || p.monthlyMethod;
    if (!['zeroone', 'external'].includes(monthlyMethod)) D.fail('Choose ZeroOne or external monthly billing.');
    const value = { ...D.json(current.configuration), monthlyFee, monthlyMethod, systemId: p.systemId, goLiveOn };
    await D.run('UPDATE finance_projects SET go_live_on=:live,configuration=:value WHERE id=:id', { id: p.id, live: goLiveOn || null, value: JSON.stringify(value) }, tx);
    if (p.manual_client_id) {
      const client = await Client.findByPk(p.client_id, { transaction: tx, logging: false });
      await client.update({ billingProfile: { ...client.billingProfile, goLiveOn, monthlyFee: Number(monthlyFee), channel: monthlyMethod === 'external' ? 'website' : 'manual' } }, { transaction: tx, logging: false });
    }
    await D.audit(actor, 'project.billing_configuration', 'project', p.id, { ...D.json(current.configuration), monthlyFee: p.monthlyFee, monthlyMethod: p.monthlyMethod, goLiveOn: p.goLiveOn }, value, 'Configure agreed monthly billing and official Go-Live; Master Data still controls monthly eligibility.', tx, p.id);
    return value;
  });
}
module.exports = { syncBankCollections, stage, monthlyAllowed, billProject, bill, record, configure, key };
