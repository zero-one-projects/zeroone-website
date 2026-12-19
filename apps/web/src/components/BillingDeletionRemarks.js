import { useState } from 'react';

const dateTime = new Intl.DateTimeFormat('en-PH', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila'
});

function DeletionRemarks({ remarks }) {
  if (!remarks?.length) return null;
  return <ul aria-label="Remarks" className="grid gap-2">
      {remarks.map(note => <li key={note.id} className="rounded-lg bg-slate-50 p-3">
        <div className="mb-1 flex flex-wrap gap-x-3 text-xs text-slate-600">
          <strong>{note.changedBy}</strong>
          <time dateTime={note.changedAt}>{dateTime.format(new Date(note.changedAt))} Manila time</time>
        </div>
        <p className="whitespace-pre-wrap break-words">{note.text}</p>
      </li>)}
    </ul>;
}

export default function BillingDeletionRemarks({ entry, request }) {
  const [remark, setRemark] = useState('');
  const [addedRemarks, setAddedRemarks] = useState([]);
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const remarks = [...entry.remarks, ...addedRemarks.filter(note => !entry.remarks.some(saved => saved.id === note.id))];

  async function save(event) {
    event.preventDefault();
    if (saving || !remark.trim()) return;
    setSaving(true);
    setError('');
    try {
      const response = await request(`billing/deletion-history/${entry.id}/remarks`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ remark: remark.trim() })
      });
      const result = await response.json();
      setAddedRemarks(current => [...current, result.remark]);
      setRemark('');
      setExpanded(false);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  return <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 text-sm">
    <DeletionRemarks remarks={remarks} />
    {expanded ? <form className="grid gap-2" onSubmit={save}>
      <label className="grid gap-2 font-semibold">Remark
        <textarea autoFocus rows={3} maxLength={2000} required disabled={saving}
          className="rounded-lg border border-slate-200 px-3 py-2 font-normal"
          value={remark} onChange={event => setRemark(event.target.value)} />
      </label>
      {error && <p role="alert" className="text-rose-800">{error}</p>}
      <div className="flex gap-3">
        <button className="admin-brand-surface rounded-lg px-4 py-2 font-bold disabled:opacity-40"
          type="submit" disabled={saving || !remark.trim()}>{saving ? 'Saving…' : 'Save Remark'}</button>
        <button type="button" className="font-bold text-[#514568]" disabled={saving} onClick={() => {
          setExpanded(false);
          setRemark('');
          setError('');
        }}>Cancel</button>
      </div>
    </form> : <button type="button" className="justify-self-start font-bold text-[#514568] underline"
      onClick={() => setExpanded(true)}>Add Remark</button>}
  </div>;
}
