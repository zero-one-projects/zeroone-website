const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
test('business models retain their saved terms through editing, links, acceptance, signing, PDFs and payment verification', { skip: process.env.RUN_BUSINESS_MODEL_DB_TESTS !== 'true' }, async () => {
  require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
  const { sequelize } = require('../config/database');
  const { User, Client, Quotation, QuotationContract, QuotationVerification, QuotationResponseHistory, QuotationPayment, QuotationNotification } = require('../models');
  const { defaultBusinessTerms } = require('../../../web/src/utils/businessModels.mjs');
  const { documentHash, codeHash } = require('./quotation-response');
  const { PDFDocument } = require('pdf-lib');
  mock.method(QuotationNotification, 'create', async job => job);
  mock.method(QuotationNotification, 'findOrCreate', async options => [options.defaults, true]);
  mock.method(require('./quotation-notifications'), 'queueNotificationDelivery', () => {});
  sequelize.options.logging = false;
  const ids = [], email = `models-${crypto.randomUUID()}@example.test`;
  let server, user;
  try {
    user = await User.create({ name: 'Model test administrator', email, passwordHash: 'test-only', passwordSalt: 'test-only', role: 1, isActive: true }, { logging: false });
    const jwt = require('jsonwebtoken').sign({ sub: user.id, role: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' });
    server = await new Promise(resolve => { const app = require('../app').listen(0, '127.0.0.1', () => resolve(app)); });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    async function raw(path, body, method = body ? 'POST' : 'GET', admin = true) {
      return fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(admin ? { Authorization: `Bearer ${jwt}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    }
    async function json(...args) { const res = await raw(...args); return { status: res.status, body: await res.json() }; }
    for (const type of ['project', 'pos', 'sync_court', 'subscription', 'hybrid']) {
      const input = { quoteType: type, clientFlow: 'full', title: `${type} test`, clientName: 'Temporary model client', clientEmail: email, clientAddress: 'Temporary address', currency: 'PHP', issuedOn: '2026-11-12', validUntil: '2099-01-01', initialPaymentPercent: 30,
        contractSource: 'default', ...(type === 'pos' ? { contractText: 'POS test agreement', posPurpose: 'new' } : {}),
        items: [{ description: 'Development or setup', chargeType: 'setup', quantity: 1, unitPrice: 10000 }, ...(type === 'project' ? [] : [{ description: 'Monthly service', chargeType: 'recurring', quantity: 1, unitPrice: 1500 }])],
        projectFeatures: [{ id: 'report', category: 'Reports', title: 'Export totals', description: 'CSV exports', status: 'included' }] };
      const created = await json('/admin/quotations', { document: input });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      const id = created.body.quotation.id; ids.push(id);
      const editedInput = { ...created.body.quotation.document, businessTerms: { ...created.body.quotation.document.businessTerms, ownership: 'The Client owns the completed software.', support: 'Client-specific weekday support.' } };
      const edited = await json(`/admin/quotations/${id}`, { document: editedInput }, 'PUT');
      assert.equal(edited.status, 200, JSON.stringify(edited.body));
      const document = edited.body.quotation.document;
      assert.equal(document.total, 10000); assert.equal(document.recurringTotal, type === 'project' ? 0 : 1500);
      assert.equal(document.businessTerms.support, 'Client-specific weekday support.');
      assert.equal(document.businessTerms.ownership, defaultBusinessTerms(type).ownership);
      const row = await Quotation.findByPk(id, { logging: false });
      const token = row.shareToken, version = documentHash(row.document);
      const shared = await json(`/quotations/${token}`, undefined, 'GET', false);
      assert.equal(shared.status, 200); assert.equal(shared.body.quotation.document.businessTerms.support, document.businessTerms.support);
      const challengeId = crypto.randomUUID();
      await QuotationVerification.create({ id: challengeId, quotationId: id, email, action: 'accept', documentHash: version, codeHash: codeHash(challengeId, '123456'), expiresAt: new Date(Date.now() + 600000) }, { logging: false });
      const verified = await json(`/quotations/${token}/verify`, { challengeId, code: '123456' }, 'POST', false);
      assert.equal(verified.status, 200);
      const accepted = await json(`/quotations/${token}/respond`, { challengeId, action: 'accept', name: 'Temporary client', verificationProof: verified.body.verificationProof }, 'POST', false);
      assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
      const session = { challengeId, verificationProof: accepted.body.signingSession.verificationProof };
      const signed = await json(`/quotations/${token}/sign`, { ...session, name: 'Temporary client', signature: { type: 'typed', typedName: 'Temporary client', agreed: true } }, 'POST', false);
      assert.equal(signed.status, 200, JSON.stringify(signed.body));
      assert.equal(signed.body.quotation.paymentSummary.amountDue, 3000);
      const pdf = await raw(`/quotations/${token}/signed-contract`, session, 'POST', false);
      assert.equal(pdf.status, 200); assert((await PDFDocument.load(await pdf.arrayBuffer())).getPageCount() > 0);
      assert.equal((await json(`/admin/quotations/${id}`, { document: editedInput }, 'PUT')).status, 409);
      const paid = await json(`/admin/quotations/${id}/verify-payment`, { documentHash: version, amount: 3000, paymentDate: '2026-11-12', referenceNumber: `${type}-${crypto.randomUUID()}`, paymentMethod: 'bank_transfer', idempotencyKey: crypto.randomUUID(), ...(type === 'project' ? { milestoneId: 'upfront' } : {}) });
      assert.equal(paid.status, 201, JSON.stringify(paid.body));
      await row.reload({ logging: false }); assert.equal(documentHash(row.document), version);
      assert.equal(row.clientResponse.document.businessTerms.support, document.businessTerms.support);
    }
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (ids.length) {
      for (const Model of [QuotationPayment, QuotationContract, QuotationVerification, QuotationResponseHistory]) await Model.destroy({ where: { quotationId: ids }, logging: false });
      await Quotation.destroy({ where: { id: ids }, force: true, logging: false });
    }
    await Client.destroy({ where: { clientEmail: email }, logging: false });
    if (user) await User.destroy({ where: { id: user.id }, logging: false });
    mock.restoreAll(); await sequelize.close();
  }
});
