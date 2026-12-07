const D = require('./db');

function collectReservations(records, asOf = '9999-12-31') {
  const totals = new Map();
  for (const record of records) {
    const reservations = D.json(record.reservations) || [];
    if (!Array.isArray(reservations)) continue;
    const seen = new Set();
    for (const entry of reservations) {
      if (entry.status !== 'reserved' || entry.effectiveOn > asOf) continue;
      if (!entry.id || seen.has(entry.id)) D.fail('Historical allocation references must be unique.');
      seen.add(entry.id);
      if (!/^[a-f0-9-]{36}$/i.test(entry.accountId || '') || !['PHP', 'USD'].includes(entry.currency)) D.fail('Invalid historical allocation account.');
      const amount = D.cents(entry.amount);
      const key = `${entry.accountId}:${entry.currency}`;
      totals.set(key, (totals.get(key) || 0) + amount);
    }
  }
  return totals;
}
async function reservations(asOf) {
  const records = await D.rows("SELECT id,JSON_EXTRACT(document,'$.financeReconciliation.reservations') reservations FROM billing_statements WHERE JSON_CONTAINS_PATH(document,'one','$.financeReconciliation.reservations')");
  const result = collectReservations(records, asOf);
  const stages = await D.rows("SELECT d.id,d.snapshot,p.currency FROM finance_distribution_stages s JOIN finance_distributions d ON d.id=s.distribution_id JOIN finance_projects p ON p.id=d.project_id WHERE d.status='approved' AND DATE(d.approved_at)<=:date", { date: asOf || '9999-12-31' });
  for (const row of stages) {
    const snapshot = D.json(row.snapshot), paid = await D.one("SELECT COALESCE(SUM(amount),0) amount FROM finance_effective_payments WHERE distribution_id=:id AND kind='earnings' AND payment_date<=:date", { id: row.id, date: asOf || '9999-12-31' });
    const owners = Object.entries(snapshot.amounts).filter(([key]) => key !== 'reserve').reduce((n, [, value]) => n + D.cents(value), 0);
    const key = `${snapshot.accountId}:${row.currency}`;
    result.set(key, (result.get(key) || 0) + Math.max(0, owners - D.cents(paid.amount)));
  }
  return result;
}
function historicalAllocations(bills, filters) {
  return bills.flatMap(bill => {
    const entry = bill.document?.financeAllocation;
    if (!entry || !bill.paidAt || entry.status !== 'confirmed' || filters.project) return [];
    if (filters.currency && entry.currency !== filters.currency || filters.client && bill.clientId !== filters.client || filters.model && entry.model !== filters.model) return [];
    if (entry.effectiveOn < filters.from || entry.effectiveOn > filters.to) return [];
    if (!['project_company_share', 'monthly_receipt_net'].includes(entry.kind) || !/^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(String(entry.amount))) D.fail('Invalid historical company allocation.');
    return [{ id: `historical-${bill.id}`, client: bill.document.clientName, stage: entry.label, currency: entry.currency, kind: entry.kind, amount: entry.amount, date: entry.effectiveOn, note: entry.note || '', holdingAccount: entry.holdingAccount || null, basis: 'Historical allocation; not a bank balance' }];
  });
}
module.exports = { collectReservations, reservations, historicalAllocations };
