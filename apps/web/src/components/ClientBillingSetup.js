import CustomSubscriptionSystem from './CustomSubscriptionSystem';
import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import { defaultMilestones } from '../utils/developmentTerms.mjs';
const field = 'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal';
export const newBillingProfile = () => ({
  channel: 'manual',
  title: '',
  currency: 'PHP',
  goLiveOn: '',
  monthlyFee: 0,
  developmentFee: 0,
  milestones: defaultMilestones(),
  paymentInstructions: '',
  notes: ''
});
export function BillingSetupFields({
  value,
  onChange,
  type,
  token
}) {
  const update = (key, v) => onChange({
    ...value,
    [key]: v
  });
  return <div className="grid gap-4 sm:grid-cols-2">{['subscription','hybrid'].includes(type) && <CustomSubscriptionSystem token={token} value={value.systemId} onChange={systemId => update('systemId', systemId)} />}<label className="grid gap-2 text-sm font-bold">Billing location<select className={field} value={value.channel} onChange={e => update('channel', e.target.value)}><option value="manual">ZeroOne Billing</option><option value="website">Client website billing</option></select></label><label className="grid gap-2 text-sm font-bold">Billing currency<select className={field} value={value.currency} onChange={e => update('currency', e.target.value)}>{['PHP', 'USD', 'EUR', 'GBP', 'AUD', 'CAD', 'SGD'].map(c => <option key={c}>{c}</option>)}</select></label><label className="grid gap-2 text-sm font-bold sm:col-span-2">System / project title<input className={field} maxLength={240} value={value.title} onChange={e => update('title', e.target.value)} /></label>{type !== 'project' && <><label className="grid gap-2 text-sm font-bold">Official Go-Live date<input className={field} type="date" value={value.goLiveOn} onChange={e => update('goLiveOn', e.target.value)} /></label><label className="grid gap-2 text-sm font-bold">{type === 'hybrid' ? 'Monthly Maintenance Fee' : 'Monthly Subscription Fee'}<input className={field} type="number" min="0" step="0.01" value={value.monthlyFee} onChange={e => update('monthlyFee', e.target.value)} /></label></>}
 {type === 'project' && Number(value.monthlyFee) > 0 && <label className="grid gap-2 text-sm font-bold sm:col-span-2">Previous monthly fee (review after section transfer)<input className={field} type="number" min="0" step="0.01" value={value.monthlyFee} onChange={e=>update('monthlyFee',e.target.value)} /><span className="text-xs font-normal text-slate-500">Development-only billing requires zero monthly fee. Use Hybrid Solutions when maintenance remains part of the agreement.</span></label>}{!['project', 'hybrid'].includes(type) && <label className="grid gap-2 text-sm font-bold">Agreed setup / development fee<input className={field} type="number" min="0" step="0.01" value={value.developmentFee} onChange={e => update('developmentFee', e.target.value)} /></label>}{['project', 'hybrid'].includes(type) && <><label className="grid gap-2 text-sm font-bold">One-time development / purchase fee<input className={field} type="number" min="0" step="0.01" value={value.developmentFee} onChange={e => update('developmentFee', e.target.value)} /></label><div className="sm:col-span-2"><p className="mb-3 text-sm font-bold">Development payment milestones</p><div className="grid gap-3 sm:grid-cols-3">{value.milestones.map((m, i) => <label className="grid gap-2 text-sm font-bold" key={m.id}>{m.name} (%)<input className={field} type="number" min="0" max="100" step="0.01" value={m.percentage} onChange={e => update('milestones', value.milestones.map((row, j) => j === i ? {
              ...row,
              percentage: e.target.value
            } : row))} /></label>)}</div></div></>}
 <label className="grid gap-2 text-sm font-bold sm:col-span-2">Billing payment instructions (optional)<textarea className={field} rows={3} maxLength={5000} value={value.paymentInstructions} onChange={e => update('paymentInstructions', e.target.value)} /></label></div>;
}
export default function ClientBillingSetup({
  client,
  token,
  onSaved
}) {
  const [value, setValue] = useState(() => ({
      ...newBillingProfile(),
      ...client.billingProfile
    })),
    [busy, setBusy] = useState(false),
    [expanded, setExpanded] = useState(() => !client.billingProfile),
    [message, setMessage] = useState(''),
    [error, setError] = useState('');
  useEffect(() => setValue({
    ...newBillingProfile(),
    ...client.billingProfile
  }), [client.id, client.billingProfile]);
  useEffect(() => {
    setExpanded(!client.billingProfile);
    setMessage('');
    setError('');
  }, [client.id, client.billingProfile]);
  if (!expanded) return <section aria-label="Billing setup" className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
    <h3 className="text-lg font-bold">Billing setup</h3>
    <button type="button" aria-label="Edit billing setup" title="Edit billing setup" aria-expanded={false} className="rounded-lg border border-slate-200 p-3 text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" onClick={() => { setMessage(''); setExpanded(true); }}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m16 3 5 5M4 20l4-1 13-13a2.1 2.1 0 0 0-5-5L3 14l-1 7Z" /></svg>
    </button>
    {message && <p role="status" className="sr-only">{message}</p>}
  </section>;
  return <form className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6" onSubmit={async e => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await fetch(getApiBaseUrl() + `/api/admin/clients/${client.id}/billing`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(value)
        }),
        payload = await r.json();
      if (!r.ok) throw new Error(payload.message);
      setMessage(payload.message);
      setValue({ ...newBillingProfile(), ...payload.billingProfile });
      setExpanded(false);
      onSaved?.(payload.billingProfile);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }}><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-bold">Billing setup</h3><p className="mt-2 text-sm text-slate-500">Agreed billing details for this client. Save the agreed fees here before generating statements in Billing.</p></div><button className="admin-brand-surface rounded-lg px-4 py-3 text-sm font-bold disabled:opacity-40" disabled={busy}>Save Billing Setup</button></div><fieldset disabled={busy}><BillingSetupFields token={token} type={client.type} value={value} onChange={setValue} /></fieldset>{error && <p role="alert" className="mt-4 text-sm text-rose-700">{error}</p>}{message && <p role="status" className="mt-4 text-sm text-emerald-700">{message}</p>}</form>;
}
