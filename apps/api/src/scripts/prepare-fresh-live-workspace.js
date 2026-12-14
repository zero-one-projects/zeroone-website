const D = require('../finance/db');

const configurationTables = [
  'users', 'owner_profiles', 'mail_configs', 'about_contents', 'chat_knowledge', 'chat_messages',
  'page_visits', 'contract_files', 'contract_templates', 'subscription_systems', 'master_payout_settings',
  'finance_chart_accounts', 'finance_accounts', 'finance_corporate_banks', 'finance_settings'
];

const requiredEmpty = [
  'clients', 'quotations', 'quotation_contracts', 'quotation_payments', 'pos_subscriptions',
  'billing_statements', 'finance_projects', 'finance_bill_project_links',
  'finance_billing_confirmations', 'finance_invoice_payments', 'finance_movements',
  'finance_expenses', 'finance_distributions', 'finance_payments', 'finance_journals',
  'finance_reconciliations', 'finance_project_billing_schedules'
];

async function requireEmpty(transaction) {
  for (const table of requiredEmpty) {
    const result = await D.one('SELECT COUNT(*) AS count FROM ' + table, {}, transaction);
    if (Number(result.count)) throw new Error('Fresh database contains business records in ' + table + '.');
  }
}

async function prepare(source) {
  const target = D.sequelize.config.database;
  if (process.env.WORKSPACE_MODE !== 'live' || !source || !/^[a-zA-Z0-9_]{1,49}$/.test(source) ||
      target !== source + '_fresh_20261215') {
    throw new Error('The source and target do not match the approved live reset.');
  }
  const quote = name => D.sequelize.getQueryInterface().quoteIdentifier(name);
  const sourceSchema = quote(source);

  require('../models');
  await D.sequelize.sync({ logging: false });
  await require('./migrate').migrate();
  await require('../finance/schema').migrate();

  await D.sequelize.transaction({ logging: false }, async transaction => {
    await requireEmpty(transaction);

    for (const table of [...configurationTables].reverse()) {
      await D.run('DELETE FROM ' + quote(table), {}, transaction);
    }

    for (const table of configurationTables) {
      const columns = await D.rows(`
        SELECT dst.COLUMN_NAME AS name
        FROM information_schema.COLUMNS dst
        JOIN information_schema.COLUMNS src ON src.TABLE_SCHEMA=:source
          AND src.TABLE_NAME=dst.TABLE_NAME AND src.COLUMN_NAME=dst.COLUMN_NAME
        WHERE dst.TABLE_SCHEMA=DATABASE() AND dst.TABLE_NAME=:table AND dst.EXTRA NOT LIKE '%VIRTUAL GENERATED%'
        ORDER BY dst.ORDINAL_POSITION
      `, { source, table }, transaction);
      if (!columns.length) throw new Error('Required configuration table could not be copied: ' + table);
      const fields = columns.map(column => quote(column.name)).join(', ');
      const name = quote(table);
      const filter = table === 'contract_files'
        ? ` WHERE id IN (SELECT pdf_id FROM ${sourceSchema}.contract_templates)` : '';
      await D.run(`INSERT INTO ${name} (${fields}) SELECT ${fields} FROM ${sourceSchema}.${name}${filter}`, {}, transaction);
    }

    // Deployment has already applied this one-time cleanup to the original workspace.
    const historicalCleanup = '004_remove_selected_overdue_bills';
    const completed = await D.one(`SELECT version FROM ${sourceSchema}.finance_schema_migrations WHERE version=:version`, {
      version: historicalCleanup
    }, transaction);
    if (!completed) throw new Error('The original workspace is missing its verified deployment history.');
    await D.run('INSERT IGNORE INTO finance_schema_migrations (version) VALUES (:version)', {
      version: historicalCleanup
    }, transaction);

    const owner = await D.one(`
      SELECT u.id FROM users u JOIN owner_profiles p ON p.user_id=u.id
      WHERE p.owner_key='alriza' AND u.is_active=1
    `, {}, transaction);
    if (!owner) throw new Error('The existing Finance owner login is unavailable in the target schema.');
    await requireEmpty(transaction);
  });

  await require('../finance/corporate-banks').ensureDefaults();
  await requireEmpty();
  console.log('Fresh live workspace verified: client, quotation, contract, billing and finance tables are empty. Existing logins and configuration were copied.');
}

if (require.main === module) {
  prepare(process.env.RESET_SOURCE_DATABASE).catch(error => {
    console.error('Workspace reset preparation stopped:', error.original?.code || error.message);
    process.exitCode = 1;
  }).finally(() => D.sequelize.close());
}

module.exports = { prepare };
