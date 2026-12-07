const assert = require('node:assert/strict');
module.exports = async ({ D, S, actors, today }) => {
 const actor = actors.alriza, EX = require('./workflow-expenses'), W = require('./workflow'), V = require('./views');
 const originalStatuses = await D.rows('SELECT id,status FROM finance_projects');
 // Only the disposable test schema is changed. No active projects are available during these checks.
 await D.run("UPDATE finance_projects SET status='closed'");
 try {
  const projects = await require('./workflow-projects').projects();
  assert(!projects.some(project => project.active));
  for (const currency of ['PHP', 'USD']) {
   const bank = await S.account(actor, { name: `General expense ${currency} fixture`, kind: 'bank', currency, ledgerCode: '1010' });
   await require('./corporate-banks').configure(actor, currency, bank.id);
   const expenseInput = { description: `${currency} office and hosting cost without a project`, amount: '60.00', currency, expenseDate: today, category: 'office', paymentMethod: 'bank', recipientName: 'General expense supplier', fundingPool: 'reserve', paymentAccountId: bank.id, arrangement: 'installment', schedule: [{ amount: '30.00', dueOn: today }, { amount: '30.00', dueOn: today }], reference: `GENERAL-${currency}-COST`, requestKey: D.id(), projectId: 'stale-project-selection', solutionType: 'project', recoverable: true };
   const expense = await EX.create(actor, expenseInput); await EX.create(actor, expenseInput);
   const saved = await D.one('SELECT project_id FROM finance_expenses WHERE id=:id', { id: expense.id });
   assert.equal(saved.project_id, null);
   assert.equal(Number((await D.one('SELECT recoverable FROM finance_expense_plans WHERE expense_id=:id', { id: expense.id })).recoverable), 0);
   assert.equal(await S.accountBalance(bank.id), '0.00', 'Recording a general expense requires no collected project income');
   const period = { currency, year: today.slice(0, 4) };
   const submitted = await W.data(actor, period);
   assert(submitted.expenses.some(row => row.id === expense.id && row.status === 'submitted'));
   assert(!submitted.generalCompanyExpenses.some(row => row.id === expense.id));
   await S.reviewExpense(actor, expense.id, { status: 'under_review', reason: 'Review company expense' });
   assert(!(await W.data(actor, period)).generalCompanyExpenses.some(row => row.id === expense.id));
   await S.reviewExpense(actor, expense.id, { status: 'approved', selfApproval: true, reason: 'Approve general company expense without projects' });
   const approved = (await W.data(actor, period)).generalCompanyExpenses.find(row => row.id === expense.id);
   assert.equal(approved?.payment_status, 'unpaid');
   assert.equal(await S.accountBalance(bank.id), '0.00', 'Approval must not debit the bank');
   const paying = { kind: 'supplier', expenseId: expense.id, accountId: bank.id, amount: '30.00', date: today, reference: `GENERAL-${currency}-PAID-1`, requestKey: D.id() };
   await assert.rejects(S.pay(actor, paying), /insufficient recorded funds/);
   // Existing company funds, independently of any project or owner allocation.
   await S.cashMovement(actor, { kind: 'capital', accountId: bank.id, currency, amount: '100.00', date: today, reference: `GENERAL-${currency}-EXISTING-FUNDS`, description: 'Company funds available without an active project', contraCode: '3000', requestKey: D.id() });
   await S.pay(actor, paying); await S.pay(actor, paying);
   assert.equal(await S.accountBalance(bank.id), '70.00');
   let listed = (await EX.list()).find(e => e.id === expense.id);
   assert.equal(listed.expense_scope, 'general_company'); assert.equal(listed.payment_status, 'partially_paid');
   await S.pay(actor, { ...paying, reference: `GENERAL-${currency}-PAID-2`, requestKey: D.id() });
   assert.equal(await S.accountBalance(bank.id), '40.00');
   listed = (await EX.list()).find(e => e.id === expense.id);
   assert.equal(listed.payment_status, 'paid'); assert.equal(listed.paid, '60.00');
   await assert.rejects(S.pay(actor, { ...paying, reference: `GENERAL-${currency}-EXTRA`, requestKey: D.id() }), /exceeds/);
   const payments = await D.rows('SELECT * FROM finance_effective_payments WHERE expense_id=:id', { id: expense.id });
   assert.equal(payments.length, 2); assert(payments.every(pay => pay.project_id === null && pay.account_id === bank.id));
   for (const pay of payments) {
    assert.equal((await D.one('SELECT COUNT(*) count FROM finance_movements WHERE source_key=:source', { source: `PAY:${pay.id}` })).count, 1);
    const journal = await D.one('SELECT * FROM finance_journals WHERE source_key=:source', { source: `PAY:${pay.id}` });
    assert.equal(journal.kind, 'cash_disbursement'); assert.equal(journal.project_id, null); assert.equal(journal.status, 'posted');
   }
   const approvalJournal = await D.one('SELECT id FROM finance_journals WHERE source_key=:source', { source: `EXP:${expense.id}` });
   const lines = await D.rows('SELECT account_code FROM finance_journal_lines WHERE journal_id=:id', { id: approvalJournal.id });
   const mappings = D.json((await D.one('SELECT mappings FROM finance_settings WHERE id=1')).mappings);
   assert(lines.some(line => line.account_code === mappings.operating_expense));
   const data = await W.data(actor, { currency, year: today.slice(0,4), projectId: originalStatuses[0]?.id || '' });
   assert(data.generalCompanyExpenses.some(e => e.id === expense.id), 'Company history must not depend on the selected project filter');
   const history = data.bankMonitoring.find(bank => bank.currency === currency).history;
   assert.equal(history.filter(row => row.expenseId === expense.id && row.classification === 'General company expense').length, 2);
   assert(!data.projects.some(project => project.expenses.some(e => e.id === expense.id)), 'General company costs cannot enter an individual project allocation');
   const ledger = await V.report(actor, 'general_ledger', { currency, search: paying.reference });
   assert.equal(ledger.records.length, 2, 'Actual payment posts one balanced pair of ledger lines');
  }
 } finally {
  for (const project of originalStatuses) await D.run('UPDATE finance_projects SET status=:status WHERE id=:id', project);
 }
 console.log('General company expense checks passed: no active projects or project income required, general classification, two currencies, partial/full payments, duplicate protection, bank history and posted journals.');
};
