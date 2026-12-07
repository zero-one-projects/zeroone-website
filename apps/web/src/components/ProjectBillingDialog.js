import ClientBillingSchedule from './ClientBillingSchedule';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import { today } from '../finance/Forms';
const field = 'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 font-normal';
const primary = 'admin-brand-surface rounded-lg px-5 py-3 text-sm font-bold disabled:opacity-40';
const secondary = 'rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-[#514568] disabled:opacity-40';
export default function ProjectBillingDialog({ token, projectId, stage, onClose, onGenerated }) {
 const dialog = useRef(null), [context, setContext] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
 const [values, setValues] = useState({ issuedOn: today(), dueOn: today(), notes: '' });
 const update = (key, value) => setValues(current => ({ ...current, [key]: value }));
 const requestAdmin = useCallback(async (path, options = {}) => {
  const response = await fetch(`${getApiBaseUrl()}/api/admin/${path}`, {
   ...options, headers: { Authorization: `Bearer ${token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }
  });
  if (!response.ok) {
   const payload = await response.json().catch(() => ({}));
   throw new Error(payload.message || 'Unable to load project billing.');
  }
  return response;
 }, [token]);
 const request = useCallback(async (suffix, options) => {
  const response = await requestAdmin(`finance/workspace/projects/${encodeURIComponent(projectId)}${suffix}`, options);
  return response.json();
 }, [requestAdmin, projectId]);
 useEffect(() => {
  const element = dialog.current, previous = document.activeElement;
  element.showModal();
  return () => { element.close(); if (previous?.isConnected) previous.focus(); };
 }, []);
 useEffect(() => {
  const controller = new AbortController();
  request(`/billing-context?${new URLSearchParams({ stage })}`, { signal: controller.signal }).then(value => { if (!controller.signal.aborted) setContext(value); }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
  return () => controller.abort();
 }, [request, stage]);
 return <dialog ref={dialog} aria-labelledby="project-billing-title" className="fixed inset-0 m-auto max-h-[90dvh] w-[94vw] max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 text-slate-950 shadow-xl backdrop:bg-slate-950/60" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
  <h2 id="project-billing-title" className="text-2xl font-bold">Generate billing statement</h2>
  {error && <p role="alert" className="my-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
  {!context ? <><p role="status" className="my-4 text-sm text-slate-600">{error ? 'Project billing could not be loaded.' : 'Loading project billing…'}</p><button className={secondary} type="button" onClick={onClose}>Close</button></> : <>
   <dl className="my-5 grid gap-3 rounded-lg bg-slate-50 p-4 text-sm"><div><dt className="font-bold">Client / company</dt><dd>{context.project.clientName}</dd></div><div><dt className="font-bold">Project</dt><dd>{context.project.title}</dd></div><div><dt className="font-bold">Billing purpose</dt><dd>{context.purpose.name}{context.purpose.period ? ` · ${context.purpose.period}` : ''}</dd></div></dl>
   {context.billingSchedule && <div className="mb-5 rounded-lg border border-slate-200 p-4">
    <ClientBillingSchedule schedule={context.billingSchedule} clientId={context.project.clientId} request={requestAdmin}
      onSaved={billingSchedule => setContext(current => ({ ...current, billingSchedule }))} />
   </div>}
   {context.statement ? <><p className="mb-5 text-sm">{context.statement.reference} already exists for this billing purpose.</p><div className="flex justify-end gap-3"><button className={secondary} type="button" onClick={onClose}>Cancel</button><button className={primary} type="button" onClick={() => onGenerated({ statement: context.statement, message: 'Existing billing statement opened.' })}>Open Existing Statement</button></div></> : <form className="grid gap-5" onSubmit={async event => {
    event.preventDefault(); if (busy) return; setBusy(true); setError('');
    try { onGenerated(await request('/bills', { method: 'POST', body: JSON.stringify({ ...values, stageKey: stage }) })); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
   }}><fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
    <label className="grid gap-2 text-sm font-bold">Issue date<input className={field} type="date" required value={values.issuedOn} max={today()} onChange={e => update('issuedOn', e.target.value)} /></label>
    <label className="grid gap-2 text-sm font-bold">Due date<input className={field} type="date" required min={values.issuedOn} value={values.dueOn} onChange={e => update('dueOn', e.target.value)} /></label>
    <label className="grid gap-2 text-sm font-bold sm:col-span-2">Billing notes (optional)<textarea className={field} rows={3} maxLength={2000} value={values.notes} onChange={e => update('notes', e.target.value)} /></label>
    <div className="flex justify-end gap-3 sm:col-span-2"><button className={secondary} type="button" onClick={onClose}>Cancel</button><button className={primary} type="submit">{busy ? 'Saving…' : 'Generate Billing'}</button></div>
   </fieldset></form>}
  </>}
 </dialog>;
}
