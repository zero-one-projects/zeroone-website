import ProjectEditHistory from './ProjectEditHistory';
import { useEffect, useState } from 'react';
import { Status, Table, today } from './Forms';
import { additionalFeatureOptions } from '../utils/projectExtras.mjs';
import { openProjectBilling, projectBillingReturn } from '../utils/projectBillingNavigation';
import { projectServiceDates } from '../utils/projectServiceDates.mjs';
import { projectExpenseDeductions } from '../utils/payoutExpenseDeductions.mjs';
import { receivingAccount } from './bankAccounts';
import AddProjectDialog from './AddProjectDialog';
import { defaultPayoutShares, PayoutSharePreview, PayoutShareTable, ProjectOwnerShares, sumShareCents } from './PayoutShares';
import { money, day, field as F, options, choices, ExpenseDeductions } from './WorkflowFields';
const registrationLabel = origin => ({ manual_billing: 'Manual bill', in_person: 'In-person agreement', online: 'Online registration', existing_agreement: 'Existing agreement (manually added)', existing: 'Existing client — registration method not recorded' }[origin] || 'Registration method not recorded');
export default function FinanceProjectsPanel({ data, openForm, download, clientId = null, initialProjectId = null, request, createProject, updateProject, activityRevision, token, billingFilters, payoutOnly = false }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [historyRevision, setHistoryRevision] = useState(0);
  const requested = initialProjectId || new URLSearchParams(window.location.search).get('project');
  const [selected, setSelected] = useState(requested || ''), [status, setStatus] = useState('active'), [search, setSearch] = useState(''), [month, setMonth] = useState(() => {
    const stage = projectBillingReturn()?.stageKey;
    return stage?.startsWith('monthly:') ? stage.slice(8) : today().slice(0, 7);
  });
  const all = data.projects.filter(p => !clientId || p.client_id === clientId);
  useEffect(() => { const p = data.projects.find(p => p.id === requested); if (p) setStatus('all'); }, [requested, data.projects]);
  const project = all.find(p => p.id === selected);
  function openProject(p) { setSelected(p.id); }
  function closeEditor(savedId) {
    setEditing(null);
    if (savedId) {
      setSelected(savedId);
      setHistoryRevision(value => value + 1);
    }
  }
  const editDialog = editing && <AddProjectDialog project={editing} request={request} download={download}
    onSave={values => updateProject(editing.id, values)} onClose={closeEditor}
    onViewPayments={() => { setSelected(editing.id); setEditing(null); }} />;
  const accountField = F('accountId', 'Receiving / paying cash or bank account', 'select', { options: options(data.accounts.filter(a => a.is_active !== false && a.is_active !== 0 && (!project || a.currency === project.currency))) });
  const paymentFields = [accountField, F('date', 'Actual payment date', 'date'), F('amount', 'Client payment amount', 'number'), F('reference', 'Payment reference'), F('processingFee', 'Processing fee (zero when none)', 'number'), F('feeProvider', 'Payment processor', 'text', { required: false, when: v => Number(v.processingFee) > 0 }), F('feeAccountCode', 'Processing fee expense account', 'select', { options: data.chart.filter(c => c.category === 'expense').map(c => ({ value: c.code, label: `${c.code} — ${c.name}` })), when: v => Number(v.processingFee) > 0 }), F('receiptId', 'Supporting payment evidence', 'receipt', { upload: data.upload, required: false })];
  function payment(p, stageKey, amount, bill = null, source = null, extra = {}) {
    const currency = source?.currency || bill?.document.currency || p.currency;
    const projectAccountId = currency === p.currency ? p.receivingAccountId : null;
    const bank = receivingAccount(data, currency, projectAccountId);
    const eligibleBanks = bank ? [bank] : projectAccountId ? [] : data.accounts.filter(account =>
      account.kind === 'bank' && account.currency === currency && account.is_active !== false && account.is_active !== 0);
    const receivingField = F('accountId', 'Receiving bank account', 'custom', { render: (values, change) => <>
      <select aria-label="Receiving bank account" required value={values.accountId} onChange={event => change('accountId', event.target.value)}>
        <option value="">Select a {currency} bank account</option>
        {eligibleBanks.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
      </select>
      {projectAccountId && !bank && <small>The saved receiving bank is unavailable. Choose an active bank in Edit Project.</small>}
      {!projectAccountId && !eligibleBanks.length && <small>Add a {currency} savings account in <a className="underline" href="/admin/finance/flow">Money Flow &amp; Reports</a>.</small>}
    </> });
    openForm(source ? 'Allocate confirmed payment to an account' : 'Confirm client payment', `/projects/${p.id}/payments`, source ? [receivingField, ...(Number(source.fee) > 0 ? [paymentFields.find(f => f.name === 'feeAccountCode')] : [])] : paymentFields.map(field => field.name === 'accountId' ? receivingField : field), { ...extra, accountId: bank?.id || '', stageKey, amount, processingFee: '0.00', date: today(), ...(bill ? { billingId: bill.id } : {}), ...(source ? { sourceKey: source.key, processingFee: source.fee } : {}) });
  }
  function recordMonthlyPeriod(period) {
    const stageKey = `monthly:${period.period}`;
    const bill = project.bills.find(b => b.stageKey === stageKey && b.document.currency === project.currency && Number(b.remaining) > 0);
    payment(project, stageKey, bill ? String(Math.min(Number(period.remaining), Number(bill.remaining))) : period.remaining, bill, null, { createMonthlyBill: Boolean(project.monthlyAllowed && !bill) });
  }
  function downloadBill(bill) {
    download(`/api/admin/billing/${bill.id}/pdf`, `${bill.reference}.pdf`);
  }
  function monthlyPeriodActions(period) {
    if (Number(period.remaining) <= 0) {
      const bill = project.bills.find(item => item.stageKey === `monthly:${period.period}` && item.document.currency === project.currency);
      return <><Status value={Number(period.paid) > 0 ? 'paid' : 'settled'} />
        {bill && <button type="button" className="project-payment-action" onClick={() => downloadBill(bill)}>Download Bill</button>}
      </>;
    }
    if (!project.active || (period.serviceFrom || `${period.period}-01`) > today()) return null;
    return <>
      <button type="button" className="project-payment-action" onClick={() => recordMonthlyPeriod(period)}>Record Payment</button>
      {project.monthlyAllowed && <button type="button" className="project-payment-action" data-project-billing-stage={`monthly:${period.period}`} onClick={() => openProjectBilling(project.id, `monthly:${period.period}`, billingFilters)}>Generate / Open Bill</button>}
    </>;
  }

  function eligibleReceipts(p, milestone) {
    return p.receipts.filter(receipt => receipt.stageKey === milestone.stageKey && receipt.eligibleForPayout && !receipt.monthly && receipt.currency === p.currency);
  }

  function payoutEstimate(p, receipts) {
    const gross = receipts.reduce((sum, receipt) => sum + Math.round(Number(receipt.amount) * 100), 0);
    const fees = receipts.reduce((sum, receipt) => sum + Math.round(Number(receipt.fee || 0) * 100), 0);
    const expenses = projectExpenseDeductions(data.expenses, p, gross - fees);
    const deduction = expenses.reduce((sum, expense) => sum + Math.round(Number(expense.amount) * 100), 0);
    return { gross, fees, expenses, deduction, net: gross - fees - deduction };
  }

  function allocate(p, milestone) {
    const candidates = eligibleReceipts(p, milestone);
    const recipients = data.payoutSettings?.recipients;
    const shares = recipients ? Object.fromEntries(recipients.map(({ key, percentage }) => [key, percentage])) : defaultPayoutShares;
    const reserveRecoveries = data.expenses.filter(expense => expense.status === 'approved' &&
      expense.currency === p.currency && expense.funding_pool === 'reserve' && expense.recoverable)
      .map(expense => ({ ...expense, deductibleRemaining: Math.min(Number(expense.deductibleRemaining), Number(expense.paid) - Number(expense.deducted)).toFixed(2) }))
      .filter(expense => Number(expense.deductibleRemaining) > 0);
    openForm(`Allocate ${milestone.name}`, `/projects/${p.id}/allocations`, [
      F('sourceKeys', 'Confirmed payments from one account', 'multiple', { group: true, options: candidates.map(receipt => {
        const account = data.accounts.find(account => account.id === receipt.accountId);
        const estimate = candidates.length === 1 ? payoutEstimate(p, [receipt]) : null;
        return {
          value: receipt.key,
          label: <span>
            {receipt.reference}{' · '}
            <strong className="payout-amount-collected">{money(receipt.amount, p.currency)}</strong> collected
            {estimate && estimate.net !== estimate.gross && <>
              {' · '}<strong className="payout-amount-net">{money(estimate.net / 100, p.currency)}</strong> after fees and project expenses
            </>}
            {account && <> · {account.name}</>}
          </span>
        };
      }) }),
      ...(reserveRecoveries.length ? [F('deductions', 'Company reserve recovery', 'custom', {
        group: true,
        render: (values, change) => <ExpenseDeductions expenses={reserveRecoveries} currency={p.currency}
          value={values.deductions} onChange={next => change('deductions', next)} />
      })] : []),
      F('preview', 'Allocation preview', 'custom', { group: true, render: values => {
        const selected = candidates.filter(receipt => values.sourceKeys.includes(receipt.key));
        if (!selected.length) return <p>Select a payment to preview the allocation.</p>;
        const estimate = payoutEstimate(p, selected);
        const recovery = values.deductions.reduce((sum, item) => sum + Math.round(Number(item.amount) * 100), 0);
        const available = Math.max(0, estimate.net - recovery);
        return <div className="payout-calculator-preview">
          <div>
            <dl className="payout-calculator-totals">
              <div><dt>Collected</dt><dd>{money(estimate.gross / 100, p.currency)}</dd></div>
              <div><dt>Processing fees</dt><dd>{money(estimate.fees / 100, p.currency)}</dd></div>
              <div><dt>Approved expenses</dt><dd>{money(estimate.deduction / 100, p.currency)}</dd></div>
              {recovery > 0 && <div><dt>Reserve recovery</dt><dd>{money(recovery / 100, p.currency)}</dd></div>}
              <div><dt>Available for sharing</dt><dd>{money(available / 100, p.currency)}</dd></div>
            </dl>
            {estimate.expenses.length > 0 && <ul className="payout-calculator-expenses" aria-label="Approved expenses deducted automatically">
              {estimate.expenses.map(expense => <li key={expense.id}>{expense.description} · {money(expense.amount, p.currency)}</li>)}
            </ul>}
          </div>
          <PayoutSharePreview net={available / 100} shares={shares} recipients={recipients} currency={p.currency} />
        </div>;
      } })
    ], { stageKey: milestone.stageKey, sourceKeys: [], deductions: [], shares: { ...shares }, shareRevision: data.payoutSettings?.revision });
  }
  function send(bill, p) { openForm('Send billing to client', `/api/admin/billing/${bill.id}/send`, [F('recipient', 'Client email', 'email'), F('cc', 'CC (optional)', 'text', { required: false }), F('note', 'Email note (optional)', 'textarea', { required: false })], { recipient: p.clientEmail, cc: '', note: '', previousSentAt: bill.emailSentAt || null }); }
  if (!project) return <section className="finance-card">{editDialog}{createProject && <div className="finance-actions"><button type="button" className="finance-primary admin-brand-surface" onClick={() => setAdding(true)}>Add Project</button></div>}{adding && <AddProjectDialog request={request} onSave={createProject} clientId={clientId} onClose={id => { setAdding(false); if (id) { setSelected(''); setSearch(''); setStatus('active'); } }} />}<div className="finance-filters"><label>Search client or system<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label><label>Project status<select value={status} onChange={e => setStatus(e.target.value)}><option value="active">Active</option><option value="all">All records</option><option value="closed">Inactive / closed</option></select></label></div><Table title="Client projects and systems" rows={all.filter(p => (status === 'all' || (status === 'active' ? p.active : !p.active)) && `${p.clientName} ${p.title}`.toLowerCase().includes(search.toLowerCase()))} columns={[{ key: 'clientName', label: 'Client' }, { key: 'title', label: 'System / project' }, { key: 'origin', label: 'Registered', render: p => p.manualBillingTypeLabel || registrationLabel(p.origin) }, { key: 'total', label: 'Agreed one-time price', render: p => Number(p.total) > 0 ? money(p.total, p.currency) : 'Needs setup' }, { key: 'received', label: 'One-time paid', render: p => money(p.received, p.currency) }, { key: 'remaining', label: 'One-time balance', render: p => p.balanceNeedsReview ? 'Needs review' : money(p.remaining, p.currency) }, { key: 'monthlyOutstanding', label: 'Monthly pending', render: p => money(p.monthlyOutstanding, p.currency) }]} actions={p => <button onClick={() => openProject(p)}>Open Project</button>} /><p className="finance-attention">Projects from manual bills, registered in-person clients, and approved online agreements appear automatically. Monthly balances are separate from setup and development payments.</p></section>;
  const serviceDates = projectServiceDates(project.group, project.goLiveOn);
  const completion = project.completion;
  function markCompleted() {
    openForm('Project Completed', `/projects/${project.id}/complete`, [
      F('summary', 'Project', 'custom', {
        group: true,
        render: () => <p>Mark {project.title} as completed and open its free-support ticket history.</p>
      })
    ]);
  }
  function addSupportTicket() {
    openForm('Add Support Ticket', `/projects/${project.id}/support-tickets`, [
      F('title', 'Ticket support'),
      F('date', 'Date', 'date'),
      F('issue', 'Issue', 'textarea')
    ], {date: today() > completion.through ? completion.through : today()});
  }
  const allocations = data.distributions.filter(d => d.project_id === project.id);
  const monthlyStage = `monthly:${month}`, monthly = project.monthlyPeriods.find(m => m.period === month), monthBill = project.bills.find(b => b.stageKey === monthlyStage);
  const ownerRemaining = (allocation, owner) => Math.max(0, Math.round((Number(allocation.snapshot.amounts[owner.key] || 0) - data.payments.filter(pay => pay.distribution_id === allocation.id && Number(pay.beneficiary_id) === Number(owner.id)).reduce((n,pay) => n + Number(pay.amount), 0)) * 100) / 100);
  const unpaidOwners = allocation => allocation.snapshot.owners.filter(owner => ownerRemaining(allocation, owner) > 0);
  function recordPayout(allocation) {
    const recipients = unpaidOwners(allocation);
    openForm('Record actual owner payout', `/allocations/${allocation.id}/payments`, [
      F('ownerId', 'Owner receiving payment', 'select', { options: options(recipients) }),
      accountField,
      F('expectedAmount', 'Expected amount', 'text', {
        render: values => {
          const owner = recipients.find(recipient => String(recipient.id) === String(values.ownerId));
          return <input readOnly value={owner ? money(ownerRemaining(allocation, owner), project.currency) : ''} />;
        }
      }),
      F('amount', 'Payout amount actually released', 'money'),
      F('date', 'Actual payout date', 'date'),
      F('reference', 'Payout reference'),
      F('receiptId', 'Payment evidence', 'receipt', { upload: data.upload, required: false })
    ], { date: today() });
  }
  function reviewPayout(allocation) {
    const { snapshot } = allocation;
    const recipients = Object.keys(snapshot.amounts).map(key => ({
      key,
      name: key === 'reserve' ? 'ZeroOne reserve' : snapshot.owners.find(owner => owner.key === key)?.name || key
    }));
    openForm('Approve payout allocation', `/allocations/${allocation.id}/approve`, [
      F('summary', 'Allocation summary', 'custom', {
        group: true,
        render: () => <div className="payout-review-body">
          <div className="payout-review-project">
            <strong>{project.title}</strong>
            <p>{project.clientName} · {snapshot.stageName || allocation.stage_key}</p>
          </div>
          <div className="payout-calculator-preview">
            <dl className="payout-calculator-totals">
              <div><dt>Collected</dt><dd>{money(allocation.basis_amount, project.currency)}</dd></div>
              <div><dt>Fees and deductions</dt><dd>{money(allocation.deductible_amount, project.currency)}</dd></div>
              <div><dt>Available for sharing</dt><dd>{money(allocation.net_amount, project.currency)}</dd></div>
            </dl>
            <PayoutShareTable label="Shares to approve" amounts={snapshot.amounts} shares={snapshot.percentages}
              recipients={recipients} currency={project.currency} />
          </div>
          <p>Record owner payments separately after approval.</p>
        </div>
      }),
      F('reason', 'Approval reason', 'textarea')
    ]);
  }
  const payoutAllocations = <Table title="Milestone & setup payout allocations" rows={allocations} columns={[{ key: 'stage_key', label: 'Milestone / setup fee' }, { key: 'basis_amount', label: 'Collection', render: r => money(r.basis_amount, project.currency) }, { key: 'deductible_amount', label: 'Fees + deductions', render: r => money(r.deductible_amount, project.currency) }, { key: 'net_amount', label: 'Available for sharing', render: r => money(r.net_amount, project.currency) }, { key: 'status', label: 'Status' }]} actions={d => <><details><summary>Owner breakdown</summary>{Object.entries(d.snapshot.amounts).map(([key, amount]) => <p key={key}>{d.snapshot.owners.find(owner => owner.key === key)?.name || 'ZeroOne reserve'} · {d.snapshot.percentages[key]}% · {money(amount, project.currency)}</p>)}</details>{d.status === 'for_review' && <>
    <button type="button" onClick={() => reviewPayout(d)}>Review & Approve</button>
    <button type="button" onClick={() => openForm('Discard payout draft', `/allocations/${d.id}/discard`, [
      F('summary', 'Draft allocation', 'custom', {
        group: true,
        render: () => <p>Discard this draft to make its payments available for a new allocation.</p>
      })
    ])}>Discard Draft</button>
  </>}{d.status === 'approved' && unpaidOwners(d).length > 0 && <button onClick={() => recordPayout(d)}>Record Payout</button>}</>} />;
  const payouts = data.payments.filter(payment => payment.project_id === project.id && payment.kind === 'earnings');
  const payoutTransactions = <Table
    title={payoutOnly ? 'Actual owner payout history' : 'Payout transactions'}
    rows={payouts}
    emptyMessage="No payouts recorded for this project."
    columns={[
      { key: 'payment_date', label: 'Paid on', render: payment => day(payment.payment_date) },
      { key: 'recipient', label: 'Owner' },
      { key: 'amount', label: 'Paid', render: payment => money(payment.amount, payment.currency) },
      { key: 'account', label: 'From account' },
      { key: 'reference', label: 'Reference' }
    ]}
  />;
  if (payoutOnly) return <div className="workflow-project payout-page-tables">
    <ProjectOwnerShares recipients={data.payoutSettings?.recipients} allocations={allocations} payments={data.payments.filter(p => p.project_id === project.id)} currency={project.currency} />
    <p className="payout-page-help">Monthly subscription and maintenance receipts stay in company funds.</p>
    <Table title="Collections available for payout" emptyMessage="No confirmed payments are available to allocate." rows={project.milestones.flatMap(milestone => {
      const receipts = eligibleReceipts(project, milestone);
      return receipts.length ? [{ ...milestone, ...payoutEstimate(project, receipts) }] : [];
    })} columns={[
      { key: 'name', label: 'Payment purpose' },
      { key: 'gross', label: 'Eligible client payments', render: row => money(row.gross / 100, project.currency) },
      { key: 'fees', label: 'Processing fees', render: row => money(row.fees / 100, project.currency) },
      { key: 'deduction', label: 'Approved expense deductions', render: row => money(row.deduction / 100, project.currency) },
      { key: 'net', label: 'Available for payout', render: row => money(row.net / 100, project.currency) }
    ]} actions={milestone => <button type="button" className="payout-page-calculate" onClick={() => allocate(project, milestone)}>Calculate Payout</button>} />
    <Table title="Project expense history"
      rows={data.expenses.filter(expense => expense.project_id === project.id)}
      emptyMessage="No expenses have been recorded for this project."
      columns={[
        { key: 'expense_date', label: 'Expense date', render: expense => day(expense.expense_date) },
        { key: 'description', label: 'Expense' },
        { key: 'external_reference', label: 'Reference number' },
        { key: 'status', label: 'Approval', render: expense => <Status value={expense.status} /> },
        { key: 'amount', label: 'Full cost', render: expense => money(expense.amount, expense.currency) },
        { key: 'paid', label: 'Company paid', render: expense => money(expense.paid, expense.currency) },
        { key: 'deducted', label: 'Used in payout deductions', render: expense => money(expense.deducted, expense.currency) }
      ]}
    />
    {payoutAllocations}
    {payoutTransactions}
  </div>;
  const companyReserveCents = sumShareCents(allocations.filter(allocation => allocation.status === 'approved'), 'reserve');
  const payoutTotals = new Map();
  for (const payout of payouts) {
    const cents = Math.round(Number(payout.amount) * 100);
    payoutTotals.set(payout.currency, (payoutTotals.get(payout.currency) || 0) + cents);
  }
  const totalPaidOut = payouts.length
    ? Array.from(payoutTotals, ([currency, cents]) => money(cents / 100, currency)).join(' · ')
    : money(0, project.currency);
  return <section className="finance-card workflow-project">{editDialog}
    <div className="finance-actions"><button className="finance-secondary" onClick={() => setSelected('')}>Back to projects</button>{updateProject && !project.quotation_id && !project.manualBillingType && <button type="button" className="finance-secondary" onClick={() => setEditing(project)}>Edit Project</button>}<a href={`/admin/clients?type=${project.clientType || project.group}&client=${project.client_id}`}>Client Record</a>
      {!project.manualBillingType && (completion ? <Status value="completed" />
        : <button type="button" className="finance-secondary disabled:opacity-50" disabled={!project.canComplete}
          title={project.canComplete ? undefined : 'Available after all agreed milestones are fully paid'} onClick={markCompleted}>Project Completed</button>)}
    </div><div className="workflow-project-heading"><h2>{project.clientName}</h2><p>{project.title} · {project.manualBillingTypeLabel || registrationLabel(project.origin)}</p>{project.mobileApp && <p>Mobile app: {project.mobileApp === 'included' ? 'Included' : 'Not included'}</p>}</div><div className="finance-stats"><article><span>Total company reserve</span><strong>{money(companyReserveCents / 100, project.currency)}</strong></article><article><span>One-time received</span><strong>{money(project.received, project.currency)}</strong></article><article><span>One-time remaining</span><strong>{project.balanceNeedsReview ? 'Needs review' : money(project.remaining, project.currency)}</strong></article><article><span>Monthly amounts pending</span><strong>{money(project.monthlyOutstanding, project.currency)}</strong></article>
      <article><span>Total payouts</span><strong>{totalPaidOut}</strong></article>
    </div>{project.balanceNeedsReview && <p className="finance-attention">{Number(project.total) === 0 ? 'The agreed one-time price has not been saved.' : 'Historical payments use a different currency. Review the agreed settlement currency before treating this amount as debt.'} Existing receipts are preserved.</p>}{project.otherCurrencyReceipts?.length > 0 && <p>Other-currency receipts: {project.otherCurrencyReceipts.map(r => money(r.amount, r.currency)).join(' · ')}</p>}
    {Number(project.rushFee) > 0 && <p>Base setup / development price: {money(project.basePrice, project.currency)} · Rush fee: {money(project.rushFee, project.currency)} (included in the one-time price).</p>}
    {project.additionalFeatures && project.additionalFeatures !== 'none' && <p>Additional features: {additionalFeatureOptions.find(([key]) => key === project.additionalFeatures)?.[1]}</p>}
    {project.contractFile && <div className="finance-actions"><button type="button" className="finance-secondary inline-flex items-center gap-2" onClick={() => download(project.contractFile.downloadPath, project.contractFile.fileName)}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></svg>Download Contract</button></div>}
    {completion ? <section className="workflow-support" aria-label="Three months of free support">
      <div className="finance-actions justify-between">
        <div><h3>Three months of free support</h3>
          <p>Completed on {completion.completedOn} · Support from {completion.from} through {completion.through}</p></div>
        <button type="button" className="finance-secondary disabled:opacity-50" disabled={today() < completion.from}
          onClick={addSupportTicket}>Add Support Ticket</button>
      </div>
      <Table title="Free support tickets" rows={completion.tickets} emptyMessage="No support tickets recorded." columns={[
        { key: 'title', label: 'Ticket support' }, { key: 'number', label: 'Ticket number' },
        { key: 'issue', label: 'Issue' }, { key: 'date', label: 'Date' }
      ]} />
    </section> : !project.manualBillingType && project.group === 'project' && <section className="workflow-support"><h3>Free support</h3><p>Go-Live: {project.goLiveOn || 'Not yet confirmed'}</p><p>{serviceDates.supportFrom ? `Three months of free support: ${serviceDates.supportFrom} through ${serviceDates.supportThrough}.` : 'Three months of free support begins when the Go-Live date is confirmed.'} No monthly payments.</p></section>}
    {project.historicalScheduleNeedsReview && <p className="finance-attention">Historical payments do not follow the current milestone schedule. The project total and saved receipts remain authoritative; a milestone row is not an additional client debt. Review the original agreement before requesting another payment.</p>}
    <Table title={project.manualBillingType ? 'Manual billing charge' : 'Setup fee / development milestones'} rows={project.milestones} columns={[{ key: 'name', label: 'Purpose' }, { key: 'amount', label: 'Agreed', render: r => money(r.amount, project.currency) }, { key: 'received', label: 'Confirmed paid', render: r => money(r.received, project.currency) }, { key: 'remaining', label: 'Remaining', render: r => money(r.remaining, project.currency) }]} actions={milestone => {
      const pending = project.receipts.filter(receipt => receipt.stageKey === milestone.stageKey && !receipt.allocated);
      const canRecord = project.active && !project.balanceNeedsReview
        && Number(project.remaining) > 0 && Number(milestone.remaining) > 0;
      const recorded = Number(milestone.received) > 0 && Number(milestone.remaining) === 0 && !pending.length;
      return <>
        {recorded && <Status value="recorded" />}
        {canRecord && <>
          <button type="button" className="project-payment-action" onClick={() => payment(project, milestone.stageKey, milestone.remaining,
            project.bills.find(bill => bill.stageKey === milestone.stageKey && Number(bill.remaining) > 0 && !bill.paidAt))}>Record Payment</button>
          <button type="button" className="project-payment-action" data-project-billing-stage={milestone.stageKey} onClick={() => openProjectBilling(project.id, milestone.stageKey, billingFilters)}>Generate / Open Bill</button>
        </>}
        {pending.map(receipt => <button key={receipt.key} type="button" className="project-payment-action"
          onClick={() => payment(project, receipt.stageKey, receipt.amount, null, receipt)}>
          Allocate Account{pending.length > 1 ? ` · ${receipt.reference}` : ''}
        </button>)}
      </>;
    }} />
    {payoutTransactions}
    {!project.manualBillingType && <div className="finance-actions"><button className="finance-secondary" onClick={() => openForm('Project billing settings', `/projects/${project.id}/settings`, [F('goLiveOn', 'Official Go-Live date', 'date', { required: false }), ...(project.group !== 'project' ? [F('monthlyFee', project.group === 'hybrid' ? 'Agreed monthly maintenance' : 'Agreed monthly subscription', 'number', { readOnly: project.origin === 'online' }), F('monthlyMethod', 'Monthly billing handled by', 'select', { options: choices([['zeroone', 'ZeroOne monthly billing'], ['external', 'Client system / external billing']]) })] : []), F('reason', 'Change reason', 'textarea')], { goLiveOn: project.goLiveOn, monthlyFee: project.monthlyFee, monthlyMethod: project.monthlyMethod })}>Go-Live & Monthly Settings</button></div>}
    {project.billingPeriod === 'yearly' && <p className="finance-attention">This agreement is billed annually. Continue its existing annual schedule in <a href="/admin/billing">Billing</a>.</p>}{!project.manualBillingType && project.group !== 'project' && project.billingPeriod !== 'yearly' && <section className="workflow-monthly"><h3>{project.group === 'hybrid' ? 'Monthly maintenance' : 'Monthly subscription'}</h3><p>Starts at official Go-Live: {project.goLiveOn || 'Not yet recorded'} · {money(project.monthlyFee, project.currency)} / month · {project.monthlyAllowed ? 'ZeroOne billing enabled' : 'Externally billed; record payments only'}</p><div className="finance-actions"><label>Billing month<input type="month" value={month} min={project.goLiveOn?.slice(0, 7)} onChange={e => setMonth(e.target.value)} /></label>{project.monthlyAllowed ? <><button className="project-payment-action" disabled={!project.goLiveOn || !Number(project.monthlyFee) || !project.active} data-project-billing-stage={monthlyStage} onClick={() => openProjectBilling(project.id, monthlyStage, billingFilters)}>Generate / Open Monthly Bill</button>{monthBill && Number(monthBill.remaining) > 0 && <button className="project-payment-action" onClick={() => payment(project, monthlyStage, monthBill.remaining, monthBill)}>Record Monthly Payment</button>}</> : <button className="project-payment-action" disabled={!project.goLiveOn || !Number(project.monthlyFee) || !project.active} onClick={() => payment(project, monthlyStage, monthly?.remaining || project.monthlyFee)}>Record External Monthly Payment</button>}</div><Table title="Monthly payment periods" rows={project.monthlyPeriods.slice(-12).reverse().map(r => ({ ...r, id: r.period }))} columns={[{ key: 'period', label: 'Period' }, { key: 'serviceFrom', label: 'Service from' }, { key: 'serviceThrough', label: 'Service through' }, { key: 'amount', label: 'Monthly fee', render: r => money(r.amount, project.currency) }, { key: 'credit', label: 'Bill credit / advance', render: r => money(r.credit, project.currency) }, { key: 'paid', label: 'Paid', render: r => money(r.paid, project.currency) }, { key: 'remaining', label: 'Pending', render: r => money(r.remaining, project.currency) }]} actions={monthlyPeriodActions} /><p>Issued monthly bills pending: {money(project.monthlyBilledOutstanding, project.currency)}. Expected balances include agreed periods that have not been billed. Service cycles start on the Go-Live anniversary date.</p><p className="finance-attention">Monthly subscription and maintenance receipts are excluded from owner payout calculations. Master Data determines whether the system can generate monthly bills.</p></section>}
    {project.upgradeQuotations?.length > 0 && <Table title="Approved upgrade quotations" rows={project.upgradeQuotations} columns={[
      { key: 'title', label: 'Upgrade' },
      { key: 'reference', label: 'Quotation', render: row => <a className="project-payment-action" href={`/admin/quotations?id=${row.id}`}>{row.reference}</a> }
    ]} />}
    <Table title="Billing statements" rows={project.bills} columns={[{ key: 'reference', label: 'Bill' }, { key: 'stageKey', label: 'Purpose / month', render: row => row.document?.billingTypeLabel || row.billingTypeLabel || (row.stageKey.startsWith('upgrade:') ? 'Project upgrade' : row.stageKey) }, { key: 'amount', label: 'Billed', render: r => money(r.amount, r.document.currency) }, { key: 'paid', label: 'Paid', render: r => money(r.paid, r.document.currency) }, { key: 'remaining', label: 'Pending', render: r => money(r.remaining, r.document.currency) }, { key: 'paymentStatus', label: 'Status' }]} actions={b => <><button onClick={() => downloadBill(b)}>Download PDF</button>{b.canShare && <button onClick={() => send(b, project)}>Send Bill</button>}{!b.paidAt && Number(b.remaining) > 0 && <button onClick={() => payment(project, b.stageKey, b.remaining, b)}>Confirm Payment</button>}</>} />
    <Table title="Confirmed client payments" rows={project.receipts.map(r => ({ ...r, id: r.key }))} columns={[{ key: 'date', label: 'Payment date' }, { key: 'stageKey', label: 'Purpose / month', render: row => row.document?.billingTypeLabel || row.billingTypeLabel || (row.stageKey.startsWith('upgrade:') ? 'Project upgrade' : row.stageKey) }, { key: 'amount', label: 'Client paid', render: r => money(r.amount, r.currency) }, { key: 'fee', label: 'Fee', render: r => money(r.fee, r.currency) }, { key: 'net', label: 'Net received', render: r => money(r.net, r.currency) }, { key: 'reference', label: 'Reference' }, { key: 'allocated', label: 'Account', render: r => r.allocated ? data.accounts.find(a => a.id === r.accountId)?.name || 'Recorded' : 'Awaiting allocation' }]} actions={r => r.allocated ? <Status value="recorded" /> : <button onClick={() => payment(project, r.stageKey, r.amount, null, r)}>Allocate Account</button>} />
    <Table title="Project expenses" rows={project.expenses || []} columns={[{ key: 'description', label: 'Expense' }, { key: 'status', label: 'Approval' }, { key: 'amount', label: 'Assigned cost', render: e => money(e.amount, e.currency) }, { key: 'paid', label: 'Actually paid', render: e => money(e.paid, e.currency) }, { key: 'remaining', label: 'Unpaid', render: e => money(e.remaining, e.currency) }, { key: 'planned_account_id', label: 'Planned paying bank', render: e => data.accounts.find(a => a.id === e.planned_account_id)?.name || 'Not recorded' }]} />
    {payoutAllocations}
    {request && <ProjectEditHistory key={project.id} projectId={project.id} request={request} token={token} revision={historyRevision} refreshRevision={activityRevision} />}
  </section>;
}
