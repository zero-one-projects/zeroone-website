const {
  one,
  fail
} = require('./db');
function permissions(ownerKey) {
  return {
    masterData: ownerKey === 'alriza',
    finance: ownerKey === 'alriza',
    financeOperations: ['alriza', 'paul', 'khalid'].includes(ownerKey),
    financeOperationsWrite: ['alriza', 'paul'].includes(ownerKey),
    workspace: ['alriza', 'paul', 'khalid'].includes(ownerKey),
    sales: ownerKey !== 'khalid',
    companyDashboard: ownerKey !== 'khalid',
    mail: ownerKey !== 'khalid'
  };
}
async function ownerFor(userId) {
  return one('SELECT u.id,u.name,u.email,u.is_active,o.owner_key,o.corporate_title,o.project_role FROM users u LEFT JOIN owner_profiles o ON o.user_id=u.id WHERE u.id=:user', {
    user: userId
  });
}
async function finance(req, res, next) {
  try {
    const actor = await ownerFor(req.user.sub);
    if (!actor?.is_active || actor.owner_key !== 'alriza') fail('Finance access is restricted to Alriza.', 403);
    req.financeActor = actor;
    next();
  } catch (e) {
    next(e);
  }
}
async function workspace(req, res, next) {
  try {
    const actor = await ownerFor(req.user.sub);
    if (!actor?.is_active || !permissions(actor.owner_key).workspace) fail('An active owner account is required.', 403);
    req.financeActor = actor;
    next();
  } catch (e) {
    next(e);
  }
}
async function projectAccess(actor, projectId, transaction) {
  const project = await one('SELECT * FROM finance_projects WHERE id=:id', {
    id: projectId
  }, transaction);
  if (!project) fail('Project not found.', 404);
  if (actor.owner_key !== 'alriza' && !(await one('SELECT 1 FROM project_assignments WHERE project_id=:project AND user_id=:user', {
    project: projectId,
    user: actor.id
  }, transaction))) fail('Project not found.', 404);
  return project;
}
module.exports = {
  permissions,
  ownerFor,
  finance,
  workspace,
  projectAccess
};
