const {
  run,
  one
} = require('./db');
const tables = {
  owner_profiles: `user_id INT UNSIGNED PRIMARY KEY, owner_key VARCHAR(16) NOT NULL UNIQUE, corporate_title VARCHAR(120) NOT NULL, project_role VARCHAR(80) NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id)`,
  owner_setup_tokens: `id CHAR(36) PRIMARY KEY, user_id INT UNSIGNED NOT NULL, token_hash CHAR(64) NOT NULL UNIQUE, expires_at DATETIME(3) NOT NULL, consumed_at DATETIME(3), created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(user_id) REFERENCES users(id)`,
  finance_projects: `id CHAR(36) PRIMARY KEY, quotation_id INT UNSIGNED NOT NULL UNIQUE, client_id VARCHAR(64), document_hash CHAR(64) NOT NULL, title VARCHAR(180) NOT NULL, model VARCHAR(24) NOT NULL, currency CHAR(3) NOT NULL, contract_value DECIMAL(14,2) NOT NULL, status VARCHAR(32) NOT NULL DEFAULT 'projected', starts_on DATE, completed_on DATE, go_live_on DATE, shares JSON NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(quotation_id) REFERENCES quotations(id), FOREIGN KEY(client_id) REFERENCES clients(id)`,
  project_assignments: `project_id CHAR(36) NOT NULL, user_id INT UNSIGNED NOT NULL, PRIMARY KEY(project_id,user_id), FOREIGN KEY(project_id) REFERENCES finance_projects(id), FOREIGN KEY(user_id) REFERENCES users(id)`,
  finance_files: `id CHAR(36) PRIMARY KEY, owner_id INT UNSIGNED NOT NULL, name VARCHAR(180) NOT NULL, mime VARCHAR(50) NOT NULL, sha256 CHAR(64) NOT NULL, data MEDIUMBLOB NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(owner_id) REFERENCES users(id)`,
  finance_expenses: `id CHAR(36) PRIMARY KEY, project_id CHAR(36), requester_id INT UNSIGNED NOT NULL, expense_date DATE NOT NULL, category VARCHAR(120) NOT NULL, description TEXT NOT NULL, amount DECIMAL(14,2) NOT NULL, currency CHAR(3) NOT NULL, payment_method VARCHAR(80) NOT NULL, receipt_id CHAR(36), receipt_exception TEXT, external_reference VARCHAR(180) NOT NULL, request_key CHAR(36) NOT NULL UNIQUE, status VARCHAR(24) NOT NULL, deductible VARCHAR(24) NOT NULL DEFAULT 'not_selected', approved_by INT UNSIGNED, approved_at DATETIME(3), selected_by INT UNSIGNED, selected_at DATETIME(3), self_approval BOOLEAN NOT NULL DEFAULT FALSE, reason TEXT, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), UNIQUE KEY expense_reference(requester_id, external_reference), FOREIGN KEY(project_id) REFERENCES finance_projects(id), FOREIGN KEY(requester_id) REFERENCES users(id), FOREIGN KEY(receipt_id) REFERENCES finance_files(id), CHECK(amount > 0)`,
  finance_reimbursements: `id CHAR(36) PRIMARY KEY, expense_id CHAR(36) NOT NULL UNIQUE, status VARCHAR(24) NOT NULL DEFAULT 'submitted', created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(expense_id) REFERENCES finance_expenses(id)`,
  finance_accounts: `id CHAR(36) PRIMARY KEY, name VARCHAR(120) NOT NULL, kind VARCHAR(16) NOT NULL, currency CHAR(3) NOT NULL, bank_details TEXT, is_active BOOLEAN NOT NULL DEFAULT TRUE, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)`,
  finance_movements: `id CHAR(36) PRIMARY KEY, account_id CHAR(36) NOT NULL, project_id CHAR(36), amount DECIMAL(14,2) NOT NULL, currency CHAR(3) NOT NULL, transaction_date DATE NOT NULL, kind VARCHAR(32) NOT NULL, source_key VARCHAR(180) NOT NULL UNIQUE, reference VARCHAR(180) NOT NULL, description TEXT NOT NULL, actor_id INT UNSIGNED NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(account_id) REFERENCES finance_accounts(id), FOREIGN KEY(project_id) REFERENCES finance_projects(id), FOREIGN KEY(actor_id) REFERENCES users(id)`,
  finance_invoice_payments: `id CHAR(36) PRIMARY KEY, billing_id INT UNSIGNED NOT NULL, account_id CHAR(36) NOT NULL, amount DECIMAL(14,2) NOT NULL, currency CHAR(3) NOT NULL, payment_date DATE NOT NULL, reference VARCHAR(180) NOT NULL UNIQUE, request_key CHAR(36) NOT NULL UNIQUE, actor_id INT UNSIGNED NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(billing_id) REFERENCES billing_statements(id), FOREIGN KEY(account_id) REFERENCES finance_accounts(id), CHECK(amount > 0)`,
  finance_collection_links: `payment_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin PRIMARY KEY, account_id CHAR(36) NOT NULL, journal_id CHAR(36), imported_by INT UNSIGNED NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(payment_id) REFERENCES quotation_payments(id), FOREIGN KEY(account_id) REFERENCES finance_accounts(id)`,
  finance_revenue: `id CHAR(36) PRIMARY KEY, project_id CHAR(36) NOT NULL, amount DECIMAL(14,2) NOT NULL, currency CHAR(3) NOT NULL, recognized_on DATE NOT NULL, reference VARCHAR(180) NOT NULL UNIQUE, description TEXT NOT NULL, actor_id INT UNSIGNED NOT NULL, journal_id CHAR(36), created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(project_id) REFERENCES finance_projects(id), CHECK(amount > 0)`,
  finance_distributions: `id CHAR(36) PRIMARY KEY, project_id CHAR(36) NOT NULL, version INT UNSIGNED NOT NULL, basis_kind VARCHAR(24) NOT NULL, basis_amount DECIMAL(14,2) NOT NULL, deductible_amount DECIMAL(14,2) NOT NULL, net_amount DECIMAL(14,2) NOT NULL, snapshot JSON NOT NULL, status VARCHAR(24) NOT NULL DEFAULT 'for_review', approved_by INT UNSIGNED, approved_at DATETIME(3), supersedes_id CHAR(36), reason TEXT NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), UNIQUE KEY project_version(project_id,version), FOREIGN KEY(project_id) REFERENCES finance_projects(id), CHECK(net_amount >= 0)`,
  finance_payments: `id CHAR(36) PRIMARY KEY, kind VARCHAR(24) NOT NULL, project_id CHAR(36), distribution_id CHAR(36), expense_id CHAR(36), beneficiary_id INT UNSIGNED, account_id CHAR(36) NOT NULL, amount DECIMAL(14,2) NOT NULL, currency CHAR(3) NOT NULL, payment_date DATE NOT NULL, reference VARCHAR(180) NOT NULL UNIQUE, request_key CHAR(36) NOT NULL UNIQUE, actor_id INT UNSIGNED NOT NULL, journal_id CHAR(36), created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(project_id) REFERENCES finance_projects(id), FOREIGN KEY(distribution_id) REFERENCES finance_distributions(id), FOREIGN KEY(expense_id) REFERENCES finance_expenses(id), FOREIGN KEY(beneficiary_id) REFERENCES users(id), FOREIGN KEY(account_id) REFERENCES finance_accounts(id), CHECK(amount > 0)`,
  finance_reserve_movements: `id CHAR(36) PRIMARY KEY, project_id CHAR(36) NOT NULL, kind VARCHAR(24) NOT NULL, amount DECIMAL(14,2) NOT NULL, reason TEXT NOT NULL, actor_id INT UNSIGNED NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(project_id) REFERENCES finance_projects(id), CHECK(amount > 0)`,
  finance_chart_accounts: `code VARCHAR(24) PRIMARY KEY, name VARCHAR(120) NOT NULL, category VARCHAR(16) NOT NULL, cash_flow VARCHAR(16), is_active BOOLEAN NOT NULL DEFAULT TRUE`,
  finance_periods: `period CHAR(7) PRIMARY KEY, is_closed BOOLEAN NOT NULL DEFAULT FALSE, closed_by INT UNSIGNED, closed_at DATETIME(3)`,
  finance_journals: `id CHAR(36) PRIMARY KEY, reference VARCHAR(180) NOT NULL UNIQUE, entry_date DATE NOT NULL, currency CHAR(3) NOT NULL, kind VARCHAR(24) NOT NULL, description TEXT NOT NULL, source_key VARCHAR(180) UNIQUE, status VARCHAR(16) NOT NULL DEFAULT 'draft', reverses_id CHAR(36) UNIQUE, actor_id INT UNSIGNED NOT NULL, posted_by INT UNSIGNED, posted_at DATETIME(3), created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)`,
  finance_journal_lines: `id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, journal_id CHAR(36) NOT NULL, account_code VARCHAR(24) NOT NULL, debit DECIMAL(14,2) NOT NULL DEFAULT 0, credit DECIMAL(14,2) NOT NULL DEFAULT 0, FOREIGN KEY(journal_id) REFERENCES finance_journals(id), FOREIGN KEY(account_code) REFERENCES finance_chart_accounts(code), CHECK(debit >= 0 AND credit >= 0 AND ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)))`,
  finance_reconciliations: `id CHAR(36) PRIMARY KEY, account_id CHAR(36) NOT NULL, through_date DATE NOT NULL, statement_balance DECIMAL(14,2) NOT NULL, book_balance DECIMAL(14,2) NOT NULL, reference VARCHAR(180) NOT NULL, matched_ids JSON NOT NULL, actor_id INT UNSIGNED NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(account_id) REFERENCES finance_accounts(id)`,
  finance_transaction_references: `reference_key CHAR(64) PRIMARY KEY, currency CHAR(3) NOT NULL, reference VARCHAR(180) NOT NULL, source_key VARCHAR(180) NOT NULL, actor_id INT UNSIGNED NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)`,
  finance_source_documents: `source_key VARCHAR(180) NOT NULL, file_id CHAR(36) NOT NULL, attached_by INT UNSIGNED NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY(source_key,file_id), FOREIGN KEY(file_id) REFERENCES finance_files(id), FOREIGN KEY(attached_by) REFERENCES users(id)`,
  finance_settings: `id INT PRIMARY KEY, recognition_basis VARCHAR(32), owner_treatment VARCHAR(120), reserve_treatment VARCHAR(120), mappings JSON NOT NULL, reviewed BOOLEAN NOT NULL DEFAULT FALSE, version INT NOT NULL DEFAULT 1, updated_by INT UNSIGNED, updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)`,
  finance_audits: `id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, actor_id INT UNSIGNED NOT NULL, action VARCHAR(80) NOT NULL, entity_kind VARCHAR(40) NOT NULL, entity_id VARCHAR(180) NOT NULL, project_id CHAR(36), before_value JSON, after_value JSON, reason TEXT NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)`,
  workspace_notifications: `id CHAR(36) PRIMARY KEY, user_id INT UNSIGNED NOT NULL, kind VARCHAR(40) NOT NULL, title VARCHAR(180) NOT NULL, body TEXT NOT NULL, target VARCHAR(180) NOT NULL, event_key VARCHAR(180) NOT NULL UNIQUE, read_at DATETIME(3), created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(user_id) REFERENCES users(id)`
};
async function migrateExpenseReview() {
  const columns = await require('./db').sequelize.getQueryInterface().describeTable('finance_expenses');
  if (!columns.review_classification) await run('ALTER TABLE finance_expenses ADD COLUMN review_classification VARCHAR(24)');
  const trigger = 'finance_expenses_review_protected_update';
  const exists = name => one('SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME=:trigger', { trigger: name });
  if (!await exists(trigger)) await run(`CREATE TRIGGER ${trigger} BEFORE UPDATE ON finance_expenses FOR EACH ROW
    BEGIN
      IF NOT (NEW.amount<=>OLD.amount) OR NOT (NEW.currency<=>OLD.currency) OR NOT (NEW.requester_id<=>OLD.requester_id)
        OR NOT (NEW.expense_date<=>OLD.expense_date) OR NOT (NEW.receipt_id<=>OLD.receipt_id) OR NOT (NEW.external_reference<=>OLD.external_reference)
        OR ((NOT (NEW.project_id<=>OLD.project_id) OR NOT (NEW.review_classification<=>OLD.review_classification))
          AND (OLD.status NOT IN ('submitted','under_review') OR NEW.status NOT IN ('under_review','approved','rejected','cancelled') OR NEW.approved_by IS NULL))
      THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Financial source values are immutable; record a new version or adjustment';
      END IF;
    END`);
  // Install the replacement guard before removing the older one.
  if (await exists('finance_expenses_protected_update')) await run('DROP TRIGGER finance_expenses_protected_update');
}
async function migrate() {
  await run('CREATE TABLE IF NOT EXISTS finance_schema_migrations (version VARCHAR(40) PRIMARY KEY, applied_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3)) ENGINE=InnoDB');
  for (const [name, definition] of Object.entries(tables)) await run(`CREATE TABLE IF NOT EXISTS ${name} (${definition}) ENGINE=InnoDB`);
  if (!(await one("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='finance_accounts' AND COLUMN_NAME='ledger_code'"))) await run('ALTER TABLE finance_accounts ADD COLUMN ledger_code VARCHAR(24)');
  for (const [table, column, type] of [['finance_journals', 'project_id', 'CHAR(36)'], ['finance_revenue', 'recurring', 'BOOLEAN NOT NULL DEFAULT FALSE'],['finance_journals','original_transaction_date','DATE'],['finance_journals','adjustment_reason','TEXT']]) if (!(await one('SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=:table AND COLUMN_NAME=:column', {
    table,
    column
  }))) await run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  await run("INSERT IGNORE INTO finance_settings (id,mappings) VALUES (1,JSON_OBJECT())");
  await require('./payment-adjustments-schema').migrate();
  await require('./client-links').migrate();
  await require('./workflow-schema').migrate();
  const accounts = [['1000', 'Cash', 'asset'], ['1010', 'Bank', 'asset'], ['1100', 'Accounts Receivable', 'asset'], ['1200', 'Owner Advances', 'asset'], ['2000', 'Accounts Payable', 'liability'], ['2100', 'Owner Reimbursements Payable', 'liability'], ['2200', 'Approved Owner Allocations Payable', 'liability'], ['2300', 'Client Advances', 'liability'], ['3000', 'Capital', 'equity'], ['3100', 'Retained Earnings', 'equity'], ['4000', 'Development Revenue', 'income'], ['4100', 'Subscription Revenue', 'income'], ['4200', 'Maintenance Revenue', 'income'], ['5000', 'Project Expenses', 'expense'], ['5100', 'Operating Expenses', 'expense']];
  for (const [code, name, category] of accounts) await run('INSERT IGNORE INTO finance_chart_accounts (code,name,category) VALUES (:code,:name,:category)', {
    code,
    name,
    category
  });
  // Preserve financial history even if a later caller bypasses an ORM service.
  for (const table of ['finance_audits', 'finance_movements', 'finance_payments', 'finance_invoice_payments', 'finance_revenue', 'finance_reserve_movements','finance_transaction_references','finance_source_documents']) {
    for (const action of ['UPDATE', 'DELETE']) {
      const trigger = `${table}_${action.toLowerCase()}_immutable`;
      if (!(await one('SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME=:trigger', {
        trigger
      }))) await run(`CREATE TRIGGER ${trigger} BEFORE ${action} ON ${table} FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Financial history is immutable; record an adjustment'`);
    }
  }
  for (const action of ['UPDATE', 'DELETE']) {
    const trigger = `finance_journals_${action.toLowerCase()}_posted`;
    if (!(await one('SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME=:trigger', {
      trigger
    }))) await run(`CREATE TRIGGER ${trigger} BEFORE ${action} ON finance_journals FOR EACH ROW BEGIN IF OLD.status='posted' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Posted journals are immutable'; END IF; END`);
  }
  for (const action of ['INSERT', 'UPDATE', 'DELETE']) {
    const trigger = `finance_lines_${action.toLowerCase()}_posted`;
    if (!(await one('SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME=:trigger', {
      trigger
    }))) await run(`CREATE TRIGGER ${trigger} BEFORE ${action} ON finance_journal_lines FOR EACH ROW BEGIN IF EXISTS(SELECT 1 FROM finance_journals WHERE id=${action === 'INSERT' ? 'NEW' : 'OLD'}.journal_id AND status='posted') ${action === 'UPDATE' ? "OR EXISTS(SELECT 1 FROM finance_journals WHERE id=NEW.journal_id AND status='posted')" : ''} THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Posted journal lines are immutable'; END IF; END`);
  }
  await migrateExpenseReview();
  const protectedUpdates = {
    finance_distributions: "NOT (NEW.snapshot<=>OLD.snapshot) OR NOT (NEW.basis_amount<=>OLD.basis_amount) OR NOT (NEW.deductible_amount<=>OLD.deductible_amount) OR NOT (NEW.net_amount<=>OLD.net_amount) OR NOT (NEW.basis_kind<=>OLD.basis_kind) OR NOT (NEW.project_id<=>OLD.project_id) OR NOT (NEW.version<=>OLD.version) OR (OLD.status IN ('approved','superseded') AND NEW.status<>'superseded')"
  };
  for (const [table, condition] of Object.entries(protectedUpdates)) {
    const trigger = table + '_protected_update';
    if (!(await one('SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME=:trigger', {
      trigger
    }))) await run(`CREATE TRIGGER ${trigger} BEFORE UPDATE ON ${table} FOR EACH ROW BEGIN IF ${condition} THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Financial source values are immutable; record a new version or adjustment'; END IF; END`);
    const deletion = table + '_protected_delete';
    if (!(await one('SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME=:trigger', {
      trigger: deletion
    }))) await run(`CREATE TRIGGER ${deletion} BEFORE DELETE ON ${table} FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Financial sources cannot be deleted'`);
  }
  if (!await one("SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME='finance_expenses_protected_delete'")) {
    await run("CREATE TRIGGER finance_expenses_protected_delete BEFORE DELETE ON finance_expenses FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Financial sources cannot be deleted'");
  }
  await require('../utils/client-directory-schema').migrate();
  await require('./operations-schema').migrate();
  await require('../utils/billing-payment-schema').migrate();
  await require('../utils/billing-finance-schema').migrate();
  await run("INSERT IGNORE INTO finance_schema_migrations(version) VALUES ('003_billing_paid_collections')");
  await run("INSERT IGNORE INTO finance_schema_migrations(version) VALUES ('001_finance_workspace')");
  await run("INSERT IGNORE INTO finance_schema_migrations(version) VALUES ('002_2026_transaction_controls')");
}
module.exports = {
  migrate,
  migrateExpenseReview,
  tables
};
