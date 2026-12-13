const crypto = require('crypto');
const D = require('./db');
const {
  sequelize,
  id,
  fail,
  rows,
  one,
  run,
  json,
  cents,
  money,
  text,
  date,
  currency,
  audit,
  notify
} = D;
const E = require('./engine');
const {
  projectAccess
} = require('./policy');
const sum = (list, key = 'amount') => list.reduce((a, b) => a + cents(String(b[key] || 0)), 0);
const C=require('./entry-controls');
const {actualDate}=C;
const allowedModels = ['project', 'hybrid', 'subscription', 'pos', 'sync_court'];
async function insert(table, values, tx) {
  const keys = Object.keys(values);
  if (!/^[a-z_]+$/.test(table) || keys.some(k => !/^[a-z_][a-z_0-9]*$/.test(k))) fail('Invalid internal record.');
  await run(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(k => ':' + k).join(',')})`, values, tx);
  return values;
}
async function lockProject(projectId, tx) {
  const row = await one('SELECT * FROM finance_projects WHERE id=:id FOR UPDATE', {
    id: projectId
  }, tx);
  if (!row) fail('Project not found.', 404);
  return row;
}
async function owners(tx) {
  return rows('SELECT u.id,u.name,u.email,u.is_active,o.owner_key,o.corporate_title,o.project_role FROM owner_profiles o JOIN users u ON u.id=o.user_id ORDER BY o.owner_key', {}, tx);
}
async function alriza(tx) {
  return (await owners(tx)).find(o => o.owner_key === 'alriza');
}
function requestKey(value) {
  if (typeof value !== 'string' || !/^[a-f0-9-]{36}$/i.test(value)) fail('A unique request identifier is required.');
  return value;
}
async function createProject(actor, input) {
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const {
      Quotation,
      Client
    } = require('../models');
    const q = await Quotation.findByPk(input.quotationId, {
      transaction: tx,
      lock: tx.LOCK.UPDATE,
      logging: false
    });
    if (!q || !require('../utils/quotation-workflow').approved(q)) fail('Select an approved quotation.');
    if (q.document.existingProjectId) {
      const target = await require('./workflow-projects').projectForQuotationId(q.id, tx);
      if (!target) fail('The existing project linked to this upgrade could not be found.', 404);
      return target;
    }
    const existing = await one('SELECT id FROM finance_projects WHERE quotation_id=:quote', {
      quote: q.id
    }, tx);
    if (existing) return existing;
    const d = q.document;
    if (!allowedModels.includes(d.quoteType || 'project')) fail('Unsupported business model.');
    const people = await owners(tx);
    const assigned = Array.isArray(input.ownerIds) ? input.ownerIds : people.map(o => o.id);
    if (!assigned.length || assigned.some(user => !people.some(o => o.id === Number(user)))) fail('Choose valid assigned owners.');
    const clientId = await require('../utils/client-sections').resolve(['pos', 'sync_court'].includes(d.quoteType) ? 'solutions' : d.quoteType || 'project', d.clientName, d.clientEmail,tx);
    const client = await Client.findByPk(clientId, {
      transaction: tx,
      logging: false
    });
    const values = {
      id: id(),
      quotation_id: q.id,
      client_id: client?.id || null,
      document_hash: require('../utils/quotation-response').documentHash(d),
      title: d.title,
      model: d.quoteType || 'project',
      currency: d.currency,
      contract_value: d.total,
      status: 'projected',
      starts_on: input.startsOn ? date(input.startsOn) : null,
      completed_on: null,
      go_live_on: null,
      shares: JSON.stringify(E.shares(input.shares))
    };
    await insert('finance_projects', values, tx);
    for (const user of assigned) await insert('project_assignments', {
      project_id: values.id,
      user_id: Number(user)
    }, tx);
    await audit(actor, 'project.link', 'project', values.id, null, values, 'Linked approved sales document', tx, values.id);
    return values;
  });
}
async function updateProject(actor, projectId, input) {
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const before = await lockProject(projectId, tx);
    const status = input.status || before.status;
    if (!['projected', 'under_review', 'approved', 'partially_distributed', 'fully_distributed', 'closed'].includes(status)) fail('Choose a valid financial status.');
    const rule = E.shares(input.shares || json(before.shares));
    const reason = text(input.reason, 'change reason');
    await run('UPDATE finance_projects SET status=:status, starts_on=:starts, completed_on=:completed, go_live_on=:live, shares=:shares WHERE id=:id', {
      id: projectId,
      status,
      starts: input.startsOn ? date(input.startsOn) : before.starts_on,
      completed: input.completedOn ? date(input.completedOn) : before.completed_on,
      live: input.goLiveOn ? date(input.goLiveOn) : before.go_live_on,
      shares: JSON.stringify(rule)
    }, tx);
    if (input.ownerIds) {
      const people = await owners(tx);
      if (!Array.isArray(input.ownerIds) || !input.ownerIds.length || input.ownerIds.some(user => !people.some(p => p.id === Number(user)))) fail('Choose valid owners.');
      await run('DELETE FROM project_assignments WHERE project_id=:id', {
        id: projectId
      }, tx);
      for (const user of [...new Set(input.ownerIds.map(Number))]) await insert('project_assignments', {
        project_id: projectId,
        user_id: user
      }, tx);
    }
    await audit(actor, 'project.update', 'project', projectId, before, input, reason, tx, projectId);
    return {
      id: projectId
    };
  });
}
async function expense(actor, input, existingTransaction) {
  const work = async tx => {
    let requesterId = actor.id;
    if (input.requesterId && Number(input.requesterId) !== actor.id) {
      C.financeActor(actor);
      if (!await one('SELECT id FROM users WHERE id=:id', { id: input.requesterId }, tx)) fail('Choose an existing reimbursement recipient.');
      requesterId = Number(input.requesterId);
    }
    const key = requestKey(input.requestKey);
    const replay = await one('SELECT * FROM finance_expenses WHERE request_key=:key', {
      key
    }, tx);
    if (replay) {
      const submission = replay.review_classification && json((await one(
        "SELECT after_value FROM finance_audits WHERE action='expense.submit' AND entity_id=:id ORDER BY id LIMIT 1", { id: replay.id }, tx
      ))?.after_value);
      const submittedProject = submission ? submission.project_id : replay.project_id;
      if (replay.requester_id !== requesterId || submittedProject !== (input.projectId || null) || cents(replay.amount) !== cents(input.amount) || replay.currency !== input.currency || replay.external_reference !== input.reference || D.day(replay.expense_date) !== input.expenseDate || replay.description !== String(input.description || '').trim()) fail('Request key conflicts with existing expense details.', 409);
      return replay;
    }
    const project = input.projectId ? await projectAccess(actor, input.projectId, tx) : null;
    if (!project && actor.owner_key !== 'alriza') fail('Choose an assigned project.');
    const cur = currency(input.currency);
    if (project && cur !== project.currency) fail('Expense currency must match the project.');
    const amount = cents(input.amount);
    if (!amount) fail('Expense amount must be positive.');
    const receipt = input.receiptId ? await one(actor.owner_key === 'alriza' ? 'SELECT id FROM finance_files WHERE id=:id' : 'SELECT id FROM finance_files WHERE id=:id AND owner_id=:owner', {
      id: input.receiptId,
      owner: actor.id
    }, tx) : null;
    const exception = String(input.receiptException || '').trim();
    if (input.receiptId && !receipt) fail('Supporting receipt not found.', 404);
    const reference = text(input.reference, 'expense reference number', 180);
    const duplicate = await one('SELECT id FROM finance_expenses WHERE requester_id=:user AND external_reference=:reference', {
      user: requesterId,
      reference
    }, tx);
    if (duplicate) fail('This expense reference was already submitted.', 409);
    const record = {
      id: id(),
      project_id: project?.id || null,
      requester_id: requesterId,
      expense_date: actualDate(input.expenseDate),
      category: text(input.category, 'expense category', 120),
      description: text(input.description, 'expense purpose'),
      amount: money(amount),
      currency: cur,
      payment_method: text(input.paymentMethod, 'payment method', 80),
      receipt_id: receipt?.id || null,
      receipt_exception: exception || null,
      external_reference: reference,
      request_key: key,
      status: input.draft === true ? 'draft' : 'submitted',
      deductible: 'not_selected'
    };
    await insert('finance_expenses', record, tx);
    if (input.reimbursement !== false) await insert('finance_reimbursements', {
      id: id(),
      expense_id: record.id,
      status: record.status
    }, tx);
    const admin = await alriza(tx);
    if (record.status === 'submitted') await notify(admin.user_id || admin.id, 'expense_submitted', 'Expense needs review', `${actor.name} submitted ${cur} ${record.amount}.`, '/admin/finance/reimbursements', `expense:${record.id}`, tx);
    await audit(actor, 'expense.submit', 'expense', record.id, null, record, 'Submitted for finance review', tx, record.project_id);
    return record;
  };
  return existingTransaction ? work(existingTransaction) : sequelize.transaction({ isolationLevel: 'READ COMMITTED' }, work);
}
async function submitExpense(actor, expenseId) {
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const row = await one('SELECT * FROM finance_expenses WHERE id=:id AND requester_id=:user FOR UPDATE', {
      id: expenseId,
      user: actor.id
    }, tx);
    if (!row) fail('Expense not found.', 404);
    if (row.status !== 'draft') fail('Only draft expenses can be submitted.');
    if (row.project_id) await projectAccess(actor, row.project_id, tx);
    text(row.external_reference, 'expense reference number', 180);
    await run("UPDATE finance_expenses SET status='submitted' WHERE id=:id", {
      id: row.id
    }, tx);
    await run("UPDATE finance_reimbursements SET status='submitted' WHERE expense_id=:id", {
      id: row.id
    }, tx);
    const admin = await alriza(tx);
    await notify(admin.id, 'expense_submitted', 'Expense needs review', `${actor.name} submitted ${row.currency} ${row.amount}.`, '/admin/finance/reimbursements', `expense:${row.id}`, tx);
    await audit(actor, 'expense.submit_draft', 'expense', row.id, row, {
      status: 'submitted'
    }, 'Owner submitted saved draft', tx, row.project_id);
    return {
      id: row.id
    };
  });
}
const expenseFundingGroups = {
  custom_software: ['project'],
  saas_software: ['solutions', 'subscription'],
  hybrid_software: ['hybrid']
};
async function reviewExpense(actor, expenseId, input) {
  C.financeActor(actor);
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const assignment = await one('SELECT project_id FROM finance_expenses WHERE id=:id', { id: expenseId }, tx);
    const planInput = input.status === 'approved' ? input.paymentPlan : null;
    const fundingSource = planInput?.fundingSource;
    const usesFundingSource = fundingSource !== undefined;
    const fundingGroups = Object.hasOwn(expenseFundingGroups, fundingSource) ? expenseFundingGroups[fundingSource] : null;
    const companyPool = fundingSource === 'zeroone_funds' ? 'reserve' : fundingSource === 'saas_monthly_income' ? 'saas_monthly' : null;
    if (usesFundingSource && !companyPool && !fundingGroups) fail('Choose a valid source of funds.');
    const charge = usesFundingSource ? (fundingGroups ? 'project' : companyPool) : planInput?.fundingPool;
    if (planInput && !usesFundingSource && !['project', 'reserve', 'monthly', 'zeroone_maintenance'].includes(charge)) fail('Choose where to charge the expense.');
    const solutionType = usesFundingSource || (planInput && charge !== 'project') ? undefined : input.solutionType;
    if (!usesFundingSource && (charge === 'project' || solutionType !== undefined) && !['project', 'solutions', 'subscription', 'hybrid', ...(planInput ? [] : ['zeroone_maintenance'])].includes(solutionType)) fail('Choose a project type or ZeroOne Maintenance.');
    const maintenance = charge === 'zeroone_maintenance' || solutionType === 'zeroone_maintenance';
    const targetId = (planInput && charge !== 'project') || maintenance ? null
      : (fundingGroups || solutionType !== undefined) ? text(input.projectId, 'project', 36) : assignment?.project_id;
    const projectIds = [...new Set([assignment?.project_id, targetId].filter(Boolean))].sort();
    for (const id of projectIds) await lockProject(id, tx);
    const row = await one('SELECT * FROM finance_expenses WHERE id=:id FOR UPDATE', {
      id: expenseId
    }, tx);
    if (!row) fail('Expense not found.', 404);
    if (!['submitted', 'under_review'].includes(row.status)) fail('This expense has already been decided. Record a separate correction.', 409);
    if (!['under_review', 'approved', 'rejected', 'cancelled'].includes(input.status)) fail('Choose a valid review decision.');
    if (row.project_id !== assignment?.project_id) fail('This expense assignment changed. Reopen the review and try again.', 409);
    const projectId = targetId || null;
    const reason = text(input.reason, maintenance ? 'maintenance purpose' : 'review reason');
    const groups = fundingGroups || [solutionType];
    const project = (fundingGroups || solutionType !== undefined) && projectId ? await require('./workflow-projects').project(projectId, tx) : null;
    if (project && (!project.active || !groups.includes(project.group) || project.currency !== row.currency)) {
      fail('Choose an active project of the selected type in the expense currency.');
    }
    const priorPlan = await one('SELECT arrangement FROM finance_expense_plans WHERE expense_id=:id FOR UPDATE', { id: row.id }, tx);
    if (input.status === 'approved' && priorPlan?.arrangement === 'pending') {
      if (!planInput) fail('Set the company payment plan before approval.');
      if (charge === 'project' && !usesFundingSource) {
        const receipts = await require('./workflow-projects').collections([project], tx);
        if (!receipts.some(receipt => receipt.projectId === project.id && receipt.currency === row.currency && cents(receipt.amount) > 0)) fail('Project expenses require at least one confirmed collected payment.');
      }
    }
    if (fundingGroups) {
      const { expenseFundingAvailable } = await require('./payout-balance').balance(project.id, tx);
      if (cents(row.amount) > cents(expenseFundingAvailable)) fail('The selected project has insufficient collected funds available before allocation to company funds. Refresh and choose another funding source.', 409);
    }
    const EX = require('./workflow-expenses');
    const paymentPlan = planInput && await EX.companyPlan(planInput, row.amount, D.day(row.expense_date), row.currency, tx);
    const classification = maintenance ? 'zeroone_maintenance' : project ? 'project' : paymentPlan ? 'company' : row.review_classification;
    if ((paymentPlan || projectId !== row.project_id || classification !== row.review_classification) &&
      await one(`SELECT id FROM finance_payments WHERE expense_id=:id
        UNION ALL SELECT id FROM finance_journals WHERE source_key=:source LIMIT 1`, { id: row.id, source: `EXP:${row.id}` }, tx)) {
      fail('This expense already has financial activity. Use a correction to change its assignment.', 409);
    }
    text(row.external_reference, 'expense reference number', 180);
    if (row.requester_id === actor.id && input.status === 'approved' && input.selfApproval !== true) fail('Self-approval requires explicit self-approval acknowledgment.');
    await run('UPDATE finance_expenses SET status=:status,approved_by=:actor,approved_at=NOW(3),self_approval=:self,reason=:reason,project_id=:projectId,review_classification=:classification WHERE id=:id', {
      id: expenseId,
      status: input.status,
      actor: actor.id,
      self: row.requester_id === actor.id,
      reason,
      projectId,
      classification
    }, tx);
    if (paymentPlan) await EX.saveReviewPlan(row, charge, paymentPlan, tx);
    else if (solutionType !== undefined) await run(`UPDATE finance_expense_plans
      SET funding_pool=CASE WHEN :isProject THEN 'project' WHEN funding_pool='monthly' THEN 'monthly' ELSE 'reserve' END,
      recoverable=0 WHERE expense_id=:id`, { id: row.id, isProject: Boolean(projectId) }, tx);
    await run('UPDATE finance_reimbursements SET status=:status WHERE expense_id=:id', {
      id: expenseId,
      status: input.status
    }, tx);
    if (input.status === 'approved') {
      const settings = await one('SELECT * FROM finance_settings WHERE id=1', {}, tx),
        mapping = json(settings.mappings),
        reimb = await one('SELECT id FROM finance_reimbursements WHERE expense_id=:id', {
          id: row.id
        }, tx);
      const debit = mapping[projectId ? 'project_expense' : 'operating_expense'],
        credit = mapping[reimb ? 'reimbursement_payout' : 'supplier_payout'];
      if (settings.reviewed && debit && credit) await journal(actor, {
        projectId,
        date: input.postingDate||D.day(row.expense_date),
        originalDate:D.day(row.expense_date),adjustmentReason:input.adjustmentReason,receiptId:row.receipt_id,
        currency: row.currency,
        reference: `EXP:${row.id}`,
        sourceKey: `EXP:${row.id}`,
        kind: 'general',
        description: reason,
        lines: [{
          account_code: debit,
          debit: row.amount,
          credit: 0
        }, {
          account_code: credit,
          debit: 0,
          credit: row.amount
        }],
        post: true
      }, tx);
    }
    await audit(actor, 'expense.review', 'expense', expenseId, row,
      { ...input, projectId, classification, ...(project ? { project: project.title, solutionType: project.group } : {}), reason },
      reason, tx, projectId || row.project_id);
    await notify(row.requester_id, 'expense_reviewed', `Expense ${input.status}`, reason, '/admin/my/reimbursements', `review:${expenseId}:${input.status}`, tx);
    return {
      id: expenseId
    };
  });
}
async function selectDeductible(actor, expenseId, input) {
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const row = await one('SELECT * FROM finance_expenses WHERE id=:id FOR UPDATE', {
      id: expenseId
    }, tx);
    if (!row) fail('Expense not found.', 404);
    if (row.status !== 'approved' || !row.project_id) fail('Only an approved project expense can be selected as deductible.');
    if (!['included', 'excluded', 'not_selected'].includes(input.status)) fail('Choose a valid deductible status.');
    await lockProject(row.project_id, tx);
    const reason = text(input.reason, 'deductible selection reason');
    await run('UPDATE finance_expenses SET deductible=:status,selected_by=:actor,selected_at=NOW(3) WHERE id=:id', {
      id: expenseId,
      status: input.status,
      actor: actor.id
    }, tx);
    await audit(actor, 'expense.deductible', 'expense', expenseId, row, input, reason, tx, row.project_id);
    return {
      id: expenseId
    };
  });
}
async function projectFigures(project, tx) {
  const expenses = await rows("SELECT * FROM finance_expenses WHERE project_id=:id AND status='approved'", {
    id: project.id
  }, tx);
  const paid = (await require('./workflow-projects').collections(await require('./workflow-projects').projects(tx), tx)).filter(r => r.projectId === project.id && !r.monthly && r.currency === project.currency);
  const revenue = await rows("WITH RECURSIVE recognition AS (SELECT j.id,r.recurring FROM finance_revenue r JOIN finance_journals j ON j.id=r.journal_id WHERE r.project_id=:id UNION ALL SELECT j.id,r.recurring FROM finance_journals j JOIN recognition r ON j.reverses_id=r.id) SELECT l.debit,l.credit FROM recognition r JOIN finance_journals j ON j.id=r.id AND j.status='posted' JOIN finance_journal_lines l ON l.journal_id=j.id JOIN finance_chart_accounts a ON a.code=l.account_code AND a.category='income' WHERE r.recurring=0", {
    id: project.id
  }, tx);
  return {
    expenses,
    approvedExpenses: money(sum(expenses)),
    deductible: money(sum(expenses.filter(e => e.deductible === 'included'))),
    collected: money(sum(paid)),
    recognized: money(revenue.reduce((a, l) => a + Math.round((Number(l.credit) - Number(l.debit)) * 100), 0))
  };
}
async function calculate(actor, projectId, input) {
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const project = await lockProject(projectId, tx);
    if (await one('SELECT distribution_id FROM finance_distribution_stages WHERE project_id=:id LIMIT 1', { id: projectId }, tx)) fail('Use the project milestone/setup payout workflow for this project; do not mix it with a second whole-project allocation.');
    if (!['project', 'hybrid'].includes(project.model)) fail('Project sharing is enabled only for Custom Development and Hybrid one-time revenue.');
    const basisKind = input.basisKind || 'collected';
    if (!['collected', 'recognized', 'contract_projection'].includes(basisKind)) fail('Choose an approved calculation basis.');
    const figures = await projectFigures(project, tx);
    const limit = basisKind === 'collected' ? figures.collected : basisKind === 'recognized' ? figures.recognized : project.contract_value;
    const basis = input.amount === '' || input.amount == null ? limit : input.amount;
    if (cents(basis) > cents(String(limit))) fail('The basis exceeds the available source amount.');
    const result = E.allocation(String(basis), figures.deductible, json(project.shares));
    const previous = await one('SELECT MAX(version) AS version FROM finance_distributions WHERE project_id=:id', {
      id: projectId
    }, tx);
    const people = await owners(tx);
    const assigned = await rows('SELECT user_id FROM project_assignments WHERE project_id=:id', {
      id: projectId
    }, tx);
    for (const person of people) if (result.percentages[person.owner_key] > 0 && !assigned.some(a => a.user_id === person.id)) fail('Assign each owner receiving a share to this project.');
    const snapshot = {
      ...result,
      owners: people.map(p => ({
        id: p.id,
        key: p.owner_key,
        name: p.name
      })),
      expenses: figures.expenses.filter(e => e.deductible === 'included').map(e => ({
        id: e.id,
        amount: e.amount,
        approvedBy: e.approved_by,
        selectedBy: e.selected_by
      })),
      documentHash: project.document_hash
    };
    const record = {
      id: id(),
      project_id: projectId,
      version: Number(previous.version || 0) + 1,
      basis_kind: basisKind,
      basis_amount: result.basis,
      deductible_amount: result.deductible,
      net_amount: result.net,
      snapshot: JSON.stringify(snapshot),
      status: basisKind === 'contract_projection' ? 'projected' : 'for_review',
      reason: text(input.reason, 'calculation reason')
    };
    await insert('finance_distributions', record, tx);
    await audit(actor, 'distribution.calculate', 'distribution', record.id, null, snapshot, record.reason, tx, projectId);
    return record;
  });
}
async function approveDistribution(actor, distributionId, input) {
  if (await one('SELECT distribution_id FROM finance_distribution_stages WHERE distribution_id=:id', { id: distributionId })) return require('./workflow-payouts').approve(actor, distributionId, input);
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const selected = await one('SELECT * FROM finance_distributions WHERE id=:id', {
      id: distributionId
    }, tx);
    if (!selected) fail('Calculation not found.', 404);
    const project = await lockProject(selected.project_id, tx);
    if (await one("SELECT s.distribution_id FROM finance_distribution_stages s JOIN finance_distributions d ON d.id=s.distribution_id WHERE s.project_id=:id AND d.status='approved' LIMIT 1", { id: project.id }, tx)) fail('This project uses milestone/setup allocations. Review its per-stage workflow instead of approving a second whole-project allocation.');
    const row = await one('SELECT * FROM finance_distributions WHERE id=:id FOR UPDATE', {
      id: distributionId
    }, tx);
    if (row.status === 'approved') return row;
    if (row.status !== 'for_review' || row.basis_kind === 'contract_projection') fail('Only an eligible calculation under review can be approved.');
    const snapshot = json(row.snapshot),
      current = await projectFigures(project, tx);
    const limit = row.basis_kind === 'collected' ? current.collected : current.recognized;
    if (cents(row.basis_amount) > cents(limit) || cents(row.deductible_amount) !== cents(current.deductible) || JSON.stringify(E.shares(json(project.shares))) !== JSON.stringify(E.shares(snapshot.percentages))) fail('The calculation is stale. Create a new version.', 409);
    const selectedExpenses = current.expenses.filter(e => e.deductible === 'included');
    if (JSON.stringify(selectedExpenses.map(e => e.id).sort()) !== JSON.stringify(snapshot.expenses.map(e => e.id).sort())) fail('Selected expenses changed. Recalculate.', 409);
    const prior = await one("SELECT * FROM finance_distributions d WHERE project_id=:project AND status='approved' AND NOT EXISTS(SELECT 1 FROM finance_distribution_stages s WHERE s.distribution_id=d.id) FOR UPDATE", {
      project: project.id
    }, tx);
    for (const person of snapshot.owners) {
      const [paid] = await rows("SELECT COALESCE(SUM(amount),0) AS amount FROM finance_effective_payments WHERE project_id=:project AND beneficiary_id=:user AND kind='earnings'", {
        project: project.id,
        user: person.id
      }, tx);
      if (cents(String(paid.amount)) > cents(snapshot.amounts[person.key])) fail('Prior payouts exceed this revised entitlement. Record and review an explicit adjustment first.');
    }
    if (prior) await run("UPDATE finance_distributions SET status='superseded' WHERE id=:id", {
      id: prior.id
    }, tx);
    const reason = text(input.reason, 'approval reason');
    await run("UPDATE finance_distributions SET status='approved',approved_by=:actor,approved_at=NOW(3),supersedes_id=:prior WHERE id=:id", {
      id: row.id,
      actor: actor.id,
      prior: prior?.id || null
    }, tx);
    await run("UPDATE finance_projects SET status='approved' WHERE id=:id", {
      id: project.id
    }, tx);
    const settings = await one('SELECT * FROM finance_settings WHERE id=1', {}, tx),
      mapping = json(settings.mappings);
    const ownerTotal = Object.entries(snapshot.amounts).filter(([key]) => key !== 'reserve').reduce((a, [, v]) => a + cents(v), 0);
    const previousTotal = prior ? Object.entries(json(prior.snapshot).amounts).filter(([key]) => key !== 'reserve').reduce((a, [, v]) => a + cents(v), 0) : 0;
    const delta = ownerTotal - previousTotal;
    if (settings.reviewed && mapping.owner_allocation_debit && mapping.owner_payout && delta !== 0 && (!prior || (await one("SELECT id FROM finance_journals WHERE source_key=:key AND status='posted'", {
      key: `DIST:${prior.id}`
    }, tx)))) await journal(actor, {
      projectId: project.id,
      date: new Date().toLocaleDateString('en-CA', {
        timeZone: 'Asia/Manila'
      }),
      currency: project.currency,
      reference: `DIST:${row.id}`,
      sourceKey: `DIST:${row.id}`,
      kind: 'general',
      description: reason,
      lines: delta > 0 ? [{
        account_code: mapping.owner_allocation_debit,
        debit: money(delta),
        credit: 0
      }, {
        account_code: mapping.owner_payout,
        debit: 0,
        credit: money(delta)
      }] : [{
        account_code: mapping.owner_payout,
        debit: money(-delta),
        credit: 0
      }, {
        account_code: mapping.owner_allocation_debit,
        debit: 0,
        credit: money(-delta)
      }],
      post: true
    }, tx);
    await audit(actor, 'distribution.approve', 'distribution', row.id, row, snapshot, reason, tx, project.id);
    for (const person of snapshot.owners) await notify(person.id, 'earnings_approved', 'Project earnings approved', `${project.title}: ${project.currency} ${snapshot.amounts[person.key]}`, '/admin/my/earnings', `distribution:${row.id}:${person.id}`, tx);
    return {
      id: row.id
    };
  });
}
async function accountBalance(accountId, tx) {
  const value = await one('SELECT COALESCE(SUM(amount),0) amount FROM finance_movements WHERE account_id=:id', {
    id: accountId
  }, tx);
  return String(value.amount);
}
async function account(actor, input) {
  const values = {
    id: id(),
    name: text(input.name, 'account name', 120),
    kind: input.kind,
    currency: currency(input.currency),
    bank_details: String(input.bankDetails || ''),
    ledger_code: text(input.ledgerCode, 'asset ledger account', 24)
  };
  if (!['cash', 'bank'].includes(values.kind)) fail('Choose Cash or Bank.');
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const chart = await one("SELECT code FROM finance_chart_accounts WHERE code=:code AND category='asset' AND is_active=1", {
      code: values.ledger_code
    }, tx);
    if (!chart) fail('Choose an active asset account.');
    await insert('finance_accounts', values, tx);
    await audit(actor, 'account.create', 'account', values.id, null, {
      ...values,
      bank_details: '[private]'
    }, 'Created cash/bank account', tx);
    return {
      id: values.id
    };
  });
}
async function journal(actor, input, tx) {
  C.financeActor(actor);
  const dates=await C.accountingDates(input.originalDate||input.date,input.date,input.adjustmentReason,tx);
  const lines = E.journalLines(input.lines);
  for (const line of lines) if (!(await one('SELECT code FROM finance_chart_accounts WHERE code=:code AND is_active=1', {
    code: line.account_code
  }, tx))) fail('Choose active ledger accounts.');
  const day = date(input.date),
    period = day.slice(0, 7);
  await run('INSERT IGNORE INTO finance_periods(period) VALUES (:period)', {
    period
  }, tx);
  const lock = await one('SELECT * FROM finance_periods WHERE period=:period FOR UPDATE', {
    period
  }, tx);
  if (lock.is_closed) fail('This accounting period is closed.', 409);
  const values = {
    id: id(),
    original_transaction_date:dates.originalDate,adjustment_reason:dates.adjustmentReason,
    reference: text(input.reference, 'journal reference', 180),
    entry_date: day,
    currency: currency(input.currency),
    kind: input.kind || 'general',
    description: text(input.description, 'journal description'),
    source_key: input.sourceKey ? text(input.sourceKey, 'source key', 180) : null,
    status: 'draft',
    reverses_id: input.reversesId || null,
    actor_id: actor.id,
    project_id: input.projectId || null
  };
  if (input.projectId) await projectAccess(actor, input.projectId, tx);
  if (!['general', 'cash_receipt', 'cash_disbursement', 'adjustment', 'opening'].includes(values.kind)) fail('Choose a valid journal type.');
  values.source_key=values.source_key||`JOURNAL:${values.id}`;
  await C.claimReference(values.reference,values.currency,values.source_key,actor,tx);
  await C.attach(actor,values.source_key,input.receiptId,tx);
  await insert('finance_journals', values, tx);
  for (const line of lines) await insert('finance_journal_lines', {
    journal_id: values.id,
    ...line
  }, tx);
  if (input.post === true) await postJournal(actor, values.id, tx);
  await audit(actor, 'journal.create', 'journal', values.id, null, {
    ...values,
    lines
  }, values.description, tx);
  return values;
}
async function postJournal(actor, journalId, tx) {
  C.financeActor(actor);
  const entry = await one('SELECT * FROM finance_journals WHERE id=:id FOR UPDATE', {
    id: journalId
  }, tx);
  if (!entry) fail('Journal not found.', 404);
  if (entry.status === 'posted') return entry;
  const settings = await one('SELECT * FROM finance_settings WHERE id=1', {}, tx);
  if (!settings.reviewed) fail('Review and configure Finance Settings before production posting.');
  await C.accountingDates(entry.original_transaction_date||entry.entry_date,entry.entry_date,entry.adjustment_reason,tx);
  actualDate(D.day(entry.entry_date));
  const period = D.day(entry.entry_date).slice(0, 7);
  await run('INSERT IGNORE INTO finance_periods(period) VALUES (:period)', {
    period
  }, tx);
  if ((await one('SELECT * FROM finance_periods WHERE period=:period FOR UPDATE', {
    period
  }, tx)).is_closed) fail('The accounting period is closed.', 409);
  await C.claimReference(entry.reference,entry.currency,entry.source_key||`JOURNAL:${entry.id}`,actor,tx);
  E.journalLines(await rows('SELECT * FROM finance_journal_lines WHERE journal_id=:id', {
    id: journalId
  }, tx));
  await run("UPDATE finance_journals SET status='posted',posted_by=:actor,posted_at=NOW(3) WHERE id=:id", {
    id: journalId,
    actor: actor.id
  }, tx);
  await audit(actor, 'journal.post', 'journal', journalId, entry, {
    status: 'posted'
  }, entry.description, tx);
  return {
    id: journalId
  };
}
async function autoJournal(actor, movement, contra, tx,posting={},settlement=null) {
  const settings = await one('SELECT * FROM finance_settings WHERE id=1', {}, tx);
  if (!settings.reviewed || !contra) return null;
  const account = await one('SELECT ledger_code FROM finance_accounts WHERE id=:id', {
    id: movement.account_id
  }, tx);
  if (!account?.ledger_code) return null;
  const value = Number(movement.amount);
  const amount = money(Math.abs(Math.round(value * 100)));
  const lines = value > 0 ? [{
    account_code: account.ledger_code,
    debit: amount,
    credit: 0
  }, {
    account_code: contra,
    debit: 0,
    credit: amount
  }] : [{
    account_code: contra,
    debit: amount,
    credit: 0
  }, {
    account_code: account.ledger_code,
    debit: 0,
    credit: amount
  }];
  if (settlement) {
    lines.push({ account_code: settlement.feeAccountCode, debit: settlement.processingFee, credit: 0 });
    lines[1].credit = money(cents(amount) + cents(settlement.processingFee));
  }
  return journal(actor, {
    date: posting.postingDate||D.day(movement.transaction_date),
    originalDate:D.day(movement.transaction_date),adjustmentReason:posting.adjustmentReason,
    currency: movement.currency,
    reference: movement.reference,
    sourceKey: movement.source_key,
    kind: movement.kind === 'opening' ? 'opening' : ['transfer', 'reserve_transfer'].includes(movement.kind) ? 'general' : value > 0 ? 'cash_receipt' : 'cash_disbursement',
    description: movement.description,
    projectId: movement.project_id,
    lines,
    post: true
  }, tx);
}
async function move(actor, values, tx, contra,posting={},settlement=null) {
  C.financeActor(actor);
  await C.accountingDates(values.transaction_date,posting.postingDate,posting.adjustmentReason,tx);
  await C.claimReference(values.reference,values.currency,values.source_key,actor,tx);
  await C.attach(actor,values.source_key,posting.receiptId,tx);
  const account = await one('SELECT * FROM finance_accounts WHERE id=:id FOR UPDATE', {
    id: values.account_id
  }, tx);
  if (!account?.is_active || account.currency !== values.currency) fail('Choose an active account in the same currency.');
  if (Number(values.amount) < 0 && cents(await accountBalance(account.id, tx)) < Math.round(-Number(values.amount) * 100)) fail('The selected account has insufficient recorded funds.');
  if (['project_collection', 'invoice_collection', 'verified_collection'].includes(values.kind)) await require('./corporate-banks').receiving(values.currency, values.account_id, tx, false, values.project_id);
  const movement = {
    id: id(),
    ...values,
    actor_id: actor.id
  };
  await insert('finance_movements', movement, tx);
  const posted = await autoJournal(actor, movement, contra, tx,posting,settlement);
  await audit(actor, 'cash.record', 'movement', movement.id, null, {...movement,accountingDate:posting.postingDate||movement.transaction_date,adjustmentReason:posting.adjustmentReason||null}, movement.description, tx, movement.project_id);
  return posted;
}
async function cashMovement(actor, input) {
  C.financeActor(actor);
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const kind = input.kind;
    if (!['receipt', 'disbursement', 'capital', 'advance', 'opening', 'transfer'].includes(kind)) fail('Choose a valid cash movement.');
    const amount = cents(input.amount);
    if (!amount) fail('Amount must be positive.');
    const key = requestKey(input.requestKey),
      source = `CASH:${key}`;
    const existing = await one('SELECT * FROM finance_movements WHERE source_key=:source', {
      source
    }, tx);
    if (existing) {
      if (existing.reference !== input.reference || Math.abs(Math.round(Number(existing.amount) * 100)) !== amount || existing.account_id !== input.accountId || existing.project_id !== (input.projectId || null) || existing.kind !== (input.reserveTransfer === true ? 'reserve_transfer' : kind) || existing.currency !== input.currency || D.day(existing.transaction_date) !== input.date) fail('Request key conflicts with an existing transaction.', 409);
      if (kind === 'transfer') {
        const incoming = await one('SELECT account_id FROM finance_movements WHERE source_key=:source', {
          source: source + ':IN'
        }, tx);
        if (incoming?.account_id !== input.destinationId) fail('Transfer destination conflicts with existing transaction.', 409);
      }
      return existing;
    }
    const reference = text(input.reference, 'transaction reference', 180),
      description = text(input.description, 'supporting description/reference');
    const cur = currency(input.currency),
      day = actualDate(input.date);
    if (input.projectId) await lockProject(input.projectId, tx);
    await C.accountingDates(day,input.postingDate,input.adjustmentReason,tx);
    if (!input.contraCode && kind !== 'transfer') fail('Select the reviewed counter-account classification.');
    if (input.contraCode && !(await one('SELECT code FROM finance_chart_accounts WHERE code=:code AND is_active=1', {
      code: input.contraCode
    }, tx))) fail('Choose an active counter-account.');
    const record = {
      account_id: input.accountId,
      project_id: input.projectId || null,
      amount: money(kind === 'disbursement' ? -amount : amount),
      currency: cur,
      transaction_date: day,
      kind,
      source_key: source,
      reference,
      description
    };
    if (input.reserveTransfer === true) {
      if (kind !== 'transfer' || !input.projectId) fail('A reserve transfer needs a project and two bank/cash accounts.');
      await lockProject(input.projectId, tx);
      const distribution = await one("SELECT snapshot FROM finance_distributions WHERE project_id=:id AND status='approved'", {
        id: input.projectId
      }, tx);
      if (!distribution) fail('Approve the reserve allocation first.');
      const transferred = await one("SELECT COALESCE(-SUM(amount),0) amount FROM finance_movements WHERE project_id=:id AND kind='reserve_transfer' AND amount<0", {
        id: input.projectId
      }, tx);
      if (amount + cents(String(transferred.amount)) > cents(json(distribution.snapshot).amounts.reserve)) fail('Transfer exceeds the untransferred approved reserve allocation.');
      record.kind = 'reserve_transfer';
    }
    if (kind === 'transfer') {
      if (input.accountId === input.destinationId) fail('Choose different transfer accounts.');
      const ids = [input.accountId, input.destinationId].sort();
      for (const account of ids) await one('SELECT id FROM finance_accounts WHERE id=:id FOR UPDATE', {
        id: account
      }, tx);
      const destination = await one('SELECT * FROM finance_accounts WHERE id=:id', {
        id: input.destinationId
      }, tx);
      const from = await one('SELECT * FROM finance_accounts WHERE id=:id', {
        id: input.accountId
      }, tx);
      if (!destination || !from || destination.currency !== cur || from.currency !== cur) fail('Transfers require accounts in the same currency.');
      await move(actor, {
        ...record,
        amount: money(-amount)
      }, tx, destination.ledger_code,input);
      await move(actor, {
        ...record,
        account_id: input.destinationId,
        amount: money(amount),
        source_key: source + ':IN'
      }, tx, null,input);
      return {
        id: key
      };
    }
    await move(actor, record, tx, input.contraCode,input);
    return {
      id: key
    };
  });
}
async function importCollection(actor, input) {
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const payment = await one('SELECT * FROM quotation_payments WHERE id=:id FOR UPDATE', {
      id: input.paymentId
    }, tx);
    if (!payment) fail('Verified source payment not found.', 404);
    const old = await one('SELECT * FROM finance_collection_links WHERE payment_id=:id', {
      id: payment.id
    }, tx);
    if (old) {
      if (old.account_id !== input.accountId) fail('This payment is already linked to another account.', 409);
      return old;
    }
    const project = await require('./workflow-projects').projectForQuotationId(payment.quotation_id, tx);
    const settings = await one('SELECT mappings FROM finance_settings WHERE id=1', {}, tx);
    const posted = await move(actor, {
      account_id: input.accountId,
      project_id: project?.id || null,
      amount: payment.amount,
      currency: payment.currency,
      transaction_date: actualDate(D.day(payment.payment_date)),
      kind: 'verified_collection',
      source_key: `QP:${payment.id}`,
      reference: payment.reference_number,
      description: 'Existing verified client payment — account allocation'
    }, tx, json(settings.mappings).client_receipt || null,input);
    await insert('finance_collection_links', {
      payment_id: payment.id,
      account_id: input.accountId,
      journal_id: posted?.id || null,
      imported_by: actor.id
    }, tx);
    return {
      id: payment.id
    };
  });
}
async function invoicePayment(actor, input, existingTransaction) {
  const work = async tx => {
    const {
      BillingStatement
    } = require('../models');
    const bill = await BillingStatement.findByPk(input.billingId, {
      transaction: tx,
      lock: tx.LOCK.UPDATE,
      logging: false
    });
    if (!bill) fail('Billing statement not found.', 404);
    const key = requestKey(input.requestKey);
    const previous = await one('SELECT * FROM finance_invoice_payments WHERE request_key=:key', {
      key
    }, tx);
    if (previous) {
      if (previous.billing_id !== bill.id || cents(previous.amount) !== cents(input.amount) || previous.account_id !== input.accountId || previous.reference !== input.reference || D.day(previous.payment_date) !== input.date) fail('Payment key conflicts with existing details.', 409);
      return previous;
    }
    const paid = await one('SELECT COALESCE(SUM(amount),0) amount FROM finance_invoice_payments WHERE billing_id=:id', {
      id: bill.id
    }, tx);
    E.remaining(String(bill.document.amountDue ?? bill.document.total), String(paid.amount), input.amount);
    const confirmation = bill.paidAt ? await require('../utils/billing-finance').confirmBillingCollection(bill, tx) : null;
    const processingFee = cents(bill.paymentDetails?.processingFee || 0);
    if (processingFee && (!confirmation || cents(input.amount) !== cents(String(bill.document.amountDue ?? bill.document.total)) - cents(String(paid.amount)))) fail('Allocate the full remaining client payment so the processing fee is recorded once.');
    const record = {
      id: id(),
      billing_id: bill.id,
      confirmation_id: confirmation?.id || null,
      account_id: input.accountId,
      amount: money(cents(input.amount)),
      currency: bill.document.currency,
      payment_date: actualDate(input.date),
      reference: text(input.reference, 'payment reference', 180),
      request_key: key,
      actor_id: actor.id
    };
    const project = await one('SELECT p.id FROM finance_bill_project_links l JOIN finance_projects p ON p.id=l.project_id WHERE l.billing_id=:bill', { bill: bill.id }, tx) || await require('./workflow-projects').projectForQuotationId(bill.quotationId, tx) || (await require('./workflow-payments').billProject(bill, tx))?.project;
    const settings = await one('SELECT mappings FROM finance_settings WHERE id=1', {}, tx);
    const mappings = json(settings.mappings);
    const feeAccountCode = input.feeAccountCode || mappings.processing_fee;
    if (processingFee) {
      const policy = await one('SELECT reviewed FROM finance_settings WHERE id=1', {}, tx);
      const account = await one('SELECT ledger_code FROM finance_accounts WHERE id=:id', { id: record.account_id }, tx);
      if (!policy.reviewed || !mappings.client_receipt || !account?.ledger_code) fail('Review Finance Settings and configure the receiving account ledger and client receipts mapping before allocating a payment with fees.');
      if (!(await one("SELECT code FROM finance_chart_accounts WHERE code=:code AND category='expense' AND is_active=1", { code: feeAccountCode || '' }, tx))) fail('Choose an active processing fee expense account.');
    }
    await move(actor, {
      account_id: record.account_id,
      project_id: project?.id || null,
      amount: money(cents(record.amount) - processingFee),
      currency: record.currency,
      transaction_date: record.payment_date,
      kind: 'invoice_collection',
      source_key: `INVOICE:${record.id}`,
      reference: record.reference,
      description: processingFee ? `Client payment less ${bill.paymentDetails.feeProvider} processing fee of ${money(processingFee)}` : 'Verified recurring/manual statement collection'
    }, tx, mappings.client_receipt || null, input, processingFee ? { processingFee: money(processingFee), feeAccountCode } : null);
    await insert('finance_invoice_payments', record, tx);
    return record;
  };
  return existingTransaction ? work(existingTransaction) : sequelize.transaction({ isolationLevel: 'READ COMMITTED' }, work);
}
async function recognizeRevenue(actor, input) {
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const project = await lockProject(input.projectId, tx);
    const settings = await one('SELECT * FROM finance_settings WHERE id=1', {}, tx),
      mappings = json(settings.mappings);
    if (!settings.reviewed || !mappings.revenue_debit) fail('Review recognition policy and revenue debit mapping in Finance Settings first.');
    const amount = cents(input.amount);
    if (!amount) fail('Revenue amount must be positive.');
    const credit = mappings[project.model === 'hybrid' && input.recurring ? 'maintenance_revenue' : ['subscription', 'pos', 'sync_court'].includes(project.model) && input.recurring ? 'subscription_revenue' : 'development_revenue'];
    if (!credit) fail('Configure the applicable revenue account mapping.');
    const record = {
      id: id(),
      project_id: project.id,
      amount: money(amount),
      currency: project.currency,
      recognized_on: date(input.date),
      reference: text(input.reference, 'recognition reference', 180),
      description: text(input.description, 'recognition basis/evidence'),
      actor_id: actor.id,
      recurring: input.recurring === true
    };
    const entry = await journal(actor, {
      projectId: project.id,
      date: input.postingDate||record.recognized_on,originalDate:record.recognized_on,adjustmentReason:input.adjustmentReason,receiptId:input.receiptId,
      currency: project.currency,
      reference: record.reference,
      sourceKey: `REV:${record.id}`,
      kind: 'general',
      description: record.description,
      lines: [{
        account_code: mappings.revenue_debit,
        debit: record.amount,
        credit: 0
      }, {
        account_code: credit,
        debit: 0,
        credit: record.amount
      }],
      post: true
    }, tx);
    await insert('finance_revenue', {
      ...record,
      journal_id: entry.id
    }, tx);
    return record;
  });
}
async function pay(actor, input, existingTransaction) {
  const work = async tx => {
    const key = requestKey(input.requestKey);
    const prior = await one('SELECT * FROM finance_effective_payments WHERE request_key=:key', {
      key
    }, tx);
    if (prior) {
      if (prior.reference !== input.reference || cents(prior.amount) !== cents(input.amount) || prior.kind !== input.kind || (input.distributionId && prior.distribution_id !== input.distributionId) || prior.account_id !== input.accountId || input.ownerId && prior.beneficiary_id !== Number(input.ownerId) || input.expenseId && prior.expense_id !== input.expenseId || D.day(prior.payment_date) !== input.date) fail('Payment key conflicts with existing payment details.', 409);
      return prior;
    }
    const kind = input.kind;
    if (!['earnings', 'reimbursement', 'supplier'].includes(kind)) fail('Choose earnings, reimbursement or supplier payment.');
    let projectId = null,
      distributionId = null,
      expenseId = null,
      beneficiary = null,
      contra = null,
      expenseDescription = null;
    const settings = await one('SELECT mappings FROM finance_settings WHERE id=1', {}, tx),
      mappings = json(settings.mappings);
    if (kind === 'earnings') {
      const distribution = await one('SELECT * FROM finance_distributions WHERE id=:id', {
        id: input.distributionId
      }, tx);
      if (!distribution) fail('Approved distribution not found.', 404);
      await lockProject(distribution.project_id, tx);
      const stage = await one('SELECT distribution_id FROM finance_distribution_stages WHERE distribution_id=:id', { id: distribution.id }, tx);
      const current = await one(stage ? "SELECT * FROM finance_distributions WHERE id=:id AND status='approved' FOR UPDATE" : "SELECT * FROM finance_distributions d WHERE project_id=:id AND status='approved' AND NOT EXISTS(SELECT 1 FROM finance_distribution_stages s WHERE s.distribution_id=d.id) FOR UPDATE", {
        id: stage ? distribution.id : distribution.project_id
      }, tx);
      if (!current || current.id !== distribution.id) fail('Select the current approved distribution.');
      const snapshot = json(current.snapshot),
        owner = snapshot.owners.find(o => o.id === Number(input.ownerId));
      if (!owner) fail('Choose an owner from the approved calculation.');
      const paid = await one(stage ? "SELECT COALESCE(SUM(amount),0) amount FROM finance_effective_payments WHERE distribution_id=:project AND beneficiary_id=:user AND kind='earnings'" : "SELECT COALESCE(SUM(amount),0) amount FROM finance_effective_payments pay WHERE project_id=:project AND beneficiary_id=:user AND kind='earnings' AND NOT EXISTS(SELECT 1 FROM finance_distribution_stages s WHERE s.distribution_id=pay.distribution_id)", {
        project: stage ? current.id : current.project_id,
        user: owner.id
      }, tx);
      E.remaining(snapshot.amounts[owner.key], String(paid.amount), input.amount);
      if (stage) {
        const budget = await require('./payout-balance').balance(current.project_id, tx);
        if (cents(input.amount) > cents(budget.availableForPayment)) fail('Payout exceeds the project funds actually collected after approved expenses and previous payouts.', 409);
      }
      projectId = current.project_id;
      distributionId = current.id;
      beneficiary = owner.id;
      contra = (await one("SELECT id FROM finance_journals WHERE source_key=:key AND status='posted'", {
        key: `DIST:${current.id}`
      }, tx)) ? mappings.owner_payout || null : null;
    } else {
      const expense = await one('SELECT * FROM finance_expenses WHERE id=:id FOR UPDATE', {
        id: input.expenseId
      }, tx);
      if (!expense || expense.status !== 'approved') fail('Choose an approved expense.');
      expenseDescription = `${expense.project_id ? 'Project expense' : 'General company expense'} — ${expense.category}: ${expense.description}`.slice(0, 2000);
      const plan = await one('SELECT planned_account_id FROM finance_expense_plans WHERE expense_id=:id', { id: expense.id }, tx);
      if (plan?.planned_account_id && !await one("SELECT id FROM finance_accounts WHERE id=:id AND kind='bank' AND currency=:currency AND is_active=1", { id: input.accountId, currency: expense.currency }, tx)) fail('Choose the actual paying bank account in the expense currency.');
      const request = await one('SELECT * FROM finance_reimbursements WHERE expense_id=:id', {
        id: expense.id
      }, tx);
      if (kind === 'reimbursement' !== Boolean(request)) fail('Use reimbursement payment for reimbursable expenses and supplier payment for company payables.');
      const paid = await one('SELECT COALESCE(SUM(amount),0) amount FROM finance_effective_payments WHERE expense_id=:id', {
        id: expense.id
      }, tx);
      E.remaining(String(expense.amount), String(paid.amount), input.amount);
      projectId = expense.project_id;
      expenseId = expense.id;
      beneficiary = request ? expense.requester_id : null;
      contra = (await one("SELECT id FROM finance_journals WHERE source_key=:key AND status='posted'", {
        key: `EXP:${expense.id}`
      }, tx)) ? mappings[kind === 'reimbursement' ? 'reimbursement_payout' : 'supplier_payout'] || null : null;
    }
    const cur = kind === 'earnings' ? (await one('SELECT currency FROM finance_projects WHERE id=:id', {
      id: projectId
    }, tx)).currency : (await one('SELECT currency FROM finance_expenses WHERE id=:id', {
      id: expenseId
    }, tx)).currency;
    const record = {
      id: id(),
      kind,
      project_id: projectId,
      distribution_id: distributionId,
      expense_id: expenseId,
      beneficiary_id: beneficiary,
      account_id: input.accountId,
      amount: money(cents(input.amount)),
      currency: cur,
      payment_date: actualDate(input.date),
      reference: text(input.reference, 'payment reference', 180),
      request_key: key,
      actor_id: actor.id
    };
    const entry = await move(actor, {
      account_id: record.account_id,
      project_id: projectId,
      amount: money(-cents(record.amount)),
      currency: cur,
      transaction_date: record.payment_date,
      kind,
      source_key: `PAY:${record.id}`,
      reference: record.reference,
      description: expenseDescription || `Actual ${kind} payment`
    }, tx, contra,input);
    await insert('finance_payments', {
      ...record,
      journal_id: entry?.id || null
    }, tx);
    if (kind === 'earnings') {
      const current = await rows("SELECT snapshot FROM finance_distributions WHERE project_id=:id AND status='approved'", {
          id: projectId
        }, tx),
        total = current.reduce((n, row) => n + Object.entries(json(row.snapshot).amounts).filter(([key]) => key !== 'reserve').reduce((a, [, v]) => a + cents(v), 0), 0),
        paid = await one("SELECT COALESCE(SUM(amount),0) amount FROM finance_effective_payments WHERE project_id=:id AND kind='earnings'", {
          id: projectId
        }, tx);
      await run("UPDATE finance_projects SET status=:status WHERE id=:id AND status<>'closed'", {
        id: projectId,
        status: cents(String(paid.amount)) >= total ? 'fully_distributed' : 'partially_distributed'
      }, tx);
    }
    if (expenseId) {
      const expense = await one('SELECT amount FROM finance_expenses WHERE id=:id', {
          id: expenseId
        }, tx),
        paid = await one('SELECT SUM(amount) amount FROM finance_effective_payments WHERE expense_id=:id', {
          id: expenseId
        }, tx);
      await run('UPDATE finance_reimbursements SET status=:status WHERE expense_id=:id', {
        id: expenseId,
        status: cents(String(paid.amount)) >= cents(expense.amount) ? 'paid' : 'partially_paid'
      }, tx);
    }
    if (beneficiary) await notify(beneficiary, 'payment_recorded', `${kind === 'earnings' ? 'Earnings' : 'Reimbursement'} payment recorded`, `${cur} ${record.amount} — ${record.reference}`, '/admin/my/history', `payment:${record.id}`, tx);
    await audit(actor, 'payment.record', 'payment', record.id, null, record, 'Actual payment recorded separately from approval', tx, projectId);
    return record;
  };
  return existingTransaction ? work(existingTransaction) : sequelize.transaction({ isolationLevel: 'READ COMMITTED' }, work);
}
async function reserve(actor, input) {
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const project = await lockProject(input.projectId, tx),
      distribution = await one("SELECT * FROM finance_distributions WHERE project_id=:id AND status='approved'", {
        id: project.id
      }, tx);
    if (!distribution) fail('Approve a distribution first.');
    if (!['earmark', 'release'].includes(input.kind)) fail('Choose earmark or release. Actual transfers must use Cash & Bank Accounts.');
    const moves = await rows('SELECT * FROM finance_reserve_movements WHERE project_id=:id', {
      id: project.id
    }, tx);
    const earmarked = sum(moves.filter(m => m.kind === 'earmark')) - sum(moves.filter(m => m.kind === 'release'));
    const amount = cents(input.amount);
    if (amount <= 0 || amount > (input.kind === 'release' ? earmarked : cents(json(distribution.snapshot).amounts.reserve) - earmarked)) fail('Reserve movement exceeds the available allocation.');
    const record = {
      id: id(),
      project_id: project.id,
      kind: input.kind,
      amount: money(amount),
      reason: text(input.reason, 'reserve purpose'),
      actor_id: actor.id
    };
    await insert('finance_reserve_movements', record, tx);
    await audit(actor, 'reserve.' + input.kind, 'reserve', record.id, null, record, record.reason, tx, project.id);
    return record;
  });
}
async function saveSettings(actor, input) {
  const result = await sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const before = await one('SELECT * FROM finance_settings WHERE id=1 FOR UPDATE', {}, tx);
    const basis = text(input.recognitionBasis, 'recognition policy', 32),
      owner = text(input.ownerTreatment, 'reviewed owner compensation treatment', 120),
      reserve = text(input.reserveTreatment, 'reviewed reserve treatment', 120);
    if (!['cash', 'accrual', 'manual_review'].includes(basis)) fail('Choose cash, accrual, or manual review.');
    const mappings = input.mappings || {};
    if (!mappings || typeof mappings !== 'object' || Array.isArray(mappings)) fail('Enter account mappings.');
    for (const [key, code] of Object.entries(mappings)) {
      if (!/^[a-z_]{1,60}$/.test(key) || !(await one('SELECT code FROM finance_chart_accounts WHERE code=:code AND is_active=1', {
        code
      }, tx))) fail('Choose valid ledger mapping accounts.');
    }
    await run('UPDATE finance_settings SET recognition_basis=:basis,owner_treatment=:owner,reserve_treatment=:reserve,mappings=:mappings,reviewed=:reviewed,version=version+1,updated_by=:actor,updated_at=NOW(3) WHERE id=1', {
      basis,
      owner,
      reserve,
      mappings: JSON.stringify(mappings),
      reviewed: input.reviewed === true,
      actor: actor.id
    }, tx);
    await audit(actor, 'settings.review', 'settings', '1', before, input, text(input.reason, 'review reason'), tx);
    return {
      version: before.version + 1
    };
  });
  if (input.reviewed === true) result.accountingSync = await syncPendingAccounting(actor);
  return result;
}
async function chartAccount(actor, input) {
  const code = text(input.code, 'account code', 24),
    name = text(input.name, 'account name', 120);
  if (!['asset', 'liability', 'equity', 'income', 'expense'].includes(input.category)) fail('Choose a valid account category.');
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    await insert('finance_chart_accounts', {
      code,
      name,
      category: input.category,
      cash_flow: input.cashFlow || null
    }, tx);
    await audit(actor, 'chart.create', 'account', code, null, input, 'Added chart account', tx);
    return {
      code
    };
  });
}
async function updateChart(actor, code, input) {
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const before = await one('SELECT * FROM finance_chart_accounts WHERE code=:code FOR UPDATE', {
      code
    }, tx);
    if (!before) fail('Account not found.', 404);
    if (!['operating', 'investing', 'financing'].includes(input.cashFlow)) fail('Choose a cash-flow classification.');
    await run('UPDATE finance_chart_accounts SET cash_flow=:flow WHERE code=:code', {
      code,
      flow: input.cashFlow
    }, tx);
    await audit(actor, 'chart.classify', 'account', code, before, input, text(input.reason, 'classification review reason'), tx);
    return {
      code
    };
  });
}
async function reverseJournal(actor, journalId, input) {
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const original = await one("SELECT * FROM finance_journals WHERE id=:id AND status='posted' FOR UPDATE", {
      id: journalId
    }, tx);
    if (!original) fail('Choose a posted entry.');
    const lines = await rows('SELECT * FROM finance_journal_lines WHERE journal_id=:id', {
      id: journalId
    }, tx);
    return journal(actor, {
      date: input.date,
      reference: input.reference,
      currency: original.currency,
      projectId: original.project_id,
      kind: 'adjustment',
      description: text(input.reason, 'reversal reason'),
      reversesId: original.id,
      lines: lines.map(l => ({
        account_code: l.account_code,
        debit: l.credit,
        credit: l.debit
      })),
      post: true
    }, tx);
  });
}
async function period(actor, input) {
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const key = String(input.period || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) fail('Choose a valid accounting month.');
    await run('INSERT IGNORE INTO finance_periods(period) VALUES (:period)', {
      period: key
    }, tx);
    const before = await one('SELECT * FROM finance_periods WHERE period=:period FOR UPDATE', {
      period: key
    }, tx);
    if (input.close !== true) fail('Closed periods are not reopened automatically. Use a reviewed adjustment in an open period.');
    if (await one("SELECT id FROM finance_journals WHERE status='draft' AND DATE_FORMAT(entry_date,'%Y-%m')=:period LIMIT 1", {
      period: key
    }, tx)) fail('Resolve draft journals before closing the period.');
    await run('UPDATE finance_periods SET is_closed=1,closed_by=:actor,closed_at=NOW(3) WHERE period=:period', {
      actor: actor.id,
      period: key
    }, tx);
    await audit(actor, 'period.close', 'period', key, before, {
      closed: true
    }, text(input.reason, 'close reason'), tx);
    return {
      period: key
    };
  });
}
async function reconcile(actor, input) {
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const account = await one('SELECT * FROM finance_accounts WHERE id=:id FOR UPDATE', {
      id: input.accountId
    }, tx);
    if (!account) fail('Account not found.');
    const day = actualDate(input.date);
    const moves = await rows('SELECT * FROM finance_movements WHERE account_id=:id AND transaction_date<=:date', {
      id: account.id,
      date: day
    }, tx);
    const signedTotal = moves.reduce((a, b) => a + Math.round(Number(b.amount) * 100), 0);
    if (signedTotal !== cents(input.statementBalance)) fail('Statement and book balances differ. Record an authorized adjusting transaction first.');
    const matched = Array.isArray(input.matchedIds) ? input.matchedIds : [];
    if (matched.some(i => !moves.some(m => m.id === i))) fail('Choose movements from the selected account and period.');
    const record = {
      id: id(),
      account_id: account.id,
      through_date: day,
      statement_balance: money(signedTotal),
      book_balance: money(signedTotal),
      reference: text(input.reference, 'statement reference', 180),
      matched_ids: JSON.stringify(matched),
      actor_id: actor.id
    };
    await insert('finance_reconciliations', record, tx);
    await audit(actor, 'account.reconcile', 'reconciliation', record.id, null, record, 'Statement balance reconciled', tx);
    return record;
  });
}
async function postSource(actor, input) {
  C.financeActor(actor);
  return sequelize.transaction({
    isolationLevel: 'READ COMMITTED'
  }, async tx => {
    const source = text(input.sourceKey, 'source key', 180),
      settings = await one('SELECT * FROM finance_settings WHERE id=1', {}, tx),
      mapping = json(settings.mappings);
    if (!settings.reviewed) fail('Review Finance Settings before source posting.');
    const previous = await one('SELECT * FROM finance_journals WHERE source_key=:source FOR UPDATE', {
      source
    }, tx);
    if (previous) {
      if (previous.status !== 'posted') return postJournal(actor, previous.id, tx);
      return previous;
    }
    const postingDate = input.date ? actualDate(input.date) : null,
      description = text(input.reason, 'posting review reason');
    const movement = await one('SELECT * FROM finance_movements WHERE source_key=:source FOR UPDATE', {
      source
    }, tx);
    if (movement) {
      let contra = input.contraCode || null;
      if (['transfer', 'reserve_transfer'].includes(movement.kind)) {
        const destination = await one('SELECT a.ledger_code FROM finance_movements m JOIN finance_accounts a ON a.id=m.account_id WHERE m.source_key=:key', {
          key: source + ':IN'
        }, tx);
        contra = destination?.ledger_code;
      }
      if (['verified_collection', 'invoice_collection', 'project_collection'].includes(movement.kind)) contra = mapping.client_receipt;else if (movement.kind === 'earnings' || movement.kind === 'reimbursement' || movement.kind === 'supplier') {
        const payment = await one('SELECT * FROM finance_effective_payments WHERE id=:id', {
            id: source.slice(4)
          }, tx),
          key = payment.kind === 'earnings' ? `DIST:${payment.distribution_id}` : `EXP:${payment.expense_id}`;
        if (!(await one("SELECT id FROM finance_journals WHERE source_key=:key AND status='posted'", {
          key
        }, tx))) fail('Post the underlying approval accounting before this payment.');
        contra = mapping[payment.kind === 'earnings' ? 'owner_payout' : payment.kind === 'reimbursement' ? 'reimbursement_payout' : 'supplier_payout'];
      }
      if (!contra) fail('Select or configure the reviewed counter-account for this source.');
      await C.attach(actor,source,input.receiptId,tx);
      let settlement = null;
      if (source.startsWith('PROJECT-RECEIPT:')) {
        const receipt = await one('SELECT processing_fee FROM finance_project_receipts WHERE id=:id', { id: source.slice(16) }, tx);
        if (Number(receipt?.processing_fee) > 0) settlement = { processingFee: receipt.processing_fee, feeAccountCode: mapping.processing_fee };
      }
      if (source.startsWith('INVOICE:')) {
        const payment = await one('SELECT billing_id FROM finance_invoice_payments WHERE id=:id', { id: source.slice(8) }, tx);
        const bill = payment && await require('../models').BillingStatement.findByPk(payment.billing_id, { transaction: tx, logging: false });
        if (Number(bill?.paymentDetails?.processingFee) > 0) settlement = { processingFee: bill.paymentDetails.processingFee, feeAccountCode: mapping.processing_fee };
      }
      return autoJournal(actor, {
        ...movement,
        description
      }, contra, tx,{postingDate,adjustmentReason:input.adjustmentReason},settlement);
    }
    if (source.startsWith('EXP:')) {
      const expense = await one("SELECT * FROM finance_expenses WHERE id=:id AND status='approved' FOR UPDATE", {
        id: source.slice(4)
      }, tx);
      if (!expense) fail('Approved expense source not found.', 404);
      const reimb = await one('SELECT id FROM finance_reimbursements WHERE expense_id=:id', {
          id: expense.id
        }, tx),
        debit = mapping[expense.project_id ? 'project_expense' : 'operating_expense'],
        credit = mapping[reimb ? 'reimbursement_payout' : 'supplier_payout'];
      if (!debit || !credit) fail('Configure expense and payable mappings first.');
      return journal(actor, {
        projectId: expense.project_id,
        date: postingDate||D.day(expense.expense_date),originalDate:D.day(expense.expense_date),adjustmentReason:input.adjustmentReason,receiptId:input.receiptId||expense.receipt_id,
        currency: expense.currency,
        reference: source,
        sourceKey: source,
        kind: 'general',
        description,
        lines: [{
          account_code: debit,
          debit: expense.amount,
          credit: 0
        }, {
          account_code: credit,
          debit: 0,
          credit: expense.amount
        }],
        post: true
      }, tx);
    }
    if (source.startsWith('DIST:')) {
      const distribution = await one("SELECT * FROM finance_distributions WHERE id=:id AND status IN ('approved','superseded')", {
        id: source.slice(5)
      }, tx);
      if (!distribution) fail('Approved allocation source not found.', 404);
      const project = await lockProject(distribution.project_id, tx);
      const prior = distribution.supersedes_id ? await one('SELECT * FROM finance_distributions WHERE id=:id', {
        id: distribution.supersedes_id
      }, tx) : null;
      if (prior && !(await one("SELECT id FROM finance_journals WHERE source_key=:key AND status='posted'", {
        key: `DIST:${prior.id}`
      }, tx))) fail('Post the preceding approved allocation version first.');
      const total = d => d ? Object.entries(json(d.snapshot).amounts).filter(([key]) => key !== 'reserve').reduce((a, [, v]) => a + cents(v), 0) : 0,
        delta = total(distribution) - total(prior);
      const noChangeLines = !delta && total(prior) > 0 ? [{
        account_code: mapping.owner_payout,
        debit: money(total(prior)),
        credit: 0
      }, {
        account_code: mapping.owner_allocation_debit,
        debit: 0,
        credit: money(total(prior))
      }, {
        account_code: mapping.owner_allocation_debit,
        debit: money(total(distribution)),
        credit: 0
      }, {
        account_code: mapping.owner_payout,
        debit: 0,
        credit: money(total(distribution))
      }] : null;
      if (!delta && !noChangeLines) fail('A zero allocation has no payable accounting to post.');
      if (!mapping.owner_allocation_debit || !mapping.owner_payout) fail('Configure reviewed owner allocation and payable mappings.');
      return journal(actor, {
        projectId: project.id,
        date: postingDate||new Date(distribution.approved_at).toLocaleDateString('en-CA',{timeZone:'Asia/Manila'}),originalDate:new Date(distribution.approved_at).toLocaleDateString('en-CA',{timeZone:'Asia/Manila'}),adjustmentReason:input.adjustmentReason,receiptId:input.receiptId,
        currency: project.currency,
        reference: source,
        sourceKey: source,
        kind: 'general',
        description,
        lines: noChangeLines || (delta > 0 ? [{
          account_code: mapping.owner_allocation_debit,
          debit: money(delta),
          credit: 0
        }, {
          account_code: mapping.owner_payout,
          debit: 0,
          credit: money(delta)
        }] : [{
          account_code: mapping.owner_payout,
          debit: money(-delta),
          credit: 0
        }, {
          account_code: mapping.owner_allocation_debit,
          debit: 0,
          credit: money(-delta)
        }]),
        post: true
      }, tx);
    }
    fail('Accounting source not found.', 404);
  });
}
// Post existing sources once; this creates journals, never another cash movement.
async function syncPendingAccounting(actor) {
 C.financeActor(actor);
 const settings = await one('SELECT reviewed FROM finance_settings WHERE id=1');
 if (!settings.reviewed) return { posted: 0, pending: [] };
 const sources = await rows(`SELECT CONCAT('EXP:',id) source_key FROM finance_expenses WHERE status='approved'
   UNION ALL SELECT CONCAT('DIST:',id) FROM finance_distributions WHERE status IN ('approved','superseded')
   UNION ALL SELECT source_key FROM finance_movements WHERE source_key NOT LIKE '%:IN' ORDER BY source_key`);
 // Approvals must precede payments; receipts can be posted independently.
 sources.sort((a,b) => (a.source_key.startsWith('PAY:') ? 1 : 0) - (b.source_key.startsWith('PAY:') ? 1 : 0));
 let posted = 0; const pending = [];
 for (const source of sources) {
  if (await one("SELECT id FROM finance_journals WHERE source_key=:source AND status='posted'", { source: source.source_key })) continue;
  try {
   const result = await postSource(actor, { sourceKey: source.source_key, reason: 'Automatic synchronization of the existing source using reviewed Finance Settings.' });
   if (result) posted++;
  } catch (error) {
   if (!error.status && !error.statusCode) throw error;
   pending.push({ sourceKey: source.source_key, reason: error.message });
  }
 }
 return { posted, pending };
}
module.exports = {
  recordMovement: move,
  syncPendingAccounting,
  submitExpense,
  postSource,
  insert,
  owners,
  createProject,
  updateProject,
  expense,
  reviewExpense,
  selectDeductible,
  projectFigures,
  calculate,
  approveDistribution,
  account,
  accountBalance,
  cashMovement,
  importCollection,
  invoicePayment,
  recognizeRevenue,
  pay,
  reserve,
  journal,
  postJournal,
  reverseJournal,
  period,
  saveSettings,
  chartAccount,
  updateChart,
  reconcile,
  sum
};
