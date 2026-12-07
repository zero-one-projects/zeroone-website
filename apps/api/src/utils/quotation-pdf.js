const path = require('node:path');
const PDFDocument = require('pdfkit');
const { featureCharges, visibleProjectFeatures, milestoneAmounts, projectFeeDescription } = require('../../../web/src/utils/developmentTerms.mjs');
const { defaultBillingRule } = require('../../../web/src/utils/businessModels.mjs');

function renderQuotationPdf({ document: quote, reference }) {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: 'A4', margin: 42, info: { Title: 'Quotation ' + reference, Author: 'Zero One Information Technology Inc.' }
    });
    const chunks = [];
    pdf.on('data', chunk => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    pdf.registerFont('Body', path.resolve(__dirname, '../assets/fonts/Lato-Regular.ttf'));
    pdf.registerFont('Bold', path.resolve(__dirname, '../assets/fonts/Lato-Bold.ttf'));

    const money = value => (quote.currency || 'PHP') + ' ' + new Intl.NumberFormat('en-PH', {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    }).format(Number(value) || 0);
    const text = (value, options = {}) => {
      if (value) pdf.font(options.bold ? 'Bold' : 'Body').fillColor(options.color || '#172033')
        .fontSize(options.size || 11).text(value, { lineGap: 3, align: options.align });
    };
    const heading = title => {
      if (pdf.y > pdf.page.height - 95) pdf.addPage();
      pdf.moveDown(0.8);
      text(title, { bold: true, size: 13, color: '#514568' });
      pdf.moveDown(0.25);
    };
    const row = (label, amount) => text(label + '  ·  ' + amount);
    pdf.image(path.resolve(__dirname, '../assets/contract-logo.png'), 42, 30, { fit: [136, 64] });
    pdf.y = 96;
    text('Zero One Information Technology Inc.', { bold: true });
    text('Zone 12, Alta Tierra, Tiguma, Pagadian City');
    text('info@zerooneitinc.com | +63 919 079 7137');
    text('TIN & Branch Code 801-375-987-00000');
    pdf.moveDown();
    text('QUOTATION', { bold: true, size: 24, color: '#514568' });
    text(reference, { bold: true });
    text([quote.issuedOn && 'Issued ' + quote.issuedOn, quote.validUntil && 'Valid until ' + quote.validUntil].filter(Boolean).join('  ·  '));
    heading('Prepared for');
    [quote.clientName, quote.clientAddress, quote.clientEmail].forEach(value => text(value));
    heading(quote.title || 'Project');
    text(quote.existingProjectTitle && 'Upgrade for ' + quote.existingProjectTitle);
    text(quote.timeline && 'Timeline: ' + quote.timeline);

    const features = visibleProjectFeatures(quote), charges = featureCharges(quote);
    const prices = new Map(charges.map(feature => [feature.id, feature.amount]));
    if (features.length) heading('Features & Scope of Work');
    const groups = new Set();
    for (const feature of features) {
      if (feature.category && !groups.has(feature.category)) {
        groups.add(feature.category);
        text(feature.category, { bold: true });
      }
      const price = prices.get(feature.id);
      text([feature.title, price > 0 && money(price)].filter(Boolean).join('  ·  '));
      for (const name of feature.subFeatures || []) text(name);
      text(feature.description);
    }

    heading('Pricing');
    const period = quote.billingPeriod === 'yearly' ? 'year' : 'month';
    for (const item of quote.items || []) {
      const amount = Number(item.quantity) * Number(item.unitPrice);
      const description = ((!quote.quoteType || quote.quoteType === 'project') ? projectFeeDescription(item) : item.description) || ({ setup: 'Setup fee', recurring: 'Subscription fee', hardware: 'Hardware' }[item.chargeType]) || 'Project fee';
      if (amount || item.scope?.length) {
        if (amount) row(description, money(amount) + (item.chargeType === 'recurring' ? ' / ' + period : ''));
        for (const scope of item.scope || []) {
          text(scope.title, { bold: true });
          text(scope.details);
        }
      }
    }
    if (Number(quote.discount)) row('Discount', money(quote.discount));
    if (Number(quote.taxRate)) row('Tax rate', quote.taxRate + '%');
    pdf.moveDown(0.5);
    text((quote.hasRecurring ? 'One-time total' : 'Total project cost') + '  ·  ' + money(quote.total), { bold: true });
    if (quote.hasRecurring) text('Recurring total  ·  ' + money(quote.recurringTotal) + ' / ' + period, { bold: true });

    const terms = quote.contractDetails || {};
    if (quote.paymentMilestones?.length) {
      heading('Payment milestones');
      for (const milestone of milestoneAmounts(quote)) {
        row(milestone.name, milestone.percentage + '% · ' + money(milestone.amount));
        text(milestone.description);
      }
    }
    if (quote.notes || terms.paymentTerms || terms.initialBillingTerms || quote.hasRecurring) {
      heading('Billing & payment terms');
      [terms.paymentTerms, terms.initialBillingTerms, quote.hasRecurring && (terms.billingCommencement || defaultBillingRule(quote.quoteType)), quote.notes]
        .forEach(value => text(value));
    }
    pdf.end();
  });
}

module.exports = { renderQuotationPdf };
