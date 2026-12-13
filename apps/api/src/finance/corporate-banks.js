const D = require('./db');
const labels = { PHP: 'AUB Peso Account', USD: 'Dollar Savings Account' };
function candidates(accounts, currency) {
 const inCurrency = accounts.filter(account => account.currency === currency && !/personal|hellomoney/i.test(account.name));
 const officialNames = currency === 'PHP' ? ['aub peso account', 'business aub', 'aub business'] : ['dollar savings account', 'aub dollar savings account'];
 const exact = inCurrency.filter(account => officialNames.includes(account.name.trim().toLowerCase()));
 if (exact.length) return exact;
 return inCurrency.filter(account => currency === 'PHP' ? /^aub(?:\s|—|-|$)/i.test(account.name) : /\b(?:dollar|usd)\s+savings\b|^aub[\s-]+(?:usd|dollar)\b/i.test(account.name));
}

async function migrate() {
 await D.run(`CREATE TABLE IF NOT EXISTS finance_corporate_banks (currency CHAR(3) PRIMARY KEY,account_id CHAR(36) NOT NULL UNIQUE,FOREIGN KEY(account_id) REFERENCES finance_accounts(id)) ENGINE=InnoDB`);
 // Legacy Finance migrations also bind an existing unambiguous corporate bank.
 const accounts = await D.rows("SELECT * FROM finance_accounts WHERE kind='bank' AND is_active=1");
 for (const currency of Object.keys(labels)) {
  const matches = accounts.filter(a => a.currency === currency && !/personal|hellomoney/i.test(a.name) && (currency === 'PHP' ? /^aub(?:\s|—|-|$)/i.test(a.name) : /^dollar savings(?:\s|—|-|$)/i.test(a.name)));
  if (matches.length === 1) await D.run('INSERT IGNORE INTO finance_corporate_banks(currency,account_id) VALUES (:currency,:id)', { currency, id: matches[0].id });
 }
}

async function ensureDefaults() {
 return D.sequelize.transaction({ isolationLevel: 'READ COMMITTED', logging: false }, async tx => {
  await D.one("SELECT code FROM finance_chart_accounts WHERE code='1010' FOR UPDATE", {}, tx);
  for (const [currency, name] of Object.entries(labels)) {
   const route = await D.one('SELECT account_id FROM finance_corporate_banks WHERE currency=:currency FOR UPDATE', { currency }, tx);
   const accounts = await D.rows("SELECT id,name,currency,is_active FROM finance_accounts WHERE kind='bank' AND currency=:currency", { currency }, tx);
   if (accounts.some(account => account.id === route?.account_id && account.is_active)) continue;

   const matches = candidates(accounts.filter(account => account.is_active), currency);
   if (matches.length > 1) D.fail(`Choose the existing ${currency} corporate bank in Money Flow & Reports to resolve multiple matches.`, 409);
   if (!matches.length && candidates(accounts, currency).length) D.fail(`Recheck the inactive ${currency} corporate bank in Money Flow & Reports.`, 409);

   const accountId = matches[0]?.id || D.id();
   if (!matches.length) {
    await D.run("INSERT INTO finance_accounts (id,name,kind,currency,ledger_code) VALUES (:id,:name,'bank',:currency,'1010')", { id: accountId, name, currency }, tx);
   }
   await D.run('INSERT INTO finance_corporate_banks(currency,account_id) VALUES (:currency,:id) ON DUPLICATE KEY UPDATE account_id=:id', { currency, id: accountId }, tx);
  }
  return destinations(tx);
 });
}

async function destinations(tx) {
 return D.rows("SELECT b.currency,b.account_id,a.name,a.ledger_code FROM finance_corporate_banks b JOIN finance_accounts a ON a.id=b.account_id WHERE a.kind='bank' AND a.is_active=1 AND a.currency=b.currency", {}, tx);
}
async function receiving(currency, selected, tx, required = true) {
 const bank = (await destinations(tx)).find(b => b.currency === currency);
 if (!bank) {
  if (!selected) D.fail(`Select a ${currency} receiving bank account. Add one in Money Flow & Reports if needed.`);
  if (required && (typeof selected !== 'string' || !await D.one("SELECT id FROM finance_accounts WHERE id=:id AND currency=:currency AND kind='bank' AND is_active=1", { id: selected, currency }, tx))) {
   D.fail(`Choose an active ${currency} bank account.`);
  }
  return selected;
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
module.exports = { labels, migrate, ensureDefaults, destinations, receiving, configure };
