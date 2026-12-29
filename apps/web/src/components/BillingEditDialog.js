import { useEffect, useId, useRef, useState } from 'react';
import BillingFeaturePrices, { featureTotal } from './BillingFeaturePrices';
import DevelopmentEditor from './DevelopmentEditor';

const field = 'w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal disabled:bg-slate-100';
const button = 'rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold disabled:opacity-40';
const primary = 'admin-brand-surface rounded-lg px-5 py-2.5 text-sm font-bold disabled:opacity-40';
const section = 'grid gap-4 rounded-xl border border-slate-200 p-4';
const pair = 'grid gap-4 sm:grid-cols-2';

function initialValues(bill) {
  const doc = bill.document;
  return {
    title: doc.title, issuedOn: doc.issuedOn, dueOn: doc.dueOn, period: bill.period, currency: doc.currency,
    clientName: doc.clientName, clientCompany: doc.clientCompany || '', clientEmail: doc.clientEmail || '',
    clientAddress: doc.clientAddress || '', notes: doc.notes || '', paymentInstructions: doc.paymentInstructions || '',
    projectFeatures: doc.projectFeatures || [], items: (doc.items || []).map(({ description, quantity, unitPrice }) =>
      ({ description, quantity: String(quantity), unitPrice: String(unitPrice) })),
    taxTreatment: doc.taxTreatment || (doc.taxRate ? 'vat' : 'non_vat'), taxRate: String(doc.taxRate || 0),
    advancePayment: String(doc.advancePayment || 0), deductionNote: doc.deductionNote || ''
  };
}

