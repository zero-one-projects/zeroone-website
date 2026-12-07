const D = require('./db');
function monthlyCycle(goLiveOn, period) {
  D.date(goLiveOn);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || period < goLiveOn.slice(0, 7)) D.fail('Choose a monthly period on or after Go-Live.');
  const [year, month] = period.split('-').map(Number), anniversaryDay = Number(goLiveOn.slice(8, 10));
  const anniversary = (y, m) => new Date(Date.UTC(y, m - 1, Math.min(anniversaryDay, new Date(Date.UTC(y, m, 0)).getUTCDate())));
  const from = anniversary(year, month), next = anniversary(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1);
  next.setUTCDate(next.getUTCDate() - 1);
  return { from: from.toISOString().slice(0, 10), to: next.toISOString().slice(0, 10) };
}
function monthlyRate(project, period, on) {
  if (!project.rateSchedule?.length) return project.monthlyFee;
  const revisions = project.rateSchedule.map(r => ({ ...r, document: { recurringTotal: r.amount } }));
  return String(require('../utils/pos-subscriptions').billingSource(revisions, { period, issuedOn: on }).document.recurringTotal);
}
function monthlyBalance(agreedFee, paidCents, document = {}) {
  const charge = D.cents(document.agreedCharge ?? document.total ?? agreedFee);
  const credit = Math.min(charge, D.cents(document.advancePayment || '0'));
  return { amount: D.money(charge), credit: D.money(credit), paid: D.money(paidCents), remaining: D.money(Math.max(0, charge - credit - paidCents)) };
}
module.exports = { monthlyCycle, monthlyRate, monthlyBalance };
