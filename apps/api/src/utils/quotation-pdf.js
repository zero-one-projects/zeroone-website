const { featureCharges, visibleProjectFeatures, milestoneAmounts, projectFeeDescription } = require('../../../web/src/utils/developmentTerms.mjs');
const { renderSalesDocumentPdf } = require('./sales-document-pdf');
const { defaultBillingRule } = require('../../../web/src/utils/businessModels.mjs');

function renderQuotationPdf({ document: quote, reference }) {
  return renderSalesDocumentPdf({
    reference, title: 'QUOTATION', pdfTitle: 'Quotation ' + reference, currency: quote.currency,
    email: 'info@zerooneitinc.com', recipientHeading: 'Prepared for',
    recipient: [quote.clientName, quote.clientAddress, quote.clientEmail],
    dates: [quote.issuedOn && 'Issued ' + quote.issuedOn, quote.validUntil && 'Valid until ' + quote.validUntil]
  }, ({ pdf, text, heading, row, money, scope }) => {
    heading(quote.title || 'Project');
    text(quote.existingProjectTitle && 'Upgrade for ' + quote.existingProjectTitle);
    text(quote.timeline && 'Timeline: ' + quote.timeline);

    const features = visibleProjectFeatures(quote);
    if (features.length) {
      heading('Features & Scope of Work');
      const prices = new Map(featureCharges(quote).map(feature => [feature.id, feature.amount]));
      scope(features, prices);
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
  });
}

module.exports = { renderQuotationPdf };
