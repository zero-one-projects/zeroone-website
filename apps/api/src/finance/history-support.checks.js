const assert = require('node:assert/strict');

module.exports = async ({ D, S, actors, api, today }) => {
  const base = '/api/admin/finance/workspace', actor = actors.alriza;
  const banks = require('./corporate-banks');
  const previousBank = (await banks.destinations()).find(row => row.currency === 'PHP');
  const account = await S.account(actor, { name: 'Support history test bank', kind: 'bank', currency: 'PHP', ledgerCode: '1010' });
  await banks.configure(actor, 'PHP', account.id);

  assert.equal((await api(actor, base + '/history/PHP/bank/notes', {
    accountId: account.id, note: 'Bank note fixture'
  })).status, 201);
  assert.equal((await api(actor, base + '/history/PHP/company-expenses/notes', { note: 'Expense note fixture' })).status, 201);
  assert.equal((await api(actor, base + '/history/PHP/bank/notes', { accountId: 'different-account', note: 'Stale bank' })).status, 409);
  assert.equal((await api(actors.paul, base + '/history/PHP/company-expenses/notes', { note: 'Forbidden' })).status, 403);

  const creator = require('./workflow-create-project');
  const registered = await api(actor, '/api/admin/clients', {
    type: 'project', clientName: 'Support history fixture client', clientEmail: 'support-history@example.test',
    registration: { method: 'in_person', signedOn: today, signerName: 'Fixture client', confirmed: true },
    billingProfile: { title: 'Support fixture client agreement', developmentFee: 10000, currency: 'PHP' }
  });
  assert.equal(registered.status, 201, await registered.clone().text());
  const { client } = await registered.json();
  const pdf = await require('pdf-lib').PDFDocument.create();
  pdf.addPage();
  const contract = { originalname: 'test-contract.pdf', mimetype: 'application/pdf', buffer: Buffer.from(await pdf.save()) };
  const project = await creator.create(actor, {
    clientId: client.id, title: 'Free support fixture', type: 'project', currency: 'PHP',
    developmentFee: '10000.00', goLiveOn: today, requestKey: D.id()
  }, contract);
  const projectPath = `${base}/projects/${project.id}`;
  const ticket = { title: 'Display issue', issue: 'Investigate the client portal', date: today, requestKey: D.id() };
  assert.equal((await api(actor, projectPath + '/complete', {})).status, 409);
  assert.equal((await api(actor, projectPath + '/support-tickets', ticket)).status, 409);
  const milestones = (await require('./workflow-projects').project(project.id)).milestones;
  for (const [index, milestone] of milestones.entries()) {
    if (!Number(milestone.amount)) continue;
    await require('./workflow-payments').record(actor, project.id, {
      stageKey: milestone.stageKey, amount: milestone.amount, accountId: account.id, date: today,
      reference: 'SUPPORT-COMPLETION-' + index, requestKey: D.id()
    });
  }
  const complete = await api(actor, projectPath + '/complete', {});
  assert.equal(complete.status, 200, await complete.clone().text());
  assert.equal((await api(actor, projectPath + '/complete', {})).status, 200);
  const oldDate = '2000-01-01';
  assert.equal((await api(actor, projectPath + '/support-tickets', { ...ticket, date: oldDate })).status, 400);
  assert.equal((await api(actor, projectPath + '/support-tickets', ticket)).status, 201);
  assert.equal((await api(actor, projectPath + '/support-tickets', ticket)).status, 201);
  const response = await api(actor, base);
  assert.equal(response.status, 200, await response.clone().text());
  const data = await response.json();
  assert.deepEqual(data.historyNotes[`bank:PHP:${account.id}`].map(row => row.note), ['Bank note fixture']);
  assert.deepEqual(data.historyNotes['company-expenses:PHP'].map(row => row.note), ['Expense note fixture']);
  const finished = data.projects.find(row => row.id === project.id);
  assert.equal(finished.canComplete, false);
  assert.equal(finished.completion.from, today);
  assert.equal(finished.completion.tickets.length, 1);
  assert.match(finished.completion.tickets[0].number, /^SUP-\d+$/);
  if (previousBank) await banks.configure(actor, 'PHP', previousBank.account_id);
  else await D.run("DELETE FROM finance_corporate_banks WHERE currency='PHP' AND account_id=:id", { id: account.id });
  console.log('Finance work notes and completed-project support checks passed.');
};
