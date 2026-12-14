const D = require('./db');
async function migrate() {
  const qi = D.sequelize.getQueryInterface(), T = require('sequelize').DataTypes;
  const columns = await qi.describeTable('finance_projects');
  if (!columns.quotation_id.allowNull) await qi.changeColumn('finance_projects', 'quotation_id', { type: T.INTEGER.UNSIGNED, allowNull: true });
  if (!columns.manual_client_id) await D.run('ALTER TABLE finance_projects ADD COLUMN manual_client_id VARCHAR(64) NULL UNIQUE, ADD FOREIGN KEY(manual_client_id) REFERENCES clients(id)');
  if (!columns.configuration) await qi.addColumn('finance_projects', 'configuration', { type: T.JSON, allowNull: true });
  const tables = {
    finance_project_completions: `project_id CHAR(36) PRIMARY KEY,completed_on DATE NOT NULL,support_from DATE NOT NULL,
      support_through DATE NOT NULL,actor_id INT UNSIGNED NOT NULL,FOREIGN KEY(project_id) REFERENCES finance_projects(id),FOREIGN KEY(actor_id) REFERENCES users(id)`,
    finance_support_tickets: `id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,project_id CHAR(36) NOT NULL,title VARCHAR(180) NOT NULL,
      issue TEXT NOT NULL,ticket_date DATE NOT NULL,request_key VARCHAR(36) NOT NULL UNIQUE,actor_id INT UNSIGNED NOT NULL,
      FOREIGN KEY(project_id) REFERENCES finance_project_completions(project_id),FOREIGN KEY(actor_id) REFERENCES users(id)`,
    finance_project_receipts: `id CHAR(36) PRIMARY KEY,project_id CHAR(36) NOT NULL,stage_key VARCHAR(100) NOT NULL,amount DECIMAL(14,2) NOT NULL,processing_fee DECIMAL(14,2) NOT NULL DEFAULT 0,fee_provider VARCHAR(120),currency CHAR(3) NOT NULL,account_id CHAR(36) NOT NULL,payment_date DATE NOT NULL,reference VARCHAR(180) NOT NULL,request_key CHAR(36) NOT NULL UNIQUE,request_hash CHAR(64) NOT NULL,actor_id INT UNSIGNED NOT NULL,created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),FOREIGN KEY(project_id) REFERENCES finance_projects(id),FOREIGN KEY(account_id) REFERENCES finance_accounts(id),UNIQUE KEY receipt_reference(currency,reference),CHECK(amount>0 AND processing_fee>=0 AND processing_fee<amount)`,
    finance_bill_project_links: `billing_id INT UNSIGNED PRIMARY KEY,project_id CHAR(36) NOT NULL,stage_key VARCHAR(100) NOT NULL,created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),UNIQUE KEY project_stage_bill(project_id,stage_key),FOREIGN KEY(billing_id) REFERENCES billing_statements(id) ON DELETE CASCADE,FOREIGN KEY(project_id) REFERENCES finance_projects(id)`,
    finance_expense_plans: `expense_id CHAR(36) PRIMARY KEY,funding_pool VARCHAR(16) NOT NULL,recipient_name VARCHAR(180) NOT NULL,payer_id INT UNSIGNED,arrangement VARCHAR(16) NOT NULL,schedule JSON NOT NULL,card_schedule JSON,card_label VARCHAR(120),recoverable BOOLEAN NOT NULL DEFAULT FALSE,created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),FOREIGN KEY(expense_id) REFERENCES finance_expenses(id),FOREIGN KEY(payer_id) REFERENCES users(id)`,
    finance_plan_card_payments: `id CHAR(36) PRIMARY KEY,expense_id CHAR(36) NOT NULL,amount DECIMAL(14,2) NOT NULL,payment_date DATE NOT NULL,reference VARCHAR(180) NOT NULL,request_key CHAR(36) NOT NULL UNIQUE,actor_id INT UNSIGNED NOT NULL,created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),UNIQUE KEY card_reference(expense_id,reference),FOREIGN KEY(expense_id) REFERENCES finance_expense_plans(expense_id),CHECK(amount>0)`,
    finance_distribution_stages: `distribution_id CHAR(36) PRIMARY KEY,project_id CHAR(36) NOT NULL,stage_key VARCHAR(100) NOT NULL,sources JSON NOT NULL,processing_fee DECIMAL(14,2) NOT NULL,created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),FOREIGN KEY(distribution_id) REFERENCES finance_distributions(id),FOREIGN KEY(project_id) REFERENCES finance_projects(id)`,
    finance_stage_deductions: `id CHAR(36) PRIMARY KEY,distribution_id CHAR(36) NOT NULL,expense_id CHAR(36) NOT NULL,amount DECIMAL(14,2) NOT NULL,reserve_recovery BOOLEAN NOT NULL DEFAULT FALSE,created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),UNIQUE KEY allocation_expense(distribution_id,expense_id),FOREIGN KEY(distribution_id) REFERENCES finance_distributions(id),FOREIGN KEY(expense_id) REFERENCES finance_expenses(id),CHECK(amount>0)`
  };
  for (const [name, definition] of Object.entries(tables)) await D.run(`CREATE TABLE IF NOT EXISTS ${name} (${definition}) ENGINE=InnoDB`);
  // The link follows an approved statement deletion. Direct edits to the link remain protected by the triggers below.
  const billKeys = await D.rows(`
    SELECT cols.CONSTRAINT_NAME AS name, rules.DELETE_RULE AS deleteRule
    FROM information_schema.KEY_COLUMN_USAGE AS cols
    JOIN information_schema.REFERENTIAL_CONSTRAINTS AS rules
      ON rules.CONSTRAINT_SCHEMA=cols.CONSTRAINT_SCHEMA AND rules.CONSTRAINT_NAME=cols.CONSTRAINT_NAME
        AND rules.TABLE_NAME=cols.TABLE_NAME
    WHERE cols.TABLE_SCHEMA=DATABASE() AND cols.TABLE_NAME='finance_bill_project_links'
      AND cols.COLUMN_NAME='billing_id' AND cols.REFERENCED_TABLE_NAME='billing_statements'
  `);
  if (!billKeys.some(key => key.deleteRule === 'CASCADE')) {
    await D.run(`ALTER TABLE finance_bill_project_links ADD CONSTRAINT finance_link_bill_cascade
      FOREIGN KEY (billing_id) REFERENCES billing_statements(id) ON DELETE CASCADE`);
  }
  for (const key of billKeys.filter(key => key.deleteRule !== 'CASCADE')) {
    await D.run(`ALTER TABLE finance_bill_project_links DROP FOREIGN KEY ${qi.quoteIdentifier(key.name)}`);
  }
  const planColumns = await qi.describeTable('finance_expense_plans');
  if (!planColumns.reporting_period) await D.run('ALTER TABLE finance_expense_plans ADD COLUMN reporting_period CHAR(7) NULL');
  if (!planColumns.planned_account_id) await D.run('ALTER TABLE finance_expense_plans ADD COLUMN planned_account_id CHAR(36) NULL, ADD FOREIGN KEY(planned_account_id) REFERENCES finance_accounts(id)');
  await require('./corporate-banks').migrate();
  for (const table of ['finance_project_receipts', 'finance_bill_project_links', 'finance_distribution_stages', 'finance_stage_deductions', 'finance_plan_card_payments']) {
    for (const action of ['UPDATE', 'DELETE']) {
      const trigger = `${table}_${action.toLowerCase()}_immutable`;
      if (!await D.one('SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME=:trigger', { trigger })) await D.run(`CREATE TRIGGER ${trigger} BEFORE ${action} ON ${table} FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Workflow source history is immutable; record an adjustment'`);
    }
  }
}
module.exports = { migrate };
