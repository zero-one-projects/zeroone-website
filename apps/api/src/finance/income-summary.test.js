const { test } = require('node:test');
const assert = require('node:assert/strict');
const { summarize } = require('./income-summary');
const filters = { from: '2026-11-01', to: '2026-11-30', currency: 'PHP', projectId: '' };
const collections = [
  { monthly: true, model: 'solutions', amount: '1699.00', fee: '8.49' },
  { monthly: true, model: 'subscription', amount: '1000.00', fee: '10.00' },
  { monthly: false, model: 'project', amount: '30000.00', fee: '20.00' },
  { monthly: false, model: 'hybrid', amount: '5000.00', fee: '0.00' },
  { monthly: false, model: 'subscription', amount: '2000.00', fee: '0.00' }
];
const expenses = [{ id: 'printer', funding_pool: 'monthly', amount: '10000.00', expense_date: '2026-04-28', description: 'Printer reimbursement', external_reference: 'PRINTER' }, { id: 'reserve', funding_pool: 'reserve' }, { id: 'project', funding_pool: 'project' }];
const payments = [
  { id: 'part', expense_id: 'printer', currency: 'PHP', amount: '300.00', payment_date: '2026-11-05', reference: 'PAID-1' },
  { id: 'earlier', expense_id: 'printer', currency: 'PHP', amount: '100.00', payment_date: '2026-10-05' },
  { id: 'later', expense_id: 'printer', currency: 'PHP', amount: '100.00', payment_date: '2026-12-05' },
  { id: 'usd', expense_id: 'printer', currency: 'USD', amount: '50.00', payment_date: '2026-11-05' },
  { id: 'reserve', expense_id: 'reserve', currency: 'PHP', amount: '600.00', payment_date: '2026-11-05' },
  { id: 'project', expense_id: 'project', currency: 'PHP', amount: '600.00', payment_date: '2026-11-05' },
  { id: 'owner', currency: 'PHP', amount: '500.00', payment_date: '2026-11-05' }
];
test('monthly actual subtracts only monthly fees and actual monthly-fund payments once, with receipt categories separated', () => {
  const result = summarize(collections, payments, expenses, filters);
  assert.deepEqual(result.summary, { monthlyGross: '2699.00', monthlyFees: '18.49', monthlyNet: '2680.51', monthlyExpenses: '300.00', monthlyActual: '2380.51', customGross: '35000.00', setupGross: '2000.00' });
  assert.equal(result.monthlyExpensePayments.length, 1);
  assert.equal(result.monthlyExpensePayments[0].expenseReference, 'PRINTER');
});
test('unpaid expenses do not reduce actual income; cash shortfalls remain negative', () => {
  assert.equal(summarize(collections, [], expenses, filters).summary.monthlyExpenses, '0.00');
  assert.equal(summarize([], payments, expenses, filters).summary.monthlyActual, '-300.00');
});
test('project-filtered summaries do not assign company-wide expenses to one project', () => {
  assert.equal(summarize([], payments, expenses, { ...filters, projectId: 'a-project' }).summary.monthlyExpenses, '0.00');
});
