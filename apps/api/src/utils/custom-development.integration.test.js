const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

test('custom development signs frozen scope, confirms separately, and verifies each milestone with durable PDFs', { skip: process.env.RUN_CUSTOM_DEVELOPMENT_DB_TESTS !== 'true' }, async () => {
  require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
  const { sequelize } = require('../config/database');
  const { User, Quotation, QuotationContract, QuotationVerification, QuotationResponseHistory, QuotationPayment, QuotationNotification } = require('../models');
  const { documentHash, codeHash } = require('./quotation-response');
  const { PDFDocument } = require('pdf-lib');
  const jobs = [];
  // Never persist outbound jobs: the development notification worker may be running.
  mock.method(QuotationNotification, 'create', async job => { jobs.push(job); return job; });
  mock.method(QuotationNotification, 'findOrCreate', async options => { jobs.push(options.defaults); return [options.defaults, true]; });
  mock.method(require('./quotation-notifications'), 'queueNotificationDelivery', () => {});
  sequelize.options.logging = false;
  const ids = [];
  let server, user;
  try {
    user = await User.create({ name: 'Development test administrator', email: `development-${crypto.randomUUID()}@example.com`, passwordHash: crypto.randomBytes(32).toString('hex'), passwordSalt: crypto.randomBytes(16).toString('hex'), role: 1, isActive: true }, { logging: false });
    const authorization = require('jsonwebtoken').sign({ sub: user.id, email: user.email, role: 1 }, process.env.JWT_SECRET, { expiresIn: '10m' });
    server = await new Promise(resolve => { const instance = require('../app').listen(0, '127.0.0.1', () => resolve(instance)); });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    async function raw(path, body, method, admin = true) {
      return fetch(base + path, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(admin ? { Authorization: `Bearer ${authorization}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    }
    async function json(...args) { const response = await raw(...args); return { status: response.status, body: await response.json() }; }
    const input = { quoteType: 'project', clientFlow: 'full', title: 'Custom Development test', clientName: 'Temporary client', clientEmail: 'client@example.com', clientAddress: 'Temporary address', currency: 'PHP', issuedOn: '2026-11-06', validUntil: '2099-01-01', timeline: '12 weeks', contractSource: 'default', contractText: require('./quotation-contract').defaultContractText, items: [{ description: 'Development', quantity: 1, unitPrice: 10000 }], projectFeatures: [{ id: 'booking', title: 'Booking calendar', category: 'Booking Management', description: 'Manage bookings.', status: 'included' }, { id: 'reports', title: 'Reports', category: 'Reports', description: 'Export totals.', status: 'optional', selected: true, price: 1000 }] };
    const created = await json('/admin/quotations', { document: input });
    assert.equal(created.status, 201); ids.push(created.body.quotation.id);
    const row = await Quotation.findByPk(ids[0], { logging: false });
    assert.deepEqual(row.document.paymentMilestones.map(entry => entry.percentage), [30, 50, 20]);
    assert.equal(row.document.total, 11000);
    const edited = { ...row.document, paymentMilestones: row.document.paymentMilestones.map((entry, i) => ({ ...entry, percentage: [40, 40, 20][i] })) };
    const invalid = await json(`/admin/quotations/${row.id}`, { document: { ...edited, paymentMilestones: edited.paymentMilestones.map(entry => ({ ...entry, percentage: 20 })) } }, 'PUT');
    assert.equal(invalid.status, 400);
    assert.equal((await json(`/admin/quotations/${row.id}`, { document: edited }, 'PUT')).status, 200);
    await row.reload({ logging: false });
    const version = documentHash(row.document), token = row.shareToken;
    assert.equal((await json(`/admin/quotations/${row.id}/confirm-contract`, { documentVersion: version })).status, 409);
    const challengeId = crypto.randomUUID();
    await QuotationVerification.create({ id: challengeId, quotationId: row.id, email: input.clientEmail, action: 'accept', documentHash: version, codeHash: codeHash(challengeId, '123456'), expiresAt: new Date(Date.now() + 600000) }, { logging: false });
    const verified = await json(`/quotations/${token}/verify`, { challengeId, code: '123456' }, 'POST', false);
    assert.equal(verified.status, 200);
    const accepted = await json(`/quotations/${token}/respond`, { challengeId, action: 'accept', name: 'Temporary client', verificationProof: verified.body.verificationProof }, 'POST', false);
    assert.equal(accepted.status, 200);
    const signed = await json(`/quotations/${token}/sign`, { challengeId, name: 'Temporary client', verificationProof: accepted.body.signingSession.verificationProof, signature: { type: 'typed', typedName: 'Temporary client', agreed: true } }, 'POST', false);
    assert.equal(signed.status, 200);
    assert.equal(signed.body.quotation.paymentSummary.amountDue, 4400);
    assert.equal(signed.body.quotation.contractState.status, 'pending_admin_confirmation');
    assert.equal(signed.body.quotation.developmentReady, false);
    const record = await QuotationContract.findOne({ where: { quotationId: row.id }, logging: false });
    const originalPdf = Buffer.from(record.clientPdf);
    assert((await PDFDocument.load(originalPdf)).getPageCount() > 0);
    assert.equal(record.document.projectFeatures[0].title, 'Booking calendar');
    assert.match(record.document.contractText, /40% Upfront Payment/);
    assert.equal((await json(`/admin/quotations/${row.id}`, { document: { ...edited, timeline: '1 week' } }, 'PUT')).status, 409);
    async function pay(milestoneId, amount, reference = crypto.randomUUID()) {
      return json(`/admin/quotations/${row.id}/verify-payment`, { documentHash: version, milestoneId, amount, paymentDate: '2026-11-06', referenceNumber: reference, paymentMethod: 'bank_transfer', idempotencyKey: crypto.randomUUID() });
    }
    assert.equal((await pay(undefined, 100)).status, 400);
    const first = await pay('upfront', 2000, 'PARTIAL-UPFRONT');
    assert.equal(first.status, 201); assert.equal(first.body.paymentStatus, 'partial');
    assert.equal(first.body.milestones[0].remaining, 2400); assert.equal(first.body.developmentReady, false);
    assert.equal(first.body.payment.milestoneId, 'upfront');
    assert.equal((await pay('upfront', 2400.01)).status, 400);
    const upfront = await pay('upfront', 2400, 'UPFRONT-BALANCE');
    assert.equal(upfront.status, 201); assert.equal(upfront.body.upfrontVerified, true); assert.equal(upfront.body.developmentReady, false);
    const confirmation = await json(`/admin/quotations/${row.id}/confirm-contract`, { documentVersion: version, reviewedClientPdfSha256: record.clientPdfSha256 });
    assert.equal(confirmation.status, 200); assert.equal(confirmation.body.quotation.developmentReady, true);
    await record.reload({ logging: false });
    assert.deepEqual(record.clientPdf, originalPdf); assert(record.finalPdf); assert(record.finalizedAt);
    assert.equal(record.providerAcceptance.userId, user.id);
    assert((await PDFDocument.load(record.finalPdf)).getPageCount() > 0);
    const download = await raw('/admin/contracts/signed-copy', { quotationId: row.id, documentHash: version });
    assert.equal(download.status, 200); assert.deepEqual(Buffer.from(await download.arrayBuffer()), record.finalPdf);
    const second = await pay('development', 4400, 'SECOND-MILESTONE');
    assert.equal(second.status, 201); assert.equal(second.body.milestones[1].status, 'paid'); assert.equal(second.body.paymentStatus, 'partial');
    const final = await pay('go_live', 2200, 'GO-LIVE');
    assert.equal(final.status, 201); assert.equal(final.body.paymentStatus, 'paid'); assert(final.body.milestones.every(entry => entry.remaining === 0));
    const replay = await pay('go_live', 2200, 'GO-LIVE');
    assert.equal(replay.status, 200); assert.equal(replay.body.replayed, true);
    const list = await json(`/admin/quotations/${row.id}/payments`);
    assert.equal(list.body.payments.length, 4); assert.equal(list.body.developmentReady, true);
    assert.equal(list.body.payments.reduce((sum, entry) => sum + entry.amount, 0), 11000);
    const page = await json(`/quotations/${token}`, undefined, 'GET', false);
    assert.equal(page.body.quotation.paymentStatus, 'paid'); assert.equal(page.body.quotation.developmentReady, true);
    await row.reload({ logging: false }); assert.equal(documentHash(row.document), version);
    assert(jobs.some(job => job.payload.action === 'client_contract_confirmed'));
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (ids.length) {
      await QuotationPayment.destroy({ where: { quotationId: ids }, logging: false });
      await QuotationContract.destroy({ where: { quotationId: ids }, logging: false });
      await QuotationVerification.destroy({ where: { quotationId: ids }, logging: false });
      await QuotationResponseHistory.destroy({ where: { quotationId: ids }, logging: false });
      await Quotation.destroy({ where: { id: ids }, force: true, logging: false });
    }
    if (user) await User.destroy({ where: { id: user.id }, logging: false });
    mock.restoreAll(); await sequelize.close();
  }
});
