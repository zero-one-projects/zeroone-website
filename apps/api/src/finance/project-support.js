const D = require('./db');
const { financeActor, actualDate } = require('./entry-controls');
const { projectServiceDates } = require('../../../web/src/utils/projectServiceDates.mjs');

function canComplete(project) {
  return project.active && !project.manualBillingType && !project.balanceNeedsReview && Number(project.total) > 0 &&
    Number(project.remaining) === 0 && project.milestones.some(row => Number(row.amount) > 0) &&
    project.milestones.every(row => Number(row.amount) === 0 || Number(row.remaining) === 0);
}

async function complete(actor, id) {
  financeActor(actor);
  return D.sequelize.transaction({ logging: false }, async tx => {
    if (!await D.one('SELECT id FROM finance_projects WHERE id=:id FOR UPDATE', {id}, tx)) D.fail('Project not found.', 404);
    const saved = await D.one('SELECT * FROM finance_project_completions WHERE project_id=:id', {id}, tx);
    if (saved) return;
    const { projects } = await require('./workflow').projectSummaries(null, tx, id);
    const [project] = projects;
    if (!project || !canComplete(project)) D.fail('All agreed milestones must be fully paid to complete the project.', 409);
    const completedOn = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
    const { supportFrom, supportThrough } = projectServiceDates('project',
      (project.group === 'project' && project.goLiveOn) || completedOn);
    await D.run(`INSERT INTO finance_project_completions(project_id,completed_on,support_from,support_through,actor_id)
      VALUES (:id,:completedOn,:supportFrom,:supportThrough,:actor)`,
      {id, completedOn, supportFrom, supportThrough, actor: actor.id}, tx);
    await D.audit(actor, 'project.completed', 'project', id, null,
      {date: completedOn, supportFrom, supportThrough}, 'Project marked completed', tx, id);
  });
}

function ticketNumber(id) {
  return `SUP-${String(id).padStart(5, '0')}`;
}

async function addTicket(actor, projectId, input) {
  financeActor(actor);
  const title = D.text(input.title, 'support ticket', 180);
  const issue = D.text(input.issue, 'issue description', 2000);
  const date = actualDate(input.date);
  const requestKey = D.text(input.requestKey, 'request key', 36);
  return D.sequelize.transaction({ logging: false }, async tx => {
    const completion = await D.one('SELECT * FROM finance_project_completions WHERE project_id=:projectId FOR UPDATE', {projectId}, tx);
    if (!completion) D.fail('Mark the project completed before adding support tickets.', 409);
    if (date < D.day(completion.support_from) || date > D.day(completion.support_through)) {
      D.fail('Choose a ticket date within the three-month free support period.');
    }
    const prior = await D.one('SELECT * FROM finance_support_tickets WHERE request_key=:requestKey', {requestKey}, tx);
    if (prior) {
      if (prior.project_id !== projectId || prior.title !== title || prior.issue !== issue || D.day(prior.ticket_date) !== date) {
        D.fail('This request already recorded a different ticket.', 409);
      }
      return ticketNumber(prior.id);
    }
    await D.run(`INSERT INTO finance_support_tickets(project_id,title,issue,ticket_date,request_key,actor_id)
      VALUES (:projectId,:title,:issue,:date,:requestKey,:actor)`, {projectId,title,issue,date,requestKey,actor:actor.id}, tx);
    const { id } = await D.one('SELECT id FROM finance_support_tickets WHERE request_key=:requestKey', {requestKey}, tx);
    const reference = ticketNumber(id);
    await D.audit(actor, 'project.support_ticket_added', 'project', projectId, null,
      {title, reference, date}, 'Free support ticket recorded', tx, projectId);
    return reference;
  });
}

async function attach(projects) {
  const [completed, tickets] = await Promise.all([
    D.rows('SELECT project_id,completed_on,support_from,support_through FROM finance_project_completions'),
    D.rows('SELECT id,project_id,title,issue,ticket_date FROM finance_support_tickets ORDER BY ticket_date DESC,id DESC')
  ]);
  const byProject = new Map(completed.map(row => [row.project_id, {
    completedOn: D.day(row.completed_on), from: D.day(row.support_from), through: D.day(row.support_through), tickets: []
  }]));
  for (const row of tickets) {
    byProject.get(row.project_id)?.tickets.push({
      id: row.id, title: row.title, issue: row.issue, date: D.day(row.ticket_date), number: ticketNumber(row.id)
    });
  }
  for (const project of projects) {
    project.completion = byProject.get(project.id) || null;
    project.canComplete = !project.completion && canComplete(project);
  }
}

module.exports = { complete, addTicket, attach };
