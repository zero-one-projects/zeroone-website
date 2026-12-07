const D = require('./db');
async function migrate() {
  await D.run(`CREATE TABLE IF NOT EXISTS finance_payment_adjustments (
    id CHAR(36) PRIMARY KEY, payment_id CHAR(36) NOT NULL,
    amount DECIMAL(14,2) NOT NULL, reference VARCHAR(180) NOT NULL UNIQUE,
    reason TEXT NOT NULL, actor_id INT UNSIGNED NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    FOREIGN KEY(payment_id) REFERENCES finance_payments(id),
    FOREIGN KEY(actor_id) REFERENCES users(id), CHECK(amount <> 0)
  ) ENGINE=InnoDB`);
  for (const action of ['UPDATE', 'DELETE']) {
    const trigger = `finance_payment_adjustments_${action.toLowerCase()}_immutable`;
    if (!await D.one('SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME=:trigger', { trigger })) await D.run(`CREATE TRIGGER ${trigger} BEFORE ${action} ON finance_payment_adjustments FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Payment corrections are immutable; record another adjustment'`);
  }
  const columns = Object.keys(await D.sequelize.getQueryInterface().describeTable('finance_payments'));
  const select = columns.map(name => name === 'amount' ? 'p.amount+COALESCE(a.amount,0) AS amount' : `p.\`${name}\``).join(',');
  await D.run(`CREATE OR REPLACE VIEW finance_effective_payments AS SELECT ${select}
    FROM finance_payments p LEFT JOIN
    (SELECT payment_id,SUM(amount) amount FROM finance_payment_adjustments GROUP BY payment_id) a
    ON a.payment_id=p.id`);
}
module.exports = { migrate };
