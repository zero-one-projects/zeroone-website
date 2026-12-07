const {
  cents,
  money,
  fail
} = require('./db');
const { defaultPayoutShares: defaultShares } = require('../../../web/src/utils/payoutShares.mjs');
const beneficiaries = Object.keys(defaultShares);
function shares(input = defaultShares, recipients = beneficiaries) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Enter the sharing percentages.');
  const result = Object.fromEntries(recipients.map(key => {
    const value = cents(input[key]);
    if (value > 10000) fail('Sharing percentages cannot exceed 100%.');
    return [key, value];
  }));
  if (Object.values(result).reduce((a, b) => a + b, 0) !== 10000) fail('Sharing percentages must total 100%.');
  return Object.fromEntries(recipients.map(key => [key, result[key] / 100]));
}
function allocation(basis, expenses, rule, recipients = beneficiaries) {
  const base = cents(basis),
    cost = cents(expenses);
  if (cost > base) fail('Selected expenses exceed the approved revenue basis.');
  const net = base - cost,
    percentages = shares(rule, recipients);
  let cumulative = 0,
    allocated = 0;
  const amounts = {};
  for (const key of recipients) {
    cumulative += Math.round(percentages[key] * 100);
    const through = Number((BigInt(net) * BigInt(cumulative) + 5000n) / 10000n);
    amounts[key] = money(through - allocated);
    allocated = through;
  }
  return {
    basis: money(base),
    deductible: money(cost),
    net: money(net),
    percentages,
    amounts
  };
}
function journalLines(lines) {
  if (!Array.isArray(lines) || lines.length < 2 || lines.length > 100) fail('Add between 2 and 100 journal lines.');
  let debit = 0,
    credit = 0;
  const result = lines.map(line => {
    const d = cents(line.debit ?? 0),
      c = cents(line.credit ?? 0);
    if (d > 0 === c > 0) fail('Each journal line must have exactly one debit or credit amount.');
    debit += d;
    credit += c;
    return {
      account_code: String(line.account_code || ''),
      debit: money(d),
      credit: money(c)
    };
  });
  if (debit !== credit) fail('Journal debits and credits must balance.');
  return result;
}
function remaining(approved, paid, requested) {
  const balance = cents(approved) - cents(paid),
    amount = cents(requested);
  if (amount <= 0 || amount > balance) fail('Payment exceeds the remaining approved balance or is not positive.');
  return money(balance - amount);
}
module.exports = {
  beneficiaries,
  defaultShares,
  shares,
  allocation,
  journalLines,
  remaining
};
