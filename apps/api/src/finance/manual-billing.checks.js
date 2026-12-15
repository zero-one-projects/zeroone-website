const assert = require('node:assert/strict');

module.exports = async ({ D, actors, api, today }) => {
  const route = '/api/admin/billing/manual';
  const registration = await api(actors.alriza, '/api/admin/clients', {
    clientName: 'Past manual billing client',
    clientEmail: `past-manual-billing-${D.id()}@finance.test`,
    clientAddress: 'Pagadian City',
    isActive: true
  });
  assert.equal(registration.status, 201, await registration.clone().text());
  const { client } = await registration.json();
  const projectRows = () => D.rows('SELECT id FROM finance_projects WHERE client_id=:client', { client: client.id });
  assert.equal((await projectRows()).length, 0);

  const response = await api(actors.alriza, route + '/options');
  assert.equal(response.status, 200);
  const options = await response.json();
  assert(options.clients.some(row => row.id === client.id));
  assert.deepEqual(options.types.map(type => type.label), [
    'Custom Development - Upgrade Existing', 'Subscription-Based Solutions - Upgrade Existing',
    'Custom Subscription Systems - Upgrade Existing', 'Hybrid Solutions - Upgrade Existing', 'Manual Billing'
  ]);
  const input = {
    clientId: client.id, title: 'Reporting improvements', amount: '4250.50',
    currency: 'PHP', issuedOn: today, dueOn: today, requestKey: D.id(),
    projectFeatures: [{ id: 'exports', category: 'Reports', title: 'CSV export', subFeatures: ['Date filters'], status: 'included' }]
  };
  assert.equal((await api(actors.alriza, route, { ...input, billingType: 'invalid' })).status, 400);
  assert.equal((await api(actors.alriza, route, { ...input, billingType: 'manual', amount: '0' })).status, 400);
  assert.equal((await projectRows()).length, 0);

  const manual = options.types.find(type => type.id === 'manual');
  for (const type of [manual, { id: 'subscription_features', label: 'Subscription - Additional Features' }]) {
    const specification = { ...input, billingType: type.id, requestKey: D.id() };
    const requests = await Promise.all([
      api(actors.alriza, route, specification), api(actors.alriza, route, specification)
    ]);
    assert.deepEqual(requests.map(request => request.status).sort(), [200, 201],
      (await Promise.all(requests.map(request => request.clone().text()))).join('\n'));
    const [saved, repeated] = await Promise.all(requests.map(request => request.json()));
    assert.equal(saved.statement.id, repeated.statement.id);
    assert.equal(saved.projectId, repeated.projectId);
    assert.equal(saved.statement.document.clientName, client.clientName);
    assert.equal(saved.statement.document.billingTypeLabel, type.label);
    assert.equal(saved.statement.document.amountDue, 4250.50);
    assert.deepEqual(saved.statement.document.projectFeatures[0].subFeatures, ['Date filters']);
    assert.equal(saved.statement.paidAt, null);
    assert.equal((await api(actors.alriza, route, { ...specification, amount: '1.00' })).status, 409);

    const { projects } = await require('./workflow').projectSummaries(null, undefined, saved.projectId);
    const [project] = projects;
    assert.equal(project.client_id, client.id);
    assert.equal(project.origin, 'manual_billing');
    assert.equal(project.group, type.id === 'manual' ? 'project' : 'subscription');
    assert.equal(project.confirmedAgreement, null);
    assert.equal(project.monthlyAllowed, false);
    assert.equal(project.remaining, '4250.50');
    assert.deepEqual(project.bills.map(bill => bill.id), [saved.statement.id]);
    assert.equal(project.milestones[0].stageKey, project.bills[0].stageKey);
    assert.equal((await api(actors.alriza, '/api/admin/billing/' + saved.statement.id + '/pdf')).status, 200);

    let { statement, projectId } = saved;
    if (type.id === 'manual') {
      const actor = actors.alriza;
      const { BillingStatement } = require('../models');
      const extra = await BillingStatement.create({
        clientId: client.id, period: statement.period, document: { ...statement.document, financeStageKey: 'upgrade:extra' }
      });
      await D.run("INSERT INTO finance_bill_project_links (billing_id,project_id,stage_key) VALUES (:bill,:projectId,'upgrade:extra')",
        { bill: extra.id, projectId });
      const removeExtra = await api(actor, '/api/admin/billing/delete', { ids: [extra.id], confirmed: true });
      assert.equal(removeExtra.status, 200, await removeExtra.clone().text());
      assert.deepEqual((await removeExtra.json()).deletedProjectIds, []);
      assert(await D.one('SELECT id FROM finance_projects WHERE id=:projectId', { projectId }));

      const deleted = await api(actor, '/api/admin/billing/delete', { ids: [statement.id], confirmed: true });
      assert.equal(deleted.status, 200, await deleted.clone().text());
      assert.deepEqual((await deleted.json()).deletedProjectIds, [projectId]);
      assert.equal(await D.one('SELECT id FROM finance_projects WHERE id=:projectId', { projectId }), undefined);
      const history = await api(actor, '/api/admin/finance/workspace/projects/deletion-history');
      assert((await history.json()).entries.some(entry => entry.label === 'Project deleted' &&
        entry.details.some(detail => detail.value === specification.title)));
      assert.equal((await api(actor, route, specification)).status, 409);
      const reissue = await api(actor, route, { ...specification, requestKey: D.id() });
      assert.equal(reissue.status, 201, await reissue.clone().text());
      const reissued = await reissue.json();
      assert.notEqual(reissued.projectId, projectId);
      ({ statement, projectId } = reissued);
    }

    const paid = await api(actors.alriza, '/api/admin/billing/' + statement.id + '/paid', {
      confirmed: true, paymentDetails: { paymentMode: 'cash', paymentDate: today, reference: `MANUAL-BILL-${D.id()}` }
    });
    assert.equal(paid.status, 200, await paid.clone().text());
    const blocked = await api(actors.alriza, '/api/admin/billing/delete', { ids: [statement.id], confirmed: true });
    assert.equal(blocked.status, 409);
    const verified = (await require('./workflow').projectSummaries(null, undefined, projectId)).projects[0];
    assert.equal(verified.remaining, '0.00');
    assert.equal(verified.receipts.length, 1);
    assert.equal(verified.receipts[0].monthly, false);
    assert.equal(require('./workflow').category(verified.receipts[0]), type.id);
  }

  assert.equal((await projectRows()).length, 2);
  const profile = await api(actors.alriza, '/api/admin/clients/' + client.id + '?type=all');
  assert.equal(profile.status, 200);
  const { projectSummary } = await profile.json();
  assert.equal(projectSummary.filter(project => project.billingStatements.length === 1).length, 2);

  const actor = actors.alriza;
  const legacyResponse = await api(actor, route, { ...input, billingType: 'manual', requestKey: D.id() });
  assert.equal(legacyResponse.status, 201);
  const legacy = await legacyResponse.json();
  const { BillingStatement } = require('../models');
  await D.sequelize.transaction(async tx => {
    const oldBill = await BillingStatement.findByPk(legacy.statement.id, { transaction: tx });
    await require('../utils/record-activity').recordBilling(oldBill, actor.id, 'billing.deleted', tx, { billingKey: oldBill.billingKey });
    await oldBill.destroy({ transaction: tx });
  });
  const cleanup = require('../utils/billing-project-deletion').removePreviouslyOrphanedProjects;
  assert.equal(await cleanup(), 1);
  assert.equal(await cleanup(), 0);
  assert.equal(await D.one('SELECT id FROM finance_projects WHERE id=:id', { id: legacy.projectId }), undefined);

  const registerOther = await api(actor, '/api/admin/clients', {
    clientName: 'Other billing client', clientEmail: `other-billing-${D.id()}@finance.test`, isActive: true
  });
  assert.equal(registerOther.status, 201);
  const other = (await registerOther.json()).client;
  async function existingProject(model, { ownerId = client.id, status = 'approved', currency = 'PHP' } = {}) {
    const id = D.id();
    await require('./service').insert('finance_projects', {
      id, client_id: ownerId, model, title: `Existing ${model}`, currency,
      document_hash: require('../utils/quotation-response').documentHash({ id }),
      contract_value: '5000.00', status,
      shares: JSON.stringify(require('./engine').defaultShares),
      configuration: JSON.stringify({ title: `Existing ${model}`, currency, developmentFee: '5000.00', independentAgreement: true })
    });
    return id;
  }
  const custom = await existingProject('project');
  const retail = await existingProject('pos');
  const subscription = await existingProject('subscription');
  const hybrid = await existingProject('hybrid', { currency: 'USD' });
  const closed = await existingProject('project', { status: 'closed' });
  const foreign = await existingProject('project', { ownerId: other.id });
  const expected = { [custom]: 'project', [retail]: 'solutions', [subscription]: 'subscription', [hybrid]: 'hybrid' };

  const lookup = await api(actor, route + '/projects?clientId=' + client.id);
  assert.equal(lookup.status, 200);
  const { projects: active } = await lookup.json();
  for (const [id, model] of Object.entries(expected)) assert.equal(active.find(item => item.id === id)?.model, model);
  assert(!active.some(item => item.id === foreign || item.id === closed));

  const totalBefore = (await projectRows()).length;
  const invalid = { ...input, billingType: 'upgrade_project', requestKey: D.id() };
  for (const projectId of ['', foreign, closed, retail]) {
    assert.equal((await api(actor, route, { ...invalid, projectId })).status, 400);
  }
  assert.equal((await api(actor, route, { ...invalid, billingType: 'upgrade_hybrid', projectId: hybrid })).status, 400);

  for (const [projectId, model] of Object.entries(expected)) {
    const specification = { ...input, projectId, billingType: `upgrade_${model}`, amount: '6500.00',
      currency: model === 'hybrid' ? 'USD' : 'PHP', requestKey: D.id() };
    const result = await api(actor, route, specification);
    assert.equal(result.status, 201, await result.clone().text());
    const saved = await result.json();
    assert.equal(saved.projectId, projectId);
    assert.equal(saved.statement.document.financeProjectId, projectId);
    assert.match(saved.statement.document.financeStageKey, /^upgrade:/);
    const repeated = await api(actor, route, specification);
    assert.equal(repeated.status, 200, await repeated.clone().text());
    assert.equal((await repeated.json()).statement.id, saved.statement.id);
    assert.equal((await api(actor, route, { ...specification, amount: '1.00' })).status, 409);

    if (model === 'project') {
      const deleted = await api(actor, '/api/admin/billing/delete', { ids: [saved.statement.id], confirmed: true });
      assert.equal(deleted.status, 200, await deleted.clone().text());
      assert.deepEqual((await deleted.json()).deletedProjectIds, []);
      const [retained] = (await require('./workflow').projectSummaries(null, undefined, projectId)).projects;
      assert.equal(retained.remaining, '5000.00');
      assert(!retained.bills.some(bill => bill.id === saved.statement.id));
      continue;
    }

    const paid = await api(actor, '/api/admin/billing/' + saved.statement.id + '/paid', {
      confirmed: true, paymentDetails: { paymentMode: 'cash', paymentDate: today, reference: `UPGRADE-BILL-${D.id()}` }
    });
    assert.equal(paid.status, 200, await paid.clone().text());
    const [project] = (await require('./workflow').projectSummaries(null, undefined, projectId)).projects;
    assert.equal(project.remaining, '5000.00');
    assert.equal(project.bills.find(item => item.id === saved.statement.id)?.remaining, '0.00');
    assert.equal(project.receipts.find(item => item.billingId === saved.statement.id)?.upgrade, true);
  }
  assert.equal((await projectRows()).length, totalBefore);

};
