const assert = require('node:assert/strict');
module.exports = async ({ D, S, actors, today, contractFile }) => {
 const actor = actors.alriza, W = require('./workflow'), P = require('./workflow-projects'), PAY = require('./workflow-payments'), AL = require('./workflow-payouts'), EX = require('./workflow-expenses'), creator = require('./workflow-create-project');
 const client = (await creator.options(actor)).clients[0];
 const bank = await S.account(actor, { name: 'Payout collection limit fixture', kind: 'bank', currency: 'PHP', ledgerCode: '1010' });
 await require('./corporate-banks').configure(actor, 'PHP', bank.id);
 const project = await creator.create(actor, { clientId: client.id, title: 'Actual collections payout cap', type: 'project', currency: 'PHP', developmentFee: '10000.00', requestKey: D.id() }, contractFile);
 let data = await W.data(actor);
 assert.equal(data.projects.find(p => p.id === project.id).payoutEligible, false);
 const calculation = { stageKey: 'milestone:upfront', sourceKeys: ['not-a-payment'], deductions: [], shares: { paul: 35, khalid: 35, alriza: 10, reserve: 20 }, reason: 'Use only received cash' };
 await assert.rejects(AL.calculate(actor, project.id, calculation), /eligible/);
 await PAY.record(actor, project.id, { stageKey: calculation.stageKey, amount: '1000.00', date: today, reference: 'PAYOUT-CAP-PARTIAL', requestKey: D.id() });
 data = await W.data(actor);
 assert.equal(data.projects.find(p => p.id === project.id).payoutEligible, true);
 const receipt = (await P.collections(await P.projects())).find(r => r.reference === 'PAYOUT-CAP-PARTIAL');
 calculation.sourceKeys = [receipt.key];
 async function expense(reference, amount) {
  const expense = await EX.create(actor, { description: reference, amount, currency: 'PHP', expenseDate: today, category: 'hosting', paymentMethod: 'bank', recipientName: 'Fixture supplier', fundingPool: 'project', projectId: project.id, solutionType: 'project', paymentAccountId: bank.id, arrangement: 'full', dueOn: today, reference, requestKey: D.id() });
  await S.reviewExpense(actor, expense.id, { status: 'approved', selfApproval: true, reason: 'Approve project cost' });
  return expense;
 }
 const first = await expense('PAYOUT-CAP-COST-1', '100.00');
 const stale = await AL.calculate(actor, project.id, calculation);
 assert.equal(stale.snapshot.basis, '1000.00', 'Partial receipt, never the contract price');
 assert.equal(stale.snapshot.net, '900.00');
 assert.deepEqual(stale.snapshot.expenses.map(row => row.id), [first.id]);
 const second = await expense('PAYOUT-CAP-COST-2', '100.00');
 await assert.rejects(AL.approve(actor, stale.id, { reason: 'Try stale calculation after another cost' }), /Approved project expenses changed/);
 await assert.rejects(AL.calculate(actor, project.id, calculation), /awaiting review/);
 await AL.discard(actor, stale.id);
 const current = await AL.calculate(actor, project.id, calculation);
 assert.equal(current.snapshot.net, '800.00');
 assert(current.snapshot.expenses.some(row => row.id === second.id));
 await AL.approve(actor, current.id, { reason: 'Approve after all project costs' });
 await assert.rejects(AL.calculate(actor, project.id, calculation), /already has an approved payout allocation/);
 data = await W.data(actor);
 assert.equal(data.projects.find(p => p.id === project.id).payoutBalance.expenseFundingAvailable, '0.00');
 const pendingExpense = await EX.create(actor, { description: 'New expense after sharing', amount: '10.00', currency: 'PHP',
  expenseDate: today, category: 'hosting', paymentMethod: 'bank', recipientName: 'Fixture supplier', deferPaymentPlan: true,
  employeeId: actor.id, reportingPeriod: today.slice(0,7), reference: 'PAYOUT-CAP-EXPENSE-SOURCE', requestKey: D.id() });
 const expenseApproval = { status: 'approved', selfApproval: true, reason: 'Project funding test', projectId: project.id,
  paymentPlan: { fundingSource: 'custom_software', arrangement: 'full', paymentAccountId: bank.id, dueOn: today } };
 await assert.rejects(S.reviewExpense(actor, pendingExpense.id, expenseApproval), /insufficient collected funds/);
 const payout = { kind: 'earnings', distributionId: current.id, ownerId: actor.id, amount: '40.00', accountId: bank.id, date: today, reference: 'PAYOUT-CAP-OWNER-PART', requestKey: D.id() };
 await S.pay(actor, payout); await S.pay(actor, payout);
 await expense('PAYOUT-CAP-COST-3', '1000.00');
 await assert.rejects(S.pay(actor, { ...payout, reference: 'PAYOUT-CAP-BLOCKED', requestKey: D.id() }), /project funds actually collected/);
 await PAY.record(actor, project.id, { stageKey: calculation.stageKey, amount: '500.00', date: today, reference: 'PAYOUT-CAP-SECOND-PARTIAL', requestKey: D.id() });
 await S.pay(actor, { ...payout, reference: 'PAYOUT-CAP-OWNER-FINAL', requestKey: D.id() });
 await assert.rejects(S.pay(actor, { ...payout, reference: 'PAYOUT-CAP-OVERPAID', requestKey: D.id() }), /exceeds/);
 data = await W.data(actor);
 const summary = data.projects.find(p => p.id === project.id);
 assert.equal(summary.payoutBalance.paid, '80.00');
 assert.equal(summary.payoutBalance.approvedExpenses, '1200.00');
 assert.equal(summary.payoutBalance.availableForAllocation, '0.00');
 assert.equal(summary.payoutEligible, true, 'Completed payouts keep the recorded project history available');
 assert.equal(await S.accountBalance(bank.id), '1420.00', 'Two receipts minus two actual payouts; approved unpaid costs are not bank withdrawals');
 console.log('Payout eligibility checks passed: recorded receipts only, partial collection basis, approved cost cap, stale approval rejection, payout revalidation and duplicate prevention.');
};
