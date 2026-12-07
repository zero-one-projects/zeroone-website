const D = require('../finance/db');
const { manilaDate } = require('../utils/billing-status');

function eligible(project, system) {
  return system?.category === 'custom' && project.active && ['subscription', 'hybrid'].includes(project.group)
    && project.monthlyMethod === 'zeroone' && project.billingPeriod === 'monthly'
    && Boolean(project.goLiveOn) && Number(project.monthlyFee) > 0;
}

async function migrate(queryInterface) {
  await D.run(`CREATE TABLE IF NOT EXISTS finance_project_billing_schedules (
    project_id CHAR(36) PRIMARY KEY, enabled BOOLEAN NOT NULL DEFAULT FALSE,
    first_send_on DATE NOT NULL, actor_id INT UNSIGNED NOT NULL
  ) ENGINE=InnoDB`);
  if (!(await queryInterface.describeTable('subscription_billing_schedules')).migrated_at) {
    await D.run('ALTER TABLE subscription_billing_schedules ADD COLUMN migrated_at DATETIME(3) NULL');
  }
  await D.sequelize.transaction({ logging: false }, async tx => {
    const legacy = await D.rows('SELECT * FROM subscription_billing_schedules WHERE migrated_at IS NULL FOR UPDATE', {}, tx);
    if (!legacy.length) return;
    const projects = await require('../finance/workflow-projects').projects(tx);
    for (const schedule of legacy) {
      for (const project of projects.filter(project => project.systemId === schedule.system_id && ['subscription', 'hybrid'].includes(project.group))) {
        await D.run(`INSERT IGNORE INTO finance_project_billing_schedules (project_id,enabled,first_send_on,actor_id)
          VALUES (:id,:enabled,:date,:actor)`, { id: project.id, enabled: schedule.enabled, date: D.day(schedule.first_send_on), actor: schedule.actor_id }, tx);
      }
      await D.run('UPDATE subscription_billing_schedules SET migrated_at=NOW(3) WHERE system_id=:id', { id: schedule.system_id }, tx);
    }
  });
}

function describe(project, system, schedule, issue = false) {
  const canEnable = eligible(project, system);
  return {
    projectId: project.id, title: project.title, canEnable: Boolean(canEnable),
    enabled: Boolean(schedule?.enabled), firstSendOn: schedule ? D.day(schedule.first_send_on) : '',
    paused: !canEnable || !system?.showInBilling, issue
  };
}

async function forClient(clientId, projectList) {
  const [projects, systems, schedules, issues] = await Promise.all([
    projectList ?? require('../finance/workflow-projects').projects(), require('./service').systems(),
    D.rows('SELECT s.* FROM finance_project_billing_schedules s JOIN finance_projects p ON p.id=s.project_id WHERE p.client_id=:clientId', { clientId }),
    D.rows(`SELECT d.project_id FROM subscription_billing_deliveries d JOIN finance_projects p ON p.id=d.project_id
      WHERE p.client_id=:clientId AND d.period=:period
      AND (d.status='failed' OR (d.status='sending' AND d.started_at < NOW(3) - INTERVAL 5 MINUTE))`,
    { clientId, period: manilaDate().slice(0, 7) })
  ]);
  return projects.filter(project => project.client_id === clientId).flatMap(project => {
    const system = systems.find(row => row.id === project.systemId);
    const schedule = schedules.find(row => row.project_id === project.id);
    if ((system?.category !== 'custom' || !['subscription', 'hybrid'].includes(project.group)) && !schedule) return [];
    return [describe(project, system, schedule, issues.some(row => row.project_id === project.id))];
  });
}

async function save(actor, clientId, projectId, input) {
  if (!actor?.is_active || actor.owner_key !== 'alriza') D.fail('Finance access is restricted to Alriza.', 403);
  if (typeof input.enabled !== 'boolean') D.fail('Choose whether automatic billing is enabled.');
  return D.sequelize.transaction({ logging: false }, async tx => {
    const link = await D.one('SELECT id FROM finance_projects WHERE id=:projectId AND client_id=:clientId FOR UPDATE', { projectId, clientId }, tx);
    if (!link) D.fail('Project not found on this client record.', 404);
    const project = await require('../finance/workflow-projects').project(projectId, tx);
    const system = (await require('./service').systems(tx)).find(row => row.id === project.systemId);
    const previous = await D.one('SELECT * FROM finance_project_billing_schedules WHERE project_id=:projectId', { projectId }, tx);
    if (input.enabled) {
      if (!eligible(project, system)) D.fail('Automatic billing requires an active custom subscription with ZeroOne monthly billing, a fee, and a Go-Live date.');
      const date = D.date(input.firstSendOn);
      if (date !== D.day(previous?.first_send_on) && date < manilaDate()) D.fail('Choose today or a future first send date.');
      await D.run(`INSERT INTO finance_project_billing_schedules (project_id,enabled,first_send_on,actor_id)
        VALUES (:projectId,TRUE,:date,:actor) ON DUPLICATE KEY UPDATE enabled=TRUE,first_send_on=:date,actor_id=:actor`,
      { projectId, date, actor: actor.id }, tx);
    } else {
      await D.run('UPDATE finance_project_billing_schedules SET enabled=FALSE WHERE project_id=:projectId', { projectId }, tx);
    }
    const saved = await D.one('SELECT * FROM finance_project_billing_schedules WHERE project_id=:projectId', { projectId }, tx);
    const schedule = describe(project, system, saved);
    await D.audit(actor, 'project.billing_schedule_saved', 'project', projectId, previous && describe(project, system, previous), schedule, 'Automatic billing managed in Client Records', tx, projectId);
    return schedule;
  });
}

module.exports = { migrate, eligible, forClient, save };
