const crypto = require('crypto');
const {
  User
} = require('../models');
const D = require('../finance/db');
const publicUser = user => ({
  id: user.id,
  name: user.name,
  email: user.email,
  isActive: Boolean(user.is_active ?? user.isActive),
  ownerKey: user.owner_key || null,
  corporateTitle: user.corporate_title || '',
  position: user.position_title ?? (user.corporate_title || ''),
  projectRole: user.project_role || '',
  permissions: require('../finance/policy').permissions(user.owner_key || null),
  access: user.owner_key === 'alriza' ? 'Treasurer / Finance Admin' : user.owner_key === 'paul' ? 'CEO / Operational Finance' : user.owner_key === 'khalid' ? 'Corporate Secretary / View-only Finance' : 'Sales Admin'
});
async function users(tx) {
  return (await D.rows('SELECT u.id,u.name,u.email,u.is_active,u.position_title,o.owner_key,o.corporate_title,o.project_role FROM users u LEFT JOIN owner_profiles o ON o.user_id=u.id WHERE u.role=1 ORDER BY u.name', {}, tx)).map(publicUser);
}
function details(input) {
  const name = D.text(input.name, 'user name', 120),
    email = D.text(input.email, 'email', 180).toLowerCase();
  if (!/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(email)) D.fail('Enter a valid email address.');
  return {
    name,
    email
  };
}
async function saveUser(actor, input, id) {
  const value = details(input);
  return D.sequelize.transaction(async tx => {
    let user;
    if (id) {
      user = await User.findByPk(id, {
        transaction: tx,
        lock: tx.LOCK.UPDATE,
        logging: false
      });
      if (!user || user.role !== 1) D.fail('User not found.', 404);
    }
    const previous = user ? (await users(tx)).find(u => u.id === user.id) : null;
    if (input.isActive !== undefined && typeof input.isActive !== 'boolean') D.fail('Choose a valid user status.');
    if (user && user.id === actor.id && input.isActive === false) D.fail('You cannot deactivate your own admin account.');
    if (user && !user.isActive && input.isActive === true) D.fail('Issue a private setup link so this user can activate their account.');
    if (!user) {
      const access = input.access || 'admin';
      if (!['admin', 'paul', 'khalid'].includes(access)) D.fail('Choose Sales Admin, CEO, or My Workspace access.');
      if (access !== 'admin' && (await D.one('SELECT user_id FROM owner_profiles WHERE owner_key=:key FOR UPDATE', {
        key: access
      }, tx))) D.fail('That owner account already exists. Edit the existing user instead.', 409);
      const salt = require('../utils/password').createPasswordSalt();
      user = await User.create({
        ...value,
        passwordSalt: salt,
        passwordHash: await require('../utils/password').hashPassword(crypto.randomBytes(48).toString('hex'), salt),
        role: 1,
        isActive: false
      }, {
        transaction: tx,
        logging: false
      });
      if (access !== 'admin') await D.run('INSERT INTO owner_profiles (user_id,owner_key,corporate_title,project_role) VALUES (:id,:key,:title,:role)', {
        id: user.id,
        key: access,
        title: access === 'paul' ? 'CEO' : 'Corporate Secretary',
        role: access === 'paul' ? 'Programmer 1' : 'Programmer 2'
      }, tx);
    } else await user.update({
      ...value,
      ...(input.isActive === false ? {
        isActive: false
      } : {})
    }, {
      transaction: tx,
      logging: false
    });
    if (input.isActive === false) await D.run('UPDATE owner_setup_tokens SET consumed_at=NOW(3) WHERE user_id=:id AND consumed_at IS NULL', {
      id: user.id
    }, tx);
    if (previous?.ownerKey && input.corporateTitle !== undefined) {
      const title = D.text(input.corporateTitle, 'corporate title', 120),
        role = D.text(input.projectRole, 'project role', 80);
      await D.run('UPDATE owner_profiles SET corporate_title=:title,project_role=:role WHERE user_id=:id', {
        title,
        role,
        id: user.id
      }, tx);
    }
    if (input.position !== undefined) {
      const position = D.text(input.position, 'position', 120, false);
      await D.run('UPDATE users SET position_title=:position WHERE id=:id', { position, id: user.id }, tx);
    }
    const saved = (await users(tx)).find(u => u.id === user.id);
    await D.audit(actor, id ? 'master.user_updated' : 'master.user_created', 'user', user.id, previous, saved, 'Master Data user management', tx);
    return saved;
  });
}
async function setupLink(actor, id) {
  if (Number(id) === actor.id) D.fail('Use your existing admin login.');
  const user = await User.findByPk(id, {
    logging: false
  });
  if (!user || user.role !== 1) D.fail('User not found.', 404);
  const token = crypto.randomBytes(32).toString('hex');
  await D.sequelize.transaction(async tx => {
    await D.run('UPDATE owner_setup_tokens SET consumed_at=NOW(3) WHERE user_id=:id AND consumed_at IS NULL', {
      id: user.id
    }, tx);
    await D.run('INSERT INTO owner_setup_tokens (id,user_id,token_hash,expires_at) VALUES (:id,:user,:hash,:expires)', {
      id: D.id(),
      user: user.id,
      hash: crypto.createHash('sha256').update(token).digest('hex'),
      expires: new Date(Date.now() + 86400000)
    }, tx);
    await D.audit(actor, 'master.user_setup_link', 'user', user.id, null, {
      expiresInHours: 24
    }, 'Private single-use setup link created', tx);
  });
  return {
    setupLink: `${(process.env.CLIENT_WEB_URL || 'http://localhost:3000').replace(/\/$/, '')}/owner-setup#${token}`,
    expiresInHours: 24
  };
}
async function systems(tx) {
  return (await D.rows('SELECT * FROM subscription_systems ORDER BY name', {}, tx)).map(s => ({
    id: s.id,
    name: s.name,
    description: s.description,
    category: s.category || 'subscription',
    showInBilling: Boolean(s.show_in_billing)
  }));
}
async function masterSystems() {
  const catalog = await systems();
  if (!catalog.some(system => system.category === 'custom')) return catalog;
  const projects = await require('../finance/workflow-projects').projects();
  return catalog.map(system => {
    if (system.category !== 'custom') return system;
    const clients = [...new Map(projects.filter(project => project.active && project.systemId === system.id)
      .map(project => [project.client_id, project.clientName])).values()].sort();
    return { ...system, clients };
  });
}
async function saveSystem(actor, input, id) {
  if (input.category && !['subscription', 'custom'].includes(input.category)) D.fail('Choose subscription or custom subscription solutions.');
  if (input.type && input.type !== 'subscription') D.fail('Only subscription-based systems can be added to Master Data.');
  const value = {
    name: D.text(input.name, 'subscription system name', 180),
    description: D.text(input.description || '', 'description', 1000, false),
    showInBilling: input.showInBilling ?? true
  };
  if (typeof value.showInBilling !== 'boolean') D.fail('Choose whether this system appears in Billing.');
  return D.sequelize.transaction(async tx => {
    const previous = id ? await D.one('SELECT * FROM subscription_systems WHERE id=:id FOR UPDATE', {
      id
    }, tx) : null;
    if (id && !previous) D.fail('Subscription system not found.', 404);
    value.category = input.category || previous?.category || 'subscription';
    const key = id || 'sys_' + crypto.randomBytes(6).toString('hex');
    if (id) await D.run('UPDATE subscription_systems SET name=:name,description=:description,category=:category,show_in_billing=:showInBilling WHERE id=:id', {
      ...value,
      id: key
    }, tx);else await D.run('INSERT INTO subscription_systems (id,name,description,category,show_in_billing) VALUES (:id,:name,:description,:category,:showInBilling)', {
      ...value,
      id: key
    }, tx);
    await D.audit(actor, 'master.subscription_system_saved', 'subscription_system', key, previous, value, 'Subscription system catalog updated', tx);
    return {
      id: key,
      ...value
    };
  });
}
// Run in the project's transaction so the catalog and deal are saved together.
async function ensureCustomSystem(actor, name, tx) {
  const id = 'sys_' + crypto.randomBytes(6).toString('hex');
  await D.run(`INSERT INTO subscription_systems (id,name,description,category,show_in_billing)
    VALUES (:id,:name,'','custom',TRUE) ON DUPLICATE KEY UPDATE id=id`, { id, name }, tx);
  const system = await D.one('SELECT * FROM subscription_systems WHERE name=:name FOR UPDATE', { name }, tx);
  if (!system || system.category !== 'custom') D.fail('This project name already belongs to a ready-made subscription system. Choose a different name for the custom solution.', 409);
  if (system.id === id) await D.audit(actor, 'master.subscription_system_saved', 'subscription_system', id, null, { name, category: 'custom', showInBilling: true }, 'Custom subscription solution registered from an in-person project.', tx);
  return system.id;
}
async function billingAllowed(client, tx) {
  if (client.type === 'client') return false;
  if (!['solutions', 'subscription', 'hybrid'].includes(client.type)) return true;
  const systemId = client.billingProfile?.systemId || client.subscriptionSolution || (client.type === 'solutions' ? 'pos' : null);
  if (!systemId) return true;
  const system = await D.one('SELECT show_in_billing FROM subscription_systems WHERE id=:id', {
    id: systemId
  }, tx);
  return Boolean(system?.show_in_billing);
}
module.exports = {
  users,
  saveUser,
  setupLink,
  systems,
  masterSystems,
  saveSystem,
  ensureCustomSystem,
  billingAllowed
};
