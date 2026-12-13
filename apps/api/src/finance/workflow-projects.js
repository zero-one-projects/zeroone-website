const D = require('./db'), E = require('./engine');
const { Client, Quotation, BillingStatement } = require('../models');
const { defaultMilestones, milestoneAmounts } = require('../../../web/src/utils/developmentTerms.mjs');
const group = model => ['pos', 'sync_court', 'solutions'].includes(model) ? 'solutions' : model;
function registrationOrigin(client, quote) {
  if (quote || client?.registration?.method === 'online') return 'online';
  if (client?.registration?.method === 'in_person') return 'in_person';
  if (client?.registration?.method === 'existing_agreement') return 'existing_agreement';
  return 'existing';
}
function configuration(project, client, quote) {
  const saved = D.json(project.configuration) || {}, profile = saved.independentAgreement ? saved : client?.billingProfile || {}, doc = quote?.document || {};
  const manual = !project.quotation_id;
  const basePrice = String(manual ? profile.developmentFee ?? project.contract_value : doc.total ?? project.contract_value);
  const rushFee = saved.independentAgreement ? String(saved.rushFee || '0.00') : '0.00';
  return {
    title: manual ? profile.title || project.title : doc.title || project.title,
    basePrice, rushFee, additionalFeatures: saved.additionalFeatures || 'none',
    total: saved.independentAgreement && D.cents(rushFee) > 0 ? D.money(D.cents(basePrice) + D.cents(rushFee)) : basePrice,
    currency: manual ? profile.currency || project.currency : doc.currency || project.currency,
    monthlyFee: String(saved.monthlyFee ?? (manual ? profile.monthlyFee || 0 : doc.recurringTotal || 0)),
    goLiveOn: project.go_live_on ? D.day(project.go_live_on) : saved.goLiveOn || (manual ? profile.goLiveOn : doc.goLiveOn) || '',
    monthlyMethod: saved.monthlyMethod || (profile.channel === 'website' ? 'external' : 'zeroone'),
    systemId: saved.independentAgreement ? saved.systemId || null : saved.systemId || doc.systemId || profile.systemId || client?.subscriptionSolution || (['pos', 'sync_court'].includes(project.model) ? project.model : null),
    receivingAccountId: saved.receivingAccountId || null,
    contractFile: saved.contractFile || null,
    ...(saved.manualBillingType ? { manualBillingType: saved.manualBillingType, manualBillingTypeLabel: saved.manualBillingTypeLabel } : {}),
    mobileApp: saved.mobileApp || null,
    billingPeriod: doc.billingPeriod || 'monthly',
    milestones: manual ? profile.milestones || defaultMilestones() : doc.paymentMilestones || defaultMilestones(),
    notes: profile.notes || '',
    paymentInstructions: profile.paymentInstructions || doc.paymentInstructions || '',
    group: group(project.model), active: Boolean(client?.isActive) && !client?.deletedAt && project.status !== 'closed'
  };
}
async function upgradeTarget(clientId, projectId, tx) {
  if (typeof clientId !== 'string' || !/^[a-f0-9]{64}$/.test(clientId) || typeof projectId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(projectId)) {
    D.fail('Choose an existing project for this client.');
  }
  const lock = tx ? ' FOR UPDATE' : '';
  const target = await D.one(`SELECT id,title FROM finance_projects WHERE client_id=:clientId AND id=:projectId AND status<>'closed'${lock}`, { clientId, projectId }, tx);
  if (!target) D.fail('Choose an existing project for this client.');
  return target;
}
async function sync(actor) {
  const clients = await Client.findAll({ logging: false }), quotes = await Quotation.findAll({ logging: false });
  const sections = require('../utils/client-sections'), approved = quotes.filter(q => require('../utils/quotation-workflow').approved(q));
  const existing = await D.rows('SELECT id,quotation_id,manual_client_id FROM finance_projects');
  const resolved = [];
  for (const quote of approved) {
    if (quote.document.existingProjectId || ['upgrade', 'customization'].includes(quote.document.posPurpose)) continue;
    const type = group(quote.document.quoteType || 'project');
    const clientId = quote.document.existingClientId || await sections.resolve(type, quote.document.clientName, quote.document.clientEmail);
    const client = clients.find(c => c.id === clientId); if (!client) continue;
    resolved.push({ client, quote });
  }
  const candidates = resolved.map(r => ({ ...r, key: r.quote.id }));
  for (const client of clients) if (client.type !== 'client' && client.registration?.method !== 'online' && (client.registration?.method === 'in_person' || !resolved.some(r => r.client.id === client.id))) candidates.push({ client, quote: null });
  for (const { client, quote } of candidates) {
    if (existing.some(p => quote ? p.quotation_id === quote.id : p.manual_client_id === client.id)) continue;
    const profile = client.billingProfile || {}, doc = quote?.document || {};
    if (!['PHP', 'USD'].includes(doc.currency || profile.currency || 'PHP')) continue;
    await D.sequelize.transaction({ logging: false }, async tx => {
      await Client.findByPk(client.id, { transaction: tx, lock: tx.LOCK.UPDATE, logging: false });
      const prior = await D.one(quote ? 'SELECT id FROM finance_projects WHERE quotation_id=:key' : 'SELECT id FROM finance_projects WHERE manual_client_id=:key', { key: quote?.id || client.id }, tx);
      if (prior) return;
      const id = D.id(), model = quote ? doc.quoteType || 'project' : client.type === 'solutions' ? client.subscriptionSolution || 'solutions' : client.type;
      await D.run(`INSERT INTO finance_projects (id,quotation_id,manual_client_id,client_id,document_hash,title,model,currency,contract_value,status,shares) VALUES (:id,:quote,:manual,:client,:hash,:title,:model,:currency,:total,'approved',:shares)`, { id, quote: quote?.id || null, manual: quote ? null : client.id, client: client.id, hash: require('../utils/quotation-response').documentHash(quote ? doc : { clientId: client.id, profile }), title: doc.title || profile.title || client.clientName, model, currency: doc.currency || profile.currency || 'PHP', total: doc.total ?? profile.developmentFee ?? 0, shares: JSON.stringify(E.defaultShares) }, tx);
      for (const owner of await require('./service').owners(tx)) await D.run('INSERT INTO project_assignments (project_id,user_id) VALUES (:id,:user)', { id, user: owner.id }, tx);
      await D.audit(actor, 'project.auto_link', 'project', id, null, { clientId: client.id, quotationId: quote?.id || null }, 'Connect the registered client agreement to Finance; no money, quotation or signature created.', tx, id);
    });
  }
}
async function projects(tx) {
  const clients = await Client.findAll({ logging: false, transaction: tx, paranoid: false }), quotes = await Quotation.findAll({ logging: false, transaction: tx, paranoid: false });
  const approved = quotes.filter(require('../utils/quotation-workflow').approved);
  const upgrades = approved.filter(q => q.document.existingProjectId || q.document.baseQuotationId);
  const approvedVersions = new Map(approved.map(q => [q.id, q.contractState.documentHash]));
  const bills = await BillingStatement.findAll({ attributes: ['id', 'quotationId', 'clientId', 'document', 'paidAt'], transaction: tx, logging: false });
  const subscriptions = await require('../models').PosSubscription.findAll({ transaction: tx, logging: false });
  const registered = (await D.rows('SELECT * FROM finance_projects ORDER BY created_at DESC,id', {}, tx)).map(p => {
    const client = clients.find(c => c.id === p.client_id), quote = quotes.find(q => q.id === p.quotation_id), config = configuration(p, client, quote);
    if (!config.goLiveOn) config.goLiveOn = bills.find(b => (p.quotation_id ? b.quotationId === p.quotation_id : p.manual_client_id && b.clientId === p.manual_client_id && !b.quotationId) && b.document.goLiveOn)?.document.goLiveOn || '';
    Object.assign(config, require('../../../web/src/utils/projectServiceDates.mjs').projectServiceDates(config.group, config.goLiveOn));
    const registration = client?.registration;
    const saved = D.json(p.configuration);
    const recordedInPerson = !p.quotation_id && saved?.independentAgreement && saved.origin === 'in_person';
    const signedInPerson = !p.quotation_id && p.manual_client_id === p.client_id &&
      registration?.method === 'in_person' && registration.signedOn;
    const signedOnline = quote && !quote.deletedAt && approvedVersions.has(quote.id) &&
      (quote.contractState.clientSignedAt || quote.contractState.status === 'finalized' ||
        (require('../utils/quotation-workflow').accepted(quote) && quote.clientResponse?.signature?.signedAt));
    const confirmedAgreement = signedOnline
      ? { method: 'online', quotationId: quote.id, reference: require('../utils/contract-acceptance').reference(quote) }
      : recordedInPerson
        ? { method: 'in_person', fileId: config.contractFile?.id || null }
        : signedInPerson ? { method: 'in_person', signedOn: registration.signedOn, fileId: registration.contractFileId || null }
          : null;
    const milestones = config.manualBillingType
      ? [{ id: 'manual_billing', stageKey: require('../utils/manual-project-billing').stageKey, name: config.manualBillingTypeLabel, amount: config.total }]
      : ['project', 'hybrid'].includes(config.group) ? milestoneAmounts({ paymentMilestones: config.milestones }, Number(config.total)).map(m => ({ ...m, stageKey: `milestone:${m.id}`, amount: D.money(Math.round(m.amount * 100)) })) : [{ id: 'setup', name: 'Setup fee', stageKey: 'setup', amount: D.money(D.cents(config.total)) }];
    const revisions = p.quotation_id ? subscriptions.find(s => s.quotationId === p.quotation_id)?.revisions || [] : D.json(p.configuration)?.posProjectRates || [];
    const rateSchedule = revisions.filter(r => r.kind !== 'customization').map(r => ({ sequence: r.sequence, kind: r.kind, effectiveOn: r.effectiveOn, amount: String(r.document.recurringTotal) }));
    const currentRate = require('../utils/pos-upgrade').latestRate(revisions, new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }));
    if (currentRate) config.monthlyFee = String(currentRate.document.recurringTotal);
    const upgradeQuotations = upgrades.filter(q => q.document.existingProjectId
      ? q.document.existingProjectId === p.id && q.document.existingClientId === p.client_id
      : q.document.baseQuotationId === p.quotation_id).map(q => ({
      id: q.id, title: q.document.title, amount: q.document.total, currency: q.document.currency, reference: `ZO-${new Date(q.createdAt).getUTCFullYear()}-${String(q.id).padStart(5, '0')}`
    }));
    const quotationPaymentVersions = Object.fromEntries([p.quotation_id, ...upgradeQuotations.map(q => q.id)]
      .filter(id => approvedVersions.has(id)).map(id => [id, approvedVersions.get(id)]));
    return { ...p, ...config, confirmedAgreement, upgradeQuotations, quotationPaymentVersions, clientType: client?.type || config.group, clientName: client?.clientName || 'Archived client', clientEmail: client?.clientEmail || '', clientAddress: client?.clientAddress || '', origin: config.manualBillingType ? 'manual_billing' : saved?.independentAgreement ? 'in_person' : registrationOrigin(client, quote), milestones, rateSchedule, sourceDocument: quote?.document || null };
  });
  const historicalReserveBills = bills.filter(bill => {
    const allocation = bill.document.financeAllocation;
    return bill.paidAt && allocation?.status === 'confirmed' && allocation.kind === 'project_company_share' && Number(allocation.amount) > 0;
  });
  if (historicalReserveBills.length) {
    const links = await D.rows('SELECT billing_id,project_id FROM finance_bill_project_links WHERE billing_id IN (:ids)', {
      ids: historicalReserveBills.map(bill => bill.id)
    }, tx);
    for (const bill of historicalReserveBills) {
      const project = registered.find(candidate => billBelongsTo(candidate, bill, links.find(link => link.billing_id === bill.id)));
      if (project?.currency === bill.document.financeAllocation.currency) project.historicalCompanyReserveRecorded = true;
    }
  }
  return registered;
}
const hasQuotation = (project, id) => project.quotation_id === id || project.upgradeQuotations?.some(q => q.id === id);
const upgradeStage = (project, id) => project.upgradeQuotations?.some(q => q.id === id) ? `upgrade:${id}` : null;
const isUpgradeStage = stage => stage.startsWith('upgrade:');
function billBelongsTo(project, bill, link) {
  return link ? project.id === link.project_id : bill.quotationId ? hasQuotation(project, bill.quotationId) : Boolean(project.manual_client_id) && project.manual_client_id === bill.clientId;
}
async function projectForQuotationId(id, tx) {
  if (!id) return null;
  const quote = await Quotation.findByPk(id, { transaction: tx, logging: false, paranoid: false });
  if (quote?.document.baseQuotationId && require('../utils/quotation-workflow').approved(quote)) {
    return D.one('SELECT id FROM finance_projects WHERE quotation_id=:id', { id: quote.document.baseQuotationId }, tx);
  }
  if (quote?.document.existingProjectId && require('../utils/quotation-workflow').approved(quote)) {
    return D.one('SELECT id FROM finance_projects WHERE id=:id AND client_id=:client', { id: quote.document.existingProjectId, client: quote.document.existingClientId }, tx);
  }
  return D.one('SELECT id FROM finance_projects WHERE quotation_id=:id', { id }, tx);
}
function billStage(bill, project) {
  const upgrade = upgradeStage(project, bill.quotationId);
  if (upgrade) return upgrade;
  const d = bill.document;
  if (d.billingKind === 'monthly' || d.recurringKind || d.financeAllocation?.kind === 'monthly_receipt_net') return `monthly:${bill.period}`;
  if (d.milestone?.id) return `milestone:${d.milestone.id}`;
  if (!['project', 'hybrid'].includes(project.group)) return 'setup';
  const title = `${d.title || ''} ${d.financeAllocation?.label || ''}`.toLowerCase();
  if (/down|upfront/.test(title)) return 'milestone:upfront';
  if (/phase 1|second|milestone/.test(title)) return 'milestone:development';
  if (/go.live|final|phase 3/.test(title)) return 'milestone:go_live';
  return 'milestone:historical';
}
async function collections(allProjects, tx) {
  const bills = await BillingStatement.findAll({ logging: false, transaction: tx }), links = await D.rows('SELECT * FROM finance_bill_project_links', {}, tx);
  const confirmed = await D.rows(`SELECT c.*,COALESCE((SELECT SUM(r.amount) FROM finance_billing_receipt_adjustments r WHERE r.confirmation_id=c.id),0) adjustment FROM finance_billing_confirmations c`, {}, tx);
  const allocated = await D.rows('SELECT * FROM finance_invoice_payments', {}, tx), sourceLinks = await D.rows('SELECT * FROM finance_collection_links', {}, tx), output = [];
  const findProject = bill => { const link = links.find(l => l.billing_id === bill.id); return allProjects.find(p => billBelongsTo(p, bill, link)); };
  const push = value => { if (Number(value.amount) > 0) output.push({ ...value, net: D.money(D.cents(String(value.amount)) - D.cents(String(value.fee || 0))) }); };
  for (const bill of bills) {
    const p = findProject(bill); if (!p) continue;
    const link = links.find(l => l.billing_id === bill.id), stageKey = link?.stage_key || billStage(bill, p), historical = bill.document.financeAllocation?.status === 'confirmed';
    const common = { projectId: p.id, clientId: p.client_id, client: p.clientName, title: p.title, model: p.group, stageKey, upgrade: isUpgradeStage(stageKey), monthly: stageKey.startsWith('monthly:'), billingId: bill.id, historical, currency: bill.document.currency,
      ...(bill.document.billingType ? { billingType: bill.document.billingType, billingTypeLabel: bill.document.billingTypeLabel } : {}) };
    const confirmation = confirmed.find(c => c.billing_id === bill.id);
    if (confirmation) {
      const deposit = allocated.filter(a => a.confirmation_id === confirmation.id);
      const deposited = deposit.reduce((amount, payment) => amount + D.cents(payment.amount), 0);
      const unallocated = Math.max(0, D.cents(confirmation.amount) - deposited);
      push({ ...common, key: `BC:${confirmation.id}`, amount: (Number(confirmation.amount) + Number(confirmation.adjustment)).toFixed(2), fee: bill.paymentDetails?.processingFee || '0.00', feeProvider: bill.paymentDetails?.feeProvider || '', date: bill.paymentDetails?.paymentDate || D.day(confirmation.confirmed_on), reference: bill.paymentDetails?.reference || `BILL-${bill.id}`, accountId: deposit[0]?.account_id || null, allocated: unallocated === 0, unallocatedAmount: D.money(unallocated), adjusted: Number(confirmation.adjustment) !== 0, enteredAt: confirmation.created_at });
    }
    for (const payment of allocated.filter(a => a.billing_id === bill.id && !a.confirmation_id)) push({ ...common, key: `BI:${payment.id}`, amount: payment.amount, fee: '0.00', date: D.day(payment.payment_date), reference: payment.reference, accountId: payment.account_id, allocated: true, enteredAt: payment.created_at });
  }
  for (const payment of await D.rows("SELECT * FROM quotation_payments WHERE status='paid'", {}, tx)) {
    const p = allProjects.find(p => p.quotationPaymentVersions[payment.quotation_id] === payment.document_hash); if (!p) continue;
    const agreement = D.json(payment.agreement) || {}, link = sourceLinks.find(l => l.payment_id === payment.id);
    const upgrade = upgradeStage(p, payment.quotation_id);
    push({ key: `QP:${payment.id}`, projectId: p.id, clientId: p.client_id, client: p.clientName, title: p.title, model: p.group, currency: payment.currency, stageKey: upgrade || (['project', 'hybrid'].includes(p.group) ? `milestone:${agreement.milestone?.id || 'upfront'}` : 'setup'), upgrade: Boolean(upgrade), monthly: false, amount: payment.amount, fee: '0.00', date: D.day(payment.payment_date), reference: payment.reference_number, accountId: link?.account_id || null, allocated: Boolean(link), enteredAt: payment.created_at });
  }
  for (const r of await D.rows('SELECT * FROM finance_project_receipts', {}, tx)) {
    const p = allProjects.find(p => p.id === r.project_id); if (!p) continue;
    push({ key: `PR:${r.id}`, projectId: p.id, clientId: p.client_id, client: p.clientName, title: p.title, model: p.group, stageKey: r.stage_key, monthly: r.stage_key.startsWith('monthly:'), currency: r.currency, amount: r.amount, fee: r.processing_fee, feeProvider: r.fee_provider, date: D.day(r.payment_date), reference: r.reference, accountId: r.account_id, allocated: true, enteredAt: r.created_at });
  }
  const deduped = [];
  for (const row of output) {
    const previous = deduped.find(r => r.reference === row.reference && r.currency === row.currency && r.projectId === row.projectId);
    if (previous) { previous.reviewWarning = 'Multiple payment sources use this reference; review before allocating payouts.'; continue; }
    deduped.push(row);
  }
  return deduped.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
}
async function project(id, tx) { const row = (await projects(tx)).find(p => p.id === id); if (!row) D.fail('Registered project not found.', 404); return row; }
module.exports = { configuration, upgradeTarget, projectForQuotationId, billBelongsTo, isUpgradeStage, sync, projects, project, collections, billStage, group, registrationOrigin };
