import { useState } from 'react';
import { RecordForm, Table } from './Forms';
import { money, field as F, choices } from './WorkflowFields';

const expected = (current, replenish) => (Math.round(Number(current || 0) * 100) + Math.round(Number(replenish || 0) * 100)) / 100;

export default function SavingsOverview({ accounts, onSave }) {
  const [adding, setAdding] = useState(false);
  const savings = accounts.filter(a => a.kind === 'bank' && a.is_active !== false && a.is_active !== 0).map(a => ({ ...a, current_balance: a.ledger_balance ?? a.current_balance }));
  return <section className="savings-overview" aria-label="Savings overview">
    <div className="finance-actions savings-heading"><div><h2>Savings Overview</h2><p>Savings calculated from recorded income and account deductions, across all currencies.</p></div><button type="button" className="finance-primary admin-brand-surface" onClick={() => setAdding(true)}>Add Savings Account</button></div>
    {adding && <RecordForm title="Add savings account" submit="Save Account" initial={{ name: '', currency: 'PHP' }} fields={[
      F('name', 'Account name'),
      F('accountNumber', 'Account number'),
      F('currency', 'Account currency', 'select', { options: choices([['PHP', 'PHP — Peso'], ['USD', 'USD — Dollar']]) })
    ]} onSubmit={async values => { await onSave({ ...values, reportedBalance: '', replenishTarget: '0.00' }); setAdding(false); }}>
      <p className="finance-attention">The balance starts at zero and updates from recorded receipts, expense payments, payouts and transfers.</p>
      <button type="button" className="finance-secondary" onClick={() => setAdding(false)}>Cancel</button>
    </RecordForm>}
    <Table title="Savings balances" rows={savings} columns={[
      { key: 'name', label: 'Savings account' },
      { key: 'currency', label: 'Currency' },
      { key: 'current_balance', label: 'Current savings', render: a => <strong className="savings-current">{money(a.current_balance, a.currency)}</strong> },
      { key: 'replenish_target', label: 'Amount to replenish', render: a => <strong className={Number(a.replenish_target) > 0 ? 'savings-replenish' : ''}>{money(a.replenish_target, a.currency)}</strong> },
      { key: 'expected_balance', label: 'Expected balance', render: a => <strong className="savings-expected">{money(expected(a.current_balance, a.replenish_target), a.currency)}</strong> },
      { key: 'balance_source', label: 'Balance source', render: () => 'Recorded transactions' }
    ]} />
    <p className="finance-attention">Current savings increase with recorded receipts and decrease with recorded expense payments and other account deductions. Planned replenishment is shown separately and does not increase current savings until the money is received.</p>
  </section>;
}
