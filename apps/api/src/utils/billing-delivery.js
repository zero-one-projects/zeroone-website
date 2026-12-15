const { randomBytes } = require('node:crypto');
const { BillingStatement } = require('../models');
const { sequelize } = require('../config/database');
const { serializeBill } = require('./billing');
const { requireBillDelivery } = require('./billing-status');

async function deliver(id, { recipient, note, cc, previousSentAt = null, automatic = false, actorId, send = require('./billing-email').sendBillingEmail }) {
  const locked = callback => sequelize.transaction({ logging: false }, async transaction => {
    const row = await BillingStatement.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE, logging: false });
    if (!row) throw Object.assign(new Error('Billing statement not found.'), { statusCode: 404 });
    if (automatic && (row.emailSentAt || row.paidAt || Number(row.document.amountDue ?? row.document.total) <= 0)) return null;
    requireBillDelivery(row);
    return callback(row, transaction);
  });
  // The public link must be committed before including it in an email.
  const ready = await locked(async (row, transaction) => {
    if (!row.shareToken) {
      await row.update({ shareToken: randomBytes(32).toString('hex') }, { transaction, logging: false });
      await require('./record-activity').recordBilling(row, actorId, 'billing.shared', transaction);
    }
    return true;
  });
  if (!ready) return null;
  return locked(async (row, transaction) => {
    const sentAt = row.emailSentAt ? new Date(row.emailSentAt).toISOString() : null;
    if (previousSentAt !== sentAt) throw Object.assign(new Error('This statement was already submitted for email. Reopen Send to Client to review and send again.'), { statusCode: 409 });
    const delivery = await send({ bill: serializeBill(row), recipient, note, cc });
    await row.update({ emailSentAt: new Date(Math.max(Date.now(), (row.emailSentAt ? new Date(row.emailSentAt).getTime() : 0) + 1)), emailSentTo: recipient }, { transaction, logging: false });
    await require('./record-activity').recordBilling(row, actorId, 'billing.sent', transaction, {
      recipient, title: row.document.title, amount: row.document.amountDue ?? row.document.total
    });
    return { statement: serializeBill(row), ...delivery };
  });
}

module.exports = { deliver };
