const { defaultPaymentInstructions } = require('../utils/quotation-payment');
const { contractSources } = require('../utils/contract-files');
const express = require('express');
const crypto = require('crypto');
const { Op, literal, where } = require('sequelize');
const { Client, Quotation, QuotationContract, QuotationVerification, QuotationResponseHistory, QuotationNotification } = require('../models');
const { documentHash } = require('../utils/quotation-response');
const { sequelize } = require('../config/database');
const activity = require('../utils/record-activity');
const { responseHistory } = require('../utils/quotation-history');
const { requestDeletion, confirmDeletion } = require('../utils/quotation-deletion');
const { sendGraphMail } = require('../utils/quotation-verification-mail');
const { queueNotificationDelivery } = require('../utils/quotation-notifications');
const { prepareQuotation, contractDefaults, contractFormats } = require('../utils/contract-templates');
const { requireAuth, requireRole, roles } = require('../middleware/auth');
const { quotationExpired } = require('../utils/quotation-sharing');
const { serializeQuotation } = require('../utils/serialize-quotation');
const router = express.Router();

router.use(requireAuth, requireRole([roles.ADMIN, roles.SUPERADMIN]));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.get('/pos-subscriptions', async (req, res, next) => {
  try {
    const { listPosSubscriptions, listPosProjectSubscriptions } = require('../utils/pos-subscriptions');
    const [online, registered] = await Promise.all([listPosSubscriptions(), listPosProjectSubscriptions()]);
    return res.json({ subscriptions: [...online, ...registered].sort((a, b) => a.clientName.localeCompare(b.clientName)) });
  } catch (error) { return next(error); }
});

router.post('/:id/confirm-contract', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Choose a saved quotation.' });
    const quotation = await sequelize.transaction({ logging: false }, async transaction => {
      const row = await Quotation.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE, logging: false });
      if (!row) throw Object.assign(new Error('Quotation not found.'), { statusCode: 404 });
      if (req.body?.documentVersion !== documentHash(row.document)) throw Object.assign(new Error('The agreement changed. Review the saved version before confirming acceptance.'), { statusCode: 409 });
      const lifecycle = require('../utils/contract-acceptance');
      const alreadyConfirmed = Boolean(row.contractState?.finalizedAt);
      await lifecycle.confirmProvider(row, await lifecycle.authorizedActor(req, transaction), transaction, { reviewedClientPdfSha256: req.body?.reviewedClientPdfSha256 });
      await require('../utils/quotation-workflow').registerClient(row, transaction);
      if (!alreadyConfirmed) await activity.recordQuotation(row, req.user.sub, 'quotation.contract_confirmed', transaction);
      return serialize(row);
    });
    queueNotificationDelivery();
    await require('../finance/workflow-projects').sync({ id: req.user.sub });
    return res.json({ quotation, message: 'Agreement confirmed.' });
  } catch (error) { return next(error); }
});

router.post('/:id/approve-client', async (req, res, next) => {
  try {
    const quotation = await sequelize.transaction(async transaction => {
      const row = await Quotation.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!row) throw Object.assign(new Error('Quotation not found.'), { statusCode: 404 });
      const workflow = require('../utils/quotation-workflow');
      const lifecycle = require('../utils/contract-acceptance');
      const version = documentHash(row.document);
      if (req.body?.documentVersion !== version || !workflow.accepted(row)) throw Object.assign(new Error('Review the current accepted quotation before approval.'), { statusCode: 409 });
      const actor = await lifecycle.authorizedActor(req, transaction);
      if (lifecycle.usesConfirmation(row.document) && !workflow.approved(row)) throw Object.assign(new Error('Review and confirm the client-signed agreement first.'), { statusCode: 409 });
      const alreadyApproved = workflow.approved(row);
      if (!alreadyApproved) await row.update({ contractState: { ...row.contractState, documentHash: version, clientApproval: { documentHash: version, name: actor.name, approvedAt: new Date().toISOString() } } }, { transaction, logging: false });
      await workflow.registerClient(row, transaction);
      if (!alreadyApproved) await activity.recordQuotation(row, req.user.sub, 'quotation.client_approved', transaction);
      return serialize(row);
    });
    await require('../finance/workflow-projects').sync({ id: req.user.sub });
    return res.json({ quotation, message: 'Client approved and transferred to Client Records.' });
  } catch (error) { return next(error); }
});

