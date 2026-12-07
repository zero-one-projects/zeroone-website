const D = require('./db'), S = require('./service'), E = require('./engine'), P = require('./workflow-projects'), X = require('./workflow-expenses'), C = require('./entry-controls');
const { projectExpenseDeductions } = require('../../../web/src/utils/payoutExpenseDeductions.mjs');
const { activeStageAllocations, projectStageAllocations, sourceKeys } = require('./payout-claims');
const sumDeductions = expenses => expenses.reduce((sum, expense) => sum + D.cents(expense.amount), 0);

async function automaticDeductions(project, collectionCents, tx) {
  const expenses = await D.rows(`SELECT e.id,e.project_id,e.status,e.currency,e.description,e.expense_date,e.amount,p.funding_pool,p.recoverable
    FROM finance_expenses e LEFT JOIN finance_expense_plans p ON p.expense_id=e.id
    WHERE e.project_id=:project AND e.status='approved' AND e.currency=:currency`,
    { project: project.id, currency: project.currency }, tx);
  for (const expense of expenses) {
    expense.deductibleRemaining = D.money(Math.max(0, D.cents(expense.amount) - await X.deducted(expense.id, tx)));
  }
  return projectExpenseDeductions(expenses, project, collectionCents);
}

async function available(projectId, stageKey, tx) {
  if (stageKey.startsWith('monthly:')) D.fail('Monthly subscription and maintenance receipts are excluded from owner sharing.');
  const stages = await D.rows("SELECT s.sources FROM finance_distribution_stages s JOIN finance_distributions d ON d.id=s.distribution_id WHERE d.project_id=:id AND d.status='approved'", { id: projectId }, tx);
  const used = new Set(stages.flatMap(s => D.json(s.sources).map(r => r.key)));
  const legacy = await D.one("SELECT approved_at FROM finance_distributions d WHERE project_id=:id AND status IN ('approved','superseded') AND NOT EXISTS(SELECT 1 FROM finance_distribution_stages s WHERE s.distribution_id=d.id) ORDER BY approved_at DESC LIMIT 1", { id: projectId }, tx);
  return (await P.collections(await P.projects(tx), tx)).filter(r => r.projectId === projectId && r.stageKey === stageKey && !r.monthly && r.allocated && !r.historical && !r.reviewWarning && !used.has(r.key) && (!legacy || new Date(r.enteredAt) > new Date(legacy.approved_at)));
}
async function validateDeductions(project, selections, tx, lock = false) {
  if (!Array.isArray(selections) || selections.length > 100) D.fail('Choose approved expenses to deduct.');
  const result = [], seen = new Set();
  for (const selected of [...selections].sort((a, b) => String(a.expenseId).localeCompare(String(b.expenseId)))) {
    if (seen.has(selected.expenseId)) D.fail('An expense can appear only once in this allocation.'); seen.add(selected.expenseId);
    const expense = await D.one(`SELECT e.*,p.funding_pool,p.recoverable FROM finance_expenses e LEFT JOIN finance_expense_plans p ON p.expense_id=e.id WHERE e.id=:id ${lock ? 'FOR UPDATE' : ''}`, { id: selected.expenseId }, tx);
    if (!expense || expense.status !== 'approved' || expense.currency !== project.currency || !(expense.project_id === project.id || expense.funding_pool === 'reserve' && expense.recoverable)) D.fail('Choose an approved expense for this project or an eligible company-reserve recovery.');
    const amount = D.cents(selected.amount), used = await X.deducted(expense.id, tx);
    if (!amount || amount + used > D.cents(expense.amount)) D.fail('Deduction exceeds the remaining expense amount. An expense amount cannot be deducted twice.', 409);
    if (expense.recoverable && expense.funding_pool === 'reserve') {
      const paid = await D.one('SELECT COALESCE(SUM(amount),0) amount FROM finance_effective_payments WHERE expense_id=:id', { id: expense.id }, tx);
      if (amount + used > D.cents(paid.amount)) D.fail('Reserve recovery cannot exceed the amount already paid by the company.');
    }
    result.push({ id: expense.id, amount: D.money(amount), description: expense.description, reserveRecovery: Boolean(expense.recoverable && expense.funding_pool === 'reserve') });
  }
  return result;
}
async function calculate(actor, projectId, input) {
  C.financeActor(actor);
  return D.sequelize.transaction({ logging: false }, async tx => {
    await D.one('SELECT id FROM finance_projects WHERE id=:id FOR UPDATE', { id: projectId }, tx);
    const project = await P.project(projectId, tx), purpose = require('./workflow-payments').stage(project, input.stageKey);
    if (purpose.monthly) D.fail('Monthly income is excluded from owner payouts.');
    if (!Array.isArray(input.sourceKeys) || !input.sourceKeys.length || new Set(input.sourceKeys).size !== input.sourceKeys.length) D.fail('Select the confirmed collections to allocate once.');
    const selected = new Set(input.sourceKeys);
    const claims = activeStageAllocations(await projectStageAllocations(projectId, tx));
    const conflict = claims.find(allocation => sourceKeys(allocation).some(key => selected.has(key)));
    if (conflict) D.fail(conflict.status === 'approved'
      ? 'A selected payment already has an approved payout allocation.'
      : 'A selected payment already has a payout allocation awaiting review.', 409);
    const candidates = await available(projectId, purpose.stageKey, tx);
    const sources = input.sourceKeys.map(key => candidates.find(r => r.key === key));
    if (sources.some(r => !r || r.currency !== project.currency)) D.fail('A selected collection is unallocated, historical, already shared or no longer eligible.', 409);
    if (new Set(sources.map(r => r.accountId)).size !== 1) D.fail('Choose collections from one receiving account per allocation.');
    const gross = sources.reduce((n, r) => n + D.cents(r.amount), 0), fee = sources.reduce((n, r) => n + D.cents(String(r.fee || 0)), 0);
    const approvedExpenses = await automaticDeductions(project, gross - fee, tx);
    const reserveRecoveries = (await validateDeductions(project, input.deductions || [], tx)).filter(expense => expense.reserveRecovery);
    const expenses = [...approvedExpenses, ...reserveRecoveries];
    const settings = await require('../master-data/payout-settings').get(tx);
    if (input.shareRevision !== undefined && input.shareRevision !== settings.revision) {
      D.fail('Payout shares changed. Refresh the page and calculate again.', 409);
    }
    const rule = Object.fromEntries(settings.recipients.map(recipient => [recipient.key, recipient.percentage]));
    const result = E.allocation(D.money(gross), D.money(sumDeductions(expenses) + fee), rule, Object.keys(rule));
    const owners = settings.recipients.filter(recipient => recipient.key !== 'reserve')
      .map(({ id, key, name }) => ({ id, key, name }));
    const snapshot = { ...result, owners, expenses, documentHash: project.document_hash, stageKey: purpose.stageKey, stageName: purpose.name, processingFee: D.money(fee), accountId: sources[0].accountId };
    const reason = D.text(input.reason ?? '', 'allocation reason', 2000, false) ||
      'Calculated from confirmed collections and approved expenses.';
    const id = D.id(), previous = await D.one('SELECT COALESCE(MAX(version),0) version FROM finance_distributions WHERE project_id=:id', { id: projectId }, tx);
    await S.insert('finance_distributions', { id, project_id: projectId, version: Number(previous.version) + 1, basis_kind: 'collected', basis_amount: result.basis, deductible_amount: result.deductible, net_amount: result.net, snapshot: JSON.stringify(snapshot), status: 'for_review', reason }, tx);
    await D.run('INSERT INTO finance_distribution_stages (distribution_id,project_id,stage_key,sources,processing_fee) VALUES (:id,:project,:stage,:sources,:fee)', { id, project: projectId, stage: purpose.stageKey, sources: JSON.stringify(sources), fee: D.money(fee) }, tx);
    await D.audit(actor, 'project.stage_allocation_calculated', 'distribution', id, null, snapshot, reason, tx, projectId);
    return { id, snapshot };
  });
}
async function approve(actor, id, input) {
  C.financeActor(actor);
  const link = await D.one('SELECT * FROM finance_distribution_stages WHERE distribution_id=:id', { id });
  if (!link) D.fail('Milestone/setup allocation not found.', 404);
  return D.sequelize.transaction({ logging: false }, async tx => {
    await D.one('SELECT id FROM finance_projects WHERE id=:id FOR UPDATE', { id: link.project_id }, tx);
    const record = await D.one('SELECT * FROM finance_distributions WHERE id=:id FOR UPDATE', { id }, tx);
    if (record.status === 'approved') return record;
    if (record.status !== 'for_review') D.fail('This allocation is not awaiting review.');
    const claims = activeStageAllocations(await projectStageAllocations(link.project_id, tx));
    if (!claims.some(allocation => allocation.id === id)) {
      D.fail('A payment in this draft already belongs to another payout allocation.', 409);
    }
    const project = await P.project(link.project_id, tx), snapshot = D.json(record.snapshot), sources = D.json(link.sources), eligible = await available(project.id, link.stage_key, tx);
    for (const source of sources) {
      const current = eligible.find(r => r.key === source.key);
      if (!current || D.cents(current.amount) !== D.cents(source.amount) || D.cents(String(current.fee || 0)) !== D.cents(String(source.fee || 0))) D.fail('Payment sources changed or were already allocated. Discard this draft and calculate again.', 409);
    }
    const currentDeductions = await automaticDeductions(project, D.cents(snapshot.basis) - D.cents(snapshot.processingFee || '0'), tx);
    const savedDeductions = new Map(snapshot.expenses.filter(expense => !expense.reserveRecovery).map(expense => [expense.id, D.cents(expense.amount)]));
    if (savedDeductions.size !== currentDeductions.length || currentDeductions.some(expense => savedDeductions.get(expense.id) !== D.cents(expense.amount))) {
      D.fail('Approved project expenses changed. Discard this draft and calculate again.', 409);
    }
    const expenses = await validateDeductions(project, snapshot.expenses.map(e => ({ expenseId: e.id, amount: e.amount })), tx, true);
    await require('./payout-balance').assertAllocation(project.id, snapshot.net, sumDeductions(expenses.filter(expense => expense.reserveRecovery)), tx);
    for (const expense of expenses) await D.run('INSERT INTO finance_stage_deductions (id,distribution_id,expense_id,amount,reserve_recovery) VALUES (:id,:distribution,:expense,:amount,:reserve)', { id: D.id(), distribution: id, expense: expense.id, amount: expense.amount, reserve: expense.reserveRecovery }, tx);
    const reason = D.text(input.reason, 'approval reason');
    await D.run("UPDATE finance_distributions SET status='approved',approved_by=:actor,approved_at=NOW(3) WHERE id=:id", { id, actor: actor.id }, tx);
    const settings = await D.one('SELECT * FROM finance_settings WHERE id=1', {}, tx), mapping = D.json(settings.mappings);
    const amount = Object.entries(snapshot.amounts).filter(([key]) => key !== 'reserve').reduce((n, [, value]) => n + D.cents(value), 0);
    if (amount && settings.reviewed && mapping.owner_allocation_debit && mapping.owner_payout) await S.journal(actor, { projectId: project.id, date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }), currency: project.currency, reference: `DIST:${id}`, sourceKey: `DIST:${id}`, kind: 'general', description: reason, post: true, lines: [{ account_code: mapping.owner_allocation_debit, debit: D.money(amount), credit: 0 }, { account_code: mapping.owner_payout, debit: 0, credit: D.money(amount) }] }, tx);
    await D.audit(actor, 'project.stage_allocation_approved', 'distribution', id, { status: record.status }, snapshot, reason, tx, project.id);
    for (const owner of snapshot.owners) if (D.cents(snapshot.amounts[owner.key] || '0')) await D.notify(owner.id, 'earnings_approved', 'Milestone / setup share approved', `${project.title} — ${snapshot.stageName}: ${project.currency} ${snapshot.amounts[owner.key]}`, '/admin/my/earnings', `stage-allocation:${id}:${owner.id}`, tx);
    return { id };
  });
}
async function discard(actor, id) {
  C.financeActor(actor);
  const link = await D.one('SELECT project_id FROM finance_distribution_stages WHERE distribution_id=:id', { id });
  if (!link) D.fail('Milestone/setup allocation not found.', 404);
  return D.sequelize.transaction({ logging: false }, async tx => {
    await D.one('SELECT id FROM finance_projects WHERE id=:id FOR UPDATE', { id: link.project_id }, tx);
    const record = await D.one('SELECT status FROM finance_distributions WHERE id=:id FOR UPDATE', { id }, tx);
    if (record.status === 'cancelled') return { id };
    if (record.status !== 'for_review') D.fail('Only a payout allocation awaiting review can be discarded.', 409);
    await D.run("UPDATE finance_distributions SET status='cancelled' WHERE id=:id", { id }, tx);
    await D.audit(actor, 'project.stage_allocation_discarded', 'distribution', id,
      { status: 'for_review' }, { status: 'cancelled' }, 'Payout draft discarded', tx, link.project_id);
    return { id };
  });
}
module.exports = { calculate, approve, discard, available };
