const crypto = require('crypto');
const {
  sequelize
} = require('../config/database');
const {
  Client,
  Quotation,
  BillingStatement,
  QuotationPayment
} = require('../models');
const B = require('./billing');
const {
  clientId
} = require('./client-records');
const {
  defaultMilestones,
  milestoneAmounts
} = require('../../../web/src/utils/developmentTerms.mjs');
const fail = (message, statusCode = 400) => {
  throw Object.assign(new Error(message), {
    statusCode
  });
};
const normalize = v => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
const key = values => crypto.createHash('sha256').update(JSON.stringify(values)).digest('hex');
const typeOf = d => ['pos', 'sync_court'].includes(d.quoteType) ? 'solutions' : d.quoteType || 'project';
function amount(value, label) {
  if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(String(value ?? 0))) fail(`Enter a nonnegative ${label} with at most two decimal places.`);
  return Number(value || 0);
}
function date(value, label, optional = false) {
  if (optional && !value) return '';
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) fail(`Enter a valid ${label}.`);
  return value;
}
function profile(input = {}, type) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Enter valid client billing settings.');
  const text = (name, max = 5000) => {
    if (input[name] != null && typeof input[name] !== 'string') fail('Billing settings must be text.');
    const value = String(input[name] || '').trim();
    if (value.length > max) fail(`${name} is too long.`);
    return value;
  };
  const channel = input.channel || 'manual';
  if (!['manual', 'website'].includes(channel)) fail('Choose ZeroOne Billing or billing on the client website.');
  const currency = input.currency || 'PHP';
  if (!['PHP', 'USD', 'EUR', 'GBP', 'AUD', 'CAD', 'SGD'].includes(currency)) fail('Choose a supported currency.');
  const monthlyFee = amount(input.monthlyFee, 'monthly fee'),
    developmentFee = amount(input.developmentFee, 'development fee');
  if (type === 'project' && monthlyFee) fail('Custom Development has no monthly subscription. Use a separately agreed maintenance service.');
  if (input.milestones !== undefined && !Array.isArray(input.milestones)) fail('Configure the three payment milestones.');
  const milestones = (input.milestones || defaultMilestones()).map((m, i) => {
    const id = defaultMilestones()[i]?.id;
    if (!id || !m || m.id !== id || typeof m.name !== 'string' || !m.name.trim() || m.name.length > 180 || typeof m.description !== 'string' || m.description.length > 2000) fail('Configure the three payment milestones.');
    return {
      id,
      name: m.name.trim(),
      description: m.description.trim(),
      percentage: amount(m.percentage, 'milestone percentage')
    };
  });
  if (milestones.length !== 3 || milestones.reduce((s, m) => s + Math.round(m.percentage * 100), 0) !== 10000) fail('Milestone percentages must total 100%.');
  return {
    channel,
    ...(input.systemId ? { systemId: text('systemId', 20) } : {}),
    currency,
    title: text('title', 240),
    goLiveOn: date(input.goLiveOn, 'official Go-Live date', true),
    monthlyFee,
    developmentFee,
    milestones,
    paymentInstructions: text('paymentInstructions'),
    notes: text('notes')
  };
}
async function clients() {
 const result=[];
 for(const c of await Client.findAll({where:{isActive:true},order:[['clientName','ASC']],logging:false})) {
  if(!await require('../master-data/service').billingAllowed(c))continue;
  if(c.billingProfile?.channel==='website')continue;
  result.push({id:c.id,type:c.type,clientName:c.clientName,clientEmail:c.clientEmail,billingProfile:c.billingProfile,recordPath:`/admin/clients?type=${c.type}&client=${c.id}`});
 }
 return result;
}
async function linkLegacy(client) {
  const candidates = await Client.findAll({
    logging: false
  });
  const matches = candidates.filter(c => normalize(c.clientName) === normalize(client.clientName) && normalize(c.clientEmail) === normalize(client.clientEmail));
  const bills = await BillingStatement.findAll({
    where: {
      clientId: null
    },
    logging: false
  });
  for (const bill of bills) {
    if (bill.quotationId) {
      const q = await Quotation.findByPk(bill.quotationId, {
        paranoid: false,
        logging: false
      });
      if (q && await require('./client-sections').matches(client,{...q.document,clientName:bill.document.clientName,clientEmail:bill.document.clientEmail})) await bill.update({
        clientId: client.id
      }, {
        logging: false
      });
      continue;
    }
    if (matches.length === 1 && normalize(bill.document.clientName) === normalize(client.clientName) && normalize(bill.document.clientEmail) === normalize(client.clientEmail)) await bill.update({
      clientId: client.id
    }, {
      logging: false
    });
  }
}
async function saveProfile(id, input, actor = null) {
  const client = await Client.findByPk(id, {
    logging: false
  });
  if (!client) fail('Add the client before setting up billing.', 404);
  const value = profile(input, client.type);
  if (value.systemId && !(await require('../master-data/service').systems()).some(system => system.id === value.systemId && system.category === (['subscription','hybrid'].includes(client.type) ? 'custom' : 'subscription'))) fail('Choose a matching subscription system from Master Data.');
  await sequelize.transaction({ logging: false }, async transaction => {
    const D = require('../finance/db');
    const project = await D.one('SELECT * FROM finance_projects WHERE manual_client_id=:id FOR UPDATE', { id }, transaction);
    if (project) {
      const monthly = await D.one("SELECT id FROM finance_project_receipts WHERE project_id=:id AND stage_key LIKE 'monthly:%' LIMIT 1", { id: project.id }, transaction);
      const priorBill = await BillingStatement.findAll({ where: { clientId: id, quotationId: null }, transaction, logging: false });
      const savedGoLive = client.billingProfile?.goLiveOn || project.go_live_on && D.day(project.go_live_on) || '';
      if (value.goLiveOn !== savedGoLive && (monthly || priorBill.some(b => b.document.billingKind === 'monthly' || b.document.recurringKind))) fail('Monthly records already use the saved Go-Live date. Preserve it and review a correction.', 409);
      if (project.currency !== value.currency && (await D.one('SELECT id FROM finance_distributions WHERE project_id=:id LIMIT 1', { id: project.id }, transaction) || await D.one('SELECT id FROM finance_project_receipts WHERE project_id=:id LIMIT 1', { id: project.id }, transaction))) fail('Payments or allocations already use this project currency. Review a separate currency adjustment.', 409);
      await D.run('UPDATE finance_projects SET title=:title,contract_value=:total,currency=:currency,go_live_on=:live,configuration=:config WHERE id=:id', { id: project.id, title: value.title || client.clientName, total: value.developmentFee, currency: value.currency, live: value.goLiveOn || null, config: JSON.stringify({ ...D.json(project.configuration), ...(project.currency !== value.currency ? { receivingAccountId: null } : {}), monthlyFee: String(value.monthlyFee), monthlyMethod: value.channel === 'website' ? 'external' : 'zeroone', goLiveOn: value.goLiveOn, systemId: value.systemId || client.subscriptionSolution || null }) }, transaction);
    }
    const before = client.billingProfile;
    await client.update({ billingProfile: value }, { transaction, logging: false });
    if (actor) await D.audit(actor, 'client.billing_profile_saved', 'client', id, before, value, 'Update agreed billing details while preserving original bills, receipts and contract documents.', transaction, project?.id || null);
  });
  return value;
}
async function sources(client, transaction) {
  const quotes = await Quotation.findAll({
    order: [['id', 'DESC']],
    transaction,
    logging: false,
    paranoid: false
  });
  const result = [];
  for (const q of quotes) {
    const registered = await require('../models').PosSubscription.findByPk(q.id, {
      transaction,
      logging: false
    });
    const d = registered ? require('./pos-upgrade').latestRate(registered.revisions)?.document : q.document;
    if (!d || q.deletedAt && !registered || !registered && !require('./quotation-workflow').approved(q) || !await require('./client-sections').matches(client,d,transaction)) continue;
    if (!registered && ['upgrade', 'customization'].includes(d.posPurpose)) continue;
    const previous = (await BillingStatement.findAll({
      where: {
        quotationId: q.id
      },
      order: [['id', 'ASC']],
      transaction,
      logging: false
    })).find(b => b.document.goLiveOn);
    result.push({
      goLiveOn: previous?.document.goLiveOn || '',
      id: q.id,
      title: d.title,
      currency: d.currency,
      total: d.total,
      recurringTotal: d.recurringTotal || 0,
      quoteType: d.quoteType || 'project',
      milestones: d.paymentMilestones || defaultMilestones()
    });
  }
  return result;
}
async function create(input, actor = null) {
  if (typeof input.clientId !== 'string' || !/^[a-f0-9]{64}$/.test(input.clientId)) fail('Add and select a registered client before creating billing.');
  if (actor?.id && ['setup', 'milestone', 'monthly'].includes(input.billingKind)) {
    if (!actor?.id) fail('An authorized administrator is required.', 403);
    const client = await Client.findByPk(input.clientId, { logging: false });
    if (!client?.isActive) fail('Select an active registered client.');
    await require('../finance/workflow-projects').sync(actor);
    const project = (await require('../finance/workflow-projects').projects()).find(p => p.client_id === client.id && (input.quotationId ? p.quotation_id === Number(input.quotationId) : p.manual_client_id === client.id));
    if (!project && input.billingKind === 'setup') fail('Choose the existing client setup or an approved quotation belonging to this client.');
    if (project && project.billingPeriod !== 'yearly') {
      const stageKey = input.billingKind === 'setup' ? 'setup' : input.billingKind === 'milestone' ? `milestone:${input.milestoneId}` : `monthly:${input.period}`;
      return require('../finance/workflow-payments').bill(actor, project.id, { ...input, stageKey });
    }
  }
  if (input.billingKind === 'setup') fail('An authorized administrator and existing setup agreement are required.', 403);
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED',
    logging: false
  }, async transaction => {
    const client = await Client.findByPk(input.clientId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
      logging: false
    });
    if (!client || !client.isActive) fail('Select an active registered client.');
    const p = profile(client.billingProfile || {}, client.type);
    const kind = input.billingKind || 'monthly';
    if (!['monthly', 'milestone'].includes(kind)) fail('Choose monthly billing or a development milestone.');
    if (kind === 'monthly' && !await require('../master-data/service').billingAllowed(client,transaction)) fail('This subscription system is hidden from monthly Billing in Master Data.');
    if (kind === 'monthly' && p.channel === 'website') fail('Monthly billing is handled on this client’s website. Record its external monthly payment in Finance Projects.');
    let q = null,
      d = null,
      document,
      billingKey;
    let registered;
    if (input.quotationId) {
      q = await Quotation.findByPk(input.quotationId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
        logging: false,
        paranoid: false
      });
      registered = q ? await require('../models').PosSubscription.findByPk(q.id, {
        transaction,
        logging: false
      }) : null;
      d = registered ? require('./pos-upgrade').latestRate(registered.revisions)?.document : q?.document;
      if (!d || q.deletedAt && !registered || !await require('./client-sections').matches(client,d,transaction) || !registered && !require('./quotation-workflow').approved(q)) fail('Choose an approved quotation belonging to this client.');
      if (kind === 'monthly' && d.systemId && !(await require('../master-data/service').systems()).some(s => s.id === d.systemId && s.showInBilling)) fail('This system is excluded from monthly Billing in Master Data. Record its external monthly collection in Finance Projects.');
    }
    // A Finance-generated statement is the same client obligation, even though
    // the older Sales screen uses a different billing key.
    const project = await require('../finance/db').one(q ? 'SELECT id FROM finance_projects WHERE quotation_id=:id' : 'SELECT id FROM finance_projects WHERE manual_client_id=:id', { id: q?.id || client.id }, transaction);
    if (project) {
      const stageKey = kind === 'monthly' ? `monthly:${input.period}` : `milestone:${input.milestoneId}`;
      const link = await require('../finance/db').one('SELECT billing_id FROM finance_bill_project_links WHERE project_id=:id AND stage_key=:stage', { id: project.id, stage: stageKey }, transaction);
      if (link) return BillingStatement.findByPk(link.billing_id, { transaction, logging: false });
    }
    if (kind === 'monthly') {
      if (client.type === 'project') fail('Custom Development is billed by development milestone, not monthly subscription.');
      if (q) {
        const previous = (await BillingStatement.findAll({
          where: {
            quotationId: q.id
          },
          order: [['id', 'ASC']],
          transaction,
          logging: false
        })).find(b => b.document.goLiveOn);
        if (previous && input.goLiveOn !== previous.document.goLiveOn) fail('Use the official Go-Live date already recorded for this billing agreement.');
        let rate;
        if (d.quoteType === 'pos' || registered) {
          const s = await require('./pos-subscriptions').loadSubscription(q.id, transaction, true);
          rate = require('./pos-subscriptions').billingSource(s.revisions, input);
        }
        document = B.createBillingDocument(q, input, rate);
      } else {
        const previous = (await BillingStatement.findAll({
          where: {
            clientId: client.id,
            quotationId: null
          },
          order: [['id', 'ASC']],
          transaction,
          logging: false
        })).find(b => b.document.goLiveOn);
        if (previous && p.goLiveOn !== previous.document.goLiveOn) fail('Use the official Go-Live date already recorded for this billing agreement.');
        if (!p.title || p.monthlyFee <= 0) fail('Save the project title and agreed monthly fee in this client’s Billing Setup first.');
        const goLiveOn = date(p.goLiveOn, 'official Go-Live date');
        if (goLiveOn > new Date().toLocaleDateString('en-CA', {
          timeZone: 'Asia/Manila'
        }) || input.period < goLiveOn.slice(0, 7)) fail('Monthly billing starts after official Go-Live.');
        document = B.createManualBillingDocument({
          ...input,
          clientName: client.clientName,
          clientEmail: client.clientEmail,
          clientAddress: client.clientAddress,
          title: p.title,
          currency: p.currency,
          taxRate: 0,
          taxTreatment: 'non_vat',
          paymentInstructions: p.paymentInstructions,
          items: [{
            description: client.type === 'hybrid' ? 'Monthly Maintenance Fee' : 'Monthly Subscription Fee',
            quantity: 1,
            unitPrice: p.monthlyFee
          }]
        });
        document.goLiveOn = goLiveOn;
      }
      document.recurringKind = client.type === 'hybrid' ? 'maintenance' : 'subscription';
      billingKey = key([q ? 'quote' : 'client', q?.id || client.id, 'monthly', document.period]);
    } else {
      if (!['project', 'hybrid'].includes(client.type)) fail('Development milestone reminders apply to Custom Development and Hybrid clients.');
      const total = Number(d?.total ?? p.developmentFee),
        milestones = d?.paymentMilestones || p.milestones;
      if (total <= 0 || !d && !p.title) fail('Save the project title and development fee in Billing Setup first.');
      const schedule = milestoneAmounts({
          paymentMilestones: milestones,
          total
        }, total),
        milestone = schedule.find(m => m.id === input.milestoneId);
      if (!milestone) fail('Choose an agreed payment milestone.');
      const payments = q ? await QuotationPayment.findAll({
        where: {
          quotationId: q.id
        },
        transaction,
        logging: false
      }) : [];
      const verified = payments.filter(pay => (pay.agreement?.milestone?.id || pay.milestoneId) === milestone.id).reduce((s, pay) => s + Math.round(Number(pay.amount) * 100), 0);
      const remaining = Math.max(0, Math.round(milestone.amount * 100) - verified) / 100;
      if (!remaining) fail('This milestone is already fully paid.');
      document = B.createManualBillingDocument({
        ...input,
        clientName: client.clientName,
        clientEmail: client.clientEmail,
        clientAddress: client.clientAddress,
        title: d?.title || p.title,
        currency: d?.currency || p.currency,
        taxRate: 0,
        taxTreatment: 'non_vat',
        paymentInstructions: d?.paymentInstructions || p.paymentInstructions,
        items: [{
          description: `${milestone.name} (${milestone.percentage}%) — ${milestone.description}`,
          quantity: 1,
          unitPrice: remaining
        }]
      });
      document.milestone = {
        ...milestone,
        verifiedAmount: verified / 100
      };
      document.quotationReference = q ? `ZO-${new Date(q.createdAt).getUTCFullYear()}-${String(q.id).padStart(5, '0')}` : null;
      billingKey = key([q ? 'quote' : 'client', q?.id || client.id, 'milestone', milestone.id]);
    }
    const legacy = await BillingStatement.findAll({
      where: {
        clientId: client.id,
        period: document.period
      },
      transaction,
      logging: false
    });
    if (kind === 'monthly' && legacy.some(b => !b.document.billingKind && (!b.quotationId || b.quotationId === q?.id))) fail('An existing statement for this client and month needs review. Open the saved statement instead of creating a duplicate.', 409);
    if (await BillingStatement.findOne({
      where: {
        billingKey
      },
      transaction,
      logging: false
    })) fail(kind === 'monthly' ? 'A statement already exists for this client/source and month. Open the existing bill.' : 'This milestone already has a statement. Open its existing reminder.', 409);
    document = {
      ...document,
      clientId: client.id,
      billingKind: kind,
      businessModel: client.type,
      ownership: ['project', 'hybrid'].includes(client.type) ? 'client' : 'zeroone'
    };
    const statement = await BillingStatement.create({
      clientId: client.id,
      quotationId: q?.id || null,
      billingKey,
      period: document.period,
      document
    }, {
      transaction,
      logging: false
    });
    await require('./record-activity').recordBilling(statement, actor?.id, 'billing.created', transaction, { amount: document.amountDue ?? document.total });
    return statement;
  });
}
module.exports = {
  linkLegacy,
  profile,
  clients,
  saveProfile,
  sources,
  create,
  key,
  typeOf,
  normalize
};