router.post('/bulk-delete-verification', async (req, res, next) => {
  try {
    if (!Array.isArray(req.body?.ids)) return res.status(400).json({ message: 'Select the quotations to delete.' });
    return res.json(await requestDeletion(req.body.ids, req.user.sub, sendGraphMail));
  } catch (error) { return next(error); }
});

router.post('/bulk-delete', async (req, res, next) => {
  try {
    if (!Array.isArray(req.body?.ids)) return res.status(400).json({ message: 'Select the quotations to delete.' });
    const result = await confirmDeletion(req.body.ids, req.user.sub, req.body.challengeId, req.body.code, req.user.email);
    queueNotificationDelivery();
    return res.json(result);
  } catch (error) { return next(error); }
});

router.post('/:id/delete-verification', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Invalid quotation ID.' });
    return res.json(await requestDeletion(req.params.id, req.user.sub, sendGraphMail));
  } catch (error) { return next(error); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Invalid quotation ID.' });
    const result = await confirmDeletion(req.params.id, req.user.sub, req.body?.challengeId, req.body?.code, req.user.email);
    queueNotificationDelivery();
    return res.json(result);
  } catch (error) { return next(error); }
});

function serialize(row) {
  return serializeQuotation(row, true);
}

router.post('/:id/share', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Invalid quotation ID.' });
    const result = await sequelize.transaction({ logging: false }, async transaction => {
      const row = await Quotation.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!row) return { status: 404, message: 'Quotation not found.' };
      if (quotationExpired(row.document)) return { status: 400, message: 'Update and save the validity date before sharing this expired quotation.' };
      require('../utils/contract-autofill').assertContractReady(row.document);
      if (row.clientResponse?.action === 'requote' && row.clientResponse.documentHash === documentHash(row.document)) return { status: 409, message: 'Edit and save the requested quotation changes before generating a new client link.' };
      if (!row.shareToken) {
        await row.update({ shareToken: crypto.randomBytes(32).toString('hex') }, { transaction });
        await activity.recordQuotation(row, req.user.sub, 'quotation.shared', transaction);
      }
      return { status: 200, quotation: serialize(row) };
    });
    return res.status(result.status).json(result.quotation ? { quotation: result.quotation } : { message: result.message });
  } catch (error) { return next(error); }
});

router.delete('/:id/share', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Invalid quotation ID.' });
    const quotation = await sequelize.transaction({ logging: false }, async transaction => {
      const row = await Quotation.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!row) throw Object.assign(new Error('Quotation not found.'), { statusCode: 404 });
      if (row.shareToken) {
        await row.update({ shareToken: null }, { transaction });
        await activity.recordQuotation(row, req.user.sub, 'quotation.unshared', transaction);
      }
      await QuotationVerification.destroy({ where: { quotationId: row.id, consumedAt: null }, transaction });
      return serialize(row);
    });
    return res.json({ quotation });
  } catch (error) { return next(error); }
});

async function excludeRegisteredAndSignedClients(candidates, quotationTypeKey) {
  if (!candidates.length) return [];
  const { clientId } = require('../utils/client-records');
  const identity = doc => clientId('client', doc.clientName, doc.clientEmail);
  const [registered, aliases, signedQuotes, signedContracts] = await Promise.all([
    Client.findAll({ attributes: ['clientName', 'clientEmail'], paranoid: false, logging: false }),
    require('../finance/db').rows('SELECT identity_id FROM client_section_aliases'),
    Quotation.findAll({ attributes: ['id', 'document'], paranoid: false, logging: false, where: {
      [Op.or]: [
        where(literal("JSON_TYPE(JSON_EXTRACT(`client_response`, '$.signature.signedAt'))"), 'STRING'),
        where(literal("JSON_TYPE(JSON_EXTRACT(`contract_state`, '$.clientSignedAt'))"), 'STRING')
      ]
    } }),
    QuotationContract.findAll({ attributes: ['quotationId', 'document'], logging: false, where: {
      [Op.or]: [
        where(literal("JSON_TYPE(JSON_EXTRACT(`signature`, '$.signedAt'))"), 'STRING'),
        { finalizedAt: { [Op.not]: null } }
      ]
    } })
  ]);
  const covered = new Set([...registered, ...signedQuotes.map(row => row.document), ...signedContracts.map(row => row.document)].map(identity));
  const aliasIds = new Set(aliases.map(alias => alias.identity_id));
  const signedIds = new Set([...signedQuotes.map(row => row.id), ...signedContracts.map(row => row.quotationId)]);
  return candidates.filter(row => {
    const doc = row.document;
    return !doc.existingClientId && !signedIds.has(row.id) && !covered.has(identity(doc)) &&
      !aliasIds.has(clientId(quotationTypeKey(doc), doc.clientName, doc.clientEmail));
  });
}

