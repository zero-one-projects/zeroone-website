const crypto = require('crypto');
const { responseSummary } = require('./quotation-response');
const normalize = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
function clientId(type, name, email) {
  return crypto.createHash('sha256').update(JSON.stringify([type, normalize(name), normalize(email)])).digest('hex');
}
function clientRecords(rows, type, search = '', savedClients = [], identityAliases = []) {
  const groups = new Map();
  const clientsById = new Map(savedClients.map(client => [client.id, client]));
  const aliases = new Map(identityAliases.map(alias => [alias.identity_id, alias.client_id]));
  const deleted = new Set(savedClients.filter(client => client.deletedAt).map(client => client.id));
  for (const row of rows) {
    const d = row.document;
    if (!require('./quotation-workflow').approved(row)) continue;
    if (!d) continue;
    const originalType = ['pos', 'sync_court'].includes(d.quoteType) ? 'solutions' : d.quoteType || 'project';
    const identity = clientId(originalType, d.clientName, d.clientEmail);
    const id = d.existingClientId || aliases.get(identity) || identity;
    const registered = clientsById.get(id);
    const clientType = registered?.type || originalType;
    if (type !== 'all' && clientType !== type) continue;
    if (!groups.has(id)) groups.set(id, { id, type: clientType, solutionTypes: [], subscriptionSolution: clientType === 'solutions' ? d.quoteType : null, isActive: true, clientName: d.clientName || 'Unnamed client', clientEmail: d.clientEmail || '', clientAddress: d.clientAddress || '', contactPerson: d.contractDetails?.authorizedRepresentative || '', updatedAt: row.updatedAt, quotations: [] });
    const group = groups.get(id);
    group.solutionTypes = [...new Set([...group.solutionTypes, originalType])];
    group.quotations.push({ id: row.id, quoteType: d.quoteType || 'project', solutionType: originalType, reference: `ZO-${new Date(row.createdAt).getUTCFullYear()}-${String(row.id).padStart(5, '0')}`, title: d.title, existingProjectTitle: d.existingProjectTitle, currency: d.currency || 'PHP', total: d.total, recurringTotal: d.recurringTotal || 0, billingPeriod: d.billingPeriod || 'monthly', validUntil: d.validUntil, createdAt: row.createdAt, updatedAt: row.updatedAt, response: responseSummary(row) });
  }
  for (const client of savedClients) {
    if (type !== 'all' && client.type !== type) continue;
    const id = client.id || clientId(client.type, client.clientName, client.clientEmail);
    if (client.deletedAt) continue;
    const group = groups.get(id);
    const details = { billingProfile:client.billingProfile||null, contractStartedOn: client.contractStartedOn || null, subscriptionSolution: client.subscriptionSolution || group?.subscriptionSolution || null, isActive: client.isActive === undefined ? true : Boolean(client.isActive), clientName: client.clientName, clientEmail: client.clientEmail, clientAddress: client.clientAddress, contactPerson: client.contactPerson };
    if (client.registration) details.registration = client.registration;
    if (group) Object.assign(group, details, { solutionTypes: [...new Set([...group.solutionTypes, client.type])] });
    else groups.set(id, { id, type: client.type, solutionTypes: [client.type], ...details, updatedAt: client.updatedAt, quotations: [] });
  }
  const query = normalize(search);
  const labels = { project: 'Custom Development', solutions: 'Subscription-Based Solutions', subscription: 'Custom Subscription System', hybrid: 'Hybrid Solutions' };
  return Array.from(groups.values()).filter(group => !deleted.has(group.id)).filter(group => !query || normalize([group.clientName, group.clientEmail, group.clientAddress, group.contactPerson, ...group.solutionTypes.map(t => labels[t] || t), ...group.quotations.flatMap(q => [q.reference, q.title])].join(' ')).includes(query));
}
module.exports = { clientRecords, clientId };
