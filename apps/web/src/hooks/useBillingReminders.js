import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';

export default function useBillingReminders(token, enabled = true) {
  const [reminders, setReminders] = useState({ count: 0, statements: [] });
  useEffect(() => {
    if (!token || !enabled) return undefined;
    const controller = new AbortController();
    let timer;
    let running = false;
    async function refresh() {
      if (running || controller.signal.aborted) return;
      clearTimeout(timer); running = true;
      try {
        const response = await fetch(`${getApiBaseUrl()}/api/admin/billing/payment-reminders`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controller.signal });
        const payload = await response.json();
        if (response.ok && Number.isInteger(payload.count) && Array.isArray(payload.statements) && !controller.signal.aborted) setReminders(payload);
      } catch { /* Retry on the next refresh. */ }
      finally { running = false; if (!controller.signal.aborted) timer = setTimeout(refresh, 30000); }
    }
    refresh();
    window.addEventListener('billing-payment-updated', refresh);
    window.addEventListener('focus', refresh);
    return () => { controller.abort(); clearTimeout(timer); window.removeEventListener('billing-payment-updated', refresh); window.removeEventListener('focus', refresh); };
  }, [token, enabled]);
  return reminders;
}
