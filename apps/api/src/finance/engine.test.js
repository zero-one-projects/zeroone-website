const {
  test
} = require('node:test');
const assert = require('node:assert/strict');
const {
  allocation,
  shares,
  journalLines,
  remaining
} = require('./engine');
test('the default payout splits the net amount between the owners and company reserve', () => {
  const result = allocation('60000.00', '500.00');
  assert.deepEqual(result.percentages, { paul: 30, khalid: 30, alriza: 10, reserve: 30 });
  assert.deepEqual(result.amounts, { paul: '17850.00', khalid: '17850.00', alriza: '5950.00', reserve: '17850.00' });
});
test('fractional-cent allocations reconcile exactly under custom shares', () => {
  for (const basis of ['0.01', '0.02', '10.03', '999999.99', '99999999999.99']) {
    const result = allocation(basis, '0.00', {
      paul: 33.33,
      khalid: 33.33,
      alriza: 13.34,
      reserve: 20
    });
    assert.equal(Object.values(result.amounts).reduce((a, b) => a + Math.round(Number(b) * 100), 0), Math.round(Number(basis) * 100));
  }
});
test('negative distributions, invalid shares, unbalanced lines and overpayments are rejected', () => {
  assert.throws(() => allocation('10.00', '10.01', {
    paul: 35,
    khalid: 35,
    alriza: 10,
    reserve: 20
  }));
  assert.throws(() => shares({
    paul: 35,
    khalid: 35,
    alriza: 10,
    reserve: 21
  }));
  assert.throws(() => journalLines([{
    account_code: '1000',
    debit: 10,
    credit: 0
  }, {
    account_code: '3000',
    debit: 0,
    credit: 9.99
  }]));
  assert.throws(() => remaining('10.00', '9.99', '0.02'));
  assert.equal(remaining('10.00', '9.99', '0.01'), '0.00');
});
