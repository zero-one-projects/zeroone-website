import { useEffect, useRef, useState } from 'react';

const field = 'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal';

export default function ManualProjectBillForm({ request, onGenerated }) {
  const [form, setForm] = useState(() => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
    return { clientId: '', billingType: '', title: '', amount: '', currency: 'PHP', issuedOn: today, dueOn: today, notes: '' };
  });
  const [options, setOptions] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const requestKey = useRef(null);
  const submitting = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    request('/manual/options', { signal: controller.signal }).then(response => response.json()).then(payload => {
      if (!controller.signal.aborted) setOptions(payload);
    }).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [attempt, request]);

  function update(event) {
    const { name, value } = event.target;
    requestKey.current = null;
    setForm(current => ({ ...current, [name]: value }));
  }

  async function save(event) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      requestKey.current ||= window.crypto.randomUUID();
      const response = await request('/manual', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, requestKey: requestKey.current })
      });
      onGenerated(await response.json());
    } catch (error) {
      setError(error.message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <form onSubmit={save} aria-label="Manual bill" className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
    <h3 className="text-lg font-bold">Manual bill</h3>
    <p className="mt-2 text-sm text-slate-600">Select a client already in Client Records. Saving creates a one-time bill and a linked project.</p>
    {!options && !error && <p className="mt-4 text-sm" role="status">Loading registered clients…</p>}
    {options && !options.clients.length && <p className="mt-4 text-sm">Add the client in <a className="underline" href="/admin/clients/add">Client Records</a> before creating a bill.</p>}
    {options?.clients.length > 0 && <fieldset disabled={busy} className="mt-5 grid gap-4 sm:grid-cols-2">
      <label className="grid gap-2 text-sm font-bold">Client / Company
        <select className={field} name="clientId" required value={form.clientId} onChange={update}>
          <option value="">Select a registered client</option>
          {options.clients.map(client => <option key={client.id} value={client.id}>
            {[client.clientName, client.clientEmail, client.isActive === false ? 'Inactive' : ''].filter(Boolean).join(' · ')}
          </option>)}
        </select>
      </label>
      <label className="grid gap-2 text-sm font-bold">Billing type
        <select className={field} name="billingType" required value={form.billingType} onChange={update}>
          <option value="">Choose a billing type</option>
          {options.types.map(type => <option key={type.id} value={type.id}>{type.label}</option>)}
        </select>
      </label>
      <label className="grid gap-2 text-sm font-bold sm:col-span-2">Project title
        <input className={field} name="title" maxLength={180} required value={form.title} onChange={update} />
      </label>
      <label className="grid gap-2 text-sm font-bold">Amount due
        <input className={field} name="amount" type="number" min="0.01" step="0.01" required value={form.amount} onChange={update} />
      </label>
      <label className="grid gap-2 text-sm font-bold">Currency
        <select className={field} name="currency" value={form.currency} onChange={update}>
          <option value="PHP">PHP</option><option value="USD">USD</option>
        </select>
      </label>
      <label className="grid gap-2 text-sm font-bold">Billing issue date
        <input className={field} name="issuedOn" type="date" required value={form.issuedOn} onChange={update} />
      </label>
      <label className="grid gap-2 text-sm font-bold">Payment due date
        <input className={field} name="dueOn" type="date" min={form.issuedOn} required value={form.dueOn} onChange={update} />
      </label>
      <label className="grid gap-2 text-sm font-bold sm:col-span-2">Billing notes (optional)
        <textarea className={field} name="notes" maxLength={5000} value={form.notes} onChange={update} />
      </label>
      <button type="submit" className="admin-brand-surface justify-self-start rounded-lg px-5 py-3 text-sm font-bold">{busy ? 'Saving…' : 'Save Bill and Project'}</button>
    </fieldset>}
    {error && <p className="mt-4 text-sm text-rose-700" role="alert">{error}{!options && <button type="button" className="ml-3 underline" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Retry</button>}</p>}
  </form>;
}
