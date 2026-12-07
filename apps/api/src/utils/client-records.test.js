const { test } = require('node:test');
const assert = require('node:assert/strict');
const { clientRecords } = require('./client-records');
const { documentHash } = require('./quotation-response');
function row(id, type, email = 'client@example.com', name = 'Example Client') {
  const document = { quoteType: type, clientName: name, clientEmail: email, title: `Project ${id}`, currency: 'PHP', total: 1000, recurringTotal: type === 'subscription' ? 1500 : 0 };
  return { id, createdAt: '2026-10-01', updatedAt: '2026-10-27', document, contractState: { documentHash: documentHash(document), status: 'finalized' }, clientResponse: { action: 'accept', documentHash: documentHash(document), signature: { signedAt: '2026-10-26' } } };
}
test('groups matching clients, separates payment types, and groups POS separately', () => {
  const rows = [row(2, 'subscription', 'CLIENT@example.com', ' Example   Client '), row(1, 'subscription'), row(3, 'project'), row(4, 'pos')];
  const subscriptions = clientRecords(rows, 'subscription');
  assert.equal(subscriptions.length, 1); assert.equal(subscriptions[0].quotations.length, 2);
  assert.equal(subscriptions[0].quotations[0].id, 2);
  assert.equal(subscriptions[0].quotations[0].response.signedAt, '2026-10-26');
  assert.equal(clientRecords(rows, 'project').length, 1);
  assert.equal(clientRecords(rows, 'project')[0].quotations[0].id, 3);
});

test('all-client view combines solution categories and retains each client identity', () => {
  const rows = [row(1, 'project'), row(2, 'pos'), row(3, 'subscription'), row(4, 'hybrid')];
  const result = clientRecords(rows, 'all');
  assert.equal(result.length, 4);
  assert.deepEqual(new Set(result.map(c => c.type)), new Set(['project', 'solutions', 'subscription', 'hybrid']));
  assert(result.every(c => c.solutionTypes.includes(c.type)));
  assert.equal(clientRecords(rows, 'all', 'Hybrid Solutions').length, 1);
});

test('one existing client describes multiple approved solution types without duplicate rows', () => {
  const { clientId } = require('./client-records');
  const id = clientId('project', 'Example Client', 'client@example.com');
  const other = row(2, 'subscription');
  other.document.existingClientId = id;
  other.contractState.documentHash = documentHash(other.document);
  other.clientResponse.documentHash = documentHash(other.document);
  const saved = { id, type: 'project', clientName: 'Example Client', clientEmail: 'client@example.com', isActive: true };
  const result = clientRecords([row(1, 'project'), other], 'all', '', [saved]);
  assert.equal(result.length, 1);
  assert.deepEqual(new Set(result[0].solutionTypes), new Set(['project', 'subscription']));
  assert.equal(result[0].quotations.length, 2);
  assert.equal(result[0].quotations[1].solutionType, 'subscription');
});
test('separates distinct client email identities and searches names, projects, and references', () => {
  const rows = [row(1, 'subscription'), row(2, 'subscription', 'other@example.com')];
  assert.equal(clientRecords(rows, 'subscription').length, 2);
  assert.equal(clientRecords(rows, 'subscription', 'other@')[0].quotations[0].id, 2);
  assert.equal(clientRecords(rows, 'subscription', 'zo-2026-00001').length, 1);
  assert.equal(clientRecords(rows, 'subscription', 'Project 2').length, 1);
  assert.equal(clientRecords(rows, 'subscription', 'no match').length, 0);
});
test('legacy one-time quotations and stale acceptance status remain accurate', () => {
  const legacy = row(1, undefined, '');
  legacy.document.title = 'Revised';
  legacy.contractState.documentHash = documentHash(legacy.document);
  const result = clientRecords([legacy], 'project');
  assert.equal(result.length, 1); assert.equal(result[0].quotations[0].response.current, false);
  assert.match(result[0].id, /^[a-f0-9]{64}$/);
});

test('saved activity status is preserved when clients are grouped with quotations', () => {
  const { clientId } = require('./client-records');
  const id = clientId('subscription', 'Example Client', 'client@example.com');
  const saved = { id, type: 'subscription', clientName: 'Example Client', clientEmail: 'client@example.com', isActive: false };
  const result = clientRecords([row(1, 'subscription')], 'subscription', '', [saved]);
  assert.equal(result.length, 1); assert.equal(result[0].isActive, false); assert.equal(result[0].quotations.length, 1);
  assert.equal(clientRecords([row(1, 'subscription')], 'subscription')[0].isActive, true);
  assert.equal(clientRecords([], 'subscription', '', [{ ...saved, isActive: true }])[0].isActive, true);
});

test('POS and Sync Court clients share solution records with linked quotations', () => {
  const rows = [row(1, 'sync_court'), row(2, 'project'), row(3, 'pos'), row(4, 'subscription')];
  const groups = clientRecords(rows, 'solutions');
  assert.equal(groups.length, 1); assert.equal(groups[0].quotations[0].id, 1);
  assert.equal(groups[0].type, 'solutions');
  assert.equal(groups[0].quotations.length, 2);
  assert.equal(clientRecords(rows, 'subscription')[0].quotations[0].id, 4);
});

test('pending acceptance stays outside client records until approval', () => {
  const pending = row(50, 'pos'); pending.contractState.status = 'pending_admin_confirmation';
  assert.equal(clientRecords([pending], 'solutions').length, 0);
  pending.contractState.status = 'finalized';
  assert.equal(clientRecords([pending], 'solutions').length, 1);
  pending.document.title = 'Changed after approval';
  assert.equal(clientRecords([pending], 'solutions').length, 0);
});

test('deleted clients stay out of every directory status even when approved quotations exist', () => {
  const { clientId } = require('./client-records');
  const quotation = row(21, 'pos');
  const deleted = { id: clientId('solutions', quotation.document.clientName, quotation.document.clientEmail), type: 'solutions', clientName: quotation.document.clientName, clientEmail: quotation.document.clientEmail, deletedAt: '2026-11-13T00:00:00Z', isActive: false };
  assert.equal(clientRecords([quotation], 'solutions', '', [deleted]).length, 0);
  assert.equal(clientRecords([], 'solutions', '', [deleted]).length, 0);
  assert.equal(clientRecords([quotation], 'solutions', '', [{ ...deleted, deletedAt: null }]).length, 1);
});


test('section aliases move old and future quotations together without changing their documents', () => {
 const {clientId}=require('./client-records');
 const original=row(31,'subscription');
 const id=clientId('subscription',original.document.clientName,original.document.clientEmail);
 const destination=clientId('project',original.document.clientName,original.document.clientEmail);
 const saved={id,type:'project',clientName:original.document.clientName,clientEmail:original.document.clientEmail,isActive:false};
 const aliases=[{identity_id:id,client_id:id},{identity_id:destination,client_id:id}];
 const later=row(32,'project');
 const snapshot=JSON.stringify([original.document,later.document]);
 assert.equal(clientRecords([original,later],'subscription','',[saved],aliases).length,0);
 const records=clientRecords([original,later],'project','',[saved],aliases);
 assert.equal(records.length,1);assert.equal(records[0].id,id);assert.equal(records[0].isActive,false);assert.equal(records[0].quotations.length,2);
 assert.equal(JSON.stringify([original.document,later.document]),snapshot);
});
