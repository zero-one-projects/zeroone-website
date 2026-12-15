import ActionIcon from './ActionIcon';
import ProjectBillingDialog from './ProjectBillingDialog';
import BillingPaymentDialog from './BillingPaymentDialog';
import { billingStatus } from '../utils/billingStatus';
import RegisteredClientBilling from './RegisteredClientBilling';
import ConfirmModal from './ConfirmModal';
import Toast from './Toast';
import { useCallback, useEffect, useRef, useState } from 'react';
import BillingDeleteDialog from './BillingDeleteDialog';
import BillingEditDialog from './BillingEditDialog';
import BillingDeletionHistory from './BillingDeletionHistory';
import ClientBillGenerator from './ClientBillGenerator';
import ClientBillingSetup from './ClientBillingSetup';
import BillingPaymentDetailsButton from './BillingPaymentDetailsButton';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import { returnFromProjectBilling } from '../utils/projectBillingNavigation';
const field = 'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-950';
const primary = 'admin-brand-surface rounded-lg px-5 py-3 text-sm font-bold disabled:opacity-40';
const secondary = 'rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-[#514568] disabled:opacity-40';
const actionTones = {
  neutral: 'text-[#514568] hover:bg-slate-100',
  success: 'text-emerald-700 hover:bg-emerald-50',
  danger: 'text-rose-700 hover:bg-rose-50'
};

function BillingAction({ icon, label, title = label, href, disabled, onClick, tone = 'neutral' }) {
  const className = `inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md transition
    focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600
    disabled:opacity-40 ${actionTones[tone]}`;
  const symbol = <ActionIcon name={icon} />;
  return href
    ? <a href={href} className={className} aria-label={label} title={title}>{symbol}</a>
    : <button type="button" className={className} aria-label={label} title={title} disabled={disabled} onClick={onClick}>{symbol}</button>;
}

