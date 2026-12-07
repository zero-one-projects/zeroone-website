const { test } = require('node:test');
const assert = require('node:assert/strict');
const { collectReservations, historicalAllocations } = require('./historical-reconciliation');
const accountId = '00000000-0000-4000-8000-000000000001';
const entry = { id: 'owner-pool', status: 'reserved', effectiveOn: '2026-09-01', accountId, currency: 'PHP', amount: '145000.00' };
test('pending owner allocations are reserved once and respect the reporting cutoff', () => {
  const records = [{ id: 1, reservations: [entry, { ...entry, id: 'released', status: 'released' }, { ...entry, id: 'future', effectiveOn: '2027-01-01' }] }];
  assert.equal(collectReservations(records, '2026-11-13').get(`${accountId}:PHP`), 14500000);
  assert.equal(collectReservations(records, '2026-08-31').size, 0);
  assert.throws(() => collectReservations([{ reservations: [entry, entry] }]), /unique/);
});
test('project contributions and monthly receipts stay separate, with draft bills excluded', () => {
  const base = { clientId: 'client', paidAt: new Date(), document: { clientName: 'Client', financeAllocation: { status: 'confirmed', effectiveOn: '2026-09-01', kind: 'project_company_share', amount: '-500.00', currency: 'PHP', label: 'Setup', model: 'solutions' } } };
  const monthly = { ...base, id: 2, document: { ...base.document, financeAllocation: { ...base.document.financeAllocation, kind: 'monthly_receipt_net', amount: '1684.67', effectiveOn: '2026-11-06' } } };
  const filters = { from: '2026-01-01', to: '2026-11-13', currency: 'PHP' };
  const result = historicalAllocations([{ ...base, id: 1 }, monthly, { ...base, id: 3, paidAt: null }], filters);
  assert.deepEqual(result.map(r => [r.kind, r.amount]), [['project_company_share', '-500.00'], ['monthly_receipt_net', '1684.67']]);
  assert.equal(historicalAllocations([base], { ...filters, client: 'another-client' }).length, 0);
  assert.equal(historicalAllocations([base], { ...filters, project: 'project-filter' }).length, 0);
});
test('company bank location preserves owner confirmation without implying statement verification', () => {
  const holdingAccount = { id: accountId, name: 'Business AUB', confirmationAsOf: '2026-11-13', locationConfirmed: true, bankStatementVerified: false, unresolvedFundingReconciliation: '1700.00' };
  const [allocation] = historicalAllocations([{ id: 1, clientId: 'client', paidAt: new Date(), document: { financeAllocation: { status: 'confirmed', kind: 'project_company_share', currency: 'PHP', amount: '10034.00', effectiveOn: '2026-04-28', holdingAccount } } }], { from: '2026-01-01', to: '2026-11-13' });
  assert.deepEqual(allocation.holdingAccount, holdingAccount);
  assert.equal(allocation.amount, '10034.00');
});
