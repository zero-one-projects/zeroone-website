export const financeDescriptions = {
  dashboard: 'Overview of company financial performance and pending actions.',
  income: 'Monitor client collections, verified payments, and unpaid invoices.',
  expenses: 'Track company spending, approved expenses, and unpaid obligations.',
  projects: 'Monitor revenue, selected expenses, and distributions for each project.',
  'project-expenses': 'Review project costs and choose which approved expenses affect earnings.',
  reimbursements: 'Review owner reimbursement requests and record actual payments.',
  earnings: 'Manage approved owner allocations, partial payouts, and remaining balances.',
  reserve: 'Track company reserve allocations, earmarks, releases, and actual transfers.',
  accounts: 'Monitor available funds, cash movements, and account reconciliations.',
  bookkeeping: 'Review accounting sources, balanced journals, and open periods.',
  'chart-of-accounts': 'Manage ledger accounts and reviewed cash-flow classifications.',
  'cash-receipts-journal': 'Review posted accounting entries for actual cash and bank receipts.',
  'cash-disbursements-journal': 'Review posted accounting entries for actual cash and bank payments.',
  'general-journal': 'Review posted non-cash entries, opening balances, and adjustments.',
  'general-ledger': 'Review posted debits and credits for every ledger account.',
  'trial-balance': 'Verify that posted debit and credit balances reconcile.',
  reports: 'Review company financial reports and export the selected results.',
  settings: 'Manage reviewed accounting policies, account mappings, and owner logins.'
};
const total = (rows, key = 'amount') => rows.reduce((sum, row) => sum + Number(row[key] || 0), 0);
const count = (label, value) => [label, value, false];
export function pageSummary(data, section, currency, fallback, report) {
  const cur = rows => (rows || []).filter(row => row.currency === currency);
  const projects = cur(data.projects), expenses = cur(data.expenses), accounts = cur(data.accounts).filter(a => a.is_active !== false && a.is_active !== 0);
  const approved = expenses.filter(e => e.status === 'approved');
  const outstanding = rows => rows.reduce((sum, e) => sum + Math.max(0, Number(e.amount) - Number(e.paid || 0)), 0);
  const reimbursement = expenses.filter(e => e.reimbursement_id);
  const metrics = data.metrics?.[currency] || {};
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
  if (section === 'income') {
    const bills = cur(data.receivables);
    return [['Total Invoiced', total(bills, 'total')], ['Statement Payments Received', total(bills, 'paid')], ['Outstanding Receivables', total(bills, 'outstanding')], ['Overdue Receivables', total(bills.filter(b => String(b.due_on || '').slice(0, 10) < today), 'outstanding')]];
  }
  if (section === 'expenses' || section === 'project-expenses') {
    const relevant = section === 'project-expenses' ? approved.filter(e => e.project_id) : approved;
    return [['Approved Expenses', total(relevant)], ['Selected Deductible Expenses', total(relevant.filter(e => e.deductible === 'included'))], ['Unpaid Approved Expenses', outstanding(relevant)], count('Awaiting Review', expenses.filter(e => ['submitted', 'under_review'].includes(e.status) && (section !== 'project-expenses' || e.project_id)).length)];
  }
  if (section === 'reimbursements') return [['Requested Reimbursements', total(reimbursement.filter(e => !['draft','cancelled','rejected'].includes(e.status)))], ['Reimbursements Paid', total(reimbursement, 'paid')], ['Approved Unpaid Reimbursements', outstanding(reimbursement.filter(e => e.status === 'approved'))], count('Awaiting Review', reimbursement.filter(e => ['submitted','under_review'].includes(e.status)).length)];
  if (section === 'projects') return [count('Linked Projects', projects.length), ['Contract Value', total(projects, 'contractValue')], ['Selected Deductible Expenses', total(projects, 'deductibleExpenses')], ['Approved Owner Payables', metrics.unpaidOwnerAllocations || 0]];
  if (section === 'earnings') return [['Approved Owner Allocations', projects.reduce((sum,p) => sum + Object.entries(p.allocations || {}).filter(([key]) => key !== 'reserve').reduce((s,[,v]) => s + Number(v), 0), 0)], ['Owner Payouts Recorded', total(cur(data.payments).filter(p => p.kind === 'earnings'))], ['Remaining Owner Payables', metrics.unpaidOwnerAllocations || 0], ['Pending Historical Team Allocations', metrics.cashReserved || 0], ['Company Reserve Allocation', metrics.reserveAllocations || 0]];
  if (section === 'reserve') {
    const ids = new Set(projects.map(p => p.id)), moves = cur(data.reserveMovements).filter(m => ids.has(m.project_id));
    return [['Project Company Allocations', metrics.reserveAllocations ?? total(projects, 'reserve')], ['Net Earmarked', total(moves.filter(m => m.kind === 'earmark')) - total(moves.filter(m => m.kind === 'release'))], ['Released Reserve', total(moves.filter(m => m.kind === 'release'))], ['Actual Funds Transferred', total(cur(data.reserveTransfers).filter(m => ids.has(m.project_id)))]];
  }
  if (section === 'accounts') return [['Available Cash After Allocations', accounts.filter(a => a.kind === 'cash').reduce((sum, a) => sum + Number(a.available_balance ?? a.balance), 0)], ['Recorded Bank Balance', total(accounts.filter(a => a.kind === 'bank'), 'balance')], count('Cash & Bank Accounts', accounts.length), count('Recorded Movements', cur(data.movements).length)];
  if (section === 'settings') return [count('Accounting Review', data.settings?.reviewed ? 'Reviewed' : 'Pending Review'), count('Configured Account Mappings', Object.keys(data.settings?.mappings || {}).length), count('Owner Logins', (data.owners || []).length), count('Active Owners', (data.owners || []).filter(o => o.is_active).length)];
  if (section === 'bookkeeping' || section === 'chart-of-accounts') return [count('Ledger Accounts', (data.chart || []).length), count('Draft Journals', cur(data.journals).filter(j => j.status === 'draft').length), count('Posted Journals', cur(data.journals).filter(j => j.status === 'posted').length), count('Pending Accounting Sources', cur(data.pendingAccounting).length)];
  if (report && section !== 'reports') return [count('Report Rows', report.records.length), ['Debits', total(report.records, 'debit')], ['Credits', total(report.records, 'credit')], count('Currency', currency)];
  if (section === 'reports') return [['Recognized Revenue', metrics.recognizedRevenue || 0], ['Posted Expenses', metrics.expenses || 0], ['Net Income', metrics.netIncome || 0], count('Available Reports', Object.keys(data.reports || {}).length)];
  return fallback;
}

