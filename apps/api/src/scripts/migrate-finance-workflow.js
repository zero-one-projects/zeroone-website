require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
const D = require('../finance/db'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
async function snapshot() {
  const result = {};
  for (const table of ['billing_statements', 'quotation_payments', 'finance_invoice_payments', 'finance_movements', 'finance_payments', 'finance_distributions', 'finance_expenses', 'finance_journals']) {
    const rows = await D.rows(`SELECT * FROM ${table} ORDER BY id`);
    result[table] = { count: rows.length, sha256: crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex') };
  }
  result.accountBalances = await D.rows('SELECT account_id,currency,SUM(amount) balance FROM finance_movements GROUP BY account_id,currency ORDER BY account_id,currency');
  return result;
}
async function main() {
  const before = await snapshot(), folder = path.resolve(__dirname, '../../backups');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = path.join(folder, `finance-workflow-${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify({ database: D.sequelize.config.database, capturedAt: new Date().toISOString(), before }, null, 2), { mode: 0o600 });
  await require('../utils/client-directory-schema').migrate();
  await require('../finance/workflow-schema').migrate();
  const actor = await require('../finance/policy').ownerFor(1);
  require('../finance/entry-controls').financeActor(actor);
  await require('../finance/workflow-projects').sync(actor);
  const after = await snapshot(); require('node:assert/strict').deepEqual(after, before);
  await require('../finance/schema').migrateExpenseReview();
  console.log('Finance workflow schema and project links ready. Original bills, payments, expenses, distributions, journals and bank/cash totals are unchanged.');
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => D.sequelize.close());
module.exports = { main, snapshot };
