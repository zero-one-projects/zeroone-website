import { useState } from 'react';
import Pagination from './Pagination';
import { HistorySection, LocalActivity } from './ActivityFeed';
import { transactionEntry } from '../finance/historyEntries';

const money = (amount, currency) => new Intl.NumberFormat('en-PH', { style: 'currency', currency }).format(Number(amount));
function linkedEntries(rows, label, showPaid = false) {
  return rows.map(row => {
    const entry = transactionEntry(row, label);
    if (showPaid) entry.details.push({ label: 'Paid', value: money(row.paid, row.currency) });
    return entry;
  });
}

function ClientPaymentList({ receipts }) {
  const [selectedPage, setPage] = useState(1);
  const pageSize = 5;
  const page = Math.min(selectedPage, Math.max(1, Math.ceil(receipts.length / pageSize)));
  const rows = [...receipts].sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
    .slice((page - 1) * pageSize, page * pageSize);
  const hasAccount = receipts.some(receipt => receipt.account);

  if (!rows.length) return <p className="text-sm text-slate-600">No client payments recorded.</p>;

  return <div className="grid gap-3">
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table aria-label="Client payments received" className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
          <tr>
            <th scope="col" className="whitespace-nowrap px-4 py-3">Payment date</th>
            <th scope="col" className="px-4 py-3">Description</th>
            <th scope="col" className="px-4 py-3">Reference</th>
            {hasAccount && <th scope="col" className="px-4 py-3">Account</th>}
            <th scope="col" className="px-4 py-3 text-right">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(receipt => <tr key={receipt.id}>
            <td className="whitespace-nowrap px-4 py-3 text-slate-600">{receipt.date ? <time dateTime={receipt.date}>{String(receipt.date).slice(0, 10)}</time> : '—'}</td>
            <td className="min-w-36 break-words px-4 py-3 font-semibold text-slate-900">{receipt.description || receipt.recipient || '—'}</td>
            <td className="min-w-28 break-words px-4 py-3 text-slate-600">{receipt.reference || '—'}</td>
            {hasAccount && <td className="break-words px-4 py-3 text-slate-600">{receipt.account || '—'}</td>}
            <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-900">{money(receipt.amount, receipt.currency)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    {receipts.length > pageSize && <Pagination currentPage={page} pageSize={pageSize}
      totalItems={receipts.length} itemLabel="payments" onPageChange={setPage} />}
  </div>;
}

export default function ClientFinanceRecord({ finance, solutionTypes = [] }) {
  if (!finance) return null;
  const { receipts = [], allocations = [], expenses = [], payouts = [], transfers = [], reservations = [] } = finance;
  const showTeamPayouts = solutionTypes.some(type => ['project', 'hybrid'].includes(type));
  const project = allocations.filter(a => a.kind === 'project_company_share');
  const monthly = allocations.filter(a => a.kind === 'monthly_receipt_net');
  return <HistorySection title="Linked Finance history" defaultOpen>
    <p className="mt-2 text-sm text-slate-500">Client payments and linked Finance entries. Billing statements are available below.</p>
    <HistorySection title={'Client payments received (' + receipts.length + ')'}>
      <ClientPaymentList receipts={receipts} />
    </HistorySection>
    {[['ZeroOne project shares', project], ['Monthly subscription receipts, after fees', monthly]].filter(([, rows]) => rows.length).map(([label, rows]) => <div key={label} className="mt-5"><h4 className="font-bold">{label}</h4>{rows.map(row => <div key={row.id} className="mt-3 rounded-lg bg-slate-50 p-3 text-sm"><p>{row.stage} · {row.date} · <strong>{money(row.amount, row.currency)}</strong></p>{row.holdingAccount && <p className="mt-1 text-slate-600">Held in {row.holdingAccount.name} · Owner confirmed {row.holdingAccount.confirmationAsOf}{row.holdingAccount.unresolvedFundingReconciliation && ` · Funding reconciliation pending: ${money(row.holdingAccount.unresolvedFundingReconciliation, row.currency)}`}</p>}{row.note && <p className="mt-1 text-slate-600">{row.note}</p>}</div>)}</div>)}
    {reservations.length > 0 && <div className="mt-5 rounded-lg bg-amber-50 p-3 text-sm"><p className="font-bold">Team allocations awaiting payout confirmation</p>{reservations.map(row => <p key={row.id}>{money(row.amount, row.currency)} · {row.effectiveOn}</p>)}<p className="mt-1">Client payments are recorded. These allocations remain reserved until team payouts are confirmed.</p></div>}
    <HistorySection title={'Expenses & reimbursements (' + expenses.length + ')'}>
      <LocalActivity entries={linkedEntries(expenses, 'Expense or reimbursement', true)} activityLabel="Expenses and reimbursements" emptyText="No linked entries." />
    </HistorySection>
    {showTeamPayouts && <HistorySection title={'Recorded team payouts (' + payouts.length + ')'}>
      <LocalActivity entries={linkedEntries(payouts, 'Team payout')} activityLabel="Team payouts" emptyText="No linked entries." />
    </HistorySection>}
    {transfers.length > 0 && <HistorySection title="Account transfers">
      <LocalActivity entries={linkedEntries(transfers, 'Account transfer')} activityLabel="Account transfer activity" />
    </HistorySection>}
  </HistorySection>;
}
