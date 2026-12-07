import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
export default function CustomSubscriptionSystem({ token, value, onChange, className = "sm:col-span-2" }) {
  const [systems, setSystems] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${getApiBaseUrl()}/api/admin/subscription-systems`, { signal: controller.signal, headers: { Authorization: `Bearer ${token}` } })
      .then(async response => { const payload = await response.json(); if (!response.ok) throw new Error(payload.message || 'Unable to load subscription solutions.'); return payload; })
      .then(payload => { if (!controller.signal.aborted) setSystems((payload.systems || []).filter(system => system.category === 'custom')); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [token]);
  return <div className={`grid min-w-0 gap-2 ${className}`}><label className="grid gap-2 text-sm font-bold">Custom subscription solution<select className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal" value={value || ''} onChange={event => onChange(event.target.value)}><option value="">Client-specific system (not linked to catalog)</option>{systems.map(system => <option key={system.id} value={system.id}>{system.name}{system.showInBilling ? '' : ' — Billing handled in system'}</option>)}</select></label><p className="text-xs text-slate-500">Link the system to apply its Appear in Billing setting from Master Data.</p>{error && <p role="alert" className="text-xs text-rose-700">{error}</p>}</div>;
}
