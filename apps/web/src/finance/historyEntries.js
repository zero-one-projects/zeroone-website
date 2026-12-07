import { money } from './WorkflowFields';

const title = value => String(value || '').replace(/[._]/g, ' ').replace(/\b[a-z]/g, char => char.toUpperCase());
const display = value => value == null ? '' : typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value);
const snapshot = value => {
  if (typeof value !== 'string') return value || {};
  try { return JSON.parse(value) || {}; } catch { return { value }; }
};

export function auditEntry(row) {
  const before = snapshot(row.before_value);
  const after = snapshot(row.after_value);
  const changes = Object.keys({ ...before, ...after }).flatMap(field => {
    const previous = display(before[field]), current = display(after[field]);
    return previous === current ? [] : [{ field, label: title(field.replace(/([a-z])([A-Z])/g, '$1 $2')), before: previous, after: current }];
  });
  return { id: 'audit-' + row.id, type: 'field_changes', label: title(row.action) || 'Field changes',
    changedAt: row.created_at, changedBy: row.actor || (row.actor_id ? 'User #' + row.actor_id : undefined), changes, reason: row.reason };
}

export function transactionEntry(row, label, currency) {
  return { id: 'transaction-' + row.id, label, changedAt: row.created_at || row.transaction_date || row.payment_date || row.date,
    changedBy: row.actor || row.changedBy, details: [
      { label: 'Description', value: row.description },
      { label: 'Reference', value: row.reference },
      { label: 'Amount', value: row.amount == null ? null : money(row.amount, row.currency || currency || 'PHP') },
      { label: 'Transaction date', value: row.transaction_date || row.payment_date || row.date },
      { label: 'Account', value: row.account },
      { label: 'Recipient', value: row.recipient || row.obligation }
    ].filter(detail => detail.value != null && detail.value !== '') };
}
