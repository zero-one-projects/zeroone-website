import { useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import { defaultMilestones, milestoneAmounts } from '../utils/developmentTerms.mjs';
const field = 'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal';
export default function ClientBillGenerator({
  client,
  sources = [],
  token,
  onGenerated,
  showClientField = true
}) {
  const today = new Date().toLocaleDateString('en-CA', {
      timeZone: 'Asia/Manila'
    }),
    [form, setForm] = useState({
      clientId: client.id,
      quotationId: '',
      billingKind: client.type === 'project' || (client.type === 'hybrid' && (client.billingEligible === false || client.billingProfile?.channel === 'website')) ? 'milestone' : client.billingEligible === false || client.billingProfile?.channel === 'website' ? 'setup' : 'monthly',
      milestoneId: 'upfront',
      period: today.slice(0, 7),
      issuedOn: today,
      dueOn: today,
      goLiveOn: client.billingProfile?.goLiveOn || '',
      advancePayment: 0,
      deductionNote: '',
      notes: ''
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const update = (key, value) => setForm(f => ({
      ...f,
      [key]: value
    })),
    source = sources.find(s => String(s.id) === form.quotationId),
    milestones = source?.milestones || client.billingProfile?.milestones || defaultMilestones();
  const manual = client.billingProfile || {},
    monthly = Number(source?.recurringTotal ?? manual.monthlyFee ?? 0),
    total = Number(source?.total ?? manual.developmentFee ?? 0),
    milestone = milestones.find(m => m.id === form.milestoneId),
    charge = form.billingKind === 'monthly' ? monthly : form.billingKind === 'setup' ? total : milestoneAmounts({
      paymentMilestones: milestones,
      total
    }).find(m => m.id === milestone?.id)?.amount || 0;
  const website = manual.channel === 'website';
  const hiddenSystem = client.billingEligible === false;
  return <form className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6" onSubmit={async e => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await fetch(getApiBaseUrl() + '/api/admin/billing', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            ...form,
            goLiveOn: source ? form.goLiveOn : manual.goLiveOn
          })
        }),
        body = await r.json();
      if (!r.ok) throw new Error(body.message);
      onGenerated(body);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }}><h3 className="text-lg font-bold">Create billing / reminder</h3>{showClientField && <label className="mt-4 grid gap-2 text-sm font-bold">Client / Company<select className={field} value={client.id} disabled><option value={client.id}>{client.clientName}</option></select></label>}<p className="mt-2 text-sm text-slate-500">{client.clientName} · {client.clientEmail}</p>{hiddenSystem && <p className="mt-4 text-sm text-slate-600">Monthly billing is handled outside ZeroOne according to Master Data. Setup and development payments remain available here.</p>}{website && <p className="mt-4 text-sm text-slate-600">Monthly billing is handled on this client’s website. Setup and development billing remain available in ZeroOne.</p>}<fieldset disabled={busy || (form.billingKind === 'monthly' && (website || hiddenSystem)) || client.isActive === false} className="mt-5 grid gap-4 sm:grid-cols-2"><label className="grid gap-2 text-sm font-bold">Billing source<select className={field} value={form.quotationId} onChange={e => {
          const s = sources.find(row => String(row.id) === e.target.value);
          setForm(f => ({
            ...f,
            quotationId: e.target.value,
            goLiveOn: s?.goLiveOn || manual.goLiveOn || ''
          }));
        }}><option value="">Client billing setup (existing system)</option>{sources.map(s => <option key={s.id} value={s.id}>{s.title} — approved quotation #{s.id}</option>)}</select></label><label className="grid gap-2 text-sm font-bold">Billing purpose<select className={field} value={form.billingKind} onChange={e => update('billingKind', e.target.value)}>{client.type !== 'project' && !website && !hiddenSystem && <option value="monthly">{client.type === 'hybrid' ? 'Monthly Maintenance Fee' : 'Monthly Subscription Fee'}</option>}{!['project', 'hybrid'].includes(client.type) && <option value="setup">One-time setup fee</option>}{['project', 'hybrid'].includes(client.type) && <option value="milestone">Development milestone reminder</option>}</select></label>{form.billingKind === 'milestone' && <label className="grid gap-2 text-sm font-bold">Payment milestone<select className={field} value={form.milestoneId} onChange={e => update('milestoneId', e.target.value)}>{milestones.map(m => <option key={m.id} value={m.id}>{m.name} — {m.percentage}%</option>)}</select></label>}
 {source && form.billingKind === 'monthly' && <label className="grid gap-2 text-sm font-bold">Official Go-Live date<input className={field} type="date" required readOnly={Boolean(source.goLiveOn)} value={form.goLiveOn} onChange={e => update('goLiveOn', e.target.value)} /></label>}{[['period', 'Billing month', 'month'], ['issuedOn', 'Billing issue date', 'date'], ['dueOn', 'Payment due date', 'date']].map(([key, label, type]) => <label className="grid gap-2 text-sm font-bold" key={key}>{label}<input className={field} type={type} required value={form[key]} onChange={e => update(key, e.target.value)} /></label>)}<label className="grid gap-2 text-sm font-bold">Advance payment / deduction<input className={field} type="number" min="0" step="0.01" value={form.advancePayment} onChange={e => update('advancePayment', e.target.value)} /></label><label className="grid gap-2 text-sm font-bold">Deduction details (optional)<input className={field} maxLength={500} value={form.deductionNote} onChange={e => update('deductionNote', e.target.value)} /></label><label className="grid gap-2 text-sm font-bold sm:col-span-2">Billing notes (optional)<textarea className={field} maxLength={5000} value={form.notes} onChange={e => update('notes', e.target.value)} /></label><p className="rounded-lg bg-slate-50 p-4 text-sm sm:col-span-2">{form.billingKind === 'monthly' ? client.type === 'hybrid' ? 'Monthly Maintenance Fee' : 'Monthly Subscription Fee' : form.billingKind === 'setup' ? 'Agreed setup fee' : 'Agreed milestone amount'}: <strong>{new Intl.NumberFormat('en-PH', {
            style: 'currency',
            currency: source?.currency || manual.currency || 'PHP'
          }).format(charge)}</strong>{form.billingKind === 'milestone' && ' · Previously verified milestone payments are deducted when the statement is generated.'}</p><button className="admin-brand-surface justify-self-start rounded-lg px-5 py-3 text-sm font-bold">{busy ? 'Saving…' : 'Generate Billing'}</button></fieldset>{error && <p className="mt-4 text-sm text-rose-700" role="alert">{error}</p>}</form>;
}
