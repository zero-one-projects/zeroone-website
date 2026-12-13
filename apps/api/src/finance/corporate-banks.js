const D = require('./db');
const labels = { PHP: 'AUB Peso Account', USD: 'Dollar Savings Account' };
async function migrate() {
 await D.run(`CREATE TABLE IF NOT EXISTS finance_corporate_banks (currency CHAR(3) PRIMARY KEY,account_id CHAR(36) NOT NULL UNIQUE,FOREIGN KEY(account_id) REFERENCES finance_accounts(id)) ENGINE=InnoDB`);
 // Bind existing, unambiguous corporate accounts; never create balances or move history.
 const accounts = await D.rows("SELECT * FROM finance_accounts WHERE kind='bank' AND is_active=1");
 for (const currency of ['PHP', 'USD']) {
  const matches = accounts.filter(a => a.currency === currency && !/personal|hellomoney/i.test(a.name) && (currency === 'PHP' ? /^aub(?:\s|—|-|$)/i.test(a.name) : /^dollar savings(?:\s|—|-|$)/i.test(a.name)));
  if (matches.length === 1) await D.run('INSERT IGNORE INTO finance_corporate_banks(currency,account_id) VALUES (:currency,:id)', { currency, id: matches[0].id });
 }
}
async function destinations(tx) {
 return D.rows("SELECT b.currency,b.account_id,a.name,a.ledger_code FROM finance_corporate_banks b JOIN finance_accounts a ON a.id=b.account_id WHERE a.kind='bank' AND a.is_active=1 AND a.currency=b.currency", {}, tx);
}
async function projectBank(currency, accountId, tx) {
 if (accountId == null || accountId === '') return null;
 if (typeof accountId !== 'string' || !await D.one("SELECT id FROM finance_accounts WHERE id=:id AND currency=:currency AND kind='bank' AND is_active=1", { id: accountId, currency }, tx)) {
  D.fail(`Choose an active ${currency} bank account.`);
 }
 return accountId;
}
async function receiving(currency, selected, tx, required = true, projectId = null) {
 if (projectId) {
  const project = await D.one('SELECT configuration FROM finance_projects WHERE id=:id AND currency=:currency', { id: projectId, currency }, tx);
  const accountId = D.json(project?.configuration)?.receivingAccountId;
  if (accountId) {
   if (selected && selected !== accountId) D.fail('Use the receiving bank saved on this project.');
   return projectBank(currency, accountId, tx);
  }
 }
 const bank = (await destinations(tx)).find(b => b.currency === currency);
 if (!bank) {
  if (!selected) D.fail(`Select a ${currency} receiving bank account. Add one in Money Flow & Reports if needed.`);
  return required ? projectBank(currency, selected, tx) : selected;
 }
 if (selected && selected !== bank.account_id) D.fail(`${currency} client payments must be received in ${labels[currency]}.`);
 return bank.account_id;
}
async function configure(actor, currency, accountId) {
 require('./entry-controls').financeActor(actor);
 D.currency(currency);
 return D.sequelize.transaction(async tx => {
  const account = await D.one("SELECT * FROM finance_accounts WHERE id=:id AND currency=:currency AND kind='bank' AND is_active=1 FOR UPDATE", { id: accountId, currency }, tx);
  if (!account) D.fail('Choose an active corporate bank in the same currency.');
  const before = await D.one('SELECT * FROM finance_corporate_banks WHERE currency=:currency', { currency }, tx);
  await D.run('INSERT INTO finance_corporate_banks(currency,account_id) VALUES (:currency,:id) ON DUPLICATE KEY UPDATE account_id=:id', { currency, id: accountId }, tx);
  await D.audit(actor, 'bank.destination', 'account', accountId, before, { currency, accountId }, 'Set the corporate receiving bank; no balance or historical transaction changed.', tx);
  return { currency, accountId };
 });
}
module.exports = { labels, migrate, destinations, receiving, projectBank, configure };
