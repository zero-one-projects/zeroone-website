import { LocalActivity } from '../components/ActivityFeed';
import { transactionEntry } from './historyEntries';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import { consumeProjectBillingReturn, projectBillingReturn } from '../utils/projectBillingNavigation';
import Toast from '../components/Toast';
import { RecordForm, Table, today } from './Forms';
import CompanyReserve from './CompanyReserve';
import { receivingAccount } from './bankAccounts';
import SearchableProjectSelect from './SearchableProjectSelect';
import PayoutCalculatorDialog from './PayoutCalculatorDialog';
import FinancePayoutsPanel from './FinancePayoutsPanel';
import FinanceProjectsPanel from './FinanceProjectsPanel';
import IncomeSummary from './IncomeSummary';
import { money, day, field as F, options, choices, Installments } from './WorkflowFields';
import { financeExpensesTitle } from './navigation';
import './finance.css';
const base = '/api/admin/finance/workspace';
const titles = { dashboard: 'Overview & Income', income: 'Overview & Income', projects: 'Projects', payouts: 'Payouts', expenses: financeExpensesTitle, flow: 'Money Flow & Reports' };
const expenseFundingSources = [
  { value: 'zeroone_funds', label: 'ZeroOne Funds', groups: [] },
  { value: 'custom_software', label: 'Custom Software', groups: ['project'] },
  { value: 'saas_software', label: 'SaaS Software', groups: ['solutions', 'subscription'] },
  { value: 'hybrid_software', label: 'Hybrid Software', groups: ['hybrid'] },
  { value: 'saas_monthly_income', label: 'SaaS Monthly Income', groups: [] }
];
const expenseApprovalTone = {
  approved: 'approved',
  rejected: 'declined',
  submitted: 'review',
  under_review: 'review'
};
const expenseActionPaths = {
  review: 'M9 5H5v16h14V5h-4 M9 3h6v4H9z M8 14l2 2 5-5',
  payment: 'M3 6h18v12H3z M7 12h.01 M17 12h.01 M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  receipt: 'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h7',
  history: 'M3 12a9 9 0 1 1 3 6.7 M3 7v5h5 M12 7v5l3 2',
  card: 'M3 6h18v12H3z M3 10h18 M7 15h4'
};
function ExpenseAction({ icon, label, primary = false, onClick }) {
  const [position, setPosition] = useState(null);
  function showLabel(event) {
    const { top, bottom, left, right } = event.currentTarget.getBoundingClientRect();
    const horizontal = left < window.innerWidth / 2 ? { left: Math.max(8, left) } : { right: Math.max(8, window.innerWidth - right) };
    setPosition({ ...horizontal, ...(top < 44 ? { top: bottom + 6 } : { bottom: window.innerHeight - top + 6 }) });
  }
  useEffect(() => {
    if (!position) return;
    const hide = () => setPosition(null);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [position]);
  return <>
    <button type="button" className={primary ? 'expense-row-primary' : undefined} aria-label={label}
      onMouseEnter={showLabel} onMouseLeave={event => {
        if (!event.currentTarget.matches(':focus-visible')) setPosition(null);
      }} onFocus={showLabel} onBlur={() => setPosition(null)}
      onKeyDown={event => { if (event.key === 'Escape') setPosition(null); }}
      onClick={() => { setPosition(null); onClick(); }}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={expenseActionPaths[icon]} /></svg>
    </button>
    {position && createPortal(<span aria-hidden="true" className="expense-action-tooltip" style={position}>{label}</span>, document.body)}
  </>;
}
function ProjectAllocations({ data, currency }) {
  const projects = new Map(data.projects.map(project => [project.id, project]));
  const approvedSources = new Set((data.distributions || [])
    .filter(distribution => distribution.status === 'approved')
    .flatMap(distribution => (distribution.sources || []).map(source => source.key)));
  const allocations = new Map();
  for (const receipt of data.income?.collections || []) {
    const project = projects.get(receipt.projectId);
    const amount = Math.round(Number(receipt.amount) * 100);
    if (!project || !(amount > 0)) continue;
    const entry = allocations.get(project.id) || {
      id: project.id, title: project.title, client: project.clientName,
      pendingBank: 0, allocatedBank: 0, pendingPayout: 0, approvedPayout: 0
    };
    entry[receipt.allocated ? 'allocatedBank' : 'pendingBank'] += amount;
    const net = Math.round(Number(receipt.net || 0) * 100);
    if (approvedSources.has(receipt.key)) entry.approvedPayout += net;
    else if (receipt.eligibleForPayout && project.currency === receipt.currency) entry.pendingPayout += net;
    allocations.set(project.id, entry);
  }
  const amountColumn = (key, label) => ({ key, label, render: row => row[key] ? money(row[key] / 100, currency) : '—' });
  return <Table title="Project payment allocations" rows={[...allocations.values()]} columns={[
    { key: 'title', label: 'Project' },
    { key: 'client', label: 'Client' },
    amountColumn('pendingBank', 'Awaiting bank allocation'),
    amountColumn('allocatedBank', 'Allocated to bank'),
    amountColumn('pendingPayout', 'Net receipts for payout review'),
    amountColumn('approvedPayout', 'Net receipts with approved payout allocation')
  ]} actions={row => <a href={`/admin/projects?project=${encodeURIComponent(row.id)}`}>Open Project</a>} />;
}

export default function SimpleFinanceWorkspace({ token, section = 'dashboard', embedded = false, clientId = null, initialProjectId = null, onChanged }) {
  if (['reserve', 'funds'].includes(section)) section = 'flow';
  const [data, setData] = useState(null), [error, setError] = useState(''), [notice, setNotice] = useState(''), [revision, setRevision] = useState(0), [form, setForm] = useState(null);
  const [historyExpenseId, setHistoryExpenseId] = useState(null);
  const [billingConfirmation, setBillingConfirmation] = useState('');
  const clearBillingConfirmation = useCallback(() => setBillingConfirmation(''), []);
  const [loading, setLoading] = useState(true);
  const expenseRequestRef = useRef(null);
  const isExpenseRequest = Boolean(form?.initial.deferPaymentPlan);
  const isExpenses = section === 'expenses';
  const isPayouts = section === 'payouts';
  const [filters, setFilters] = useState(() => (section === 'projects' && projectBillingReturn()?.filters) || {
    period: 'year', year: today().slice(0, 4), month: String(Number(today().slice(5, 7))),
    quarter: String(Math.ceil(Number(today().slice(5, 7)) / 3)), currency: 'PHP', projectId: ''
  });
  const request = useCallback(async (path, body = null, method = null, signal) => {
    const response = await fetch(getApiBaseUrl() + (path.startsWith('/api/') ? path : base + path), { signal, method: method || (body ? 'POST' : 'GET'), headers: { Authorization: `Bearer ${token}`, ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}) });
    if (!response.ok) { let payload; try { payload = await response.json(); } catch { payload = {}; } throw new Error(payload.message || 'Unable to complete this Finance action.'); }
    return response;
  }, [token]);
  const query = isExpenses ? '' : new URLSearchParams(filters).toString();
  useEffect(() => {
    let active = true;
    setError('');
    setLoading(true);
    Promise.resolve().then(async () => {
      if (section === 'flow') await request('/bank-collections/sync', {});
      return request(query ? `?${query}` : '');
    }).then(r => r.json()).then(result => {
      if (active) setData(result);
    }).catch(e => {
      if (active) setError(e.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [request, query, revision, section]);
  useEffect(() => { const refresh = () => setRevision(v => v + 1); window.addEventListener('focus', refresh); window.addEventListener('billing-payment-updated', refresh); return () => { window.removeEventListener('focus', refresh); window.removeEventListener('billing-payment-updated', refresh); }; }, []);
  useEffect(() => { setForm(null); setNotice(''); setHistoryExpenseId(null); }, [section]);
  useEffect(() => {
    if (isExpenseRequest) expenseRequestRef.current?.focus();
  }, [isExpenseRequest, form?.title]);
  useEffect(() => {
    if (section !== 'projects' || embedded || !data || loading || !projectBillingReturn()) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const returned = consumeProjectBillingReturn();
      if (!returned) return;
      window.scrollTo({ top: returned.scrollY, behavior: 'instant' });
      const action = [...document.querySelectorAll('[data-project-billing-stage]')]
        .find(button => button.dataset.projectBillingStage === returned.stageKey);
      action?.focus({ preventScroll: true });
      if (returned.message) setBillingConfirmation(returned.message);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [section, embedded, data, loading]);
  function changed() { setRevision(v => v + 1); window.dispatchEvent(new Event('workspace-notifications-changed')); window.dispatchEvent(new Event('billing-payment-updated')); onChanged?.(); }
  async function action(path, body = {}, method) { const result = await (await request(path, body, method)).json(); setNotice(result.message || 'Saved successfully.'); changed(); return result; }
  async function download(path, name) { try { const response = await request(path); const url = URL.createObjectURL(await response.blob()), link = document.createElement('a'); link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 30000); } catch (e) { setError(e.message); } }
  async function upload(file) { const body = new FormData(); body.append('file', file); return (await request('/api/owner/receipts', body)).json(); }
  const openForm = (title, path, fields, initial = {}, method = 'POST', sections) => { setError(''); setNotice(''); setForm({ title, path, fields, initial, method, sections }); };
  if (!data) return <section className="finance-workspace"><h1>{titles[section] || 'Finance'}</h1>{error ? <p role="alert">{error}</p> : <p role="status">Loading Finance…</p>}</section>;
  const context = { ...data, upload }, currency = isExpenses ? 'PHP' : filters.currency;
  const reportCurrency = data.filters.currency || currency;
  const accountField = F('accountId', 'Pay from cash / bank account', 'select', { options: options(data.accounts.filter(a => a.is_active !== false && a.is_active !== 0 && a.currency === currency)) });
  const evidence = F('receiptId', 'Supporting receipt / document', 'receipt', { upload, required: false });
  function addExpense() {
    const employees = data.employees || data.owners;
    const sections = [
      { title: 'Request summary', fields: [
        F('employeeId', 'Employee Name', 'select', { options: options(employees) }),
        F('reportingPeriod', 'Reporting Period', 'month'),
        F('amount', 'Total Requested', 'money'),
        F('approved', 'Total Approved', 'text', { render: values => <output className="expense-amount-summary">{money(0, values.currency)}</output> })
      ] },
      { title: 'Expense details', fields: [
        F('expenseDate', 'Date', 'date'),
        F('category', 'Expense category', 'select', { options: choices([['hosting', 'Server / hosting'], ['software_subscription', 'Software subscription'], ['domain', 'Domain'], ['equipment', 'Equipment'], ['office', 'Office'], ['travel', 'Travel / transport'], ['other', 'Other']]) }),
        F('amount', 'Amount', 'money'),
        F('currency', 'Currency', 'select', { options: choices([['PHP', 'PHP'], ['USD', 'USD']]) }),
        F('reference', 'Receipt number'),
        F('paymentMethod', 'Payment method', 'select', { options: choices([['cash', 'Cash'], ['bank', 'Bank'], ['supplier_credit', 'Supplier credit / installment']]) }),
        F('recipientName', 'Supplier / person the company must pay'),
        F('description', 'Short description', 'textarea'),
        { ...evidence, label: 'Supporting receipt / document (optional)' }
      ] }
    ];
    openForm('Add Expense', '/expenses', [], {
      currency, employeeId: data.owners.find(owner => owner.owner_key === 'alriza')?.id || '', reportingPeriod: today().slice(0, 7),
      expenseDate: today(), paymentMethod: 'cash', deferPaymentPlan: true
    }, 'POST', sections);
  }
  function payExpense(e) {
    let unpaid = Number(e.paid), next = Number(e.remaining);
    for (const installment of e.schedule || []) { if (unpaid >= Number(installment.amount)) { unpaid -= Number(installment.amount); continue; } next = Number(installment.amount) - unpaid; break; }
    openForm(`Pay ${e.recipient_name || e.payer_name || 'expense'}`, `/expenses/${e.id}/payments`, [{ ...accountField, options: options(data.accounts.filter(a => a.kind === 'bank' && a.currency === e.currency && a.is_active !== false && a.is_active !== 0)) }, F('amount', 'Payment / reimbursement amount', 'number'), F('date', 'Actual payment date', 'date'), F('reference', 'Payment reference'), evidence], { accountId: e.planned_account_id || receivingAccount(data, e.currency)?.id || '', amount: next.toFixed(2), date: today() });
  }
  const installmentRows = data.expenses.filter(e => e.arrangement === 'installment' && !['rejected', 'cancelled'].includes(e.status)).flatMap(e => {
    let paid = Number(e.paid);
    return (e.schedule || []).map((s, index) => { const covered = Math.min(paid, Number(s.amount)); paid -= covered; return { id: `${e.id}:${index}`, expense: e, description: e.description, recipient: e.recipient_name || e.payer_name, dueOn: s.dueOn, amount: s.amount, remaining: (Number(s.amount) - covered).toFixed(2), currency: e.currency }; });
  }).sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  function reviewExpense(expense) {
    const approving = values => values.status === 'approved';
    const sourceGroups = value => expenseFundingSources.find(source => source.value === value)?.groups || [];
    const projects = data.projects.filter(project => project.active && project.currency === expense.currency &&
      Number(project.payoutBalance?.expenseFundingAvailable) > 0);
    const assignedProject = projects.find(project => project.id === expense.project_id);
    const assignedSource = expenseFundingSources.find(source => source.groups.includes(assignedProject?.group));
    const banks = data.accounts.filter(account => account.kind === 'bank' && account.currency === expense.currency && account.is_active !== false && account.is_active !== 0);
    const sections = [
      { title: 'Request summary', fields: [
        F('employee', 'Employee Name', 'text', { readOnly: true, required: false, default: expense.employee_name || expense.payer_name || '' }),
        F('reportingPeriod', 'Reporting Period', 'month', { readOnly: true, required: false, default: expense.reporting_period || day(expense.expense_date).slice(0, 7) }),
        F('requested', 'Total Requested', 'text', { render: () => <output className="expense-amount-summary">{money(expense.amount, expense.currency)}</output> }),
        F('approved', 'Total Approved', 'text', { render: values => <output className="expense-amount-summary">{money(approving(values) ? expense.amount : 0, expense.currency)}</output> })
      ] },
      { fields: [
        F('status', 'Status', 'select', { options: choices([['approved', 'Approve'], ['rejected', 'Decline'], ['under_review', 'Under Review']]) }),
        F('selfApproval', 'I acknowledge this is my own submitted expense', 'checkbox', { when: approving })
      ] },
      { title: 'Company payment plan', fields: [
        F('fundingSource', 'Source of funds', 'select', { when: approving, render: (values, change) =>
          <select aria-label="Source of funds" required value={values.fundingSource} onChange={event => {
            change('fundingSource', event.target.value);
            change('projectId', '');
          }}>
            <option value="">Select…</option>
            {expenseFundingSources.map(source => <option key={source.value} value={source.value}>{source.label}</option>)}
          </select>
        }),
        F('paymentAccountId', 'Bank account for payment', 'select', { when: approving, options: options(banks) }),
        F('projectId', 'Project to charge', 'select', { when: values => approving(values) && sourceGroups(values.fundingSource).length > 0, render: (values, change) => {
          const matches = projects.filter(project => sourceGroups(values.fundingSource).includes(project.group));
          return <select aria-label="Project to charge" required value={values.projectId} onChange={event => change('projectId', event.target.value)}>
            <option value="">{matches.length ? 'Select a project…' : 'No active projects with available funds'}</option>
            {matches.map(project => <option key={project.id} value={project.id}>
              {project.title} · {project.clientName} · {money(project.payoutBalance.expenseFundingAvailable, project.currency)} available
            </option>)}
          </select>;
        } }),
        F('arrangement', 'Installment', 'checkbox', { when: approving }),
        F('dueOn', 'Company payment due date', 'date', { when: values => approving(values) && !values.arrangement }),
        F('schedule', 'Company installments', 'custom', { when: values => approving(values) && values.arrangement, render: (values, change) => <Installments monthDropdown
          title="Company schedule" total={expense.amount} value={values.schedule} onChange={rows => change('schedule', rows)} /> })
      ] },
      { fields: [F('reason', 'Remarks', 'textarea')] }
    ];
    const savedBank = banks.find(bank => bank.id === expense.planned_account_id);
    openForm('Review expense or reimbursement', `/expenses/${expense.id}/review`, [], {
      status: expense.status === 'under_review' ? 'under_review' : '',
      fundingSource: assignedSource?.value || (expense.funding_pool === 'reserve' ? 'zeroone_funds' : expense.funding_pool === 'saas_monthly' ? 'saas_monthly_income' : ''),
      projectId: assignedProject?.id || '',
      paymentAccountId: savedBank?.id || receivingAccount(data, expense.currency)?.id || '',
      arrangement: expense.arrangement === 'installment',
      dueOn: expense.schedule?.[0]?.dueOn || today(),
      schedule: expense.schedule || [],
      reason: expense.reason || ''
    }, 'POST', sections);
  }
  function expenseActions(expense) {
    const needsReview = ['submitted', 'under_review'].includes(expense.status);
    const canPay = expense.status === 'approved' && Number(expense.remaining) > 0;
    return <div className="expense-row-actions">
      {needsReview && <ExpenseAction icon="review" label="Review" primary onClick={() => reviewExpense(expense)} />}
      {canPay && <ExpenseAction icon="payment" label="Record Company Payment" primary onClick={() => payExpense(expense)} />}
      {expense.receipt_id && <ExpenseAction icon="receipt" label="Receipt" onClick={() => download(`/api/owner/receipts/${expense.receipt_id}`, 'expense-evidence')} />}
      <ExpenseAction icon="history" label="Plan & History" onClick={() => setHistoryExpenseId(expense.id)} />
      {expense.card_schedule?.length > 0 && <ExpenseAction icon="card" label="Record Personal Card Payment" onClick={() => openForm('Record owner personal-card payment', `/expenses/${expense.id}/card-payments`, [
        F('amount', 'Owner paid to their card', 'number'), F('date', 'Actual payment date', 'date'), F('reference', 'Card payment reference')
      ], { date: today() })} />}
    </div>;
  }
  const historyExpense = data.expenses.find(expense => expense.id === historyExpenseId);
  const expenseReview = form && /\/expenses\/[^/]+\/review$/.test(form.path);
  async function saveForm(values) {
    let payload = values;
    if (expenseReview) {
      const { status, reason, selfApproval, projectId, fundingSource, paymentAccountId, arrangement, dueOn, schedule } = values;
      payload = { status, reason, selfApproval };
      if (status === 'approved') {
        if (projectId) payload.projectId = projectId;
        payload.paymentPlan = { fundingSource, paymentAccountId, arrangement: arrangement ? 'installment' : 'full', dueOn, schedule };
      }
    }
    await action(form.path, payload, form.method);
    setForm(null);
  }
  const payoutCalculation = form && /\/projects\/[^/]+\/allocations$/.test(form.path);
  const payoutApproval = form && /\/allocations\/[^/]+\/approve$/.test(form.path);
  const payoutDiscard = form && /\/allocations\/[^/]+\/discard$/.test(form.path);
  const projectCompletion = form && /\/projects\/[^/]+\/complete$/.test(form.path);
  const supportTicket = form && /\/projects\/[^/]+\/support-tickets$/.test(form.path);
  const compactForm = payoutCalculation || payoutApproval || payoutDiscard || projectCompletion || supportTicket;
  const recordForm = form && <RecordForm key={form.title + form.path}
    title={expenseReview || payoutApproval || payoutDiscard || projectCompletion || supportTicket ? undefined : form.title}
    submit={payoutCalculation ? 'Save Allocation' : expenseReview ? 'Save Review' : payoutApproval ? 'Approve Allocation' : payoutDiscard ? 'Discard Draft' : projectCompletion ? 'Mark Project Completed' : supportTicket ? 'Save Ticket' : undefined}
    fields={form.fields} sections={compactForm ? [{ fields: form.fields }] : form.sections} initial={form.initial} onSubmit={saveForm}>
    <button type="button" className="finance-secondary" onClick={() => setForm(null)}>Cancel</button>
  </RecordForm>;
  const projectPayment = form && /\/projects\/[^/]+\/payments$/.test(form.path);
  const monthlyPayment = projectPayment && form.initial.stageKey?.startsWith('monthly:') && !form.initial.sourceKey;
  const projectPaymentTitle = form?.initial.sourceKey ? 'Allocate confirmed payment'
    : form?.initial.stageKey === 'setup' ? 'Record setup payment'
    : 'Record project payment';
  const formDialog = !form ? null
    : monthlyPayment ? {
      title: `Record monthly payment · ${form.initial.stageKey.slice(8)}`,
      label: 'Record monthly payment',
      closeLabel: 'Close monthly payment'
    }
    : projectPayment ? { title: projectPaymentTitle, label: projectPaymentTitle, closeLabel: 'Close payment' }
    : expenseReview ? { title: form.title, label: form.title, closeLabel: 'Close expense review' }
    : payoutCalculation ? { compact: true }
    : payoutApproval ? { title: 'Review & Approve Payout', label: 'Review payout allocation', closeLabel: 'Close payout review', compact: true }
    : payoutDiscard ? { title: 'Discard payout draft', label: 'Discard payout draft', closeLabel: 'Close discard draft', compact: true }
    : projectCompletion || supportTicket ? { title: form.title, label: form.title, closeLabel: 'Close project form', compact: true }
    : /\/allocations\/[^/]+\/payments$/.test(form.path) ? { title: 'Record Payout', label: 'Record owner payout', closeLabel: 'Close owner payout' }
    : null;
  const activeForm = formDialog ? <PayoutCalculatorDialog {...formDialog} onClose={() => setForm(null)}>{expenseReview ? <div className="expense-review">{recordForm}</div> : recordForm}</PayoutCalculatorDialog> : recordForm;
  const expenseToolbar = <div className="expense-entry-actions" role="group" aria-label="Expense actions">
    <a href="/admin/finance/payouts" className="finance-secondary">Process Payout</a>
    <button type="button" className="finance-primary admin-brand-surface" onClick={addExpense}>Add Expense</button>
    <button type="button" className="finance-secondary expense-refresh"
      aria-label={loading ? 'Refreshing expenses' : 'Refresh expenses'} title="Refresh expenses" disabled={loading}
      onClick={() => setRevision(value => value + 1)}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 7v5h-5M4 17v-5h5M20 12a8 8 0 0 0-14-5M4 12a8 8 0 0 0 14 5" />
      </svg>
    </button>
  </div>;
  return <div className={`finance-workspace simple-finance${isExpenses ? ' finance-expenses' : isPayouts ? ' finance-payouts' : ''}`}>
    <Toast message={billingConfirmation} onClose={clearBillingConfirmation} type="success" />
    <header>
      <div>
        <p className="finance-eyebrow">{section === 'projects' ? 'Project management' : 'Finance'}</p>
        <h1>{titles[section] || 'Finance'}</h1>
        {isExpenses ? expenseToolbar : !isPayouts && <p>{section === 'projects' ? 'One shared payment history for Client Records, Projects and Income.'
          : section === 'flow' ? 'Monitor the PHP and USD corporate bank accounts, confirmed receipts, paid expenses and internal fund allocations.'
          : 'Collections, expenses and company funds stay connected without entering transactions twice.'}</p>}
      </div>
      {!embedded && !isExpenses && <div className="finance-actions"><a href="/admin/finance/settings" className="finance-secondary">Finance Settings</a></div>}
    </header>
    {!embedded && !isExpenses && section !== 'payouts' && <div className="finance-filters"><label>Report by<select value={filters.period} onChange={e => setFilters(f => ({ ...f, period: e.target.value }))}><option value="month">Month</option><option value="quarter">Quarter</option><option value="year">Year</option></select></label><label>Year<input type="number" min="1900" max="9998" value={filters.year} onChange={e => setFilters(f => ({ ...f, year: e.target.value }))} /></label>{filters.period === 'month' && <label>Month<select value={filters.month} onChange={e => setFilters(f => ({ ...f, month: e.target.value }))}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{new Date(2026, i, 1).toLocaleString('en', { month: 'long' })}</option>)}</select></label>}{filters.period === 'quarter' && <label>Quarter<select value={filters.quarter} onChange={e => setFilters(f => ({ ...f, quarter: e.target.value }))}>{[1, 2, 3, 4].map(q => <option key={q} value={q}>Q{q}</option>)}</select></label>}<label>Currency<select value={currency} onChange={e => setFilters(f => ({ ...f, currency: e.target.value }))}><option>PHP</option><option>USD</option></select></label>{section !== 'projects' && <label>Project<SearchableProjectSelect projects={data.projects} value={filters.projectId} onChange={projectId => setFilters(f => ({ ...f, projectId }))} /></label>}</div>}
    {error && <p role="alert" className="finance-error">{error}</p>}{notice && <p role="status" className="finance-success">{notice}</p>}{!data.settings.reviewed && <p className="finance-attention">{isPayouts ? 'Accounting classifications are awaiting review in Finance Settings.' : 'Accounting classifications are awaiting review in Finance Settings. Recorded payments and approved requests remain distinguishable from posted accounting.'}</p>}
    {section !== 'payouts' && activeForm && (isExpenseRequest
      ? <section className="expense-request" ref={expenseRequestRef} tabIndex={-1} aria-label={form.title}>{activeForm}</section>
      : activeForm)}
    {section === 'flow' && <>
      <ProjectAllocations data={data} currency={reportCurrency} />
      <CompanyReserve data={context} openForm={openForm}
        saveHistoryNote={(currency, scope, values) => action(`/history/${currency}/${scope}/notes`, values)} />
    </>}
    {['dashboard', 'income'].includes(section) && <><IncomeSummary income={data.income} currency={currency} projectSelected={Boolean(filters.projectId)} /><Table title="Income by payment category" rows={data.income.groups.map(r => ({ ...r, id: r.key }))} columns={[{ key: 'label', label: 'Income category' }, { key: 'amount', label: 'Client payments', render: r => money(r.amount, currency) }, { key: 'fee', label: 'Fees', render: r => money(r.fee, currency) }, { key: 'net', label: 'Net received', render: r => money(r.net, currency) }]} /><Table title="Client collections" rows={data.income.collections.map(r => ({ ...r, id: r.key }))} columns={[{ key: 'date', label: 'Received on' }, { key: 'client', label: 'Client' }, { key: 'title', label: 'System / project' }, { key: 'stageKey', label: 'Purpose / billing month' }, { key: 'amount', label: 'Client paid', render: r => money(r.amount, r.currency) }, { key: 'net', label: 'Net collection', render: r => money(r.net, r.currency) }, { key: 'reference', label: 'Reference' }, { key: 'allocated', label: 'Account', render: r => r.allocated ? 'Allocated' : 'Awaiting allocation' }]} actions={r => <a href={`/admin/projects?project=${r.projectId}`}>Open Project</a>} /><Table title="Project balances and monthly receivables" rows={data.projects.filter(p => p.currency === currency && (!filters.projectId || p.id === filters.projectId))} columns={[{ key: 'clientName', label: 'Client' }, { key: 'title', label: 'Project' }, { key: 'received', label: 'One-time paid (all dates)', render: p => money(p.received, p.currency) }, { key: 'remaining', label: 'One-time pending', render: p => p.balanceNeedsReview ? 'Needs review' : money(p.remaining, p.currency) }, { key: 'monthlyOutstanding', label: 'Monthly pending through current month', render: p => money(p.monthlyOutstanding, p.currency) }]} actions={p => <a href={`/admin/projects?project=${p.id}`}>Open Project</a>} /><p className="finance-attention">Collections are grouped by actual receipt date. Billing month is shown separately. Monthly pending includes agreed periods from Go-Live, including periods not yet billed; setup/development balances are all-time balances. Client collections are separate from ZeroOne's company share.</p><div className="finance-actions">{['xlsx', 'pdf'].map(format => <button key={format} onClick={() => download(`/export?${query}&report=income&format=${format}`, `income.${format}`)}>Export {format === 'xlsx' ? 'Excel' : 'PDF'}</button>)}<a href="/admin/finance/income?advanced=1">Advanced receivables and accounting allocation</a></div></>}
    {section === 'payouts' && <FinancePayoutsPanel formContent={activeForm} data={context} openForm={openForm} download={download} onSelectionChange={() => { setForm(null); setNotice(''); }} />}
    {section === 'projects' && <FinanceProjectsPanel token={token} billingFilters={filters} activityRevision={revision} data={context} openForm={openForm} download={download} clientId={clientId} initialProjectId={initialProjectId} request={request} createProject={values => action('/projects', values)} updateProject={(id, values) => action(`/projects/${id}`, values, 'PATCH')} />}
    {section === 'expenses' && historyExpense && <PayoutCalculatorDialog
      title="Expense Plan & History" label="Expense Plan & History" closeLabel="Close expense history"
      onClose={() => setHistoryExpenseId(null)}>
      <div className="expense-history-content">
        <p className="expense-history-name">{historyExpense.description}</p>
        {historyExpense.reporting_period && <section>
          <h3>Request summary</h3>
          <dl className="finance-form-grid">
            <div><dt>Employee Name</dt><dd>{historyExpense.employee_name || historyExpense.payer_name}</dd></div>
            <div><dt>Reporting Period</dt><dd>{historyExpense.reporting_period}</dd></div>
            <div><dt>Total Requested</dt><dd>{money(historyExpense.amount, historyExpense.currency)}</dd></div>
            <div><dt>Total Approved</dt><dd>{money(historyExpense.status === 'approved' ? historyExpense.amount : 0, historyExpense.currency)}</dd></div>
          </dl>
        </section>}
        {historyExpense.reason && <p><strong>{historyExpense.review_classification === 'zeroone_maintenance' ? 'Maintenance purpose' : 'Remarks'}</strong> · {historyExpense.reason}</p>}
        {historyExpense.schedule?.length > 0 && <section>
          <h3>Company payment plan</h3>
          <ul>{historyExpense.schedule.map((item, index) => <li key={index}>
            {historyExpense.arrangement === 'installment' ? `Installment ${index + 1}` : 'Full payment'} · {money(item.amount, historyExpense.currency)} · Due {item.dueOn}
          </li>)}</ul>
        </section>}
        {historyExpense.card_schedule?.length > 0 && <section>
          <h3>Personal card plan</h3>
          <p>{historyExpense.card_label || historyExpense.payer_name} · Owner paid {money(historyExpense.card_paid, historyExpense.currency)} · Card remaining {money(historyExpense.card_remaining, historyExpense.currency)}</p>
          <ul>{historyExpense.card_schedule.map((item, index) => <li key={index}>
            Installment {index + 1} · {money(item.amount, historyExpense.currency)} + interest {money(item.interest, historyExpense.currency)} + fees {money(item.fees, historyExpense.currency)} · Due {item.dueOn}
          </li>)}</ul>
        </section>}
        <LocalActivity activityLabel="Expense payment activity" entries={[
          ...data.cardPayments.filter(payment => payment.expense_id === historyExpense.id).map(payment => transactionEntry(payment, 'Owner card payment', historyExpense.currency)),
          ...data.payments.filter(payment => payment.expense_id === historyExpense.id).map(payment => transactionEntry(payment, 'Company payment', historyExpense.currency))
        ]} />
      </div>
    </PayoutCalculatorDialog>}
    {section === 'expenses' && <><Table title="Recorded expenses" rows={data.expenses} columns={[{ key: 'expense_date', label: 'Original date', render: e => day(e.expense_date) }, { key: 'description', label: 'Expense' }, { key: 'external_reference', label: 'Reference number' }, { key: 'recipient_name', label: 'Payable to', render: e => e.recipient_name || 'Historical record — see description' }, { key: 'funding_pool', label: 'Charge to', render: e => e.review_classification === 'zeroone_maintenance' ? 'ZeroOne Maintenance' : e.project_id ? data.projects.find(project => project.id === e.project_id)?.title || 'Project' : e.funding_pool === 'reserve' && !e.recoverable ? 'Company Reserve / General Company Expenses' : e.funding_pool === 'saas_monthly' ? 'SaaS Monthly Income' : e.funding_pool === 'unassigned' ? 'Awaiting approval' : e.funding_pool || 'Historical / unclassified' }, { key: 'payment_status', label: 'Payment status', render: e => (e.payment_status || (Number(e.remaining) === 0 ? 'paid' : Number(e.paid) > 0 ? 'partially_paid' : 'unpaid')).replaceAll('_', ' ') }, { key: 'amount', label: 'Full cost', render: e => money(e.amount, e.currency) }, { key: 'paid', label: 'Company paid', render: e => money(e.paid, e.currency) }, { key: 'remaining', label: 'Company still owes', render: e => money(e.remaining, e.currency) }, { key: 'status', label: 'Approval', render: expense => <span className={expenseApprovalTone[expense.status] ? `expense-approval expense-approval--${expenseApprovalTone[expense.status]}` : undefined}>{expense.status.replaceAll('_', ' ')}</span> }, { key: 'deducted', label: 'Used in sharing deductions', render: e => money(e.deducted, e.currency) }]} actions={expenseActions} /><Table title="Company installments" rows={installmentRows} emptyMessage="No company installments." columns={[{ key: 'description', label: 'Expense' }, { key: 'recipient', label: 'Payable to' }, { key: 'dueOn', label: 'Due date' }, { key: 'amount', label: 'Installment', render: r => money(r.amount, r.currency) }, { key: 'remaining', label: 'Remaining', render: r => money(r.remaining, r.currency) }]} actions={row => {
      if (Number(row.remaining) === 0) return 'Paid';
      const expense = row.expense;
      if (expense.status === 'draft') return 'Awaiting submission';
      return <div className="expense-row-actions">
        {['submitted', 'under_review'].includes(expense.status) && <ExpenseAction icon="review" label="Review" primary onClick={() => reviewExpense(expense)} />}
        {expense.status === 'approved' && <ExpenseAction icon="payment" label="Record Payment" primary onClick={() => payExpense(expense)} />}
      </div>;
    }} /><p className="finance-attention">The original purchase is recorded once. Installments and reimbursements reduce the amount owed. Paying a personal credit card does not reduce company reimbursement obligations. Any company-agreed card interest/fees need a separate approved expense.</p></>}
    {section === 'flow' && <><Table title="Account money flow for selected period" rows={data.cashFlow} columns={[{ key: 'account', label: 'Account' }, { key: 'opening', label: 'Opening', render: r => money(r.opening, currency) }, { key: 'inflows', label: 'Money in', render: r => money(r.inflows, currency) }, { key: 'outflows', label: 'Money out', render: r => money(r.outflows, currency) }, { key: 'closing', label: 'Closing', render: r => money(r.closing, currency) }]} /><Table title="Financial transactions" rows={data.moneyFlow} columns={[{ key: 'date', label: 'Actual date' }, { key: 'account', label: 'Account' }, { key: 'kind', label: 'Movement' }, { key: 'gross', label: 'Client gross', render: r => r.gross ? money(r.gross, r.currency) : '—' }, { key: 'fee', label: 'Processing fee', render: r => r.fee ? money(r.fee, r.currency) : '—' }, { key: 'amount', label: 'Account movement', render: r => money(r.amount, r.currency) }, { key: 'reference', label: 'Reference' }, { key: 'description', label: 'Details' }]} /><p className="finance-attention">Account movements include both sides of transfers and historical corrections. Transfers move existing money and are excluded from Income. Expense deductions and reserve recovery are allocation decisions; only actual payments move bank/cash balances.</p><div className="finance-actions">{['xlsx', 'pdf'].map(format => <button key={format} onClick={() => download(`/export?${query}&report=flow&format=${format}`, `money-flow.${format}`)}>Export {format === 'xlsx' ? 'Excel' : 'PDF'}</button>)}<a href="/admin/finance/reports">Detailed Financial Reports</a></div><details className="finance-card"><summary>Advanced accounting tools</summary><div className="finance-actions"><a href="/admin/finance/bookkeeping">Posting, journals & audit trail</a><a href="/admin/finance/chart-of-accounts">Chart of Accounts</a><a href="/admin/finance/general-ledger">General Ledger</a><a href="/admin/finance/trial-balance">Trial Balance</a><a href="/admin/finance/settings">Finance Settings</a></div></details></>}
  </div>;
}
