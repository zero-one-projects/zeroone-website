const { test } = require('node:test');
const assert = require('node:assert/strict');
test('approval transfers accepted clients atomically and removes them from pending quotations', { skip: process.env.RUN_CLIENT_DB_TESTS !== 'true' }, async () => {
  require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
  const crypto = require('crypto');
  const { sequelize } = require('../config/database');
  const { User, Quotation, Client } = require('../models');
  const { documentHash } = require('./quotation-response');
  const { clientId } = require('./client-records');
  const email = `workflow-${crypto.randomUUID()}@example.test`;
  const quoteIds = [], userIds = [];
  let server;
  try {
    const user = await User.create({ name: 'Workflow test administrator', email, role: 1, isActive: true, passwordHash: 'test-only', passwordSalt: 'test-only' }, { logging: false }); userIds.push(user.id);
    const inactive = await User.create({ name: 'Inactive test administrator', email: `inactive-${email}`, role: 1, isActive: false, passwordHash: 'test-only', passwordSalt: 'test-only' }, { logging: false }); userIds.push(inactive.id);
    const token = id => require('jsonwebtoken').sign({ sub: id, role: 1 }, process.env.JWT_SECRET, { expiresIn: '2m' });
    server = await new Promise(resolve => { const instance = require('../app').listen(0, '127.0.0.1', () => resolve(instance)); });
    const base = `http://127.0.0.1:${server.address().port}/api/admin`;
    async function request(path, body, id = user.id) {
      const response = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token(id)}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: response.status, body: await response.json() };
    }
    const document = { quoteType: 'sync_court', clientName: `Workflow ${email}`, clientEmail: email, clientAddress: 'Temporary address', title: 'Workflow test', currency: 'PHP', total: 100, validUntil: '2099-01-01', clientFlow: 'quotation_only', items: [] };
    const row = await Quotation.create({ document }, { logging: false }); quoteIds.push(row.id);
    const version = documentHash(document);
    const approve = (body = { documentVersion: version }, id) => request(`/quotations/${row.id}/approve-client`, body, id);
    assert.equal((await approve()).status, 409);
    await row.update({ clientResponse: { action: 'accept', documentHash: version, document, respondedAt: new Date().toISOString() } }, { logging: false });
    assert.equal((await request(`/clients?type=solutions&search=${encodeURIComponent(email)}`)).body.total, 0);
    assert.equal((await request(`/quotations?scope=pending&search=${encodeURIComponent(email)}`)).body.total, 1);
    assert.equal((await request(`/quotations?scope=editable&search=${encodeURIComponent(email)}`)).body.total, 0);
    assert.equal((await approve({ documentVersion: 'stale' })).status, 409);
    assert.equal((await approve({ documentVersion: version }, inactive.id)).status, 403);
    assert.equal((await approve()).status, 200);
    const approvedAt = (await approve()).body.quotation.contractState.clientApproval.approvedAt;
    assert.equal((await approve()).body.quotation.contractState.clientApproval.approvedAt, approvedAt);
    assert.equal((await request(`/quotations?scope=pending&search=${encodeURIComponent(email)}`)).body.total, 0);
    const clients = await request(`/clients?type=solutions&search=${encodeURIComponent(email)}`);
    assert.equal(clients.body.total, 1); assert.equal(clients.body.clients[0].quotationCount, 1);
    const saved = await Client.findByPk(clientId('solutions', document.clientName, email), { logging: false });
    assert.equal(saved.subscriptionSolution, 'sync_court');
    await row.reload({ logging: false }); assert.equal(row.paymentState, null); assert.equal(row.document.title, document.title);
    const posDocument = { ...document, quoteType: 'pos', clientFlow: 'full', acceptancePolicy: { version: 2 } };
    const posVersion = documentHash(posDocument);
    const pos = await Quotation.create({ document: posDocument, clientResponse: { action: 'accept', documentHash: posVersion, document: posDocument } }, { logging: false }); quoteIds.push(pos.id);
    assert.equal((await request(`/quotations/${pos.id}/approve-client`, { documentVersion: posVersion })).status, 409);
    assert(await Quotation.findByPk(row.id, { logging: false }));
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await Client.destroy({ where: { clientEmail: email }, logging: false });
    if (quoteIds.length) await Quotation.destroy({ where: { id: quoteIds }, force: true, logging: false });
    if (userIds.length) await User.destroy({ where: { id: userIds }, logging: false });
    await sequelize.close();
  }
});
