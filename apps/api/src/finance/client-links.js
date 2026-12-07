const D = require('./db');

async function migrate() {
  await D.run(`CREATE TABLE IF NOT EXISTS finance_client_links (
    source_kind VARCHAR(24) NOT NULL, source_id CHAR(36) NOT NULL,
    client_id VARCHAR(64) NOT NULL, actor_id INT UNSIGNED NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY(source_kind,source_id), INDEX client_history(client_id),
    FOREIGN KEY(client_id) REFERENCES clients(id), FOREIGN KEY(actor_id) REFERENCES users(id)
  ) ENGINE=InnoDB`);
}

async function link(actor, clientId, kind, sourceId, transaction) {
  if (!actor?.is_active || actor.owner_key !== 'alriza') D.fail('Finance access is restricted to Alriza.', 403);
  const tables = { expense: 'finance_expenses', payment: 'finance_payments', movement: 'finance_movements' };
  if (!tables[kind] || !await D.one(`SELECT id FROM ${tables[kind]} WHERE id=:id`, { id: sourceId }, transaction)) D.fail('Finance source not found.', 404);
  const previous = await D.one('SELECT client_id FROM finance_client_links WHERE source_kind=:kind AND source_id=:id', { kind, id: sourceId }, transaction);
  if (previous) {
    if (previous.client_id !== clientId) D.fail('Finance source is already linked to another client.', 409);
    return;
  }
  await D.run('INSERT INTO finance_client_links (source_kind,source_id,client_id,actor_id) VALUES (:kind,:id,:client,:actor)', { kind, id: sourceId, client: clientId, actor: actor.id }, transaction);
  await D.audit(actor, 'link_client', kind, sourceId, null, { clientId }, 'Connect existing historical Finance entry to its registered client; no monetary changes.', transaction);
}

async function summary(actor, clientId, bills, projects = []) {
  // Client Records is also available to Sales; full Finance history remains private.
  if (!actor?.is_active || actor.owner_key !== 'alriza') return null;
  const params = { client: clientId };
  const historicalReceipts = await D.rows(`SELECT b.id,COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(b.payment_details,'$.paymentDate')),'null'),c.confirmed_on) date,c.currency,
    c.amount+COALESCE((SELECT SUM(r.amount) FROM finance_billing_receipt_adjustments r WHERE r.confirmation_id=c.id),0) amount,
    JSON_UNQUOTE(JSON_EXTRACT(b.document,'$.title')) description,CONCAT('Bill #',b.id) reference
    FROM billing_statements b JOIN finance_billing_confirmations c ON c.billing_id=b.id
    WHERE b.client_id=:client HAVING amount>0 ORDER BY date,b.id`, params);
  const projectReceipts = projects.flatMap(project => project.receipts.map(receipt => ({
    id: receipt.key, date: receipt.date, currency: receipt.currency, amount: receipt.amount,
    description: project.title, reference: receipt.billingId ? `Bill #${receipt.billingId} · ${receipt.reference}` : receipt.reference,
    billingId: receipt.billingId
  })));
  const projectBillIds = new Set(projectReceipts.map(receipt => receipt.billingId));
  const receipts = [...projectReceipts, ...historicalReceipts.filter(row => !projectBillIds.has(row.id))]
    .sort((a, b) => D.day(b.date).localeCompare(D.day(a.date)));
  const expenses = await D.rows(`SELECT e.id,e.expense_date date,e.category,e.description,e.amount,e.currency,e.status,e.external_reference reference,
    COALESCE((SELECT SUM(p.amount) FROM finance_effective_payments p WHERE p.expense_id=e.id),0) paid
    FROM finance_client_links l JOIN finance_expenses e ON e.id=l.source_id
    WHERE l.source_kind='expense' AND l.client_id=:client AND e.status<>'cancelled' ORDER BY e.expense_date,e.external_reference`, params);
  const payouts = await D.rows(`SELECT p.id,p.payment_date date,p.reference,p.amount,p.currency,p.kind,u.name recipient,a.name account
    FROM finance_client_links l JOIN finance_effective_payments p ON p.id=l.source_id
    LEFT JOIN users u ON u.id=p.beneficiary_id JOIN finance_accounts a ON a.id=p.account_id
    WHERE l.source_kind='payment' AND l.client_id=:client AND p.expense_id IS NULL AND p.amount<>0 ORDER BY p.payment_date,p.reference`, params);
  const transfers = await D.rows(`SELECT m.id,m.transaction_date date,m.reference,m.amount,m.currency,m.description,a.name account
    FROM finance_client_links l JOIN finance_movements m ON m.id=l.source_id JOIN finance_accounts a ON a.id=m.account_id
    WHERE l.source_kind='movement' AND l.client_id=:client AND m.kind='transfer' ORDER BY m.transaction_date,m.id`, params);
  const allocations = require('./historical-reconciliation').historicalAllocations(bills, { from: '0000-01-01', to: '9999-12-31', client: clientId });
  const reservations = bills.flatMap(bill => (D.json(bill.document)?.financeReconciliation?.reservations || []).filter(r => r.status === 'reserved'));
  if (!receipts.length && !expenses.length && !payouts.length && !allocations.length && !transfers.length) return null;
  return { receipts, expenses, payouts, transfers, allocations, reservations };
}
module.exports = { migrate, link, summary };
