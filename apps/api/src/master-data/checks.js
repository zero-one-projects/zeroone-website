const assert = require('node:assert/strict');
module.exports = async ({
  actors,
  api,
  today
}) => {
  const {
      Client,
      BillingStatement
    } = require('../models'),
    {
      clientId
    } = require('../utils/client-records'),
    B = require('../utils/client-billing');
  const url = '/api/admin/master-data';
  assert.equal((await api(actors.paul, url + '/users')).status, 403);
  assert.equal((await api(actors.paul, url + '/systems', {
    name: 'Unauthorized',
    showInBilling: true
  })).status, 403);
  const initial = await (await api(actors.alriza, url + '/users')).json();
  assert(initial.users.some(u => u.ownerKey === 'paul'));
  assert(initial.users.some(u => u.ownerKey === 'khalid'));
  assert(!JSON.stringify(initial).includes('password'));
  assert.equal(initial.users.find(u=>u.ownerKey==='paul').access,'CEO / Operational Finance');
  assert.equal(initial.users.find(u=>u.ownerKey==='paul').permissions.financeOperationsWrite,true);
  assert.equal(initial.users.find(u=>u.ownerKey==='paul').permissions.finance,false);
  assert.equal(initial.users.find(u=>u.ownerKey==='khalid').access,'Corporate Secretary / View-only Finance');
  assert.equal(initial.users.find(u=>u.ownerKey==='khalid').permissions.financeOperationsWrite,false);
  assert.equal(initial.users.find(u=>u.ownerKey==='khalid').permissions.financeOperations,true);

  const create = await api(actors.alriza, url + '/users', {
    name: 'Master Test Admin',
    email: 'master-user@test.example',
    access: 'admin',
    isActive: true
  });
  assert.equal(create.status, 201);
  const user = (await create.json()).user;
  assert.equal(user.isActive, false);
  assert.equal((await api(actors.alriza, url + '/users', {
    name: 'Duplicate',
    email: user.email,
    access: 'admin'
  })).status, 409);
  assert.equal((await api(actors.alriza, url + '/users', {
    name: 'Duplicate CEO',
    email: 'duplicate-ceo@test.example',
    access: 'paul'
  })).status, 409);
  assert.equal((await api(actors.alriza, url + '/users', {
    name: 'Forbidden',
    email: 'forbidden@test.example',
    access: 'alriza'
  })).status, 400);
  const self = initial.users.find(u => u.id === actors.alriza.id);
  assert.equal((await api(actors.alriza, url + '/users/' + self.id, {
    ...self,
    isActive: false
  }, 'PATCH')).status, 400);
  const link = await (await api(actors.alriza, url + '/users/' + user.id + '/setup-link', {})).json();
  assert.match(link.setupLink, /#([a-f0-9]{64})$/);
  const token = link.setupLink.split('#')[1];
  assert.equal((await api(actors.alriza, '/api/auth/owner-setup', {
    token,
    password: 'Isolated-Master-Password-123'
  })).status, 200);
  assert.equal((await api(actors.alriza, '/api/auth/owner-setup', {
    token,
    password: 'Isolated-Master-Password-123'
  })).status, 410);
  const active = await require('../models').User.findByPk(user.id, {
    logging: false
  });
  assert.equal(active.isActive, true);
  const auth = await api({
    id: user.id
  }, '/api/admin/master-data/users');
  assert.equal(auth.status, 403);
  assert.equal((await api({
    id: user.id
  }, '/api/admin/finance')).status, 403);
  assert.equal((await api(actors.alriza, url + '/users/' + user.id, {
    name: user.name,
    email: user.email,
    isActive: false
  }, 'PATCH')).status, 200);
  assert.equal((await api({
    id: user.id
  }, '/api/admin/clients')).status, 401);
  const added = await api(actors.alriza, url + '/systems', {
    name: 'Registered Subscription Test',
    type: 'subscription',
    description: 'A subscription system',
    showInBilling: false
  });
  assert.equal(added.status, 201);
  const system = (await added.json()).system;
  assert.equal((await api(actors.alriza, url + '/systems', {
    name: system.name,
    showInBilling: true
  })).status, 409);
  assert.equal((await api(actors.alriza, url + '/systems', {
    name: 'Development is not subscription',
    type: 'hybrid',
    showInBilling: true
  })).status, 400);
  const name = 'Catalog Billing Client',
    email = 'catalog@billing.test';
  const registered = await api(actors.alriza, '/api/admin/clients', {
    registration: { method: 'in_person', signedOn: today, signerName: 'Fixture signatory', confirmed: true },
    type: 'solutions',
    subscriptionSolution: system.id,
    clientName: name,
    clientEmail: email,
    clientAddress: '',
    billingProfile: B.profile({
      title: 'Catalog system',
      goLiveOn: '2026-01-01',
      monthlyFee: 1200
    }, 'solutions')
  });
  assert.equal(registered.status, 201);
  const id = clientId('solutions', name, email);
  const eligible = async () => (await (await api(actors.alriza, '/api/admin/billing/clients')).json()).clients.some(c => c.id === id);
  assert.equal(await eligible(), false);
  const input = {
    clientId: id,
    period: '2026-11',
    issuedOn: '2026-11-01',
    dueOn: '2026-11-15'
  };
  assert.equal((await api(actors.alriza, '/api/admin/billing', input)).status, 400);
  assert.equal((await api(actors.alriza, url + '/systems/' + system.id, {
    ...system,
    showInBilling: true
  }, 'PATCH')).status, 200);
  assert.equal(await eligible(), true);
  const bill = await api(actors.alriza, '/api/admin/billing', input);
  assert.equal(bill.status, 201);
  const statement = (await bill.json()).statement;
  await api(actors.alriza, url + '/systems/' + system.id, {
    ...system,
    showInBilling: false
  }, 'PATCH');
  assert.equal(await eligible(), false);
  const history = await (await api(actors.alriza, `/api/admin/clients/${id}?type=solutions`)).json();
  assert.equal(history.client.billingEligible, false);
  assert(history.statements.some(b => b.id === statement.id));
  assert.equal((await BillingStatement.findByPk(statement.id, {
    logging: false
  })).document.total, 1200);
  assert((await require('./service').systems()).some(s => s.id === system.id && !s.showInBilling));
  await require('./schema').migrate();
  assert((await require('./service').systems()).some(s => s.id === system.id && !s.showInBilling));
  // Re-running owner migration must preserve emails edited in Master Data.
  const paul=initial.users.find(u=>u.ownerKey==='paul');
  assert.equal((await api(actors.alriza,url+'/users/'+paul.id,{name:paul.name,email:'updated-ceo@master.test'},'PATCH')).status,200);
  const count=await require('../models').User.count({logging:false});
  require('node:child_process').execFileSync(process.execPath,[require('node:path').join(__dirname,'../scripts/finance-migrate.js')],{env:process.env,stdio:'pipe'});
  assert.equal(await require('../models').User.count({logging:false}),count);
  assert.equal((await require('../models').User.findByPk(paul.id,{logging:false})).email,'updated-ceo@master.test');
  console.log('Master Data checks passed: Alriza-only access, safe user creation/activation/deactivation, single-use setup, duplicate protection, subscription-only catalog, client selection, billing visibility and preserved statement history.');
};
