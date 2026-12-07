const assert = require('node:assert/strict');
module.exports = async ({ D, S, actors, api, today, contractFile }) => {
  const { Client, Quotation, BillingStatement } = require('../models');
  const W = require('./workflow'), WP = require('./workflow-projects'), PAY = require('./workflow-payments'), EX = require('./workflow-expenses'), AL = require('./workflow-payouts');
  const actor = actors.alriza, year = Number(today.slice(0, 4)) - 1, date = `${year}-01-15`, live = `${year}-02-01`;
  const { monthlyCycle } = require('./workflow-cycle');
  assert.deepEqual(monthlyCycle('2025-01-31', '2025-01'), { from: '2025-01-31', to: '2025-02-27' });
  assert.deepEqual(monthlyCycle('2025-01-31', '2025-02'), { from: '2025-02-28', to: '2025-03-30' });
  assert.deepEqual(monthlyCycle('2024-01-31', '2024-02'), { from: '2024-02-29', to: '2024-03-30' });
  const savedSettings = await D.one('SELECT * FROM finance_settings WHERE id=1');
  await S.saveSettings(actor, { recognitionBasis: 'manual_review', ownerTreatment: 'Fixture allocations', reserveTreatment: 'Fixture company reserve', reviewed: true, reason: 'Isolated workflow fixture policy', mappings: { client_receipt: '2300', project_expense: '5000', operating_expense: '5100', owner_allocation_debit: '3100', owner_payout: '2200', reimbursement_payout: '2100', supplier_payout: '2000', processing_fee: '5100', development_revenue: '4000', subscription_revenue: '4100', maintenance_revenue: '4200', revenue_debit: '2300' } });
  const account = await S.account(actor, { name: 'Workflow fixture bank', kind: 'bank', currency: 'PHP', ledgerCode: '1010' });
  await require('./corporate-banks').configure(actor, 'PHP', account.id);
  const fileId = D.id(), pdf = await require('pdf-lib').PDFDocument.create(); pdf.addPage().drawText('Workflow expense supporting evidence'); const bytes = Buffer.from(await pdf.save());
  await D.run('INSERT INTO finance_files (id,owner_id,name,mime,sha256,data) VALUES (:id,:owner,:name,:mime,:hash,:data)', { id: fileId, owner: actor.id, name: 'workflow-evidence.pdf', mime: 'application/pdf', hash: require('crypto').createHash('sha256').update(bytes).digest('hex'), data: bytes });
  const registration = { method: 'in_person', signedOn: date, signerName: 'Fixture client', confirmed: true };
  async function manual(type, suffix, fee, monthly = 0, extra = {}) {
    const response = await api(actor, '/api/admin/clients', { type, clientName: `Workflow ${suffix}`, clientEmail: `${suffix}@workflow.test`, registration, billingProfile: { title: `Workflow ${suffix} system`, currency: 'PHP', developmentFee: fee, monthlyFee: monthly, goLiveOn: live, ...extra }, ...(type === 'solutions' ? { subscriptionSolution: 'pos' } : {}) });
    assert.equal(response.status, 201, await response.clone().text()); const { client } = await response.json();
    const project = (await WP.projects()).find(p => p.manual_client_id === client.id); assert(project, 'Manual client must enter Projects automatically'); return { client, project };
  }
  const custom = await manual('project', 'custom', 100000), upfront = custom.project.milestones[0].stageKey, second = custom.project.milestones[1].stageKey;
  const clientDirectory = await api(actor, '/api/admin/clients/directory');
  assert.equal(clientDirectory.status, 200);
  assert((await clientDirectory.json()).clients.some(c => c.id === custom.client.id));
  const existingInput = { existingClientId: custom.client.id, quoteType: 'project', clientName: custom.client.clientName, clientEmail: custom.client.clientEmail, clientAddress: '', title: 'Additional existing-client project', currency: 'PHP', issuedOn: date, validUntil: live, clientFlow: 'quotation_only', items: [{ description: 'Development', quantity: 1, unitPrice: 1000, chargeType: 'one_time' }], discount: 0, taxRate: 0, notes: '' };
  const preparedExisting = await require('../utils/contract-templates').prepareQuotation(existingInput);
  assert.equal(preparedExisting.existingClientId, custom.client.id);
  await assert.rejects(require('../utils/contract-templates').prepareQuotation({ ...existingInput, clientName: 'Different client' }), /saved client/);
  const crossCategory = await require('../utils/contract-templates').prepareQuotation({ ...existingInput, quoteType: 'subscription', items: [{ description: 'Setup', quantity: 1, unitPrice: 1000, chargeType: 'setup' }, { description: 'Monthly subscription', quantity: 1, unitPrice: 100, chargeType: 'recurring' }] });
  assert.equal(crossCategory.existingClientId, custom.client.id, 'An existing client can request another solution category without creating a second client');
  await assert.rejects(require('../utils/contract-templates').prepareQuotation({ ...existingInput, existingClientId: 'f'.repeat(64) }), /saved client/);
  const clientCount = await Client.count({ logging: false }), registrationBefore = (await Client.findByPk(custom.client.id, { logging: false })).registration;
  await require('../utils/quotation-workflow').registerClient({ id: -1, document: preparedExisting });
  assert.equal(await Client.count({ logging: false }), clientCount);
  assert.deepEqual((await Client.findByPk(custom.client.id, { logging: false })).registration, registrationBefore, 'Existing client registration must not be changed by a new quotation');
  assert(await require('../utils/client-sections').matches(custom.client, preparedExisting));
  const projectOptions = await api(actor, `/api/admin/clients/${custom.client.id}/quotation-projects`);
  assert.equal(projectOptions.status, 200);
  assert.deepEqual((await projectOptions.json()).projects, [{ id: custom.project.id, title: custom.project.title }]);
  const prepareQuotation = require('../utils/contract-templates').prepareQuotation;
  {
    const saved = await api(actor, '/api/admin/quotations', { document: existingInput });
    assert.equal(saved.status, 201, await saved.clone().text());
    const { quotation } = await saved.json();
    const historyPath = `/api/admin/clients/${custom.client.id}/details/history`;
    const history = await api(actor, historyPath);
    assert.equal(history.status, 200, await history.clone().text());
    const entries = (await history.json()).entries.filter(entry => entry.type === 'quotation_created');
    assert.equal(entries.filter(entry => entry.id === `quotation:${quotation.id}`).length, 1);
    assert(entries.some(entry => entry.details.some(detail => detail.value === quotation.reference)));
    const legacy = await Quotation.create({ document: { ...preparedExisting, title: 'Legacy expired fixture' } }, { logging: false });
    const olderHistory = await api(actor, historyPath);
    assert.equal(olderHistory.status, 200, await olderHistory.clone().text());
    assert((await olderHistory.json()).entries.some(entry => entry.id === `quotation:${legacy.id}` && entry.type === 'quotation_created'));
    const pathname = '/api/admin/quotations?scope=expired_history&search=Legacy+expired+fixture';
    assert.equal((await api(actor, pathname)).status, 400);
    const expired = await api(actor, pathname + '&quoteType=project');
    assert.equal(expired.status, 200, await expired.clone().text());
    assert.deepEqual((await expired.json()).quotations, [], 'Linked registered clients are excluded');
    const registeredWithoutLink = await Quotation.create({
      document: { ...legacy.document, existingClientId: undefined }
    }, { logging: false });
    const prospect = { ...legacy.document, existingClientId: undefined, clientName: 'Expired prospect', clientEmail: 'expired@workflow.test' };
    const hash = require('../utils/quotation-response').documentHash;
    const eligible = await Quotation.create({ document: prospect,
      clientResponse: { action: 'accept', documentHash: hash(prospect), signature: null }, contractState: { clientSignedAt: null } }, { logging: false });
    const signedDoc = { ...prospect, clientName: 'Signed prospect', clientEmail: 'signed-expired@workflow.test' };
    const signed = await Quotation.create({ document: signedDoc,
      clientResponse: { action: 'accept', documentHash: hash(signedDoc), signature: { signedAt: date + 'T00:00:00Z' } } }, { logging: false });
    const signedOtherDoc = { ...signedDoc, clientName: 'Other signed prospect', clientEmail: 'signed-other@workflow.test' };
    const signedOther = await Quotation.create({ document: { ...signedOtherDoc, title: 'Other quotation for signed prospect' },
      contractState: { clientSignedAt: date + 'T00:00:00Z' } }, { logging: false });
    const signedOtherExpired = await Quotation.create({ document: signedOtherDoc }, { logging: false });
    const filtered = await api(actor, pathname + '&quoteType=project');
    assert.equal(filtered.status, 200, await filtered.clone().text());
    assert.deepEqual((await filtered.json()).quotations.map(row => row.id), [eligible.id]);
    const wrongType = await api(actor, pathname + '&quoteType=solutions');
    assert.equal(wrongType.status, 200);
    assert.equal((await wrongType.json()).total, 0);
    await Quotation.destroy({ where: { id: [legacy.id, registeredWithoutLink.id, eligible.id, signed.id, signedOther.id, signedOtherExpired.id] }, force: true, logging: false });
    await Quotation.destroy({ where: { id: quotation.id }, force: true, logging: false });
    assert((await (await api(actor, historyPath)).json()).entries.some(entry => entry.id === `quotation:${quotation.id}`));
  }
  const upgrade = await prepareQuotation({ ...existingInput, title: 'Upgrade work', existingProjectId: custom.project.id, existingProjectTitle: 'Client-supplied title' });
  assert.equal(upgrade.existingProjectId, custom.project.id);
  assert.equal(upgrade.existingProjectTitle, custom.project.title);
  await assert.rejects(prepareQuotation({ ...existingInput, existingProjectId: D.id() }), /existing project for this client/);
  await assert.rejects(prepareQuotation({ ...existingInput, existingProjectId: custom.project.id, existingClientId: undefined }), /existing project for this client/);
  const upgradeRow = await require('../models').Quotation.create({ document: upgrade, contractState: { status: 'finalized', documentHash: require('../utils/quotation-response').documentHash(upgrade) } }, { logging: false });
  await WP.sync(actor);
  const customProjects = (await WP.projects()).filter(p => p.client_id === custom.client.id);
  assert.deepEqual(customProjects.map(p => p.id), [custom.project.id]);
  assert.equal(customProjects[0].upgradeQuotations[0].title, 'Upgrade work');
  assert.equal((await WP.projectForQuotationId(upgradeRow.id)).id, custom.project.id);
  assert.equal((await S.createProject(actor, { quotationId: upgradeRow.id })).id, custom.project.id);
  const verified = await require('../models').QuotationPayment.create({
    id: D.id(), quotationId: upgradeRow.id, documentHash: upgradeRow.contractState.documentHash,
    status: 'paid', paymentDate: date, amount: '1000.00', currency: 'PHP', referenceNumber: 'WORKFLOW-UPGRADE',
    paymentMethod: 'bank', source: 'manual', idempotencyKey: D.id(), deduplicationKey: upgradeRow.contractState.documentHash,
    payloadHash: upgradeRow.contractState.documentHash, verifiedBy: { id: actor.id }, verifiedAt: new Date(), agreement: {}
  }, { logging: false });
  const upgradeSummary = (await W.clientSummary(custom.client.id))[0];
  assert.equal(upgradeSummary.remaining, '100000.00');
  assert.equal(upgradeSummary.receipts[0].stageKey, `upgrade:${upgradeRow.id}`);
  assert.equal(upgradeSummary.receipts[0].amount, '1000.00');
  assert.equal(upgradeSummary.upgradeQuotations[0].received, '1000.00');
  const verifyHistory = async (url, reference, amount) => {
    const response = await api(actor, url);
    assert.equal(response.status, 200, await response.clone().text());
    const first = await response.json();
    const entries = [...first.entries];
    for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page++) {
      const older = await api(actor, `${url}?page=${page}`);
      assert.equal(older.status, 200);
      entries.push(...(await older.json()).entries);
    }
    const item = entries.find(entry => entry.type === 'payment_verified' && entry.details.some(detail => detail.value === reference));
    assert(item, 'Verified payment is recorded in activity history');
    assert(item.details.some(detail => detail.label === 'Amount received' && detail.value === amount));
  };
  const clientHistory = `/api/admin/clients/${custom.client.id}/details/history`;
  const projectHistory = `/api/admin/finance/workspace/projects/${custom.project.id}/history`;
  await verifyHistory(clientHistory, 'WORKFLOW-UPGRADE', '₱1,000.00');
  await verifyHistory(projectHistory, 'WORKFLOW-UPGRADE', '₱1,000.00');
  await verified.destroy({ logging: false });
  await upgradeRow.destroy({ force: true, logging: false });

  {
    const { QuotationContract, QuotationPaymentProof, QuotationPayment } = require('../models');
    const { documentHash } = require('../utils/quotation-response');
    const posDocument = await prepareQuotation({ ...existingInput, quoteType: 'pos', clientFlow: 'full', posPurpose: 'new',
      title: 'Workflow verified POS', clientAddress: 'Workflow fixture address', contractText: 'Fixture POS agreement',
      items: [{ description: 'Setup fee', quantity: 1, unitPrice: 35000, chargeType: 'setup' }] });
    const paymentVersion = documentHash(posDocument);
    const signature = { type: 'typed', typedName: 'Workflow Client', signerName: 'Workflow Client', email: custom.client.clientEmail,
      signedAt: date + 'T00:00:00.000Z', documentHash: paymentVersion };
    const signedQuote = await Quotation.create({ document: posDocument,
      clientResponse: { action: 'accept', document: posDocument, signature, documentHash: paymentVersion },
      contractState: { status: 'pending_admin_confirmation', documentHash: paymentVersion } }, { logging: false });
    const clientPdfSha256 = require('crypto').createHash('sha256').update(bytes).digest('hex');
    await QuotationContract.create({ id: D.id(), quotationId: signedQuote.id, documentHash: paymentVersion, document: posDocument,
      signature, clientPdf: bytes, clientPdfSha256 }, { logging: false });
    const base = `/api/admin/quotations/${signedQuote.id}`;
    async function verifyProof(reference, amount) {
      const proof = await QuotationPaymentProof.create({ id: D.id(), quotationId: signedQuote.id, documentHash: paymentVersion,
        clientEmail: custom.client.clientEmail, amountPaid: 35000, paidOn: date, transactionReference: reference,
        fileName: 'receipt.pdf', mimeType: 'application/pdf', sha256: clientPdfSha256, data: bytes, snapshot: { document: posDocument } }, { logging: false });
      const result = await api(actor, `${base}/payment-proofs/${proof.id}/verify`, { documentHash: paymentVersion, status: 'verified', confirmedAmount: amount });
      assert.equal(result.status, 200, await result.clone().text());
    }
    await verifyProof('WORKFLOW-QUOTE-PARTIAL', 12000);
    assert(!(await W.clientSummary(custom.client.id)).some(p => p.title === posDocument.title));
    const approval = await api(actor, `${base}/confirm-contract`, { documentVersion: paymentVersion, reviewedClientPdfSha256: clientPdfSha256 });
    assert.equal(approval.status, 200, await approval.clone().text());
    const confirmation = await require('../models').QuotationNotification.findOne({
      where: { quotationId: signedQuote.id }, logging: false
    });
    assert.equal(confirmation.payload.action, 'client_contract_confirmed');
    assert.equal(confirmation.status, 'pending');
    assert.equal(confirmation.attempts, 0);
    let paidProject = (await W.clientSummary(custom.client.id)).find(p => p.title === posDocument.title);
    assert.equal(paidProject.milestones[0].received, '12000.00');
    assert.equal(paidProject.remaining, '23000.00');
    assert.equal(paidProject.activeProjectPayment, null);
    assert.equal((await (await api(actor, `${base}/payments`)).json()).paymentStatus, 'partial');
    const retry = await api(actor, `${base}/verify-payment`, { documentHash: paymentVersion, paymentDate: date, amount: 12000,
      referenceNumber: 'WORKFLOW-QUOTE-PARTIAL', paymentMethod: 'bank_transfer', idempotencyKey: D.id() });
    assert.equal(retry.status, 200, await retry.clone().text());
    await verifyProof('WORKFLOW-QUOTE-BALANCE', 23000);
    paidProject = (await W.clientSummary(custom.client.id)).find(p => p.id === paidProject.id);
    assert.equal(paidProject.milestones[0].received, '35000.00');
    assert.equal(paidProject.remaining, '0.00');
    assert.deepEqual(paidProject.activeProjectPayment, { name: 'Setup fee', amount: '35000.00' });
    assert.equal(paidProject.confirmedAgreement.quotationId, signedQuote.id);
    assert.equal(await QuotationPayment.count({ where: { quotationId: signedQuote.id } }), 2);
    assert.equal((await (await api(actor, `${base}/payments`)).json()).paymentStatus, 'paid');
    await verifyHistory(clientHistory, 'WORKFLOW-QUOTE-PARTIAL', '₱12,000.00');
    await verifyHistory(`/api/admin/finance/workspace/projects/${paidProject.id}/history`, 'WORKFLOW-QUOTE-BALANCE', '₱23,000.00');
    const quotationHistory = await (await api(actor, `/api/admin/quotations/${signedQuote.id}/history`)).json();
    assert(quotationHistory.activity.entries.some(entry => entry.label === 'Signed agreement confirmed'));
    assert(quotationHistory.activity.entries.some(entry => entry.type === 'payment_verified'));
    const finance = await W.data(actor, { year });
    assert(finance.income.collections.some(receipt => receipt.projectId === paidProject.id && receipt.amount === '12000.00'));

    await D.run('DELETE FROM project_assignments WHERE project_id=:id', { id: paidProject.id });
    await D.run('DELETE FROM finance_projects WHERE id=:id', { id: paidProject.id });
    await signedQuote.destroy({ logging: false });
  }

  const payment = { stageKey: upfront, amount: '30000.00', processingFee: '100.00', feeProvider: 'Fixture processor', feeAccountCode: '5100', accountId: account.id, date, reference: 'WORKFLOW-CUSTOM-DP', requestKey: D.id() };
  await PAY.record(actor, custom.project.id, payment); await PAY.record(actor, custom.project.id, payment);
  assert.equal((await D.one('SELECT COUNT(*) count FROM finance_project_receipts WHERE project_id=:id', { id: custom.project.id })).count, 1);
  await assert.rejects(PAY.record(actor, custom.project.id, { ...payment, amount: '1000.00' }), /different details/);
  await assert.rejects(PAY.record(actor, custom.project.id, { ...payment, requestKey: D.id(), reference: 'OVERPAY-DP' }), /remaining agreed/);
  let summary = (await W.clientSummary(custom.client.id))[0]; assert.equal(summary.received, '30000.00'); assert.equal(summary.remaining, '70000.00');
  assert.deepEqual(summary.activeProjectPayment, { name: 'Upfront Payment', amount: '30000.00' });
  const directBill = await PAY.bill(actor, custom.project.id, { stageKey: second, issuedOn: live, dueOn: `${year}-03-10` });
  assert.equal((await PAY.bill(actor, custom.project.id, { stageKey: second, issuedOn: live, dueOn: `${year}-03-10` })).id, directBill.id);
  assert.equal((await W.clientSummary(custom.client.id))[0].received, '30000.00', 'Issuing a bill is not a collection');
  await PAY.record(actor, custom.project.id, { billingId: directBill.id, amount: '20000.00', accountId: account.id, date: `${year}-02-05`, reference: 'WORKFLOW-CUSTOM-SECOND-PART1', requestKey: D.id() });
  assert.equal((await BillingStatement.findByPk(directBill.id, { logging: false })).paidAt, null);
  await PAY.record(actor, custom.project.id, { billingId: directBill.id, amount: '30000.00', processingFee: '200.00', feeProvider: 'Fixture processor', feeAccountCode: '5100', accountId: account.id, date: `${year}-03-05`, reference: 'WORKFLOW-CUSTOM-SECOND-PART2', requestKey: D.id() });
  assert((await BillingStatement.findByPk(directBill.id, { logging: false })).paidAt);
  summary = (await W.clientSummary(custom.client.id))[0]; assert.equal(summary.received, '80000.00'); assert.equal(summary.remaining, '20000.00');
  const travel = await EX.create(actor, { description: 'Workflow project travel', amount: '1000.00', currency: 'PHP', expenseDate: date, category: 'travel', paymentMethod: 'cash', recipientName: 'Fixture transport supplier', fundingPool: 'project', solutionType: 'project', paymentAccountId: account.id, projectId: custom.project.id, arrangement: 'full', dueOn: date, receiptId: fileId, reference: 'WORKFLOW-TRAVEL', requestKey: D.id() });
  await S.reviewExpense(actor, travel.id, { status: 'approved', selfApproval: true, reason: 'Approve fixture project cost' });
  const source = (await WP.collections(await WP.projects())).find(r => r.reference === payment.reference);
  const allocationInput = { stageKey: upfront, sourceKeys: [source.key], deductions: [], shares: { paul: 35, khalid: 35, alriza: 10, reserve: 20 } };
  const concurrentAllocations = await Promise.allSettled([
    AL.calculate(actor, custom.project.id, allocationInput),
    AL.calculate(actor, custom.project.id, allocationInput)
  ]);
  const [saved] = concurrentAllocations.filter(result => result.status === 'fulfilled');
  const [blocked] = concurrentAllocations.filter(result => result.status === 'rejected');
  assert(saved && blocked);
  assert.match(blocked.reason.message, /already has a payout allocation awaiting review/);
  const projectInWorkspace = async () => (await W.data(actor)).projects.find(p => p.id === custom.project.id);
  assert.equal((await projectInWorkspace()).receipts.find(row => row.key === source.key).eligibleForPayout, false);
  await AL.discard(actor, saved.value.id);
  assert.equal((await projectInWorkspace()).receipts.find(row => row.key === source.key).eligibleForPayout, true);
  const allocation = await AL.calculate(actor, custom.project.id, allocationInput);
  assert.equal(allocation.snapshot.net, '28900.00');
  await AL.approve(actor, allocation.id, { reason: 'Approve milestone shares' });
  await assert.rejects(AL.calculate(actor, custom.project.id, allocationInput), /already has an approved payout allocation/);
  await assert.rejects(AL.discard(actor, allocation.id), /Only a payout allocation awaiting review/);
  assert.equal(await EX.deducted(travel.id), 100000);
  assert.equal((await D.one('SELECT COALESCE(SUM(amount),0) amount FROM finance_effective_payments WHERE expense_id=:id', { id: travel.id })).amount, '0.00', 'A deduction is not an expense payment');
  await S.pay(actor, { kind: 'earnings', distributionId: allocation.id, ownerId: actors.paul.id, accountId: account.id, amount: '500.00', date, reference: 'WORKFLOW-OWNER-PARTIAL', requestKey: D.id() });
  const financeActivity = await require('./project-activity').history(custom.project.id, 1);
  assert(financeActivity.entries.some(entry => entry.label === 'Payout allocation approved' && entry.changedBy === actor.name));
  assert(financeActivity.entries.some(entry => entry.label === 'Payment recorded' &&
    entry.details.some(detail => detail.value === 'WORKFLOW-OWNER-PARTIAL')));
  await assert.rejects(S.pay(actor, { kind: 'earnings', distributionId: allocation.id, ownerId: actors.paul.id, accountId: account.id, amount: '10000.00', date, reference: 'WORKFLOW-OWNER-OVERPAY', requestKey: D.id() }), /exceeds/);
  const secondSources = (await WP.collections(await WP.projects())).filter(r => r.projectId === custom.project.id && r.stageKey === second);
  await assert.rejects(AL.calculate(actor, custom.project.id, { ...allocationInput, stageKey: second, sourceKeys: secondSources.map(r => r.key), deductions: [{ expenseId: travel.id, amount: '600.00' }] }), /Deduction exceeds/);
  const secondAllocation = await AL.calculate(actor, custom.project.id, { ...allocationInput, stageKey: second, sourceKeys: secondSources.map(r => r.key) });
  assert.equal(secondAllocation.snapshot.expenses.length, 0, 'The approved expense is deducted only once.');
  await AL.approve(actor, secondAllocation.id, { reason: 'Approve second milestone shares' }); assert.equal(await EX.deducted(travel.id), 100000);
  const POS = require('../utils/pos-subscriptions');
  const registeredPos = await require('./workflow-create-project').create(actor, {
    clientId: custom.client.id, type: 'solutions', systemId: 'pos', currency: 'PHP',
    developmentFee: '5000', monthlyFee: '1699', monthlyMethod: 'zeroone', goLiveOn: live, requestKey: D.id()
  }, contractFile);
  const lookup = await api(actor, '/api/admin/quotations/pos-subscriptions');
  assert.equal(lookup.status, 200);
  const choice = (await lookup.json()).subscriptions.find(row => row.id === registeredPos.id);
  assert.equal(choice.clientName, custom.client.clientName);
  assert.equal(choice.currentAmount, 1699);
  assert.equal(choice.projectId, registeredPos.id);
  const posUpgrade = await prepareQuotation({
    ...existingInput, quoteType: 'pos', posPurpose: 'upgrade', clientFlow: 'full', billingPeriod: 'monthly',
    existingProjectId: registeredPos.id, contractText: 'Fixture upgrade agreement',
    contractDetails: { effectiveDate: `${year}-03-01` }, monthlySubscription: { currentAmount: 1699, additionalAmount: 500, systemName: 'POS System' },
    items: [
      { description: 'Existing monthly plan', chargeType: 'recurring', subscriptionRole: 'current', quantity: 1, unitPrice: 1699 },
      { description: 'Monthly add-on', chargeType: 'recurring', subscriptionRole: 'additional', quantity: 1, unitPrice: 500 }
    ]
  });
  await POS.validateLinkedSubscription(posUpgrade);
  await assert.rejects(POS.validateLinkedSubscription({ ...posUpgrade, existingProjectId: custom.project.id }), /existing POS project/);
  assert.equal(Number((await WP.project(registeredPos.id)).monthlyFee), 1699);
  const posUpgradeRow = await Quotation.create({ document: posUpgrade }, { logging: false });
  const posResponse = { action: 'accept', document: posUpgrade, signature: { signedAt: live }, documentHash: require('../utils/quotation-response').documentHash(posUpgrade), providerAcceptance: { userId: actor.id } };
  await D.sequelize.transaction(async tx => POS.recordSignedPos(posUpgradeRow, posResponse, tx));
  await D.sequelize.transaction(async tx => POS.recordSignedPos(posUpgradeRow, posResponse, tx));
  const upgraded = await WP.project(registeredPos.id);
  assert.equal(upgraded.monthlyFee, '2199');
  assert.equal(upgraded.rateSchedule.length, 2);
  assert.equal(String(PAY.stage(upgraded, `monthly:${year}-02`, live).amount), '1699');
  assert.equal(String(PAY.stage(upgraded, `monthly:${year}-03`, `${year}-03-01`).amount), '2199');
  assert((await require('./project-activity').history(upgraded.id, 1)).entries.some(entry =>
    entry.changes.some(change => change.field === 'monthlyFee' && change.after.includes('2,199'))));
  await assert.rejects(POS.validateLinkedSubscription(posUpgrade), /rate has changed/);

  const posFlag = await D.one("SELECT show_in_billing FROM subscription_systems WHERE id='pos'"); await D.run("UPDATE subscription_systems SET show_in_billing=0 WHERE id='pos'");
  const pos = await manual('solutions', 'pos', 5000, 1699);
  await assert.rejects(prepareQuotation({ ...existingInput, existingProjectId: pos.project.id }), /existing project for this client/);
  await PAY.record(actor, pos.project.id, { stageKey: 'setup', amount: '5000.00', accountId: account.id, date, reference: 'WORKFLOW-POS-SETUP', requestKey: D.id() });
  await assert.rejects(PAY.bill(actor, pos.project.id, { stageKey: `monthly:${year}-02`, issuedOn: live, dueOn: `${year}-02-10` }), /externally/);
  await assert.rejects(PAY.record(actor, pos.project.id, { stageKey: `monthly:${year}-01`, amount: '1699.00', accountId: account.id, date, reference: 'WORKFLOW-PRE-LIVE', requestKey: D.id() }), /Go-Live/);
  await PAY.record(actor, pos.project.id, { stageKey: `monthly:${year}-02`, amount: '1699.00', processingFee: '8.49', feeProvider: 'HitPay', feeAccountCode: '5100', accountId: account.id, date: `${year}-02-05`, reference: 'WORKFLOW-POS-MONTHLY', requestKey: D.id() });
  await assert.rejects(AL.calculate(actor, pos.project.id, { ...allocationInput, stageKey: `monthly:${year}-02`, sourceKeys: [] }), /Monthly/);
  // Preserve a historical recoverable advance fixture; new Company Reserve costs are general expenses.
  const reserveExpense = await S.expense(actor, { description: 'Workflow legacy reserve-funded software', amount: '1000.00', currency: 'PHP', expenseDate: date, category: 'software', paymentMethod: 'cash', projectId: null, reimbursement: false, receiptId: fileId, reference: 'WORKFLOW-RESERVE-COST', requestKey: D.id() });
  await S.insert('finance_expense_plans', { expense_id: reserveExpense.id, funding_pool: 'reserve', recipient_name: 'Fixture software supplier', payer_id: null, arrangement: 'full', schedule: JSON.stringify([{ amount: '1000.00', dueOn: date, interest: '0', fees: '0' }]), card_schedule: null, card_label: '', recoverable: true, planned_account_id: account.id });
  await S.reviewExpense(actor, reserveExpense.id, { status: 'approved', selfApproval: true, reason: 'Approve reserve advance' });
  await S.pay(actor, { kind: 'supplier', expenseId: reserveExpense.id, amount: '1000.00', accountId: account.id, date, reference: 'WORKFLOW-RESERVE-PAID', requestKey: D.id() });
  const posSource = (await WP.collections(await WP.projects())).find(r => r.reference === 'WORKFLOW-POS-SETUP');
  const posAllocation = await AL.calculate(actor, pos.project.id, { ...allocationInput, stageKey: 'setup', sourceKeys: [posSource.key], deductions: [{ expenseId: reserveExpense.id, amount: '500.00' }] });
  await AL.approve(actor, posAllocation.id, { reason: 'Restore part of the company reserve from setup collection' });
  assert.equal(posAllocation.snapshot.net, '4500.00');
  assert.equal((await D.one('SELECT amount FROM finance_stage_deductions WHERE expense_id=:id', { id: reserveExpense.id })).amount, '500.00');
  const customSystem = 'wf_custom'; await D.run("INSERT INTO subscription_systems (id,name,description,show_in_billing,category) VALUES (:id,'Workflow custom subscription','Fixture',1,'custom')", { id: customSystem });
  const sub = await manual('subscription', 'subscription', 15000, 2500, { systemId: customSystem });
  const autoBilling = require('../master-data/subscription-billing');
  assert.equal(autoBilling.scheduledDate('2026-01-31', '2026-02-27'), null);
  assert.equal(autoBilling.scheduledDate('2026-01-31', '2026-02-28'), '2026-02-28');
  const catalog = await (await api(actor, '/api/admin/master-data/systems')).json();
  const system = catalog.systems.find(row => row.id === customSystem);
  assert.deepEqual(system.clients, [sub.client.clientName]);
  const schedulePath = record => `/api/admin/clients/${record.client.id}/billing-schedule/${record.project.id}`;
  const saveSchedule = (record, enabled, firstSendOn = today) => api(actor, schedulePath(record), { enabled, firstSendOn }, 'PATCH');
  const clientDetails = async record => (await api(actor, `/api/admin/clients/${record.client.id}?type=all`)).json();
  assert.equal((await clientDetails(sub)).billingSchedules[0].enabled, false);
  assert.equal((await clientDetails(sub)).projectSummary.find(project => project.id === sub.project.id).projectBillingEligible, false);
  assert.equal((await api(actors.paul, schedulePath(sub), { enabled: true, firstSendOn: today }, 'PATCH')).status, 403);
  assert.equal((await api(actor, schedulePath({ ...sub, client: custom.client }), { enabled: true, firstSendOn: today }, 'PATCH')).status, 404);
  assert.equal((await saveSchedule(sub, true, 'invalid')).status, 400);
  assert.equal((await saveSchedule(sub, true)).status, 200);
  assert.equal((await clientDetails(sub)).billingSchedules[0].firstSendOn, today);
  const billingContext = await (await api(actor, `/api/admin/finance/workspace/projects/${sub.project.id}/billing-context?stage=setup`)).json();
  assert.deepEqual(billingContext.billingSchedule, (await clientDetails(sub)).billingSchedules[0]);
  const messages = [];
  const send = async message => { messages.push(message); return { linkIncluded: false }; };
  await autoBilling.processDue({ now: new Date(Date.now() - 86400000), send });
  assert.equal(messages.length, 0);
  const stageKey = 'monthly:' + today.slice(0, 7);
  const existing = await PAY.bill(actor, sub.project.id, { stageKey, issuedOn: today, dueOn: today });
  const fresh = await manual('subscription', 'automatic-new', 1000, 100, { systemId: customSystem });
  const off = await manual('subscription', 'automatic-off', 1000, 100, { systemId: customSystem });
  assert.equal((await saveSchedule(fresh, true)).status, 200);
  await Promise.all([autoBilling.processDue({ send }), autoBilling.processDue({ send })]);
  await autoBilling.processDue({ send });
  assert.equal(messages.length, 2);
  assert.equal(messages.find(message => message.recipient === sub.client.clientEmail).bill.id, existing.id);
  const generated = messages.find(message => message.recipient === fresh.client.clientEmail);
  assert.equal(generated.bill.document.total, 100);
  assert.equal(generated.bill.period, today.slice(0, 7));
  const emailed = await BillingStatement.findByPk(existing.id, { logging: false });
  assert.equal(emailed.emailSentTo, sub.client.clientEmail);
  assert(emailed.emailSentAt);
  assert.equal((await saveSchedule(sub, false)).status, 200);
  assert.equal((await clientDetails(sub)).billingSchedules[0].enabled, false);
  await autoBilling.processDue({ send });
  assert.equal(messages.length, 2);
  assert.equal(await D.one('SELECT 1 FROM finance_bill_project_links WHERE project_id=:id AND stage_key=:stageKey', { id: off.project.id, stageKey }), undefined);
  const setupBill = await PAY.bill(actor, sub.project.id, { stageKey: 'setup', issuedOn: date, dueOn: date });
  await PAY.record(actor, sub.project.id, { billingId: setupBill.id, amount: '15000.00', accountId: account.id, date, reference: 'WORKFLOW-SUB-SETUP', requestKey: D.id() });
  const isListedForBilling = async record => (await clientDetails(record)).projectSummary.find(project => project.id === record.project.id).projectBillingEligible;
  assert.equal(await isListedForBilling(sub), true);
  await D.run('UPDATE subscription_systems SET show_in_billing=FALSE WHERE id=:id', { id: customSystem });
  assert.equal(await isListedForBilling(sub), false);
  await D.run('UPDATE subscription_systems SET show_in_billing=TRUE WHERE id=:id', { id: customSystem });
  assert.equal(await isListedForBilling(sub), true);
  const monthlyBill = await PAY.bill(actor, sub.project.id, { stageKey: `monthly:${year}-02`, issuedOn: live, dueOn: `${year}-02-05` });
  const fromSales = await require('../utils/client-billing').create({ clientId: sub.client.id, billingKind: 'monthly', period: `${year}-02`, goLiveOn: live, issuedOn: live, dueOn: `${year}-02-05` }, actor);
  assert.equal(fromSales.id, monthlyBill.id, 'Sales must open the same Finance-generated monthly bill');
  await PAY.record(actor, sub.project.id, { billingId: monthlyBill.id, amount: '2500.00', accountId: account.id, date: `${year}-02-05`, reference: 'WORKFLOW-SUB-MONTHLY', requestKey: D.id() });
  const detail = await clientDetails(sub);
  const history = detail.finance.receipts;
  const subscriptionBilling = detail.projectSummary.find(project => project.id === sub.project.id).billingStatements;
  assert(subscriptionBilling.some(statement => statement.id === monthlyBill.id && statement.stageKey === `monthly:${year}-02`));
  assert(subscriptionBilling.some(statement => statement.id === setupBill.id && statement.stageKey === 'setup'));
  assert.equal(history.length, 2);
  assert.equal(history.find(receipt => receipt.billingId === monthlyBill.id).amount, '2500.00');
  assert.equal(history.find(receipt => receipt.billingId === setupBill.id).amount, '15000.00');
  await D.run('INSERT INTO subscription_billing_schedules (system_id,enabled,first_send_on,actor_id) VALUES (:id,TRUE,:first,:actor)', { id: customSystem, first: today, actor: actor.id });
  await require('../master-data/schema').migrate();
  assert.equal((await clientDetails(off)).billingSchedules[0].enabled, true, 'Existing system schedule moves to linked projects');
  assert.equal((await clientDetails(sub)).billingSchedules[0].enabled, false, 'An explicit project setting survives migration');
  assert.equal((await saveSchedule(off, false)).status, 200);
  await require('../master-data/schema').migrate();
  assert.equal((await clientDetails(off)).billingSchedules[0].enabled, false, 'Migration never re-enables a project');

  const doc = { quoteType: 'hybrid', clientName: 'Workflow online hybrid', clientEmail: 'hybrid@workflow.test', title: 'Workflow online hybrid system', currency: 'PHP', total: 20000, recurringTotal: 3000, goLiveOn: live };
  const version = require('../utils/quotation-response').documentHash(doc), quote = await Quotation.create({ document: doc, clientResponse: { action: 'accept', documentHash: version, signature: { signedAt: new Date().toISOString(), documentHash: version } } }, { logging: false });
  const approval = await api(actor, `/api/admin/quotations/${quote.id}/approve-client`, { documentVersion: version }); assert.equal(approval.status, 200, await approval.clone().text());
  const hybrid = (await WP.projects()).find(p => p.quotation_id === quote.id); assert(hybrid);
  assert.equal((await Client.findByPk(hybrid.client_id, { logging: false })).registration.method, 'online');
  const hybridBill = await PAY.bill(actor, hybrid.id, { stageKey: `monthly:${year}-02`, issuedOn: live, dueOn: `${year}-02-05` });
  await PAY.record(actor, hybrid.id, { billingId: hybridBill.id, amount: '3000.00', accountId: account.id, date: `${year}-02-05`, reference: 'WORKFLOW-HYBRID-MAINTENANCE', requestKey: D.id() });
  await assert.rejects(PAY.record(actor, hybrid.id, { stageKey: `monthly:${year}-03`, amount: '3000.00', accountId: account.id, date: `${year}-03-05`, reference: 'WORKFLOW-BYPASS-BILL', requestKey: D.id() }), /issued bill/);
  const printerInput = { description: 'Workflow printer installment', amount: '10000.00', currency: 'PHP', expenseDate: date, category: 'equipment', paymentMethod: 'personal_credit_card', payerId: actor.id, fundingPool: 'monthly', paymentAccountId: account.id, arrangement: 'installment', schedule: [{ amount: '3000', dueOn: date }, { amount: '3000', dueOn: live }, { amount: '4000', dueOn: `${year}-03-01` }], cardSchedule: [{ amount: '3000', dueOn: date, interest: '10', fees: '5' }, { amount: '3000', dueOn: live }, { amount: '4000', dueOn: `${year}-03-01` }], receiptId: fileId, reference: 'WORKFLOW-PRINTER', requestKey: D.id() };
  const printer = await EX.create(actor, printerInput); await EX.create(actor, printerInput);
  await S.reviewExpense(actor, printer.id, { status: 'approved', selfApproval: true, reason: 'Approve owner-funded printer' });
  const bankBeforeCard = await S.accountBalance(account.id);
  const cardPayment = { amount: '3000.00', date, reference: 'WORKFLOW-CARD-PAID', requestKey: D.id() }; await EX.cardPayment(actor, printer.id, cardPayment); await EX.cardPayment(actor, printer.id, cardPayment);
  assert.equal(await S.accountBalance(account.id), bankBeforeCard, 'Personal card payment cannot move company money');
  let row = (await EX.list()).find(e => e.id === printer.id); assert.equal(row.remaining, '10000.00'); assert.equal(row.card_remaining, '7015.00');
  await S.pay(actor, { kind: 'reimbursement', expenseId: printer.id, amount: '3000.00', accountId: account.id, date, reference: 'WORKFLOW-PRINTER-REIMBURSE', requestKey: D.id() });
  row = (await EX.list()).find(e => e.id === printer.id); assert.equal(row.remaining, '7000.00'); assert.equal(row.card_remaining, '7015.00');
  const overview = await W.data(actor, { period: 'quarter', quarter: 1, year, currency: 'PHP' });
  const combinedClients = await (await api(actor, '/api/admin/clients?type=all&search=Workflow')).json();
  assert.deepEqual(new Set(combinedClients.clients.map(c => c.type)), new Set(['project', 'solutions', 'subscription', 'hybrid']));
  const combinedDetail = await api(actor, `/api/admin/clients/${custom.client.id}?type=all`);
  assert.equal(combinedDetail.status, 200);
  assert(overview.projects.some(p => p.id === pos.project.id && p.group === 'solutions'));
  assert.equal(overview.income.collections.find(r => r.reference === 'WORKFLOW-POS-MONTHLY').net, '1690.51');
  assert.equal(overview.income.summary.monthlyGross, '7199.00');
  assert.equal(overview.income.summary.monthlyFees, '8.49');
  assert.equal(overview.income.summary.monthlyExpenses, '3000.00', 'Company reimbursement reduces monthly income, while personal card payments do not');
  assert.equal(overview.income.summary.monthlyActual, '4190.51');
  assert(overview.income.monthlyExpensePayments.some(p => p.reference === 'WORKFLOW-PRINTER-REIMBURSE'));
  assert.equal((await W.data(actor, { year: Number(today.slice(0, 4)), currency: 'PHP' })).funds.recovered, '500.00');
  assert.equal(overview.income.groups.find(r => r.key === 'development_project').amount, '80000.00');
  assert.equal(overview.income.groups.find(r => r.key === 'setup_solutions').amount, '5000.00');
  assert.equal(overview.income.groups.find(r => r.key === 'monthly_hybrid').amount, '3000.00');
  const profile = await (await api(actor, `/api/admin/clients/${custom.client.id}?type=project`)).json(); assert.equal(profile.projectSummary.find(p => p.id === custom.project.id).remaining, '20000.00');
  assert.equal((await api(actors.paul, '/api/admin/finance/workspace')).status, 403);
  for (const format of ['xlsx', 'pdf']) { const response = await api(actor, `/api/admin/finance/workspace/export?year=${year}&period=quarter&quarter=1&format=${format}`); assert.equal(response.status, 200); assert((await response.arrayBuffer()).byteLength > 100); }
  await D.run("UPDATE subscription_systems SET show_in_billing=:value WHERE id='pos'", { value: posFlag.show_in_billing });
  const capture = { stageKey: `monthly:${year}-03`, amount: '1000.00', accountId: account.id, date: `${year}-03-05`, reference: 'WORKFLOW-MONTHLY-ROW-PARTIAL', requestKey: D.id(), createMonthlyBill: true };
  const billCountBeforeInvalid = await BillingStatement.count({ logging: false });
  await assert.rejects(PAY.record(actor, hybrid.id, { ...capture, accountId: 'missing-account', requestKey: D.id() }));
  assert.equal(await BillingStatement.count({ logging: false }), billCountBeforeInvalid, 'Invalid payment must roll back the generated bill');
  await assert.rejects(PAY.record(actor, hybrid.id, { ...capture, stageKey: `monthly:${year}-04`, date: `${year}-03-05`, requestKey: D.id() }), /service period/);
  await PAY.record(actor, hybrid.id, capture);
  await PAY.record(actor, hybrid.id, capture);
  let monthSummary = (await W.clientSummary(hybrid.client_id)).find(p => p.id === hybrid.id).monthlyPeriods.find(p => p.period === `${year}-03`);
  assert.equal(monthSummary.paid, '1000.00');
  assert.equal(monthSummary.remaining, '2000.00');
  const linkedMonthly = await D.one('SELECT billing_id FROM finance_bill_project_links WHERE project_id=:id AND stage_key=:stage', { id: hybrid.id, stage: capture.stageKey });
  await PAY.record(actor, hybrid.id, { ...capture, amount: '2000.00', reference: 'WORKFLOW-MONTHLY-ROW-FINAL', requestKey: D.id() });
  assert((await BillingStatement.findByPk(linkedMonthly.billing_id, { logging: false })).paidAt);
  monthSummary = (await W.clientSummary(hybrid.client_id)).find(p => p.id === hybrid.id).monthlyPeriods.find(p => p.period === `${year}-03`);
  assert.equal(monthSummary.remaining, '0.00');
  await assert.rejects(PAY.record(actor, hybrid.id, { ...capture, amount: '1.00', reference: 'WORKFLOW-MONTHLY-ROW-OVERPAY', requestKey: D.id() }), /exceed|paid/i);
  await D.run('UPDATE finance_settings SET recognition_basis=:recognition_basis,owner_treatment=:owner_treatment,reserve_treatment=:reserve_treatment,mappings=:mappings,reviewed=:reviewed WHERE id=1', { ...savedSettings, mappings: typeof savedSettings.mappings === 'string' ? savedSettings.mappings : JSON.stringify(savedSettings.mappings) });
  console.log('Reconstructed Finance checks passed: automatic manual/online projects, shared partial collections, fees, Go-Live, monthly eligibility, per-stage allocations, partial deductions, reserve recovery, card/installment separation, access and exports.');
};
