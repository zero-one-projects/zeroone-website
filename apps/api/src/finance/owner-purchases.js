const D=require('./db'),O=require('./operations'),{actualDate}=require('./entry-controls');
const validKey=key=>{if(typeof key!=='string'||!/^[a-f0-9-]{36}$/i.test(key))D.fail('A unique request identifier is required.');return key;};
function schedule(input,amount,purchaseDate){
 if(!Array.isArray(input)||!input.length||input.length>120)D.fail('Add between 1 and 120 installments.');
 const rows=input.map((r,index)=>{const principal=D.money(D.cents(r.principal)),interest=D.money(D.cents(r.interest||'0')),fees=D.money(D.cents(r.fees||'0')),dueOn=D.date(r.dueOn);if(Number(principal)<=0||dueOn<purchaseDate)D.fail('Each installment needs positive principal and a due date on or after purchase.');return{sequence_number:index+1,due_on:dueOn,principal,interest_amount:interest,fee_amount:fees};});
 if(rows.reduce((sum,r)=>sum+D.cents(r.principal),0)!==D.cents(amount))D.fail('Installment principal must total the original purchase cost. Interest and fees are separate.');
 return rows;
}
async function purchase(id,tx){const row=await D.one('SELECT p.*,t.amount,t.currency,t.expense_date,t.description,t.payer_id,t.receipt_id,t.reference,t.expense_id,t.status FROM finance_owner_purchases p JOIN finance_reimbursement_tracking t ON t.id=p.tracking_id WHERE p.id=:id FOR UPDATE',{id},tx);if(!row)D.fail('Owner-funded purchase not found.',404);return row;}
async function file(actor,id,tx){if(typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id))D.fail('Choose a supporting document.');const row=await D.one('SELECT id,owner_id FROM finance_files WHERE id=:id',{id},tx);if(!row||(actor.owner_key!=='alriza'&&row.owner_id!==actor.id))D.fail('Choose supporting evidence uploaded by your account.',404);return row;}
async function addDocument(actor,purchaseId,input,tx){
 if(!['purchase_receipt','card_statement','card_payment','reimbursement_proof'].includes(input.kind))D.fail('Choose a purchase receipt, card statement, card payment proof, or reimbursement proof.');
 await file(actor,input.fileId,tx);
 if(input.relatedId){const row=await D.one(`SELECT id FROM finance_owner_installments WHERE id=:related AND purchase_id=:purchase UNION ALL SELECT c.id FROM finance_owner_card_payments c JOIN finance_owner_installments i ON i.id=c.installment_id WHERE c.id=:related AND i.purchase_id=:purchase UNION ALL SELECT p.id FROM finance_reimbursement_tracking_payments p LEFT JOIN finance_owner_purchases o ON o.tracking_id=p.tracking_id LEFT JOIN finance_owner_installments i ON i.fee_tracking_id=p.tracking_id WHERE p.id=:related AND (o.id=:purchase OR i.purchase_id=:purchase)`,{related:input.relatedId,purchase:purchaseId},tx);if(!row)D.fail('Evidence must belong to this purchase.',400);}
 await D.run('INSERT IGNORE INTO finance_owner_purchase_documents(id,purchase_id,file_id,kind,related_id,actor_id) VALUES (:id,:purchase,:file,:kind,:related,:actor)',{id:D.id(),purchase:purchaseId,file:input.fileId,kind:input.kind,related:input.relatedId||null,actor:actor.id},tx);
}
async function create(actor,input){
 O.access(actor,true);const key=validKey(input.requestKey),amount=D.money(D.cents(input.amount)),expenseDate=actualDate(input.purchaseDate);
 const entries=schedule(input.installments,amount,expenseDate);
 const details={description:D.text(input.description,'purchase description'),amount,currency:D.currency(input.currency),purchaseDate:expenseDate,ownerId:Number(input.ownerId),reference:D.text(input.reference,'original purchase reference',180),paymentMethod:input.paymentMethod||'personal_credit_card',cardLabel:D.text(input.cardLabel||'','card label',120,false),receiptId:input.receiptId||null,status:input.status||'pending',category:D.text(input.category||'Owner-funded company purchase','expense category',120),installments:entries};
 if(details.paymentMethod!=='personal_credit_card')D.fail('Choose the owner’s personal credit card payment method.');
 if(!['pending','approved'].includes(details.status))D.fail('Choose Pending or Approved tracking status.');
 const hash=require('crypto').createHash('sha256').update(JSON.stringify(details)).digest('hex');
 return D.sequelize.transaction(async tx=>{
  const prior=await D.one('SELECT id,request_hash FROM finance_owner_purchases WHERE request_key=:key',{key},tx);if(prior){if(prior.request_hash!==hash)D.fail('This request was already used for different purchase details.',409);return{id:prior.id};}
  if(details.receiptId)await file(actor,details.receiptId,tx);
  const existingTracking=await D.one('SELECT * FROM finance_reimbursement_tracking WHERE currency=:currency AND reference=:reference FOR UPDATE',{currency:details.currency,reference:details.reference},tx);
  if(existingTracking){
   if(await D.one('SELECT id FROM finance_owner_purchases WHERE tracking_id=:id',{id:existingTracking.id},tx))D.fail('This original purchase already has installment tracking.',409);
   if(D.cents(existingTracking.amount)!==D.cents(amount)||D.day(existingTracking.expense_date)!==expenseDate||existingTracking.payer_id!==details.ownerId||existingTracking.recipient_id!==details.ownerId||existingTracking.obligation_kind!=='reimbursement'||existingTracking.status==='rejected')D.fail('This reference already belongs to different reimbursement details. Review the existing source.',409);
  }
  const existingExpense=await D.one('SELECT e.*,r.id reimbursement_id FROM finance_expenses e LEFT JOIN finance_reimbursements r ON r.expense_id=e.id WHERE e.currency=:currency AND e.external_reference=:reference FOR UPDATE',{currency:details.currency,reference:details.reference},tx);
  if(existingExpense&&(D.cents(existingExpense.amount)!==D.cents(amount)||D.day(existingExpense.expense_date)!==expenseDate||existingExpense.requester_id!==details.ownerId||!existingExpense.reimbursement_id||['rejected','cancelled'].includes(existingExpense.status)))D.fail('This reference already belongs to another accounting source. Review it before linking a purchase.',409);
  const tracker=existingTracking||await O.save(actor,{description:details.description,amount,currency:details.currency,expenseDate,payerId:details.ownerId,recipientId:details.ownerId,recipientName:'',category:details.category,groupKind:'company',obligationKind:'reimbursement',reference:details.reference,receiptId:details.receiptId||existingExpense?.receipt_id||null,status:details.status},null,tx);
  if(existingExpense){if(existingTracking?.expense_id&&existingTracking.expense_id!==existingExpense.id)D.fail('The reimbursement is linked to another expense.',409);await D.run('UPDATE finance_reimbursement_tracking SET expense_id=:expense WHERE id=:id',{id:tracker.id,expense:existingExpense.id},tx);}

  const id=D.id();await require('./service').insert('finance_owner_purchases',{id,tracking_id:tracker.id,payment_method:details.paymentMethod,card_label:details.cardLabel,request_key:key,request_hash:hash,created_by:actor.id},tx);
  for(const entry of entries)await require('./service').insert('finance_owner_installments',{id:D.id(),purchase_id:id,...entry},tx);
  if(details.receiptId)await addDocument(actor,id,{kind:'purchase_receipt',fileId:details.receiptId},tx);
  await D.audit(actor,'owner_purchase.create','owner_purchase',id,null,details,'One original purchase obligation; installments do not create expenses or company bank transactions',tx);
  return{id,trackingId:tracker.id};
 });
}
async function replaceSchedule(actor,id,input){
 O.access(actor,true);return D.sequelize.transaction(async tx=>{
  const row=await purchase(id,tx);if(Number(input.version)!==row.version)D.fail('This purchase changed. Refresh before editing its schedule.',409);
  if(await D.one('SELECT id FROM finance_owner_purchase_documents WHERE purchase_id=:id AND related_id IS NOT NULL LIMIT 1',{id},tx)||row.expense_id||await D.one('SELECT c.id FROM finance_owner_card_payments c JOIN finance_owner_installments i ON i.id=c.installment_id WHERE i.purchase_id=:id LIMIT 1',{id},tx)||await D.one('SELECT id FROM finance_owner_installments WHERE purchase_id=:id AND fee_tracking_id IS NOT NULL LIMIT 1',{id},tx))D.fail('A schedule with payments, agreed company fees, or an accounting source requires a documented adjustment.',409);
  const entries=schedule(input.installments,row.amount,D.day(row.expense_date));const previous=await D.rows('SELECT * FROM finance_owner_installments WHERE purchase_id=:id',{id},tx);
  await D.run('DELETE FROM finance_owner_installments WHERE purchase_id=:id',{id},tx);
  for(const entry of entries)await require('./service').insert('finance_owner_installments',{id:D.id(),purchase_id:id,...entry},tx);
  await D.run('UPDATE finance_owner_purchases SET version=version+1 WHERE id=:id',{id},tx);
  await D.audit(actor,'owner_purchase.schedule','owner_purchase',id,previous,entries,'Installment schedule revised before payments or accounting linkage',tx);return{id};
 });
}
async function cardPayment(actor,id,installmentId,input){
 O.access(actor,true);return D.sequelize.transaction(async tx=>{
  const original=await purchase(id,tx);const installment=await D.one('SELECT * FROM finance_owner_installments WHERE id=:installment AND purchase_id=:id FOR UPDATE',{id,installment:installmentId},tx);if(!installment)D.fail('Installment not found.',404);
  const amount=D.money(D.cents(input.amount)),date=actualDate(input.date),reference=D.text(input.reference,'personal card payment reference',180),key=validKey(input.requestKey);
  if(date<D.day(original.expense_date))D.fail('A card payment cannot precede the purchase date.');
  const previous=await D.one('SELECT * FROM finance_owner_card_payments WHERE request_key=:key',{key},tx);if(previous){if(previous.installment_id!==installmentId||previous.amount!==amount||D.day(previous.payment_date)!==date||previous.reference!==reference)D.fail('Payment request conflicts with existing evidence.',409);return{id:previous.id};}
  if(await D.one('SELECT c.id FROM finance_owner_card_payments c JOIN finance_owner_installments i ON i.id=c.installment_id WHERE i.purchase_id=:id AND c.reference=:reference',{id,reference},tx))D.fail('This personal card payment reference is already recorded for this purchase.',409);
  const paid=await D.one('SELECT COALESCE(SUM(amount),0) amount FROM finance_owner_card_payments WHERE installment_id=:id',{id:installmentId},tx);
  const total=D.money(D.cents(installment.principal)+D.cents(installment.interest_amount)+D.cents(installment.fee_amount));require('./engine').remaining(total,paid.amount,amount);
  const record={id:D.id(),installment_id:installmentId,amount,payment_date:date,reference,request_key:key,actor_id:actor.id};
  await require('./service').insert('finance_owner_card_payments',record,tx);if(input.fileId)await addDocument(actor,id,{kind:'card_payment',fileId:input.fileId,relatedId:record.id},tx);
  await D.audit(actor,'owner_purchase.card_payment','owner_purchase',id,null,record,'Owner-to-card payment only; company reimbursement and bank balances unchanged',tx);return{id:record.id};
 });
}
async function agreeFees(actor,id,installmentId,input){
 O.access(actor,true);const agreement=D.text(input.agreement,'company agreement covering interest and installment fees',2000);
 if(input.confirmed!==true)D.fail('Confirm that the company agreed to cover these additional fees.');
 return D.sequelize.transaction(async tx=>{
  const row=await purchase(id,tx),installment=await D.one('SELECT * FROM finance_owner_installments WHERE id=:installment AND purchase_id=:id FOR UPDATE',{id,installment:installmentId},tx);if(!installment)D.fail('Installment not found.',404);
  if(installment.fee_tracking_id){if(installment.fee_agreement!==agreement)D.fail('These company fee terms were already recorded.',409);return{id:installment.fee_tracking_id};}
  if(actualDate(input.date)<D.day(row.expense_date))D.fail('The company fee agreement cannot precede the original purchase.');
  const amount=D.money(D.cents(installment.interest_amount)+D.cents(installment.fee_amount));if(Number(amount)<=0)D.fail('This installment has no additional interest or fees.');
  if(input.fileId)await file(actor,input.fileId,tx);
  const tracker=await O.save(actor,{description:`Agreed card interest / fees — ${row.description} — installment ${installment.sequence_number}`,amount,currency:row.currency,expenseDate:actualDate(input.date),payerId:row.payer_id,recipientId:row.payer_id,category:'Agreed credit card interest / installment fees',groupKind:'company',obligationKind:'reimbursement',reference:`CARD-FEE:${installment.id}`,receiptId:input.fileId||null,status:'approved'},null,tx);
  await D.run('UPDATE finance_owner_installments SET fee_tracking_id=:tracking,fee_agreement=:agreement,fee_agreed_by=:actor,fee_agreed_at=NOW(3) WHERE id=:id',{id:installmentId,tracking:tracker.id,agreement,actor:actor.id},tx);
  if(input.fileId)await addDocument(actor,id,{kind:'card_statement',fileId:input.fileId,relatedId:installment.id},tx);
  await D.audit(actor,'owner_purchase.company_fees','owner_purchase',id,null,{installmentId,amount,agreement,trackingId:tracker.id},'Explicit company agreement; original purchase principal is unchanged',tx);return{id:tracker.id};
 });
}
async function updateCharges(actor,id,installmentId,input){
 O.access(actor,true);return D.sequelize.transaction(async tx=>{
  const original=await purchase(id,tx);const row=await D.one('SELECT * FROM finance_owner_installments WHERE id=:installment AND purchase_id=:id FOR UPDATE',{id,installment:installmentId},tx);if(!row)D.fail('Installment not found.',404);
  if(row.fee_tracking_id)D.fail('Company-agreed fees are already a separate obligation. Use an authorized accounting adjustment to change them.',409);
  const interest=D.money(D.cents(input.interest||'0')),fees=D.money(D.cents(input.fees||'0')),reason=D.text(input.reason,'card charge change reason',2000),chargeDate=actualDate(input.date);
  if(chargeDate<D.day(original.expense_date))D.fail('Card charges cannot precede the original purchase.');
  const paid=await D.one('SELECT COALESCE(SUM(amount),0) amount FROM finance_owner_card_payments WHERE installment_id=:id',{id:installmentId},tx);
  if(D.cents(row.principal)+D.cents(interest)+D.cents(fees)<D.cents(paid.amount))D.fail('Updated card charges cannot reduce the installment below recorded personal payments.');
  await D.run('UPDATE finance_owner_installments SET interest_amount=:interest,fee_amount=:fees WHERE id=:id',{id:installmentId,interest,fees},tx);
  if(input.fileId)await addDocument(actor,id,{kind:'card_statement',fileId:input.fileId,relatedId:installmentId},tx);
  await D.audit(actor,'owner_purchase.card_charges','owner_purchase',id,{installmentId,interest:row.interest_amount,fees:row.fee_amount},{installmentId,interest,fees,chargeDate},reason+' — no company obligation until agreement',tx);return{id};
 });
}
async function documents(actor,id,input){O.access(actor,true);return D.sequelize.transaction(async tx=>{await purchase(id,tx);await addDocument(actor,id,input,tx);if(input.kind==='purchase_receipt')await O.attachReceipt(actor,(await purchase(id,tx)).tracking_id,{receiptId:input.fileId},tx);await D.audit(actor,'owner_purchase.document','owner_purchase',id,null,{kind:input.kind,fileId:input.fileId},'Supporting evidence linked to purchase',tx);return{id};});}
async function list(actor){
 O.access(actor);const data=await O.list(actor),purchases=await D.rows('SELECT * FROM finance_owner_purchases ORDER BY created_at DESC'),installments=await D.rows('SELECT * FROM finance_owner_installments ORDER BY sequence_number'),payments=await D.rows('SELECT * FROM finance_owner_card_payments ORDER BY payment_date,created_at'),documents=await D.rows('SELECT d.*,f.name file_name FROM finance_owner_purchase_documents d JOIN finance_files f ON f.id=d.file_id ORDER BY d.created_at');
 return{people:data.people,canEdit:data.canEdit,canPost:data.canPost,purchases:purchases.map(p=>{
  const original=data.records.find(r=>r.id===p.tracking_id);if(!original)return null;
  const entries=installments.filter(i=>i.purchase_id===p.id).map(i=>{const events=payments.filter(c=>c.installment_id===i.id),paid=events.reduce((n,c)=>n+D.cents(c.amount),0),total=D.cents(i.principal)+D.cents(i.interest_amount)+D.cents(i.fee_amount);return{...i,owner_paid:D.money(paid),owner_remaining:D.money(total-paid),status:paid===total?'paid':paid?'partially_paid':D.day(i.due_on)<require('../utils/billing-status').manilaDate()?'overdue':'pending',payments:events,feeReimbursement:data.records.find(r=>r.id===i.fee_tracking_id)||null};});
  const obligations=[original,...entries.map(i=>i.feeReimbursement).filter(Boolean)].filter(r=>r.payment_status!=='rejected');
  return{...p,original,installments:entries,documents:documents.filter(d=>d.purchase_id===p.id),company_owed:D.money(obligations.reduce((n,r)=>n+D.cents(r.amount),0)),company_paid:D.money(obligations.reduce((n,r)=>n+D.cents(r.paid),0)),company_remaining:D.money(obligations.reduce((n,r)=>n+D.cents(r.remaining),0)),owner_card_remaining:D.money(entries.reduce((n,r)=>n+D.cents(r.owner_remaining),0)),unagreed_fees:D.money(entries.filter(i=>!i.fee_tracking_id||i.feeReimbursement?.payment_status==='rejected').reduce((n,i)=>n+D.cents(i.interest_amount)+D.cents(i.fee_amount),0))};
 }).filter(Boolean)};
}
module.exports={create,replaceSchedule,cardPayment,agreeFees,updateCharges,documents,list,schedule};
