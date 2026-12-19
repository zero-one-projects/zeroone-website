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
    const clientResponse = await fetch(base + '/api/admin/clients', {
      method: 'POST', headers, body: JSON.stringify({ clientName: 'Edit history client', clientEmail: 'target@example.test' })
    });
    assert.equal(clientResponse.status, 201);
    const { client } = await clientResponse.json();
    const draftDocument = createManualBillingDocument({
      clientName: client.clientName, clientEmail: client.clientEmail, title: 'First title', issuedOn: today,
      dueOn: dates[2], items: [{ description: 'Manual upgrade', quantity: 1, unitPrice: 100 }]
    });
    const draft = await BillingStatement.create({ clientId: client.id, period: draftDocument.period, document: draftDocument });
    ids.push(draft.id);
    const patch = (id, changes) => fetch(base + '/api/admin/billing/' + id, {
      method: 'PATCH', headers, body: JSON.stringify(changes)
    });
    const list = await (await request(`?clientId=${client.id}`)).json();
    assert.equal(list.statements[0].canEdit, true);
    assert.equal(list.statements[0].canEditAmount, true);
    const { editVersion } = list.statements[0];
    assert.equal((await patch(draft.id, { version: editVersion, clientId: 'unrelated' })).status, 400);
    const patched = await patch(draft.id, { version: editVersion, title: 'Corrected title', notes: 'Revised details', amount: '130.50' });
    assert.equal(patched.status, 200, await patched.clone().text());
    const revised = (await patched.json()).statement;
    assert.equal(revised.clientId, client.id);
    assert.equal(revised.document.amountDue, 130.50);
    assert.equal(revised.document.notes, 'Revised details');
    assert.equal((await patch(draft.id, { version: editVersion, notes: 'Stale' })).status, 409);
    let releaseDelivery;
    let startDelivery;
    const started = new Promise(resolve => { startDelivery = resolve; });
    const holding = new Promise(resolve => { releaseDelivery = resolve; });
    const mailer = mock.method(require('./billing-email'), 'sendBillingEmail', async ({ bill }) => {
      startDelivery();
      await holding;
      assert.equal(bill.document.title, 'Corrected title');
      assert.equal(bill.document.amountDue, 130.50);
      assert.equal(bill.sharePath, null);
      return { linkIncluded: false };
    });
    const inProgress = request(`/${draft.id}/send`, { recipient: client.clientEmail });
    await Promise.race([started, inProgress.then(async response => {
      assert.fail('Send did not reach the mailer: ' + await response.clone().text());
    })]);
    const racingEdit = patch(draft.id, { version: revised.editVersion, title: 'Too late' });
    releaseDelivery();
    const sent = await inProgress;
    assert.equal(sent.status, 200);
    const delivered = (await sent.json()).statement;
    assert.equal(delivered.sharePath, null);
    assert.equal((await racingEdit).status, 409);
    assert.equal((await patch(draft.id, { version: revised.editVersion, title: 'Too late' })).status, 409);
    const sentList = await (await request(`?clientId=${client.id}`)).json();
    assert.equal(sentList.statements[0].canEdit, true);
    assert.equal(sentList.statements[0].editVersion, delivered.editVersion);
    const correction = await patch(draft.id, { version: delivered.editVersion, title: 'After delivery', amount: '150', notes: '' });
    assert.equal(correction.status, 200, await correction.clone().text());
    const corrected = (await correction.json()).statement;
    assert.equal(corrected.emailSentAt, delivered.emailSentAt);
    assert.equal(corrected.emailSentTo, client.clientEmail);
    assert.equal(corrected.document.amountDue, 150);
    assert.equal(mailer.mock.callCount(), 1);
    mailer.mock.restore();

    const legacy = await BillingStatement.create({
      clientId: client.id, period: draftDocument.period, document: { ...draftDocument, title: 'Earlier bill' },
      emailSentAt: new Date(), emailSentTo: client.clientEmail
    });
    ids.push(legacy.id);
    const historyResponse = await fetch(base + `/api/admin/clients/${client.id}/details/history`, { headers });
    assert.equal(historyResponse.status, 200, await historyResponse.clone().text());
    const history = (await historyResponse.json()).entries;
    const change = history.find(entry => entry.label === delivered.reference + ' edited after sending');
    assert.equal(change.changedBy, user.name);
    assert(change.changedAt);
    assert.deepEqual(change.changes.map(c => [c.field, c.before, c.after]), [
      ['title', 'Corrected title', 'After delivery'], ['notes', 'Revised details', ''],
      ['amount', '₱130.50', '₱150.00']
    ]);
    const events = history.filter(entry => entry.label === 'Billing statement emailed');
    assert.equal(events.length, 2);
    assert(events.some(entry => entry.changedBy === user.name && entry.details.some(detail => detail.value === 'Corrected title')));
    assert(events.some(entry => entry.changedBy === 'Sender unavailable' && entry.details.some(detail => detail.value === 'Earlier bill')));
    assert(events.every(entry => entry.details.some(detail => detail.label === 'Recipient' && detail.value === client.clientEmail)));

    const deletion = await request('/delete', { ids: [draft.id], confirmed: true, remarks: 'Duplicate charge' });
    assert.equal(deletion.status, 200, await deletion.clone().text());
    assert.equal(await BillingStatement.findByPk(draft.id), null);
    const historyUrl = base + `/api/admin/clients/${client.id}/details/history`;
    const deletedBills = async () => (await (await fetch(historyUrl, { headers })).json()).entries
      .filter(entry => entry.label === 'Billing statement deleted');
    const [deleted] = await deletedBills();
    assert.equal(deleted.changedBy, user.name);
    assert(deleted.changedAt);
    assert(deleted.details.some(detail => detail.value === delivered.reference));
    assert(deleted.details.some(detail => detail.value === 'After delivery'));
    assert(deleted.details.some(detail => detail.value === '₱150.00'));
    assert.equal((await request(`/deletion-history/${deleted.id}/remarks`, { remark: 'Confirmed by accounting' })).status, 201);
    assert.deepEqual((await deletedBills()).map(entry => entry.remarks.map(note => note.text)),
      [['Duplicate charge', 'Confirmed by accounting']]);

    const manual = await request('/manual', { clientId: client.id, billingType: 'manual', title: 'Initial project',
      issuedOn: today, dueOn: today, currency: 'PHP', amount: '100', requestKey: crypto.randomUUID() });
    assert.equal(manual.status, 201, await manual.clone().text());
    const { statement: projectBill, projectId } = await manual.json();
    const lookup = async () => (await (await request(`?clientId=${client.id}`)).json()).statements.find(b => b.id === projectBill.id);
    const project = () => require('../finance/db').one('SELECT title, contract_value, currency FROM finance_projects WHERE id=:projectId', { projectId });
    const initial = await lookup();
    assert(initial.canEditAmount && initial.updatesManualProject);
    const updates = { version: initial.editVersion, title: 'New scope', currency: 'USD',
      clientName: 'Updated recipient', clientCompany: 'Company', clientEmail: 'billing@example.test', clientAddress: 'City',
      projectFeatures: [{ id: 'f1', category: 'Admin', title: 'Reports', status: 'included', description: 'New dashboard' }],
      items: [{ description: 'First charge', quantity: 2, unitPrice: '60' }, { description: 'Extra work', quantity: 1, unitPrice: 5 }],
      taxTreatment: 'vat', taxRate: 12, advancePayment: 10, deductionNote: 'Credit', paymentInstructions: 'Bank transfer' };
    const preview = await request(`/${initial.id}/preview`, updates);
    assert.equal(preview.status, 200, preview.ok ? '' : await preview.text());
    const text = async response => require('./pdf-text.test-helper').generatedPdfText(await require('pdf-lib').PDFDocument.load(await response.arrayBuffer()));
    const previewText = await text(preview);
    assert.match(previewText, /New dashboard/);
    assert.match(previewText, /Extra work/);
    assert.equal((await lookup()).editVersion, initial.editVersion);
    assert.equal((await project()).title, 'Initial project');
    const applied = await patch(initial.id, updates);
    assert.equal(applied.status, 200, await applied.clone().text());
    assert.equal((await lookup()).document.amountDue, 130);
    assert.equal((await project()).title, 'New scope');
    assert.equal(Number((await project()).contract_value), 130);
    assert.equal((await project()).currency, 'USD');
    assert.equal(await text(await request(`/${initial.id}/pdf`)), previewText);
    assert.equal((await patch(initial.id, updates)).status, 409);

    const reminders = await (await request('/payment-reminders')).json();
    assert(reminders.statements.some(row => row.id === ids[0]));
    assert(reminders.statements.some(row => row.id === ids[1]));
    assert(!reminders.statements.some(row => row.id === ids[2]));
    assert.equal(reminders.count, reminders.statements.length);
    const expired = await BillingStatement.findByPk(ids[0], { logging: false });
    for (const suffix of ['', '/pdf']) assert.equal((await fetch(`${base}/api/billing/${expired.shareToken}${suffix}`)).status, 404);
    const send = mock.method(require('./billing-email'), 'sendBillingEmail', async () => { throw new Error('Email must not be sent'); });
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
    assert.equal((await patch(ids[0], { title: 'Paid statement', version: editVersion })).status, 409);
    assert.equal((await request('/delete', { ids: [ids[0]], confirmed: true })).status, 409);
    assert.equal((await request('/delete', { ids: [ids[1], ids[2]], confirmed: true })).status, 409);
    assert(await BillingStatement.findByPk(ids[1], { logging: false }));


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