router.get('/', async (req, res, next) => {
  try {
    const page = Number(req.query.page || 1);
    if (!Number.isInteger(page) || page < 1 || page > 1000000) return res.status(400).json({ message: 'Invalid page number.' });
    const search = String(req.query.search || '').trim().slice(0, 180);
    let filter;
    if (search) {
      const pattern = `%${search.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
      const matches = ['title', 'clientName', 'clientEmail'].map((field) =>
        // Paths come exclusively from this fixed field list, never from user input.
        where(literal(`LOWER(JSON_UNQUOTE(JSON_EXTRACT(\`document\`, '$.${field}')))`), { [Op.like]: pattern }));
      const reference = search.match(/^(?:ZO-\d{4}-)?(\d+)$/i);
      if (reference) matches.push({ id: Number(reference[1]) });
      filter = { [Op.or]: matches };
    }
    const status = String(req.query.status || 'all');
    const { quotationStatuses, quotationListStatus, quotationTypes, quotationTypeKey } = require('../../../web/src/utils/quotationListStatus.mjs');
    if (!Object.hasOwn(quotationStatuses, status)) return res.status(400).json({ message: 'Choose a valid quotation status.' });
    let rows, count;
    if (req.query.scope === 'expired_history') {
      const type = req.query.quoteType;
      if (typeof type !== 'string' || !Object.hasOwn(quotationTypes, type)) return res.status(400).json({ message: 'Choose a quotation type to view expired history.' });
      const all = await Quotation.findAll({ where: filter, order: [['id', 'DESC']] });
      const now = Date.now();
      const candidates = all.filter(row => quotationTypeKey(row.document) === type && quotationExpired(row.document, now));
      const expired = await excludeRegisteredAndSignedClients(candidates, quotationTypeKey);
      count = expired.length;
      rows = expired.slice((page - 1) * 20, page * 20);
      return res.json({ quotations: rows.map(serialize), total: count, page, pageSize: 20 });
    }
    if (status !== 'all' || ['pending', 'editable'].includes(req.query.scope)) {
      const workflow = require('../utils/quotation-workflow');
      const all = await Quotation.findAll({ where: filter, order: [['id', 'DESC']] });
      const filtered = all.filter(row => (!['pending', 'editable'].includes(req.query.scope) || !workflow.approved(row)) && (req.query.scope !== 'editable' || !workflow.accepted(row)) && (status === 'all' || quotationListStatus(serialize(row)).key === status));
      count = filtered.length; rows = filtered.slice((page - 1) * 20, page * 20);
    } else ({ rows, count } = await Quotation.findAndCountAll({ where: filter, order: [['id', 'DESC']], limit: 20, offset: (page - 1) * 20 }));
    const defaultContractTexts = await contractDefaults();
    res.json({ quotations: rows.map(serialize), total: count, page, pageSize: 20, defaultPaymentInstructions, defaultContractText: defaultContractTexts.project, defaultContractTexts, defaultContractFormats: await contractFormats(), defaultContracts: await contractSources() });
  } catch (error) { next(error); }
});

