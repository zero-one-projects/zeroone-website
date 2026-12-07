import { useState } from 'react';
import BillingSwitch from './BillingSwitch';

export default function ClientBillingSchedule({ schedule, clientId, request, onSaved, showLabel = true }) {
  const [dateDraft, setDateDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const editing = dateDraft !== null;

  async function save(enabled) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await request(`clients/${clientId}/billing-schedule/${schedule.projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(enabled ? { enabled, firstSendOn: dateDraft } : { enabled })
      });
      const result = await response.json();
      onSaved(result.schedule);
      setDateDraft(null);
      setNotice(result.message);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="grid max-w-full gap-3 sm:max-w-xs">
    <div className="flex flex-wrap items-center justify-between gap-3">
      {showLabel && <span className="text-sm font-semibold text-slate-700">Automatic monthly billing</span>}
      <BillingSwitch label={`Automatic billing for ${schedule.title}`} checked={schedule.enabled}
        disabled={busy || (!schedule.enabled && !schedule.canEnable)} status={schedule.enabled && schedule.paused ? 'Paused' : undefined}
        onClick={() => schedule.enabled ? save(false) : setDateDraft(editing ? null : schedule.firstSendOn)} />
    </div>
    {!schedule.canEnable && <p className="text-sm text-slate-600">Requires an active project with ZeroOne monthly billing, a fee, and a Go-Live date.</p>}
    {schedule.canEnable && schedule.paused && <p className="text-sm text-slate-600">Turn on Appear in Billing in Master Data to run this schedule.</p>}
    {(schedule.enabled || editing) && <form className="grid gap-3" onSubmit={event => { event.preventDefault(); save(true); }}>
      <label className="grid max-w-xs gap-2 text-sm font-bold">First send date
        <input type="date" required disabled={busy || !schedule.canEnable}
          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
          value={dateDraft ?? schedule.firstSendOn} onChange={event => setDateDraft(event.target.value)} />
      </label>
      <p className="text-xs text-slate-600">Emails the statement on this day each month in Manila time. Shorter months use the last day.</p>
      {editing && <div className="flex flex-wrap gap-2">
        <button type="submit" className="admin-brand-surface rounded-lg px-3 py-2 text-sm font-bold disabled:opacity-40"
          disabled={busy || !schedule.canEnable || !dateDraft}>{schedule.enabled ? 'Save date' : 'Turn on'}</button>
        <button type="button" className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold"
          disabled={busy} onClick={() => setDateDraft(null)}>Cancel</button>
      </div>}
    </form>}
    {schedule.issue && <p className="text-sm text-amber-800">Check this month’s billing and email history.</p>}
    {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
  </div>;
}