export function reportColumns(report) {
  const ledger=['reference','entry_date','original_transaction_date','entered_at','posted_at','currency','account_code','account_name','debit','credit','description'];
  const defaults={
    general_ledger:ledger,cash_receipts:ledger,cash_disbursements:ledger,general_journal:ledger,tax_summary:ledger,
    trial_balance:['currency','account','name','category','debit','credit','balance'],
    income_statement:['currency','account','name','category','debit','credit','balance'],
    balance_sheet:['currency','account','name','category','debit','credit','balance'],
    cash_flow:['period','currency','activity','receipts','disbursements','net'],
    monthly_summary:['period','currency','revenue','expenses','net'],quarterly_summary:['period','currency','revenue','expenses','net'],
    project_profitability:['project','currency','contract','recognized','collected','approved_expenses','deductible','net_distributable','status'],
    project_expenses:['project','requester','date','category','description','currency','amount','approval','deductible'],
    owner_earnings:['project','owner','currency','percentage','projected','approved','paid','remaining'],
    reimbursements:['reference','owner','project','description','currency','amount','paid','status','reason'],
    company_reserve:['project','currency','allocation','earmarked'],
    receivables:['reference','client','currency','total','paid','outstanding','due_on','days_overdue'],
    payables:['project','creditor','currency','amount','paid','outstanding','date','days_outstanding','type']
  };
  const actual=[...new Set(report.records.flatMap(Object.keys))];
  return (actual.length?actual:defaults[report.name]||ledger).map(key=>({key,label:key.replaceAll('_',' ')}));
}
