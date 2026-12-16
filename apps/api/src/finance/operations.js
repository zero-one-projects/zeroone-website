const D = require('./db');
const { actualDate } = require('./entry-controls');
function access(actor, write = false) {
  if (!actor?.is_active || !['alriza', 'paul', 'khalid'].includes(actor.owner_key) || write && actor.owner_key === 'khalid') D.fail('You do not have permission to change financial tracking records.', 403);
}
function version(before, input) { if (Number(input.version) !== Number(before.version)) D.fail('This record changed. Refresh before editing.', 409); }
async function people(tx) { return D.rows('SELECT u.id,u.name FROM users u JOIN owner_profiles o ON o.user_id=u.id ORDER BY u.name', {}, tx); }
async function accounts(actor, { recordedOnly = false } = {}) {
  access(actor);
  const reserved = await require('./historical-reconciliation').reservations();
  const accounts = await D.rows(`SELECT a.id,a.name,a.kind,a.currency,a.is_active,COALESCE((SELECT SUM(amount) FROM finance_movements m WHERE m.account_id=a.id),0) ledger_balance,x.account_ending,x.reported_balance,COALESCE(x.reported_as_reserve,0) reported_as_reserve,x.balance_date,COALESCE(x.replenish_target,0) replenish_target,CASE WHEN x.reported_balance IS NULL THEN COALESCE((SELECT SUM(amount) FROM finance_movements m WHERE m.account_id=a.id),0) ELSE x.reported_balance END current_balance,COALESCE(x.reported_balance,(SELECT SUM(amount) FROM finance_movements m WHERE m.account_id=a.id),0)+COALESCE(x.replenish_target,0) expected_balance,GREATEST(COALESCE(x.updated_at,a.created_at),COALESCE((SELECT MAX(m.created_at) FROM finance_movements m WHERE m.account_id=a.id),a.created_at)) updated_at FROM finance_accounts a LEFT JOIN finance_account_monitoring x ON x.account_id=a.id WHERE a.is_active=1 ORDER BY a.name`);
  return accounts.map(account => { const amount = reserved.get(`${account.id}:${account.currency}`) || 0; const current = recordedOnly ? account.ledger_balance : account.current_balance; return { ...account, current_balance: current, expected_balance: D.money(Math.round(Number(current) * 100) + D.cents(account.replenish_target)), balance_source: recordedOnly || account.reported_balance == null ? 'transactions' : 'reported', reserved_balance: D.money(amount), available_balance: D.money(Math.round(Number(current) * 100) - amount), balance_verified: account.reported_balance !== null }; });
}
async function saveAccount(actor, input, accountId) {
  access(actor, true);
  const accountNumber = D.text(input.accountNumber ?? '', 'account number', 64, !accountId);
  const digits = accountNumber.replace(/\D/g, '');
  if (input.reportedAsReserve !== undefined && typeof input.reportedAsReserve !== 'boolean') {
    D.fail('Choose whether the reported balance is company reserve.');
  }
  if (accountNumber && (digits.length < 5 || !/^\d+(?:[ -]\d+)*$/.test(accountNumber))) {
    D.fail('Enter the full account number using digits, spaces or hyphens.');
  }
  return D.sequelize.transaction(async tx => {
    let account;
    if (accountId) account = await D.one('SELECT * FROM finance_accounts WHERE id=:id FOR UPDATE', { id: accountId }, tx);
    else {
      const id = D.id(), name = D.text(input.name, 'bank account name', 120), currency = D.currency(input.currency);
      if (await D.one('SELECT id FROM finance_accounts WHERE name=:name AND currency=:currency', { name, currency }, tx)) D.fail('This account already exists. Edit its monitoring target.', 409);
      await require('./service').insert('finance_accounts', { id, name, kind: 'bank', currency, bank_details: '', ledger_code: '1010' }, tx);
      account = { id, name, currency, kind: 'bank' };
    }
    if (!account) D.fail('Account not found.', 404);
    if (accountNumber && account.kind !== 'bank') D.fail('Account numbers apply to bank accounts.');
    if (input.name) { const name=D.text(input.name,'account name',120);await D.run('UPDATE finance_accounts SET name=:name WHERE id=:id',{id:account.id,name},tx); }
    const before = await D.one('SELECT account_ending,reported_balance,reported_as_reserve,balance_date,replenish_target,updated_by,updated_at,account_number IS NOT NULL has_account_number FROM finance_account_monitoring WHERE account_id=:id', { id: account.id }, tx);
    const suppliedEnding = String(input.accountEnding ?? '').trim();
    if (suppliedEnding && !/^(?:[0-9]{4}|[0-9]{3}-[0-9])$/.test(suppliedEnding)) {
      D.fail('Enter only the last four digits of the account number, with an optional hyphen before the final digit.');
    }
    let accountEnding = before?.account_ending ?? null;
    if (accountNumber) accountEnding = accountNumber.match(/\d{3}-\d$/)?.[0] ?? digits.slice(-4);
    else if (!before?.has_account_number && input.accountEnding !== undefined) accountEnding = suppliedEnding || null;
    const reported = input.reportedBalance === '' || input.reportedBalance == null ? null : D.money(D.cents(input.reportedBalance));
    const balanceDate = reported === null ? null : actualDate(input.balanceDate);
    const reportedAsReserve = account.kind === 'bank' && reported !== null &&
      (input.reportedAsReserve ?? Boolean(before?.reported_as_reserve));
    const target = D.money(D.cents(input.replenishTarget));
    await D.run('INSERT INTO finance_account_monitoring(account_id,account_ending,reported_balance,reported_as_reserve,balance_date,replenish_target,updated_by) VALUES (:id,:accountEnding,:reported,:reportedAsReserve,:date,:target,:actor) ON DUPLICATE KEY UPDATE account_ending=:accountEnding,reported_balance=:reported,reported_as_reserve=:reportedAsReserve,balance_date=:date,replenish_target=:target,updated_by=:actor,updated_at=NOW(3)', { id: account.id, accountEnding, reported, reportedAsReserve, date: balanceDate, target, actor: actor.id }, tx);
    if (accountNumber) {
      try {
        await D.sequelize.query('UPDATE finance_account_monitoring SET account_number=$accountNumber WHERE account_id=$id', {
          bind: { accountNumber, id: account.id }, transaction: tx, logging: false
        });
      } catch {
        D.fail('Unable to save the bank account number.', 500);
      }
    }
    await D.audit(actor, 'account.monitor', 'account', account.id, { ...before, name: account.name }, { name: input.name || account.name, accountEnding, reportedBalance: reported, reportedAsReserve, balanceDate, replenishTarget: target }, 'Monitoring snapshot and replenishment target only; no cash movement or journal', tx);
    return { id: account.id };
  });
}
async function history(actor, accountId) {
  access(actor);
  if (!await D.one('SELECT id FROM finance_accounts WHERE id=:id', { id: accountId })) D.fail('Account not found.', 404);
  return { transactions: await D.rows('SELECT id,transaction_date,amount,currency,reference,description,created_at FROM finance_movements WHERE account_id=:id ORDER BY transaction_date DESC,created_at DESC', { id: accountId }), changes: await D.rows("SELECT a.id,a.created_at,u.name actor,a.before_value,a.after_value,a.reason FROM finance_audits a JOIN users u ON u.id=a.actor_id WHERE a.entity_kind='account' AND a.entity_id=:id ORDER BY a.id DESC", { id: accountId }) };
}
async function list(actor) {
  access(actor);
  const tracking = await D.rows(`SELECT t.*,p.name payer_name FROM finance_reimbursement_tracking t JOIN users p ON p.id=t.payer_id ORDER BY t.expense_date DESC,t.created_at DESC`);
  const payments = await D.rows('SELECT * FROM finance_reimbursement_tracking_payments ORDER BY payment_date,id');
  const official = await D.rows(`SELECT e.*,r.status reimbursement_status,u.name payer_name,COALESCE((SELECT SUM(p.amount) FROM finance_effective_payments p WHERE p.expense_id=e.id),0) paid FROM finance_expenses e JOIN finance_reimbursements r ON r.expense_id=e.id JOIN users u ON u.id=e.requester_id ORDER BY e.expense_date DESC`);
  const financePayments = await D.rows("SELECT id,expense_id,amount,payment_date,reference FROM finance_effective_payments WHERE kind IN ('reimbursement','supplier')");
  const purchaseLinks = await D.rows('SELECT id,tracking_id FROM finance_owner_purchases UNION ALL SELECT purchase_id id,fee_tracking_id tracking_id FROM finance_owner_installments WHERE fee_tracking_id IS NOT NULL');
  const records = tracking.map(row => {
    const paidEvents = payments.filter(p => p.tracking_id === row.id);
    const actual = financePayments.filter(p => p.expense_id === row.expense_id);
    const paid = paidEvents.filter(p => !p.finance_payment_id).reduce((sum, p) => sum + D.cents(p.amount), 0) + actual.reduce((sum, p) => sum + D.cents(p.amount), 0);
    const outstanding = Math.max(0, D.cents(row.amount) - paid);
    const status = row.status === 'rejected' ? 'rejected' : outstanding === 0 ? 'paid' : paid > 0 ? 'partially_paid' : row.status;
    return { ...row, owner_purchase_id: purchaseLinks.find(p => p.tracking_id === row.id)?.id || null, paid: D.money(paid), remaining: D.money(row.status === 'rejected' ? 0 : outstanding), accounting_status: official.find(e => e.id === row.expense_id)?.status || 'not_submitted', payment_status: status, payments: [...paidEvents, ...actual.filter(p => !paidEvents.some(t => t.finance_payment_id === p.id))] };
  });
  for (const e of official.filter(e => !tracking.some(t => t.expense_id === e.id))) {
    const remaining = Math.max(0, D.cents(e.amount) - D.cents(e.paid));
    records.push({ id: e.id, expense_id: e.id, description: e.description, amount: e.amount, currency: e.currency, expense_date: e.expense_date, payer_id: e.requester_id, payer_name: e.payer_name, recipient_id: e.requester_id, recipient_name: e.payer_name, category: e.category, group_kind: 'owner', obligation_kind: 'reimbursement', receipt_id: e.receipt_id, reference: e.external_reference, status: e.status, payment_status: e.status === 'rejected' ? 'rejected' : remaining === 0 ? 'paid' : D.cents(e.paid) > 0 ? 'partially_paid' : e.status === 'approved' ? 'approved' : 'pending', paid: e.paid, remaining: D.money(e.status === 'rejected' ? 0 : remaining), payments: financePayments.filter(p => p.expense_id === e.id), official: true });
  }
  return { records, people: await people(), canEdit: actor.owner_key !== 'khalid', canPost: actor.owner_key === 'alriza' };
}
async function save(actor, input, id, existingTransaction) {
  access(actor, true);
  const work = async tx => {
    const before = id ? await D.one('SELECT * FROM finance_reimbursement_tracking WHERE id=:id FOR UPDATE', { id }, tx) : null;
    if (id && !before) D.fail('Tracking record not found.', 404);
    if (before) { version(before, input); if (before.expense_id || await D.one('SELECT id FROM finance_reimbursement_tracking_payments WHERE tracking_id=:id LIMIT 1', { id }, tx)) D.fail('A linked or paid record requires a documented adjustment in Finance.', 409); }
    const owners = await people(tx), payer = owners.find(p => p.id === Number(input.payerId));
    if (!payer) D.fail('Choose the person who originally paid.');
    const recipient = input.recipientId ? owners.find(p => p.id === Number(input.recipientId)) : null;
    if (input.recipientId && !recipient) D.fail('Choose a valid reimbursement recipient.');
    if (!['company','owner'].includes(input.groupKind) || !['reimbursement','bank_replenishment'].includes(input.obligationKind)) D.fail('Choose the expense group and obligation type.');
    if (!['pending','approved','rejected'].includes(input.status || 'pending')) D.fail('Choose Pending, Approved, or Rejected.');
    const amount = D.money(D.cents(input.amount)); if (Number(amount) <= 0) D.fail('Amount must be positive.');
    const receipt = input.receiptId ? await D.one('SELECT id FROM finance_files WHERE id=:id', { id: input.receiptId }, tx) : null;
    if (input.receiptId && !receipt) D.fail('Receipt not found.', 404);
    const record = { id: id || D.id(), description: D.text(input.description,'expense description'), amount, currency: D.currency(input.currency), expense_date: actualDate(input.expenseDate), payer_id: payer.id, recipient_id: recipient?.id || null, recipient_name: recipient?.name || D.text(input.recipientName,'reimbursement recipient',180), category: D.text(input.category,'expense category',120), group_kind: input.groupKind, obligation_kind: input.obligationKind, receipt_id: receipt?.id || null, reference: D.text(input.reference,'unique expense reference',180), status: input.status || 'pending', updated_by: actor.id };
    if (before && (await D.one('SELECT id FROM finance_owner_purchases WHERE tracking_id=:id UNION ALL SELECT id FROM finance_owner_installments WHERE fee_tracking_id=:id LIMIT 1',{id},tx))) {
      for (const key of ['description','amount','currency','payer_id','recipient_id','recipient_name','category','group_kind','obligation_kind','reference']) if (String(record[key]) !== String(before[key])) D.fail('Owner-funded purchase principal and agreed fees are fixed source amounts. Update their status or supporting receipt, or record an authorized accounting adjustment.',409);
      if (D.day(record.expense_date)!==D.day(before.expense_date)) D.fail('The original purchase or agreed fee date cannot be replaced.',409);
    }
    if (!before) await require('./service').insert('finance_reimbursement_tracking', { ...record, created_by: actor.id }, tx);
    else await D.run('UPDATE finance_reimbursement_tracking SET description=:description,amount=:amount,currency=:currency,expense_date=:expense_date,payer_id=:payer_id,recipient_id=:recipient_id,recipient_name=:recipient_name,category=:category,group_kind=:group_kind,obligation_kind=:obligation_kind,receipt_id=:receipt_id,reference=:reference,status=:status,updated_by=:updated_by,version=version+1,updated_at=NOW(3) WHERE id=:id', record, tx);
    await D.audit(actor, 'reimbursement.track', 'reimbursement_tracking', record.id, before, record, 'Operational tracking; official accounting remains separate', tx);
    return { id: record.id };
  };
  return existingTransaction ? work(existingTransaction) : D.sequelize.transaction(work);
}
async function payment(actor, trackingId, input) {
  access(actor, true);
  return D.sequelize.transaction(async tx => {
    const row = await D.one('SELECT * FROM finance_reimbursement_tracking WHERE id=:id FOR UPDATE', { id: trackingId }, tx);
    if (!row) D.fail('Tracking record not found.',404);
    if (row.status !== 'approved') D.fail('Approve the tracking record before recording a payment.');
    if (!/^[a-f0-9-]{36}$/i.test(input.requestKey || '')) D.fail('A unique payment request identifier is required.');
    const prior = await D.one('SELECT * FROM finance_reimbursement_tracking_payments WHERE request_key=:key', { key: input.requestKey }, tx);
    if (prior) { if (prior.tracking_id !== trackingId || D.cents(prior.amount) !== D.cents(input.amount) || prior.reference !== input.reference || D.day(prior.payment_date) !== input.date) D.fail('Payment request conflicts with an existing payment.',409); return prior; }
    const paid = await D.one('SELECT COALESCE((SELECT SUM(amount) FROM finance_reimbursement_tracking_payments WHERE tracking_id=:id AND finance_payment_id IS NULL),0)+COALESCE((SELECT SUM(amount) FROM finance_effective_payments WHERE expense_id=:expense),0) amount', { id: trackingId, expense: row.expense_id }, tx);
    require('./engine').remaining(row.amount, paid.amount, input.amount);
    const record = { id: D.id(), tracking_id: trackingId, amount: D.money(D.cents(input.amount)), payment_date: actualDate(input.date), reference: D.text(input.reference,'payment reference',180), request_key: input.requestKey, actor_id: actor.id };
    await require('./service').insert('finance_reimbursement_tracking_payments', record, tx);
    await D.audit(actor,'reimbursement.payment_track','reimbursement_tracking',trackingId,null,record,'Recorded payment evidence; no bank movement or journal posted',tx);
    return record;
  });
}
module.exports = { access, accounts, saveAccount, history, list, save, payment };

