const assert = require('node:assert/strict');
module.exports = async ({ D, S, actors, api, today, contractFile }) => {
 const actor = actors.alriza, banks = require('./corporate-banks'), PAY = require('./workflow-payments'), W = require('./workflow'), EX = require('./workflow-expenses'), creator = require('./workflow-create-project');
 const client = (await creator.options(actor)).clients[0];
 const php = await S.account(actor, { name: 'Corporate PHP fixture', kind: 'bank', currency: 'PHP', ledgerCode: '1010' });
 const usd = await S.account(actor, { name: 'Corporate USD fixture', kind: 'bank', currency: 'USD', ledgerCode: '1010' });
 await banks.configure(actor, 'PHP', php.id); await banks.configure(actor, 'USD', usd.id);
 await assert.rejects(banks.configure(actor, 'PHP', usd.id), /same currency/);
 await assert.rejects(banks.configure(actors.paul, 'PHP', php.id), /Only Alriza/);
 const project = await creator.create(actor, { clientId: client.id, title: 'Corporate bank checks', type: 'subscription', currency: 'PHP', developmentFee: '1000.00', monthlyFee: '100.00', goLiveOn: today, monthlyMethod: 'external', requestKey: D.id() }, contractFile);
 const unfunded = await creator.create(actor, { clientId: client.id, title: 'No collected payment', type: 'project', currency: 'PHP', developmentFee: '1000.00', requestKey: D.id() }, contractFile);
 const expenseInput = { description: 'Corporate bank project cost', amount: '100.00', currency: 'PHP', expenseDate: today, category: 'hosting', paymentMethod: 'bank', recipientName: 'Fixture supplier', fundingPool: 'project', solutionType: 'project', projectId: unfunded.id, paymentAccountId: php.id, arrangement: 'full', dueOn: today, reference: 'CORPORATE-EXPENSE', requestKey: D.id() };
 await assert.rejects(EX.create(actor, expenseInput), /confirmed collected payment/);
 assert.equal(await S.accountBalance(php.id), '0.00');
 const paymentInput = { stageKey: 'setup', amount: '1000.00', date: today, reference: 'CORPORATE-PHP-COLLECTION', requestKey: D.id() };
 await assert.rejects(PAY.record(actor, project.id, { ...paymentInput, accountId: usd.id }), /AUB Peso/);
 await PAY.record(actor, project.id, paymentInput); await PAY.record(actor, project.id, paymentInput);
 assert.equal(await S.accountBalance(php.id), '1000.00');
 assert.equal(await S.accountBalance(usd.id), '0.00');
 await assert.rejects(PAY.record(actor, project.id, { ...paymentInput, requestKey: D.id() }), /remaining|already recorded/);
 const monthly = { stageKey: `monthly:${today.slice(0,7)}`, amount: '100.00', date: today, reference: 'CORPORATE-PHP-MONTH', requestKey: D.id() };
 await PAY.record(actor, project.id, monthly); await PAY.record(actor, project.id, monthly);
 assert.equal(await S.accountBalance(php.id), '1100.00');
 const usdProject = await creator.create(actor, { clientId: client.id, title: 'USD corporate bank checks', type: 'subscription', currency: 'USD', developmentFee: '100.00', monthlyFee: '20.00', goLiveOn: today, monthlyMethod: 'external', requestKey: D.id() }, contractFile);
 await PAY.record(actor, usdProject.id, { ...paymentInput, amount: '100.00', reference: 'CORPORATE-USD-COLLECTION', requestKey: D.id() });
 await PAY.record(actor, usdProject.id, { ...monthly, amount: '20.00', reference: 'CORPORATE-USD-MONTH', requestKey: D.id() });
 assert.equal(await S.accountBalance(usd.id), '120.00');
 await assert.rejects(EX.create(actor, { ...expenseInput, projectId: project.id, solutionType: 'hybrid' }), /solution type/);
 await assert.rejects(EX.create(actor, { ...expenseInput, projectId: project.id, solutionType: 'subscription', paymentAccountId: usd.id }), /expense currency/);
 const expense = await EX.create(actor, { ...expenseInput, projectId: project.id, solutionType: 'subscription' });
 await S.reviewExpense(actor, expense.id, { status: 'approved', selfApproval: true, reason: 'Review corporate bank test expense' });
 assert.equal(await S.accountBalance(php.id), '1100.00', 'Assignment and approval cannot reduce cash');
 const paying = { kind: 'supplier', expenseId: expense.id, accountId: php.id, amount: '100.00', date: today, reference: 'CORPORATE-EXPENSE-PAID', requestKey: D.id() };
 await S.pay(actor, paying); await S.pay(actor, paying);
 assert.equal(await S.accountBalance(php.id), '1000.00');
 const movementsBefore = await D.one('SELECT COUNT(*) count FROM finance_movements');
 await S.syncPendingAccounting(actor); await S.syncPendingAccounting(actor);
 assert.equal((await D.one('SELECT COUNT(*) count FROM finance_movements')).count, movementsBefore.count, 'Accounting sync must never duplicate bank movements');
 const data = await W.data(actor, { year: today.slice(0,4), currency: 'PHP' });
 const peso = data.bankMonitoring.find(b => b.currency === 'PHP'), dollar = data.bankMonitoring.find(b => b.currency === 'USD');
 assert.equal(peso.balance, '1000.00'); assert.equal(peso.income, '1100.00'); assert.equal(peso.expenses, '100.00'); assert.equal(dollar.balance, '120.00');
 assert(peso.history.some(h => h.billingPeriod === today.slice(0,7) && h.client === client.name && h.project === 'Corporate bank checks'));
 const summary = data.projects.find(p => p.id === project.id);
 assert.equal(summary.paidExpenses, '100.00'); assert.equal(summary.expenses[0].planned_account_id, php.id);
 const receipt = await D.one("SELECT id FROM finance_project_receipts WHERE reference='CORPORATE-PHP-COLLECTION'");
 assert.equal((await D.one("SELECT COUNT(*) count FROM finance_movements WHERE source_key=:source", { source: `PROJECT-RECEIPT:${receipt.id}` })).count, 1);
 assert.equal((await D.one("SELECT COUNT(*) count FROM finance_journals WHERE source_key=:source AND status='posted'", { source: `PROJECT-RECEIPT:${receipt.id}` })).count, 1);
 const response = await api(actor, '/api/admin/finance/workspace?currency=USD'); assert.equal(response.status, 200);
 const path = '/api/admin/finance/workspace/bank-collections/sync';
 assert.equal((await api(actors.paul, path, {})).status, 403);
 assert.equal((await api(actor, path, {})).status, 204);
 const bankBills = [];
 for (const [currency, account] of [['PHP', php], ['USD', usd]]) {
  const deal = await creator.create(actor, {
   clientId: client.id, title: 'Savings sync ' + currency, type: 'subscription',
   currency, developmentFee: '100.00', monthlyFee: '0.00', requestKey: D.id()
  }, contractFile);
  const bill = await PAY.bill(actor, deal.id, { stageKey: 'setup', issuedOn: today, dueOn: today });
  const reference = 'SAVINGS-SYNC-' + currency;
  const confirmed = await api(actors.paul, '/api/admin/billing/' + bill.id + '/paid', {
   confirmed: true, paymentDetails: { paymentMode: 'bank', paymentDate: today, reference }
  });
  assert.equal(confirmed.status, 200, await confirmed.clone().text());
  bankBills.push({ currency, account, bill, projectId: deal.id, reference, before: D.cents(await S.accountBalance(account.id)) });
 }
 const synced = await Promise.all([api(actor, path, {}), api(actor, path, {})]);
 for (const response of synced) assert.equal(response.status, 204, await response.clone().text());
 for (const { currency, account, bill, projectId, reference, before } of bankBills) {
  assert.equal(D.cents(await S.accountBalance(account.id)), before + 10000);
  const movements = await D.rows('SELECT account_id,project_id,currency FROM finance_movements WHERE reference=:reference', { reference });
  assert.deepEqual(movements, [{ account_id: account.id, project_id: projectId, currency }]);
  assert.equal((await D.one('SELECT COUNT(*) n FROM finance_invoice_payments WHERE billing_id=:id', { id: bill.id })).n, 1);
 }
 const expenseReviewInput = { ...expenseInput, fundingPool: 'reserve', projectId: null, solutionType: null };
 const newExpense = { ...expenseReviewInput, reference: 'REVIEW-PROJECT', requestKey: D.id() };
 const reassigned = await EX.create(actor, newExpense);
 const reviewPath = id => '/api/admin/finance/workspace/expenses/' + id + '/review';
 const projectReview = { status: 'under_review', solutionType: 'subscription', projectId: project.id, reason: 'Charge to the subscription project' };
 assert.equal((await api(actor, reviewPath(reassigned.id), { ...projectReview, projectId: usdProject.id })).status, 400);
 assert.equal((await api(actor, reviewPath(reassigned.id), { ...projectReview, solutionType: 'hybrid' })).status, 400);
 assert.equal((await api(actor, reviewPath(reassigned.id), projectReview)).status, 200);
 const pending = (await EX.list()).find(row => row.id === reassigned.id);
 assert.equal(pending.project_id, project.id);
 assert.equal(pending.funding_pool, 'project');
 assert.equal(pending.status, 'under_review');
 assert.equal((await EX.create(actor, newExpense)).id, reassigned.id);
 const approved = await api(actor, reviewPath(reassigned.id), { ...projectReview, status: 'approved', selfApproval: true });
 assert.equal(approved.status, 200, await approved.clone().text());
 assert.equal((await D.one('SELECT project_id FROM finance_journals WHERE source_key=:source', { source: 'EXP:' + reassigned.id })).project_id, project.id);
 await assert.rejects(D.run('UPDATE finance_expenses SET project_id=NULL WHERE id=:id', { id: reassigned.id }), /immutable/);

 const maintenance = await EX.create(actor, { ...expenseReviewInput, reference: 'REVIEW-MAINTENANCE', requestKey: D.id() });
 assert.equal((await api(actor, reviewPath(maintenance.id), projectReview)).status, 200);
 const maintenanceReview = { status: 'rejected', solutionType: 'zeroone_maintenance', projectId: project.id, reason: 'Office maintenance duplicate' };
 assert.equal((await api(actor, reviewPath(maintenance.id), { ...maintenanceReview, reason: '' })).status, 400);
 assert.equal((await api(actor, reviewPath(maintenance.id), maintenanceReview)).status, 200);
 const declined = (await EX.list()).find(row => row.id === maintenance.id);
 assert.equal(declined.status, 'rejected');
 assert.equal(declined.project_id, null);
 assert.equal(declined.funding_pool, 'reserve');
 assert.equal(declined.classification, 'ZeroOne Maintenance');
 assert.equal(declined.reason, maintenanceReview.reason);
 const intake = { ...expenseReviewInput, deferPaymentPlan: true, employeeId: actor.id, reportingPeriod: today.slice(0, 7),
  reference: 'EXPENSE-REQUEST', requestKey: D.id() };
 const submitted = await EX.create(actor, intake);
 const getExpense = async () => (await EX.list()).find(row => row.id === submitted.id);
 const request = await getExpense();
 assert.equal(request.requester_id, actor.id);
 assert.equal(request.reporting_period, intake.reportingPeriod);
 assert.equal(request.arrangement, 'pending');
 assert.equal(request.project_id, null);
 assert.equal(request.planned_account_id, null);
 const decision = { status: 'approved', selfApproval: true, reason: 'Reviewed receipt' };
 assert.equal((await api(actor, reviewPath(submitted.id), decision)).status, 400);
 const inReview = await api(actor, reviewPath(submitted.id), { ...decision, status: 'under_review' });
 assert.equal(inReview.status, 200, await inReview.clone().text());
 assert.equal((await getExpense()).arrangement, 'pending');
 const plan = { fundingSource: 'saas_software', arrangement: 'installment', paymentAccountId: php.id,
  schedule: [{ amount: '40.00', dueOn: today }, { amount: '60.00', dueOn: today }] };
 assert.equal((await api(actor, reviewPath(submitted.id), { ...decision, projectId: unfunded.id, paymentPlan: plan })).status, 400);
 assert.equal((await api(actor, reviewPath(submitted.id), { ...decision, projectId: unfunded.id,
  paymentPlan: { ...plan, fundingSource: 'custom_software' } })).status, 409);
 assert.equal((await api(actor, reviewPath(submitted.id), { ...decision, projectId: project.id,
  paymentPlan: { ...plan, paymentAccountId: usd.id } })).status, 400);
 const balance = await S.accountBalance(php.id);
 const approvedPlan = await api(actor, reviewPath(submitted.id), { ...decision, projectId: project.id, paymentPlan: plan });
 assert.equal(approvedPlan.status, 200, await approvedPlan.clone().text());
 const approvedRequest = await getExpense();
 assert.equal(approvedRequest.reporting_period, intake.reportingPeriod);
 assert.equal(approvedRequest.status, 'approved');
 assert.equal(approvedRequest.project_id, project.id);
 assert.equal(approvedRequest.planned_account_id, php.id);
 assert.equal(approvedRequest.arrangement, 'installment');
 assert.deepEqual(approvedRequest.schedule.map(row => row.amount), ['40.00', '60.00']);
 assert.equal(await S.accountBalance(php.id), balance);
 assert.equal((await EX.create(actor, intake)).id, submitted.id);
 const reserveExpense = await EX.create(actor, { ...intake, reference: 'ZEROONE-FUNDS-EXPENSE', requestKey: D.id() });
 const reserveBalance = async () => Math.round(Number((await W.data(actor, { year: today.slice(0,4) })).funds.reserve) * 100);
 const reserveBefore = await reserveBalance();
 const reserveApproval = await api(actor, reviewPath(reserveExpense.id), { ...decision, paymentPlan: {
  fundingSource: 'zeroone_funds', paymentAccountId: php.id, arrangement: 'full', dueOn: today
 } });
 assert.equal(reserveApproval.status, 200, await reserveApproval.clone().text());
 assert.equal(await reserveBalance(), reserveBefore);
 assert.equal((await EX.list()).find(row => row.id === reserveExpense.id).funding_pool, 'reserve');
 await S.pay(actor, { kind: 'supplier', expenseId: reserveExpense.id, accountId: php.id, amount: '40.00',
  date: today, reference: 'ZEROONE-FUNDS-PAYMENT', requestKey: D.id() });
 assert.equal(await reserveBalance(), reserveBefore - 4000);
 const monthlyExpense = await EX.create(actor, { ...intake, reference: 'SAAS-MONTHLY-EXPENSE', requestKey: D.id() });
 const monthlyBalance = async () => Math.round(Number((await W.data(actor, { year: today.slice(0, 4) })).funds.monthly) * 100);
 const monthlyBefore = await monthlyBalance(), reserveAfter = await reserveBalance();
 const monthlyApproval = await api(actor, reviewPath(monthlyExpense.id), { ...decision, paymentPlan: {
  fundingSource: 'saas_monthly_income', paymentAccountId: php.id, arrangement: 'full', dueOn: today
 } });
 assert.equal(monthlyApproval.status, 200, await monthlyApproval.clone().text());
 assert.equal((await EX.list()).find(row => row.id === monthlyExpense.id).funding_pool, 'saas_monthly');
 assert.equal(await monthlyBalance(), monthlyBefore);
 await S.pay(actor, { kind: 'supplier', expenseId: monthlyExpense.id, accountId: php.id, amount: '30.00',
  date: today, reference: 'SAAS-MONTHLY-PAYMENT', requestKey: D.id() });
 assert.equal(await monthlyBalance(), monthlyBefore - 3000);
 assert.equal(await reserveBalance(), reserveAfter);
 const fallbackBank = await S.account(actor, { name: 'Fallback USD test bank', kind: 'bank', currency: 'USD', ledgerCode: '1010' });
 const cash = await S.account(actor, { name: 'Fallback USD test cash', kind: 'cash', currency: 'USD', ledgerCode: '1000' });
 const fallbackProject = await creator.create(actor, {
  clientId: client.id, title: 'Unconfigured USD bank routing', type: 'subscription',
  currency: 'USD', developmentFee: '25.00', requestKey: D.id()
 }, contractFile);
 await D.run("DELETE FROM finance_corporate_banks WHERE currency='USD'");
 try {
  const payment = { ...paymentInput, amount: '25.00', reference: 'USD-FALLBACK-COLLECTION', requestKey: D.id() };
  await assert.rejects(PAY.record(actor, fallbackProject.id, payment), /Select a USD receiving bank/);
  await assert.rejects(PAY.record(actor, fallbackProject.id, { ...payment, accountId: php.id }), /active USD bank/);
  await assert.rejects(PAY.record(actor, fallbackProject.id, { ...payment, accountId: cash.id }), /active USD bank/);
  await PAY.record(actor, fallbackProject.id, { ...payment, accountId: fallbackBank.id });
  assert.equal(await S.accountBalance(fallbackBank.id), '25.00');
  assert(!(await banks.destinations()).some(bank => bank.currency === 'USD'));
 } finally {
  await banks.configure(actor, 'USD', usd.id);
 }
 const projectBank = await S.account(actor, { name: 'Project USD test bank', kind: 'bank', currency: 'USD', ledgerCode: '1010' });
 const routedInput = { clientId: client.id, title: 'Project bank routing', type: 'subscription',
  currency: 'USD', developmentFee: '100.00', requestKey: D.id(), receivingAccountId: fallbackBank.id };
 await assert.rejects(creator.create(actor, { ...routedInput, receivingAccountId: php.id }, contractFile), /active USD bank/);
 const routed = await creator.create(actor, routedInput, contractFile);
 const projects = require('./workflow-projects');
 const routedBill = await PAY.bill(actor, routed.id, { stageKey: 'setup', issuedOn: today, dueOn: today });
 const payment = { stageKey: 'setup', amount: '40.00', date: today, reference: 'USD-PROJECT-BANK-1', requestKey: D.id(), billingId: routedBill.id };
 await assert.rejects(PAY.record(actor, routed.id, { ...payment, accountId: usd.id }), /receiving bank saved on this project/);
 await PAY.record(actor, routed.id, payment);
 const beforeEdit = await projects.project(routed.id);
 assert.equal(beforeEdit.receivingAccountId, fallbackBank.id);
 await creator.update(actor, routed.id, {
  ...routedInput, expectedHash: beforeEdit.document_hash, requestKey: D.id(), receivingAccountId: projectBank.id
 });
 const history = await require('./project-activity').history(routed.id, 1);
 assert(history.entries.some(entry => entry.changes?.some(change =>
  change.field === 'receivingAccountId' && change.before === 'Fallback USD test bank' && change.after === 'Project USD test bank')));
 const verified = await api(actor, '/api/admin/billing/' + routedBill.id + '/paid', {
  confirmed: true, paymentDetails: { paymentMode: 'bank', paymentDate: today, reference: 'USD-PROJECT-BANK-2' }
 });
 assert.equal(verified.status, 200, await verified.clone().text());
 await PAY.syncBankCollections(actor);
 const allocations = await D.rows('SELECT account_id,amount FROM finance_invoice_payments WHERE billing_id=:id ORDER BY amount', { id: routedBill.id });
 assert.deepEqual(allocations, [
  { account_id: fallbackBank.id, amount: '40.00' }, { account_id: projectBank.id, amount: '60.00' }
 ]);
 assert.equal((await banks.destinations()).find(bank => bank.currency === 'USD').account_id, usd.id);
 console.log('Corporate bank checks passed: currency routing, monthly receipts, funded-project expenses, actual payments, idempotency, accounting sync and distinct bank histories.');
};
