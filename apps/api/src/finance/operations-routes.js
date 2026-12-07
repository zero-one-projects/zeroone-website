const router = require('express').Router();
const D = require('./db'), O = require('./operations'), P = require('./policy');
router.use(require('../middleware/auth').requireAuth, P.workspace, (req,res,next) => { res.set('Cache-Control','no-store'); next(); });
const wrap = fn => async(req,res,next) => { try { await fn(req,res); } catch(e) { if(e.name==='SequelizeUniqueConstraintError'||e.original?.code==='ER_DUP_ENTRY') return res.status(409).json({message:'This reference is already recorded. Open the existing record.'}); next(e); } };
function filtered(records,q) {
  if(q.from) D.date(q.from); if(q.to) D.date(q.to);
  return records.filter(r => (!q.from||D.day(r.expense_date)>=q.from)&&(!q.to||D.day(r.expense_date)<=q.to)&&(!q.person||String(r.payer_id)===q.person||String(r.recipient_id)===q.person)&&(!q.group||r.group_kind===q.group)&&(!q.obligation||r.obligation_kind===q.obligation)&&(!q.status||r.payment_status===q.status)&&(!q.search||[r.description,r.reference,r.recipient_name,r.payer_name,r.category].join(' ').toLowerCase().includes(String(q.search).toLowerCase())));
}
const Purchases=require('./owner-purchases');
router.get('/owner-purchases',wrap(async(req,res)=>res.json(await Purchases.list(req.financeActor))));
router.post('/owner-purchases',wrap(async(req,res)=>res.status(201).json({...await Purchases.create(req.financeActor,req.body),message:'Original purchase and installment schedule saved once.'})));
router.patch('/owner-purchases/:id/schedule',wrap(async(req,res)=>res.json({...await Purchases.replaceSchedule(req.financeActor,req.params.id,req.body),message:'Installment schedule updated.'})));
router.post('/owner-purchases/:id/installments/:installment/payments',wrap(async(req,res)=>res.status(201).json({...await Purchases.cardPayment(req.financeActor,req.params.id,req.params.installment,req.body),message:'Owner card payment recorded. Company reimbursement and bank balances are unchanged.'})));
router.post('/owner-purchases/:id/installments/:installment/charges',wrap(async(req,res)=>res.json({...await Purchases.updateCharges(req.financeActor,req.params.id,req.params.installment,req.body),message:'Personal card charges updated. Company obligation is unchanged.'})));
router.post('/owner-purchases/:id/installments/:installment/company-fees',wrap(async(req,res)=>res.json({...await Purchases.agreeFees(req.financeActor,req.params.id,req.params.installment,req.body),message:'Agreed fees recorded as a separate company obligation.'})));
router.post('/owner-purchases/:id/documents',wrap(async(req,res)=>res.json({...await Purchases.documents(req.financeActor,req.params.id,req.body),message:'Supporting document attached.'})));
router.get('/owner-purchases/:id/history',wrap(async(req,res)=>{O.access(req.financeActor);res.json({changes:await D.rows(`SELECT a.*,u.name actor FROM finance_audits a JOIN users u ON u.id=a.actor_id
  WHERE (a.entity_kind='owner_purchase' AND a.entity_id=:id) OR (a.entity_kind='reimbursement_tracking' AND a.entity_id IN (
    SELECT tracking_id FROM finance_owner_purchases WHERE id=:id
    UNION SELECT fee_tracking_id FROM finance_owner_installments WHERE purchase_id=:id AND fee_tracking_id IS NOT NULL
  )) ORDER BY a.id DESC`,{id:req.params.id})});}));