function today() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }); }
export default function BillingPanel({ token, client = null, sources = [], onProfileSaved, reviewStatement = null, canViewProjects = false }) {
  const [creating, setCreating] = useState(false);
  const [projectBilling, setProjectBilling] = useState(() => {
    const query = new URLSearchParams(window.location.search);
    return !client && !reviewStatement && query.get('project') && query.get('stage') ? { projectId: query.get('project'), stage: query.get('stage') } : null;
  });
  function closeProjectBilling(billId) {
    setProjectBilling(null);
    const url = new URL(window.location.href); url.searchParams.delete('project'); url.searchParams.delete('stage');
    const state = { ...window.history.state };
    if (state.projectBillingProjectId && billId) state.projectBillingBillId = billId;
    window.history.replaceState(state, '', url.pathname + url.search + url.hash);
  }
  function cancelProjectBilling() {
    if (returnFromProjectBilling()) setProjectBilling(null);
    else closeProjectBilling();
  }
  function projectBillGenerated(payload) {
    billGenerated(payload);
    closeProjectBilling(payload.statement.id);
  }
  function billGenerated(payload) {
    setNotice({ text: payload.message || 'Billing statement saved successfully.', toast: true });
    if (!client) {
      setMonth(payload.statement.period); setPage(1); setQuery(''); setSearch(''); setClientFilter('');
    }
    setRevision(value => value + 1);
    window.dispatchEvent(new Event('billing-payment-updated'));
  }
  const [paidBill, setPaidBill] = useState(null);
  const [clockDate, setClockDate] = useState(() => today());
  useEffect(() => { const timer = setInterval(() => setClockDate(today()), 30000); return () => clearInterval(timer); }, []);
  const canDeliver = bill => billingStatus(bill, new Date(`${clockDate}T12:00:00+08:00`)).canShare;
  const canDelete = bill => !bill.paidAt && !bill.paymentDetails && bill.canDelete !== false;
  async function markPaid(paymentDetails) {
    if (busy) return;
    setBusy(true); setNotice(null);
    try {
      const response = await request(`/${paidBill.id}/paid`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmed: true, paymentDetails }) });
      const payload = await response.json();
      setStatements(current => current.map(row => row.id === payload.statement.id ? { ...row, ...payload.statement } : row));
      setPaidBill(null); setClientLink(''); setNotice({ text: payload.message });
      try { window.localStorage.setItem('zerooneBillingPaymentUpdated', String(Date.now())); } catch { /* Same-tab refresh remains available. */ }
      window.dispatchEvent(new Event('billing-payment-updated'));
    } catch (error) { setNotice({ error: true, text: error.message }); setPaidBill(null); }
    finally { setBusy(false); }
  }
  const [billingClients,setBillingClients]=useState([]),[clientFilter,setClientFilter]=useState(''),[month,setMonth]=useState(client ? '' : (/^\d{4}-(0[1-9]|1[0-2])$/.test(new URLSearchParams(window.location.search).get('period') || '') ? new URLSearchParams(window.location.search).get('period') : today().slice(0,7)));
  const [linkBill,setLinkBill]=useState(null),[linkTargets,setLinkTargets]=useState({});
  const [statements, setStatements] = useState(() => reviewStatement ? [reviewStatement] : []);
  const [loading, setLoading] = useState(!reviewStatement);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const closeSaveToast = useCallback(() => setNotice(current => current?.toast ? null : current), []);
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [preview, setPreview] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [deleteSelection, setDeleteSelection] = useState(null);
  const [editingBill, setEditingBill] = useState(null);
  const selectAll = useRef(null);
  const deletableStatements = statements.filter(canDelete);
  const selectedStatements = deletableStatements.filter(row => selectedIds.includes(row.id));
  useEffect(() => { setSelectedIds([]); }, [page, query, month, clientFilter]);
  useEffect(() => { if (selectAll.current) selectAll.current.indeterminate = selectedStatements.length > 0 && selectedStatements.length < deletableStatements.length; }, [selectedStatements.length, deletableStatements.length, loading]);
  const dialog = useRef(null);
  const [clientLink, setClientLink] = useState('');
  const [emailDraft, setEmailDraft] = useState(null);
  const emailDialog = useRef(null);
  const isEmailOpen = Boolean(emailDraft);
  const [manualOptions, setManualOptions] = useState(null);
  const [manualOptionsError, setManualOptionsError] = useState('');
  const [manualOptionsAttempt, setManualOptionsAttempt] = useState(0);
  const showCreateForm = !client && creating;
  const money = (value, currency) => new Intl.NumberFormat('en-PH', { style: 'currency', currency: currency || 'PHP' }).format(value);
  const request = useCallback(async (path, options = {}) => {
    const response = await fetch(`${getApiBaseUrl()}/api/admin/billing${path}`, { ...options, headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) } });
    if (!response.ok) { const payload = await response.json().catch(() => ({})); throw new Error(response.status === 401 ? 'Your admin session has expired. Please sign in again.' : payload.message || 'Unable to load billing.'); }
    return response;
  }, [token]);
  useEffect(() => {
    if (!showCreateForm) return undefined;
    const controller = new AbortController();
    request('/manual/options', { signal: controller.signal })
      .then(response => response.json())
      .then(payload => { if (!controller.signal.aborted) setManualOptions(payload); })
      .catch(error => { if (!controller.signal.aborted) setManualOptionsError(error.message); });
    return () => controller.abort();
  }, [showCreateForm, request, manualOptionsAttempt]);

  function toggleCreateForm() {
    if (!creating) {
      setManualOptions(null);
      setManualOptionsError('');
    }
    setCreating(!creating);
  }

  function manualBillGenerated(payload) {
    billGenerated(payload);
    setCreating(false);
  }

  useEffect(() => {
    if (reviewStatement) return undefined;
    const controller = new AbortController(); setLoading(true);
    Promise.all([request('/clients', { signal: controller.signal }).then(res => res.json()), request(`?page=${page}&search=${encodeURIComponent(query)}&period=${month}&clientId=${client?.id||clientFilter}`, { signal: controller.signal }).then(res => res.json())])
      .then(([clients, bills]) => { if (!controller.signal.aborted) { setBillingClients(clients.clients||[]); setStatements(bills.statements); setTotal(bills.total); setSelectedIds(current => current.filter(id => bills.statements.some(row => row.id === id))); } })
      .catch(error => { if (!controller.signal.aborted) setNotice({ error: true, text: error.message }); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [request, page, query, revision,month,client?.id,clientFilter,reviewStatement]);
  useEffect(() => {
    if (!preview) return undefined;
    const element = dialog.current; const focus = document.activeElement; element.showModal();
    return () => { element.close(); URL.revokeObjectURL(preview.url); if (focus?.isConnected) focus.focus(); };
  }, [preview]);
  useEffect(() => {
    if (!isEmailOpen) return undefined;
    const element = emailDialog.current, focus = document.activeElement;
    element.showModal();
    return () => { element.close(); if (focus?.isConnected) focus.focus(); };
  }, [isEmailOpen]);
  function composeEmail(bill) { setEmailDraft({ bill, recipient: bill.emailSentTo || bill.document.clientEmail || '', cc: '', note: '' }); }
  async function sendEmail(event) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setNotice(null);
    try {
      const response = await request(`/${emailDraft.bill.id}/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recipient: emailDraft.recipient, cc: emailDraft.cc, note: emailDraft.note, previousSentAt: emailDraft.bill.emailSentAt || null }) });
      const payload = await response.json();
      setStatements(current => current.map(row => row.id === payload.statement.id ? {...row,...payload.statement} : row));
      setEmailDraft(null); setNotice({ text: payload.message });
      window.dispatchEvent(new Event('billing-payment-updated'));
      if (window.history.state?.projectBillingBillId === payload.statement.id) {
        returnFromProjectBilling(payload.message || 'Billing statement submitted.');
      }
    } catch (error) { setNotice({ error: true, text: error.message }); setEmailDraft(current => ({ ...current, error: error.message })); }
    finally { setBusy(false); }
  }
  function onBillingEdited({ statement, message }) {
    setStatements(current => current.map(row => row.id === statement.id ? { ...row, ...statement } : row));
    setEditingBill(null);
    setNotice({ text: message });
    setRevision(value => value + 1);
    window.dispatchEvent(new Event('billing-payment-updated'));
  }
  function onBillingDeleted(payload) {
    window.dispatchEvent(new Event('billing-payment-updated'));
    setDeleteSelection(null); setSelectedIds([]); setClientLink('');
    setStatements(current => current.filter(row => !payload.deletedIds.includes(row.id)));
    setTotal(current => Math.max(0, current - payload.deletedIds.length));
    setNotice({ text: payload.message });
    if (page > 1 && payload.deletedIds.length === statements.length) setPage(current => current - 1);
    else setRevision(current => current + 1);
  }
  async function share(bill, disable = false) {
    setBusy(true); setNotice(null);
    try {
      const response = await request(`/${bill.id}/share`, { method: disable ? 'DELETE' : 'POST' });
      const payload = await response.json();
      setStatements(current => current.map(row => row.id === bill.id ? {...row,...payload.statement} : row));
      window.dispatchEvent(new Event('billing-payment-updated'));
      if (disable) { setClientLink(''); setNotice({ text: 'Client link disabled.' }); }
      else {
        const url = new URL(payload.statement.sharePath.replace(/^\/api/, '').replace(/\/pdf$/, ''), window.location.origin).href;
        setClientLink(url);
        try { await navigator.clipboard.writeText(url); setNotice({ text: 'Client billing link copied. Anyone with this link can view the statement.' }); }
        catch { setNotice({ text: 'Client billing link ready. Copy the link below to send it to your client.' }); }
      }
    } catch (error) { setNotice({ error: true, text: error.message }); } finally { setBusy(false); }
  }
  async function linkExisting() {
    if(busy)return;setBusy(true);
    try { const response=await request(`/${linkBill.id}/client`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientId:linkBill.targetClientId,confirmed:true})});const payload=await response.json();setNotice({text:payload.message});setLinkBill(null);setRevision(value=>value+1);window.dispatchEvent(new Event('billing-payment-updated')); }
    catch(error){setNotice({error:true,text:error.message});setLinkBill(null);}finally{setBusy(false);}
  }
  async function pdf(bill, view = false) {
    setBusy(true); setNotice(null);
    try {
      const response = await request(`/${bill.id}/pdf`); const url = URL.createObjectURL(await response.blob());
      if (view) setPreview({ url, reference: bill.reference, paymentInstructions: bill.document?.paymentInstructions || '' });
      else { const link = document.createElement('a'); link.href = url; link.download = `${bill.reference}.pdf`; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); }
    } catch (error) { setNotice({ error: true, text: error.message }); } finally { setBusy(false); }
  }
  return <section className="grid gap-6" aria-label="Billing statements">
    {projectBilling && <ProjectBillingDialog token={token} {...projectBilling} onClose={cancelProjectBilling} onGenerated={projectBillGenerated} />}
    {!reviewStatement && <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-2xl font-bold">{client?'Client billing & reminders':'Billing statements'}</h2><p className="mt-2 text-sm leading-6 text-slate-600">{client?'Create statements and review this client’s billing history.':'Create billing statements and track payment reminders for registered clients.'}</p></div>{!client&&<div className="flex flex-wrap gap-3"><button type="button" className={primary} aria-expanded={creating} onClick={toggleCreateForm}>{creating ? 'Close Billing Form' : 'Create Billing'}</button><a className={secondary} href={clientFilter?billingClients.find(c=>c.id===clientFilter)?.recordPath||'/admin/clients':'/admin/clients/add'}>{clientFilter?'Open Client Billing':'Add Client'}</a></div>}</div>}
    {paidBill && <BillingPaymentDialog key={paidBill.id} bill={paidBill} busy={busy} onCancel={() => { if (!busy) setPaidBill(null); }} onConfirm={markPaid} />}
    <ConfirmModal isOpen={Boolean(linkBill)} title="Link existing billing statement" message={`Link ${linkBill?.reference || ''} to ${billingClients.find(c=>c.id===linkBill?.targetClientId)?.clientName || ''}? Verify this is the correct client. The original statement and amount will be preserved.`} confirmLabel="Link Statement" onCancel={()=>{if(!busy)setLinkBill(null);}} onConfirm={linkExisting}/>
    {!reviewStatement&&!client&&<div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2"><label className="grid gap-2 text-sm font-bold">Billing month<input className={field} type="month" value={month} onChange={e=>{setMonth(e.target.value);setPage(1);}}/></label><label className="grid gap-2 text-sm font-bold">Registered client<select className={field} value={clientFilter} onChange={e=>{setClientFilter(e.target.value);setPage(1);}}><option value="">All registered clients</option>{billingClients.map(c=><option key={c.id} value={c.id}>{c.clientName}</option>)}</select></label><button className={secondary} type="button" onClick={()=>{setMonth('');setPage(1);}}>Show All Months</button><p className="text-sm text-slate-500">Select a registered client to open their billing setup, milestone reminders, or monthly statements.</p></div>}
    {showCreateForm && manualOptionsError && <p role="alert" className="text-sm text-rose-700">
      {manualOptionsError}
      <button type="button" className="ml-3 underline" onClick={() => {
        setManualOptionsError('');
        setManualOptionsAttempt(attempt => attempt + 1);
      }}>Retry</button>
    </p>}
    {showCreateForm && !manualOptions && !manualOptionsError && <p role="status" className="text-sm">Loading registered clients…</p>}
    {showCreateForm && <RegisteredClientBilling token={token} clients={billingClients}
      manualOptions={manualOptions} request={request} onGenerated={billGenerated} onManualGenerated={manualBillGenerated} />}
    {client&&<><ClientBillingSetup client={client} token={token} onSaved={onProfileSaved}/><ClientBillGenerator key={client.id+JSON.stringify(client.billingProfile)} token={token} client={client} sources={sources} onGenerated={billGenerated}/></>}
    <Toast type="success" message={notice?.toast ? notice.text : ''} onClose={closeSaveToast} />
    {notice && !notice.toast && <div role={notice.error ? 'alert' : 'status'} className={`rounded-lg p-4 text-sm ${notice.error ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-800'}`}>{notice.text}{notice.text.includes('session has expired') && <a href="/admin/login" className="ml-3 underline">Sign in again</a>}</div>}
    {clientLink && <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4"><label className="text-sm font-bold" htmlFor="billing-client-link">Client billing link</label><input id="billing-client-link" className={field} readOnly value={clientLink} onFocus={event => event.target.select()} /><a className="text-sm font-bold text-[#514568] underline" href={clientLink} target="_blank" rel="noreferrer">Open client billing</a><p className="text-xs text-slate-500">Anyone with this link can view this statement without signing in.</p></div>}
    <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 sm:p-6" aria-label="Saved billing statements"><div className="workspace-panel-band workspace-inset-band flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-bold">{reviewStatement ? 'Statement details' : client ? 'Billing history' : 'Statements for the selected month'}</h3>
      {window.history.state?.projectBillingProjectId && !projectBilling && (
        <button className={secondary} type="button" disabled={busy} onClick={() => returnFromProjectBilling()}>Back to Project</button>
      )}
      {!reviewStatement && deletableStatements.length > 0 && <button className="rounded-lg border border-rose-200 bg-white px-4 py-2.5 text-sm font-bold text-rose-700 disabled:opacity-40" type="button" disabled={busy || loading || !selectedStatements.length} onClick={() => setDeleteSelection(selectedStatements)}>Delete Selected{selectedStatements.length ? ` (${selectedStatements.length})` : ''}</button>}</div>
      {!reviewStatement && <form className="my-4 flex gap-3" onSubmit={event => { event.preventDefault(); setPage(1); setQuery(search); }}><label className="sr-only" htmlFor="billing-search">Search billing</label><input id="billing-search" className={field} value={search} onChange={event => setSearch(event.target.value)} placeholder="Client, project, or billing month" maxLength={180} /><button className={secondary}>Search</button></form>}
      {loading ? <p role="status">Loading billing…</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b bg-slate-50 text-xs uppercase text-slate-500"><tr>{!reviewStatement && <th className="px-3 py-4">{deletableStatements.length > 0 && <input ref={selectAll} type="checkbox" aria-label="Select all billing statements on this page" disabled={busy} checked={selectedStatements.length === deletableStatements.length} onChange={event => setSelectedIds(event.target.checked ? deletableStatements.map(row => row.id) : [])} />}</th>}{['Reference / client', 'Billing month', 'Due date', 'Amount due', 'Actions'].map(label => <th className="px-3 py-4" key={label}>{label}</th>)}</tr></thead><tbody>{statements.map(bill => <tr key={bill.id} className="border-b border-slate-100">{!reviewStatement && <td className="px-3 py-4">{canDelete(bill) && <input type="checkbox" aria-label={`Select ${bill.reference}`} disabled={busy} checked={selectedIds.includes(bill.id)} onChange={event => setSelectedIds(current => event.target.checked ? [...current, bill.id] : current.filter(id => id !== bill.id))} />}</td>}<td className="px-3 py-4"><p className="font-bold text-[#514568]">{bill.reference}</p><p className="mt-1">{bill.document.clientName}</p><p className="mt-1 text-xs text-slate-500">{bill.document.title}</p>{bill.document.billingTypeLabel && <p className="text-xs text-slate-600">{bill.document.billingTypeLabel}</p>}{bill.emailSentAt && <p className="mt-2 text-xs text-slate-500">Email submitted to {bill.emailSentTo}<br />{new Date(bill.emailSentAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })} (Manila)</p>}</td><td className="px-3 py-4">{bill.period}</td><td className="px-3 py-4">{bill.document.dueOn}<p className={`mt-2 text-xs font-bold ${bill.paidAt ? 'text-emerald-700' : 'text-rose-700'}`}>{billingStatus(bill, new Date(`${clockDate}T12:00:00+08:00`)).label}</p>{bill.paymentDetails && <p className="mt-1 text-xs text-slate-600">{bill.paymentDetails.paymentMode === 'bank' ? 'Bank' : 'Cash'} · {bill.paymentDetails.paymentDate}<br />Reference: {bill.paymentDetails.reference}{bill.paymentDetails.bankName && <><br />{bill.paymentDetails.bankName}</>}{Number(bill.paymentDetails.processingFee) > 0 && <><br />{bill.paymentDetails.feeProvider} fee: {money(bill.paymentDetails.processingFee, bill.document.currency)}<br />Net received: {money((Math.round(Number(bill.document.amountDue ?? bill.document.total) * 100) - Math.round(Number(bill.paymentDetails.processingFee) * 100)) / 100, bill.document.currency)}</>}</p>}{bill.paidAt && <p className="mt-1 text-xs text-slate-500">Recorded {new Date(bill.paidAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })} (Manila)</p>}</td><td className="whitespace-nowrap px-3 py-4 font-bold">{money(bill.document.amountDue ?? bill.document.total, bill.document.currency)}</td><td className="px-3 py-4">
      <div className="flex flex-wrap items-center gap-1">
        {!reviewStatement && !client && !bill.clientId && !bill.quotationId && <>
          <select className={field} aria-label={`Client for ${bill.reference}`} value={linkTargets[bill.id] || ''}
            onChange={event => setLinkTargets(current => ({ ...current, [bill.id]: event.target.value }))}>
            <option value="">Select client for existing statement</option>
            {billingClients.map(record => <option key={record.id} value={record.id}>{record.clientName}</option>)}
          </select>
          <BillingAction icon="link" label="Link to Selected Client" title="Link this existing statement to its registered client"
            disabled={busy || !linkTargets[bill.id]} onClick={() => setLinkBill({ ...bill, targetClientId: linkTargets[bill.id] })} />
        </>}
        {!reviewStatement && !client && bill.clientId && <BillingAction icon="client" label="View Client Record"
          href={`/admin/clients?type=${bill.clientType || billingClients.find(record => record.id === bill.clientId)?.type || bill.document.businessModel || 'subscription'}&client=${bill.clientId}`} />}
        {canViewProjects && bill.document.billingType && bill.document.financeProjectId &&
          <BillingAction icon="project" label="View Project" href={`/admin/projects?project=${bill.document.financeProjectId}`} />}
        {!reviewStatement && (bill.canEdit || bill.emailSentAt || bill.emailSentTo) &&
          <BillingAction icon="edit" label={`Edit ${bill.reference}`}
            title={bill.emailSentAt || bill.emailSentTo ? 'Editing locked after sending' : 'Edit bill'}
            disabled={busy || !bill.canEdit || Boolean(bill.emailSentAt || bill.emailSentTo)} onClick={() => setEditingBill(bill)} />}
        <BillingAction icon="view" label="Preview" disabled={busy} onClick={() => pdf(bill, true)} />
        <BillingAction icon="download" label="Download PDF" disabled={busy} onClick={() => pdf(bill)} />
        {!reviewStatement && canDeliver(bill) && <>
          <BillingAction icon="copy" label="Copy Client Link" disabled={busy} onClick={() => share(bill)} />
          <BillingAction icon="send" label="Send to Client" disabled={busy} onClick={() => composeEmail(bill)} />
        </>}
        {!reviewStatement && canDelete(bill) && <BillingAction icon="delete" label={`Delete ${bill.reference}`} title="Delete bill"
          tone="danger" disabled={busy} onClick={() => setDeleteSelection([bill])} />}
        {!bill.paidAt && <BillingAction icon="paid" label="Mark as Paid" tone="success" disabled={busy} onClick={() => setPaidBill(bill)} />}
        {bill.paidAt && !bill.paymentDetails && <BillingAction icon="receipt" label="Add Payment Details" disabled={busy} onClick={() => setPaidBill(bill)} />}
        {!reviewStatement && bill.sharePath && canDeliver(bill) &&
          <BillingAction icon="unlink" label="Disable Link" disabled={busy} onClick={() => share(bill, true)} />}
      </div></td></tr>)}{!statements.length && <tr><td colSpan={reviewStatement ? 5 : 6} className="py-8 text-center text-slate-500">No billing statements found.</td></tr>}</tbody></table></div>}
      {reviewStatement?.document.items?.length > 0 && <div className="mt-4">
        <h4 className="text-sm font-bold">Billing items</h4>
        <ul className="divide-y divide-slate-200">
          {reviewStatement.document.items.map((item, index) => <li key={index} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
            <span>{item.description}</span>
            <span>{money(item.amount, reviewStatement.document.currency)}</span>
          </li>)}
        </ul>
      </div>}
      {!reviewStatement && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-500"><span>{total} billing statements · Page {page}</span><div className="flex gap-2"><button className={secondary} type="button" disabled={loading || page === 1} onClick={() => setPage(value => value - 1)}>Previous</button><button className={secondary} type="button" disabled={loading || page * 20 >= total} onClick={() => setPage(value => value + 1)}>Next</button></div></div>}
    </section>
    {!client && !reviewStatement && <BillingDeletionHistory request={request} revision={revision} />}
    {editingBill && <BillingEditDialog bill={editingBill} request={request}
      onClose={() => setEditingBill(null)} onSaved={onBillingEdited} />}
    {deleteSelection && <BillingDeleteDialog request={request} statements={deleteSelection} onClose={() => setDeleteSelection(null)} onDeleted={onBillingDeleted} />}
    {emailDraft && <dialog ref={emailDialog} aria-label="Send billing statement" className="fixed inset-0 m-auto w-[94vw] max-w-xl rounded-xl border border-slate-200 bg-white p-6 text-slate-950 shadow-xl backdrop:bg-slate-950/60" onCancel={event => { event.preventDefault(); if (!busy) setEmailDraft(null); }}>
      <form onSubmit={sendEmail} className="grid gap-5"><h3 className="text-xl font-bold">Send billing statement</h3><p className="text-sm text-slate-600">{emailDraft.bill.reference} · {emailDraft.bill.document.clientName}</p>
        <p className="rounded-lg bg-slate-50 p-3 text-sm"><strong>From:</strong> ZeroOne Billing &lt;billing@zerooneitinc.com&gt;<br /><strong>CC:</strong> billing@zerooneitinc.com<br /><strong>Attachment:</strong> {emailDraft.bill.reference}.pdf</p>
        {emailDraft.bill.emailSentAt && <p className="text-sm text-amber-800">Previously submitted to {emailDraft.bill.emailSentTo}. Sending again creates another email.</p>}
        {emailDraft.error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{emailDraft.error}</p>}
        <label className="grid gap-2 text-sm font-bold">Client email<input autoFocus className={field} type="email" required maxLength={180} disabled={busy} value={emailDraft.recipient} onChange={event => setEmailDraft(current => ({ ...current, recipient: event.target.value }))} /></label>
        <label className="grid gap-2 text-sm font-bold">Additional CC (optional)<input className={field} type="text" maxLength={2000} disabled={busy} placeholder="accounts@example.com, manager@example.com" aria-describedby="billing-cc-help" value={emailDraft.cc} onChange={event => setEmailDraft(current => ({ ...current, cc: event.target.value }))} /></label>
        <p id="billing-cc-help" className="-mt-3 text-xs text-slate-500">Add up to 10 addresses, separated by commas or semicolons. billing@zerooneitinc.com automatically receives a copy.</p>
        <label className="grid gap-2 text-sm font-bold">Message (optional)<textarea className={field} rows={4} maxLength={5000} disabled={busy} value={emailDraft.note} onChange={event => setEmailDraft(current => ({ ...current, note: event.target.value }))} /></label>
        <div className="flex justify-end gap-3"><button className={secondary} type="button" disabled={busy} onClick={() => setEmailDraft(null)}>Cancel</button><button className={primary} type="submit" disabled={busy}>{busy ? 'Sending…' : emailDraft.bill.emailSentAt ? 'Send Again' : 'Send Email'}</button></div>
      </form>
    </dialog>}
    {preview && <dialog ref={dialog} aria-label="Billing PDF preview" className="fixed inset-0 m-auto w-[94vw] max-w-5xl rounded-xl border border-slate-200 bg-white p-4 shadow-xl backdrop:bg-slate-950/60 max-h-[94dvh] overflow-y-auto" onCancel={event => { event.preventDefault(); setPreview(null); }}><div className="mb-3 flex items-center justify-between"><h3 className="font-bold">{preview.reference}</h3><div className="flex flex-wrap gap-3"><BillingPaymentDetailsButton instructions={preview.paymentInstructions} reference={preview.reference} /><button className={secondary} onClick={() => setPreview(null)}>Close Preview</button></div></div><iframe title="Billing statement PDF" src={preview.url} className="h-[75dvh] w-full border" /></dialog>}
  </section>;
}
