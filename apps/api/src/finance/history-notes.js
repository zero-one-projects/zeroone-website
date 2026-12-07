const D = require('./db');
const { financeActor } = require('./entry-controls');
const { entry } = require('../utils/record-activity');
const kind = 'finance_history';

async function historyId(currency, scope, accountId) {
  D.currency(currency);
  if (scope === 'company-expenses') return `company-expenses:${currency}`;
  if (scope !== 'bank') D.fail('Choose a finance history.', 404);
  const account = (await require('./corporate-banks').destinations()).find(bank => bank.currency === currency);
  if (!account || account.account_id !== accountId) D.fail('The corporate bank changed. Refresh the report before posting a note.', 409);
  return `bank:${currency}:${accountId}`;
}

async function save(actor, currency, scope, input) {
  financeActor(actor);
  const id = await historyId(currency, scope, input.accountId);
  const note = D.text(input.note, 'work note', 2000);
  await D.audit(actor, 'finance.history.work_note', kind, id, null, { note }, 'Finance history work note posted');
}

async function list(destinations) {
  const keys = ['company-expenses:PHP', 'company-expenses:USD',
    ...destinations.map(({currency, account_id}) => `bank:${currency}:${account_id}`)];
  const notes = await D.rows(`SELECT a.id, a.entity_id, a.action, a.created_at changedAt, u.name changedBy, a.after_value
    FROM finance_audits a JOIN users u ON u.id=a.actor_id
    WHERE a.entity_kind=:kind AND a.entity_id IN (:keys) AND a.action='finance.history.work_note'
    ORDER BY a.id DESC`, {kind, keys});
  const byHistory = Object.fromEntries(keys.map(key => [key, []]));
  for (const row of notes) {
    byHistory[row.entity_id].push(entry({ ...row, id: `note:${row.id}`, after: D.json(row.after_value) }));
  }
  return byHistory;
}

module.exports = { list, save };
