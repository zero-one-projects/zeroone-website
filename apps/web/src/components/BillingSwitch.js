export default function BillingSwitch({ label, checked, disabled, onClick, status }) {
  return <div className="flex items-center gap-3">
    <button type="button" role="switch" aria-label={label} aria-checked={checked} disabled={disabled} onClick={onClick}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:opacity-50 ${checked ? 'bg-emerald-600' : 'bg-slate-300'}`}>
      <span aria-hidden="true" className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
    </button>
    <span className="text-xs font-semibold text-slate-600">{status || (checked ? 'On' : 'Off')}</span>
  </div>;
}
