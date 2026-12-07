const { responseHistory } = require('./quotation-history');

const revisionRequestLimit = 2;
const revisionLimitMessage = 'The two revision requests for this quotation have been used. You can still accept the quotation or contact sales@zerooneitinc.com for assistance.';

async function revisionPolicy(History, row, transaction) {
  const records = await History.findAll({ where: { quotationId: row.id }, attributes: ['response'], transaction, logging: false });
  // Include older responses saved before response history was introduced.
  const revisionRequestsUsed = responseHistory(row, records).filter(response => response.action === 'requote').length;
  return {
    revisionRequestLimit,
    revisionRequestsUsed,
    revisionRequestsRemaining: Math.max(0, revisionRequestLimit - revisionRequestsUsed)
  };
}

module.exports = { revisionPolicy, revisionLimitMessage };
