const router = require('express').Router();
const { Op } = require('sequelize');
const { BillingStatement, Quotation, Client } = require('../models');
const { sequelize } = require('../config/database');
const { requireAuth, requireRole, roles } = require('../middleware/auth');
const { subscriptionDocument, serializeBill } = require('../utils/billing');
const { billingStatus, manilaDate, requireBillDelivery } = require('../utils/billing-status');
const { recordBilling } = require('../utils/record-activity');
const { renderBillingPdf } = require('../utils/billing-pdf');
router.use(requireAuth, requireRole([roles.ADMIN, roles.SUPERADMIN]));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.post('/delete', async (req, res, next) => {
  try {
    const { ids, confirmed, remarks } = req.body || {};
    return res.json(await require('../utils/billing-deletion').deleteBilling(ids, req.user.sub, confirmed, remarks));
  } catch (error) { return next(error); }
});
router.get('/deletion-history', async (req, res, next) => {
  try { return res.json(await require('../utils/billing-deletion-history').list(req.query.page)); }
  catch (error) { return next(error); }
});
router.post('/deletion-history/:id/remarks', async (req, res, next) => {
  try { return res.status(201).json(await require('../utils/billing-deletion-history').addRemark(req.params.id, req.user.sub, req.body?.remark)); }
  catch (error) { return next(error); }
});
router.get('/payment-reminders', async (req, res, next) => {
  try {
    const rows = await BillingStatement.findAll({ where: { paidAt: null, 'document.dueOn': { [Op.lte]: manilaDate() } }, order: [['id', 'DESC']], logging: false });
    const due = rows.filter(row => billingStatus(row).needsPaymentReview);
    const clients = await Client.findAll({ where: { id: { [Op.in]: [...new Set(due.map(row => row.clientId).filter(Boolean))] } }, attributes: ['id', 'type'], logging: false });
    return res.json({ count: due.length, statements: due.map(row => ({ ...serializeBill(row), clientType: clients.find(client => client.id === row.clientId)?.type })) });
  } catch (error) { return next(error); }
});
router.post('/:id/paid', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id) || req.body?.confirmed !== true) return res.status(400).json({ message: 'Confirm that payment has been received and verified.' });
    const statement = await sequelize.transaction({ logging: false }, async transaction => {
      const row = await BillingStatement.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE, logging: false });
      if (!row) throw Object.assign(new Error('Billing statement not found.'), { statusCode: 404 });
      const wasPaid = Boolean(row.paidAt);
      const hadDetails = Boolean(row.paymentDetails);
      const details = await require('../utils/billing-payment-details').recordPaymentDetails(row, req.body.paymentDetails, req.user.sub, transaction);
      if (!wasPaid) await row.update({ paidAt: new Date(), paidBy: String(req.user.sub), shareToken: null }, { transaction, logging: false });
      const confirmation = await require('../utils/billing-finance').confirmBillingCollection(row, transaction);
      if (!wasPaid || !hadDetails) await recordBilling(row, req.user.sub, wasPaid ? 'billing.payment_details_saved' : 'billing.payment_confirmed',
        transaction, { amount: confirmation.amount, reference: details.reference, payment_date: details.paymentDate });
      return serializeBill(row);
    });
    return res.json({ statement, message: 'Billing statement marked as paid and reflected in Finance.' });
  } catch (error) { return next(error); }
});
router.get('/clients',async(req,res,next)=>{try{return res.json({clients:await require('../utils/client-billing').clients()});}catch(e){next(e);}});
router.get('/manual/options', async (req, res, next) => {
  try { return res.json(await require('../utils/manual-project-billing').options()); }
  catch (error) { return next(error); }
});
router.get('/manual/projects', async (req, res, next) => {
  try { return res.json({ projects: await require('../utils/manual-project-billing').projects(req.query.clientId) }); }
  catch (error) { return next(error); }
});
router.post('/manual', async (req, res, next) => {
  try {
    const { statement, projectId, created, upgrade } = await require('../utils/manual-project-billing').create(req.body || {}, { id: req.user.sub });
    return res.status(created ? 201 : 200).json({ statement: serializeBill(statement), projectId, message: upgrade ? 'Upgrade bill saved to the existing project.' : 'Manual bill and project saved.' });
  } catch (error) { return next(error); }
});
router.get('/subscriptions', async (req, res, next) => {
  try {
    const rows = await Quotation.findAll({ order: [['id', 'DESC']], logging: false });
    const subscriptions = [];
    for (const row of rows) {
      let document; try { document = subscriptionDocument(row); } catch { continue; }
      if (document.quoteType === 'pos') continue;
      const previous = await BillingStatement.findOne({ where: { quotationId: row.id }, order: [['period', 'DESC']], logging: false });
      subscriptions.push({ id: row.id, reference: `ZO-${new Date(row.createdAt).getUTCFullYear()}-${String(row.id).padStart(5, '0')}`, clientName: document.clientName, clientEmail: document.clientEmail, title: document.title, currency: document.currency, recurringTotal: document.recurringTotal, goLiveOn: previous?.document.goLiveOn || '', lastBilledPeriod: previous?.period || '' });
    }
    for (const subscription of await require('../utils/pos-subscriptions').listPosSubscriptions()) {
      const previous = await BillingStatement.findOne({ where: { quotationId: subscription.id }, order: [['period', 'DESC']], logging: false });
      subscriptions.push({ ...subscription, goLiveOn: previous?.document.goLiveOn || '', lastBilledPeriod: previous?.period || '' });
    }
    return res.json({ subscriptions });
  } catch (error) { return next(error); }
});
router.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const search = String(req.query.search || '').trim().slice(0, 180);
    const where = search ? { [Op.or]: [{ 'document.clientName': { [Op.like]: `%${search}%` } }, { period: { [Op.like]: `%${search}%` } }, { 'document.title': { [Op.like]: `%${search}%` } }] } : {};
    if(req.query.clientId){if(!/^[a-f0-9]{64}$/.test(req.query.clientId))return res.status(400).json({message:'Choose a registered client.'});where.clientId=req.query.clientId;}
    if(req.query.period){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.period))return res.status(400).json({message:'Choose a billing month.'});where.period=req.query.period;}
    const { rows, count } = await BillingStatement.findAndCountAll({ where, order: [['id', 'DESC']], limit: 20, offset: (page - 1) * 20, logging: false });
    const clients=await Client.findAll({where:{id:{[Op.in]:rows.map(row=>row.clientId).filter(Boolean)}},logging:false});
    const blocked = await require('../utils/billing-deletion').blockedBillingDeletionIds(rows);
    return res.json({ statements: rows.map(row => ({
      ...serializeBill(row), clientType: clients.find(client => client.id === row.clientId)?.type,
      canDelete: !blocked.has(row.id), ...require('../utils/billing-edit').editOptions(row, blocked.has(row.id))
    })), total: count, page });
  } catch (error) { return next(error); }
});
router.post('/', async (req, res, next) => {
  try {
    const row=await require('../utils/client-billing').create(req.body||{},{id:req.user.sub});
    return res.status(201).json({statement:serializeBill(row),message:'Billing statement saved in the client record.'});
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') return res.status(409).json({ message: 'A bill already exists for this subscription and month. Download it from the saved billing list.' });
    return next(error);
  }
});
router.post('/:id/preview', async (req, res, next) => {
  try {
    const bill = await require('../utils/billing-edit').edit(req.params.id, req.body, req.user.sub, { preview: true });
    return res.type('application/pdf').send(await renderBillingPdf(bill));
  } catch (error) { return next(error); }
});
router.patch('/:id', async (req, res, next) => {
  try { return res.json(await require('../utils/billing-edit').edit(req.params.id, req.body, req.user.sub)); }
  catch (error) { return next(error); }
});
router.patch('/:id/client',async(req,res,next)=>{
 try{
  if(!/^\d+$/.test(req.params.id)||req.body?.confirmed!==true||!/^[a-f0-9]{64}$/.test(req.body?.clientId||'')) return res.status(400).json({message:'Confirm the saved client for this statement.'});
  const statement=await sequelize.transaction({logging:false},async transaction=>{
   const row=await BillingStatement.findByPk(req.params.id,{transaction,lock:transaction.LOCK.UPDATE,logging:false});
   const client=await Client.findByPk(req.body.clientId,{transaction,logging:false});
   if(!row||!client)throw Object.assign(new Error('Select an existing statement and registered client.'),{statusCode:404});
   if(row.clientId||row.quotationId)throw Object.assign(new Error('This statement is already assigned to a client or quotation.'),{statusCode:409});
   await row.update({clientId:client.id},{transaction,logging:false});
   await recordBilling(row, req.user.sub, 'billing.linked', transaction);
   return serializeBill(row);
  });res.json({statement,message:'Existing statement linked to the client record. Original billing document preserved.'});
 }catch(e){next(e);}
});
router.post('/:id/share', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Choose a saved billing statement.' });
    const bill = await sequelize.transaction({ logging: false }, async transaction => {
      const row = await BillingStatement.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE, logging: false });
      if (!row) throw Object.assign(new Error('Billing statement not found.'), { statusCode: 404 });
      requireBillDelivery(row);
      if (!row.shareToken) {
        await row.update({ shareToken: require('crypto').randomBytes(32).toString('hex') }, { transaction, logging: false });
        await recordBilling(row, req.user.sub, 'billing.shared', transaction);
      }
      return serializeBill(row);
    });
    return res.json({ statement: bill });
  } catch (error) { return next(error); }
});
router.delete('/:id/share', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Choose a saved billing statement.' });
    const statement = await sequelize.transaction({ logging: false }, async transaction => {
      const row = await BillingStatement.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE, logging: false });
      if (!row) throw Object.assign(new Error('Billing statement not found.'), { statusCode: 404 });
      if (row.shareToken) {
        await row.update({ shareToken: null }, { transaction, logging: false });
        await recordBilling(row, req.user.sub, 'billing.unshared', transaction);
      }
      return serializeBill(row);
    });
    return res.json({ statement, message: 'Client link disabled.' });
  } catch (error) { return next(error); }
});
router.post('/:id/send', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Choose a saved billing statement.' });
    const recipient = typeof req.body?.recipient === 'string' ? req.body.recipient.trim() : '';
    if (recipient.length > 180 || !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(recipient)) return res.status(400).json({ message: 'Enter one valid client email address.' });
    const cc = req.body?.cc;
    require('../utils/billing-email').billingCcRecipients(cc, recipient);
    const note = req.body?.note || '';
    if (typeof note !== 'string' || note.length > 5000) return res.status(400).json({ message: 'Your message must be up to 5,000 characters.' });
    const result = await require('../utils/billing-delivery').deliver(req.params.id, {
      recipient, cc, note: note.trim(), actorId: req.user.sub, previousSentAt: req.body.previousSentAt || null
    });
    return res.json({ ...result, message: `Billing statement submitted to Microsoft 365 for ${recipient} from billing@zerooneitinc.com.` });
  } catch (error) { return next(error); }
});
router.get('/:id/pdf', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Choose a saved billing statement.' });
    const row = await BillingStatement.findByPk(req.params.id, { logging: false });
    if (!row) return res.status(404).json({ message: 'Billing statement not found.' });
    const bill = serializeBill(row), pdf = await renderBillingPdf(bill);
    return res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${bill.reference}.pdf"` }).send(pdf);
  } catch (error) { return next(error); }
});
module.exports = router;
