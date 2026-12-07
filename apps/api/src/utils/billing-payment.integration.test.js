const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
test('billing due reminders, expired public links, payment confirmation, and custom solution visibility', { skip: process.env.RUN_BILLING_PAYMENT_DB_TESTS !== 'true' }, async () => {
  require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
  const admin = await require('mysql2/promise').createConnection({ host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '' });
  const source = process.env.DB_NAME;
  const database = 'zeroone_billing_payment_test_' + crypto.randomBytes(6).toString('hex');
  await admin.query('CREATE DATABASE ?? CHARACTER SET utf8mb4', [database]);
  const [tables] = await admin.query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME NOT LIKE 'finance_%' AND TABLE_NAME NOT IN ('owner_profiles','owner_setup_tokens','project_assignments','workspace_notifications')", [source]);
  for (const table of tables) await admin.query('CREATE TABLE ??.?? LIKE ??.??', [database, table.TABLE_NAME, source, table.TABLE_NAME]);
  process.env.DB_NAME = database;
  const { sequelize } = require('../config/database');
  sequelize.options.logging = false;
  const { User, BillingStatement } = require('../models');
  const { manilaDate } = require('./billing-status');
  const { createManualBillingDocument } = require('./billing');
  const ids = [], systemIds = [];
  let user, server;
  const marker = crypto.randomUUID();
  try {
    await require('../finance/schema').migrate();
    await require('./billing-payment-schema').migrate();
    await require('../master-data/schema').migrate();
    user = await User.create({ name: 'Billing payment test', email: `${marker}@example.test`, passwordHash: 'test-only', passwordSalt: 'test-only', role: 1, isActive: true }, { logging: false });
    const headers = { Authorization: `Bearer ${require('jsonwebtoken').sign({ sub: user.id, role: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' })}`, 'Content-Type': 'application/json' };
    server = await new Promise(resolve => { const app = require('../app').listen(0, '127.0.0.1', () => resolve(app)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    async function request(path, body) { return fetch(base + '/api/admin/billing' + path, { headers, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) }); }
    const today = manilaDate();
    const tomorrow = new Date(`${today}T00:00:00Z`); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const dates = ['2020-01-02', today, tomorrow.toISOString().slice(0, 10)];
    for (const dueOn of dates) {
      const document = createManualBillingDocument({ clientName: marker, title: 'Payment test', currency: 'PHP', period: dueOn.slice(0, 7), issuedOn: '2020-01-01', dueOn, items: [{ description: 'Monthly service', quantity: 1, unitPrice: 100 }] });
      const row = await BillingStatement.create({ period: document.period, document, shareToken: crypto.randomBytes(32).toString('hex') }, { logging: false });
      ids.push(row.id);
    }
    assert.equal((await fetch(base + '/api/admin/billing/payment-reminders')).status, 401);
    const reminders = await (await request('/payment-reminders')).json();
    assert(reminders.statements.some(row => row.id === ids[0]));
    assert(reminders.statements.some(row => row.id === ids[1]));
    assert(!reminders.statements.some(row => row.id === ids[2]));
    assert.equal(reminders.count, reminders.statements.length);
    const expired = await BillingStatement.findByPk(ids[0], { logging: false });
    for (const suffix of ['', '/pdf']) assert.equal((await fetch(`${base}/api/billing/${expired.shareToken}${suffix}`)).status, 404);
    const send = mock.method(require('./billing-email'), 'sendBillingEmail', async () => { throw new Error('Email must not be sent'); });
    const graphSend = mock.method(require('./quotation-verification-mail'), 'sendGraphMail', async () => { throw new Error('Deletion email must not be sent'); });
    assert.equal((await request('/delete-verification', { ids: [ids[0]] })).status, 409);
    assert.equal((await request('/delete-verification', { ids: [ids[0], ids[2]] })).status, 409);
    assert.equal((await request('/delete', { ids: [ids[0]], challengeId: crypto.randomUUID(), code: '123456' })).status, 409);
    assert.equal(graphSend.mock.callCount(), 0);
    assert(await BillingStatement.findByPk(ids[0], { logging: false }));

    assert.equal((await request(`/${ids[0]}/share`, {})).status, 409);
    assert.equal((await request(`/${ids[0]}/send`, { recipient: 'client@example.test' })).status, 409);
    assert.equal(send.mock.callCount(), 0);
    assert.equal((await request(`/${ids[0]}/pdf`)).status, 200);
    assert.equal((await request(`/${ids[1]}/share`, {})).status, 200);
    assert.equal((await request(`/${ids[0]}/paid`, {})).status, 400);
    const paid = await request(`/${ids[0]}/paid`, { confirmed: true, paymentDetails: { paymentMode: 'cash', paymentDate: today, reference: 'PAID-TEST-' + ids[0] } });
    assert.equal(paid.status, 200);
    const statement = (await paid.json()).statement;
    assert.equal(statement.paymentStatus, 'paid'); assert.equal(statement.paidBy, String(user.id)); assert.equal(statement.sharePath, null);
    const repeated = (await (await request(`/${ids[0]}/paid`, { confirmed: true, paymentDetails: { paymentMode: 'cash', paymentDate: today, reference: 'PAID-TEST-' + ids[0] } })).json()).statement;
    assert.equal(repeated.paidAt, statement.paidAt);
    const futurePaid = await request(`/${ids[2]}/paid`, { confirmed: true, paymentDetails: { paymentMode: 'cash', paymentDate: today, reference: 'PAID-TEST-' + ids[2] } });
    assert.equal(futurePaid.status, 200);
    assert.equal((await request('/delete-verification', { ids: [ids[2]] })).status, 409);
    assert.equal((await request('/delete', { ids: [ids[2]], challengeId: crypto.randomUUID(), code: '123456' })).status, 409);
    assert.equal(graphSend.mock.callCount(), 0);

    assert(!(await (await request('/payment-reminders')).json()).statements.some(row => row.id === ids[0]));
    assert.equal((await request(`/${ids[0]}/share`, {})).status, 409);
    assert.equal((await request(`/${ids[0]}/pdf`)).status, 200);
    const S = require('../master-data/service');
    mock.method(require('../finance/db'), 'audit', async () => {});
    const custom = await S.saveSystem({}, { name: `Custom ${marker}`, category: 'custom', showInBilling: false });
    systemIds.push(custom.id);
    assert.equal(custom.category, 'custom');
    assert.equal(await S.billingAllowed({ type: 'subscription', billingProfile: { systemId: custom.id } }), false);
    await S.saveSystem({}, { ...custom, showInBilling: true }, custom.id);
    assert.equal(await S.billingAllowed({ type: 'subscription', billingProfile: { systemId: custom.id } }), true);
    await S.saveSystem({}, { ...custom, showInBilling: false }, custom.id);
    assert.equal(await S.billingAllowed({ type: 'subscription', billingProfile: { systemId: custom.id } }), false);
    assert((await S.systems()).some(row => row.id === custom.id && row.category === 'custom'));
    await assert.rejects(() => S.saveSystem({}, { name: marker, category: 'invalid' }), { statusCode: 400 });
  } finally {
    mock.restoreAll();
    if (server) await new Promise(resolve => server.close(resolve));
    await sequelize.close();
    await admin.query('DROP DATABASE IF EXISTS ??', [database]);
    await admin.end();
  }
});
