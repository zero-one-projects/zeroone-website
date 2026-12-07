const { documentHash } = require('./quotation-response');
function accepted(row) {
  return row.clientResponse?.action === 'accept' && row.clientResponse.documentHash === documentHash(row.document);
}
function approved(row) {
  const version = documentHash(row.document);
  return row.contractState?.documentHash === version && (row.contractState.status === 'finalized' || row.contractState.clientApproval?.documentHash === version);
}
async function registerClient(row, transaction) {
  const { Client } = require('../models');
  const { clientId } = require('./client-records');
  const d = row.document;
  if (d.existingProjectId) await require('../finance/workflow-projects').upgradeTarget(d.existingClientId, d.existingProjectId, transaction);
  const type = ['pos', 'sync_court'].includes(d.quoteType) ? 'solutions' : d.quoteType || 'project';
  const signature = row.clientResponse?.signature;
  const date = d.contractDetails?.agreementDateRule === 'signing' ? signature?.agreementEffectiveDate || (signature?.signedAt ? new Date(signature.signedAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }) : null) : d.contractDetails?.effectiveDate || d.contractDetails?.agreementDate;
  const contractStartedOn = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : null;
  const existingId = d.existingClientId || await require('./client-sections').resolve(type,d.clientName,d.clientEmail,transaction);
  if (await Client.findByPk(existingId,{paranoid:false,transaction,logging:false})) return;
  await Client.bulkCreate([{ id: clientId(type, d.clientName, d.clientEmail), type, ...(d.systemId ? {billingProfile:{systemId:d.systemId,channel:'manual',currency:d.currency,title:d.title,developmentFee:d.total||0,monthlyFee:d.recurringTotal||0,goLiveOn:d.goLiveOn||''}} : {}), clientName: d.clientName, clientEmail: d.clientEmail || '', clientAddress: d.clientAddress || '', contactPerson: d.contractDetails?.authorizedRepresentative || '', subscriptionSolution: type === 'solutions' ? d.quoteType : null, contractStartedOn, isActive: true, registration: { method: 'online', quotationId: row.id, registeredAt: new Date().toISOString() } }], { ignoreDuplicates: true, transaction, logging: false });
}
module.exports = { accepted, approved, registerClient };
