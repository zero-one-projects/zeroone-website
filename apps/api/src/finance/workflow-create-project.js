const D = require('./db');
const { Client } = require('../models');

async function options(actor) {
  require('./entry-controls').financeActor(actor);
  return {
    clients: (await Client.findAll({ where: { isActive: true }, order: [['clientName', 'ASC']], logging: false })).map(c => ({ id: c.id, name: c.clientName, email: c.clientEmail })),
    systems: (await require('../master-data/service').systems()).filter(s => s.category === 'subscription'),
    banks: await D.rows("SELECT id,name,currency FROM finance_accounts WHERE kind='bank' AND is_active=1 ORDER BY name")
  };
}

async function prepare(actor, input, file = null) {
  require('./entry-controls').financeActor(actor);
  const contract = await require('../utils/in-person-client').validateFile(file);
  const clientId = D.text(input.clientId, 'client', 64);
  if (!/^[a-f0-9]{64}$/.test(clientId)) D.fail('Choose a client saved in Client Records.');
  const requestKey = require('./workflow-payments').key(input.requestKey);
  if (!['project', 'solutions', 'subscription', 'hybrid'].includes(input.type)) D.fail('Choose a solution type.');
  const mobileApp = input.mobileApp ?? 'none';
  if (!['included', 'none'].includes(mobileApp)) D.fail('Choose Mobile app or No mobile app.');
  const readySystem = input.type === 'solutions' ? (await require('../master-data/service').systems()).find(s => s.id === input.systemId && s.category === 'subscription') : null;
  if (input.type === 'solutions' && !readySystem) D.fail('Choose a ready-made subscription solution from Master Data.');
  const title = readySystem ? readySystem.name : D.text(input.title, 'project title', 180);
  const rushFee = D.money(D.cents(input.rushFee === '' || input.rushFee == null ? '0' : input.rushFee));
  const additionalFeatures = input.additionalFeatures || 'none';
  if (!require('../../../web/src/utils/projectExtras.mjs').additionalFeatureOptions.some(([key]) => key === additionalFeatures)) D.fail('Choose a valid additional feature option.');
  const currency = D.currency(input.currency);
  const milestones = require('../../../web/src/utils/developmentTerms.mjs').defaultMilestones().map(m => ({ ...m, percentage: input[m.id + 'Percentage'] ?? m.percentage }));
  const profile = require('../utils/client-billing').profile({ ...input, systemId: readySystem?.id || null, title, currency, milestones, channel: input.monthlyMethod === 'external' ? 'website' : 'manual' }, input.type);
  if (!['zeroone', 'external'].includes(input.monthlyMethod || 'zeroone')) D.fail('Choose the monthly billing location.');
  const total = D.money(D.cents(profile.developmentFee) + D.cents(rushFee));
  if (!Number(total) && !profile.monthlyFee) D.fail('Enter an agreed project price or monthly fee.');
  return { contract, clientId, requestKey, mobileApp, readySystem, title, rushFee, additionalFeatures, currency, profile, total };
}
async function attachContract(actor, projectId, clientId, contract, tx) {
  const fileId = D.id();
  await D.run(`INSERT INTO finance_files (id,owner_id,name,mime,sha256,data) VALUES (:id,:owner,:name,'application/pdf',:hash,:data)`, { id: fileId, owner: actor.id, name: contract.fileName, hash: contract.sha256, data: contract.data }, tx);
  for (const source of [`PROJECT:${projectId}:CONTRACT`, require('../utils/client-documents').sourceKey(clientId)]) await D.run('INSERT INTO finance_source_documents (source_key,file_id,attached_by) VALUES (:source,:file,:actor)', { source, file: fileId, actor: actor.id }, tx);
  return { id: fileId, fileName: contract.fileName, sha256: contract.sha256, downloadPath: `/api/admin/clients/${clientId}/documents/${fileId}` };
}
async function create(actor, input, file = null) {
  const { contract, clientId, requestKey, mobileApp, readySystem, title, rushFee, additionalFeatures, currency, profile, total } = await prepare(actor, input, file);
  return D.sequelize.transaction({ logging: false }, async tx => {
    const client = await Client.findByPk(clientId, { transaction: tx, lock: tx.LOCK.UPDATE, logging: false });
    if (!client || !client.isActive) D.fail('Choose an active client saved in Client Records.');
    const prior = (await D.rows('SELECT id,configuration FROM finance_projects WHERE client_id=:client', { client: client.id }, tx)).find(p => D.json(p.configuration)?.creationRequestKey === requestKey);
    if (prior) return { id: prior.id };
    if (!contract) D.fail('Upload a contract PDF to add this project.');
    const systemId = input.type === 'subscription' ? await require('../master-data/service').ensureCustomSystem(actor, title, tx) : readySystem?.id || null;
    const receivingAccountId = await require('./corporate-banks').projectBank(currency, input.receivingAccountId, tx);
    const id = D.id(), configuration = { ...profile, receivingAccountId, rushFee, additionalFeatures, ...(systemId ? { systemId } : {}), mobileApp, independentAgreement: true, origin: 'in_person', creationRequestKey: requestKey, monthlyMethod: input.monthlyMethod || 'zeroone' };
    configuration.contractFile = await attachContract(actor, id, client.id, contract, tx);
    const model = input.type;
    await D.run(`INSERT INTO finance_projects (id,client_id,document_hash,title,model,currency,contract_value,status,shares,configuration,go_live_on) VALUES (:id,:client,:hash,:title,:model,:currency,:total,'approved',:shares,:configuration,:live)`, { id, client: client.id, hash: require('../utils/quotation-response').documentHash(configuration), title, model, currency, total, shares: JSON.stringify(require('./engine').defaultShares), configuration: JSON.stringify(configuration), live: profile.goLiveOn || null }, tx);
    for (const owner of await require('./service').owners(tx)) await D.run('INSERT INTO project_assignments (project_id,user_id) VALUES (:id,:user)', { id, user: owner.id }, tx);
    await D.audit(actor, 'project.in_person_created', 'project', id, null, { clientId: client.id, type: input.type, ...configuration }, 'Record an in-person agreement for an existing client.', tx, id);
    return { id };
  });
}
async function update(actor, projectId, input, file = null) {
  const next = await prepare(actor, input, file);
  return D.sequelize.transaction({ logging: false }, async tx => {
    const before = await D.one('SELECT * FROM finance_projects WHERE id=:id FOR UPDATE', { id: projectId }, tx);
    if (!before) D.fail('Project not found.', 404);
    if (before.quotation_id) D.fail('This project belongs to an approved quotation. Edit its agreement through the quotation workflow.', 409);
    const saved = D.json(before.configuration) || {};
    if (saved.manualBillingType) D.fail('This project’s agreement details come from its saved manual bill.', 409);
    if (saved.lastUpdateRequestKey === next.requestKey) return { id: projectId };
    if (!input.expectedHash || input.expectedHash !== before.document_hash) D.fail('This project has changed. Reopen it before saving your edits.', 409);
    const P = require('./workflow-projects'), current = await P.project(projectId, tx);
    const client = await Client.findByPk(next.clientId, { transaction: tx, lock: tx.LOCK.UPDATE, logging: false });
    if (!client || (!client.isActive && client.id !== before.client_id)) D.fail('Choose an active client saved in Client Records.');
    const bills = await D.rows('SELECT billing_id FROM finance_bill_project_links WHERE project_id=:id', { id: projectId }, tx);
    const historicalBills = await require('../models').BillingStatement.findAll({ where: { clientId: before.manual_client_id || '__none__', quotationId: null }, transaction: tx, logging: false });
    const receipts = (await P.collections(await P.projects(tx), tx)).filter(r => r.projectId === projectId);
    const activity = bills.length || historicalBills.length || receipts.length || await D.one('SELECT id FROM finance_distributions WHERE project_id=:id LIMIT 1', { id: projectId }, tx);
    const changed = (a, b) => String(a ?? '') !== String(b ?? '');
    const clientChanged = next.clientId !== before.client_id;
    if (clientChanged && current.upgradeQuotations.length) D.fail('This project has an approved upgrade quotation. Keep its existing client.', 409);
    if (clientChanged && (activity || before.manual_client_id || current.contractFile)) D.fail('This project already has client-linked billing or documents. Keep its existing client.', 409);
    const sameMoney = (a, b) => D.cents(a || '0') === D.cents(b || '0');
    const scheduleChanged = ['project','hybrid'].includes(current.group) && next.profile.milestones.some((m,i) => Number(m.percentage) !== Number(current.milestones[i]?.percentage));
    const termsChanged = clientChanged || changed(input.type, current.group) || changed(next.currency, current.currency) || !sameMoney(next.profile.developmentFee, current.basePrice) || !sameMoney(next.rushFee, current.rushFee) || !sameMoney(next.profile.monthlyFee, current.monthlyFee) || changed(next.profile.goLiveOn, current.goLiveOn) || changed(next.readySystem?.id || (input.type === 'subscription' ? current.systemId : ''), current.systemId) || scheduleChanged;
    if (current.rateSchedule.length && (changed(input.type, current.group) || changed(next.currency, current.currency) || !sameMoney(next.profile.monthlyFee, current.monthlyFee))) D.fail('This project has an approved POS rate schedule. Use a signed upgrade to change the subscription rate.', 409);
    if (activity && termsChanged) D.fail('Bills or payments already exist for this project. Keep its client, pricing, currency, solution, milestones and Go-Live date unchanged; existing financial records are preserved.', 409);
    if (input.paymentInstructions === undefined) next.profile.paymentInstructions = current.paymentInstructions;
    if (input.type === current.group && ['project','hybrid'].includes(current.group)) next.profile.milestones = next.profile.milestones.map((m,i) => ({ ...m, name: current.milestones[i]?.name || m.name, description: current.milestones[i]?.description || m.description }));
    const systemId = input.type === 'subscription' && activity && current.systemId ? current.systemId : input.type === 'subscription' ? await require('../master-data/service').ensureCustomSystem(actor, next.title, tx) : next.readySystem?.id || null;
    const bankChoice = input.receivingAccountId === undefined ? saved.receivingAccountId : input.receivingAccountId;
    const receivingAccountId = await require('./corporate-banks').projectBank(next.currency, bankChoice, tx);
    const configuration = { ...saved, ...next.profile, receivingAccountId, systemId, rushFee: next.rushFee, additionalFeatures: next.additionalFeatures, mobileApp: next.mobileApp, monthlyMethod: input.monthlyMethod || 'zeroone', lastUpdateRequestKey: next.requestKey, independentAgreement: true, origin: 'in_person' };
    if (next.contract) configuration.contractFile = await attachContract(actor, projectId, client.id, next.contract, tx);
    const hash = require('../utils/quotation-response').documentHash(configuration);
    await D.run('UPDATE finance_projects SET client_id=:client,title=:title,model=:model,currency=:currency,contract_value=:total,go_live_on=:live,configuration=:configuration,document_hash=:hash WHERE id=:id', { id: projectId, client: client.id, title: next.title, model: input.type, currency: next.currency, total: next.total, live: next.profile.goLiveOn || null, configuration: JSON.stringify(configuration), hash }, tx);
    await D.audit(actor, 'project.in_person_updated', 'project', projectId, { title: before.title, clientId: before.client_id, model: before.model, configuration: saved }, { title: next.title, clientId: client.id, model: input.type, configuration }, 'In-person project details updated; existing bills, contracts and payment history preserved.', tx, projectId);
    return { id: projectId };
  });
}
module.exports = { options, create, update };
