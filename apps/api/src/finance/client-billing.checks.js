const assert = require('node:assert/strict');
module.exports = async function ({
  actors,
  api,
  today
}) {
  const {
    Client,
    BillingStatement,
    Quotation
  } = require('../models');
  const B = require('../utils/client-billing');
  const {
    clientId
  } = require('../utils/client-records');
  const {
    documentHash
  } = require('../utils/quotation-response');
  const dates = {
    period: today.slice(0, 7),
    issuedOn: today,
    dueOn: today
  };
  assert.equal((await api(actors.alriza, '/api/admin/billing', {
    ...dates
  })).status, 400);
  assert([401, 403].includes((await api(actors.khalid, '/api/admin/billing/clients')).status));
  const created = [];
  for (const type of ['project', 'subscription', 'solutions', 'hybrid']) {
    const clientName = `Billing ${type}`,
      clientEmail = `${type}@billing.test`;
    const setup = B.profile({
      title: 'Existing system',
      goLiveOn: '2026-01-01',
      monthlyFee: type === 'project' ? 0 : 1500,
      developmentFee: 10000.01
    }, type);
    const r = await api(actors.alriza, '/api/admin/clients', {
      registration: { method: 'in_person', signedOn: today, signerName: 'Fixture signatory', confirmed: true },
      type,
      clientName,
      clientEmail,
      billingProfile: setup
    });
    assert.equal(r.status, 201, JSON.stringify(await r.clone().json()));
    const client = (await r.json()).client;
    created.push(client);
    const eligible = (await (await api(actors.paul, '/api/admin/billing/clients')).json()).clients;
    assert(eligible.some(c => c.id === client.id));
    assert.equal((await api(actors.alriza, '/api/admin/clients', {
      registration: { method: 'in_person', signedOn: today, signerName: 'Fixture signatory', confirmed: true },
      type,
      clientName,
      clientEmail
    })).status, 409);
    if (type !== 'project') {
      const b = await B.create({
        ...dates,
        clientId: client.id
      });
      assert.equal(Number(b.document.total), 1500);
      assert.match(b.document.items[0].description, type === 'hybrid' ? /Maintenance Fee/ : /Subscription Fee/);
      await assert.rejects(B.create({
        ...dates,
        clientId: client.id
      }), /already exists/);
    } else await assert.rejects(B.create({
      ...dates,
      clientId: client.id
    }), /milestone/);
    if (['project', 'hybrid'].includes(type)) {
      const amounts = [];
      for (const milestoneId of ['upfront', 'development', 'go_live']) {
        const b = await B.create({
          ...dates,
          clientId: client.id,
          billingKind: 'milestone',
          milestoneId
        });
        amounts.push(b.document.total);
        await assert.rejects(B.create({
          ...dates,
          period: '2026-12',
          clientId: client.id,
          billingKind: 'milestone',
          milestoneId
        }), /already has a statement/);
      }
      assert.equal(Math.round(amounts.reduce((a, b) => a + b, 0) * 100), 1000001);
    }
    const history = await api(actors.alriza, `/api/admin/clients/${client.id}?type=${type}`);
    assert.equal(history.status, 200);
    const payload = await history.json();
    assert(payload.client.registered);
    assert(payload.statements.length > 0);
  }
  const hybrid = created.find(c => c.type === 'hybrid'),
    subscription = created.find(c => c.type === 'subscription');
  await B.saveProfile(subscription.id, {
    ...subscription.billingProfile,
    channel: 'website'
  });
  await assert.rejects(B.create({
    ...dates,
    period: '2026-12',
    clientId: subscription.id
  }), /website/);
  const d = {
    quoteType: 'hybrid',
    title: 'Approved hybrid',
    clientName: hybrid.clientName,
    clientEmail: hybrid.clientEmail,
    currency: 'PHP',
    total: 20000,
    items: [{
      chargeType: 'recurring',
      description: 'Maintenance',
      quantity: 1,
      unitPrice: 2000
    }],
    taxRate: 0
  };
  const hash = documentHash(d),
    q = await Quotation.create({
      document: d,
      contractState: {
        status: 'finalized',
        documentHash: hash
      },
      clientResponse: {
        action: 'accept',
        documentHash: hash,
        signature: {
          signedAt: new Date().toISOString()
        },
        document: d
      }
    }, {
      logging: false
    });
  await assert.rejects(B.create({
    ...dates,
    clientId: created[0].id,
    quotationId: q.id,
    billingKind: 'milestone',
    milestoneId: 'upfront'
  }), /belonging/);
  const qb = await B.create({
    ...dates,
    clientId: hybrid.id,
    quotationId: q.id,
    goLiveOn: '2026-01-01'
  });
  assert.equal(qb.document.total, 2000);
  await assert.rejects(B.create({
    ...dates,
    period: '2026-12',
    clientId: hybrid.id,
    quotationId: q.id,
    goLiveOn: '2026-02-01'
  }), /already recorded/);
  // A registered POS agreement survives archival or edits of its original quotation.
  const pos = created.find(c => c.type === 'solutions');
  const pd = {
    ...d,
    quoteType: 'pos',
    clientName: pos.clientName,
    clientEmail: pos.clientEmail,
    hasRecurring: true,
    recurringTotal: 2000
  };
  const pq = await Quotation.create({
    document: {
      ...pd,
      clientName: 'Edited draft identity'
    }
  }, {
    logging: false
  });
  await require('../models').PosSubscription.create({
    quotationId: pq.id,
    revisions: [{
      kind: 'new',
      sequence: 0,
      quotationId: pq.id,
      reference: 'POS-ORIGINAL',
      documentHash: documentHash(pd),
      signedAt: '2026-01-01T00:00:00Z',
      effectiveOn: '2026-01-01',
      document: pd
    }]
  }, {
    logging: false
  });
  await pq.destroy({
    logging: false
  });
  assert((await B.sources(pos)).some(source => source.id === pq.id));
  const pb = await B.create({
    ...dates,
    clientId: pos.id,
    quotationId: pq.id,
    goLiveOn: '2026-01-01'
  });
  assert.equal(pb.document.total, 2000);
  assert.equal(pb.document.clientName, pos.clientName);
  const unmatched = await BillingStatement.create({
    period: '2026-02',
    document: {
      clientName: 'Unmatched',
      title: 'Original document',
      total: 15,
      currency: 'PHP'
    }
  }, {
    logging: false
  });
  assert.equal((await api(actors.alriza, `/api/admin/billing/${unmatched.id}/client`, {
    clientId: hybrid.id
  }, 'PATCH')).status, 400);
  assert.equal((await api(actors.alriza, `/api/admin/billing/${unmatched.id}/client`, {
    clientId: hybrid.id,
    confirmed: true
  }, 'PATCH')).status, 200);
  await unmatched.reload();
  assert.equal(unmatched.clientId, hybrid.id);
  assert.equal(unmatched.document.clientName, 'Unmatched');
  assert.equal((await api(actors.alriza, `/api/admin/billing/${unmatched.id}/client`, {
    clientId: pos.id,
    confirmed: true
  }, 'PATCH')).status, 409);
  const old = await BillingStatement.create({
    quotationId: null,
    period: '2026-03',
    document: {
      clientName: 'Legacy Billing',
      clientEmail: 'legacy@billing.test',
      total: 456,
      currency: 'PHP',
      title: 'Old charges'
    }
  }, {
    logging: false
  });
  const legacy = await Client.create({
    id: clientId('hybrid', 'Legacy Billing', 'legacy@billing.test'),
    type: 'hybrid',
    clientName: 'Legacy Billing',
    clientEmail: 'legacy@billing.test',
    clientAddress: '',
    contactPerson: ''
  }, {
    logging: false
  });
  await B.linkLegacy(legacy);
  await old.reload();
  assert.equal(old.clientId, legacy.id);
  assert.equal(old.document.total, 456);
  const quotedLegacy = await BillingStatement.create({
    quotationId: q.id,
    period: '2026-04',
    document: {
      clientName: hybrid.clientName,
      clientEmail: hybrid.clientEmail,
      title: 'Older quoted bill',
      total: 500,
      currency: 'PHP'
    }
  }, {
    logging: false
  });
  await B.linkLegacy(hybrid);
  await quotedLegacy.reload();
  assert.equal(quotedLegacy.clientId, hybrid.id);
  const [year, month] = dates.period.split('-').map(Number);
  const nextPeriod = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7);
  const concurrent = await Promise.allSettled([B.create({
    ...dates,
    period: nextPeriod,
    clientId: hybrid.id
  }), B.create({
    ...dates,
    period: nextPeriod,
    clientId: hybrid.id
  })]);
  assert.equal(concurrent.filter(r => r.status === 'fulfilled').length, 1);
  assert.match(concurrent.find(r => r.status === 'rejected').reason.message, /already exists/);
  const snapshot = JSON.stringify(old.document);
  await require('../utils/client-billing-schema').migrate();
  await old.reload();
  assert.equal(JSON.stringify(old.document), snapshot);
  console.log('Client billing checks passed: client-first registration, personal access, monthly fees, milestone rounding, source ownership, duplicate protection, Go-Live locking, legacy linking and unchanged documents.');
};
