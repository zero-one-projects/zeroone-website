const assert = require('node:assert/strict');
module.exports = async ({ D, S, V, actors, today }) => {
  const { BillingStatement } = require('../models');
  const account = await S.account(actors.alriza, { name: 'Historical allocation test cash', kind: 'cash', currency: 'PHP', ledgerCode: '1000' });
  const source = {
    clientName: 'Historical reconciliation fixture', title: 'Completed project', currency: 'PHP', total: 100, amountDue: 100, issuedOn: today, dueOn: today,
    financeAllocation: { status: 'confirmed', label: 'Historical company share', kind: 'project_company_share', amount: '20.00', currency: 'PHP', effectiveOn: today, model: 'project' },
    financeReconciliation: { reservations: [{ id: 'pending-owner', accountId: account.id, amount: '10.00', currency: 'PHP', effectiveOn: today, status: 'reserved' }] }
  };
  const bill = await BillingStatement.create({ period: today.slice(0, 7), paidAt: new Date(), document: source }, { logging: false });
  const accounts = await require('./operations').accounts(actors.alriza);
  const cash = accounts.find(a => a.id === account.id);
  assert.equal(cash.current_balance, '0.00'); assert.equal(cash.reserved_balance, '10.00'); assert.equal(cash.available_balance, '-10.00'); assert.equal(cash.balance_verified, false);
  const data = await V.finance(actors.alriza);
  assert.equal(data.accounts.find(a => a.id === account.id).reserved_balance, '10.00');
  assert(data.historicalCompanyAllocations.some(a => a.id === `historical-${bill.id}` && a.amount === '20.00'));
  const report = await V.report(actors.alriza, 'company_reserve');
  assert(report.records.some(r => r.project.includes('Historical reconciliation fixture') && r.allocation === '20.00'));
  await bill.update({ document: { ...source, financeReconciliation: { reservations: [{ ...source.financeReconciliation.reservations[0], status: 'released' }] } } }, { logging: false });
  assert.equal((await require('./operations').accounts(actors.alriza)).find(a => a.id === account.id).reserved_balance, '0.00');
  console.log('Historical reconciliation checks passed: reserved owner allocations, available cash, unverified snapshots, released allocations and historical reserve reporting.');
};