router.get('/accounts',wrap(async(req,res)=>res.json({accounts:await O.accounts(req.financeActor),canEdit:req.financeActor.owner_key!=='khalid',canPost:req.financeActor.owner_key==='alriza'})));
router.post('/accounts',wrap(async(req,res)=>res.status(201).json({...await O.saveAccount(req.financeActor,req.body),message:'Account monitoring saved. No bank transaction was created.'})));
router.patch('/accounts/:id',wrap(async(req,res)=>res.json({...await O.saveAccount(req.financeActor,req.body,req.params.id),message:'Account monitoring saved. No bank transaction was created.'})));
router.get('/accounts/:id/history',wrap(async(req,res)=>{if(req.query.from)D.date(req.query.from);if(req.query.to)D.date(req.query.to);const result=await O.history(req.financeActor,req.params.id);res.json({...result,transactions:result.transactions.filter(r=>(!req.query.from||D.day(r.transaction_date)>=req.query.from)&&(!req.query.to||D.day(r.transaction_date)<=req.query.to))});}));
router.get('/reimbursements',wrap(async(req,res)=>{const data=await O.list(req.financeActor);res.json({...data,accounts:await O.accounts(req.financeActor),records:filtered(data.records,req.query)});}));
router.post('/reimbursements',wrap(async(req,res)=>res.status(201).json({...await O.save(req.financeActor,req.body),message:'Reimbursement tracking saved.'})));
router.patch('/reimbursements/:id',wrap(async(req,res)=>res.json({...await O.save(req.financeActor,req.body,req.params.id),message:'Reimbursement tracking updated.'})));
router.post('/reimbursements/:id/payments',wrap(async(req,res)=>res.status(201).json({...await O.payment(req.financeActor,req.params.id,req.body),message:'Payment tracking saved. Accounting posting is separate.'})));
router.post('/reimbursements/:id/receipt',wrap(async(req,res)=>res.json({...await O.attachReceipt(req.financeActor,req.params.id,req.body),message:'Supporting receipt attached.'})));
router.post('/reimbursements/:id/accounting',wrap(async(req,res)=>res.json({...await O.submitAccounting(req.financeActor,req.params.id),message:'Expense linked. Use the existing approval workflow below.'})));
router.post('/reimbursements/:id/payments/:payment/post',wrap(async(req,res)=>res.json({...await O.postPayment(req.financeActor,req.params.id,req.params.payment,req.body),message:'Payment posted through the existing Finance controls.'})));
router.get('/reimbursements/:id/history',wrap(async(req,res)=>{O.access(req.financeActor);res.json({changes:await D.rows("SELECT a.*,u.name actor FROM finance_audits a JOIN users u ON u.id=a.actor_id WHERE entity_kind='reimbursement_tracking' AND entity_id=:id ORDER BY a.id DESC",{id:req.params.id})});}));
router.get('/receipts/:id',wrap(async(req,res)=>{
 O.access(req.financeActor);const linked=await D.one('SELECT id FROM finance_reimbursement_tracking WHERE receipt_id=:id UNION ALL SELECT e.id FROM finance_expenses e JOIN finance_reimbursements r ON r.expense_id=e.id WHERE e.receipt_id=:id UNION ALL SELECT purchase_id id FROM finance_owner_purchase_documents WHERE file_id=:id LIMIT 1',{id:req.params.id});
 if(!linked)D.fail('Receipt not found.',404);const file=await D.one('SELECT * FROM finance_files WHERE id=:id',{id:req.params.id});if(!file)D.fail('Receipt not found.',404);if(require('crypto').createHash('sha256').update(file.data).digest('hex')!==file.sha256)D.fail('Receipt integrity check failed.',409);
 res.set({'Content-Type':file.mime,'Content-Disposition':`attachment; filename="${file.name.replace(/["\r\n]/g,'_')}"`,'X-Content-Type-Options':'nosniff'}).send(file.data);
}));
router.get('/export/:section',wrap(async(req,res)=>{
 O.access(req.financeActor);let records;
 if(req.params.section==='accounts') records=(await O.accounts(req.financeActor)).filter(r=>!req.query.search||r.name.toLowerCase().includes(String(req.query.search).toLowerCase()));
 else if(req.params.section==='reimbursements') records=filtered((await O.list(req.financeActor)).records,req.query).map(({payments,...r})=>({...r,payment_dates:payments.map(p=>D.day(p.payment_date)).join(', ')}));
 else D.fail('Choose Cash & Bank Accounts or Reimbursements.');
 const keys=[...new Set(records.flatMap(Object.keys))],title=req.params.section==='accounts'?'Cash & Bank Monitoring':'Reimbursement Tracking';
 if(req.query.format==='xlsx') {
  const book=new(require('exceljs').Workbook)(),sheet=book.addWorksheet('Tracking');sheet.columns=keys.map(key=>({header:key.replaceAll('_',' '),key,width:24}));
  for(const r of records)sheet.addRow(Object.fromEntries(Object.entries(r).map(([k,v])=>[k,['amount','paid','remaining','current_balance','expected_balance','available_balance','reserved_balance','replenish_target','ledger_balance','reported_balance'].includes(k)&&v!=null?Number(v):v instanceof Date?v:typeof v==='object'?JSON.stringify(v):v])));
  sheet.views=[{state:'frozen',ySplit:1}];sheet.getRow(1).font={bold:true};res.set({'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename="${req.params.section}.xlsx"`});return res.send(Buffer.from(await book.xlsx.writeBuffer()));
 }
 if(req.query.format!=='pdf')D.fail('Choose Excel or PDF.');
 const pdf=new(require('pdfkit'))({size:'A4',margin:40});res.set({'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${req.params.section}.pdf"`});pdf.pipe(res);pdf.fontSize(16).text(title);pdf.fontSize(9).text('Operational monitoring. Posted accounting remains in the existing Finance books.').moveDown();
 for(const r of records){pdf.fontSize(10).text(req.params.section==='accounts'?`${r.name} (${r.currency}) — Recorded/reported: ${r.current_balance}; Reserved: ${r.reserved_balance}; Available: ${r.available_balance}; Actual balance verified: ${r.balance_verified ? 'yes' : 'no'}`:`${D.day(r.expense_date)} | ${r.description} | ${r.currency} ${r.amount}\nPaid by: ${r.payer_name}; Recipient: ${r.recipient_name}; Status: ${r.payment_status}; Paid: ${r.paid}; Remaining: ${r.remaining}`).moveDown();}pdf.end();
}));
module.exports=router;
