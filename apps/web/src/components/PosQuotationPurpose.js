import { HistorySection, LocalActivity } from './ActivityFeed';
import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import { configureMonthlySubscription } from '../utils/quotation';
import { posUpgradeTerms } from '../utils/posUpgrade';

export function clearPosSubscription(document) {
  const next = { ...document, posPurpose: 'new', baseQuotationId: undefined, baseQuotationReference: undefined,
    existingProjectId: undefined, existingProjectTitle: undefined, posUpgradeTerms };
  if (document.posPurpose !== 'upgrade' && document.posPurpose !== 'customization') return next;
  return { ...next, monthlySubscription: undefined,
    items: [...next.items.filter(item => item.chargeType !== 'recurring'),
      { description: 'Subscription Fee', chargeType: 'recurring', quantity: 1, unitPrice: 0 }],
    contractDetails: { ...next.contractDetails, effectiveDate: '' } };
}

const identity = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();

export function matchesPosClient(subscription, client) {
  if (subscription.clientId) return subscription.clientId === client.id;
  return identity(subscription.clientName) === identity(client.clientName)
    && identity(subscription.clientEmail) === identity(client.clientEmail);
}

export function usePosSubscriptions(token, enabled = true) {
  const [subscriptions, setSubscriptions] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController(); setLoading(true); setError('');
    fetch(`${getApiBaseUrl()}/api/admin/quotations/pos-subscriptions`, { signal: controller.signal, headers: { Authorization: `Bearer ${token}` } })
      .then(async response => { const payload = await response.json(); if (!response.ok) throw new Error(payload.message || 'Unable to load existing POS subscriptions.'); return payload; })
      .then(payload => { if (!controller.signal.aborted) setSubscriptions(payload.subscriptions || []); })
      .catch(failure => { if (!controller.signal.aborted) { setSubscriptions([]); setError(failure.message); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, revision, enabled]);
  return { subscriptions, error, loading, refresh: () => setRevision(value => value + 1), setError };
}

export default function PosQuotationPurpose({ document, token, onChange, required = false, subscriptionLookup, billingPicker }) {
  const ownLookup = usePosSubscriptions(token, !subscriptionLookup);
  const { subscriptions, error, loading, refresh, setError } = subscriptionLookup || ownLookup;
  const field = 'w-full min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-950 outline-none focus:border-[#817391] focus:bg-white';
  const labelClass = 'grid min-w-0 gap-2 text-sm font-bold text-slate-700';
  const selectedId = document.existingProjectId || document.baseQuotationId || '';
  const matching = subscriptions.filter(row => String(row.id) === String(selectedId)
    || matchesPosClient(row, { id: document.existingClientId, clientName: document.clientName, clientEmail: document.clientEmail }));
  const selected = matching.find(row => String(row.id) === String(selectedId));
  const money = (amount, currency) => new Intl.NumberFormat('en-PH', { style: 'currency', currency: currency || document.currency }).format(amount);
  function select(id) {
    if (!id) { onChange(clearPosSubscription(document)); return; }
    const row = matching.find(item => String(item.id) === id);
    if (!row) return;
    const next = { ...document, posPurpose: document.posPurpose === 'customization' ? 'customization' : 'upgrade',
      baseQuotationId: row.projectId ? undefined : row.id, baseQuotationReference: row.reference,
      existingProjectId: row.projectId, existingProjectTitle: row.projectId ? row.title : undefined,
      currency: row.currency, taxRate: row.taxRate };
    onChange(next.posPurpose === 'upgrade' ? configureMonthlySubscription({ ...next, clientFlow: 'full', posUpgradeTerms },
      { currentAmount: row.currentAmount, additionalAmount: document.posPurpose === 'upgrade' ? document.monthlySubscription?.additionalAmount || 0 : 0 }) : next);
  }
  async function download(event) {
    try {
      const response = await fetch(`${getApiBaseUrl()}/api/admin/contracts/signed-copy`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ quotationId: event.quotationId, documentHash: event.documentHash }) });
      if (!response.ok) { const payload = await response.json(); throw new Error(payload.message || 'Unable to download the signed agreement.'); }
      const url = URL.createObjectURL(await response.blob()); const a = window.document.createElement('a'); a.href = url; a.download = `${event.reference}-signed.pdf`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (failure) { setError(failure.message); }
  }
  const showSubscriptionPicker = required || loading || matching.length > 0 || Boolean(selectedId);
  return <div className="grid gap-3">
    {(showSubscriptionPicker || billingPicker) && <div className={`grid items-start gap-4 ${showSubscriptionPicker ? 'sm:grid-cols-2' : ''}`}>
      {showSubscriptionPicker && <label className={labelClass}>POS subscription
        <select className={field} required={required} value={selectedId} disabled={loading} onChange={event => select(event.target.value)}>
          <option value="">{loading ? 'Loading subscriptions…' : required ? 'Select a POS subscription' : 'New POS subscription'}</option>
          {selectedId && !selected && <option value={selectedId}>{document.baseQuotationReference || document.existingProjectTitle || 'Linked POS subscription'}</option>}
          {matching.map(row => <option value={row.id} key={row.id}>{row.title || 'Cloud-Based POS System'} · {row.reference || 'Registered project'} · {money(row.latestRecurringTotal, row.currency)} / month</option>)}
        </select>
      </label>}
      {billingPicker}
    </div>}
    {error && <>
      <p role="alert" className="text-sm text-rose-700">{error}</p>
      <button type="button" className="justify-self-start text-sm font-bold text-[#514568]" onClick={refresh}>Refresh subscriptions</button>
    </>}
      {document.posPurpose === 'upgrade' && <div className="grid gap-4 sm:grid-cols-2"><label className={labelClass}>Agreed upgrade effective date<input className={field} type="date" required min={selected?.effectiveOn} value={document.contractDetails?.effectiveDate || ''} onChange={event => onChange(configureMonthlySubscription({ ...document, contractDetails: { ...document.contractDetails, effectiveDate: event.target.value } }))} /></label></div>}
      {selected?.rateHistory.length > 0 && <HistorySection key={selected.id} title="Signed subscription and rate history" defaultOpen>
        <LocalActivity activityLabel="Subscription rate changes" entries={selected.rateHistory.map(event => ({
          ...event, id: event.quotationId + '-' + event.documentHash, changedAt: event.signedAt || event.effectiveOn,
          changedBy: selected.clientName, label: event.kind === 'customization' ? 'One-time customization' : event.kind === 'upgrade' ? 'Subscription upgrade' : 'Signed subscription',
          details: [
            { label: 'Quotation', value: event.reference, quotationId: event.quotationId },
            { label: 'Effective date', value: event.effectiveOn },
            ...(event.kind === 'customization' ? [] : [{ label: 'Recurring fee', value: money(event.recurringTotal, selected.currency) + ' / month' }])
          ]
        }))} renderContent={event => <button type="button" className="mt-3 text-sm font-bold text-[#514568]" onClick={() => download(event)}>
          Download signed {event.kind === 'upgrade' ? 'addendum' : 'agreement'}
        </button>} />
      </HistorySection>}
  </div>;
}
