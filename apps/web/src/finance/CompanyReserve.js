import { HistorySection, LocalActivity } from '../components/ActivityFeed';
import { transactionEntry } from './historyEntries';
import { money, field as F } from './WorkflowFields';
import { solutionTypes } from './bankAccounts';
import { Table, today } from './Forms';
const labels = { PHP: 'AUB Peso Account', USD: 'Dollar Savings Account' };
export default function CompanyReserve({ data, openForm, saveHistoryNote }) {
 const banks = Object.keys(labels).map(currency => ({
  currency,
  bank: data.bankMonitoring?.find(bank => bank.currency === currency)
 }));
 function configure(currency) {
  openForm(`Configure ${labels[currency]}`, `/bank-destinations/${currency}`, [F('accountId', 'Corporate bank account', 'select', { options: data.accounts.filter(a => a.kind === 'bank' && a.currency === currency && a.is_active !== false && a.is_active !== 0).map(a => ({ value: a.id, label: a.name })) })], { accountId: data.bankDestinations?.find(b => b.currency === currency)?.account_id || '' }, 'PATCH');
 }
 function editMonitoring(account) {
  openForm(`Edit savings monitoring · ${account.name}`, `/savings-accounts/${account.id}`, [
   F('reportedBalance', 'Current bank balance (optional)', 'number', { required: false }),
   F('balanceDate', 'Bank balance as of', 'date', { when: values => values.reportedBalance !== '' }),
   F('reportedAsReserve', 'Treat reported balance as company reserve', 'checkbox', { when: values => values.reportedBalance !== '' }),
   F('replenishTarget', 'Amount to replenish', 'number'),
   F('accountNumber', 'Account number (leave blank to keep current)', 'text', { required: false })
  ], {
   reportedBalance: account.reported_balance ?? '',
   balanceDate: account.balance_date?.slice(0, 10) || today(),
   reportedAsReserve: Boolean(account.reported_as_reserve),
   replenishTarget: account.replenish_target ?? '0.00'
  }, 'PATCH');
 }
 return <section className="grid gap-6" aria-label="Corporate bank monitoring">
  <Table title="Bank balance summary"
   rows={banks.filter(({ bank }) => bank?.account).map(({ bank, currency }) => ({ ...bank, id: currency }))}
   emptyMessage="No corporate bank accounts are configured."
   columns={[
    { key: 'account', label: 'Savings account', render: bank => <>
      {bank.account.name}
      {bank.account.account_ending && <small className="block">ending in {bank.account.account_ending}</small>}
     </> },
    { key: 'currency', label: 'Currency' },
    { key: 'reportedBalance', label: 'Reported balance', render: ({ account, currency }) => account.reported_balance == null ? '—' : <>
      {money(account.reported_balance, currency)}
      {account.balance_date && <small className="block">As of {String(account.balance_date).slice(0, 10)}</small>}
     </> },
    { key: 'balance', label: 'Recorded bank balance · all dates', render: bank => money(bank.balance, bank.currency) },
    { key: 'income', label: 'Confirmed income · selected period', render: bank => <>
      {money(bank.income, bank.currency)}
      <small className="block">Net of {money(bank.processingFees, bank.currency)} in processing fees</small>
     </> },
    { key: 'expenses', label: 'Expenses actually paid · selected period', render: bank => money(bank.expenses, bank.currency) },
    { key: 'otherOutflows', label: 'Other outflows · selected period', render: bank => <>
      {money(bank.otherOutflows, bank.currency)}
      <small className="block">Includes payouts and outgoing transfers</small>
     </> }
   ]}
  />
  <div className="finance-actions"><button type="button" className="finance-secondary" onClick={() => openForm('Add savings account', '/savings-accounts', [F('name', 'Account name'), F('accountNumber', 'Account number'), F('currency', 'Account currency', 'select', { options: [{ value: 'PHP', label: 'PHP — Peso' }, { value: 'USD', label: 'USD — Dollar' }] })], { currency: 'PHP', reportedBalance: '', replenishTarget: '0.00' })}>Add Savings Account</button></div><p className="text-sm text-slate-600">Bank balances come from recorded receipts and actual payments. Confirmed project payments are routed to the configured bank for their currency. Internal reserve allocations do not add money to either bank.</p>{banks.map(({ currency, bank }) => {
  const account = bank?.account;
  const bankNotes = data.historyNotes?.[`bank:${currency}:${account?.id}`] || [];
  const companyNotes = data.historyNotes?.[`company-expenses:${currency}`] || [];
  const visibilityText = 'Visible to staff with Finance access.';
  const funds = data.fundsByCurrency?.[currency];
  const reportedReserve = account?.reported_as_reserve ? account.reported_balance : null;
  return <section key={currency} className="finance-card workflow-project" aria-label={labels[currency]}><div className="finance-actions"><h2>{labels[currency]} · {currency}</h2><button className="finance-secondary" type="button" onClick={() => configure(currency)}>{account ? 'Bank routing settings' : 'Select corporate bank'}</button></div>{account ? <><div className="finance-stats"><article>
    {reportedReserve != null && <>
      <span>Reported company reserve · as of {String(account.balance_date).slice(0, 10)}</span>
      <strong>{money(reportedReserve, currency)}</strong>
    </>}
    <span>Allocated company reserve · through {data.filters.to}</span>
    {reportedReserve == null ? <strong>{money(funds?.reserve, currency)}</strong> : <small>{money(funds?.reserve, currency)}</small>}
    <button type="button" className="finance-secondary justify-self-start" onClick={() => editMonitoring(account)}>Edit Monitoring</button>
   </article><article><span>Monthly operating funds · through {data.filters.to}</span><strong>{money(funds?.monthly, currency)}</strong><small>Confirmed subscriptions and maintenance less paid operating expenses</small></article></div>{bank.pendingPosting > 0 && <p className="finance-attention">{bank.pendingPosting} bank transaction(s) in this period await accounting classification or posting. Review <a href="/admin/finance/settings">Finance Settings</a> and <a href="/admin/finance/bookkeeping">Bookkeeping</a>.</p>}{bank.pendingPosting > 0 && Boolean(data.settings.reviewed) && <button type="button" className="finance-secondary" onClick={() => openForm('Synchronize pending accounting', '/synchronize-accounting', [])}>Synchronize accounting</button>}<HistorySection title={currency + ' bank transaction history'} defaultOpen>
   <LocalActivity activityLabel={currency + ' bank transactions'} visibilityText={visibilityText}
     saveNote={saveHistoryNote && (note => saveHistoryNote(currency, 'bank', {note, accountId: account.id}))}
     entries={[...bankNotes, ...bank.history.map(row => {
     const entry = transactionEntry(row, row.kind || 'Bank transaction', currency);
     entry.details.push(...[
       { label: 'Client', value: row.client },
       { label: 'Project', value: row.project },
       { label: 'Solution type', value: solutionTypes.find(([key]) => key === row.solutionType)?.[1] },
       { label: 'Purpose / billing period', value: row.stageKey },
       { label: 'Expense classification', value: row.classification },
       { label: 'Expense', value: row.expenseDescription },
       { label: 'Accounting', value: row.journalStatus === 'awaiting_classification' ? 'Awaiting classification' : row.journalStatus }
     ].filter(detail => detail.value));
     return entry;
   })]} />
  </HistorySection>
  <HistorySection title={currency + ' general company expense history'} defaultOpen>
   <LocalActivity activityLabel={currency + ' company expenses'} visibilityText={visibilityText}
     saveNote={saveHistoryNote && (note => saveHistoryNote(currency, 'company-expenses', {note}))}
     entries={[...companyNotes, ...(data.generalCompanyExpenses || []).filter(row => row.currency === currency && row.status === 'approved').map(row => ({
     ...transactionEntry({ ...row, date: String(row.expense_date).slice(0, 10), account: data.accounts.find(account => account.id === row.planned_account_id)?.name }, 'Company expense'),
     details: [
       { label: 'Expense', value: row.description },
       { label: 'Category', value: row.category },
       { label: 'Total cost', value: money(row.amount, currency) },
       { label: 'Approval', value: row.status },
       { label: 'Payment status', value: (row.payment_status || 'unpaid').replaceAll('_', ' ') },
       { label: 'Actually paid', value: money(row.paid, currency) },
       { label: 'Unpaid', value: money(row.remaining, currency) },
       { label: 'Planned paying bank', value: data.accounts.find(account => account.id === row.planned_account_id)?.name || 'Not recorded' }
     ]
   }))]} />
  </HistorySection></> : <p className="finance-attention">Select the existing {currency} corporate account to enable automatic payment routing. No opening balance or transaction will be created.</p>}</section>;
 })}</section>;
}
