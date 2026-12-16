const router = require('express').Router(), W = require('./workflow'), D = require('./db'), S = require('./service');
const wrap = fn => async (req, res, next) => { try { await fn(req, res); } catch (error) { if (error.name === 'SequelizeUniqueConstraintError' || error.original?.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'This reference, payment, bill or request is already recorded. Open its existing record.' }); next(error); } };
router.post('/synchronize-accounting', wrap(async (req, res) => { const result = await S.syncPendingAccounting(req.financeActor); res.json({ ...result, message: `${result.posted} accounting sources posted; ${result.pending.length} still require review.` }); }));
router.patch('/bank-destinations/:currency', wrap(async (req, res) => res.json({ bank: await require('./corporate-banks').configure(req.financeActor, req.params.currency, req.body.accountId), message: 'Corporate receiving bank saved. Historical transactions are unchanged.' })));
router.post('/savings-accounts', wrap(async (req, res) => {
  const result = await require('./operations').saveAccount(req.financeActor, req.body);
  res.set('Cache-Control', 'no-store').status(201).json({ ...result, message: 'Savings account added.' });
}));
router.patch('/savings-accounts/:id', wrap(async (req, res) => {
  const result = await require('./operations').saveAccount(req.financeActor, req.body, req.params.id);
  res.set('Cache-Control', 'no-store').json({ ...result, message: 'Savings monitoring saved.' });
}));
router.post('/bank-collections/sync', wrap(async (req, res) => {
  await require('./workflow-payments').syncBankCollections(req.financeActor);
  res.sendStatus(204);
}));
router.get('/project-options', wrap(async (req, res) => res.json(await require('./workflow-create-project').options(req.financeActor))));
const contractUpload = require('multer')({ storage: require('multer').memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 1, fieldSize: 64 * 1024 } }).single('contract');
const parseProjectContract = (req, res, next) => contractUpload(req, res, error => error ? res.status(400).json({ message: error.code === 'LIMIT_FILE_SIZE' ? 'PDF contracts must be 2 MB or smaller.' : 'Upload one PDF contract with the project details.' }) : next());
const saveProject = editing => wrap(async (req, res) => {
  if (req.is('multipart/form-data')) {
    try { req.body = JSON.parse(req.body.payload); }
    catch { return res.status(400).json({ message: 'Enter valid project details.' }); }
  }
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ message: 'Enter valid project details.' });
  const service = require('./workflow-create-project');
  if (editing) return res.json({ project: await service.update(req.financeActor, req.params.id, req.body, req.file), message: 'Project changes saved.' });
  res.status(201).json({ project: await service.create(req.financeActor, req.body, req.file), message: req.body.type === 'subscription' ? 'In-person project added to the client record and Custom Subscription Systems in Master Data.' : 'In-person project added to the client record.' });
});
router.post('/projects', parseProjectContract, saveProject(false));
router.patch('/projects/:id', parseProjectContract, saveProject(true));
router.get('/', wrap(async (req, res) => res.json(await W.data(req.financeActor, req.query))));
router.get('/projects/deletion-history', wrap(async (req, res) => {
  res.json(await require('./project-activity').deletionHistory(req.query.page));
}));
router.get('/projects/:id/history', wrap(async (req, res) => {
  require('./entry-controls').financeActor(req.financeActor);
  res.json(await require('./project-activity').history(req.params.id, req.query.page));
}));
router.post('/history/:currency/:scope/notes', wrap(async (req, res) => {
  await require('./history-notes').save(req.financeActor, req.params.currency, req.params.scope, req.body || {});
  res.status(201).json({ message: 'Work note posted.' });
}));
router.post('/projects/:id/complete', wrap(async (req, res) => {
  await require('./project-support').complete(req.financeActor, req.params.id);
  res.json({ message: 'Project completed.' });
}));
router.post('/projects/:id/support-tickets', wrap(async (req, res) => {
  const number = await require('./project-support').addTicket(req.financeActor, req.params.id, req.body || {});
  res.status(201).json({ message: `Support ticket ${number} recorded.` });
}));
router.post('/projects/:id/notes', wrap(async (req, res) => {
  require('./entry-controls').financeActor(req.financeActor);
  const id = req.params.id;
  const note = D.text(req.body?.note, 'work note', 2000);
  await D.sequelize.transaction({ logging: false }, async tx => {
    if (!await D.one('SELECT id FROM finance_projects WHERE id=:id FOR UPDATE', { id }, tx)) D.fail('Project not found.', 404);
    await D.audit(req.financeActor, 'project.work_note', 'project', id, null, { note }, 'Internal work note posted', tx, id);
  });
  res.status(201).json({ message: 'Work note posted.' });
}));
router.get('/projects/:id/billing-context', wrap(async (req, res) => {
  require('./entry-controls').financeActor(req.financeActor);
  const { projects } = await W.projectSummaries();
  const project = projects.find(p => p.id === req.params.id);
  if (!project) D.fail('Project not found.', 404);
  const purpose = require('./workflow-payments').stage(project, req.query.stage);
  const [billingSchedule] = await require('../master-data/project-billing-schedules').forClient(project.client_id, [project]);
  res.json({ project: { id: project.id, clientId: project.client_id, clientName: project.clientName, title: project.title, currency: project.currency },
    purpose, statement: project.bills.find(b => b.stageKey === purpose.stageKey) || null, billingSchedule: billingSchedule || null });
}));
router.post('/projects/:id/bills', wrap(async (req, res) => res.json({ statement: require('../utils/billing').serializeBill(await require('./workflow-payments').bill(req.financeActor, req.params.id, req.body)), message: 'Billing is available in the client record. Open it to send or download.' })));
router.post('/projects/:id/payments', wrap(async (req, res) => res.json({ payment: await require('./workflow-payments').record(req.financeActor, req.params.id, req.body), message: 'Payment confirmed. Client Records, Projects and Income use the same collection.' })));
router.patch('/projects/:id/settings', wrap(async (req, res) => res.json({ configuration: await require('./workflow-payments').configure(req.financeActor, req.params.id, req.body), message: 'Project billing settings saved.' })));
router.post('/projects/:id/allocations', wrap(async (req, res) => res.json(await require('./workflow-payouts').calculate(req.financeActor, req.params.id, req.body))));
router.post('/allocations/:id/approve', wrap(async (req, res) => res.json(await require('./workflow-payouts').approve(req.financeActor, req.params.id, req.body))));
router.post('/allocations/:id/discard', wrap(async (req, res) => {
  await require('./workflow-payouts').discard(req.financeActor, req.params.id);
  res.json({ message: 'Payout draft discarded.' });
}));
router.post('/allocations/:id/payments', wrap(async (req, res) => res.json(await S.pay(req.financeActor, { ...req.body, kind: 'earnings', distributionId: req.params.id }))));
router.post('/expenses', wrap(async (req, res) => res.json(await require('./workflow-expenses').create(req.financeActor, req.body))));
router.post('/expenses/:id/review', wrap(async (req, res) => res.json(await S.reviewExpense(req.financeActor, req.params.id, req.body))));
router.post('/expenses/:id/payments', wrap(async (req, res) => {
  const reimbursement = await D.one('SELECT id FROM finance_reimbursements WHERE expense_id=:id', { id: req.params.id });
  res.json(await S.pay(req.financeActor, { ...req.body, expenseId: req.params.id, kind: reimbursement ? 'reimbursement' : 'supplier' }));
}));
router.post('/expenses/:id/card-payments', wrap(async (req, res) => res.json(await require('./workflow-expenses').cardPayment(req.financeActor, req.params.id, req.body))));
router.get('/export', wrap(async (req, res) => {
  const data = await W.data(req.financeActor, req.query), name = req.query.report || 'income';
  if (!['income', 'expenses', 'flow'].includes(name)) D.fail('Choose income, expenses or money flow.');
  const records = name === 'income' ? data.income.collections.map(r => ({ client: r.client, project: r.title, category: W.category(r), purpose: r.stageKey, currency: r.currency, date: r.date, gross: r.amount, processing_fee: r.fee, net: r.net, reference: r.reference })) : name === 'expenses' ? data.selectedExpenses.map(e => ({ description: e.description, date: D.day(e.expense_date), currency: e.currency, amount: e.amount, paid: e.paid, remaining: e.remaining, recipient: e.recipient_name || e.payer_name, funding_pool: e.funding_pool || 'historical_unclassified', status: e.status, reference: e.external_reference })) : data.moneyFlow.map(r => ({ date: r.date, account: r.account, currency: r.currency, kind: r.kind, amount: r.amount, gross: r.gross, fee: r.fee, reference: r.reference, description: r.description }));
  if (req.query.format === 'xlsx') {
    const book = new (require('exceljs').Workbook)(), sheet = book.addWorksheet(name), keys = [...new Set(records.flatMap(Object.keys))];
    sheet.columns = keys.map(key => ({ key, header: key.replaceAll('_', ' '), width: 24 }));
    for (const row of records) sheet.addRow(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v == null ? '' : v])));
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    const notes = book.addWorksheet('Report information'); notes.addRows([['From', data.filters.from], ['Through', data.filters.to], ['Currency', data.filters.currency], ['Note', 'Confirmed collections are separate from company shares. Account transfers are not income.']]);
    return res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="finance-${name}.xlsx"` }).send(Buffer.from(await book.xlsx.writeBuffer()));
  }
  if (req.query.format === 'pdf') {
    const PDF = require('pdfkit'), pdf = new PDF({ margin: 36, size: 'A4', layout: 'landscape' });
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="finance-${name}.pdf"` }); pdf.pipe(res);
    pdf.fontSize(16).text(`ZeroOne — ${name === 'flow' ? 'Money flow' : name}`); pdf.moveDown().fontSize(10).text(`${data.filters.from} to ${data.filters.to} / ${data.filters.currency}`);
    for (const row of records) { pdf.moveDown().fontSize(9).text(Object.entries(row).filter(([, v]) => v != null).map(([key, value]) => `${key.replaceAll('_', ' ')}: ${String(value).replaceAll('₱', 'PHP ')}`).join(' / ')); }
    if (!records.length) pdf.moveDown().text('No matching transactions.'); pdf.end(); return;
  }
  res.json({ name, filters: data.filters, records });
}));
module.exports = router;
