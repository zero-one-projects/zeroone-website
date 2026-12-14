const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

test('billing deletion confirms exact selections, records remarks, and deletes atomically', { skip: process.env.RUN_BILLING_DB_TESTS !== 'true' }, async () => {
  require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
  const { sequelize } = require('../config/database');
  sequelize.options.logging = false;
  const { BillingStatement, User } = require('../models');
  const { deleteBilling } = require('./billing-deletion');
  const { serializeBill } = require('./billing');
  const D = require('../finance/db');
  const ids = [];
  let account, server;
  try {
    account = await User.create({
      name: 'Billing deletion test', email: `billing-delete-test-${crypto.randomUUID()}@finance.test`,
      passwordHash: 'unused', passwordSalt: 'unused', role: 1, isActive: true
    }, { logging: false });
    const admin = account.id;
    for (let index = 0; index < 4; index++) {
      const row = await BillingStatement.create({ quotationId: null, period: '2026-10', shareToken: crypto.randomBytes(32).toString('hex'), document: { clientName: 'Temporary deletion test', title: `Test billing ${index}`, dueOn: '2020-01-01' } }, { logging: false }); ids.push(row.id);
    }
    const pair = ids.slice(0, 2), unaffected = ids[2];
    await BillingStatement.update({ paidAt: new Date() }, { where: { id: ids[3] }, logging: false });
    const original = await BillingStatement.findByPk(pair[0], { logging: false });
    server = await new Promise(resolve => { const listener = require('../app').listen(0, '127.0.0.1', () => resolve(listener)); });
    const origin = `http://127.0.0.1:${server.address().port}`, base = `${origin}/api/admin/billing`;
    const token = require('jsonwebtoken').sign({ sub: admin, role: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' });
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const post = (path, body, auth = true) => fetch(`${base}/${path}`, { method: 'POST', headers: auth ? headers : { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await post('delete', { ids: pair, confirmed: true }, false)).status, 401);
    assert.equal((await fetch(`${base}/deletion-history`)).status, 401);
    assert.equal((await post('delete', { ids: pair })).status, 400);
    assert.equal((await post('delete', { ids: pair, confirmed: true, remarks: 'x'.repeat(2001) })).status, 400);
    assert.equal((await post('delete', { ids: [unaffected, ids[3]], confirmed: true })).status, 409);
    const send = mock.method(require('./quotation-verification-mail'), 'sendGraphMail', async () => { throw new Error('Unexpected deletion email'); });
    const destroyMock = mock.method(BillingStatement, 'destroy', async options => {
      // Delete one row inside the transaction, then fail: the whole operation must roll back.
      await sequelize.query('DELETE FROM billing_statements WHERE id = ?', { replacements: [pair[0]], transaction: options.transaction, logging: false });
      throw new Error('Simulated billing deletion failure');
    });
    try { await assert.rejects(deleteBilling(pair, admin, true, 'Do not save this'), /Simulated billing deletion failure/); }
    finally { destroyMock.mock.restore(); }
    assert.equal(await BillingStatement.count({ where: { id: pair }, logging: false }), 2);
    assert.equal(Number((await D.one("SELECT COUNT(*) AS count FROM finance_audits WHERE actor_id=:admin AND action='billing.deleted'", { admin })).count), 0);

    const confirmed = await post('delete', { ids: [...pair].reverse(), confirmed: true, remarks: '  Duplicate request  ' });
    assert.equal(confirmed.status, 200);
    assert.deepEqual((await confirmed.json()).deletedIds, pair);
    assert.equal(await BillingStatement.count({ where: { id: pair }, logging: false }), 0);
    assert.equal((await fetch(`${origin}/api/billing/${original.shareToken}/pdf`)).status, 404);
    assert.equal((await post('delete', { ids: pair, confirmed: true })).status, 404);
    assert(await BillingStatement.findByPk(unaffected, { logging: false }));
    assert(await BillingStatement.findByPk(ids[3], { logging: false }));
    assert.equal(send.mock.callCount(), 0);

    const loadHistory = async () => {
      const response = await fetch(`${base}/deletion-history`, { headers });
      assert.equal(response.status, 200, await response.clone().text());
      return (await response.json()).entries.find(entry => entry.details.some(detail => detail.value === serializeBill(original).reference));
    };
    const entry = await loadHistory();
    assert.equal(entry.changedBy, account.name);
    assert.equal(entry.remarks[0].text, 'Duplicate request');
    assert(entry.details.some(detail => detail.value === 'Temporary deletion test'));
    assert.equal((await post(`deletion-history/${entry.id}/remarks`, { remark: 'Check with accounting' }, false)).status, 401);
    assert.equal((await post(`deletion-history/${entry.id}/remarks`, { remark: ' ' })).status, 400);
    const note = await post(`deletion-history/${entry.id}/remarks`, { remark: 'Check with accounting' });
    assert.equal(note.status, 201, await note.clone().text());
    assert.equal((await note.json()).remark.changedBy, account.name);
    assert.deepEqual((await loadHistory()).remarks.map(item => item.text), ['Duplicate request', 'Check with accounting']);
  } finally {
    mock.restoreAll();
    if (server) await new Promise(resolve => server.close(resolve));
    if (ids.length) await BillingStatement.destroy({ where: { id: ids }, logging: false });
    if (account) await account.destroy({ logging: false });
    await sequelize.close();
  }
});