async function submitAccounting(actor, trackingId) {
  access(actor, true); require('./entry-controls').financeActor(actor);
  return D.sequelize.transaction(async tx => {
    const row = await D.one('SELECT * FROM finance_reimbursement_tracking WHERE id=:id FOR UPDATE', { id: trackingId }, tx);
    if (!row) D.fail('Tracking record not found.',404);
    if (row.expense_id) return { id: row.expense_id };
    if (row.obligation_kind !== 'reimbursement') D.fail('Bank replenishment targets are not expenses. Record an actual transfer through Cash & Bank Accounts.');
    D.text(row.reference, 'expense reference number', 180);
    if (row.status === 'rejected') D.fail('Rejected records cannot be submitted to accounting.');
    const existing = await D.one('SELECT * FROM finance_expenses WHERE external_reference=:reference AND currency=:currency', { reference: row.reference, currency: row.currency }, tx);
    if (existing && (D.cents(existing.amount) !== D.cents(row.amount) || D.day(existing.expense_date) !== D.day(row.expense_date))) D.fail('An expense with this reference already exists with different details. Review it first.',409);
    const purchaseSource=await D.one('SELECT p.card_label FROM finance_owner_purchases p WHERE p.tracking_id=:id UNION ALL SELECT p.card_label FROM finance_owner_purchases p JOIN finance_owner_installments i ON i.purchase_id=p.id WHERE i.fee_tracking_id=:id LIMIT 1',{id:trackingId},tx);
    const expense = existing || await require('./service').expense(actor, { requestKey: D.id(), amount: row.amount, currency: row.currency, expenseDate: D.day(row.expense_date), category: row.category, description: row.description, paymentMethod: purchaseSource ? ('Owner personal credit card — '+purchaseSource.card_label).slice(0,80) : 'Original expense — see tracking history', reference: row.reference, receiptId: row.receipt_id, reimbursement: Boolean(row.recipient_id), requesterId: row.recipient_id || row.payer_id }, tx);
    await D.run('UPDATE finance_reimbursement_tracking SET expense_id=:expense,version=version+1,updated_at=NOW(3),updated_by=:actor WHERE id=:id', { id: trackingId, expense: expense.id, actor: actor.id }, tx);
    await D.audit(actor,'reimbursement.accounting_link','reimbursement_tracking',trackingId,row,{expenseId:expense.id},'Linked one existing expense source; review and posting use the existing Finance workflow',tx);
    return { id: expense.id };
  });
}
async function postPayment(actor, trackingId, paymentId, input) {
  access(actor,true); require('./entry-controls').financeActor(actor);
  return D.sequelize.transaction(async tx => {
    const row = await D.one('SELECT * FROM finance_reimbursement_tracking WHERE id=:id FOR UPDATE',{id:trackingId},tx);
    const payment = await D.one('SELECT * FROM finance_reimbursement_tracking_payments WHERE id=:id AND tracking_id=:tracking FOR UPDATE',{id:paymentId,tracking:trackingId},tx);
    if (!row?.expense_id || !payment) D.fail('Submit and approve the linked accounting expense before posting its payment.');
    if(payment.finance_payment_id) return {id:payment.finance_payment_id};
    const existing = await D.one('SELECT * FROM finance_effective_payments WHERE reference=:reference', { reference: payment.reference }, tx);
    if (existing && (existing.expense_id !== row.expense_id || D.cents(existing.amount) !== D.cents(payment.amount) || D.day(existing.payment_date) !== D.day(payment.payment_date))) D.fail('This payment reference belongs to a different financial transaction.',409);
    const isReimbursement=await D.one('SELECT id FROM finance_reimbursements WHERE expense_id=:id',{id:row.expense_id},tx);
    const result=existing || await require('./service').pay(actor,{kind:isReimbursement?'reimbursement':'supplier',expenseId:row.expense_id,accountId:input.accountId,amount:payment.amount,date:D.day(payment.payment_date),reference:payment.reference,requestKey:payment.request_key,postingDate:input.postingDate,adjustmentReason:input.adjustmentReason},tx);
    await D.run('UPDATE finance_reimbursement_tracking_payments SET finance_payment_id=:finance WHERE id=:id',{id:paymentId,finance:result.id},tx);
    await D.audit(actor, 'reimbursement.payment_posted', 'reimbursement_tracking', trackingId, null,
      { financePaymentId: result.id, reference: payment.reference, amount: payment.amount }, 'Reimbursement payment linked to the Finance ledger', tx);
    return result;
  });
}
module.exports.submitAccounting = submitAccounting;
module.exports.postPayment = postPayment;

