const crypto = require('crypto');
const D = require('./db');
function financeActor(actor) {
  if (actor?.owner_key !== 'alriza') D.fail('Only Alriza may approve or post financial transactions.',403);
}
function actualDate(value) {
  const day=D.date(value);
  if(day>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Manila'}))D.fail('An actual transaction date cannot be in the future.');
  return day;
}
async function accountingDates(original,posting,reason,tx) {
  const originalDate=actualDate(D.day(original)),postingDate=actualDate(D.day(posting||original));
  const adjustmentReason=reason==null||reason===''?'':D.text(reason,'authorized adjustment reason',2000);
  if(postingDate!==originalDate&&!adjustmentReason)D.fail('A different accounting date requires a documented authorized adjustment reason.');
  if(adjustmentReason.length>2000)D.fail('The adjustment reason is too long.');
  const period=postingDate.slice(0,7);
  await D.run('INSERT IGNORE INTO finance_periods(period) VALUES (:period)',{period},tx);
  if((await D.one('SELECT * FROM finance_periods WHERE period=:period FOR UPDATE',{period},tx)).is_closed)D.fail('This accounting period is closed. Use an open accounting date with a documented authorized adjustment; the original transaction date will be retained.',409);
  return {originalDate,postingDate,adjustmentReason:postingDate===originalDate?null:adjustmentReason};
}
const canonicalSource=source=>source.replace(/:IN$/,'');
async function claimReference(reference,currency,source,actor,tx) {
  const normalized=D.text(reference,'transaction reference',180).replace(/\s+/g,' ').toUpperCase(),sourceKey=canonicalSource(source);
  const key=crypto.createHash('sha256').update(currency+'\0'+normalized).digest('hex');
  await D.run('INSERT IGNORE INTO finance_transaction_references(reference_key,currency,reference,source_key,actor_id) VALUES (:key,:currency,:reference,:source,:actor)',{key,currency,reference:normalized,source:sourceKey,actor:actor.id},tx);
  const claimed=await D.one('SELECT source_key FROM finance_transaction_references WHERE reference_key=:key FOR UPDATE',{key},tx);
  if(claimed.source_key!==sourceKey)D.fail('This transaction reference is already recorded. Open its existing source instead of entering it in another book.',409);
  // Also protect records entered before this additive migration; never rewrite them.
  const movements=await D.rows('SELECT source_key FROM finance_movements WHERE currency=:currency AND UPPER(TRIM(reference))=:reference',{currency,reference:normalized},tx);
  const journals=await D.rows('SELECT id,source_key FROM finance_journals WHERE currency=:currency AND UPPER(TRIM(reference))=:reference',{currency,reference:normalized},tx);
  const verified=await D.rows('SELECT id FROM quotation_payments WHERE currency=:currency AND UPPER(TRIM(reference_number))=:reference',{currency,reference:normalized},tx);
  if(movements.some(r=>canonicalSource(r.source_key)!==sourceKey)||journals.some(r=>canonicalSource(r.source_key||`JOURNAL:${r.id}`)!==sourceKey)||verified.some(r=>`QP:${r.id}`!==sourceKey))D.fail('This reference belongs to an existing transaction. Reuse that source to prevent duplicate accounting.',409);
}
async function attach(actor,sourceKey,fileId,tx) {
  if(!fileId)return;
  const file=await D.one('SELECT id,owner_id,name FROM finance_files WHERE id=:id',{id:fileId},tx);
  if(!file||(file.owner_id!==actor.id&&actor.owner_key!=='alriza'))D.fail('Supporting document not found.',404);
  await D.run('INSERT IGNORE INTO finance_source_documents(source_key,file_id,attached_by) VALUES (:source,:file,:actor)',{source:canonicalSource(sourceKey),file:file.id,actor:actor.id},tx);
  await D.audit(actor,'document.attach','financial_source',sourceKey,null,{fileId:file.id,name:file.name},'Supporting receipt/document linked to the existing transaction',tx);
}
module.exports={financeActor,actualDate,accountingDates,claimReference,attach};
