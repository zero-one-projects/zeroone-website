import { useEffect, useRef, useState } from 'react';
const field = 'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal';
export default function BillingPaymentDialog({ bill, busy, onCancel, onConfirm }) {
  const dialog = useRef(null);
  const [value, setValue] = useState({ paymentMode: '', paymentDate: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }), reference: '', bankName: '', channel: '', notes: '' });
  const [confirmed, setConfirmed] = useState(false);
  const [hasFee, setHasFee] = useState(false);
  const grossCents = Math.round(Number(bill.document.amountDue ?? bill.document.total) * 100);
  const feeCents = hasFee && value.paymentMode === 'bank' ? Math.round(Number(value.processingFee || 0) * 100) : 0;
  const validFee = !hasFee || value.paymentMode !== 'bank' || (/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(value.processingFee || '') && feeCents > 0 && feeCents < grossCents && value.feeProvider?.trim());
  const money = cents => new Intl.NumberFormat('en-PH', { style: 'currency', currency: bill.document.currency || 'PHP' }).format(cents / 100);
  useEffect(() => { const element = dialog.current, focus = document.activeElement; element.showModal(); return () => { element.close(); focus?.isConnected && focus.focus(); }; }, []);
  const update = event => setValue(current => ({ ...current, [event.target.name]: event.target.value }));
  return <dialog ref={dialog} aria-labelledby="billing-payment-title" className="fixed inset-0 m-auto max-h-[90dvh] w-[94vw] max-w-lg overflow-auto rounded-xl border border-slate-200 bg-white p-6 text-slate-950 shadow-xl backdrop:bg-slate-950/60" onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}>
    <form onSubmit={event => { event.preventDefault(); if (!busy && confirmed && validFee) { const { processingFee, feeProvider, ...details } = value; onConfirm({ ...details, ...(hasFee && value.paymentMode === 'bank' ? { processingFee, feeProvider } : {}) }); } }}>
      <h2 id="billing-payment-title" className="text-xl font-bold">{bill.paidAt ? 'Add payment details' : 'Mark billing statement as paid'}</h2>
      <p className="mt-2 text-sm text-slate-600">{bill.reference} · {new Intl.NumberFormat('en-PH', { style: 'currency', currency: bill.document.currency || 'PHP' }).format(bill.document.amountDue ?? bill.document.total)}. Payment details are saved in Client Records and Finance.</p>
      <fieldset disabled={busy} className="mt-5 grid gap-4">
        <label className="grid gap-2 text-sm font-bold">Payment mode<select className={field} required name="paymentMode" value={value.paymentMode} onChange={update}><option value="">Select payment mode</option><option value="cash">Cash</option><option value="bank">Bank</option></select></label>
        <label className="grid gap-2 text-sm font-bold">Payment date<input className={field} type="date" required name="paymentDate" max={new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })} value={value.paymentDate} onChange={update} /></label>
        <label className="grid gap-2 text-sm font-bold">Payment reference<input className={field} required maxLength={180} name="reference" value={value.reference} onChange={update} placeholder={value.paymentMode === 'cash' ? 'Receipt or cash payment reference' : 'Bank transaction reference'} /></label>
        {value.paymentMode === 'bank' && <><label className="grid gap-2 text-sm font-bold">Receiving bank (optional)<input className={field} name="bankName" maxLength={180} value={value.bankName} onChange={update} /></label><label className="grid gap-2 text-sm font-bold">Payment channel (optional)<input className={field} name="channel" maxLength={80} value={value.channel} onChange={update} placeholder="e.g. InstaPay" /></label></>}
        {value.paymentMode === 'bank' && <>
          <label className="flex gap-3 text-sm"><input type="checkbox" checked={hasFee} onChange={event => setHasFee(event.target.checked)} />A payment processor deducted a fee</label>
          {hasFee && <>
            <label className="grid gap-2 text-sm font-bold">Payment processor<input className={field} required name="feeProvider" maxLength={120} value={value.feeProvider || ''} onChange={update} placeholder="e.g. HitPay" /></label>
            <label className="grid gap-2 text-sm font-bold">Processing fee / deduction<input className={field} required type="number" min="0.01" max={(grossCents - 1) / 100} step="0.01" name="processingFee" value={value.processingFee || ''} onChange={update} /></label>
            <label className="grid gap-2 text-sm font-bold">Net amount received<input className={field} required type="number" min="0.01" max={(grossCents - 1) / 100} step="0.01" value={hasFee && value.processingFee ? ((grossCents - feeCents) / 100).toFixed(2) : ''} onChange={event => setValue(current => ({ ...current, processingFee: event.target.value === '' ? '' : ((grossCents - Math.round(Number(event.target.value) * 100)) / 100).toFixed(2) }))} /><span className="text-xs font-normal text-slate-600">Enter either the fee or the net deposit; the other amount is calculated.</span></label>
            <div className="rounded-lg bg-slate-50 p-3 text-sm"><p>Client payment: <strong>{money(grossCents)}</strong></p><p>Processing fee: <strong>{money(feeCents)}</strong></p><p>Net received: <strong>{money(grossCents - feeCents)}</strong></p><p className="mt-2 text-slate-600">The client is marked paid in full. Finance records the fee separately from the bank deposit.</p></div>
          </>}
        </>}
        <label className="grid gap-2 text-sm font-bold">Payment notes (optional)<textarea className={field} rows={3} name="notes" maxLength={2000} value={value.notes} onChange={update} /></label>
        <label className="flex gap-3 text-sm"><input type="checkbox" required checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />I confirm this payment has been received and verified.</label>
      </fieldset>
      <div className="mt-5 flex justify-end gap-3"><button type="button" className="rounded-lg border px-4 py-2.5 text-sm font-bold" disabled={busy} onClick={onCancel}>Cancel</button><button type="submit" className="admin-brand-surface rounded-lg px-4 py-2.5 text-sm font-bold disabled:opacity-40" disabled={busy || !confirmed || !validFee || !value.paymentMode || !value.reference.trim() || !value.paymentDate}>{busy ? 'Saving…' : 'Confirm Payment Received'}</button></div>
    </form>
  </dialog>;
}
