import BillingDeletionRemarks from './BillingDeletionRemarks';
import { useCallback } from 'react';
import { ActivityFeed, HistorySection } from './ActivityFeed';

const fieldLabels = {
  clientName: 'Client / company name',
  clientEmail: 'Email',
  contactPerson: 'Contact person',
  clientAddress: 'Address'
};
export default function ClientDetailsHistory({ clientId, request, token, revision }) {
  const loadPage = useCallback(async (page, signal) => {
    const response = await request(`clients/${clientId}/details/history?page=${page}`, { signal });
    const data = await response.json();
    const entries = data.entries.map(entry => !entry.changes ? entry : {
      ...entry, changes: entry.changes.map(change => ({ ...change, label: change.label || fieldLabels[change.field] }))
    });
    return { ...data, entries };
  }, [clientId, request]);
  function saveNote(note) {
    return request(`clients/${clientId}/details/notes`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note })
    });
  }
  return <HistorySection title="Client details history">
    {open => <ActivityFeed active={open} revision={revision} loadPage={loadPage} saveNote={saveNote}
      activityLabel="Client activity" emptyText="No client activity yet."
      renderContent={entry => Array.isArray(entry.remarks) && <BillingDeletionRemarks entry={entry} request={request} />}
      token={token} visibilityText="Visible to staff with Client Records access." />}
  </HistorySection>;
}