router.get('/:id/payment-proofs', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Invalid quotation ID.' });
    if (!await Quotation.findByPk(req.params.id)) return res.status(404).json({ message: 'Quotation not found.' });
    const proofs = await require('../models').QuotationPaymentProof.findAll({ where: { quotationId: req.params.id }, attributes: { exclude: ['data'] }, order: [['createdAt', 'DESC']], logging: false });
    return res.json({ proofs: proofs.map(require('../utils/payment-proof').proofMetadata) });
  } catch (error) { return next(error); }
});
router.post('/:id/payment-proofs/:proofId/verify', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id) || !require('../utils/payment-proof').uuid(req.params.proofId)) return res.status(400).json({ message: 'Choose a recorded payment proof.' });
    const status = req.body?.status;
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    const amount = status === 'verified' ? Number(req.body?.confirmedAmount) : 0;
    if (!['verified', 'rejected'].includes(status) || note.length > 1000 || (status === 'rejected' && !note) || (status === 'verified' && (!Number.isFinite(amount) || amount <= 0 || amount > 99999999.99))) return res.status(400).json({ message: 'Enter a confirmed amount, or reject the proof with a review note.' });
    const proof = await sequelize.transaction({ logging: false }, async transaction => {
      const quotation = await Quotation.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE, logging: false });
      if (!quotation) throw Object.assign(new Error('Quotation not found.'), { statusCode: 404 });
      const row = await require('../models').QuotationPaymentProof.findOne({ where: { id: req.params.proofId, quotationId: req.params.id }, transaction, lock: transaction.LOCK.UPDATE, logging: false });
      if (!row) throw Object.assign(new Error('Payment proof not found.'), { statusCode: 404 });
      if (row.verification) throw Object.assign(new Error('This payment proof already has a recorded review.'), { statusCode: 409 });
      if (req.body.documentHash !== row.documentHash) throw Object.assign(new Error('The proof version changed. Refresh and review it again.'), { statusCode: 409 });
      if (crypto.createHash('sha256').update(row.data).digest('hex') !== row.sha256) throw new Error('Payment proof integrity check failed.');
      const actor = await require('../utils/contract-acceptance').authorizedActor(req, transaction);
      const verification = { ...actor, action: 'payment_proof_review', status, confirmedAmount: Math.round(amount * 100) / 100,
        note, reviewedAt: new Date().toISOString(), documentHash: row.documentHash, proofSha256: row.sha256 };
      if (status === 'verified') {
        if (req.body.milestoneId) verification.milestoneId = req.body.milestoneId;
        const result = await require('../utils/payment-verification').recordReceiptPayment(quotation, row, verification, transaction);
        verification.paymentId = result.payment.id;
      }
      await row.update({ verification }, { transaction, logging: false });
      if (status !== 'verified') await activity.recordQuotation(quotation, req.user.sub, 'quotation.proof_rejected', transaction, { fileName: row.fileName });
      return require('../utils/payment-proof').proofMetadata(row);
    });
    return res.json({ proof, message: status === 'verified' ? 'Payment verification recorded.' : 'Payment proof rejection recorded.' });
  } catch (error) { return next(error); }
});
router.get('/:id/payment-proofs/:proofId', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id) || !require('../utils/payment-proof').uuid(req.params.proofId)) return res.status(400).json({ message: 'Invalid payment proof.' });
    if (!await Quotation.findByPk(req.params.id)) return res.status(404).json({ message: 'Quotation not found.' });
    const proof = await require('../models').QuotationPaymentProof.findOne({ where: { id: req.params.proofId, quotationId: req.params.id }, logging: false });
    if (!proof) return res.status(404).json({ message: 'Payment proof not found.' });
    if (crypto.createHash('sha256').update(proof.data).digest('hex') !== proof.sha256) throw new Error('Payment proof integrity check failed.');
    return res.set({ 'Content-Type': proof.mimeType, 'Content-Disposition': `attachment; filename="${proof.fileName}"`, 'X-Content-Type-Options': 'nosniff' }).send(proof.data);
  } catch (error) { return next(error); }
});

router.get('/:id/pdf', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Invalid quotation ID.' });
    const row = await Quotation.findByPk(req.params.id, { logging: false });
    if (!row) return res.status(404).json({ message: 'Quotation not found.' });
    const quotation = serialize(row);
    const pdf = await require('../utils/quotation-pdf').renderQuotationPdf(quotation);
    return res.type('pdf').attachment(quotation.reference + '.pdf').send(pdf);
  } catch (error) { return next(error); }
});

