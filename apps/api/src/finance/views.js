const {
  rows,
  one,
  json,
  cents,
  money,
  fail,
  date
} = require('./db');
const S = require('./service');
const E = require('./engine');
const {filterFinanceRecords}=require('../../../web/src/utils/financeRecordFilters.mjs');
const reportNames = {
  income_statement: 'Income Statement',
  balance_sheet: 'Balance Sheet',
  cash_flow: 'Cash Flow Statement',
  trial_balance: 'Trial Balance',
  general_ledger: 'General Ledger',
  cash_receipts: 'Cash Receipts Journal',
  cash_disbursements: 'Cash Disbursements Journal',
  general_journal: 'General Journal',
  monthly_summary: 'Monthly Financial Summary',
  quarterly_summary: 'Quarterly Financial Summary',
  project_profitability: 'Project Profitability',
  project_expenses: 'Project Expenses',
  owner_earnings: 'Owner Earnings & Payouts',
  reimbursements: 'Reimbursements',
  company_reserve: 'Company Reserve Allocations',
  receivables: 'Accounts Receivable Aging',
  payables: 'Accounts Payable Aging',
  tax_summary: 'Tax-Related Transaction Summary'
};
const day = value => value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10);
function range(input = {}) {
  return {
    from: input.from ? date(input.from) : '1970-01-01',
    to: input.to ? date(input.to) : new Date().toLocaleDateString('en-CA', {
      timeZone: 'Asia/Manila'
    }),
    currency: input.currency && input.currency !== 'all' ? input.currency : null,
    project: input.project || null,
    model: input.model || null,
    client: input.client || null
  };
}
function inRange(value, f) {
  const valueDay = day(value);
  return valueDay >= f.from && valueDay <= f.to;
}
function financialFilter(row, f, dateKey, projectIds) {
  return (!f.currency || row.currency === f.currency) && (!dateKey || inRange(row[dateKey], f)) && (!f.project && !f.model && !f.client || projectIds.has(row.project_id));
}
async function projectRows(actor) {
  const projects = await rows(`SELECT p.*,COALESCE(q.document,JSON_OBJECT()) document, c.client_name FROM finance_projects p LEFT JOIN quotations q ON q.id=p.quotation_id LEFT JOIN clients c ON c.id=p.client_id ${actor.owner_key === 'alriza' ? '' : 'WHERE EXISTS(SELECT 1 FROM project_assignments a WHERE a.project_id=p.id AND a.user_id=:user)'} ORDER BY p.created_at DESC`, {
    user: actor.id
  });
  const result = [];
  for (const project of projects) {
    const figures = await S.projectFigures(project);
    const latest = await one("SELECT * FROM finance_distributions d WHERE project_id=:id AND status='approved' AND NOT EXISTS(SELECT 1 FROM finance_distribution_stages s WHERE s.distribution_id=d.id) ORDER BY version DESC LIMIT 1", {
      id: project.id
    });
    const paid = await rows("SELECT beneficiary_id,COALESCE(SUM(amount),0) amount FROM finance_effective_payments WHERE project_id=:id AND kind='earnings' GROUP BY beneficiary_id", {
      id: project.id
    });
    const share = json(project.shares);
    let snapshot = latest ? json(latest.snapshot) : null;
    const stageRows = await rows("SELECT d.snapshot FROM finance_distributions d JOIN finance_distribution_stages s ON s.distribution_id=d.id WHERE d.project_id=:id AND d.status='approved'", { id: project.id });
    if (stageRows.length) {
      const all = [...(snapshot ? [snapshot] : []), ...stageRows.map(r => json(r.snapshot))];
      snapshot = { amounts: Object.fromEntries(E.beneficiaries.map(key => [key, money(all.reduce((n, s) => n + cents(s.amounts[key] || '0'), 0))])), net: money(all.reduce((n, s) => n + cents(s.net), 0)) };
    }
    let projected = null;
    try {
      if (['project', 'hybrid'].includes(project.model)) projected = E.allocation(project.contract_value, figures.deductible, share);
    } catch {/* A projection with expenses above contract value is shown as unallocatable. */}
    const assignments = await rows('SELECT user_id FROM project_assignments WHERE project_id=:id', {
      id: project.id
    });
    const base = {
      id: project.id,
      quotationId: project.quotation_id,
      title: project.title,
      model: project.model,
      currency: project.currency,
      clientName: project.client_name || json(project.document).clientName,
      status: project.status,
      contractValue: project.contract_value,
      recognizedRevenue: figures.recognized,
      collected: figures.collected,
      contractBalance: money(Math.max(0, cents(project.contract_value) - cents(figures.collected))),
      approvedExpenses: figures.approvedExpenses,
      deductibleExpenses: figures.deductible,
      netDistributable: snapshot?.net ?? projected?.net ?? null,
      startsOn: project.starts_on,
      completedOn: project.completed_on,
      goLiveOn: project.go_live_on,
      sharingEligible: ['project','hybrid'].includes(project.model) || stageRows.length > 0,
      documentHash: project.document_hash,
      milestones: json(project.document).paymentMilestones || [],
      quotationReference: `Quotation #${project.quotation_id}`
    };
    if (actor.owner_key === 'alriza') {
      result.push({
        ...base,
        clientId: project.client_id,
        shares: share,
        ownerIds: assignments.map(a => a.user_id),
        approvedDistributionId: latest?.id || null,
        allocations: snapshot?.amounts || null,
        reserve: snapshot?.amounts.reserve || '0.00',
        projectedAllocations: projected?.amounts || null,
        paid
      });
    } else {
      const ownPaid = paid.find(p => p.beneficiary_id === actor.id)?.amount || '0.00';
      result.push({
        ...base,
        sharingPercentage: base.sharingEligible ? share[actor.owner_key] || 0 : 0,
        projectedAllocation: projected?.amounts[actor.owner_key] || '0.00',
        approvedAllocation: snapshot?.amounts[actor.owner_key] || '0.00',
        alreadyPaid: ownPaid,
        remaining: money(Math.max(0, cents(snapshot?.amounts[actor.owner_key] || '0') - cents(String(ownPaid))))
      });
    }
  }
  return result;
}
async function expenseRows(actor, asOf = '2099-12-31') {
  return rows(`SELECT e.*,u.name requester_name,p.title project_title,r.id reimbursement_id,r.status reimbursement_status,COALESCE((SELECT SUM(pay.amount) FROM finance_effective_payments pay WHERE pay.expense_id=e.id AND pay.payment_date<=:asOf),0) paid FROM finance_expenses e JOIN users u ON u.id=e.requester_id LEFT JOIN finance_projects p ON p.id=e.project_id LEFT JOIN finance_reimbursements r ON r.expense_id=e.id ${actor.owner_key === 'alriza' ? '' : 'WHERE e.requester_id=:user'} ORDER BY e.created_at DESC`, {
    user: actor.id,
    asOf
  });
}
async function workspace(actor) {
  const projects = await projectRows(actor),
    expenses = await expenseRows(actor),
    payments = await rows('SELECT pay.id,pay.kind,pay.project_id,p.title project_title,pay.amount,pay.currency,pay.payment_date,pay.reference FROM finance_effective_payments pay LEFT JOIN finance_projects p ON p.id=pay.project_id WHERE pay.beneficiary_id=:user ORDER BY pay.payment_date DESC', {
      user: actor.id
    });
  const ownProjects = actor.owner_key === 'alriza' ? projects.filter(p => p.ownerIds.includes(actor.id)).map(p => {
    const key = actor.owner_key,
      ownPaid = p.paid.find(x => x.beneficiary_id === actor.id)?.amount || '0.00';
    const {
      shares,
      ownerIds,
      allocations,
      projectedAllocations,
      paid,
      reserve,
      approvedDistributionId,
      ...base
    } = p;
    return {
      ...base,
      sharingPercentage: base.sharingEligible ? shares[key] || 0 : 0,
      projectedAllocation: projectedAllocations?.[key] || '0.00',
      approvedAllocation: allocations?.[key] || '0.00',
      alreadyPaid: ownPaid,
      remaining: money(Math.max(0, cents(allocations?.[key] || '0') - cents(String(ownPaid))))
    };
  }) : projects;
  const ownExpenses = expenses.filter(e => e.requester_id === actor.id);
  const notifications = await rows('SELECT * FROM workspace_notifications WHERE user_id=:user ORDER BY created_at DESC LIMIT 50', {
    user: actor.id
  });
  return {
    profile: {
      id: actor.id,
      name: actor.name,
      email: actor.email,
      ownerKey: actor.owner_key,
      corporateTitle: actor.corporate_title,
      projectRole: actor.project_role
    },
    projects: ownProjects,
    expenses: ownExpenses,
    payments,
    notifications,
    unreadCount: notifications.filter(n => !n.read_at).length
  };
}
async function finance(actor, input = {}) {
  const f = range(input);
  if (f.from > f.to) fail('The start date must precede the end date.');
  const allProjects = await projectRows(actor);
  const projects = allProjects.filter(p => (!f.project || p.id === f.project) && (!f.model || p.model === f.model) && (!f.client || p.clientId === f.client) && (!f.currency || p.currency === f.currency));
  const projectIds = new Set(projects.map(p => p.id));
  const allExpenses = await expenseRows(actor, f.to);
  const expenses = allExpenses.filter(e => financialFilter(e, f, 'expense_date', projectIds));
  const payments = (await rows('SELECT pay.*,u.name beneficiary_name,p.title project_title FROM finance_effective_payments pay LEFT JOIN users u ON u.id=pay.beneficiary_id LEFT JOIN finance_projects p ON p.id=pay.project_id ORDER BY pay.payment_date DESC')).filter(p => financialFilter(p, f, 'payment_date', projectIds));
  const movements = (await rows('SELECT m.*,a.name account_name,j.entry_date accounting_date FROM finance_movements m JOIN finance_accounts a ON a.id=m.account_id LEFT JOIN finance_journals j ON j.source_key=m.source_key AND j.status=\'posted\' ORDER BY m.transaction_date DESC,m.created_at DESC')).filter(m => financialFilter(m, f, 'transaction_date', projectIds));
  const reservedAccounts = await require('./historical-reconciliation').reservations(f.to);
  const accounts = (await rows('SELECT a.*,COALESCE((SELECT SUM(m.amount) FROM finance_movements m WHERE m.account_id=a.id AND m.transaction_date<=:to),0) balance FROM finance_accounts a ORDER BY a.name', {
    to: f.to
  })).map(account => { const reserved = reservedAccounts.get(`${account.id}:${account.currency}`) || 0; return { ...account, reserved_balance: money(reserved), available_balance: money(Math.round(Number(account.balance) * 100) - reserved) }; });
  const distributions = (await rows('SELECT d.*,p.title project_title,p.currency FROM finance_distributions d JOIN finance_projects p ON p.id=d.project_id ORDER BY d.created_at DESC')).filter(d => financialFilter(d, f, 'created_at', projectIds)).map(d => ({
    ...d,
    snapshot: json(d.snapshot)
  }));
  const journals = await rows('SELECT j.*,COALESCE(j.original_transaction_date,m.transaction_date,e.expense_date,r.recognized_on,j.entry_date) original_transaction_date,COALESCE(m.created_at,e.created_at,r.created_at,j.created_at) entered_at FROM finance_journals j LEFT JOIN finance_movements m ON m.source_key=j.source_key LEFT JOIN finance_expenses e ON j.source_key=CONCAT(\'EXP:\',e.id) LEFT JOIN finance_revenue r ON r.journal_id=j.id WHERE j.entry_date BETWEEN :from AND :to ORDER BY j.entry_date DESC,j.created_at DESC', f);
  const chart = await rows('SELECT * FROM finance_chart_accounts ORDER BY code');
  const settings = await one('SELECT * FROM finance_settings WHERE id=1');
  settings.mappings = json(settings.mappings);
  const owners = await S.owners();
  const {
    Quotation,
    BillingStatement,
    Client
  } = require('../models');
  const quotes = await Quotation.findAll({
    logging: false
  });
  const eligible = quotes.filter(q => require('../utils/quotation-workflow').approved(q) && !allProjects.some(p => p.quotationId === q.id)).map(q => ({
    id: q.id,
    title: q.document.title,
    clientName: q.document.clientName,
    model: q.document.quoteType || 'project',
    currency: q.document.currency,
    total: q.document.total
  }));
  const bills = await BillingStatement.findAll({
    logging: false
  });
  const historicalCompanyAllocations = require('./historical-reconciliation').historicalAllocations(bills, f);
  const invoicePays = await rows('SELECT billing_id,SUM(amount) paid FROM (SELECT billing_id,amount,payment_date FROM finance_invoice_payments WHERE confirmation_id IS NULL UNION ALL SELECT c.billing_id,c.amount,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(b.payment_details,\'$.paymentDate\')),c.confirmed_on) payment_date FROM finance_billing_confirmations c JOIN billing_statements b ON b.id=c.billing_id UNION ALL SELECT billing_id,amount,adjustment_on payment_date FROM finance_billing_receipt_adjustments) source_payments WHERE payment_date<=:to GROUP BY billing_id', f);
  const receivables = bills.map(b => {
    const paid = String(invoicePays.find(p => p.billing_id === b.id)?.paid || 0),
      total = String(b.document.amountDue ?? b.document.total ?? 0);
    return {
      id: b.id,
      reference: require('../utils/billing').serializeBill(b).reference,
      project_id: allProjects.find(p => p.quotationId === b.quotationId)?.id || null,
      client: b.document.clientName,
      title: b.document.title,
      currency: b.document.currency,
      issued_on: b.document.issuedOn,
      due_on: b.document.dueOn,
      total,
      paid,
      outstanding: money(Math.max(0, cents(total) - cents(paid)))
    };
  }).filter(b => day(b.issued_on) <= f.to && financialFilter(b, f, null, projectIds));
  const collections = (await rows('SELECT qp.id,qp.quotation_id,qp.amount,qp.currency,qp.payment_date,qp.reference_number,p.id project_id,p.title project_title,link.account_id FROM quotation_payments qp LEFT JOIN finance_projects p ON p.quotation_id=qp.quotation_id LEFT JOIN finance_collection_links link ON link.payment_id=qp.id ORDER BY qp.payment_date DESC')).filter(c => financialFilter(c, f, 'payment_date', projectIds));
  const receiptAdjustments = await rows('SELECT confirmation_id,SUM(amount) amount,SUM(CASE WHEN account_id IS NOT NULL THEN amount ELSE 0 END) allocated FROM finance_billing_receipt_adjustments WHERE adjustment_on<=:to GROUP BY confirmation_id', f);
  const billingCollections = (await rows('SELECT c.*,b.quotation_id,p.id project_id,COALESCE((SELECT SUM(ip.amount) FROM finance_invoice_payments ip WHERE ip.confirmation_id=c.id AND ip.payment_date<=:to),0) allocated FROM finance_billing_confirmations c JOIN billing_statements b ON b.id=c.billing_id LEFT JOIN finance_projects p ON p.quotation_id=b.quotation_id ORDER BY c.confirmed_on DESC', f)).map(c => {
    const correction = receiptAdjustments.find(a => a.confirmation_id === c.id);
    c = { ...c, amount: money(cents(c.amount) + Math.round(Number(correction?.amount || 0) * 100)), allocated: money(cents(String(c.allocated)) + Math.round(Number(correction?.allocated || 0) * 100)) };
    const bill = bills.find(b => b.id === c.billing_id);
    const fee = cents(bill?.paymentDetails?.processingFee || 0);
    return { ...c, processing_fee: money(fee), fee_provider: bill?.paymentDetails?.feeProvider || '', net_received: money(cents(c.amount) - fee), reference: bill ? require('../utils/billing').serializeBill(bill).reference : '', client: bill?.document.clientName, title: bill?.document.title, payment_date: bill?.paymentDetails?.paymentDate || day(c.confirmed_on), payment_mode: bill?.paymentDetails?.paymentMode || null, payment_reference: bill?.paymentDetails?.reference || null, bank_name: bill?.paymentDetails?.bankName || null, channel: bill?.paymentDetails?.channel || null, unallocated: money(Math.max(0, cents(c.amount) - cents(String(c.allocated)))) };
  }).filter(c => financialFilter(c, f, 'payment_date', projectIds));
  const invoiceCollections = (await rows('SELECT ip.amount,ip.currency,ip.payment_date,p.id project_id FROM finance_invoice_payments ip JOIN billing_statements b ON b.id=ip.billing_id LEFT JOIN finance_projects p ON p.quotation_id=b.quotation_id WHERE ip.confirmation_id IS NULL')).filter(r => financialFilter(r, f, 'payment_date', projectIds));
  const reserveMoves = await rows('SELECT m.*,p.currency,p.title project_title FROM finance_reserve_movements m JOIN finance_projects p ON p.id=m.project_id ORDER BY m.created_at DESC');
  const periods = await rows('SELECT * FROM finance_periods ORDER BY period DESC');
  const reconciliations = await rows('SELECT r.*,a.name account_name FROM finance_reconciliations r JOIN finance_accounts a ON a.id=r.account_id ORDER BY r.created_at DESC');
  const ledger = await ledgerRows(f);
  const metrics = {};
  for (const cur of ['PHP', 'USD']) {
    const l = ledger.filter(l => l.currency === cur),
      income = l.filter(x => x.category === 'income').reduce((a, b) => a + Math.round((Number(b.credit) - Number(b.debit)) * 100), 0),
      cost = l.filter(x => x.category === 'expense').reduce((a, b) => a + Math.round((Number(b.debit) - Number(b.credit)) * 100), 0);
    metrics[cur] = {
      recognizedRevenue: money(income),
      expenses: money(cost),
      netIncome: money(income - cost),
      verifiedCollections: money(S.sum(collections.filter(p => p.currency === cur)) + S.sum(invoiceCollections.filter(p => p.currency === cur)) + S.sum(billingCollections.filter(p => p.currency === cur))),
      processingFees: money(S.sum(billingCollections.filter(p => p.currency === cur), 'processing_fee')),
      netCollections: money(S.sum(collections.filter(p => p.currency === cur)) + S.sum(invoiceCollections.filter(p => p.currency === cur)) + S.sum(billingCollections.filter(p => p.currency === cur), 'net_received')),
      cash: money(accounts.filter(a => a.is_active && a.currency === cur && a.kind === 'cash').reduce((sum, a) => sum + Math.round(Number(a.balance) * 100), 0)),
      bank: money(accounts.filter(a => a.is_active && a.currency === cur && a.kind === 'bank').reduce((sum, a) => sum + Math.round(Number(a.balance) * 100), 0)),
      cashReserved: money(accounts.filter(a => a.is_active && a.currency === cur && a.kind === 'cash').reduce((sum, a) => sum + cents(a.reserved_balance), 0)),
      cashAvailable: money(accounts.filter(a => a.is_active && a.currency === cur && a.kind === 'cash').reduce((sum, a) => sum + Math.round(Number(a.available_balance) * 100), 0)),
      receivables: money(S.sum(receivables.filter(r => r.currency === cur), 'outstanding')),
      pendingReimbursements: money(expenses.filter(e => e.currency === cur && e.reimbursement_id && !['paid', 'rejected', 'cancelled'].includes(e.reimbursement_status)).reduce((a, e) => a + Math.max(0, cents(e.amount) - cents(String(e.paid))), 0)),
      unmappedCollections: collections.filter(c => c.currency === cur && !c.account_id).length + billingCollections.filter(c => c.currency === cur && cents(c.unallocated) > 0).length
    };
  }
  for (const cur of ['PHP', 'USD']) {
    const pp = projects.filter(p => p.currency === cur),
      ee = allExpenses.filter(e => e.currency === cur && e.status === 'approved' && day(e.expense_date) <= f.to && financialFilter(e, f, null, projectIds));
    metrics[cur].companyPayables = money(ee.filter(e => !e.reimbursement_id).reduce((a, e) => a + Math.max(0, cents(e.amount) - cents(String(e.paid))), 0));
    metrics[cur].unpaidOwnerAllocations = money(pp.reduce((a, p) => a + Object.entries(p.allocations || {}).filter(([key]) => key !== 'reserve').reduce((sum, [key, value]) => {
      const owner = owners.find(o => o.owner_key === key);
      return sum + Math.max(0, cents(value) - cents(String(p.paid.find(pay => pay.beneficiary_id === owner?.id)?.amount || 0)));
    }, 0), 0));
    metrics[cur].reserveAllocations = money(pp.reduce((a, p) => a + cents(p.reserve), 0) + historicalCompanyAllocations.filter(row => row.kind === 'project_company_share' && row.currency === cur).reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0));
  }

  const charts = {};
  for (const cur of ['PHP', 'USD']) {
    const months = new Map();
    for (const c of [...collections, ...invoiceCollections, ...billingCollections].filter(c => c.currency === cur)) {
      const month = day(c.payment_date).slice(0, 7);
      months.set(month, (months.get(month) || 0) + cents(c.amount));
    }
    const projectCost = p => expenses.filter(e => e.project_id === p.id && e.currency === cur && e.status === 'approved').reduce((a, e) => a + cents(e.amount), 0);
    const projectRevenue = p => ledger.filter(l => l.currency === cur && l.project_id === p.id && l.category === 'income').reduce((a, l) => a + Math.round((Number(l.credit) - Number(l.debit)) * 100), 0);
    charts[cur] = {
      collections: [...months].sort(([a], [b]) => a.localeCompare(b)).map(([label, value]) => ({
        label,
        value: money(value)
      })),
      revenue: projects.filter(p => p.currency === cur).map(p => ({
        label: p.title,
        value: money(projectRevenue(p))
      })),
      expenses: projects.filter(p => p.currency === cur).map(p => ({
        label: p.title,
        value: money(projectCost(p))
      })),
      profitability: projects.filter(p => p.currency === cur).map(p => ({
        label: p.title,
        value: money(projectRevenue(p) - projectCost(p))
      })),
      receivables: receivables.filter(r => r.currency === cur).map(r => ({
        label: r.client + ' — ' + r.reference,
        value: r.outstanding
      })),
      reserve: projects.filter(p => p.currency === cur).map(p => ({
        label: p.title,
        value: p.reserve
      }))
    };
  }
  const pendingMovements = await rows('SELECT m.id,m.source_key,m.kind,m.currency,m.amount,m.transaction_date FROM finance_movements m LEFT JOIN finance_journals j ON j.source_key=m.source_key AND j.status=\'posted\' WHERE j.id IS NULL AND m.source_key NOT LIKE \'%:IN\' ORDER BY m.created_at DESC');
  const pendingApprovals = await rows(`SELECT e.id,CONCAT('EXP:',e.id) source_key,'expense_approval' kind,e.currency,e.amount,e.expense_date transaction_date FROM finance_expenses e LEFT JOIN finance_journals j ON j.source_key=CONCAT('EXP:',e.id) AND j.status='posted' WHERE e.status='approved' AND j.id IS NULL UNION ALL SELECT d.id,CONCAT('DIST:',d.id),'allocation_approval',p.currency,d.net_amount,DATE(CONVERT_TZ(d.approved_at,'+00:00','+08:00')) FROM finance_distributions d JOIN finance_projects p ON p.id=d.project_id LEFT JOIN finance_journals j ON j.source_key=CONCAT('DIST:',d.id) AND j.status='posted' WHERE d.status IN ('approved','superseded') AND d.net_amount>0 AND j.id IS NULL`);
  return {
    documents:await rows('SELECT d.source_key,d.file_id,f.name FROM finance_source_documents d JOIN finance_files f ON f.id=d.file_id ORDER BY d.created_at DESC'),
    projects,
    owners,
    expenses,
    payables: allExpenses.filter(e => e.status === 'approved' && day(e.expense_date) <= f.to && financialFilter(e, f, null, projectIds)),
    payments,
    accounts,
    movements,
    distributions,
    journals,
    chart,
    settings,
    eligibleQuotations: eligible,
    receivables,
    collections,
    billingCollections,
    historicalCompanyAllocations,
    reserveMovements: reserveMoves,
    reserveTransfers: await rows("SELECT project_id,currency,COALESCE(-SUM(amount),0) amount FROM finance_movements WHERE kind='reserve_transfer' AND amount<0 GROUP BY project_id,currency"),
    periods,
    reconciliations,
    pendingAccounting: [...pendingApprovals, ...pendingMovements],
    charts,
    metrics,
    reports: reportNames,
    projectOptions: allProjects.map(p => ({
      id: p.id,
      title: p.title
    })),
    clients: (await Client.findAll({
      attributes: ['id', 'clientName'],
      logging: false
    })).map(c => c.toJSON()),
    filters: f
  };
}
async function ledgerRows(f, asOf = false) {
  return rows(`SELECT j.id journal_id,j.reference,j.entry_date,COALESCE(j.original_transaction_date,m.transaction_date,e.expense_date,r.recognized_on,j.entry_date) original_transaction_date,COALESCE(m.created_at,e.created_at,r.created_at,j.created_at) entered_at,j.posted_at,j.adjustment_reason,j.kind,j.currency,j.description,j.source_key,j.project_id,l.account_code,a.name account_name,a.category,a.cash_flow,l.debit,l.credit FROM finance_journal_lines l JOIN finance_journals j ON j.id=l.journal_id AND j.status='posted' JOIN finance_chart_accounts a ON a.code=l.account_code LEFT JOIN finance_projects p ON p.id=j.project_id LEFT JOIN finance_movements m ON m.source_key=j.source_key LEFT JOIN finance_expenses e ON j.source_key=CONCAT('EXP:',e.id) LEFT JOIN finance_revenue r ON r.journal_id=j.id WHERE j.entry_date<=:to ${asOf ? '' : 'AND j.entry_date>=:from'} ${f.currency ? 'AND j.currency=:currency' : ''} ${f.project ? 'AND j.project_id=:project' : ''} ${f.model ? 'AND p.model=:model' : ''} ${f.client ? 'AND p.client_id=:client' : ''} ORDER BY j.entry_date,j.created_at,l.id`, f);
}
async function report(actor, name, input = {}) {
  if (!reportNames[name]) fail('Choose a valid report.');
  const data = await finance(actor, input),
    f = data.filters;
  let records = [];
  if (['general_ledger', 'cash_receipts', 'cash_disbursements', 'general_journal', 'tax_summary'].includes(name)) {
    records = await ledgerRows(f);
    if (name === 'cash_receipts') records = records.filter(r => r.kind === 'cash_receipt');
    if (name === 'cash_disbursements') records = records.filter(r => r.kind === 'cash_disbursement');
    if (name === 'general_journal') records = records.filter(r => ['general', 'adjustment', 'opening'].includes(r.kind));
  } else if (['trial_balance', 'income_statement', 'balance_sheet'].includes(name)) {
    const ledger = await ledgerRows(f, name !== 'income_statement'),
      groups = new Map(),
      earnings = new Map();
    for (const row of ledger) {
      const debit = Math.round(Number(row.debit) * 100),
        credit = Math.round(Number(row.credit) * 100);
      if (name === 'income_statement' && !['income', 'expense'].includes(row.category)) continue;
      if (name === 'balance_sheet' && ['income', 'expense'].includes(row.category)) {
        earnings.set(row.currency, (earnings.get(row.currency) || 0) + credit - debit);
        continue;
      }
      const key = row.currency + ':' + row.account_code;
      if (!groups.has(key)) groups.set(key, {
        currency: row.currency,
        account: row.account_code,
        name: row.account_name,
        category: row.category,
        debit: 0,
        credit: 0
      });
      const g = groups.get(key);
      g.debit += debit;
      g.credit += credit;
    }
    records = [...groups.values()].map(g => ({
      ...g,
      debit: money(name === 'trial_balance' ? Math.max(0, g.debit - g.credit) : g.debit),
      credit: money(name === 'trial_balance' ? Math.max(0, g.credit - g.debit) : g.credit),
      balance: money(g.category === 'asset' || g.category === 'expense' ? g.debit - g.credit : g.credit - g.debit)
    }));
    if (name === 'balance_sheet') for (const [currency, value] of earnings) records.push({
      currency,
      account: 'current_earnings',
      name: 'Accumulated unclosed earnings',
      category: 'equity',
      debit: money(Math.max(0, -value)),
      credit: money(Math.max(0, value)),
      balance: money(value)
    });
  } else if (['cash_flow', 'monthly_summary', 'quarterly_summary'].includes(name)) {
    const ledger = await ledgerRows(f),
      groups = new Map();
    if (name === 'cash_flow') {
      const cashCodes = new Set(data.accounts.map(a => a.ledger_code));
      for (const row of ledger) {
        if (!cashCodes.has(row.account_code) || row.kind === 'opening') continue;
        const counterpart = ledger.filter(l => l.journal_id === row.journal_id && !cashCodes.has(l.account_code));
        if (!counterpart.length) continue;
        // Mixed classifications remain visibly unclassified rather than guessing a policy.
        const classes = [...new Set(counterpart.map(l => l.cash_flow || (['liability', 'equity'].includes(l.category) && ['3000', '1200'].includes(l.account_code) ? 'financing' : ['income', 'expense'].includes(l.category) ? 'operating' : 'unclassified')))];
        const activity = classes.length === 1 ? classes[0] : 'unclassified',
          period = day(row.entry_date).slice(0, 7),
          key = row.currency + ':' + period + ':' + activity;
        if (!groups.has(key)) groups.set(key, {
          period,
          currency: row.currency,
          activity,
          receipts: 0,
          disbursements: 0
        });
        const g = groups.get(key),
          amount = Math.round((Number(row.debit) - Number(row.credit)) * 100);
        if (amount > 0) g.receipts += amount;else g.disbursements -= amount;
      }
      records = [...groups.values()].map(g => ({
        ...g,
        receipts: money(g.receipts),
        disbursements: money(g.disbursements),
        net: money(g.receipts - g.disbursements)
      }));
    } else {
      for (const row of ledger) {
        if (!['income', 'expense'].includes(row.category)) continue;
        const value = day(row.entry_date),
          period = name === 'quarterly_summary' ? `${value.slice(0, 4)} Q${Math.ceil(Number(value.slice(5, 7)) / 3)}` : value.slice(0, 7),
          key = row.currency + ':' + period;
        if (!groups.has(key)) groups.set(key, {
          period,
          currency: row.currency,
          revenue: 0,
          expenses: 0
        });
        const g = groups.get(key);
        if (row.category === 'income') g.revenue += Math.round((Number(row.credit) - Number(row.debit)) * 100);else g.expenses += Math.round((Number(row.debit) - Number(row.credit)) * 100);
      }
      records = [...groups.values()].map(g => ({
        ...g,
        revenue: money(g.revenue),
        expenses: money(g.expenses),
        net: money(g.revenue - g.expenses)
      }));
    }
  } else if (name === 'project_profitability') records = data.projects.map(p => ({
    project: p.title,
    currency: p.currency,
    contract: p.contractValue,
    recognized: p.recognizedRevenue,
    collected: p.collected,
    approved_expenses: p.approvedExpenses,
    deductible: p.deductibleExpenses,
    net_distributable: p.netDistributable,
    status: p.status
  }));else if (name === 'project_expenses') records = data.expenses.map(e => ({
    project: e.project_title,
    requester: e.requester_name,
    date: day(e.expense_date),
    category: e.category,
    description: e.description,
    currency: e.currency,
    amount: e.amount,
    approval: e.status,
    deductible: e.deductible
  }));else if (name === 'owner_earnings') {
    for (const p of data.projects) for (const o of data.owners) {
      const paid = String(p.paid.find(a => a.beneficiary_id === o.id)?.amount || 0),
        approved = p.allocations?.[o.owner_key] || '0.00';
      records.push({
        project: p.title,
        owner: o.name,
        currency: p.currency,
        percentage: p.shares[o.owner_key],
        projected: p.projectedAllocations?.[o.owner_key] || '0.00',
        approved,
        paid,
        remaining: money(Math.max(0, cents(approved) - cents(paid)))
      });
    }
  } else if (name === 'reimbursements') records = data.expenses.filter(e => e.reimbursement_id).map(e => ({
    reference: e.reimbursement_id,
    owner: e.requester_name,
    project: e.project_title,
    description: e.description,
    currency: e.currency,
    amount: e.amount,
    paid: e.paid,
    status: e.reimbursement_status,
    reason: e.reason
  }));else if (name === 'company_reserve') records = data.projects.map(p => ({
    project: p.title,
    currency: p.currency,
    allocation: p.reserve,
    earmarked: money(data.reserveMovements.filter(m => m.project_id === p.id).reduce((a, m) => a + (m.kind === 'earmark' ? 1 : -1) * cents(m.amount), 0))
  })).concat((data.historicalCompanyAllocations || []).filter(row => row.kind === 'project_company_share').map(row => ({ project: row.client + ' — ' + row.stage, currency: row.currency, allocation: row.amount, earmarked: '0.00' })));else if (name === 'receivables') {
    const today = f.to === '2099-12-31' ? new Date().toLocaleDateString('en-CA', {
      timeZone: 'Asia/Manila'
    }) : f.to;
    records = data.receivables.map(r => ({
      ...r,
      days_overdue: Math.max(0, Math.floor((Date.parse(today) - Date.parse(day(r.due_on))) / 86400000))
    }));
  } else if (name === 'payables') records = data.payables.map(e => ({
    project: e.project_title,
    creditor: e.requester_name,
    currency: e.currency,
    amount: e.amount,
    paid: e.paid,
    outstanding: money(Math.max(0, cents(e.amount) - cents(String(e.paid)))),
    date: day(e.expense_date),
    days_outstanding: Math.max(0, Math.floor((Date.parse(f.to === '2099-12-31' ? new Date().toLocaleDateString('en-CA', {
      timeZone: 'Asia/Manila'
    }) : f.to) - Date.parse(day(e.expense_date))) / 86400000)),
    type: e.reimbursement_id ? 'reimbursement' : 'supplier'
  }));
  return {
    name,
    title: reportNames[name],
    filters: {...f,search:String(input.search||''),status:String(input.status||'')},
    records:filterFinanceRecords(records,input.search,input.status),
    note: name === 'tax_summary' ? 'Supporting transaction records only; this is not a completed BIR return.' : name === 'cash_flow' ? 'Posted cash and bank journal lines only. Internal transfers and opening balances are excluded. Unclassified activity requires reviewed chart cash-flow classifications.' : 'Financial statements use posted records; operational reports identify approved and projected source amounts.'
  };
}
module.exports = {
  finance,
  workspace,
  projectRows,
  expenseRows,
  report,
  reportNames,
  day,
  ledgerRows
};
