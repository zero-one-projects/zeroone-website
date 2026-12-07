const D = require('../finance/db');
const definition = `id CHAR(36) PRIMARY KEY, billing_id INT UNSIGNED NOT NULL UNIQUE, amount DECIMAL(14,2) NOT NULL, currency CHAR(3) NOT NULL, confirmed_on DATE NOT NULL, actor_id INT UNSIGNED, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(billing_id) REFERENCES billing_statements(id), CHECK(amount >= 0)`;
async function migrateAdjustments() {
  await D.run(`CREATE TABLE IF NOT EXISTS finance_billing_receipt_adjustments (
    id CHAR(36) PRIMARY KEY, billing_id INT UNSIGNED NOT NULL,
    confirmation_id CHAR(36) NOT NULL, account_id CHAR(36),
    amount DECIMAL(14,2) NOT NULL, adjustment_on DATE NOT NULL,
    reference VARCHAR(180) NOT NULL UNIQUE, reason TEXT NOT NULL,
    actor_id INT UNSIGNED NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    FOREIGN KEY(billing_id) REFERENCES billing_statements(id),
    FOREIGN KEY(confirmation_id) REFERENCES finance_billing_confirmations(id),
    FOREIGN KEY(account_id) REFERENCES finance_accounts(id),
    FOREIGN KEY(actor_id) REFERENCES users(id), CHECK(amount <> 0)
  ) ENGINE=InnoDB`);
  for (const action of ['UPDATE', 'DELETE']) {
    const trigger = `billing_receipt_adjustment_${action.toLowerCase()}_immutable`;
    if (!await D.one('SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME=:trigger', { trigger })) await D.run(`CREATE TRIGGER ${trigger} BEFORE ${action} ON finance_billing_receipt_adjustments FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Receipt corrections are immutable; record another adjustment'`);
  }
}
async function migrate() {
  await D.run(`CREATE TABLE IF NOT EXISTS finance_billing_confirmations (${definition}) ENGINE=InnoDB`);
  await D.run(`CREATE TABLE IF NOT EXISTS finance_billing_payment_details (billing_id INT UNSIGNED PRIMARY KEY, currency CHAR(3) NOT NULL, reference VARCHAR(180) NOT NULL, details JSON NOT NULL, actor_id INT UNSIGNED, source VARCHAR(40) NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), UNIQUE KEY billing_payment_reference(currency,reference), FOREIGN KEY(billing_id) REFERENCES billing_statements(id)) ENGINE=InnoDB`);
  for (const action of ['UPDATE', 'DELETE']) {
    const trigger = `finance_billing_payment_details_${action.toLowerCase()}_immutable`;
    if (!await D.one('SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME=:trigger', { trigger })) await D.run(`CREATE TRIGGER ${trigger} BEFORE ${action} ON finance_billing_payment_details FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Financial history is immutable; record an adjustment'`);
  }
  const qi = D.sequelize.getQueryInterface();
  if (!(await qi.describeTable('finance_invoice_payments')).confirmation_id) await qi.addColumn('finance_invoice_payments', 'confirmation_id', { type: require('sequelize').DataTypes.CHAR(36), allowNull: true });
  for (const action of ['UPDATE', 'DELETE']) {
    const trigger = `finance_billing_confirmations_${action.toLowerCase()}_immutable`;
    if (!await D.one('SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME=:trigger', { trigger })) await D.run(`CREATE TRIGGER ${trigger} BEFORE ${action} ON finance_billing_confirmations FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Financial history is immutable; record an adjustment'`);
  }
  // Existing manual Paid confirmations become visible without inventing a bank account.
  await migrateAdjustments();
  await require('./billing-finance').backfillPaidBills();
}
module.exports = { migrate, migrateAdjustments };
