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
    'Custom - Upgrade Existing Application', 'Subscription - Additional Features'
  ]);
  const input = {
    clientId: client.id, title: 'Reporting improvements', amount: '4250.50',
    currency: 'PHP', issuedOn: today, dueOn: today, requestKey: D.id(),
    projectFeatures: [{ id: 'exports', category: 'Reports', title: 'CSV export', subFeatures: ['Date filters'], status: 'included' }]
  };
  assert.equal((await api(actors.alriza, route, { ...input, billingType: 'invalid' })).status, 400);
  assert.equal((await api(actors.alriza, route, { ...input, billingType: 'custom_upgrade', amount: '0' })).status, 400);
  assert.equal((await projectRows()).length, 0);

  for (const type of options.types) {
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
    assert.equal(project.group, type.id === 'custom_upgrade' ? 'project' : 'subscription');
    assert.equal(project.confirmedAgreement, null);
    assert.equal(project.monthlyAllowed, false);
    assert.equal(project.remaining, '4250.50');
    assert.deepEqual(project.bills.map(bill => bill.id), [saved.statement.id]);
    assert.equal(project.milestones[0].stageKey, project.bills[0].stageKey);
    assert.equal((await api(actors.alriza, '/api/admin/billing/' + saved.statement.id + '/pdf')).status, 200);

    const deletion = require('../utils/billing-deletion');
    let statement = saved.statement;
    if (type.id === 'custom_upgrade') {
      let code;
      const actor = actors.alriza;
      const { challengeId } = await deletion.requestBillingDeletion([statement.id], actor.id, async message => {
        code = message.body.content.split('\n').find(line => /^\d{6}$/.test(line));
      });
      await deletion.confirmBillingDeletion([statement.id], actor.id, challengeId, code);
      const retained = (await require('./workflow').projectSummaries(null, undefined, saved.projectId)).projects[0];
      assert.deepEqual(retained.bills, []);
      assert.equal(retained.remaining, '4250.50');
      assert.equal((await api(actor, route, specification)).status, 409);
      const reissued = await require('./workflow-payments').bill(actor, saved.projectId, {
        stageKey: retained.milestones[0].stageKey, issuedOn: today, dueOn: today
      });
      assert.notEqual(reissued.id, statement.id);
      assert.equal(reissued.document.billingTypeLabel, type.label);
      assert.deepEqual(reissued.document.projectFeatures, statement.document.projectFeatures);
      statement = reissued;
    }

    const paid = await api(actors.alriza, '/api/admin/billing/' + statement.id + '/paid', {
      confirmed: true, paymentDetails: { paymentMode: 'cash', paymentDate: today, reference: `MANUAL-BILL-${D.id()}` }
    });
    assert.equal(paid.status, 200, await paid.clone().text());
    await assert.rejects(deletion.requestBillingDeletion([statement.id], actors.alriza.id, () => {
      throw new Error('Paid bills must not send a deletion code');
    }), error => error.statusCode === 409);
    const verified = (await require('./workflow').projectSummaries(null, undefined, saved.projectId)).projects[0];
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
};
