import { useEffect, useRef, useState } from 'react';
import useBillingReminders from '../hooks/useBillingReminders';
import BillingDueBadge from './BillingDueBadge';
import BillingPanel from './BillingPanel';

export default function BillingPaymentReminders({ token }) {
  const { count, statements } = useBillingReminders(token);
  const [reviewStatement, setReviewStatement] = useState(null);
  const dialog = useRef(null);
  const trigger = useRef(null);

  useEffect(() => {
    if (!reviewStatement) return undefined;
    const element = dialog.current;
    const button = trigger.current;
    element.showModal();
    return () => {
      element.close();
      if (button?.isConnected) button.focus({ preventScroll: true });
    };
  }, [reviewStatement]);

  return <>
    {count > 0 && <details className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4" open>
      <summary className="cursor-pointer font-bold text-red-800">Bills to check for payment<BillingDueBadge count={count} /></summary>
      <p className="mt-2 text-sm text-slate-600">Due today or overdue. Verify payment, then mark the statement as paid.</p>
      <ul className="mt-3 grid max-h-72 gap-2 overflow-auto">{statements.map(bill => {
        const { clientName, title, dueOn, currency, total, amountDue } = bill.document;
        const amount = amountDue ?? total;
        return <li key={bill.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-3 text-sm">
          <div>
            <strong>{clientName}</strong>
            {title && <p>{title}</p>}
            <p>{bill.reference} · Due {dueOn}{amount != null && <> · {new Intl.NumberFormat('en-PH', { style: 'currency', currency: currency || 'PHP' }).format(amount)} due</>}</p>
          </div>
          <button type="button" className="font-bold text-[#514568] underline" onClick={event => {
            trigger.current = event.currentTarget;
            setReviewStatement(bill);
          }}>Review Billing</button>
        </li>;
      })}</ul>
    </details>}
    {reviewStatement && <dialog ref={dialog} aria-labelledby="billing-review-title"
      className="fixed inset-0 m-auto max-h-[90dvh] w-[94vw] max-w-5xl overflow-auto rounded-xl border border-slate-200 bg-white p-4 shadow-xl backdrop:bg-slate-950/60 sm:p-6"
      onCancel={event => { event.preventDefault(); setReviewStatement(null); }}>
      <header className="mb-4 flex items-center justify-between gap-3">
        <h2 id="billing-review-title" className="text-xl font-bold">Review Billing</h2>
        <button type="button" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold text-[#514568]" onClick={() => setReviewStatement(null)}>Close</button>
      </header>
      <BillingPanel token={token} reviewStatement={reviewStatement} />
    </dialog>}
  </>;
}
