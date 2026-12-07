const { test } = require('node:test');
const assert = require('node:assert/strict');
const { manilaDate, billingStatus, requireBillDelivery } = require('./billing-status');
const bill = { document: { dueOn: '2026-11-13', total: 4297 } };
test('Manila due date counts from midnight, and links expire only after the due date', () => {
  const before = new Date('2026-11-12T15:59:59Z');
  const due = new Date('2026-11-12T16:00:00Z');
  const end = new Date('2026-11-13T15:59:59Z');
  const after = new Date('2026-11-13T16:00:00Z');
  assert.equal(manilaDate(due), '2026-11-13');
  assert.equal(billingStatus(bill, before).needsPaymentReview, false);
  assert.equal(billingStatus(bill, due).paymentStatus, 'due_today');
  assert.equal(billingStatus(bill, end).canShare, true);
  assert.equal(billingStatus(bill, after).canShare, false);
  assert.equal(billingStatus(bill, after).needsPaymentReview, true);
});
test('paid and fully deducted bills do not need payment review; paid bills cannot be shared', () => {
  const now = new Date('2026-11-14T00:00:00Z');
  assert.equal(billingStatus({ ...bill, paidAt: now }, now).needsPaymentReview, false);
  assert.equal(billingStatus({ ...bill, paidAt: now }, now).paymentStatus, 'paid');
  assert.equal(billingStatus({ ...bill, document: { ...bill.document, amountDue: 0 } }, now).needsPaymentReview, false);
  assert.throws(() => requireBillDelivery({ ...bill, paidAt: now }), { statusCode: 409 });
});
