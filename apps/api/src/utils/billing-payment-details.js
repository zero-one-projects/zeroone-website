const D = require('../finance/db');
const { manilaDate } = require('./billing-status');
function normalizePaymentDetails(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) D.fail('Enter the payment mode, payment date, and reference before confirming payment.');
  if (!['cash', 'bank'].includes(input.paymentMode)) D.fail('Choose Cash or Bank for the payment mode.');
  const paymentDate = D.date(input.paymentDate);
  if (paymentDate > manilaDate()) D.fail('The payment date cannot be in the future.');
  const reference = D.text(input.reference, 'payment reference', 180);
  const bankName = D.text(input.bankName || '', 'receiving bank', 180, false);
  const channel = D.text(input.channel || '', 'payment channel', 80, false);
  const notes = D.text(input.notes || '', 'payment notes', 2000, false);
  const fee = D.cents(input.processingFee ?? 0);
  if (fee && input.paymentMode !== 'bank') D.fail('Processing fees require a bank payment.');
  const feeProvider = fee ? D.text(input.feeProvider, 'processing fee provider', 120) : '';
  return { paymentMode: input.paymentMode, paymentDate, reference, bankName: input.paymentMode === 'bank' ? bankName : '', channel: input.paymentMode === 'bank' ? channel : '', notes, ...(fee ? { processingFee: D.money(fee), feeProvider } : {}) };
}
async function recordPaymentDetails(bill, input, actorId, tx, source = 'admin_confirmation') {
  const details = normalizePaymentDetails(input);
  if (bill.paymentDetails) {
    if (JSON.stringify(normalizePaymentDetails(bill.paymentDetails)) !== JSON.stringify(details)) D.fail('Payment details have already been recorded. Use Finance for any correction.', 409);
    return bill.paymentDetails;
  }
  const fee = D.cents(details.processingFee || 0);
  if (fee) {
    const allocated = await D.one('SELECT COALESCE(SUM(amount),0) amount FROM finance_invoice_payments WHERE billing_id=:id', { id: bill.id }, tx);
    const remaining = D.cents(String(bill.document.amountDue ?? bill.document.total)) - D.cents(String(allocated.amount));
    if (fee >= remaining) D.fail('The processing fee must be less than the payment awaiting account allocation.');
    if (await D.one('SELECT id FROM finance_invoice_payments WHERE billing_id=:id AND confirmation_id IS NOT NULL LIMIT 1', { id: bill.id }, tx)) D.fail('This payment has already been allocated. Record any fee correction through Finance.', 409);
  }
  const existing = await D.one('SELECT billing_id FROM finance_billing_payment_details WHERE currency=:currency AND reference=:reference', { currency: bill.document.currency, reference: details.reference }, tx);
  if (existing && existing.billing_id !== bill.id) D.fail('This payment reference is already recorded for another billing statement.', 409);
  await D.run('INSERT INTO finance_billing_payment_details (billing_id,currency,reference,details,actor_id,source) VALUES (:billing,:currency,:reference,:details,:actor,:source)', { billing: bill.id, currency: bill.document.currency, reference: details.reference, details: JSON.stringify(details), actor: actorId || null, source }, tx);
  await bill.update({ paymentDetails: details }, { transaction: tx, logging: false });
  return details;
}
module.exports = { normalizePaymentDetails, recordPaymentDetails };
