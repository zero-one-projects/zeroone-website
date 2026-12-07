const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
test('quotation status filtering applies before pagination and combines with search and pending scope', { skip: process.env.RUN_QUOTATION_LIST_DB_TESTS !== 'true' }, async () => {
  require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
  const { sequelize } = require('../config/database');
  const { User, Quotation } = require('../models');
  const { normalizeQuotation } = require('./quotation');
  const { documentHash } = require('./quotation-response');
  const marker = `list-${crypto.randomUUID()}`;
  const ids = [];
  let server, user;
  try {
    user = await User.create({ name: 'List test administrator', email: `${marker}@example.test`, passwordHash: 'test-only', passwordSalt: 'test-only', role: 1, isActive: true }, { logging: false });
    const token = require('jsonwebtoken').sign({ sub: user.id, role: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' });
    const document = normalizeQuotation({ title: marker, clientName: 'Status test client', currency: 'PHP', issuedOn: '2026-11-12', validUntil: '2099-01-01', items: [{ description: 'Development', quantity: 1, unitPrice: 1000 }] });
    for (let i = 0; i < 24; i++) {
      const row = await Quotation.create({ document, shareToken: i >= 21 ? crypto.randomBytes(32).toString('hex') : null, ...(i >= 22 ? { clientResponse: { action: 'accept', documentHash: documentHash(document), document } } : {}) }, { logging: false });
      ids.push(row.id);
    }
    server = await new Promise(resolve => { const app = require('../app').listen(0, '127.0.0.1', () => resolve(app)); });
    async function request(status, page = 1) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/quotations?scope=pending&search=${marker}&status=${status}&page=${page}`, { headers: { Authorization: `Bearer ${token}` } });
      return { status: response.status, body: await response.json() };
    }
    const first = await request('draft');
    assert.equal(first.status, 200); assert.equal(first.body.total, 21); assert.equal(first.body.quotations.length, 20);
    const second = await request('draft', 2);
    assert.equal(second.body.total, 21); assert.equal(second.body.quotations.length, 1);
    assert(!first.body.quotations.some(row => row.id === second.body.quotations[0].id));
    const shared = await request('shared'); assert.equal(shared.body.total, 1);
    const accepted = await request('accepted'); assert.equal(accepted.body.total, 2);
    const expired = await request('expired'); assert.equal(expired.body.total, 0);
    assert.equal((await request('unsupported')).status, 400);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (ids.length) await Quotation.destroy({ where: { id: ids }, force: true, logging: false });
    if (user) await User.destroy({ where: { id: user.id }, logging: false });
    await sequelize.close();
  }
});
