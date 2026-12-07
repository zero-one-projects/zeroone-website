const D = require('../finance/db');
const { manilaDate } = require('../utils/billing-status');
const { eligible } = require('./project-billing-schedules');

function scheduledDate(firstSendOn, today) {
  if (today < firstSendOn) return null;
  const period = today.slice(0, 7);
  const [year, month] = period.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const sendDay = Math.min(Number(firstSendOn.slice(8)), lastDay);
  const date = period + '-' + String(sendDay).padStart(2, '0');
  return date <= today ? date : null;
}

async function processDue({ now = new Date(), send } = {}) {
  const today = manilaDate(now);
  const period = today.slice(0, 7);
  const schedules = (await D.rows(`SELECT s.project_id,s.first_send_on,s.actor_id
    FROM finance_project_billing_schedules s
    JOIN users u ON u.id=s.actor_id JOIN owner_profiles o ON o.user_id=u.id
    WHERE s.enabled=TRUE AND u.is_active=TRUE AND o.owner_key='alriza'`))
    .filter(schedule => scheduledDate(D.day(schedule.first_send_on), today));
  if (!schedules.length) return;

  const [projects, systems] = await Promise.all([require('../finance/workflow-projects').projects(), require('./service').systems()]);
  const previous = await D.rows('SELECT project_id FROM subscription_billing_deliveries WHERE period=:period', { period });
  const processed = new Set(previous.map(row => row.project_id));
  for (const project of projects) {
    const schedule = schedules.find(row => row.project_id === project.id);
    const system = systems.find(row => row.id === project.systemId);
    if (!schedule || processed.has(project.id) || !eligible(project, system)
      || !system.showInBilling || project.goLiveOn > today) continue;

    const job = { project: project.id, period, system: system.id, start: D.day(schedule.first_send_on) };
    const [, claimed] = await D.run(`INSERT IGNORE INTO subscription_billing_deliveries (project_id,period,system_id,status)
      SELECT s.project_id,:period,c.id,'sending' FROM finance_project_billing_schedules s
      JOIN subscription_systems c ON c.id=:system
      WHERE s.project_id=:project AND s.enabled=TRUE AND s.first_send_on=:start
        AND c.show_in_billing=TRUE AND c.category='custom'`, job);
    if (!claimed) continue;

    let status = 'failed';
    try {
      const recipient = project.clientEmail.trim();
      if (recipient.length > 180 || !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(recipient)) D.fail('An active client billing email is required.');
      const dueOn = new Date(today + 'T00:00:00Z');
      dueOn.setUTCDate(dueOn.getUTCDate() + 14);
      const statement = await require('../finance/workflow-payments').bill({ id: schedule.actor_id }, project.id, {
        stageKey: 'monthly:' + period, issuedOn: today, dueOn: dueOn.toISOString().slice(0, 10)
      });
      if (statement.clientId !== project.client_id) D.fail('Review the client linked to this billing statement.');
      const delivery = await require('../utils/billing-delivery').deliver(statement.id, { recipient, automatic: true, actorId: schedule.actor_id, send });
      status = delivery ? 'sent' : 'skipped';
    } catch (error) {
      console.warn(`Automatic subscription billing for project ${project.id} (${period}) needs review: ${error.message}`);
    }
    // An uncertain send remains claimed for this period so a restart cannot email it twice.
    await D.run('UPDATE subscription_billing_deliveries SET status=:status WHERE project_id=:project AND period=:period', { ...job, status });
  }
}

function start() {
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      await processDue();
    } catch (error) {
      console.warn(`Automatic subscription billing is unavailable: ${error.message}`);
    } finally {
      running = false;
    }
  }
  void tick();
  const timer = setInterval(tick, 60_000);
  timer.unref();
}

module.exports = { start, processDue, scheduledDate };