async function attachReceipt(actor, trackingId, input, existingTransaction) {
  access(actor,true);
  const work = async tx => {
    const row=await D.one('SELECT * FROM finance_reimbursement_tracking WHERE id=:id FOR UPDATE',{id:trackingId},tx);
    if(!row)D.fail('Tracking record not found.',404);
    if(row.expense_id)D.fail('Use the linked accounting source to attach additional evidence.',409);
    const file=await D.one('SELECT id,owner_id FROM finance_files WHERE id=:id',{id:input.receiptId},tx);
    if(!file || (actor.owner_key!=='alriza' && file.owner_id!==actor.id))D.fail('Choose a supporting receipt uploaded by your account.',404);
    await D.run('UPDATE finance_reimbursement_tracking SET receipt_id=:receipt,version=version+1,updated_by=:actor,updated_at=NOW(3) WHERE id=:id',{id:trackingId,receipt:file.id,actor:actor.id},tx);
    await D.audit(actor,'reimbursement.receipt','reimbursement_tracking',trackingId,{receiptId:row.receipt_id},{receiptId:file.id},'Supporting receipt attached without changing the obligation or payment history',tx);
    return {id:trackingId};
  };
  return existingTransaction ? work(existingTransaction) : D.sequelize.transaction(work);
}
module.exports.attachReceipt=attachReceipt;
