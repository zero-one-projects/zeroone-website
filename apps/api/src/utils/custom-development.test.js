const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeQuotation } = require('./quotation');
const { defaultMilestones, milestoneAmounts, milestoneBalances, developmentContractText, developmentLines } = require('../../../web/src/utils/developmentTerms.mjs');
const { paymentSummary } = require('./quotation-payment');
const { documentHash } = require('./quotation-response');
const sample = extra => ({ quoteType: 'project', clientFlow: 'full', title: 'Custom booking project', clientName: 'Client', clientEmail: 'client@example.com', currency: 'PHP', issuedOn: '2026-11-06', validUntil: '2099-01-01', timeline: '12 weeks', items: [{ description: 'Development fee', quantity: 1, unitPrice: 10000 }], paymentMilestones: defaultMilestones(), ...extra });
const feature = extra => ({ id: 'reports', category: 'Reports', title: 'Export reports', description: 'Export booking totals to CSV.', status: 'optional', price: 1000, selected: false, ...extra });

test('project installments allocate the existing total, add only agreed add-ons, and recompute after discount and tax', () => {
  const base = normalizeQuotation(sample({ projectFeatures: [feature()] }));
  assert.equal(base.total, 10000);
  assert.deepEqual(milestoneAmounts(base).map(entry => entry.amount), [3000, 5000, 2000]);
  const agreed = normalizeQuotation(sample({ projectFeatures: [feature({ selected: true })], discount: 500, taxRate: 12 }));
  assert.equal(agreed.total, 11760);
  assert.deepEqual(milestoneAmounts(agreed).map(entry => entry.amount), [3528, 5880, 2352]);
  assert.equal(paymentSummary(agreed).amountDue, 3528);
  assert.equal(agreed.acceptancePolicy.confirmationTiming, 'after_client_signing');
  assert.equal(agreed.initialPaymentPercent, 30);
  assert.equal(normalizeQuotation(agreed).total, agreed.total);
  assert.equal(normalizeQuotation(agreed).contractText, agreed.contractText);
  assert.throws(() => normalizeQuotation(sample({ items: [{ description: 'Down payment', chargeType: 'milestone', quantity: 1, unitPrice: 3000 }] })), /instead of adding milestone charges/);
  assert.match(agreed.contractText, /30% Upfront Payment/);
  assert.doesNotMatch(agreed.contractText, /20% Down Payment|70% Second Payment/);
});

test('Custom Development normalizes previously converted subscription labels without changing their price', () => {
  const document = normalizeQuotation(sample({
    items: [{ description: 'Subscription Fee', chargeType: 'one_time', quantity: 1, unitPrice: 199999.80 }]
  }));
  assert.equal(document.items[0].description, 'Project fee');
  assert.equal(document.total, 199999.80);
  assert.match(developmentLines(document).join('\n'), /Project fee: PHP 199999.80/);
});

test('milestone edits must total exactly 100 percent and cannot supply computed amounts', () => {
  for (const percentage of ['', -1, 100.001, 101, 'NaN']) {
    assert.throws(() => normalizeQuotation(sample({ paymentMilestones: defaultMilestones().map((entry, i) => i === 0 ? { ...entry, percentage } : entry) })), { statusCode: 400 });
  }
  assert.throws(() => normalizeQuotation(sample({ paymentMilestones: defaultMilestones().map(entry => ({ ...entry, percentage: 20 })) })), /100%/);
  assert.throws(() => normalizeQuotation(sample({ paymentMilestones: [] })), /three/);
  const milestones = defaultMilestones().map((entry, index) => ({ ...entry, percentage: [40, 40, 20][index], amount: 999999, name: `${entry.name} agreed`, description: 'Custom payment trigger.' }));
  const doc = normalizeQuotation(sample({ paymentMilestones: milestones, initialPaymentPercent: 99 }));
  assert.equal(doc.initialPaymentPercent, 40);
  assert.equal(doc.paymentMilestones[0].amount, undefined);
  assert.equal(paymentSummary(doc).amountDue, 4000);
  assert.match(doc.contractText, /40% Upfront Payment agreed/);
  assert.notEqual(documentHash(doc), documentHash(normalizeQuotation(sample())));
});

test('installments remain nonnegative and sum to the total for fractional cents and zero-percent milestones', () => {
  for (const percentages of [[30, 50, 20], [33.33, 33.33, 33.34], [50, 50, 0], [0, 0, 100]]) {
    for (const total of [0, 0.01, 0.02, 19.99, 98765.43]) {
      const doc = { quoteType: 'project', total, paymentMilestones: defaultMilestones().map((entry, i) => ({ ...entry, percentage: percentages[i] })) };
      const amounts = milestoneAmounts(doc).map(entry => Math.round(entry.amount * 100));
      assert.equal(amounts.reduce((sum, amount) => sum + amount, 0), Math.round(total * 100));
      assert(amounts.every(amount => amount >= 0));
    }
  }
});

test('features retain ordering, categories and optional status; invalid feature data is rejected', () => {
  const doc = normalizeQuotation(sample({ projectFeatures: [feature(), feature({ id: 'users', category: 'User Management', subFeatures: ['Role permissions', 'Password reset'], description: undefined, status: 'included', price: 999999 })] }));
  assert.deepEqual(doc.projectFeatures.map(entry => entry.id), ['reports', 'users']);
  assert.equal(doc.total, 10000);
  assert.equal(doc.projectFeatures[1].price, 0);
  assert.equal(doc.projectFeatures[1].description, '');
  assert.deepEqual(doc.projectFeatures[1].subFeatures, ['Role permissions', 'Password reset']);
  assert(developmentLines(doc).includes('User Management / ' + doc.projectFeatures[1].title));
  assert.match(developmentLines(doc).join('\n'), /Role permissions[\s\S]*Password reset/);
  assert.equal(doc.projectFeatures[0].description, feature().description);
  for (const extra of [{ title: '' }, { description: 123 }, { category: '' }, { price: -1 }, { selected: 'true' }, { status: 'unknown' }]) assert.throws(() => normalizeQuotation(sample({ projectFeatures: [feature(extra)] })), { statusCode: 400 });
  assert.throws(() => normalizeQuotation(sample({ projectFeatures: [feature(), feature()] })), /unique/);
  assert.match(developmentLines(doc).join('\n'), /Not included/);
  assert.match(developmentLines(doc).join('\n'), /12 weeks/);
});

