const D = require('../finance/db');
const { manilaDate } = require('./billing-status');

// The caller holds the billing row lock. This records the payment source;
// only Finance's existing posting flow may allocate cash or bank accounts.
async function confirmBillingCollection(bill, tx) {
  const previous = await D.one('SELECT * FROM finance_billing_confirmations WHERE billing_id=:id', { id: bill.id }, tx);
  if (previous) return previous;
  const allocated = await D.one('SELECT COALESCE(SUM(amount),0) amount FROM finance_invoice_payments WHERE billing_id=:id', { id: bill.id }, tx);
  const amount = D.money(Math.max(0, D.cents(String(bill.document.amountDue ?? bill.document.total ?? 0)) - D.cents(String(allocated.amount))));
  const value = { id: D.id(), billing: bill.id, amount, currency: bill.document.currency, date: bill.paymentDetails?.paymentDate || manilaDate(new Date(bill.paidAt)), actor: bill.paidBy ? Number(bill.paidBy) : null };
  await D.run('INSERT INTO finance_billing_confirmations (id,billing_id,amount,currency,confirmed_on,actor_id) VALUES (:id,:billing,:amount,:currency,:date,:actor)', value, tx);
  return { id: value.id, billing_id: bill.id, amount, currency: value.currency, confirmed_on: value.date, actor_id: value.actor };
}

async function backfillPaidBills() {
  const { BillingStatement } = require('../models');
  const { Op } = require('sequelize');
  const bills = await BillingStatement.findAll({ where: { paidAt: { [Op.ne]: null } }, attributes: ['id'], logging: false });
  for (const { id } of bills) await D.sequelize.transaction({ logging: false }, async tx => {
    const bill = await BillingStatement.findByPk(id, { transaction: tx, lock: tx.LOCK.UPDATE, logging: false });
    if (bill?.paidAt) await confirmBillingCollection(bill, tx);
  });
}
module.exports = { confirmBillingCollection, backfillPaidBills };
