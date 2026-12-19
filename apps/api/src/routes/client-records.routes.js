const router = require('express').Router();
const { Op } = require('sequelize');
const { Quotation, BillingStatement, Client } = require('../models');
const { requireAuth, requireRole, roles } = require('../middleware/auth');
const { clientRecords, clientId } = require('../utils/client-records');
const { serializeBill } = require('../utils/billing');
const { canDeleteClient, removeClient } = require('../utils/client-deletion');
const uploadContract = require('multer')({ storage: require('multer').memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 1, fieldSize: 64 * 1024 } }).single('contract');
const contractUpload = (req, res, next) => uploadContract(req, res, error => error ? res.status(400).json({ message: error.code === 'LIMIT_FILE_SIZE' ? 'PDF contracts must be 2 MB or smaller.' : 'Upload one PDF contract with valid registration details.' }) : next());
router.use(requireAuth, requireRole([roles.ADMIN, roles.SUPERADMIN]));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const contactFields = [['clientName', 180], ['clientEmail', 180], ['contactPerson', 180], ['clientAddress', 2000]];
function contactDetails(input, existing = {}) {
  const fail = message => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Enter valid client details.');
  const details = {};
  for (const [key, max] of contactFields) {
    const value = Object.hasOwn(input, key) ? input[key] : existing[key];
    if (value != null && typeof value !== 'string') fail('Client details must be text.');
    details[key] = (value || '').trim();
    if (details[key].length > max) fail(`${key} exceeds ${max} characters.`);
  }
  details.clientEmail = details.clientEmail.toLowerCase();
  if (!details.clientName || !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(details.clientEmail)) fail('Enter a client name and valid email address.');
  return details;
}
async function records(req) {
  const type = req.query.type || 'subscription';
  if (!['all', 'client', 'subscription', 'project', 'solutions', 'hybrid'].includes(type)) throw Object.assign(new Error('Choose all clients or a valid solution type.'), { statusCode: 400 });
  const rows = await Quotation.findAll({ order: [['updatedAt', 'DESC'], ['id', 'DESC']], logging: false });
  const clients = await Client.findAll({ paranoid: false, order: [['createdAt', 'DESC']], logging: false });
  const status = req.query.status || 'all';
  if (!['all', 'active', 'inactive'].includes(status)) throw Object.assign(new Error('Choose All, Active, or Inactive clients.'), { statusCode: 400 });
  const aliases = await require('../finance/db').rows('SELECT * FROM client_section_aliases');
  return clientRecords(rows, type, String(req.query.search || '').slice(0, 180), clients, aliases).filter(client => status === 'all' || client.isActive === (status === 'active'));
}
router.post('/', contractUpload, async (req, res, next) => {
  try {
    if (req.is('multipart/form-data')) {
      try { req.body = JSON.parse(req.body.payload); }
      catch { return res.status(400).json({ message: 'Enter valid client registration details.' }); }
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ message: 'Enter valid client registration details.' });
    const directoryOnly = req.body.type == null || req.body.type === 'client';
    if (directoryOnly && (req.body.registration || req.body.billingProfile || req.body.contractStartedOn || req.body.subscriptionSolution || req.file)) return res.status(400).json({ message: 'Add only client and company details here. Create agreements and payment terms in Projects.' });
    const inPerson = require('../utils/in-person-client');
    const registration = directoryOnly ? null : inPerson.registration(req.body?.registration, req.user.sub);
    if (req.file && !registration) return res.status(400).json({ message: 'Select in-person contract registration before attaching a signed contract.' });
    const contractFile = await inPerson.validateFile(req.file);
    const type = directoryOnly ? 'client' : req.body?.type;
    if (!['client', 'subscription', 'project', 'solutions', 'hybrid'].includes(type)) return res.status(400).json({ message: 'Choose Custom Development, Subscription-Based Solutions, or Hybrid Solutions.' });
    const subscriptionSolution = type === 'solutions' ? req.body.subscriptionSolution ?? 'pos' : type === 'subscription' ? req.body.subscriptionSolution || null : null;
    if (subscriptionSolution && !(await require('../master-data/service').systems()).some(system=>system.id===subscriptionSolution && system.category === (['subscription','hybrid'].includes(type) ? 'custom' : 'subscription'))) return res.status(400).json({ message: 'Choose a subscription system registered in Master Data.' });
    if (req.body.billingProfile?.systemId && (!['subscription','hybrid'].includes(type) || !(await require('../master-data/service').systems()).some(system => system.id === req.body.billingProfile.systemId && system.category === 'custom'))) return res.status(400).json({ message: 'Choose a custom subscription solution from Master Data.' });
    const contractStartedOn = req.body.contractStartedOn === '' ? null : req.body.contractStartedOn ?? null;
    if (contractStartedOn !== null && (typeof contractStartedOn !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(contractStartedOn) || !Number.isFinite(Date.parse(contractStartedOn)) || new Date(contractStartedOn).toISOString().slice(0, 10) !== contractStartedOn)) return res.status(400).json({ message: 'Enter a valid contract start date.' });
    const details = {
      ...contactDetails(req.body), subscriptionSolution, contractStartedOn,
      ...(req.body.billingProfile ? { billingProfile: require('../utils/client-billing').profile(req.body.billingProfile, type) } : {})
    };
    if (req.body.isActive !== undefined && typeof req.body.isActive !== 'boolean') return res.status(400).json({ message: 'Client status must be Active or Inactive.' });
    details.isActive = req.body.isActive ?? true;
    const client = await require('../config/database').sequelize.transaction({logging:false}, async transaction => {
      if (directoryOnly) {
        const normalize = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
        const saved = await Client.findAll({ transaction, lock: transaction.LOCK.UPDATE, logging: false });
        if (saved.some(c => normalize(c.clientName) === normalize(details.clientName) && normalize(c.clientEmail) === details.clientEmail)) throw Object.assign(new Error('This client is already registered. Open its existing record.'), { statusCode: 409 });
      }
      const sections = require('../utils/client-sections');
      const identity = clientId(type, details.clientName, details.clientEmail);
      const canonical = await sections.resolve(type, details.clientName, details.clientEmail, transaction);
      const existing = await Client.findByPk(canonical, {paranoid:false,transaction,lock:transaction.LOCK.UPDATE,logging:false});
      let saved;
      if (existing?.deletedAt) { await existing.restore({transaction,logging:false}); await existing.update({type,...details},{transaction,logging:false}); saved=existing; }
      else if (existing) throw Object.assign(new Error('This client is already registered. Open its existing record or transfer its section.'),{statusCode:409});
      else saved=await Client.create({id:identity,type,...details},{transaction,logging:false});
      await sections.claim(identity,saved.id,transaction);
      await require('../finance/db').audit({ id: req.user.sub }, existing ? 'client.restored' : 'client.created',
        'client', saved.id, null, { name: saved.clientName }, 'Client record saved', transaction);
      await inPerson.attach(saved, registration, contractFile, { id: req.user.sub }, transaction);
      return saved;
    });
    if (!directoryOnly) {
      await require('../utils/client-billing').linkLegacy(client);
      await require('../finance/workflow-projects').sync({ id: req.user.sub });
    }
    return res.status(201).json({ client, message: 'Client added successfully.' });
  } catch (error) { return next(error); }
});
router.get('/', async (req, res, next) => {
  try {
    const groups = await records(req);
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    return res.json({ clients: groups.slice((page - 1) * 20, page * 20).map(({ quotations, ...group }) => ({ ...group, quotationCount: quotations.length, acceptedCount: quotations.filter(q => q.response?.current && q.response.action === 'accept').length, signedCount: quotations.filter(q => q.response?.current && q.response.signedAt).length + (group.registration?.method === 'in_person' ? 1 : 0), latestProject: quotations[0]?.title || group.billingProfile?.title })), total: groups.length, page });
  } catch (error) { return next(error); }
});
async function attachClientContract(req, res, next) {
  try {
    if (!/^[a-f0-9]{64}$/.test(req.params.id)) return res.status(404).json({ message: 'Client record not found.' });
    const inPerson = require('../utils/in-person-client');
    const file = await inPerson.validateFile(req.file);
    if (!file) return res.status(400).json({ message: 'Choose a PDF contract.' });
    await require('../config/database').sequelize.transaction({ logging: false }, async transaction => {
      const client = await Client.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE, logging: false });
      if (!client) throw Object.assign(new Error('Client record not found.'), { statusCode: 404 });
      const allowed = req.path.endsWith('/in-person-contract') ? ['in_person'] : ['in_person', 'existing_agreement'];
      if (!allowed.includes(client.registration?.method)) throw Object.assign(new Error('Contract upload is available for manually added agreements. Online agreements use their quotation and signing workflow.'), { statusCode: 409 });
      if (client.registration.contractFileId) throw Object.assign(new Error('A contract is already attached. The existing record is preserved.'), { statusCode: 409 });
      await inPerson.attach(client, client.registration, file, { id: req.user.sub }, transaction);
    });
    res.json({ message: 'Contract uploaded to the client record.' });
  } catch (error) { next(error); }
}
router.post('/:id/in-person-contract', contractUpload, attachClientContract);
router.post('/:id/contract', contractUpload, attachClientContract);
router.patch('/:id/section', async (req,res,next) => {
  try { return res.json(await require('../utils/client-sections').transfer(req.params.id,req.body||{}, {id:req.user.sub})); }
  catch(error){ return next(error); }
});
router.get('/:id/details/history', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!/^[a-f0-9]{64}$/.test(id) || !await Client.findByPk(id, { attributes: ['id'], logging: false })) {
      return res.status(404).json({ message: 'Client record not found.' });
    }
    const activity = require('../utils/record-activity');
    const projects = (await require('../finance/workflow-projects').projects()).filter(project => project.client_id === id);
    const result = await activity.list('client', id, req.query.page, projects);
    const deleted = result.entries.filter(row => row.action === 'billing.deleted');
    const bills = await require('../utils/billing-deletion-history').deletionEntries(
      deleted.map(row => ({ ...row, data: row.after }))
    );
    const byId = new Map(bills.map(bill => [bill.id, bill]));
    const entries = result.entries.map(row => row.action === 'billing.deleted' ? byId.get(row.id) : activity.entry(row, (action, before, after) => {
      if (action === 'client.details_updated') return contactFields.filter(([key]) => (before[key] ?? '') !== (after[key] ?? ''))
        .map(([field]) => ({ field, before: before[field] ?? '', after: after[field] ?? '' }));
      if (action === 'client.status_changed') return [{ field: 'isActive', label: 'Status',
        before: before.isActive ? 'Active' : 'Inactive', after: after.isActive ? 'Active' : 'Inactive' }];
      return undefined;
    }));
    return res.json({ ...result, entries });
  } catch (error) { return next(error); }
});
router.post('/:id/details/notes', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!/^[a-f0-9]{64}$/.test(id)) return res.status(404).json({ message: 'Client record not found.' });
    const D = require('../finance/db');
    const note = D.text(req.body?.note, 'work note', 2000);
    await D.sequelize.transaction({ logging: false }, async transaction => {
      const client = await Client.findByPk(id, { attributes: ['id'], transaction, lock: transaction.LOCK.UPDATE, logging: false });
      if (!client) D.fail('Client record not found.', 404);
      await D.audit({ id: req.user.sub }, 'client.work_note', 'client', id, null, { note }, 'Internal work note posted', transaction);
    });
    return res.status(201).json({ message: 'Work note posted.' });
  } catch (error) { return next(error); }
});
router.patch('/:id/details', async (req, res, next) => {
  try {
    if (!/^[a-f0-9]{64}$/.test(req.params.id)) return res.status(404).json({ message: 'Client record not found.' });
    const D = require('../finance/db');
    const sections = require('../utils/client-sections');
    const client = await D.sequelize.transaction({ logging: false }, async transaction => {
      const records = await Client.findAll({ paranoid: false, transaction, lock: transaction.LOCK.UPDATE, logging: false });
      const record = records.find(row => row.id === req.params.id && !row.deletedAt);
      if (!record) D.fail('Client record not found.', 404);
      const details = contactDetails(req.body, record);
      const original = clientId('client', record.clientName, record.clientEmail);
      const updated = clientId('client', details.clientName, details.clientEmail);
      if (original !== updated) {
        const identity = clientId(record.type, details.clientName, details.clientEmail);
        if (records.some(row => row.id !== record.id && (row.id === identity || clientId('client', row.clientName, row.clientEmail) === updated))) {
          D.fail('This client is already registered. Open its existing record.', 409);
        }
        await sections.claim(clientId(record.type, record.clientName, record.clientEmail), record.id, transaction);
        await sections.claim(identity, record.id, transaction);
      }
      const before = Object.fromEntries(contactFields.map(([key]) => [key, record[key]]));
      if (contactFields.some(([key]) => before[key] !== details[key])) {
        await record.update(details, { transaction, logging: false });
        await D.audit({ id: req.user.sub }, 'client.details_updated', 'client', record.id, before, details, 'Client contact details updated', transaction);
      }
      return { id: record.id, ...details };
    });
    return res.json({ client, message: 'Client details updated.' });
  } catch (error) { return next(error); }
});
router.patch('/:id/status', async (req, res, next) => {
  try {
    if (!/^[a-f0-9]{64}$/.test(req.params.id)) return res.status(404).json({ message: 'Client record not found.' });
    if (typeof req.body?.isActive !== 'boolean') return res.status(400).json({ message: 'Choose Active or Inactive.' });
    const type = req.body?.type;
    if (!['client', 'subscription', 'project', 'solutions', 'hybrid'].includes(type)) return res.status(400).json({ message: 'Choose a valid client payment type.' });
    const group = (await records({ query: { type } })).find(row => row.id === req.params.id);
    if (!group) return res.status(404).json({ message: 'Client record not found.' });
    const D = require('../finance/db');
    const client = await D.sequelize.transaction({ logging: false }, async transaction => {
      const [record, created] = await Client.findOrCreate({ where: { id: group.id }, defaults: {
        type, clientName: group.clientName, clientEmail: group.clientEmail, contactPerson: group.contactPerson,
        clientAddress: group.clientAddress, isActive: group.isActive
      }, transaction, logging: false, lock: transaction.LOCK.UPDATE });
      const previous = record.isActive;
      if (created || previous !== req.body.isActive) {
        await record.update({ isActive: req.body.isActive }, { transaction, logging: false });
        await D.audit({ id: req.user.sub }, 'client.status_changed', 'client', record.id, { isActive: previous },
          { isActive: record.isActive }, 'Client status changed', transaction);
      }
      return record;
    });
    return res.json({ client: { ...group, isActive: client.isActive }, message: `Client marked ${client.isActive ? 'Active' : 'Inactive'}.` });
  } catch (error) { return next(error); }
});
router.patch('/:id/billing',async(req,res,next)=>{try{const billingProfile=await require('../utils/client-billing').saveProfile(req.params.id,req.body,{id:req.user.sub});res.json({billingProfile,message:'Client billing settings saved.'});}catch(e){next(e);}});
router.patch('/:id/billing-schedule/:projectId', async (req, res, next) => {
  try {
    const actor = await require('../finance/policy').ownerFor(req.user.sub);
    const schedule = await require('../master-data/project-billing-schedules').save(actor, req.params.id, req.params.projectId, req.body || {});
    res.json({ schedule, message: schedule.enabled ? 'Automatic billing schedule saved.' : 'Automatic billing turned off.' });
  } catch (error) { next(error); }
});
router.get('/:id/documents/:fileId', async (req, res, next) => {
  try {
    const file = await require('../utils/client-documents').download(req.params.id, req.params.fileId);
    res.set('Content-Type', 'application/pdf');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Disposition', `attachment; filename="${file.name.replace(/[^a-zA-Z0-9._ -]/g, '_')}"`);
    return res.send(file.data);
  } catch (error) { return next(error); }
});
router.get('/directory', async (req, res, next) => {
  try {
    const clients = await Client.findAll({ order: [['clientName', 'ASC']], logging: false });
    res.json({ clients: clients.map(c => ({ id: c.id, type: c.type, clientName: c.clientName, clientEmail: c.clientEmail, clientAddress: c.clientAddress, contactPerson: c.contactPerson, isActive: c.isActive })) });
  } catch (error) { next(error); }
});
router.get('/:id/quotation-projects', async (req, res, next) => {
  try {
    const id = req.params.id;
    const client = /^[a-f0-9]{64}$/.test(id) && await Client.findByPk(id, { attributes: ['isActive', 'billingProfile', 'subscriptionSolution'], logging: false });
    if (!client?.isActive) return res.status(404).json({ message: 'Active client record not found.' });
    const D = require('../finance/db');
    const [projects, systems] = await Promise.all([
      D.rows(`SELECT p.*, q.document AS quotation_document FROM finance_projects p
        LEFT JOIN quotations q ON q.id=p.quotation_id WHERE p.client_id=:id AND p.status<>'closed' ORDER BY p.title,p.id`, { id }),
      require('../master-data/service').systems()
    ]);
    const customSystemIds = new Set(systems.filter(system => system.category === 'custom').map(system => system.id));
    const { configuration } = require('../finance/workflow-projects');
    res.json({ projects: projects.map(project => {
      const { systemId } = configuration(project, client, { document: D.json(project.quotation_document) });
      return { id: project.id, title: project.title, ...(customSystemIds.has(systemId) ? { systemId } : {}) };
    }) });
  } catch (error) { next(error); }
});
router.delete('/:id', async (req, res, next) => {
  try {
    if (req.body?.confirmed !== true) return res.status(400).json({ message: 'Confirm client deletion.' });
    return res.json(await removeClient(req.params.id, req.user));
  } catch (error) { return next(error); }
});
router.get('/:id', async (req, res, next) => {
  try {
    if (!/^[a-f0-9]{64}$/.test(req.params.id)) return res.status(404).json({ message: 'Client record not found.' });
    const group = (await records(req)).find(row => row.id === req.params.id);
    if (!group) return res.status(404).json({ message: 'Client record not found.' });
    const bills=await BillingStatement.findAll({where:{[Op.or]:[{clientId:group.id},...(group.quotations.length?[{quotationId:{[Op.in]:group.quotations.map(q=>q.id)}}]:[])]},order:[['id','DESC']],logging:false});
    const registered=await Client.findByPk(group.id,{logging:false});
    const projectSummary = registered ? await require('../finance/workflow').clientSummary(group.id) : [];
    const actor = registered ? await require('../finance/policy').ownerFor(req.user.sub) : null;
    const canManageFinance = Boolean(actor?.is_active && actor.owner_key === 'alriza');
    const [finance, billingSchedules] = await Promise.all([
      registered ? require('../finance/client-links').summary(actor, group.id, bills, projectSummary) : null,
      canManageFinance ? require('../master-data/project-billing-schedules').forClient(group.id) : []
    ]);
    return res.json({client:{...group,registered:Boolean(registered),billingEligible:registered?await require('../master-data/service').billingAllowed(registered):false},projectSummary,canManageFinance,canDeleteClient: Boolean(registered && canDeleteClient(req.user)),billingSchedules,finance,documents:registered?await require('../utils/client-documents').list(group.id):[],statements:bills.map(serializeBill),billingSources:registered?await require('../utils/client-billing').sources(registered):[]});
  } catch (error) { return next(error); }
});
module.exports = router;
