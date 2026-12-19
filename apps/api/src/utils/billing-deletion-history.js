const D = require('../finance/db');
const deletionAction = 'billing.deleted';
const remarksAction = 'billing.deletion_remark';
const deletion = "a.entity_kind='billing' AND a.action=:action";
const remark = "a.entity_kind='billing_deletion' AND a.action=:action";
const actor = "COALESCE(u.name, CONCAT('User #', a.actor_id))";
const rowData = `CAST(a.id AS CHAR) AS id, a.created_at AS changedAt, ${actor} AS changedBy, a.after_value AS data`;

function formatRemark(row) {
  return { id: row.id, changedAt: row.changedAt, changedBy: row.changedBy, text: D.json(row.data).remark };
}

async function deletionEntries(rows, transaction) {
  const notes = rows.length ? await D.rows(`
    SELECT ${rowData}, a.entity_id AS deletionId FROM finance_audits a LEFT JOIN users u ON u.id=a.actor_id
    WHERE ${remark} AND a.entity_id IN (:ids) ORDER BY a.id
  `, { action: remarksAction, ids: rows.map(row => String(row.id)) }, transaction) : [];
  const notesByEntry = new Map();
  for (const note of notes) {
    if (!notesByEntry.has(note.deletionId)) notesByEntry.set(note.deletionId, []);
    notesByEntry.get(note.deletionId).push(formatRemark(note));
  }
  return rows.map(({ id, changedAt, changedBy, data }) => {
    const snapshot = D.json(data);
    const bill = require('./record-activity').entry({
      id, changedAt, changedBy, action: deletionAction, before: {}, after: snapshot
    });
    return {
      ...bill,
      details: [...bill.details, ...(snapshot.clientName ? [{ label: 'Client', value: snapshot.clientName }] : [])],
      remarks: [
        ...(snapshot.remarks ? [{ id, changedAt, changedBy, text: snapshot.remarks }] : []),
        ...(notesByEntry.get(String(id)) || [])
      ]
    };
  });
}

async function list(requestedPage) {
  return D.sequelize.transaction({ readOnly: true, logging: false }, async transaction => {
    const pageSize = 10;
    const { count } = await D.one(`SELECT COUNT(*) AS count FROM finance_audits a WHERE ${deletion}`, { action: deletionAction }, transaction);
    const total = Number(count);
    const page = Math.min(Math.max(Number.parseInt(requestedPage, 10) || 1, 1), Math.max(1, Math.ceil(total / pageSize)));
    const rows = await D.rows(`
      SELECT ${rowData} FROM finance_audits a LEFT JOIN users u ON u.id=a.actor_id
      WHERE ${deletion} ORDER BY a.created_at DESC, a.id DESC LIMIT :pageSize OFFSET :offset
    `, { action: deletionAction, pageSize, offset: (page - 1) * pageSize }, transaction);
    const entries = await deletionEntries(rows, transaction);
    return { entries, page, pageSize, total };
  });
}

async function addRemark(id, adminId, value) {
  if (!/^[1-9]\d{0,19}$/.test(id)) D.fail('Billing deletion history entry not found.', 404);
  const text = D.text(value, 'remark', 2000);
  return D.sequelize.transaction({ logging: false }, async transaction => {
    const row = await D.one(`SELECT a.id FROM finance_audits a WHERE a.id=:id AND ${deletion} FOR UPDATE`, {
      id, action: deletionAction
    }, transaction);
    if (!row) D.fail('Billing deletion history entry not found.', 404);
    await D.audit({ id: adminId }, remarksAction, 'billing_deletion', id, null, { remark: text }, '', transaction);
    const saved = await D.one(`SELECT ${rowData} FROM finance_audits a LEFT JOIN users u ON u.id=a.actor_id WHERE a.id=LAST_INSERT_ID()`, {}, transaction);
    return { remark: formatRemark(saved) };
  });
}

module.exports = { list, addRemark, deletionEntries };
