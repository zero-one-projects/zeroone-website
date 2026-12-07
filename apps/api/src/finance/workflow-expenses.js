const D = require('./db'), S = require('./service'), C = require('./entry-controls');
function schedule(input, total, date, label = 'Company payment') {
  if (!Array.isArray(input) || !input.length || input.length > 120) D.fail(`Add 1 to 120 ${label.toLowerCase()} installments.`);
  const result = input.map(row => ({ amount: D.money(D.cents(row.amount)), dueOn: D.date(row.dueOn), interest: D.money(D.cents(row.interest || '0')), fees: D.money(D.cents(row.fees || '0')) }));
  if (result.some(r => D.cents(r.amount) <= 0 || r.dueOn < date)) D.fail('Each installment needs a positive amount and a due date on or after purchase.');
  if (result.reduce((n, r) => n + D.cents(r.amount), 0) !== D.cents(total)) D.fail(`${label} installments must total the original expense amount. Interest and fees are separate.`);
  return result;
}
async function companyPlan(input, amount, date, currency, tx) {
  if (!['full', 'installment'].includes(input.arrangement)) D.fail('Choose full payment or installment.');
  const installments = input.arrangement === 'full' ? [{ amount, dueOn: input.dueOn || date }] : input.schedule;
  const paymentAccount = await D.one("SELECT id FROM finance_accounts WHERE id=:id AND kind='bank' AND currency=:currency AND is_active=1", { id: input.paymentAccountId || '', currency }, tx);
  if (!paymentAccount) D.fail('Choose the bank account that will pay this expense, in the expense currency.');
  return { plannedAccountId: paymentAccount.id, arrangement: input.arrangement, schedule: schedule(installments, amount, date) };
}
async function saveReviewPlan(expense, charge, plan, tx) {
  const fundingPool = charge === 'zeroone_maintenance' ? 'reserve' : charge;
  const requester = await D.one('SELECT name FROM users WHERE id=:id', { id: expense.requester_id }, tx);
  await D.run(`INSERT INTO finance_expense_plans (expense_id,funding_pool,recipient_name,arrangement,schedule,planned_account_id)
    VALUES (:id,:pool,:recipient,:arrangement,:schedule,:plannedAccountId)
    ON DUPLICATE KEY UPDATE funding_pool=:pool,arrangement=:arrangement,schedule=:schedule,planned_account_id=:plannedAccountId,recoverable=IF(:keepRecovery, recoverable, 0)`,
  { id: expense.id, pool: fundingPool, keepRecovery: charge === 'reserve', recipient: requester.name, ...plan, schedule: JSON.stringify(plan.schedule) }, tx);
}
async function create(actor, input) {
  C.financeActor(actor);
  const amount = D.money(D.cents(input.amount)), date = C.actualDate(input.expenseDate);
  const deferred = input.deferPaymentPlan === true;
  const pool = deferred ? 'unassigned' : input.fundingPool;
  const reportingPeriod = deferred ? input.reportingPeriod : null;
  if (deferred && (typeof reportingPeriod !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(reportingPeriod))) D.fail('Choose a reporting month.');
  if (deferred && (!Number.isSafeInteger(Number(input.employeeId)) || Number(input.employeeId) <= 0)) D.fail('Choose an employee.');
  if (deferred && input.payerId && Number(input.payerId) !== Number(input.employeeId)) D.fail('Choose the employee to reimburse.');
  if (!deferred && !['project', 'reserve', 'monthly'].includes(pool)) D.fail('Choose a project, company reserve or monthly operating funds.');
  if (pool !== 'project') input = { ...input, projectId: null, solutionType: null, recoverable: false };
  if (pool === 'project' && !input.projectId) D.fail('Choose the project to charge.');
  const payer = input.payerId ? await D.one('SELECT u.id,u.name FROM users u JOIN owner_profiles o ON o.user_id=u.id WHERE u.id=:id', { id: input.payerId }) : null;
  if (input.payerId && !payer) D.fail('Choose an existing owner who paid personally.');
  const personalCard = input.paymentMethod === 'personal_credit_card';
  if (personalCard && !payer) D.fail('Select the owner whose personal credit card was used.');
  const cardSchedule = personalCard ? schedule(input.cardSchedule, amount, date, 'Personal card') : null;
  const recipient = payer?.name || D.text(input.recipientName, 'supplier or payable recipient', 180);
  return D.sequelize.transaction({ logging: false }, async tx => {
    const payment = deferred ? { plannedAccountId: null, arrangement: 'pending', schedule: [] }
      : await companyPlan(input, amount, date, input.currency, tx);
    const plan = { ...payment, fundingPool: pool, reportingPeriod, recipientName: recipient, payerId: payer?.id || null, cardSchedule,
      cardLabel: D.text(input.cardLabel || '', 'card label', 120, false), recoverable: pool === 'reserve' && input.recoverable === true };
    if (pool === 'project' && !await D.one('SELECT id FROM finance_expenses WHERE request_key=:key', { key: input.requestKey }, tx)) {
      const P = require('./workflow-projects'), projects = await P.projects(tx), project = projects.find(p => p.id === input.projectId);
      if (!project?.active || project.group !== input.solutionType) D.fail('Choose an active project under the selected solution type.');
      const receipts = await P.collections(projects, tx);
      if (!receipts.some(r => r.projectId === project.id && r.currency === project.currency && D.cents(r.amount) > 0)) D.fail('Project expenses require at least one confirmed collected payment.');
    }
    if (deferred && !await D.one('SELECT id FROM finance_expenses WHERE request_key=:key', { key: input.requestKey }, tx) &&
        !await D.one('SELECT id FROM users WHERE id=:id AND is_active=1', { id: input.employeeId }, tx)) D.fail('Choose an active employee.');
    const expense = await S.expense(actor, { ...input, projectId: pool === 'project' ? input.projectId : null, requesterId: deferred ? input.employeeId : payer?.id || actor.id, reimbursement: Boolean(payer), draft: false }, tx);
    const previous = await D.one('SELECT * FROM finance_expense_plans WHERE expense_id=:id', { id: expense.id }, tx);
    if (previous) {
      const equal = require('node:util').isDeepStrictEqual;
      const original = expense.review_classification && D.json((await D.one(
        "SELECT after_value FROM finance_audits WHERE action='expense.payment_plan' AND entity_id=:id ORDER BY id LIMIT 1", { id: expense.id }, tx
      ))?.after_value);
      if ((original ? original.plannedAccountId : previous.planned_account_id) !== plan.plannedAccountId || (original?.fundingPool ?? previous.funding_pool) !== plan.fundingPool || previous.recipient_name !== recipient || previous.payer_id !== plan.payerId || (original?.arrangement ?? previous.arrangement) !== plan.arrangement || !equal(original?.schedule ?? D.json(previous.schedule), plan.schedule) || previous.reporting_period !== reportingPeriod || !equal(D.json(previous.card_schedule), plan.cardSchedule) || previous.card_label !== plan.cardLabel || Boolean(original?.recoverable ?? previous.recoverable) !== plan.recoverable) D.fail('Expense request was already used with another payment plan.', 409);
      return expense;
    }
    await D.run('INSERT INTO finance_expense_plans (expense_id,funding_pool,recipient_name,payer_id,arrangement,schedule,card_schedule,card_label,recoverable,planned_account_id,reporting_period) VALUES (:id,:pool,:recipient,:payer,:arrangement,:schedule,:card,:label,:recoverable,:plannedAccount,:reportingPeriod)', { id: expense.id, plannedAccount: plan.plannedAccountId, pool, recipient, payer: payer?.id || null, arrangement: plan.arrangement, schedule: JSON.stringify(plan.schedule), reportingPeriod, card: cardSchedule ? JSON.stringify(cardSchedule) : null, label: plan.cardLabel, recoverable: plan.recoverable }, tx);
    await D.audit(actor, 'expense.payment_plan', 'expense', expense.id, null, plan, 'Record the original expense once; company payments and personal card payments remain separate.', tx, expense.project_id);
    return expense;
  });
}
async function cardPayment(actor, expenseId, input) {
  C.financeActor(actor);
  return D.sequelize.transaction({ logging: false }, async tx => {
    const plan = await D.one('SELECT * FROM finance_expense_plans WHERE expense_id=:id FOR UPDATE', { id: expenseId }, tx);
    if (!plan?.card_schedule) D.fail('Personal credit-card installment plan not found.', 404);
    const amount = D.cents(input.amount), date = C.actualDate(input.date), reference = D.text(input.reference, 'personal card payment reference', 180), requestKey = require('./workflow-payments').key(input.requestKey);
    const previous = await D.one('SELECT * FROM finance_plan_card_payments WHERE request_key=:key', { key: requestKey }, tx);
    if (previous) { if (previous.expense_id !== expenseId || previous.reference !== reference || D.cents(previous.amount) !== amount || D.day(previous.payment_date) !== date) D.fail('Card payment request conflicts with existing details.', 409); return previous; }
    const total = D.json(plan.card_schedule).reduce((n, r) => n + D.cents(r.amount) + D.cents(r.interest) + D.cents(r.fees), 0), paid = await D.one('SELECT COALESCE(SUM(amount),0) amount FROM finance_plan_card_payments WHERE expense_id=:id', { id: expenseId }, tx);
    if (!amount || amount + D.cents(paid.amount) > total) D.fail('Card payment exceeds the remaining personal-card obligation.');
    const id = D.id();
    await D.run('INSERT INTO finance_plan_card_payments (id,expense_id,amount,payment_date,reference,request_key,actor_id) VALUES (:id,:expense,:amount,:date,:reference,:key,:actor)', { id, expense: expenseId, amount: D.money(amount), date, reference, key: requestKey, actor: actor.id }, tx);
    await D.audit(actor, 'expense.personal_card_payment', 'expense', expenseId, null, { amount: D.money(amount), date, reference }, 'Owner paid a personal card. No company bank movement or second expense created.', tx);
    return { id };
  });
}
async function deducted(expenseId, tx) {
  const used = await D.one('SELECT COALESCE(SUM(amount),0) amount FROM finance_stage_deductions WHERE expense_id=:id', { id: expenseId }, tx);
  const legacy = await D.rows("SELECT d.snapshot FROM finance_distributions d WHERE d.status='approved' AND NOT EXISTS(SELECT 1 FROM finance_distribution_stages s WHERE s.distribution_id=d.id)", {}, tx);
  return D.cents(used.amount) + legacy.reduce((n, r) => n + (D.json(r.snapshot).expenses || []).filter(e => e.id === expenseId).reduce((sum, e) => sum + D.cents(e.amount), 0), 0);
}
async function list(tx) {
  const rows = await D.rows(`SELECT e.*,u.name employee_name,u.name payer_name,p.funding_pool,p.recipient_name,p.payer_id,p.arrangement,p.schedule,p.card_schedule,p.card_label,p.recoverable,p.planned_account_id,p.reporting_period,
    COALESCE((SELECT SUM(pay.amount) FROM finance_effective_payments pay WHERE pay.expense_id=e.id),0) paid,
    COALESCE((SELECT SUM(c.amount) FROM finance_plan_card_payments c WHERE c.expense_id=e.id),0) card_paid
    FROM finance_expenses e JOIN users u ON u.id=e.requester_id LEFT JOIN finance_expense_plans p ON p.expense_id=e.id ORDER BY e.expense_date DESC,e.id`, {}, tx);
  for (const row of rows) {
    row.expense_scope = row.project_id ? 'project' : row.funding_pool === 'reserve' && row.recoverable ? 'legacy_reserve_advance' : 'general_company';
    row.classification = row.review_classification === 'zeroone_maintenance' ? 'ZeroOne Maintenance' : row.expense_scope === 'project' ? 'Project expense' : row.expense_scope === 'legacy_reserve_advance' ? 'Legacy reserve advance' : 'General company expense';
    row.deducted = D.money(await deducted(row.id, tx)); row.deductibleRemaining = D.money(Math.max(0, D.cents(row.amount) - D.cents(row.deducted)));
    row.remaining = D.money(Math.max(0, D.cents(row.amount) - D.cents(row.paid)));
    row.payment_status = ['rejected', 'cancelled'].includes(row.status) ? row.status : Number(row.remaining) === 0 ? 'paid' : Number(row.paid) > 0 ? 'partially_paid' : 'unpaid';
    row.schedule = D.json(row.schedule) || []; row.card_schedule = D.json(row.card_schedule) || [];
    row.card_remaining = D.money(Math.max(0, row.card_schedule.reduce((n, r) => n + D.cents(r.amount) + D.cents(r.interest) + D.cents(r.fees), 0) - D.cents(row.card_paid)));
  }
  return rows;
}
module.exports = { create, cardPayment, deducted, list, schedule, companyPlan, saveReviewPlan };
