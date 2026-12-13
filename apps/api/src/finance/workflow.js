const D = require('./db'), P = require('./workflow-projects'), X = require('./workflow-expenses');
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
const category = row => row.billingType || (row.upgrade ? 'project_upgrade' : row.monthly ? `monthly_${row.model}` : ['project', 'hybrid'].includes(row.model) ? `development_${row.model}` : `setup_${row.model}`);
const labels = { development_project: 'Custom Development', development_hybrid: 'Hybrid development', setup_solutions: 'Subscription-Based setup fees', setup_subscription: 'Custom Subscription setup fees', monthly_solutions: 'Monthly ready-made subscriptions', monthly_subscription: 'Monthly custom subscriptions', monthly_hybrid: 'Monthly hybrid maintenance' };
function filters(input = {}) {
  const year = Number(input.year || today().slice(0, 4));
  if (!Number.isInteger(year) || year < 1900 || year > 9998) D.fail('Choose a valid reporting year.');
  const mode = input.period || 'year';
  if (!['month', 'quarter', 'year'].includes(mode)) D.fail('Choose monthly, quarterly or yearly reporting.');
  const month = Number(input.month || today().slice(5, 7)), quarter = Number(input.quarter || Math.ceil(month / 3));
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(quarter) || quarter < 1 || quarter > 4) D.fail('Choose a valid month or quarter.');
  const first = mode === 'month' ? month : mode === 'quarter' ? (quarter - 1) * 3 + 1 : 1;
  const last = mode === 'month' ? month : mode === 'quarter' ? first + 2 : 12;
  const from = `${year}-${String(first).padStart(2, '0')}-01`, to = `${year}-${String(last).padStart(2, '0')}-${new Date(Date.UTC(year, last, 0)).getUTCDate()}`;
  return { mode, year, month, quarter, from, to, currency: D.currency(input.currency || 'PHP'), projectId: input.projectId || '', billingMonth: input.billingMonth || today().slice(0, 7) };
}
const total = (rows, field = 'amount') => rows.reduce((n, row) => n + D.cents(String(row[field] || 0)), 0);
async function projectSummaries(clientId = null, tx, projectId = null) {
  const projects = (await P.projects(tx)).filter(p => (!clientId || p.client_id === clientId) && (!projectId || p.id === projectId)), receipts = await P.collections(projects, tx);
  const { BillingStatement } = require('../models'), bills = await BillingStatement.findAll({ transaction: tx, logging: false });
  const links = await D.rows('SELECT * FROM finance_bill_project_links', {}, tx);
  for (const p of projects) {
    const own = receipts.filter(r => r.projectId === p.id && r.currency === p.currency), oneTime = own.filter(r => !r.monthly && !r.upgrade);
    p.received = D.money(total(oneTime)); p.remaining = D.money(Math.max(0, D.cents(p.total) - total(oneTime))); p.overpaid = D.money(Math.max(0, total(oneTime) - D.cents(p.total)));
    p.otherCurrencyReceipts = receipts.filter(r => r.projectId === p.id && !r.upgrade && r.currency !== p.currency);
    p.balanceNeedsReview = p.otherCurrencyReceipts.length > 0 || D.cents(p.total) === 0 && oneTime.length > 0;
    p.milestones = p.milestones.map(m => ({ ...m, received: D.money(total(oneTime.filter(r => r.stageKey === m.stageKey))), remaining: D.money(Math.max(0, D.cents(m.amount) - total(oneTime.filter(r => r.stageKey === m.stageKey)))) }));
    p.historicalScheduleNeedsReview = oneTime.some(r => r.historical) && total(p.milestones, 'remaining') > D.cents(p.remaining);
    p.receipts = receipts.filter(r => r.projectId === p.id);
    p.upgradeQuotations = p.upgradeQuotations.map(quote => {
      const stageKey = `upgrade:${quote.id}`;
      const received = total(p.receipts.filter(r => r.stageKey === stageKey && r.currency === quote.currency));
      return { ...quote, stageKey, received: D.money(received), remaining: D.money(Math.max(0, D.cents(String(quote.amount || 0)) - received)) };
    });
    p.bills = bills.filter(b => P.billBelongsTo(p, b, links.find(l => l.billing_id === b.id))).map(b => {
      const paid = total(p.receipts.filter(r => r.billingId === b.id && r.currency === b.document.currency));
      return { ...require('../utils/billing').serializeBill(b), stageKey: links.find(l => l.billing_id === b.id)?.stage_key || P.billStage(b, p), amount: String(b.document.amountDue ?? b.document.total), paid: D.money(paid), remaining: D.money(Math.max(0, D.cents(String(b.document.amountDue ?? b.document.total)) - paid)) };
    });
    p.monthlyAllowed = await require('./workflow-payments').monthlyAllowed(p, tx);
    p.monthlyPeriods = [];
    if (p.group !== 'project' && p.billingPeriod !== 'yearly' && p.goLiveOn && D.cents(p.monthlyFee) && p.goLiveOn <= today()) {
      const start = p.goLiveOn.slice(0, 7), end = today().slice(0, 7);
      for (let cursor = start, count = 0; cursor <= end && count < 1200; count++) {
        const received = total(own.filter(r => r.stageKey === `monthly:${cursor}`)), cycle = require('./workflow-cycle').monthlyCycle(p.goLiveOn, cursor);
        const amount = require('./workflow-cycle').monthlyRate(p, cursor, cycle.from);
        const billed = p.bills.find(b => b.stageKey === `monthly:${cursor}` && b.document.currency === p.currency);
        if (cycle.from <= today()) p.monthlyPeriods.push({ period: cursor, serviceFrom: cycle.from, serviceThrough: cycle.to, ...require('./workflow-cycle').monthlyBalance(amount, received, billed?.document), billed: Boolean(billed) });
        const [y, m] = cursor.split('-').map(Number); cursor = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`;
      }
    }
    p.monthlyOutstanding = D.money(total(p.monthlyPeriods, 'remaining'));
    p.monthlyBilledOutstanding = D.money(total(p.bills.filter(b => b.stageKey.startsWith('monthly:') && b.document.currency === p.currency), 'remaining'));
    delete p.quotationPaymentVersions;
    delete p.sourceDocument;
  }
  return { projects, receipts };
}
function activeProjectPayment(project) {
  if (!project.active) return null;
  const milestone = project.milestones.find(item => item.stageKey === 'setup' || item.stageKey === 'milestone:upfront');
  if (milestone && D.cents(milestone.amount) > 0 && D.cents(milestone.remaining) === 0) {
    return { name: milestone.name, amount: milestone.amount };
  }
  if (D.cents(project.total) > 0 && D.cents(project.remaining) === 0) {
    return { name: 'One-time payment', amount: project.total };
  }
  return null;
}

async function clientSummary(clientId) {
  const { projects } = await projectSummaries(clientId);
  return projects.map(p => ({ id: p.id, title: p.title, group: p.group,
    activeProjectPayment: activeProjectPayment(p), confirmedAgreement: p.confirmedAgreement,
    projectBillingEligible: p.monthlyAllowed && D.cents(p.total) > 0 && D.cents(p.remaining) === 0,
    mobileApp: p.mobileApp, currency: p.currency, total: p.total, basePrice: p.basePrice, rushFee: p.rushFee, additionalFeatures: p.additionalFeatures, received: p.received, remaining: p.remaining, balanceNeedsReview: p.balanceNeedsReview, monthlyOutstanding: p.monthlyOutstanding, monthlyBilledOutstanding: p.monthlyBilledOutstanding, goLiveOn: p.goLiveOn, monthlyStartsOn: p.monthlyStartsOn, supportFrom: p.supportFrom, supportThrough: p.supportThrough, monthlyFee: p.monthlyFee, milestones: p.milestones, upgradeQuotations: p.upgradeQuotations, monthlyPeriods: p.monthlyPeriods, billingStatements: p.bills.map(bill => ({
    id: bill.id, reference: bill.reference, stageKey: bill.stageKey,
    amount: bill.amount, currency: bill.document.currency
  })), otherCurrencyReceipts: p.otherCurrencyReceipts.map(r => ({ currency: r.currency, amount: r.amount })), receipts: p.receipts.map(r => ({ key: r.key, date: r.date, stageKey: r.stageKey, amount: r.amount, currency: r.currency, reference: r.reference, billingId: r.billingId })) }));
}
async function data(actor, input = {}) {
  require('./entry-controls').financeActor(actor);
  await P.sync(actor);
  const f = filters(input), { projects, receipts } = await projectSummaries();
  const expenses = await X.list(), owners = await require('./service').owners(), accounts = await require('./operations').accounts(actor, { recordedOnly: true });
  for (const project of projects) {
    project.expenses = expenses.filter(e => e.project_id === project.id);
    project.approvedExpenses = D.money(total(project.expenses.filter(e => e.status === 'approved')));
    project.paidExpenses = D.money(total(project.expenses, 'paid'));
  }
  const within = (row, date) => row.currency === f.currency && date >= f.from && date <= f.to && (!f.projectId || (row.projectId || row.project_id) === f.projectId);
  const selected = receipts.filter(r => within(r, r.date));
  const incomeLabels = selected.some(r => r.upgrade) ? { ...labels, project_upgrade: 'Project upgrades' } : labels;
  const billingLabels = Object.fromEntries(selected.filter(r => r.billingType).map(r => [r.billingType, r.billingTypeLabel]));
  const groups = Object.entries({ ...incomeLabels, ...billingLabels }).map(([key, label]) => { const entries = selected.filter(r => category(r) === key); return { key, label, amount: D.money(total(entries)), fee: D.money(total(entries, 'fee')), net: D.money(total(entries, 'net')) }; });
  const allocations = (await D.rows('SELECT d.*,s.stage_key,s.sources,s.processing_fee FROM finance_distributions d LEFT JOIN finance_distribution_stages s ON s.distribution_id=d.id ORDER BY d.created_at DESC')).map(r => ({ ...r, snapshot: D.json(r.snapshot), sources: D.json(r.sources) }));
  const { activeStageAllocations, sourceKeys } = require('./payout-claims');
  const distributions = activeStageAllocations(allocations.filter(allocation => allocation.stage_key != null));
  const payments = await D.rows('SELECT p.*,u.name recipient,a.name account FROM finance_effective_payments p LEFT JOIN users u ON u.id=p.beneficiary_id JOIN finance_accounts a ON a.id=p.account_id ORDER BY p.payment_date DESC,p.id');
  const payoutRecoveries = await D.rows("SELECT d.project_id,x.amount FROM finance_stage_deductions x JOIN finance_distributions d ON d.id=x.distribution_id WHERE d.status='approved' AND x.reserve_recovery=1");
  for (const project of projects) {
    project.payoutBalance = require('./payout-balance').summarize(project, receipts, expenses, allocations, payments, payoutRecoveries);
    project.payoutEligible = project.payoutBalance.eligible;
  }
  const incomeSummary = require('./income-summary').summarize(selected, payments, expenses, f);
  const cardPayments = await D.rows('SELECT * FROM finance_plan_card_payments ORDER BY payment_date DESC,id');
  const movements = await D.rows('SELECT m.*,a.name account FROM finance_movements m JOIN finance_accounts a ON a.id=m.account_id ORDER BY m.transaction_date DESC,m.created_at DESC,m.id');
  const history = movements.filter(r => within(r, D.day(r.transaction_date))).map(r => { const receipt = receipts.find(c => c.reference === r.reference && c.accountId === r.account_id && c.currency === r.currency && Number(r.amount) > 0); return { ...r, date: D.day(r.transaction_date), gross: receipt?.amount || null, fee: receipt?.fee || null }; });
  const cashFlow = accounts.filter(a => a.currency === f.currency).map(a => { const own = movements.filter(m => m.account_id === a.id); const opening = own.filter(m => D.day(m.transaction_date) < f.from).reduce((n, m) => n + Math.round(Number(m.amount) * 100), 0); const period = own.filter(m => D.day(m.transaction_date) >= f.from && D.day(m.transaction_date) <= f.to); return { id: a.id, account: a.name, opening: D.money(opening), inflows: D.money(period.filter(m => Number(m.amount) > 0).reduce((n, m) => n + Math.round(Number(m.amount) * 100), 0)), outflows: D.money(period.filter(m => Number(m.amount) < 0).reduce((n, m) => n - Math.round(Number(m.amount) * 100), 0)), closing: D.money(opening + period.reduce((n, m) => n + Math.round(Number(m.amount) * 100), 0)) }; });
  const bankDestinations = await require('./corporate-banks').destinations();
  const historyNotes = await require('./history-notes').list(bankDestinations);
  await require('./project-support').attach(projects);
  const bankMonitoring = require('./bank-monitoring').monitoring({ destinations: bankDestinations, accounts, movements, receipts, projects, payments, expenses, journals: await D.rows('SELECT source_key,status FROM finance_journals WHERE source_key IS NOT NULL'), filters: f });
  const allBills = await require('../models').BillingStatement.findAll({ logging: false });
  const legacy = await D.rows("SELECT d.project_id,d.approved_at,d.snapshot,p.currency FROM finance_distributions d JOIN finance_projects p ON p.id=d.project_id WHERE d.status='approved' AND NOT EXISTS(SELECT 1 FROM finance_distribution_stages s WHERE s.distribution_id=d.id) AND DATE(d.approved_at)<=:date", { date: f.to });
  const claimed = new Set(distributions.flatMap(sourceKeys));
  for (const receipt of receipts) {
    const prior = legacy.find(d => d.project_id === receipt.projectId);
    receipt.eligibleForPayout = !receipt.monthly && !receipt.upgrade && receipt.allocated && !receipt.historical && !receipt.reviewWarning && !claimed.has(receipt.key) && (!prior || new Date(receipt.enteredAt) > new Date(prior.approved_at));
  }
  const recovered = await D.rows('SELECT x.*,p.currency FROM finance_stage_deductions x JOIN finance_distributions d ON d.id=x.distribution_id JOIN finance_projects p ON p.id=d.project_id WHERE x.reserve_recovery=1 AND DATE(x.created_at)<=:date', { date: f.to });
  const fundsByCurrency = {};
  for (const currency of ['PHP', 'USD']) {
    const historical = require('./historical-reconciliation').historicalAllocations(allBills, { from: '0000-01-01', to: f.to, currency });
    const stageReserve = distributions.filter(d => d.status === 'approved' && d.approved_at && D.day(d.approved_at) <= f.to && projects.find(p => p.id === d.project_id)?.currency === currency).reduce((n, d) => n + D.cents(d.snapshot.amounts.reserve), 0);
    const paidFrom = pool => payments.filter(pay => pay.currency === currency && D.day(pay.payment_date) <= f.to && expenses.find(e => e.id === pay.expense_id)?.funding_pool === pool).reduce((n, pay) => n + D.cents(pay.amount), 0);
    const recovery = total(recovered.filter(r => r.currency === currency));
    const reserve = historical.filter(h => h.kind === 'project_company_share').reduce((n, h) => n + Math.round(Number(h.amount) * 100), 0) + stageReserve + legacy.filter(l => l.currency === currency).reduce((n, l) => n + D.cents(D.json(l.snapshot).amounts.reserve), 0) + recovery - paidFrom('reserve');
    const monthly = total(receipts.filter(r => r.monthly && r.currency === currency && r.date <= f.to), 'net') - paidFrom('monthly') - paidFrom('saas_monthly');
    fundsByCurrency[currency] = { reserve: D.money(reserve), monthly: D.money(monthly), recovered: D.money(recovery), pendingRecovery: expenses.filter(e => e.recoverable && e.currency === currency).map(e => ({ ...e, recoveryRemaining: D.money(Math.max(0, D.cents(e.paid) - D.cents(e.deducted))) })) };
  }
  const employees = await D.rows('SELECT id,name FROM users WHERE is_active=1 ORDER BY name');
  const payoutSettings = await require('../master-data/payout-settings').get();
  return { bankDestinations, bankMonitoring, historyNotes, employees, payoutSettings, generalCompanyExpenses: expenses.filter(e => e.status === 'approved' && e.expense_scope === 'general_company' && D.day(e.expense_date) >= f.from && D.day(e.expense_date) <= f.to), filters: f, projects, receipts, income: { ...incomeSummary, groups, collections: selected, gross: D.money(total(selected)), fees: D.money(total(selected, 'fee')), net: D.money(total(selected, 'net')) }, expenses, selectedExpenses: expenses.filter(e => within(e, D.day(e.expense_date))), distributions, payments, cardPayments, owners, accounts, chart: await D.rows('SELECT * FROM finance_chart_accounts WHERE is_active=1 ORDER BY code'), settings: await D.one('SELECT reviewed FROM finance_settings WHERE id=1'), moneyFlow: history, cashFlow, fundsByCurrency, funds: fundsByCurrency[f.currency] };
}
module.exports = { data, filters, category, clientSummary, projectSummaries };
