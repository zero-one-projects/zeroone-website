import { useEffect, useId, useRef, useState } from 'react';

export default function BillingDeleteDialog({ request, statements, onClose, onDeleted }) {
  const dialogRef = useRef(null), titleId = useId();
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ids = statements.map(row => row.id);
  useEffect(() => {
    const element = dialogRef.current, focus = document.activeElement, overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; element.showModal();
    return () => { element.close(); document.body.style.overflow = overflow; if (focus?.isConnected) focus.focus(); };
  }, []);
  async function confirm(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await request('/delete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, confirmed: true, remarks: remarks.trim() })
      });
      onDeleted(await response.json());
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }
  return <dialog ref={dialogRef} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }} className="fixed inset-0 m-auto max-h-[90dvh] w-[94vw] max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 text-slate-950 shadow-2xl backdrop:bg-slate-950/55">
    <p className="text-xs font-bold uppercase tracking-widest text-slate-500">Billing statements</p>
    <h2 id={titleId} className="mt-2 text-2xl font-bold">{statements.length === 1 ? 'Delete billing statement?' : `Delete ${statements.length} billing statements?`}</h2>
    <p className="mt-4 text-sm text-slate-600">This permanently removes the selected statements and disables their client links. Previously emailed or downloaded copies remain.</p>
    {statements.some(row => row.document.financeProjectId) &&
      <p className="mt-2 text-sm text-slate-600">Deleting the last unpaid bill also removes a project created only for billing if it has no other records.</p>}
    <ul className="mt-4 max-h-40 space-y-2 overflow-y-auto rounded-lg bg-slate-50 p-3 text-sm">{statements.map(row => <li key={row.id}><strong>{row.reference}</strong> · {row.document.clientName} · {row.document.title}</li>)}</ul>
    {error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <form className="mt-5 grid gap-4" onSubmit={confirm}>
      <label className="grid gap-2 text-sm font-bold">Deletion remarks (optional)
        <textarea className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-normal"
          value={remarks} maxLength={2000} rows={3} disabled={busy} onChange={event => setRemarks(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-3">
        <button className="rounded-lg bg-rose-700 px-5 py-3 text-sm font-bold text-white disabled:opacity-40"
          type="submit" disabled={busy}>{busy ? 'Deleting…' : 'Confirm Delete'}</button>
        <button className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-bold disabled:opacity-40"
          type="button" disabled={busy} onClick={onClose}>Cancel</button>
      </div>
    </form>
  </dialog>;
}
