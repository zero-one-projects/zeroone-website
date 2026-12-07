require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');
const { modeFile } = require('../config/workspace');
async function main() {
  const mode = process.argv[2];
  if (!['practice', 'live'].includes(mode)) throw new Error('Choose practice or live.');
  const liveDatabase = process.env.DB_NAME || 'zeroone';
  let saved = fs.existsSync(modeFile) ? JSON.parse(fs.readFileSync(modeFile, 'utf8')) : null;
  if (saved && saved.liveDatabase !== liveDatabase) throw new Error('Live database differs from the saved workspace configuration.');
  if (mode === 'live') {
    if (saved?.initialized) {
      const result = require('node:child_process').spawnSync(process.execPath, [path.resolve(__dirname, 'migrate-finance-workflow.js')], { stdio: 'inherit', env: { ...process.env, DB_NAME: saved.liveDatabase, WORKSPACE_MODE: 'live' } });
      if (result.status !== 0) throw new Error('Workspace upgrade failed; the active mode has not changed.');
    }
    if (saved) fs.writeFileSync(modeFile, JSON.stringify({ ...saved, mode }, null, 2), { mode: 0o600 });
  } else if (saved?.initialized) {
    const result = require('node:child_process').spawnSync(process.execPath, [path.resolve(__dirname, 'migrate-finance-workflow.js')], { stdio: 'inherit', env: { ...process.env, DB_NAME: saved.practiceDatabase, WORKSPACE_MODE: 'live' } });
    if (result.status !== 0) throw new Error('Practice workspace upgrade failed; the active mode has not changed.');
    fs.writeFileSync(modeFile, JSON.stringify({ ...saved, mode }, null, 2), { mode: 0o600 });
  } else {
    const practiceDatabase = `${liveDatabase}_practice`;
    if (!/^[a-zA-Z0-9_]{1,64}$/.test(practiceDatabase) || practiceDatabase === liveDatabase) throw new Error('Invalid practice database name.');
    const connection = await mysql.createConnection({ host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '' });
    let D;
    try {
      const [existing] = await connection.query('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?', [practiceDatabase]);
      if (existing.length) throw new Error('Practice schema already exists without a completed workspace setup; refusing to overwrite it.');
      await connection.query('CREATE DATABASE ?? CHARACTER SET utf8mb4', [practiceDatabase]);
      process.env.DB_NAME = practiceDatabase;
      process.env.WORKSPACE_MODE = 'live'; // Provision only the explicitly selected empty target.
      D = require('../finance/db');
      require('../models');
      await D.sequelize.sync({ logging: false });
      await require('./migrate').migrate();
      await require('../finance/schema').migrate();
      await require('../master-data/schema').migrate();
      await require('../finance/operations-schema').migrate();
      await require('../utils/billing-finance-schema').migrate();
      await D.run(`CREATE TABLE IF NOT EXISTS practice_outbox (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, message JSON NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)) ENGINE=InnoDB`);
      // Keep existing access and configuration. Copy no clients or business history.
      const userColumns = 'id,name,email,password_hash,password_salt,role,is_active,created_at,updated_at';
      await connection.query(`INSERT INTO ??.users (${userColumns}) SELECT ${userColumns} FROM ??.users WHERE role=0 OR id IN (SELECT user_id FROM ??.owner_profiles)`, [practiceDatabase, liveDatabase, liveDatabase]);
      await connection.query('INSERT INTO ??.owner_profiles SELECT * FROM ??.owner_profiles', [practiceDatabase, liveDatabase]);
      // Catalog names are configuration, so the same product choices are available.
      await connection.query('REPLACE INTO ??.subscription_systems SELECT * FROM ??.subscription_systems', [practiceDatabase, liveDatabase]);
      const core = ['clients', 'quotations', 'billing_statements', 'finance_movements', 'finance_payments', 'finance_expenses', 'finance_journals'];
      for (const table of core) {
        const row = await D.one(`SELECT COUNT(*) count FROM ${table}`);
        if (Number(row.count)) throw new Error('Practice initialization created unexpected business records.');
      }
      saved = { liveDatabase, practiceDatabase, initialized: true, mode, createdAt: new Date().toISOString() };
      fs.writeFileSync(modeFile, JSON.stringify(saved, null, 2), { mode: 0o600 });
    } finally {
      if (D) await D.sequelize.close();
      await connection.end();
    }
  }
  // Nodemon watches JavaScript; restart the API after changing the local mode file.
  const server = path.resolve(__dirname, '../server.js');
  const now = new Date(); fs.utimesSync(server, now, now);
  console.log(`${mode === 'practice' ? 'Practice workspace active: business records start empty; existing logins retained.' : 'Live workspace restored: practice entries remain separate.'} Restart the API if it is not running under nodemon.`);
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
