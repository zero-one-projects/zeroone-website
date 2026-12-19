import { useEffect, useId, useRef, useState } from 'react';

const fieldClass = 'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-normal';

export default function BillingEditDialog({ bill, request, onClose, onSaved }) {
  const dialog = useRef(null);
  const titleId = useId();
  const original = {
    title: bill.document.title || '',
    issuedOn: bill.document.issuedOn || '',
    dueOn: bill.document.dueOn || '',
    notes: bill.document.notes || '',
    ...(bill.canEditAmount ? { amount: String(bill.document.items[0].amount ?? bill.document.items[0].unitPrice) } : {})
  };
  const [draft, setDraft] = useState(original);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element.showModal();
    return () => {
      element.close();
      if (trigger?.isConnected) trigger.focus();
    };
  }, []);

  const changes = Object.fromEntries(Object.entries(draft).filter(([key, value]) => value !== original[key]));
  function change(field, event) {
    setDraft(current => ({ ...current, [field]: event.target.value }));
  }

  async function save(event) {
    event.preventDefault();
    if (saving || !Object.keys(changes).length) return;
    setSaving(true);
    setError('');
    try {
      const response = await request(`/${bill.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: bill.editVersion, ...changes })
      });
      onSaved(await response.json());
    } catch (failure) {
      setError(failure.message);
      setSaving(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby={titleId}
    className="fixed inset-0 m-auto max-h-[90dvh] w-[94vw] max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl backdrop:bg-slate-950/55"
    onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
    <h2 id={titleId} className="text-xl font-bold">Edit Bill</h2>
    <p className="mt-1 text-sm text-slate-600">{bill.reference}</p>
    {(bill.emailSentAt || bill.emailSentTo) && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
      This bill was already sent. Saving updates the bill without sending another email. Use Send to Client to email the revision.
    </p>}
    <form className="mt-4 grid gap-4" onSubmit={save}>
      <fieldset className="grid gap-4 text-sm font-semibold" disabled={saving}>
        <label className="grid gap-2">Billing title
          <input className={fieldClass} value={draft.title} onChange={event => change('title', event)} maxLength={240} required />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-2">Issue date
            <input type="date" className={fieldClass} value={draft.issuedOn} onChange={event => change('issuedOn', event)} required />
          </label>
          <label className="grid gap-2">Due date
            <input type="date" className={fieldClass} value={draft.dueOn} min={draft.issuedOn}
              onChange={event => change('dueOn', event)} required />
          </label>
        </div>
        {bill.canEditAmount && <label className="grid gap-2">Charge amount ({bill.document.currency})
          <input type="number" min="0.01" step="0.01" className={fieldClass} value={draft.amount}
            onChange={event => change('amount', event)} required />
        </label>}
        <label className="grid gap-2">Notes
          <textarea className={fieldClass} value={draft.notes} onChange={event => change('notes', event)} rows={4} maxLength={5000} />
        </label>
      </fieldset>
      {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
      <div className="flex gap-3">
        <button type="submit" className="admin-brand-surface rounded-lg px-4 py-2 font-bold disabled:opacity-40"
          disabled={saving || !Object.keys(changes).length}>{saving ? 'Saving…' : 'Save Changes'}</button>
        <button type="button" className="rounded-lg border border-slate-200 px-4 py-2 font-bold"
          disabled={saving} onClick={onClose}>Cancel</button>
      </div>
    </form>
  </dialog>;
}
