const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeQuotation } = require('./quotation');
const { documentHash } = require('./quotation-response');
const { defaultBusinessTerms, starterContract, businessContractLines } = require('../../../web/src/utils/businessModels.mjs');
const { defaultMilestones } = require('../../../web/src/utils/developmentTerms.mjs');
const feature = { id: 'report', category: 'Reports', title: 'CSV Export', description: 'Export sales by date.', status: 'optional', selected: true, price: 250 };
function sample(type, overrides = {}) {
  return { quoteType: type, title: 'Example system', clientName: 'Example Client', clientEmail: 'client@example.com', currency: 'PHP', issuedOn: '2026-11-12', validUntil: '2026-11-27',
    businessTerms: defaultBusinessTerms(type), contractText: starterContract(type), billingPeriod: 'monthly',
    items: [{ description: 'Development / setup', chargeType: type === 'subscription' ? 'setup' : 'one_time', quantity: 1, unitPrice: 10000 },
      ...(type === 'project' ? [] : [{ description: 'Monthly service', chargeType: 'recurring', quantity: 1, unitPrice: 1000 }])],
    projectFeatures: [feature], discount: 250, taxRate: 12, ...(type === 'project' ? { paymentMilestones: defaultMilestones() } : {}), ...overrides };
}
for (const type of ['project', 'subscription', 'pos', 'sync_court', 'hybrid']) {
  test(`${type}: pricing keeps optional features, hardware, one-time charges and recurring fees separate`, () => {
    const input = sample(type);
    input.items.push({ description: 'Terminal', chargeType: 'hardware', quantity: 1, unitPrice: 500 });
    const saved = normalizeQuotation(input);
    assert.equal(saved.total, 11760);
    assert.equal(saved.recurringTotal, type === 'project' ? 0 : 1120);
    assert.equal(saved.projectFeatures[0].title, 'CSV Export');
    assert.deepEqual(saved.businessTerms, defaultBusinessTerms(type));
    assert.equal(saved.contractDetails.hardwareTerms.includes('Hardware charges are payable in full'), true);
    assert.equal(saved.paymentMilestones?.length, type === 'project' ? 3 : undefined);
    const originalHash = documentHash(saved);
    input.businessTerms.ownership = 'Changed after save';
    assert.notEqual(saved.businessTerms.ownership, input.businessTerms.ownership);
    assert.equal(documentHash(saved), originalHash);
    assert.notEqual(documentHash({ ...saved, businessTerms: { ...saved.businessTerms, ownership: 'Different terms' } }), originalHash);
    if (type !== 'project') assert.equal(saved.contractDetails.billingCommencement, type === 'hybrid' ? 'From the agreed maintenance commencement date.' : 'After the official system go-live date.');
  });
}
test('model terms preserve client overrides, reject invalid terms and do not backfill legacy documents', () => {
  const terms = { ...defaultBusinessTerms('hybrid'), support: 'Weekdays, 9am–5pm, covering the agreed modules.', warranty: 'Six months, as agreed.' };
  const saved = normalizeQuotation(sample('hybrid', { businessTerms: terms, contractDetails: { billingCommencement: 'December 1, 2026', paymentTerms: 'Development fee due on signing.' } }));
  assert.deepEqual(saved.businessTerms, terms);
  assert.equal(saved.contractDetails.billingCommencement, 'December 1, 2026');
  for (const businessTerms of [null, [], { ownership: '' }, { support: 'x'.repeat(2001) }]) assert.throws(() => normalizeQuotation(sample('project', { businessTerms })), { statusCode: 400 });
  const legacy = normalizeQuotation(sample('project', { businessTerms: undefined, paymentMilestones: undefined }));
  assert.equal(legacy.businessTerms, undefined);
  assert.equal(legacy.acceptancePolicy, undefined);
});
test('monthly models enforce the correct charge structure without changing legacy yearly subscriptions', () => {
  for (const type of ['hybrid', 'subscription']) assert.throws(() => normalizeQuotation(sample(type, { billingPeriod: 'yearly' })), /monthly billing/);
  assert.equal(normalizeQuotation(sample('subscription', { businessTerms: undefined, billingPeriod: 'yearly' })).billingPeriod, 'yearly');
  for (const type of ['hybrid', 'subscription', 'pos', 'sync_court']) assert.throws(() => normalizeQuotation(sample(type, { items: sample(type).items.slice(0, 1) })), /recurring/);
  assert.throws(() => normalizeQuotation(sample('hybrid', { items: sample('hybrid').items.slice(1) })), /one-time/);
  assert.throws(() => normalizeQuotation(sample('project', { items: sample('hybrid').items })), /recurring/);
});
test('hybrid monthly billing uses the signed maintenance fee only', () => {
  const document = normalizeQuotation(sample('hybrid'));
  const quotation = { id: 1, document, clientResponse: { action: 'accept', documentHash: documentHash(document), document, signature: { signedAt: '2026-11-12T00:00:00Z' } } };
  const bill = require('./billing').createBillingDocument(quotation, { goLiveOn: '2026-11-12', period: '2026-11', issuedOn: '2026-11-12', dueOn: '2026-11-19' });
  assert.equal(bill.total, 1120);
  assert(bill.items.every(item => !item.description.includes('Development')));
});
async function pdfText(bytes) {
  const { PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream } = require('pdf-lib');
  const pdf = await PDFDocument.load(bytes);
  let result = '';
  for (const page of pdf.getPages()) {
    const contents = page.node.Contents();
    if (!contents) continue;
    for (const entry of contents instanceof PDFArray ? contents.asArray() : [contents]) {
      const stream = pdf.context.lookup(entry, PDFRawStream);
      const text = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
      result += [...text.matchAll(/<([a-f0-9]+)>/gi)].map(match => Buffer.from(match[1], 'hex').toString('latin1')).join('');
    }
  }
  return result.replace(/\s+/g, '');
}
test('signed contracts and uploaded PDF review appendices retain ownership, custom support, scope and separate totals', async () => {
  const { PDFDocument } = require('pdf-lib');
  const { renderSignedContractPdf, renderContractReviewPdf } = require('./signed-contract-pdf');
  const source = await PDFDocument.create(); source.addPage();
  for (const type of ['project', 'subscription', 'hybrid', 'sync_court', 'pos']) {
    const document = normalizeQuotation(sample(type, { businessTerms: { ...defaultBusinessTerms(type), support: 'CUSTOM SUPPORT SNAPSHOT' } }));
    const signature = { type: 'typed', typedName: 'Client', signerName: 'Client', email: 'client@example.com', signedAt: '2026-11-12T00:00:00Z', contractText: document.contractText };
    const signed = await pdfText(await renderSignedContractPdf({ document, signature, reference: 'MODEL-TEST' }));
    const PdfKit = require('pdfkit');
    const captured = [];
    const originalText = PdfKit.prototype.text;
    let review;
    try {
      PdfKit.prototype.text = function (value, ...args) {
        captured.push(String(value));
        return originalText.call(this, value, ...args);
      };
      await renderContractReviewPdf({ bytes: await source.save(), document });
      // Embedded fonts encode glyph IDs, so inspect the strings sent to the renderer.
      review = captured.join('').replace(/\s+/g, '');
    } finally { PdfKit.prototype.text = originalText; }
    for (const text of [signed, review]) {
      assert.match(text, /CUSTOMSUPPORTSNAPSHOT/);
      assert.match(text, /CSVExport/);
      assert.match(text, type === 'pos' ? /One-timepayment:PHP11,200\.00/ : /11200\.00/);
      if (type !== 'project') assert.match(text, /1120\.00/);
    }
    assert(businessContractLines(document).some(line => line.includes(document.businessTerms.ownership)));
  }
});

test('ownership and billing structure cannot be replaced by stale terms from a different model', () => {
  for (const type of ['project', 'hybrid', 'subscription', 'pos', 'sync_court']) {
    const stale = defaultBusinessTerms(['project', 'hybrid'].includes(type) ? 'subscription' : 'project');
    const saved = normalizeQuotation(sample(type, { businessTerms: { ...stale, support: 'Agreed support scope.' } }));
    const defaults = defaultBusinessTerms(type);
    assert.equal(saved.businessTerms.ownership, defaults.ownership);
    assert.equal(saved.businessTerms.paymentStructure, defaults.paymentStructure);
    assert.equal(saved.businessTerms.recurringTerms, defaults.recurringTerms);
    assert.equal(saved.businessTerms.support, 'Agreed support scope.');
    const lines = businessContractLines(saved).join('\n');
    if (type === 'hybrid') {
      assert.match(lines, /Maintenance Fee: PHP/);
      assert.doesNotMatch(lines, /Subscription Fee:/);
    } else if (type !== 'project') assert.match(lines, /Subscription Fee: PHP/);
  }
});