router.get('/:id/history', async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Invalid quotation ID.' });
    const row = await Quotation.findByPk(req.params.id, { logging: false });
    if (!row) return res.status(404).json({ message: 'Quotation not found.' });
    const [records, actions] = await Promise.all([
      QuotationResponseHistory.findAll({ where: { quotationId: row.id }, logging: false }),
      activity.list('quotation', row.id, req.query.page)
    ]);
    return res.json({ history: responseHistory(row, records), activity: { ...actions, entries: actions.entries.map(action => activity.entry(action)) } });
  } catch (error) { return next(error); }
});

router.get('/:id', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Invalid quotation ID.' });
    const row = await Quotation.findByPk(req.params.id);
    if (!row) return res.status(404).json({ message: 'Quotation not found.' });
    return res.json({ quotation: serialize(row) });
  } catch (error) { return next(error); }
});

router.post('/', async (req, res, next) => {
  try {
    const rawInput = req.body?.document;
    const input = rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput) ? { ...rawInput, businessTerms: rawInput.businessTerms ?? require('../../../web/src/utils/businessModels.mjs').defaultBusinessTerms(rawInput.quoteType || 'project') } : rawInput;
    const document = await prepareQuotation(input && (!input.quoteType || input.quoteType === 'project') ? { ...input, paymentMilestones: input.paymentMilestones ?? require('../../../web/src/utils/developmentTerms.mjs').defaultMilestones() } : input);
    const baseReference = await require('../utils/pos-subscriptions').validateLinkedSubscription(document);
    if (baseReference) document.baseQuotationReference = baseReference;
    const row = await sequelize.transaction({ logging: false }, async transaction => {
      const quote = await Quotation.create({ document, shareToken: crypto.randomBytes(32).toString('hex') }, { transaction });
      await activity.recordQuotation(quote, req.user.sub, 'quotation.created', transaction);
      return quote;
    });
    res.status(201).json({ quotation: serialize(row) });
  } catch (error) { next(error); }
});

router.put('/:id', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Invalid quotation ID.' });
    const document = await prepareQuotation(req.body?.document);
    const baseReference = await require('../utils/pos-subscriptions').validateLinkedSubscription(document, undefined, Number(req.params.id));
    if (baseReference) document.baseQuotationReference = baseReference;
    const result = await sequelize.transaction({ logging: false }, async transaction => {
      const row = await Quotation.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!row) return { status: 404, message: 'Quotation not found.' };
      if (require('../utils/contract-acceptance').locked(row)) return { status: 409, message: 'This signed agreement is locked. Create a separate quotation or upgrade addendum for changes.' };
      if (require('../../../web/src/utils/developmentTerms.mjs').isDevelopment(row.document) && document.quoteType === 'project' && !document.paymentMilestones) return { status: 400, message: 'Keep and configure all three project payment milestones; percentages must total 100%.' };
      const needsRevision = row.clientResponse?.action === 'requote' && row.clientResponse.documentHash === documentHash(row.document);
      const changed = documentHash(row.document) !== documentHash(document);
      const notifyRevision = row.clientResponse?.action === 'requote' && changed;
      const linkDisabled = needsRevision && Boolean(row.shareToken);
      await row.update({ document, ...(changed ? { contractState: null } : {}), ...(needsRevision ? { shareToken: null } : {}) }, { transaction });
      if (changed) await activity.recordQuotation(row, req.user.sub, 'quotation.updated', transaction, { amount: document.total });
      if (linkDisabled) await activity.recordQuotation(row, req.user.sub, 'quotation.unshared', transaction);
      if (notifyRevision) await QuotationNotification.create({ id: crypto.randomUUID(), quotationId: row.id, payload: {
        action: 'requote_updated', reference: serialize(row).reference, document,
        clientName: row.clientResponse.name, clientEmail: row.clientResponse.email, note: row.clientResponse.note,
        updatedBy: req.user.email || 'Administrator', updatedAt: new Date().toISOString(), documentVersion: documentHash(document)
      } }, { transaction, logging: false });
      return { status: 200, quotation: serialize(row), notifyRevision };

    });
    if (result.notifyRevision) queueNotificationDelivery();
    return res.status(result.status).json(result.quotation ? { quotation: result.quotation } : { message: result.message });
  } catch (error) { return next(error); }
});

module.exports = router;
