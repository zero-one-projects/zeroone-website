const { test } = require('node:test');
const assert = require('node:assert/strict');
const { monitoring } = require('./bank-monitoring');
test('corporate bank monitoring keeps currencies separate and treats only actual movements as cash', () => {
 const data = { destinations: [{ currency: 'PHP', account_id: 'peso' }, { currency: 'USD', account_id: 'dollar' }], accounts: [{ id: 'peso', ledger_balance: '700.00' }, { id: 'dollar', ledger_balance: '40.00' }], movements: [
  { id: 'income', account_id: 'peso', project_id: 'p', currency: 'PHP', kind: 'project_collection', amount: '990.00', reference: 'paid', source_key: 'PROJECT-RECEIPT:r', transaction_date: '2026-11-01' },
  { id: 'expense', account_id: 'peso', project_id: 'p', currency: 'PHP', kind: 'supplier', amount: '-200.00', reference: 'expense', source_key: 'PAY:e', transaction_date: '2026-11-02' },
  { id: 'payout', account_id: 'peso', project_id: 'p', currency: 'PHP', kind: 'earnings', amount: '-90.00', reference: 'payout', source_key: 'PAY:owner', transaction_date: '2026-11-02' },
  { id: 'usd', account_id: 'dollar', project_id: 'u', currency: 'USD', kind: 'invoice_collection', amount: '40.00', reference: 'monthly', source_key: 'INVOICE:m', transaction_date: '2026-11-01' }
 ], receipts: [{ accountId: 'peso', projectId: 'p', currency: 'PHP', reference: 'paid', amount: '1000.00', fee: '10.00', stageKey: 'setup' }, { accountId: 'dollar', projectId: 'u', currency: 'USD', reference: 'monthly', amount: '40.00', stageKey: 'monthly:2026-11', monthly: true }], projects: [{ id: 'p', title: 'Custom build', clientName: 'Company P', group: 'project' }, { id: 'u', title: 'Subscription', clientName: 'Company U', group: 'subscription' }], payments: [{ id: 'e', expense_id: 'expense' }], journals: [{ source_key: 'PROJECT-RECEIPT:r', status: 'posted' }], filters: { from: '2026-11-01', to: '2026-11-30', projectId: 'p' } };
 const [php, usd] = monitoring(data);
 assert.equal(php.balance, '700.00');
 assert.equal(php.income, '990.00');
 assert.equal(php.expenses, '200.00');
 assert.equal(php.otherOutflows, '90.00');
 assert.equal(php.processingFees, '10.00');
 assert.equal(php.closing, '700.00');
 assert.equal(php.history[0].client, 'Company P');
 assert.equal(php.history[0].journalStatus, 'posted');
 assert.equal(usd.income, '40.00');
 assert.equal(usd.history[0].billingPeriod, '2026-11');
 assert.equal(usd.history[0].solutionType, 'subscription');
 assert.equal(usd.pendingPosting, 1);
 assert.equal(usd.history.length, 1);
});
