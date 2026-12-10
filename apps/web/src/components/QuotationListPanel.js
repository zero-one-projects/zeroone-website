import { quotationStatuses, quotationListStatus, quotationTypes } from '../utils/quotationListStatus.mjs';
import { openQuotationPreview } from '../utils/openQuotationPreview';
import '../quotations.css';
import QuotationReviewDialog, { needsQuotationReview } from './QuotationReviewDialog';
import useQuotationResponseCounts from '../hooks/useQuotationResponseCounts';
import ResponseCountBadge from './ResponseCountBadge';
import { copyText } from '../utils/copyText';
import { useEffect, useRef, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import Pagination from './Pagination';
import QuotationLinkDialog from './QuotationLinkDialog';
import QuotationDeleteDialog from './QuotationDeleteDialog';

function ActionIcon({ name }) {
  return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    {name === 'view' ? <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></> : name === 'download' ? <><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" /></> : name === 'more' ? <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></> : name === 'search' ? <><circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" /></> : name === 'edit' ? <><path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15v5Z" /><path d="M13 20h7" /></> : name === 'copy' ? <><rect x="8" y="8" width="12" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></> : <><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" /></>}
  </svg>;
}

export default function QuotationListPanel({ token, embedded = false, onDeleted, responseCounts }) {
  const liveCounts = useQuotationResponseCounts(token, !responseCounts);
  const counts = responseCounts || liveCounts;
  const [reviewId, setReviewId] = useState(null);
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [showHistory, setShowHistory] = useState(false);
  const [quoteType, setQuoteType] = useState('');
  const [previewing, setPreviewing] = useState(null);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [revision, setRevision] = useState(0);
  const [copiedMessage, setCopiedMessage] = useState('');
  const [linkQuotation, setLinkQuotation] = useState(null);
  const [deleteQuotation, setDeleteQuotation] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const selectAllRef = useRef(null);
  const listRoot = useRef(null);
  const selectedRows = rows.filter((row) => selectedIds.includes(row.id));
  const allSelected = rows.length > 0 && selectedRows.length === rows.length;

  useEffect(() => { if (selectAllRef.current) selectAllRef.current.indeterminate = selectedRows.length > 0 && !allSelected; }, [selectedRows.length, allSelected, loading]);

  useEffect(() => {
    function closeMenus(event) { listRoot.current?.querySelectorAll('details[open]').forEach(menu => { if (!menu.contains(event.target)) menu.open = false; }); }
    function closeOnScroll() { listRoot.current?.querySelectorAll('details[open]').forEach(menu => { menu.open = false; }); }
    window.addEventListener('pointerdown', closeMenus);
    window.addEventListener('scroll', closeOnScroll, true);
    return () => { window.removeEventListener('pointerdown', closeMenus); window.removeEventListener('scroll', closeOnScroll, true); };
  }, []);

  async function copyLink(row) {
    setCopiedMessage('');
    try {
      await copyText(`${window.location.origin}${row.sharePath}`);
      setCopiedMessage(`Client link copied for ${row.reference}.`);
    } catch { setLinkQuotation(row); }
  }

  async function previewQuotation(row, autoPrint = false) {
    setError(null); setPreviewing(row.id);
    try { await openQuotationPreview(row, { autoPrint }); }
    catch (failure) { setCopiedMessage(''); setError({ message: failure.message }); }
    finally { setPreviewing(null); }
  }

  function switchView(history) {
    if (history === showHistory) return;
    setShowHistory(history);
    setQuoteType('');
    setPage(1);
    setInput('');
    setSearch('');
    setRows([]);
    setTotal(0);
    setSelectedIds([]);
    setCopiedMessage('');
    setError(null);
    setLoading(!history);
  }

  useEffect(() => {
    if (showHistory && !quoteType) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setSelectedIds([]);
    setError(null);
    const params = new URLSearchParams({ page: String(page), search, ...(showHistory
      ? { scope: 'expired_history', quoteType }
      : { scope: 'pending', status }) });
    fetch(`${getApiBaseUrl()}/api/admin/quotations?${params}`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) {
          if (!controller.signal.aborted) {
            setError({ message: payload.message || 'Unable to load quotations.', signIn: response.status === 401 });
          }
          return;
        }
        if (!controller.signal.aborted) { setRows(payload.quotations); setTotal(payload.total); }
      }).catch((failure) => { if (!controller.signal.aborted) setError({ message: failure.message }); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, search, status, page, revision, showHistory, quoteType]);

  return (
    <div ref={listRoot} className="quotation-list-workspace max-w-[90rem]">
      {embedded ? null : <header className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">Sales workspace</p><h1 className="mt-3 text-4xl font-bold">Quotation List <ResponseCountBadge count={counts.unreadCount} /></h1><p className="mt-3 text-sm text-slate-600">Create, manage, and track quotations.</p></div>
        <a className="admin-brand-surface rounded-lg px-5 py-3 text-sm font-bold" href="/admin/quotations">+ New Quotation</a>
      </header>}
      <div role="group" aria-label="Quotation list views" className="mt-4 flex flex-wrap gap-2">
        {[[false, 'Current quotations'], [true, 'Expired quotation history']].map(([history, label]) =>
          <button key={label} type="button" aria-pressed={showHistory === history} onClick={() => switchView(history)}
            className={`rounded-lg border px-4 py-2 text-sm font-semibold ${showHistory === history ? 'border-[#514568] bg-[#f4f1f7] text-[#514568]' : 'border-slate-200 bg-white text-slate-700'}`}>
            {label}
          </button>)}
      </div>
      {copiedMessage && <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{copiedMessage}</p>}
      <form className="quotation-list-filters" onSubmit={event => { event.preventDefault(); setPage(1); setSearch(input.trim()); setRevision(value => value + 1); }}>
        {(!showHistory || quoteType) && <label className="quotation-list-search"><span className="sr-only">Search quotations</span><ActionIcon name="search" /><input value={input} maxLength={180} onChange={event => setInput(event.target.value)} placeholder="Search by reference, client, or project..." /><button type="submit">Search</button>{search && <button type="button" onClick={() => { setInput(''); setSearch(''); setPage(1); }}>Clear</button>}</label>}
        {showHistory ? <label className="quotation-list-status-filter"><span className="sr-only">Quotation type</span>
          <select value={quoteType} onChange={event => {
            const type = event.target.value;
            setQuoteType(type);
            setInput('');
            setSearch('');
            setPage(1);
            setRows([]);
            setTotal(0);
            setError(null);
            setLoading(Boolean(type));
          }}>
            <option value="">Choose a quotation type</option>
            {Object.entries(quotationTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label> : <label className="quotation-list-status-filter"><span className="sr-only">Quotation status</span><select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>{Object.entries(quotationStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>}
      </form>
      <section className="quotation-list-table-card" aria-label={showHistory ? 'Expired quotations' : 'All quotations'}>
        {showHistory && !quoteType ? <p className="p-6 text-sm text-slate-500">Choose a quotation type to view expired quotations.</p> : loading ? <p className="p-6 text-sm text-slate-500" role="status">Loading quotations...</p> : error ? <div className="p-6 text-sm text-rose-700" role="alert">{error.message}{error.signIn
          ? <a className="ml-3 underline" href="/admin/login?returnTo=%2Fadmin%2Fquotation-list">Sign in again</a>
          : <button className="ml-3 underline" type="button" onClick={() => setRevision((value) => value + 1)}>Retry</button>}</div> : <>
          {!showHistory && <div className="quotation-list-selection" hidden={!selectedRows.length}>
            <span className="text-sm text-slate-600">{selectedRows.length ? `${selectedRows.length} selected` : 'Select quotations to delete together'}</span>
            {selectedRows.length > 0 && <>
              <button className="inline-flex items-center gap-2 rounded-lg border border-rose-200 px-3 py-2 text-sm font-bold text-rose-700 hover:bg-rose-50" type="button" onClick={() => setDeleteQuotation(selectedRows)}><ActionIcon name="delete" />Delete selected ({selectedRows.length})</button>
              <button className="text-sm font-bold text-slate-600" type="button" onClick={() => setSelectedIds([])}>Clear selection</button>
            </>}
          </div>}
          <div className="overflow-x-auto">
            <table className="quotation-list-table w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wider text-slate-500"><tr>{!showHistory && <th className="px-5 py-4"><input ref={selectAllRef} className="h-4 w-4 accent-[#514568]" type="checkbox" aria-label="Select all quotations on this page" checked={allSelected} disabled={!rows.length} onChange={(event) => setSelectedIds(event.target.checked ? rows.map((row) => row.id) : [])} /></th>}{['Reference', 'Client / Project', 'Total', 'Valid until', 'Status', 'Actions'].map((heading) => <th className="px-5 py-4" key={heading}>{heading}</th>)}</tr></thead>
              <tbody>{rows.map((row) => {
                const expired = row.expiresAt && Date.now() >= Date.parse(row.expiresAt);
                const rowStatus = showHistory ? { key: 'expired', label: quotationStatuses.expired } : quotationListStatus(row);
                const signed = Boolean(row.contractState?.clientSignedAt || (row.clientResponse?.current && row.clientResponse.signedAt));
                const contractStatus = signed ? row.document.acceptancePolicy ? row.contractState?.status === 'finalized' ? 'Finalized and locked' : 'Pending Admin Confirmation' : 'Contract signed' : null;
                return <tr className={`border-b border-slate-100 ${selectedIds.includes(row.id) ? 'bg-[#f7f5fa]' : ''}`} key={row.id}>
                  {!showHistory && <td className="px-5 py-4"><input className="h-4 w-4 accent-[#514568]" type="checkbox" aria-label={`Select ${row.reference}`} checked={selectedIds.includes(row.id)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...current, row.id] : current.filter((id) => id !== row.id))} /></td>}
                  <td className="px-5 py-4 font-bold text-[#514568]">{row.reference}</td>
                  <td className="max-w-xs px-5 py-4"><p className="break-words font-bold">{row.document.clientName}</p><p className="mt-1 break-words text-slate-500">{row.document.title}</p></td>
                  <td className="whitespace-nowrap px-5 py-4 font-bold">{new Intl.NumberFormat('en-PH', { style: 'currency', currency: row.document.currency }).format(row.document.total)}{row.document.hasRecurring && <p className="mt-1 text-xs font-normal text-slate-600">One-time + {new Intl.NumberFormat('en-PH', { style: 'currency', currency: row.document.currency }).format(row.document.recurringTotal)} / {row.document.billingPeriod === 'yearly' ? 'year' : 'month'}</p>}</td>
                  <td className="px-5 py-4"><time dateTime={row.document.validUntil}>{new Date(`${row.document.validUntil}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</time></td>
                  <td className="px-5 py-4 text-xs font-bold text-[#514568]"><ResponseCountBadge count={counts.quotations[row.id] || 0} reference={row.reference} /><span className={`quotation-status-badge quotation-status-${rowStatus.key}`}><span aria-hidden="true">{rowStatus.key === 'accepted' ? '✓' : rowStatus.key === 'shared' ? '↗' : rowStatus.key === 'draft' ? '◷' : rowStatus.key === 'expired' ? '⌛' : '↻'}</span>{rowStatus.label}</span><p className="quotation-link-state">{row.sharePath ? expired ? 'Link expired' : 'Client link shared' : 'Not shared'}</p>
                    {contractStatus ? <p className={`mt-2 font-normal ${row.document.acceptancePolicy && row.contractState?.status !== 'finalized' ? 'text-amber-800' : 'text-emerald-700'}`}>{contractStatus}</p> : row.clientResponse?.current && row.clientResponse.action === 'accept' && <p className="mt-2 font-normal text-amber-800">{row.document.clientFlow === 'quotation_only' ? 'Contract and payment details to follow' : 'Contract pending signature'}</p>}
                    {signed && ['paid', 'partial', 'unpaid'].includes(row.paymentStatus) && <p className={`mt-2 font-normal ${row.paymentStatus === 'paid' ? 'text-emerald-700' : 'text-slate-600'}`}>Payment: {row.paymentStatus === 'paid' ? 'Paid' : row.paymentStatus === 'partial' ? 'Partially paid' : 'Unpaid'}</p>}
                  </td>
                  <td className="px-5 py-4"><div className="quotation-row-actions">
                    <button type="button" disabled={previewing === row.id} className="quotation-icon-action" title="Preview quotation" aria-label={`Preview ${row.reference}`} onClick={() => previewQuotation(row)}><ActionIcon name="view" /></button>
                    {!showHistory && (needsQuotationReview(row) ? <button type="button" className="quotation-icon-action" title="Review client" aria-label="Review client" onClick={() => setReviewId(row.id)}><ActionIcon name="edit" /></button> : <a className="quotation-icon-action" href={`/admin/quotations?id=${row.id}`} title="Open / Edit" aria-label={`Open ${row.reference}`}><ActionIcon name="edit" /></a>)}
                    <button type="button" disabled={previewing === row.id} className="quotation-icon-action" title="Print / Save PDF" aria-label={`Download PDF for ${row.reference}`} onClick={() => previewQuotation(row, true)}><ActionIcon name="download" /></button>
                    {!showHistory && <details className="quotation-actions-menu" onToggle={event => { if (!event.currentTarget.open) return; const rect = event.currentTarget.getBoundingClientRect(); const menu = event.currentTarget.querySelector('div'); menu.style.left = `${Math.max(8, rect.right - 190)}px`; menu.style.top = `${Math.min(rect.bottom + 6, window.innerHeight - 110)}px`; }} onKeyDown={event => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); } }}><summary className="quotation-icon-action" aria-label={`More actions for ${row.reference}`} title="More actions"><ActionIcon name="more" /></summary><div>
                      <button type="button" disabled={!row.sharePath} aria-label={`Copy link for ${row.reference}`} onClick={() => copyLink(row)}><ActionIcon name="copy" />Copy client link</button>
                      <button type="button" className="quotation-delete-action" aria-label={`Delete ${row.reference}`} onClick={() => setDeleteQuotation([row])}><ActionIcon name="delete" />Delete quotation</button>
                    </div></details>}
                  </div></td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          {!rows.length && <p className="p-8 text-center text-sm text-slate-500">{showHistory ? 'No expired quotations for unregistered clients without a signed contract match this filter.' : search || status !== 'all' ? 'No quotations match your search or status filter.' : 'No saved quotations yet. Create your first quotation to get started.'}</p>}
          <div className="p-5"><Pagination variant="quotation" currentPage={page} pageSize={20} totalItems={total} itemLabel="quotations" onPageChange={setPage} /></div>
        </>}
      </section>
      {reviewId && <QuotationReviewDialog quotationId={reviewId} token={token} onClose={() => setReviewId(null)} onTransferred={() => { setReviewId(null); setCopiedMessage('Client approved and transferred to Client Records.'); setPage(1); setRevision(value => value + 1); }} />}
      {linkQuotation && <QuotationLinkDialog quotation={linkQuotation} onClose={() => setLinkQuotation(null)} />}
      {deleteQuotation && <QuotationDeleteDialog token={token} quotations={deleteQuotation} onClose={() => setDeleteQuotation(null)} onDeleted={(deleted) => {
        setDeleteQuotation(null); setSelectedIds([]); setCopiedMessage(`${deleted.length === 1 ? deleted[0].reference : `${deleted.length} quotations`} deleted. Client links are no longer available.`);
        setPage((value) => rows.length === deleted.length && value > 1 ? value - 1 : value); setRevision((value) => value + 1); deleted.forEach((row) => onDeleted?.(row));
      }} />}
    </div>
  );
}