test('subscription feature prices are required and contribute to the one-time total only', () => {
  for (const quoteType of ['subscription', 'pos', 'sync_court']) {
    const input = sample({ quoteType, clientFlow: 'quotation_only', paymentMilestones: undefined,
      items: [{ description: 'Setup', chargeType: 'setup', quantity: 1, unitPrice: 1000 },
        { description: 'Subscription', chargeType: 'recurring', quantity: 1, unitPrice: 1500 }],
      projectFeatures: [feature({ status: 'included', price: '2500.50' })]
    });
    for (const price of ['', undefined]) {
      assert.throws(() => normalizeQuotation({
        ...input, projectFeatures: [feature({ status: 'included', price })]
      }), /feature price/);
    }
    const free = normalizeQuotation({
      ...input, projectFeatures: [feature({ status: 'included', price: '0' })]
    });
    assert.equal(free.projectFeatures[0].price, 0);
    assert.equal(free.total, 1000);
    const document = normalizeQuotation(input);
    assert.equal(document.projectFeatures[0].price, 2500.50);
    assert.equal(document.total, 3500.50);
    assert.equal(document.recurringTotal, 1500);
    assert.match(developmentLines(document).join('\n'), /One-time feature price: PHP 2500.50/);
  }
});

test('excluded features are retained for editing but omitted from client documents and totals', () => {
  const document = normalizeQuotation(sample({ projectFeatures: [
    feature({ id: 'internal', title: 'Internal-only feature', status: 'excluded', selected: true, price: 3000 }),
    feature({ id: 'empty', title: '', category: '', status: 'excluded' })
  ] }));
  assert.equal(document.total, 10000);
  assert.equal(document.projectFeatures[0].selected, false);
  assert.doesNotMatch(developmentLines(document).join('\n'), /Internal-only feature/);
  const row = { id: 1, document, createdAt: new Date() };
  const { serializeQuotation } = require('./serialize-quotation');
  assert.equal(serializeQuotation(row, true).document.projectFeatures.length, 2);
  assert.deepEqual(serializeQuotation(row).document.projectFeatures, []);
});

test('milestone balances use only the specified milestone; contract text regeneration replaces the managed schedule', () => {
  const doc = normalizeQuotation(sample());
  const balances = milestoneBalances(doc, [{ amount: 1000, agreement: { milestone: { id: 'upfront' } } }, { amount: 500, milestoneId: 'upfront' }, { amount: 5000, milestoneId: 'development' }, { amount: 999 }]);
  assert.equal(balances[0].status, 'partial'); assert.equal(balances[0].remaining, 1500);
  assert.equal(balances[1].status, 'paid'); assert.equal(balances[2].verifiedAmount, 0);
  const text = developmentContractText('Custom template without a payment clause.', doc);
  assert.equal(developmentContractText(text, doc), text);
  const legacy = normalizeQuotation(sample({ paymentMilestones: undefined }));
  assert.equal(legacy.acceptancePolicy, undefined);
  assert.equal(legacy.paymentMilestones, undefined);
});

test('default signed PDFs and uploaded-contract review appendices include final scope, timeline and milestone amounts', async () => {
  const { PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream } = require('pdf-lib');
  const { renderSignedContractPdf, renderContractReviewPdf } = require('./signed-contract-pdf');
  const document = normalizeQuotation(sample({ projectFeatures: [feature({ selected: true })] }));
  async function pdfText(bytes) {
    const pdf = await PDFDocument.load(bytes);
    let text = '';
    for (const page of pdf.getPages()) {
      const contents = page.node.Contents();
      if (!contents) continue;
      for (const entry of contents instanceof PDFArray ? contents.asArray() : [contents]) {
        const stream = pdf.context.lookup(entry, PDFRawStream);
        const content = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
        text += [...content.matchAll(/<([a-f0-9]+)>/gi)].map(match => Buffer.from(match[1], 'hex').toString('latin1')).join('');
      }
    }
    return text.replace(/\s+/g, '');
  }
  const signed = await renderSignedContractPdf({ document, reference: 'DEVELOPMENT-TEST', signature: { type: 'typed', typedName: 'Client', signerName: 'Client', email: 'client@example.com', signedAt: '2026-11-06T01:00:00Z', documentHash: documentHash(document), contractText: document.contractText } });
  const text = await pdfText(signed);
  assert.match(text, /Exportreports/); assert.match(text, /ExportbookingtotalstoCSV/);
  assert.match(text, /12weeks/); assert.match(text, /3300\.00/); assert.match(text, /5500\.00/); assert.match(text, /2200\.00/);
  const uploaded = await PDFDocument.create(); uploaded.addPage();
  const review = await renderContractReviewPdf({ bytes: await uploaded.save(), document: { ...document, contractSource: 'pdf', contractPdf: { fileName: 'Project template.pdf' } } });
  assert((await PDFDocument.load(review)).getPageCount() > 1);
  const appendixText = await pdfText(review);
  assert.match(appendixText, /Exportreports/); assert.match(appendixText, /3300\.00/);
});