export default function BillingEditDialog({ bill, request, onClose, onSaved }) {
  const dialog = useRef(null);
  const titleId = useId();
  const [original] = useState(() => initialValues(bill));
  const [draft, setDraft] = useState(original);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState(null);
  const changes = Object.fromEntries(Object.entries(draft).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(original[key])));
  const subtotal = draft.items.reduce((sum, item) => sum + Math.round(Number(item.quantity) * Math.round(Number(item.unitPrice) * 100)), 0);
  const tax = Math.round(subtotal * Number(draft.taxRate) / 100);
  const due = subtotal + tax - Math.round(Number(draft.advancePayment) * 100);
  const money = cents => new Intl.NumberFormat('en-PH', { style: 'currency', currency: draft.currency }).format(cents / 100);

  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element.showModal();
    return () => { element.close(); if (trigger?.isConnected) trigger.focus(); };
  }, []);
  useEffect(() => {
    dialog.current.scrollTop = 0;
    return () => { if (review) URL.revokeObjectURL(review.url); };
  }, [review]);

  function update(values) {
    setError('');
    if (bill.document.featurePricing && values.projectFeatures) {
      values.items = [{ ...original.items[0], unitPrice: featureTotal(values.projectFeatures) }];
    }
    setDraft(current => ({ ...current, ...values }));
  }
  function input(key, label, props = {}) {
    const Tag = props.rows ? 'textarea' : 'input';
    return <label className="grid min-w-0 gap-1.5">{label}
      <Tag className={field} value={draft[key] ?? ''} onChange={event => update({ [key]: event.target.value })} {...props} />
    </label>;
  }
  function changeItem(index, key, value) {
    update({ items: draft.items.map((item, i) => i === index ? { ...item, [key]: value } : item) });
  }
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const body = review?.body || JSON.stringify({ version: bill.editVersion, ...changes });
      const response = await request(`/${bill.id}${review ? '' : '/preview'}`, {
        method: review ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body
      });
      if (review) onSaved(await response.json());
      else setReview({ body, url: URL.createObjectURL(await response.blob()) });
    } catch (failure) {
      setError(failure.message);
    } finally { setBusy(false); }
  }

  return <dialog ref={dialog} aria-labelledby={titleId}
    className="fixed inset-0 m-auto max-h-[92dvh] w-[96vw] max-w-4xl overflow-y-auto rounded-xl bg-white text-slate-900 shadow-2xl backdrop:bg-slate-950/55"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <form onSubmit={submit}>
      <header className="grid gap-2 px-5 pt-5">
        <h2 id={titleId} className="text-xl font-bold">{review ? 'Review Bill' : 'Edit Bill'}</h2>
        <p className="text-sm text-slate-600">{bill.reference}</p>
        {(bill.emailSentAt || bill.emailSentTo) && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          This bill was already sent. Saving updates the bill without sending another email.
        </p>}
        {bill.updatesManualProject && <p className="text-sm text-slate-600">Saving also updates the linked manual project’s title, scope, currency and balance.</p>}
      </header>
      {review ? <section className="grid gap-3 p-5">
        <div className="flex flex-wrap justify-between gap-2 text-sm"><span>Billing month {draft.period}</span>
          <a className="font-semibold underline" href={review.url} target="_blank" rel="noreferrer">Open PDF in new tab</a></div>
        <iframe title="Revised billing statement" src={review.url} className="h-[58dvh] w-full rounded-lg border" />
      </section> : <fieldset disabled={busy} className="grid min-w-0 gap-4 p-5 text-sm font-semibold">
        <section className={section}>
          <h3 className="text-base font-bold">Statement details</h3>
          {input('title', 'Billing title', { required: true, maxLength: bill.updatesManualProject ? 180 : 240 })}
          <div className="grid gap-4 sm:grid-cols-3">
            {input('period', 'Billing month', { type: 'month', required: true, disabled: !bill.canEditPeriod })}
            {input('issuedOn', 'Issue date', { type: 'date', required: true })}
            {input('dueOn', 'Due date', { type: 'date', required: true, min: draft.issuedOn })}
          </div>
        </section>
        <section className={section}>
          <h3 className="text-base font-bold">Bill to</h3>
          <p className="font-normal text-slate-600">These details apply only to this statement. The linked client record stays the same.</p>
          <div className={pair}>
            {input('clientName', 'Client name', { required: true, maxLength: 180 })}
            {input('clientCompany', 'Company', { maxLength: 180 })}
          </div>
          {input('clientEmail', 'Billing email', { type: 'email', maxLength: 180 })}
          {input('clientAddress', 'Billing address', { rows: 2, maxLength: 1000 })}
        </section>
        <DevelopmentEditor scopeOnly document={{ items: [], projectFeatures: draft.projectFeatures }}
          onChange={update} fieldClass={field} buttonClass={button} />
        <section className={section}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-bold">{bill.document.featurePricing ? 'Feature prices' : 'Line items'}</h3>
            <label>Currency <select disabled={!bill.canEditCurrency} value={draft.currency} className="rounded-lg border p-2"
              onChange={event => update({ currency: event.target.value, paymentInstructions: event.target.value === original.currency ? original.paymentInstructions : '' })}>
              {(bill.updatesManualProject ? ['PHP','USD'] : ['PHP','USD','EUR','GBP','AUD','CAD','SGD']).map(code => <option key={code}>{code}</option>)}
            </select></label>
          </div>
          {!bill.canEditAmount && <p className="font-normal text-slate-600">This bill uses the linked agreement’s pricing and billing month.</p>}
          {bill.document.featurePricing ? <BillingFeaturePrices features={draft.projectFeatures} currency={draft.currency}
            onChange={update} fieldClass={field} disabled={!bill.canEditAmount} /> : draft.items.map((item, index) => <div key={index} className="grid grid-cols-2 items-end gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-[1fr_6rem_9rem_auto]">
            <label className="col-span-2 grid min-w-0 gap-2 sm:col-span-1">Description {index + 1}
              <textarea className={field} rows={2} required maxLength={1000} value={item.description} onChange={e => changeItem(index, 'description', e.target.value)} /></label>
            <label className="grid min-w-0 gap-2">Quantity
              <input className={field} type="number" required min="0.000001" step="any" max="1000000" value={item.quantity}
                disabled={!bill.canEditAmount} onChange={e => changeItem(index, 'quantity', e.target.value)} /></label>
            <label className="grid min-w-0 gap-2">Unit price
              <input className={field} type="number" required min="0" step="0.01" max="100000000" value={item.unitPrice}
                disabled={!bill.canEditAmount} onChange={e => changeItem(index, 'unitPrice', e.target.value)} /></label>
            {bill.canEditAmount && <button type="button" aria-label={`Remove item ${index + 1}`} disabled={draft.items.length === 1} className={button}
              onClick={() => update({ items: draft.items.filter((_, i) => i !== index) })}>Remove</button>}
          </div>)}
          {!bill.document.featurePricing && bill.canEditAmount && <button type="button" className={button + ' justify-self-start'} disabled={draft.items.length >= 50}
            onClick={() => update({ items: [...draft.items, { description: '', quantity: '1', unitPrice: '' }] })}>Add item</button>}
          <div className={pair}>
            <label className="grid gap-2">Tax treatment<select className={field} disabled={!bill.canEditAmount} value={draft.taxTreatment}
              onChange={e => update({ taxTreatment: e.target.value, taxRate: '0' })}>
              <option value="non_vat">Non-VAT</option><option value="vat">VAT</option></select></label>
            {draft.taxTreatment === 'vat' && input('taxRate', 'VAT rate (%)', { type: 'number', min: 0, max: 100, step: '0.01', required: true, disabled: !bill.canEditAmount })}
            {input('advancePayment', 'Advance payment / deduction', { type: 'number', min: 0, step: '0.01', required: true, disabled: !bill.canEditAmount })}
          </div>
          {input('deductionNote', 'Deduction details', { rows: 2, maxLength: 500 })}
          <div className="flex flex-wrap justify-end gap-5 text-slate-600"><span>Subtotal {money(subtotal)}</span><span>VAT {money(tax)}</span></div>
        </section>
        <section className={section}>
          {input('notes', 'Notes', { rows: 3, maxLength: 5000 })}
          {input('paymentInstructions', 'Payment instructions', { rows: 5, maxLength: 5000, placeholder: 'Leave blank to use the default instructions for this currency.' })}
        </section>
      </fieldset>}
      <footer className="sticky bottom-0 grid gap-3 border-t bg-white p-4">
        {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <strong className="mr-auto">Amount due {money(due)}</strong>
          <button type="button" className={button} disabled={busy} onClick={onClose}>Cancel</button>
          {review && <button type="button" className={button} disabled={busy} onClick={() => { setReview(null); setError(''); }}>Back to edit</button>}
          <button type="submit" className={primary} disabled={busy || !Object.keys(changes).length}>
            {review ? busy ? 'Saving…' : 'Save Changes' : busy ? 'Preparing…' : 'Review Bill'}
          </button>
        </div>
      </footer>
    </form>
  </dialog>;
}
