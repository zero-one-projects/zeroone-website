const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizePaymentDetails } = require('./billing-payment-details');
test('requires a valid mode, date and reference before payment confirmation', () => {
  const valid = { paymentMode: 'bank', paymentDate: '2026-11-03', reference: '578355', bankName: 'AUB', channel: 'InstaPay' };
  assert.equal(normalizePaymentDetails(valid).reference, '578355');
  for (const patch of [{ paymentMode: '' }, { paymentMode: 'other' }, { paymentDate: '2099-01-01' }, { paymentDate: '2026-02-30' }, { reference: '' }, { reference: 'x'.repeat(181) }]) assert.throws(() => normalizePaymentDetails({ ...valid, ...patch }), { statusCode: 400 });
  assert.throws(() => normalizePaymentDetails(), { statusCode: 400 });
  assert.equal(normalizePaymentDetails({ ...valid, paymentMode: 'cash' }).bankName, '');
});
test('processing fees require a bank payment, provider and exact nonnegative cents', () => {
  const valid = { paymentMode: 'bank', paymentDate: '2026-11-03', reference: 'HITPAY-TEST', processingFee: '8.49', feeProvider: 'HitPay' };
  assert.equal(normalizePaymentDetails(valid).processingFee, '8.49');
  assert.equal(normalizePaymentDetails(valid).feeProvider, 'HitPay');
  for (const patch of [{ processingFee: '-1' }, { processingFee: '8.499' }, { feeProvider: '' }, { paymentMode: 'cash' }]) assert.throws(() => normalizePaymentDetails({ ...valid, ...patch }), { statusCode: 400 });
  assert.equal(normalizePaymentDetails({ ...valid, processingFee: '0' }).processingFee, undefined);
});
