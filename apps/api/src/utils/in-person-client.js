const D = require('../finance/db');
const crypto = require('node:crypto');
function registration(input, actorId) {
  if (input == null) D.fail('Add Client is for in-person transactions. Online clients must complete the quotation, signing and administrator approval workflow.');
  if (typeof input !== 'object' || Array.isArray(input) || input.method !== 'in_person' || input.confirmed !== true) D.fail('Confirm that this contract was signed in person.');
  const signedOn = D.date(input.signedOn);
  if (signedOn > new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })) D.fail('The signing date cannot be in the future.');
  return { method: 'in_person', signedOn, signerName: D.text(input.signerName, 'client signatory', 180), notes: D.text(input.notes || '', 'registration notes', 2000, false), recordedBy: actorId, recordedAt: new Date().toISOString() };
}
async function validateFile(file) {
  if (!file) return null;
  const validated = await require('./contract-files').validatePdf(file);
  // Preserve the exact signed original. Never rewrite or digitally re-sign an imported contract.
  return { data: file.buffer, fileName: validated.fileName, sha256: crypto.createHash('sha256').update(file.buffer).digest('hex') };
}
async function attach(client, registration, file, actor, transaction) {
  if (!registration) return;
  const before = client.registration || null;
  let metadata = registration;
  if (file) {
    const id = D.id();
    await D.run('INSERT INTO finance_files (id,owner_id,name,mime,sha256,data) VALUES (:id,:owner,:name,:mime,:hash,:data)', { id, owner: actor.id, name: file.fileName, mime: 'application/pdf', hash: file.sha256, data: file.data }, transaction);
    await D.run('INSERT INTO finance_source_documents (source_key,file_id,attached_by) VALUES (:source,:file,:actor)', { source: require('./client-documents').sourceKey(client.id), file: id, actor: actor.id }, transaction);
    metadata = { ...registration, contractFileId: id };
  }
  await client.update({ registration: metadata }, { transaction, logging: false });
  const inPerson = registration.method === 'in_person';
  await D.audit(actor, inPerson ? (before ? 'client.attach_in_person_contract' : 'client.register_in_person') : 'client.attach_existing_contract', 'client', client.id, before, metadata, inPerson ? 'Administrator recorded an existing client and an in-person signed contract; no online quotation or electronic signature was created.' : 'Administrator uploaded the original contract for a manually added existing agreement. Preserve registration method, billing and payment history; no signature or online acceptance was created.', transaction);
}
module.exports = { registration, validateFile, attach };
