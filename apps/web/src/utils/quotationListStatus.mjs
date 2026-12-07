export const quotationTypes = {
  project: 'Custom Development',
  solutions: 'Subscription-Based Solutions',
  subscription: 'Custom Subscription Systems',
  hybrid: 'Hybrid Solutions'
};

export function quotationTypeKey(document) {
  const type = document.quoteType || 'project';
  return ['pos', 'sync_court'].includes(type) ? 'solutions' : type;
}

export const quotationStatuses = { all: 'All Statuses', draft: 'Draft', shared: 'Shared', accepted: 'Accepted', requote: 'Requote requested', changed: 'Changed since response', expired: 'Expired' };
export function quotationListStatus(row, now = Date.now()) {
  if (row.clientResponse?.current) {
    if (row.clientResponse.action === 'accept') return { key: 'accepted', label: quotationStatuses.accepted };
    if (row.clientResponse.action === 'requote') return { key: 'requote', label: quotationStatuses.requote };
  }
  if (row.clientResponse) return { key: 'changed', label: quotationStatuses.changed };
  if (row.expiresAt && now >= Date.parse(row.expiresAt)) return { key: 'expired', label: quotationStatuses.expired };
  const key = row.sharePath ? 'shared' : 'draft';
  return { key, label: quotationStatuses[key] };
}
