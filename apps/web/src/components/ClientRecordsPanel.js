import ClientDetailsHistory from './ClientDetailsHistory';
import ConfirmModal from './ConfirmModal';
import ClientProjectBillingList from './ClientProjectBillingList';
import ClientContractUploadDialog from './ClientContractUploadDialog';
import BillingPaymentReminders from './BillingPaymentReminders';
import BillingPanel from './BillingPanel';
import QuotationReviewDialog from './QuotationReviewDialog';
import ClientRecordDocuments from './ClientRecordDocuments';
import ClientFinanceRecord from './ClientFinanceRecord';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
const primary = 'admin-brand-surface rounded-lg px-5 py-3 text-sm font-bold disabled:opacity-40';
const secondary = 'rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-[#514568] disabled:opacity-40';
const clientTypes = [['project', 'Custom Development'], ['solutions', 'Subscription-Based Solutions'], ['subscription', 'Custom Subscription System'], ['hybrid', 'Hybrid Solutions']];
const subscriptionSolutions = [['pos', 'Cloud-Based POS System'], ['sync_court', 'Sync Court - Booking System']];
const clientTypeLabel = type => clientTypes.find(([value]) => value === type)?.[1] || '';
const clientSolutions = client => (client.solutionTypes?.length ? client.solutionTypes : [client.type]).filter(Boolean).map(clientTypeLabel).filter(Boolean).join(' · ');
const newClientDraft = () => ({ clientName: '', clientEmail: '', contactPerson: '', clientAddress: '', isActive: true });
export default function ClientRecordsPanel({ token, initialAdd = false }) {
  const [uploadClient, setUploadClient] = useState(null);
  const [systemOptions,setSystemOptions]=useState(subscriptionSolutions);
  const solutionLabel=value=>systemOptions.find(([key])=>key===value)?.[1]||value||'';
  const [reviewId, setReviewId] = useState(null);
  const [type, setType] = useState(() => { const value = new URLSearchParams(window.location.search).get('type'); return clientTypes.some(([type]) => type === value) ? value : 'subscription'; });
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('active');
  const [statusSaving, setStatusSaving] = useState(false);
  const [clients, setClients] = useState([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState(() => new URLSearchParams(window.location.search).get('client') || null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [billingRevision, setBillingRevision] = useState(0);
  const [draft, setDraft] = useState(() => initialAdd ? newClientDraft() : null);
  const [editClientId, setEditClientId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [notice, setNotice] = useState('');
  const [deleteClient, setDeleteClient] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const clientDialog = useRef(null);
  const formOpen = Boolean(draft);
  useEffect(() => { if (initialAdd) { setEditClientId(null); setDraft(newClientDraft()); setSaveError(''); } }, [initialAdd]);
  useEffect(() => {
    if (!formOpen) return undefined;
    const element = clientDialog.current, focus = document.activeElement; element.showModal();
    return () => { element.close(); if (focus?.isConnected) focus.focus(); };
  }, [formOpen]);
  const request = useCallback(async (path, options = {}) => {
    const response = await fetch(`${getApiBaseUrl()}/api/admin/${path}`, { ...options, headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` } });
    if (!response.ok) { const payload = await response.json().catch(() => ({})); throw new Error(response.status === 401 ? 'Your admin session has expired. Please sign in again.' : payload.message || 'Unable to load client records.'); }
    return response;
  }, [token]);
  useEffect(()=>{const controller=new AbortController();request('subscription-systems',{signal:controller.signal}).then(res=>res.json()).then(payload=>{if(!controller.signal.aborted&&Array.isArray(payload.systems)){setSystemOptions(payload.systems.filter(system => (system.category || 'subscription') === 'subscription').map(system=>[system.id,system.name]));}}).catch(failure=>{if(!controller.signal.aborted)setError(failure.message);});return()=>controller.abort();},[request]);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    request(`clients?type=all&page=${page}&search=${encodeURIComponent(query)}&status=${statusFilter}`, { signal: controller.signal }).then(res => res.json())
      .then(payload => { if (!controller.signal.aborted) { setClients(payload.clients); setTotal(payload.total); } })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [request, query, statusFilter, page, revision]);
  useEffect(() => {
    if (!selected) return undefined;
    const refresh = () => setBillingRevision(value => value + 1);
    window.addEventListener('billing-payment-updated', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('billing-payment-updated', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [selected]);
  useEffect(() => {
    if (!selected) return undefined;
    const controller = new AbortController(); setOpening(true); setError('');
    setProfile(current => current?.client.id === selected ? current : null);
    request(`clients/${selected}?type=all`, { signal: controller.signal }).then(res => res.json())
      .then(payload => { if (!controller.signal.aborted) { setProfile(payload); setType(current => payload.client?.type || current); } })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setOpening(false); });
    return () => controller.abort();
  }, [request, selected, revision, billingRevision]);
  function editClient(client) {
    setEditClientId(client.id);
    setSaveError('');
    setDraft({
      clientName: client.clientName || '', clientEmail: client.clientEmail || '',
      contactPerson: client.contactPerson || '', clientAddress: client.clientAddress || ''
    });
  }
  function closeClientForm() {
    setDraft(null);
    setEditClientId(null);
    if (!editClientId && window.location.pathname === '/admin/clients/add') {
      window.history.replaceState({}, '', '/admin/clients');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }
  async function saveClient(event) {
    event.preventDefault(); if (saving) return;
    setSaving(true); setSaveError('');
    try {
      const response = await request(editClientId ? `clients/${editClientId}/details` : 'clients', {
        method: editClientId ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft)
      });
      const payload = await response.json();
      if (editClientId) {
        setProfile(current => current?.client.id === editClientId ? { ...current, client: { ...current.client, ...payload.client } } : current);
      } else {
        setType(payload.client.type || 'client'); setPage(1); setQuery(''); setSearch(''); setProfile(null); setSelected(payload.client.id);
      }
      closeClientForm();
      setNotice(payload.message || (editClientId ? 'Client details updated.' : 'Client added successfully.'));
      setRevision(value => value + 1);
    } catch (failure) { setSaveError(failure.message); }
    finally { setSaving(false); }
  }
  async function updateStatus(client) {
    if (!client || statusSaving) return;
    setStatusSaving(true); setError(''); setNotice('');
    try {
      const response = await request(`clients/${client.id}/status`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: client.type || type, isActive: client.isActive === false }) });
      const payload = await response.json();
      setProfile(current => current && current.client.id === client.id ? { ...current, client: payload.client } : current);
      setClients(current => current.map(row => row.id === client.id ? { ...row, isActive: payload.client.isActive } : row));
      setNotice(payload.message);
      if (!selected && page > 1 && clients.length === 1 && statusFilter !== 'all' && (statusFilter === 'active') !== payload.client.isActive) setPage(value => value - 1);
      else setRevision(value => value + 1);
    } catch (failure) { setError(failure.message); }
    finally { setStatusSaving(false); }
  }
  async function confirmDeleteClient() {
    if (!deleteClient || deleting) return;
    setDeleting(true);
    setError('');
    setNotice('');
    try {
      const response = await request(`clients/${deleteClient.id}`, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmed: true })
      });
      const payload = await response.json();
      const url = new URL(window.location.href);
      if (url.searchParams.get('client') === deleteClient.id) {
        url.searchParams.delete('client');
        window.history.replaceState(window.history.state, '', url);
      }
      setSelected(null);
      setProfile(null);
      if (page > 1 && clients.length === 1) setPage(value => value - 1);
      setRevision(value => value + 1);
      setNotice(payload.message);
      window.dispatchEvent(new Event('billing-payment-updated'));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setDeleteClient(null);
      setDeleting(false);
    }
  }
  return <section className="max-w-7xl">
    <ConfirmModal isOpen={Boolean(deleteClient)} title="Delete client?"
      confirmLabel={deleting ? 'Deleting…' : 'Delete Client'}
      message={`Delete ${deleteClient?.clientName} and their linked unpaid bills and unposted projects?`}
      onConfirm={confirmDeleteClient} onCancel={() => { if (!deleting) setDeleteClient(null); }} />
    {uploadClient && <ClientContractUploadDialog client={uploadClient} token={token} onClose={() => setUploadClient(null)} onSaved={() => { setUploadClient(null); setNotice('Contract uploaded to the client record.'); setRevision(value => value + 1); }} />}

    <div className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-widest text-slate-500">Sales workspace</p><h1 className="mt-3 text-4xl font-bold">Client Record</h1></div></div>
    <p className="mt-3 text-sm leading-7 text-slate-600">Search clients, check their Active or Inactive status, and view quotations, contracts, and billing setup, milestone reminders, and monthly billing history.</p>
    {!initialAdd && <BillingPaymentReminders token={token} />}
    {notice && <p role="status" className="mb-5 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</p>}
    {error && <div className="mb-5 rounded-lg bg-rose-50 p-4 text-sm text-rose-800" role="alert">{error}{error.includes('session has expired') ? <a href="/admin/login" className="ml-3 underline">Sign in again</a> : <button className="ml-3 underline" type="button" onClick={() => setRevision(value => value + 1)}>Retry</button>}</div>}
    <div id="client-records-panel" className="mt-6" role="region" aria-label="Client records">
      <form className="mb-5 flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); setQuery(search); setPage(1); setSelected(null); setProfile(null); setNotice(''); }}><label className="grid min-w-[200px] flex-1 gap-2 text-sm font-bold" htmlFor="client-search">Search clients<input id="client-search" className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-normal" placeholder="Client, email, contact person, solution, project, or reference" maxLength={180} value={search} onChange={event => setSearch(event.target.value)} /></label><label className="grid gap-2 text-sm font-bold">Client status<select className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-normal" value={statusFilter} onChange={event => { setStatusFilter(event.target.value); setPage(1); setSelected(null); setProfile(null); setNotice(''); }}><option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All clients</option></select></label><button className={primary}>Search</button></form>
      {!selected ? <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">

        {loading ? <p role="status">Loading client records…</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b bg-slate-50 text-xs uppercase text-slate-500"><tr>{['Client / contact', 'Status', 'Latest project', 'Actions'].map(label => <th className="px-3 py-4" key={label}>{label}</th>)}</tr></thead><tbody>{clients.map(client => <tr key={client.id} className="border-b border-slate-100"><td className="px-3 py-4"><p className="font-bold">{client.clientName}</p>{clientSolutions(client) && <p className="mt-1 text-xs font-medium text-[#514568]">Solutions: {clientSolutions(client)}</p>}{client.registration?.method && <p className="mt-1 text-xs text-slate-500">{{ existing_agreement: 'Manually added · Existing agreement', in_person: 'Manually added · In-person agreement', online: 'Online registration' }[client.registration.method] || 'Existing client'}</p>}{client.subscriptionSolution && <p className="mt-1 text-xs text-slate-500">{solutionLabel(client.subscriptionSolution)}</p>}<p className="mt-1 text-slate-500">{client.clientEmail || 'No email recorded'}</p>{client.contactPerson && <p className="mt-1 text-xs text-slate-500">{client.contactPerson}</p>}</td><td className="px-3 py-4"><span className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${client.isActive === false ? 'bg-slate-100 text-slate-600' : 'bg-emerald-50 text-emerald-800'}`}>{client.isActive === false ? 'Inactive' : 'Active'}</span></td><td className="px-3 py-4">{client.latestProject || 'No quotations yet'}</td><td className="px-3 py-4"><div className="flex flex-wrap gap-2"><button type="button" className={secondary} onClick={() => setSelected(client.id)} aria-label={`View record for ${client.clientName}`}>View Record</button><button type="button" className={secondary} disabled={statusSaving} onClick={() => updateStatus(client)} aria-label={`${client.isActive === false ? 'Reactivate' : 'Deactivate'} ${client.clientName}`}>{client.isActive === false ? 'Reactivate Client' : 'Deactivate Client'}</button></div></td></tr>)}{!clients.length && !error && <tr><td colSpan={4} className="py-10 text-center text-slate-500">No client records found for this search and status filter.</td></tr>}</tbody></table></div>}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-500"><span>{total} clients · Page {page}</span><div className="flex gap-2"><button className={secondary} type="button" disabled={loading || page === 1} onClick={() => setPage(value => value - 1)}>Previous</button><button className={secondary} type="button" disabled={loading || page * 20 >= total} onClick={() => setPage(value => value + 1)}>Next</button></div></div>
      </section> : <div className="grid gap-5">
        <button className={`${secondary} justify-self-start`} type="button" onClick={() => { setSelected(null); setProfile(null); }}>← Back to clients</button>
        {opening && <p role="status">Opening client record…</p>}
        {profile && <><section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"><div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-2xl font-bold">{profile.client.clientName}</h2><span className={`mt-3 inline-flex rounded-full px-3 py-1 text-xs font-bold ${profile.client.isActive === false ? 'bg-slate-100 text-slate-600' : 'bg-emerald-50 text-emerald-800'}`}>{profile.client.isActive === false ? 'Inactive' : 'Active'}</span></div><div className="flex flex-wrap gap-2">{profile.client.registered && <button type="button" className={secondary}
            onClick={() => editClient(profile.client)}>Edit Client</button>}{profile.canDeleteClient && <button type="button"
            className="rounded-lg border border-rose-200 px-4 py-2.5 text-sm font-bold text-rose-700"
            disabled={deleting || opening} onClick={() => setDeleteClient(profile.client)}>Delete Client</button>}<button type="button" className={secondary} disabled={statusSaving || opening} onClick={() => updateStatus(profile.client)}>{statusSaving ? 'Updating…' : profile.client.isActive === false ? 'Reactivate Client' : 'Deactivate Client'}</button>{['in_person', 'existing_agreement'].includes(profile.client.registration?.method) && !profile.client.registration.contractFileId && <button type="button" className={secondary} onClick={() => setUploadClient(profile.client)}>Upload Contract</button>}</div></div><p className="mt-2 text-sm font-bold text-[#514568]">{clientSolutions(profile.client) || clientTypeLabel(type)}</p>{['in_person', 'existing_agreement'].includes(profile.client.registration?.method) && <p className="mt-2 text-sm text-slate-600">Manually added client · Existing agreement recorded by an administrator.</p>}{profile.client.subscriptionSolution && <p className="mt-1 text-sm text-slate-600">{solutionLabel(profile.client.subscriptionSolution)}</p>}<dl className="mt-5 grid gap-5 text-sm sm:grid-cols-2">{profile.client.type !== 'client' && <div><dt className="font-bold text-slate-500">Contract start date</dt><dd className="mt-1">{profile.client.contractStartedOn ? <time dateTime={profile.client.contractStartedOn}>{profile.client.contractStartedOn}</time> : 'Not recorded'}</dd></div>}<div><dt className="font-bold text-slate-500">Email</dt><dd className="mt-1 break-words">{profile.client.clientEmail || 'Not recorded'}</dd></div><div><dt className="font-bold text-slate-500">Contact person</dt><dd className="mt-1">{profile.client.contactPerson || 'Not recorded'}</dd></div><div className="sm:col-span-2"><dt className="font-bold text-slate-500">Address</dt><dd className="mt-1 whitespace-pre-wrap">{profile.client.clientAddress || 'Not recorded'}</dd></div></dl></section>
          <ClientRecordDocuments token={token} projects={profile.projectSummary} documents={profile.documents}
            onViewAgreement={setReviewId} solutionLabel={clientTypeLabel} />
          {profile.client.registered && <ClientDetailsHistory key={profile.client.id} clientId={profile.client.id}
            request={request} token={token} revision={revision + billingRevision} />}
          {profile.client.registration?.method === 'existing_agreement' && <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">Existing agreement added manually. Billing and payments use this client record; no completed online signing is implied.</p>}
          <ClientProjectBillingList projects={profile.projectSummary}
            schedules={profile.canManageFinance ? profile.billingSchedules : undefined}
            clientId={profile.client.id} request={request}
            onScheduleSaved={schedule => {
              setProfile(current => current?.client.id === profile.client.id ? {
                ...current, billingSchedules: current.billingSchedules.map(row => row.projectId === schedule.projectId ? { ...row, ...schedule } : row)
              } : current);
              setRevision(value => value + 1);
            }}
          />
          <ClientFinanceRecord finance={profile.finance} solutionTypes={profile.client.solutionTypes?.length ? profile.client.solutionTypes : [profile.client.type || type]} />
          {profile.client.type !== 'client' && (profile.client.registered ? <BillingPanel token={token} client={profile.client} sources={profile.billingSources || []} onProfileSaved={() => setRevision(value => value + 1)} /> : <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm">Add this client through <a href="/admin/clients/add" className="font-bold underline">Add Client</a> before setting up billing.</p>)}
        </>}
      </div>}
    </div>
    {reviewId && <QuotationReviewDialog quotationId={reviewId} token={token} onClose={() => setReviewId(null)} onTransferred={() => setRevision(value => value + 1)} />}
    {draft && <dialog ref={clientDialog} aria-labelledby="client-form-title" className="fixed inset-0 m-auto max-h-[90dvh] w-[94vw] max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 text-slate-950 shadow-xl backdrop:bg-slate-950/60" onCancel={event => { event.preventDefault(); if (!saving) closeClientForm(); }}>
      <form className="grid gap-5" onSubmit={saveClient}>
        <h2 id="client-form-title" className="text-2xl font-bold">{editClientId ? 'Edit Client' : 'Add Client'}</h2>
        {!editClientId && <p className="text-sm text-slate-600">Manually add a client you dealt with in person. Save company and contact details here, then add their project and payment terms in Projects.</p>}
        {saveError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{saveError}</p>}
        <fieldset disabled={saving} className="grid gap-4 disabled:opacity-60">
          {!editClientId && <label className="grid gap-2 text-sm font-bold">Client status<select className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-normal" value={draft.isActive ? 'active' : 'inactive'} onChange={event => setDraft(current => ({ ...current, isActive: event.target.value === 'active' }))}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>}
          {[['clientName', 'Client / company name', true], ['clientEmail', 'Client email', true], ['contactPerson', 'Contact person (optional)', false]].map(([key, label, required]) => <label key={key} className="grid gap-2 text-sm font-bold">{label}<input autoFocus={key === 'clientName'} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-normal" type={key === 'clientEmail' ? 'email' : 'text'} required={required} maxLength={180} value={draft[key]} onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} /></label>)}
          <label className="grid gap-2 text-sm font-bold">Client address (optional)<textarea className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-normal" rows={3} maxLength={2000} value={draft.clientAddress} onChange={event => setDraft(current => ({ ...current, clientAddress: event.target.value }))} /></label>
        </fieldset>
        <div className="flex justify-end gap-3"><button className={secondary} type="button" disabled={saving} onClick={closeClientForm}>Cancel</button><button className={primary} type="submit" disabled={saving}>{saving ? 'Saving…' : editClientId ? 'Save Changes' : 'Save Client'}</button></div>
      </form>
    </dialog>}
  </section>;
}
