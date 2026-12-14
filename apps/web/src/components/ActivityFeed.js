import { useEffect, useId, useState } from 'react';
import Pagination from './Pagination';
import { getApiBaseUrl } from '../utils/apiBaseUrl';

const dateFormat = new Intl.DateTimeFormat('en-PH', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila'
});

function QuotationDownload({ token, quotationId, reference }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function download() {
    setPending(true);
    setError('');
    try {
      const response = await fetch(getApiBaseUrl() + '/api/admin/quotations/' + quotationId + '/pdf', {
        headers: { Authorization: 'Bearer ' + token }
      });
      if (!response.ok) throw new Error(response.status === 404 ? 'This quotation is no longer available.' : 'Unable to download this quotation. Try again.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = reference + '.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }
  return <>
    <button type="button" className="text-left font-semibold text-[#514568] underline disabled:opacity-60"
      aria-label={'Download quotation ' + reference} disabled={pending} onClick={download}>{reference}</button>
    {pending && <span role="status" className="ml-2 text-xs">Downloading…</span>}
    {error && <p role="alert" className="mt-1 text-xs text-rose-800">{error}</p>}
  </>;
}

export function ActivityEntry({ entry, token, children }) {
  const isNote = entry.type === 'work_note';
  const label = entry.label || { work_note: 'Work note', payment_verified: 'Payment verified', quotation_created: 'Quotation created' }[entry.type] || 'Field changes';
  const changedBy = entry.changedBy || 'Recorded activity';
  const date = entry.changedAt ? new Date(entry.changedAt) : null;
  const validDate = date && Number.isFinite(date.getTime());
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(entry.changedAt);
  const initials = changedBy.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  return <article className={`rounded-lg border border-slate-200 border-l-4 p-4 ${isNote ? 'border-l-amber-400 bg-amber-50/40' : 'border-l-indigo-300 bg-white'}`}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-bold text-slate-700">{initials}</span>
        <p className="break-words text-sm font-semibold text-slate-900">{changedBy}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <span className={`rounded-full px-2.5 py-1 font-semibold ${isNote ? 'bg-amber-100 text-amber-900' : 'bg-indigo-50 text-indigo-800'}`}>
          {label}
        </span>
        {validDate && <time dateTime={entry.changedAt}>{dateOnly ? entry.changedAt : dateFormat.format(date) + " Manila time"}</time>}
      </div>
    </div>
    {isNote ? <p className="mt-3 break-words whitespace-pre-wrap text-sm leading-6 text-slate-800">{entry.note}</p>
      : entry.details?.length ? <dl className="mt-3 divide-y divide-slate-100 text-sm">
        {entry.details.map(detail => <div key={detail.label} className="grid gap-1 py-2 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
          <dt className="font-semibold text-slate-700">{detail.label}</dt>
          <dd className="min-w-0 break-words text-slate-900">{token && detail.label === 'Quotation' && /^\d+$/.test(detail.quotationId || '') ?
            <QuotationDownload token={token} quotationId={detail.quotationId} reference={detail.value} /> : detail.value}</dd>
        </div>)}
      </dl> : entry.changes?.length ? <dl className="mt-3 divide-y divide-slate-100 text-sm">
        {entry.changes.map(change => <div key={change.field} className="grid gap-1 py-2 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
          <dt className="font-semibold text-slate-700">{change.label}</dt>
          <dd className="min-w-0 break-words whitespace-pre-wrap text-slate-900">
            <span className="text-slate-600">{change.before === '' || change.before == null ? 'Empty' : change.before}</span>
            {' → '}<strong className="font-semibold">{change.after === '' || change.after == null ? 'Empty' : change.after}</strong>
          </dd>
        </div>)}
      </dl> : null}
    {children}
  </article>;
}

function WorkNoteForm({ saveNote, visibilityText, onPosted }) {
  const [note, setNote] = useState('');
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState('');

  async function postNote(event) {
    event.preventDefault();
    if (posting || !note.trim()) return;
    setPosting(true);
    setPostError('');
    try {
      await saveNote(note.trim());
      setNote('');
      onPosted?.();
    } catch (failure) {
      setPostError(failure.message);
    } finally {
      setPosting(false);
    }
  }


  return <form className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4" onSubmit={postNote}>
        <label className="grid gap-2 text-sm font-semibold text-slate-800">Work notes
          <textarea className="min-h-20 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-normal" value={note}
            onChange={event => setNote(event.target.value)} maxLength={2000} disabled={posting} rows={3} required />
        </label>
        {postError && <p role="alert" className="text-sm text-rose-800">{postError}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-600">{visibilityText}</p>
          <button type="submit" disabled={posting || !note.trim()} className="admin-brand-surface rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-40">
            {posting ? 'Posting…' : 'Post note'}
          </button>
        </div>
      </form>;
}

export function ActivityFeed({ active = true, loadPage, saveNote, revision, activityLabel, visibilityText, emptyText, token, renderContent }) {
  const [pagination, setPagination] = useState({ revision, page: 1 });
  const page = pagination.revision === revision ? pagination.page : 1;
  const setPage = nextPage => setPagination({ revision, page: nextPage });
  const [data, setData] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');


  useEffect(() => {
    if (!active) return undefined;
    const controller = new AbortController();
    setError('');
    setData(null);
    loadPage(page, controller.signal)
      .then(payload => { if (!controller.signal.aborted) setData(payload); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [active, loadPage, page, refresh, revision]);


  return <>
      {saveNote && <WorkNoteForm saveNote={saveNote} visibilityText={visibilityText} onPosted={() => {
        setPage(1);
        setRefresh(value => value + 1);
      }} />}

      <ActivityList data={data} error={error} onRetry={() => setRefresh(value => value + 1)}
        activityLabel={activityLabel} emptyText={emptyText} onPageChange={setPage} token={token} renderContent={renderContent} />
  </>;
}

export function HistorySection({ title, defaultOpen = false, open, onToggle, headingRef, children }) {
  const panelId = useId();
  const titleId = useId();
  const [expanded, setExpanded] = useState(defaultOpen);
  const isOpen = open ?? expanded;
  return <section aria-labelledby={titleId} className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
    <h3 id={titleId} ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="text-lg font-bold">
      <button type="button" className="flex items-center gap-2 rounded-sm text-left"
        aria-expanded={isOpen} aria-controls={panelId} onClick={() => onToggle ? onToggle(!isOpen) : setExpanded(!isOpen)}>
        <span aria-hidden="true" className={isOpen ? 'inline-block rotate-90 text-slate-500' : 'inline-block text-slate-500'}>▸</span>
        {title}
      </button>
    </h3>
    <div id={panelId} hidden={!isOpen} className="mt-4">{typeof children === 'function' ? children(isOpen) : children}</div>
  </section>;
}

export function ActivityList({ data, error, onRetry, activityLabel, emptyText = 'No activity yet.', onPageChange, token, renderContent }) {
  return <section className="mt-6" aria-label={activityLabel}>
    <h4 className="text-sm font-bold">Activity{data ? ` (${data.total})` : ''}</h4>
    {error ? <p role="alert" className="mt-3 text-sm text-rose-800">{error}{' '}
      {onRetry && <button type="button" className="font-bold underline" onClick={onRetry}>Retry</button>}
    </p> : !data ? <p role="status" className="mt-3 text-sm text-slate-600">Loading activity…</p>
      : !data.entries.length ? <p className="mt-3 text-sm text-slate-600">{emptyText}</p>
        : <>
          <ol className="mt-3 grid gap-3">
            {data.entries.map(entry => <li key={entry.id}><ActivityEntry entry={entry} token={token}>
              {renderContent?.(entry)}
            </ActivityEntry></li>)}
          </ol>
          {data.total > data.pageSize && <div className="mt-3"><Pagination currentPage={data.page} pageSize={data.pageSize}
            itemLabel="activities" totalItems={data.total} onPageChange={onPageChange} /></div>}
        </>}
  </section>;
}

export function LocalActivity({ entries, saveNote, visibilityText, ...props }) {
  const [selectedPage, setPage] = useState(1);
  const pageSize = 5;
  const page = Math.min(selectedPage, Math.max(1, Math.ceil(entries.length / pageSize)));
  const latest = [...entries].sort((a, b) => (Date.parse(b.changedAt) || 0) - (Date.parse(a.changedAt) || 0));
  return <>
    {saveNote && <WorkNoteForm saveNote={saveNote} visibilityText={visibilityText} onPosted={() => setPage(1)} />}
    <ActivityList {...props} data={{ page, pageSize, total: latest.length,
      entries: latest.slice((page - 1) * pageSize, page * pageSize) }} onPageChange={setPage} />
  </>;
}
