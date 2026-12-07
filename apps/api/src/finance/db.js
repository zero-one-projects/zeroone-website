const crypto = require('crypto');
const {
  QueryTypes
} = require('sequelize');
const {
  sequelize
} = require('../config/database');
const id = () => crypto.randomUUID();
const fail = (message, statusCode = 400) => {
  throw Object.assign(new Error(message), {
    statusCode
  });
};
async function rows(sql, replacements = {}, transaction) {
  return sequelize.query(sql, {
    replacements,
    transaction,
    type: QueryTypes.SELECT,
    logging: false
  });
}
async function one(sql, values, transaction) {
  return (await rows(sql, values, transaction))[0];
}
async function run(sql, replacements = {}, transaction) {
  return sequelize.query(sql, {
    replacements,
    transaction,
    logging: false
  });
}
const json = value => typeof value === 'string' ? JSON.parse(value) : value;
const cents = value => {
  if (!['number', 'string'].includes(typeof value) || !/^(?:0|[1-9]\d{0,10})(?:\.\d{1,2})?$/.test(String(value))) fail('Enter a nonnegative amount with at most two decimal places.');
  const result = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(result)) fail('Amount is too large.');
  return result;
};
const money = value => (value / 100).toFixed(2);
function text(value, label, max = 2000, required = true) {
  if (typeof value !== 'string' || value.trim().length > max || required && !value.trim()) fail(`Enter a valid ${label}.`);
  return value.trim();
}
function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) fail('Enter a valid date.');
  return value;
}
function currency(value) {
  if (!['PHP', 'USD'].includes(value)) fail('Choose PHP or USD.');
  return value;
}
const day = value => value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
async function audit(actor, action, kind, target, before, after, reason, transaction, projectId = null) {
  await run('INSERT INTO finance_audits (actor_id, action, entity_kind, entity_id, project_id, before_value, after_value, reason) VALUES (:actor,:action,:kind,:target,:project,:before,:after,:reason)', {
    actor: actor.id,
    action,
    kind,
    target: String(target),
    project: projectId,
    before: before == null ? null : JSON.stringify(before),
    after: after == null ? null : JSON.stringify(after),
    reason: reason || ''
  }, transaction);
}
async function notify(userId, kind, title, body, target, key, transaction) {
  await run('INSERT IGNORE INTO workspace_notifications (id, user_id, kind, title, body, target, event_key) VALUES (:id,:user,:kind,:title,:body,:target,:key)', {
    id: id(),
    user: userId,
    kind,
    title,
    body,
    target,
    key
  }, transaction);
}
module.exports = {
  sequelize,
  id,
  fail,
  rows,
  one,
  run,
  json,
  cents,
  money,
  text,
  date,
  currency,
  audit,
  notify,
  day
};
