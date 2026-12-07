import { useEffect, useRef, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import ContractAcceptancePanel from './ContractAcceptancePanel';
import QuotationPayments from './QuotationPayments';
import QuotationPaymentProofs from './QuotationPaymentProofs';
import QuotationHistory from './QuotationHistory';

export function needsQuotationReview(row) {
  return Boolean(row.contractState?.locked || row.contractState?.status === 'finalized' || row.contractState?.clientApproval || (row.clientResponse?.current && row.clientResponse.action === 'accept'));
}
export default function QuotationReviewDialog({ quotationId, token, onClose, onTransferred }) {
  const dialog = useRef(null);
  const [paymentRevision, setPaymentRevision] = useState(0);
  const [quotation, setQuotation] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const element = dialog.current, focus = document.activeElement;
    element.showModal();
    return () => { element.close(); if (focus?.isConnected) focus.focus(); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${getApiBaseUrl()}/api/admin/quotations/${quotationId}`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then(async result => { const payload = await result.json(); if (!result.ok) throw new Error(payload.message || 'Unable to load quotation.'); if (!controller.signal.aborted) setQuotation(payload.quotation); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [quotationId, token]);
  const approved = quotation?.contractState?.status === 'finalized' || Boolean(quotation?.contractState?.clientApproval);
  async function approve() {
    setBusy(true); setError('');
    try {
      const result = await fetch(`${getApiBaseUrl()}/api/admin/quotations/${quotation.id}/approve-client`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ documentVersion: quotation.documentVersion }) });
      const payload = await result.json(); if (!result.ok) throw new Error(payload.message || 'Unable to approve client.');
      onTransferred?.(payload.quotation); onClose();
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }
  return <dialog ref={dialog} aria-labelledby="quotation-review-title" className="fixed inset-0 m-auto max-h-[92dvh] w-[96vw] max-w-6xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 text-slate-950 shadow-xl backdrop:bg-slate-950/60" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <div className="mb-5 flex items-center justify-between gap-4"><h2 id="quotation-review-title" className="text-2xl font-bold">Client details & approval</h2><button type="button" disabled={busy} onClick={onClose} className="rounded-lg border px-4 py-2 font-bold">Close</button></div>
    {error && <p role="alert" className="mb-4 text-rose-800">{error}</p>}
    {!quotation && !error && <p role="status">Loading client details…</p>}
    {quotation && <div className="grid gap-5">
      <section className="rounded-xl border border-slate-200 p-5"><h3 className="text-lg font-bold">{quotation.document.clientName}</h3><p className="mt-2">{quotation.document.clientEmail}</p><p className="mt-2 whitespace-pre-wrap">{quotation.document.clientAddress || 'No address recorded'}</p>{quotation.document.contractDetails?.authorizedRepresentative && <p className="mt-2">Contact: {quotation.document.contractDetails.authorizedRepresentative}</p>}<p className="mt-3 font-bold">{quotation.reference} · {quotation.document.title}</p><p className="mt-2 text-sm text-slate-600">{approved ? 'Approved · Available in Client Records' : 'Review the client details and agreement before approving. Approval transfers this client to Client Records.'}</p></section>
      <ContractAcceptancePanel quotation={quotation} token={token} dirty={false} onUpdated={row => { setQuotation(row); if (row.contractState?.status === 'finalized') { onTransferred?.(row); onClose(); } }} />
      {!quotation.document.acceptancePolicy && !approved && <button type="button" disabled={busy || !quotation.clientResponse?.current || quotation.clientResponse.action !== 'accept'} className="admin-brand-surface justify-self-start rounded-lg px-5 py-3 font-bold disabled:opacity-40" onClick={approve}>{busy ? 'Approving…' : 'Approve Client & Transfer'}</button>}
      <QuotationPayments quotation={quotation} token={token} dirty={false} receiptRevision={paymentRevision} />
      <QuotationPaymentProofs document={quotation.document} onPaymentRecorded={() => setPaymentRevision(value => value + 1)} quotationId={quotation.id} updatedAt={quotation.updatedAt} token={token} />
      <QuotationHistory quotationId={quotation.id} updatedAt={quotation.updatedAt} reference={quotation.reference} token={token} />
    </div>}
  </dialog>;
}
