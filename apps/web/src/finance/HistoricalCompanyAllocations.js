import { Table } from './Forms';
const money = (value, currency) => new Intl.NumberFormat('en-PH', { style: 'currency', currency }).format(Number(value || 0));
export default function HistoricalCompanyAllocations({ rows = [] }) {
  if (!rows.length) return null;
  const projects = rows.filter(row => row.kind === 'project_company_share');
  const monthly = rows.filter(row => row.kind === 'monthly_receipt_net');
  const currencies = [...new Set(rows.map(row => row.currency))];
  const columns = [{ key: 'client', label: 'Client' }, { key: 'stage', label: 'Milestone / period' }, { key: 'date', label: 'Date' }, { key: 'amount', label: 'Company allocation', render: row => money(row.amount, row.currency) }, { key: 'holdingAccount', label: 'Funds held in', render: row => row.holdingAccount ? <><span>{row.holdingAccount.name}</span><p>Owner confirmed · {row.holdingAccount.confirmationAsOf}</p>{row.holdingAccount.unresolvedFundingReconciliation && <p>Funding reconciliation pending: {money(row.holdingAccount.unresolvedFundingReconciliation, row.currency)}</p>}</> : 'See account transactions' }, { key: 'note', label: 'Reconciliation notes' }];
  return <section aria-label="Historical company allocations" className="grid gap-4">
    <div className="finance-card"><h2>Historical company allocations</h2><p>Company shares from completed projects. These allocations are separate from actual bank balances and owner reimbursements.</p>{currencies.map(currency => <p key={currency}><b>Projects: {money(projects.filter(row => row.currency === currency).reduce((sum, row) => sum + Number(row.amount), 0), currency)}</b> · Monthly receipts after fees: <b>{money(monthly.filter(row => row.currency === currency).reduce((sum, row) => sum + Number(row.amount), 0), currency)}</b></p>)}</div>
    {projects.length > 0 && <Table title="Historical project company shares" rows={projects} columns={columns} />}
    {monthly.length > 0 && <Table title="Monthly client receipts — after processing fees" rows={monthly} columns={columns} />}
  </section>;
}
