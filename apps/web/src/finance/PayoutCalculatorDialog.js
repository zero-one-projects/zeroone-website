import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export default function PayoutCalculatorDialog({ children, onClose, title = 'Calculate Payout', label = 'Calculate project payout', closeLabel = 'Close payout calculator', compact = false }) {
 const dialog = useRef(null);
 useEffect(() => {
  const previous = document.activeElement;
  const overflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  dialog.current.focus();
  return () => { document.body.style.overflow = overflow; previous?.focus(); };
 }, []);
 return createPortal(<div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4" onKeyDown={event => {
  if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
  if (event.key === 'Tab') {
   const controls = Array.from(dialog.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]')).filter(el => !el.closest('fieldset:disabled'));
   const first = controls[0], last = controls[controls.length - 1];
   if (!first) event.preventDefault();
   else if (event.shiftKey && [first, dialog.current].includes(document.activeElement)) { event.preventDefault(); last.focus(); }
   else if (!event.shiftKey && [last, dialog.current].includes(document.activeElement)) { event.preventDefault(); first.focus(); }
  }
 }}><section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} className={`finance-workspace max-h-[90vh] w-full overflow-y-auto rounded-xl bg-white shadow-2xl ${compact ? 'payout-calculator' : 'admin-finance-dialog max-w-4xl p-6'}`}><div className={`flex items-center justify-between gap-4 ${compact ? 'payout-calculator-header' : 'mb-4'}`}><h2 className="text-xl font-bold">{title}</h2><button type="button" className="finance-secondary" aria-label={closeLabel} onClick={onClose}>Close</button></div>{children}</section></div>, document.body);
}
