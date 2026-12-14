const assert = require('node:assert/strict');

module.exports = async ({ D, actors, api, today }) => {
  const owner = actors.alriza;
  async function fixture(paid) {
    const created = await api(owner, '/api/admin/clients', {
      clientName: 'Client deletion fixture', clientEmail: `delete-${D.id()}@finance.test`
    });
    assert.equal(created.status, 201);
    const { client } = await created.json();
    const bill = await api(owner, '/api/admin/billing/manual', {
      clientId: client.id, billingType: 'manual', title: 'Client deletion project', amount: '100.00',
      issuedOn: today, dueOn: today, currency: 'PHP', requestKey: D.id()
    });
    assert.equal(bill.status, 201);
    const { statement, projectId } = await bill.json();
    if (paid) {
      const receipt = await api(owner, '/api/admin/billing/' + statement.id + '/paid', {
        confirmed: true, paymentDetails: { paymentMode: 'cash', paymentDate: today, reference: `DELETE-TEST-${D.id()}` }
      });
      assert.equal(receipt.status, 200);
    }
    return { client, statement, projectId };
  }
  const empty = await fixture(false);
  const protectedRecord = await fixture(true);
  const path = record => '/api/admin/clients/' + record.client.id;
  assert.equal((await api(actors.paul, path(empty), { confirmed: true }, 'DELETE')).status, 403);
  assert.equal((await api(owner, path(empty), {}, 'DELETE')).status, 400);
  assert.equal((await api(owner, path(protectedRecord), { confirmed: true }, 'DELETE')).status, 409);
  const deleted = await api(owner, path(empty), { confirmed: true }, 'DELETE');
  assert.equal(deleted.status, 200, await deleted.clone().text());
  assert.equal((await api(owner, path(empty) + '?type=all')).status, 404);
  assert.equal(await D.one('SELECT id FROM billing_statements WHERE id=:id', { id: empty.statement.id }), undefined);
  assert.equal(await D.one('SELECT id FROM finance_projects WHERE id=:id', { id: empty.projectId }), undefined);
  assert(await D.one('SELECT id FROM billing_statements WHERE id=:id', { id: protectedRecord.statement.id }));
};
