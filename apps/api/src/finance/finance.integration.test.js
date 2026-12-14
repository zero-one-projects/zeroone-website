/* Runs against an isolated disposable schema. Never copies business data. */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
require('dotenv').config({
  path: path.join(__dirname, '../../.env'),
  quiet: true
});
const mysql = require('mysql2/promise');
const localFetch = global.fetch;
global.fetch = (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') {
    throw new Error('Finance integration tests can only make HTTP requests to the local test server.');
  }
  return localFetch(input, options);
};
async function main() {
  const source = process.env.DB_NAME || 'zeroone',
    database = 'zeroone_finance_test_' + crypto.randomBytes(6).toString('hex');
  const admin = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || ''
  });
  let db, server;
  try {
    await admin.query('CREATE DATABASE ?? CHARACTER SET utf8mb4', [database]);
    const [tables] = await admin.query('SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME NOT LIKE ? AND TABLE_NAME NOT IN (?)', [source, 'finance_%', ['owner_profiles', 'owner_setup_tokens', 'project_assignments', 'workspace_notifications']]);
    for (const t of tables) await admin.query('CREATE TABLE ??.?? LIKE ??.??', [database, t.TABLE_NAME, source, t.TABLE_NAME]);
    process.env.DB_NAME = database;
    process.env.JWT_SECRET = 'isolated-finance-test-secret';
    process.env.NODE_ENV = 'test';
    const D = require('./db');
    db = D.sequelize;
    // Exercise notification creation in the isolated database without dispatching email.
    require('../utils/quotation-notifications').queueNotificationDelivery = () => {};
    const S = require('./service'),
      V = require('./views'),
      P = require('./policy');
    await require('./schema').migrate();
    await require('../master-data/schema').migrate();
    await require('./schema').migrate();
    // Exercise upgrade from the previous billing schema, regardless of local schema version.
    const qi=db.getQueryInterface(),billingIndexes=await qi.showIndex('billing_statements');
    for(const index of billingIndexes)if(index.name==='billing_source_key_unique')await qi.removeIndex('billing_statements',index.name);
    const oldBilling=await qi.describeTable('billing_statements'),oldClients=await qi.describeTable('clients');
    if(oldBilling.billing_key)await qi.removeColumn('billing_statements','billing_key');
    if(oldBilling.client_id)await qi.removeColumn('billing_statements','client_id');
    if(oldClients.billing_profile)await qi.removeColumn('clients','billing_profile');
    await require('../utils/client-billing-schema').migrate();
    await require('../utils/client-billing-schema').migrate();
    const {
        User,
        Quotation,
        QuotationPayment
      } = require('../models'),
      today = new Date().toLocaleDateString('en-CA', {
        timeZone: 'Asia/Manila'
      });
    const actors = {};
    for (const key of ['alriza', 'paul', 'khalid']) {
      const u = await User.create({
        name: key,
        email: key + '@finance.test',
        passwordHash: 'unused',
        passwordSalt: 'unused',
        role: 1,
        isActive: true
      }, {
        logging: false
      });
      await S.insert('owner_profiles', {
        user_id: u.id,
        owner_key: key,
        corporate_title: key,
        project_role: key
      });
      actors[key] = await P.ownerFor(u.id);
    }
    const {
      alriza,
      paul,
      khalid
    } = actors;
    const document = {
      quoteType: 'project',
      title: 'Finance test project',
      clientName: 'Isolated Test Client',
      clientEmail: 'client@finance.test',
      currency: 'PHP',
      total: 300000,
      issuedOn: today,
      validUntil: today
    };
    const hash = require('../utils/quotation-response').documentHash(document);
    const q = await Quotation.create({
      document,
      contractState: {
        documentHash: hash,
        clientApproval: {
          documentHash: hash
        }
      }
    }, {
      logging: false
    });
    const project = await S.createProject(alriza, {
      quotationId: q.id
    });
    const qp = await QuotationPayment.create({
      id: D.id(),
      quotationId: q.id,
      documentHash: hash,
      status: 'paid',
      paymentDate: today,
      amount: '300000.00',
      currency: 'PHP',
      referenceNumber: 'TEST-COLLECTION',
      paymentMethod: 'bank',
      source: 'manual',
      idempotencyKey: D.id(),
      deduplicationKey: crypto.randomBytes(32).toString('hex'),
      payloadHash: hash,
      verifiedBy: {
        id: alriza.id
      },
      verifiedAt: new Date(),
      agreement: {}
    }, {
      logging: false
    });
    const input = {
      projectId: project.id,
      expenseDate: today,
      category: 'hosting',
      description: 'Project hosting',
      amount: '40000.00',
      currency: 'PHP',
      paymentMethod: 'bank',
      reference: 'EXPENSE-TEST',
      receiptException: 'Isolated documented exception',
      requestKey: D.id()
    };
    const expense = await S.expense(paul, input);
    assert.equal((await S.expense(paul, input)).id, expense.id);
    await assert.rejects(S.expense(paul, {
      ...input,
      amount: '50000.00'
    }), /conflict/i);
    await S.reviewExpense(alriza, expense.id, {
      status: 'approved',
      reason: 'Approved documented project expense'
    });
    assert.equal((await S.projectFigures(project)).deductible, '0.00');
    await S.selectDeductible(alriza, expense.id, {
      status: 'included',
      reason: 'Deduct approved hosting from project basis'
    });
    const distribution = await S.calculate(alriza, project.id, {
        basisKind: 'collected',
        reason: 'Verified collection basis'
      }),
      snapshot = D.json(distribution.snapshot);
    assert.deepEqual(snapshot.amounts, {
      paul: '78000.00',
      khalid: '78000.00',
      alriza: '26000.00',
      reserve: '78000.00'
    });
    await S.approveDistribution(alriza, distribution.id, {
      reason: 'Finance approved source and deductible selections'
    });
    const account = await S.account(alriza, {
      name: 'Test bank',
      kind: 'bank',
      currency: 'PHP',
      ledgerCode: '1010'
    });
    await S.importCollection(alriza, {
      paymentId: qp.id,
      accountId: account.id
    });
    await S.importCollection(alriza, {
      paymentId: qp.id,
      accountId: account.id
    });
    assert.equal(await S.accountBalance(account.id), '300000.00');
    const projectHistory = await require('./project-activity').history(project.id, 1);
    const bankActivity = projectHistory.entries.filter(entry => entry.label === 'Payment allocated to bank' &&
      entry.details.some(detail => detail.label === 'Payment reference' && detail.value === qp.referenceNumber));
    assert.equal(bankActivity.length, 1);
    assert.equal(bankActivity[0].changedBy, alriza.name);
    assert(bankActivity[0].details.some(detail => detail.label === 'Account' && detail.value === 'Test bank'));
    const payment = {
      kind: 'earnings',
      distributionId: distribution.id,
      ownerId: paul.id,
      accountId: account.id,
      amount: '30000.00',
      date: today,
      reference: 'PAUL-PARTIAL',
      requestKey: D.id()
    };
    const paid = await S.pay(alriza, payment);
    assert.equal((await S.pay(alriza, payment)).id, paid.id);
    await assert.rejects(S.pay(alriza, {
      ...payment,
      amount: '30001.00'
    }), /conflict/i);
    await assert.rejects(S.pay(alriza, {
      ...payment,
      requestKey: D.id(),
      reference: 'TOO-MUCH',
      amount: '62000.00'
    }), /exceed/i);
    for (const [i, amount] of ['10000.00', '30000.00'].entries()) await S.pay(alriza, {
      kind: 'reimbursement',
      expenseId: expense.id,
      accountId: account.id,
      amount,
      date: today,
      reference: 'REIMB-' + i,
      requestKey: D.id()
    });
    assert.equal((await D.one('SELECT status FROM finance_reimbursements WHERE expense_id=:id', {
      id: expense.id
    })).status, 'paid');
    const own = await V.workspace(paul);
    assert.equal(own.projects[0].remaining, '48000.00');
    assert.equal(own.projects[0].allocations, undefined);
    assert.equal(own.projects[0].shares, undefined);
    assert.equal(own.accounts, undefined);
    assert.equal(own.payments.length, 3);
    await assert.rejects(D.run('UPDATE finance_distributions SET net_amount=1 WHERE id=:id', {
      id: distribution.id
    }), /immutable/i);
    await assert.rejects(D.run('UPDATE finance_expenses SET amount=1 WHERE id=:id', {
      id: expense.id
    }), /immutable/i);
    await S.selectDeductible(alriza, expense.id, {
      status: 'excluded',
      reason: 'Reviewed separate expense funding'
    });
    const revised = await S.calculate(alriza, project.id, {
      basisKind: 'collected',
      reason: 'Expense selection revision'
    });
    await S.approveDistribution(alriza, revised.id, {
      reason: 'Approve revised source snapshot'
    });
    assert.equal(D.json((await D.one('SELECT snapshot FROM finance_distributions WHERE id=:id', {
      id: distribution.id
    })).snapshot).net, '260000.00');
    assert.equal((await V.workspace(paul)).projects[0].remaining, '60000.00');
    const beforeJournal = {
      date: today,
      currency: 'PHP',
      reference: 'POLICY-GATE',
      description: 'Reviewed test entry',
      lines: [{
        account_code: '1010',
        debit: 100,
        credit: 0
      }, {
        account_code: '3000',
        debit: 0,
        credit: 100
      }],
      post: true
    };
    await assert.rejects(db.transaction(tx => S.journal(alriza, beforeJournal, tx)), /review/i);
    await S.saveSettings(alriza, {
      recognitionBasis: 'manual_review',
      ownerTreatment: 'Reviewed allocation payable',
      reserveTreatment: 'Internal equity allocation',
      mappings: {
        client_receipt: '2300',
        revenue_debit: '2300',
        development_revenue: '4000',
        subscription_revenue: '4100',
        maintenance_revenue: '4200',
        project_expense: '5000',
        operating_expense: '5100',
        reimbursement_payout: '2100',
        supplier_payout: '2000',
        owner_allocation_debit: '3100',
        owner_payout: '2200'
      },
      reviewed: true,
      reason: 'Isolated test policy review'
    });
    const posted = await db.transaction(tx => S.journal(alriza, beforeJournal, tx));
    await assert.rejects(D.run('UPDATE finance_journals SET description=\'changed\' WHERE id=:id', {
      id: posted.id
    }), /immutable/i);
    await assert.rejects(D.run('DELETE FROM finance_journal_lines WHERE journal_id=:id', {
      id: posted.id
    }), /immutable/i);
    const trial = await V.report(alriza, 'trial_balance', {
      currency: 'PHP'
    });
    assert.equal(trial.records.reduce((a, b) => a + Number(b.debit) - Number(b.credit), 0), 0);
    const flow = await V.report(alriza, 'cash_flow', {
      currency: 'PHP'
    });
    const financingFlow = flow.records.find(row => row.activity === 'financing');
    assert.equal(financingFlow.receipts, '100.00');
    assert(flow.records.some(row => row.activity === 'unclassified'), 'Reviewing settings automatically posts the existing confirmed collections.');
    await S.reverseJournal(alriza, posted.id, {
      date: today,
      reference: 'REVERSAL',
      reason: 'Test immutable reversal'
    });
    const ledger = await V.report(alriza, 'general_ledger', {
      currency: 'PHP'
    });
    assert.equal(ledger.records.filter(row => [beforeJournal.reference, 'REVERSAL'].includes(row.reference)).length, 4);
    const searched=await V.report(alriza,'general_ledger',{currency:'PHP',search:'REVERSAL'});assert.equal(searched.records.length,2);assert(searched.records.every(r=>r.reference==='REVERSAL'));
    const absent=await V.report(alriza,'general_ledger',{currency:'PHP',search:'nonexistent-transaction'});assert.equal(absent.records.length,0);
    const jwt = require('jsonwebtoken'),
      app = require('../app');
    server = await new Promise(resolve => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const api = async (actor, url, body, method) => fetch('http://127.0.0.1:' + server.address().port + url, {
      method: method || (body ? 'POST' : 'GET'),
      headers: {
        Authorization: 'Bearer ' + jwt.sign({
          sub: actor.id,
          role: 0
        }, process.env.JWT_SECRET),
        ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' })
      },
      ...(body ? {
        body: body instanceof FormData ? body : JSON.stringify(body)
      } : {})
    });
    for (const actor of [paul, khalid]) assert.equal((await api(actor, '/api/admin/finance')).status, 403);
    for (const url of ['/api/admin/quotations', '/api/admin/Quotations', '/api/admin/clients', '/api/admin/contracts', '/api/admin/billing', '/api/admin/mail-config', '/api/analytics/admin/traffic', '/api/admin/finance/reports/trial_balance?format=xlsx']) assert.equal((await api(khalid, url)).status, 403, url);
    assert.equal((await api(paul, '/api/admin/quotations')).status, 200);
    for (const actor of [alriza, paul, khalid]) {
      const response = await api(actor, '/api/owner');
      assert.equal(response.status, 200);
    }
    const full = await api(alriza, '/api/admin/finance');
    assert.equal(full.status, 200, await full.text());
    for (const name of Object.keys(V.reportNames)) {
      const r = await api(alriza, '/api/admin/finance/reports/' + name + '?currency=PHP');
      assert.equal(r.status, 200, name + ':' + (await r.text()));
    }
    for (const format of ['pdf', 'xlsx']) {
      const r = await api(alriza, '/api/admin/finance/reports/trial_balance?format=' + format);
      assert.equal(r.status, 200);
      const bytes = Buffer.from(await r.arrayBuffer());
      assert.equal(bytes.subarray(0, format === 'pdf' ? 5 : 2).toString(), format === 'pdf' ? '%PDF-' : 'PK');
    }
    const filteredExport=await api(alriza,'/api/admin/finance/reports/general_ledger?currency=PHP&search=REVERSAL&format=xlsx');assert.equal(filteredExport.status,200);const workbook=new (require('exceljs').Workbook)();await workbook.xlsx.load(Buffer.from(await filteredExport.arrayBuffer()));assert.equal(workbook.worksheets[0].rowCount,searched.records.length+1);assert.equal(workbook.getWorksheet('Report Information').getRow(5).getCell(2).value,'REVERSAL');
    // Posting previously recorded sources must never create duplicate cash or expenses.
    for (const sourceKey of ['QP:' + qp.id, 'EXP:' + expense.id, 'DIST:' + distribution.id, 'DIST:' + revised.id, 'PAY:' + paid.id]) await S.postSource(alriza, {
      sourceKey,
      date: today,
      reason: 'Reviewed source accounting'
    });
    const balanceBefore = await S.accountBalance(account.id);
    await S.postSource(alriza, {
      sourceKey: 'EXP:' + expense.id,
      date: today,
      reason: 'Repeated source request'
    });
    assert.equal(await S.accountBalance(account.id), balanceBefore);
    const pending = (await V.finance(alriza)).pendingAccounting;
    assert(!pending.some(r => r.source_key === 'EXP:' + expense.id));
    const concurrent = await Promise.allSettled([1, 2].map(i => S.pay(alriza, {
      ...payment,
      distributionId: revised.id,
      amount: '50000.00',
      reference: 'CONCURRENT-' + i,
      requestKey: D.id()
    })));
    assert.equal(concurrent.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal((await V.workspace(paul)).projects[0].remaining, '10000.00');
    const second = await S.account(alriza, {
      name: 'Test cash',
      kind: 'cash',
      currency: 'PHP',
      ledgerCode: '1000'
    });
    const beforeRevenue = (await V.report(alriza, 'income_statement', {
      currency: 'PHP'
    })).records;
    const transfer = {
      kind: 'transfer',
      accountId: account.id,
      destinationId: second.id,
      amount: '100.00',
      currency: 'PHP',
      date: today,
      reference: 'TRANSFER',
      description: 'Internal transfer test',
      requestKey: D.id()
    };
    await S.cashMovement(alriza, transfer);
    await S.cashMovement(alriza, transfer);
    assert.equal(await S.accountBalance(second.id), '100.00');
    assert.deepEqual((await V.report(alriza, 'income_statement', {
      currency: 'PHP'
    })).records, beforeRevenue);
    await assert.rejects(S.cashMovement(alriza, {
      ...transfer,
      accountId: second.id
    }), /conflict/i);
    const beforeRecognized = (await S.projectFigures(project)).recognized;
    await S.recognizeRevenue(alriza, {
      projectId: project.id,
      amount: '250.00',
      date: today,
      reference: 'RECURRING',
      description: 'Excluded recurring maintenance test',
      recurring: true
    });
    assert.equal((await S.projectFigures(project)).recognized, beforeRecognized);
    // Private receipts are only available to their requester and Alriza.
    const fileId = D.id(),
      bytes = Buffer.from('%PDF-test');
    await S.insert('finance_files', {
      id: fileId,
      owner_id: paul.id,
      name: 'receipt.pdf',
      mime: 'application/pdf',
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      data: bytes
    });
    assert.equal((await api(khalid, '/api/owner/receipts/' + fileId)).status, 404);
    assert.equal((await api(alriza, '/api/owner/receipts/' + fileId)).status, 200);
    const withoutReceipt = { ...input, projectId: null, amount: '1.00', receiptException: '', reference: 'NO-RECEIPT', requestKey: D.id(), draft: true };
    const optionalReceipt = await S.expense(alriza, withoutReceipt);
    assert.equal((await D.one('SELECT receipt_id FROM finance_expenses WHERE id=:id', { id: optionalReceipt.id })).receipt_id, null);
    await S.submitExpense(alriza, optionalReceipt.id);
    await assert.rejects(S.reviewExpense(alriza, optionalReceipt.id, { status: 'approved', reason: 'Missing self acknowledgment' }), /self-approval/i);
    await S.reviewExpense(alriza, optionalReceipt.id, { status: 'approved', selfApproval: true, reason: 'Reference identifies this expense; attachment optional' });
    await assert.rejects(S.expense(alriza, { ...withoutReceipt, reference: '  ', requestKey: D.id() }), /reference/i);
    await assert.rejects(S.expense(alriza, { ...withoutReceipt, reference: 'INVALID-RECEIPT', receiptId: D.id(), requestKey: D.id() }), /receipt/i);
    await assert.rejects(S.expense(alriza, { ...withoutReceipt, requestKey: D.id() }), /reference.*already/i);
    const selfFile = D.id();
    await S.insert('finance_files', {
      id: selfFile,
      owner_id: alriza.id,
      name: 'own.pdf',
      mime: 'application/pdf',
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      data: bytes
    });
    const self = await S.expense(alriza, {
      ...input,
      receiptId: selfFile,
      reference: 'OWN-EXPENSE',
      requestKey: D.id()
    });
    await assert.rejects(S.reviewExpense(alriza, self.id, {
      status: 'approved',
      reason: 'Check self approval'
    }), /self-approval/i);
    await S.reviewExpense(alriza, self.id, {
      status: 'approved',
      selfApproval: true,
      reason: 'Explicit self approval with receipt'
    });
    // Setup links are single-use; authorization uses the current active database account.
    const setupResponse = await api(alriza, '/api/admin/finance/owners/' + khalid.id + '/setup-link', {});
    assert.equal(setupResponse.status, 200);
    const setup = await setupResponse.json(),
      token = new URL(setup.setupLink).hash.slice(1);
    const setupCall = () => fetch('http://127.0.0.1:' + server.address().port + '/api/auth/owner-setup', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        token,
        password: 'Isolated-finance-test-password'
      })
    });
    assert.equal((await setupCall()).status, 200);
    assert.equal((await setupCall()).status, 410);
    await User.update({
      isActive: false
    }, {
      where: {
        id: khalid.id
      },
      logging: false
    });
    assert.equal((await api(khalid, '/api/owner')).status, 401);
    await S.reserve(alriza, {
      projectId: project.id,
      kind: 'earmark',
      amount: '1000.00',
      reason: 'Reserve earmark test'
    });
    const reserveBalance = await S.accountBalance(account.id);
    assert.equal(await S.accountBalance(account.id), reserveBalance);
    await S.cashMovement(alriza, {
      ...transfer,
      projectId: project.id,
      reserveTransfer: true,
      amount: '500.00',
      requestKey: D.id(),
      reference: 'RESERVE-TRANSFER'
    });
    assert.equal((await V.finance(alriza)).reserveTransfers[0].amount, '500.00');
    const draft = await S.expense(paul, {
      ...input,
      amount: '5.00',
      reference: 'DRAFT',
      requestKey: D.id(),
      draft: true
    });
    await assert.rejects(S.reviewExpense(alriza, draft.id, {
      status: 'approved',
      reason: 'Cannot approve draft'
    }));
    await S.submitExpense(paul, draft.id);
    assert.equal((await D.one('SELECT status FROM finance_expenses WHERE id=:id', {
      id: draft.id
    })).status, 'submitted');
    await D.run('DELETE FROM project_assignments WHERE project_id=:id AND user_id=:user', {
      id: project.id,
      user: khalid.id
    });
    assert.equal((await V.workspace(khalid)).projects.length, 0);
    await assert.rejects(S.expense(khalid, {
      ...input,
      reference: 'UNASSIGNED',
      requestKey: D.id()
    }), /not found/i);
    const {
      BillingStatement
    } = require('../models');
    const bill = await BillingStatement.create({
      quotationId: q.id,
      period: today.slice(0, 7),
      document: {
        clientName: 'Isolated Test Client',
        title: 'Recurring maintenance',
        currency: 'PHP',
        amountDue: 1000,
        total: 1000,
        issuedOn: today,
        dueOn: today
      }
    }, {
      logging: false
    });
    const collection = {
      billingId: bill.id,
      accountId: account.id,
      amount: '400.00',
      date: today,
      reference: 'INVOICE-COLLECT',
      requestKey: D.id()
    };
    await S.invoicePayment(alriza, collection);
    await S.invoicePayment(alriza, collection);
    assert.equal((await V.report(alriza, 'receivables', {
      currency: 'PHP'
    })).records[0].outstanding, '600.00');
    await assert.rejects(S.invoicePayment(alriza, {
      ...collection,
      reference: 'INVOICE-OVERPAY',
      amount: '601.00',
      requestKey: D.id()
    }), /exceed/i);
    const recognition = await S.recognizeRevenue(alriza, {
      projectId: project.id,
      amount: '100.00',
      date: today,
      reference: 'ONE-TIME-REV',
      description: 'One-time recognition test'
    });
    assert.equal((await S.projectFigures(project)).recognized, '100.00');
    await S.reverseJournal(alriza, (await D.one('SELECT journal_id FROM finance_revenue WHERE id=:id', {
      id: recognition.id
    })).journal_id, {
      date: today,
      reference: 'RECOGNITION-REVERSAL',
      reason: 'Reverse erroneous recognition'
    });
    assert.equal((await S.projectFigures(project)).recognized, '0.00');
    const usersUrl = '/api/admin/master-data/users';
    const sharesUrl = '/api/admin/master-data/payout-shares';
    const { payoutSettings } = await (await api(alriza, usersUrl)).json();
    const baseShares = Object.fromEntries(payoutSettings.recipients.map(row => [row.key, row.percentage]));
    assert.deepEqual(baseShares, { paul: 30, khalid: 30, alriza: 10, reserve: 30 });
    const createShareholder = await api(alriza, usersUrl, {
      name: 'Payout Test User', email: 'payout-test@example.test', position: 'Product Lead'
    });
    assert.equal(createShareholder.status, 201);
    const { user: shareholder } = await createShareholder.json();
    assert.equal(shareholder.position, 'Product Lead');
    const key = `user_${shareholder.id}`;
    const shares = { ...baseShares, reserve: 25, [key]: 5 };
    const sharesResponse = await api(alriza, sharesUrl, { revision: payoutSettings.revision, shares }, 'PUT');
    assert.equal(sharesResponse.status, 200);
    const updated = (await sharesResponse.json()).payoutSettings;
    assert(updated.recipients.some(row => row.key === key && row.id === shareholder.id && row.percentage === 5));
    assert.equal((await api(paul, sharesUrl, { revision: updated.revision, shares }, 'PUT')).status, 403);
    assert.equal((await api(alriza, sharesUrl, { revision: payoutSettings.revision, shares }, 'PUT')).status, 409);
    assert.equal((await api(alriza, sharesUrl, { revision: updated.revision, shares: { ...shares, reserve: 24 } }, 'PUT')).status, 400);
    assert.equal((await api(alriza, sharesUrl, { revision: updated.revision, shares: baseShares }, 'PUT')).status, 200);
    console.log('Master Data position and payout-share checks passed.');
    await require('./history-support.checks')({D,S,actors,api,today});
    await require('./client-billing.checks')({actors,api,today});
    await require('../master-data/checks')({actors,api,today});
    await require('./billing-paid.checks')({D,S,V,actors,api,today});
    await require('./operations.checks')({D,S,actors,api,today});
    await require('./owner-purchases.checks')({D,S,actors,api,today});
    await require('./client-sections.checks')({D,S,actors,api,today});
    await require('./transactions-2026.checks')({D,S,V,actors,api,today});
    const contractPdf = await require('pdf-lib').PDFDocument.create();
    contractPdf.addPage();
    const contractFile = { originalname: 'project-agreement.pdf', mimetype: 'application/pdf', buffer: Buffer.from(await contractPdf.save()) };
    await require('./workflow.checks')({D,S,actors,api,today,contractFile});
    await require('./create-project.checks')({D,actors,api,today,contractFile});
    await require('./edit-project.checks')({D,actors,api,today});
    await require('./corporate-banks.checks')({D,S,actors,api,today,contractFile});
    await require('./general-company-expenses.checks')({D,S,actors,today});
    await require('./payout-eligibility.checks')({D,S,actors,today,contractFile});
    await S.period(alriza, {
      period: today.slice(0, 7),
      close: true,
      reason: 'Test period close'
    });
    await assert.rejects(db.transaction(tx => S.journal(alriza, {
      ...beforeJournal,
      reference: 'CLOSED'
    }, tx)), /closed/i);
    await require('./payment-adjustments.checks')({D,S,V,actors,today});
    await require('./historical-reconciliation.checks')({D,S,V,actors,today});
    await require('./client-links.checks')({D,actors,api});
    await require('./practice-workspace.checks')({D,actors,api});
    await require('./in-person-clients.checks')({D,actors,api,today});
    await require('./manual-billing.checks')({D,actors,api,today});
    await require('./client-deletion.checks')({ D, actors, api, today });
    console.log('Finance integration checks passed: isolated migration, access, ownership, deductions, versioning, partial payments, idempotency, immutable history, reviewed posting, reports, exports, reversal and period close.');
  } finally {
    if (server) await new Promise(r => server.close(r));
    if (db) await db.close();
    await admin.query('DROP DATABASE IF EXISTS ??', [database]);
    await admin.end();
  }
}
main().catch(e => {
  console.error(e.stack || e.message);
  process.exitCode = 1;
});
