import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import SignedAgreement from './SignedAgreement';
import { ActivityList, HistorySection, LocalActivity } from './ActivityFeed';

export default function QuotationHistory({ token, quotationId, updatedAt, reference }) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [activity, setActivity] = useState(null);
  const [pagination, setPagination] = useState({ quotationId, updatedAt, page: 1 });
  const page = pagination.quotationId === quotationId && pagination.updatedAt === updatedAt ? pagination.page : 1;
  const setPage = nextPage => setPagination({ quotationId, updatedAt, page: nextPage });
  useEffect(() => {
    const refresh = () => {
      setPagination({ quotationId, updatedAt, page: 1 });
      setRetry(value => value + 1);
    };
    window.addEventListener('quotation-activity-updated', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('quotation-activity-updated', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [quotationId, updatedAt]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setHistory([]);
    fetch(`${getApiBaseUrl()}/api/admin/quotations/${quotationId}/history${page > 1 ? '?page=' + page : ''}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: controller.signal
    }).then(async (response) => {
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || 'Unable to load response history.');
      if (!Array.isArray(payload.history)) throw new Error('Unable to load response history. Please refresh history.');
      if (!controller.signal.aborted) {
        setHistory(payload.history);
        setActivity(payload.activity || null);
      }
    }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, quotationId, updatedAt, retry, page]);

  const responses = history.map(response => ({
    ...response, id: response.documentHash + '-' + response.respondedAt,
    changedAt: response.respondedAt, changedBy: response.name,
    label: response.action === 'accept' ? 'Quotation accepted' : 'Requote requested',
    details: [{ label: 'Email', value: response.email }, { label: 'Comment', value: response.note }].filter(detail => detail.value)
  }));

  return <HistorySection title="Response history" defaultOpen>
    <button type="button" className="text-sm font-bold text-[#514568]" disabled={loading}
      onClick={() => { setPage(1); setRetry(value => value + 1); }}>Refresh history</button>
    {loading || error ? <ActivityList error={error} activityLabel="Client responses" />
      : <LocalActivity key={quotationId} entries={responses} activityLabel="Client responses"
        emptyText="No client responses yet." renderContent={entry => <>
        {entry.action === 'accept' && !entry.signature && entry.document?.clientFlow !== 'quotation_only' && <p className="mt-3 text-sm text-amber-800">Contract pending signature</p>}
        <SignedAgreement signature={entry.signature} document={entry.document} reference={reference} token={token} quotationId={quotationId} />
        {entry.document && <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-bold">View quotation at time of response</summary>
          <div className="mt-3 grid gap-3">
            <p className="font-bold">{entry.document.title}</p>
            <p>{entry.document.clientName} · {entry.document.currency} {Number(entry.document.total).toLocaleString('en-PH', { minimumFractionDigits: 2 })}</p>
            {entry.document.hasRecurring && <p>Subscription: {entry.document.currency} {Number(entry.document.recurringTotal).toLocaleString('en-PH', { minimumFractionDigits: 2 })} / {entry.document.billingPeriod === 'yearly' ? 'year' : 'month'}</p>}
            <p>Issued: {entry.document.issuedOn} · Valid until: {entry.document.validUntil}</p>
            {entry.document.items?.map((item, index) => <div key={index}>
              <p className="whitespace-pre-wrap font-bold">{item.description}</p>
              <p>Quantity: {item.quantity} · Unit price: {item.unitPrice}</p>
              {item.chargeType === 'recurring' && <p>Recurring · {entry.document.billingPeriod}</p>}
              {item.scope?.map((scope, scopeIndex) => <p key={scopeIndex} className="mt-2 whitespace-pre-wrap"><strong>{scope.title}</strong><br />{scope.details}</p>)}
            </div>)}
            {entry.document.timeline && <p>Timeline: {entry.document.timeline}</p>}
            {entry.document.notes && <p className="whitespace-pre-wrap">{entry.document.notes}</p>}
          </div>
        </details>}
      </>} />}
    {!loading && !error && activity && <ActivityList data={activity} onPageChange={setPage} token={token} activityLabel="Quotation activity" />}
  </HistorySection>;
}
