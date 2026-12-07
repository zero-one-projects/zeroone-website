const { test } = require('node:test');
const assert = require('node:assert/strict');
const { summarize } = require('./payout-balance');
const project = { id: 'p', currency: 'PHP', total: '100000.00' };
const receipts = [{ projectId: 'p', currency: 'PHP', allocated: true, accountId: 'bank', amount: '1000.00', fee: '10.00' }];
test('only recorded bank receipts qualify; an active project or contract price never contributes funds', () => {
 assert.equal(summarize(project, [], [], [], []).eligible, false);
 assert.equal(summarize(project, [{ ...receipts[0], allocated: false }], [], [], []).eligible, false);
 assert.equal(summarize(project, receipts, [], [], []).collected, '990.00');
 assert.equal(summarize(project, [{ ...receipts[0], monthly: true }], [], [], []).availableForAllocation, '0.00');
});
test('approved costs and prior allocations cap new shares without subtracting their completed payouts twice', () => {
 const expenses = [{ project_id: 'p', currency: 'PHP', status: 'approved', amount: '100.00' }, { project_id: 'p', currency: 'PHP', status: 'submitted', amount: '10000' }, { project_id: 'other', currency: 'PHP', status: 'approved', amount: '10000' }];
 const allocations = [{ project_id: 'p', status: 'approved', net_amount: '500.00' }];
 const payments = [{ project_id: 'p', currency: 'PHP', kind: 'earnings', amount: '200.00' }];
 const result = summarize(project, receipts, expenses, allocations, payments);
 assert.equal(result.availableForAllocation, '390.00');
 assert.equal(result.availableForPayment, '690.00');
 assert.equal(summarize(project, receipts, [{ ...expenses[0], amount: '2000.00' }], allocations, payments).availableForPayment, '0.00');
});

test('an existing company reserve allocation excludes the entire project from new expense funding', () => {
 const collections = [{ ...receipts[0], key: 'first' }, { ...receipts[0], key: 'second' }];
 const allocation = { project_id: 'p', status: 'approved', net_amount: '990.00',
  sources: [{ key: 'first' }], snapshot: { amounts: { reserve: '198.00' } } };
 const result = summarize(project, collections, [], [allocation], []);
 assert.equal(result.availableForAllocation, '990.00', 'The payout workflow can still allocate the newer payment.');
 assert.equal(result.expenseFundingAvailable, '0.00');
 assert.equal(summarize(project, collections, [], [{ ...allocation, snapshot: { amounts: { reserve: '0.00' } } }], []).expenseFundingAvailable, '990.00');
 assert.equal(summarize(project, [{ ...collections[0], historical: true }, collections[1]], [], [], []).expenseFundingAvailable, '0.00');
});
