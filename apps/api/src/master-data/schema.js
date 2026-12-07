const {
  run
} = require('../finance/db');
async function migrate() {
  await run(`CREATE TABLE IF NOT EXISTS subscription_systems (
    id VARCHAR(20) PRIMARY KEY, name VARCHAR(180) NOT NULL UNIQUE,
    description VARCHAR(1000) NOT NULL DEFAULT '', show_in_billing BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
  ) ENGINE=InnoDB`);
  const qi = require('../config/database').sequelize.getQueryInterface();
  const users = await qi.describeTable('users');
  if (!users.position_title) {
    await qi.addColumn('users', 'position_title', { type: require('sequelize').DataTypes.STRING(120), allowNull: true });
  }
  await run(`CREATE TABLE IF NOT EXISTS master_payout_settings (
    id TINYINT UNSIGNED PRIMARY KEY,
    revision INT UNSIGNED NOT NULL DEFAULT 0,
    shares JSON
  ) ENGINE=InnoDB`);
  await run('INSERT IGNORE INTO master_payout_settings (id) VALUES (1)');
  if (!(await qi.describeTable('subscription_systems')).category) await qi.addColumn('subscription_systems', 'category', { type: require('sequelize').DataTypes.STRING(20), allowNull: false, defaultValue: 'subscription' });
  await run(`CREATE TABLE IF NOT EXISTS subscription_billing_schedules (
    system_id VARCHAR(20) PRIMARY KEY, enabled BOOLEAN NOT NULL DEFAULT FALSE,
    first_send_on DATE NOT NULL, actor_id INT UNSIGNED NOT NULL,
    FOREIGN KEY (system_id) REFERENCES subscription_systems(id),
    FOREIGN KEY (actor_id) REFERENCES users(id)
  ) ENGINE=InnoDB`);
  await run(`CREATE TABLE IF NOT EXISTS subscription_billing_deliveries (
    project_id CHAR(36) NOT NULL, period CHAR(7) NOT NULL, system_id VARCHAR(20) NOT NULL,
    status ENUM('sending','sent','skipped','failed') NOT NULL,
    started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (project_id, period), KEY system_period (system_id, period)
  ) ENGINE=InnoDB`);
  await require('./project-billing-schedules').migrate(qi);
  for (const [id, name] of [['pos', 'Cloud-Based POS System'], ['sync_court', 'Sync Court - Booking System']]) {
    await run('INSERT IGNORE INTO subscription_systems (id,name) VALUES (:id,:name)', {
      id,
      name
    });
  }
}
module.exports = {
  migrate
};
