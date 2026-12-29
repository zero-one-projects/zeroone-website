const { isNonVatBilling, nonVatBillingNote, billingPaymentInstructions } = require('./billing');
const { renderSalesDocumentPdf } = require('./sales-document-pdf');

const paymentLabels = {
  bank: 'Bank Name:',
  'bank name': 'Bank Name:',
  'account type': 'Account Type:',
  'account name': 'Account Name:',
  'account number': 'Account Number:',
  'swift code': 'Swift Code:'
};

function renderBillingPdf({ reference, document: bill }) {
  const date = value => value ? new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC'
  }) : '—';
  const format = new Intl.NumberFormat('en-PH', {
    style: 'currency', currency: bill.currency || 'PHP', minimumFractionDigits: 2, maximumFractionDigits: 2
  });
  const money = value => format.format(Number(value || 0));
  const amountDue = bill.amountDue ?? bill.total;
  const nonVat = isNonVatBilling(bill);
  const hasDeduction = bill.advancePayment > 0;
  const items = (bill.items || []).filter(item =>
    bill.items.length !== 1 || Number(item.quantity) !== 1 || !bill.projectFeatures?.length ||
    bill.billingKind !== 'manual_project' || item.description !== bill.billingTypeLabel
  );

  return renderSalesDocumentPdf({
    reference: 'Billing number ' + reference, title: 'Billing Statement', pdfTitle: reference,
    issuerLabel: 'From:',
    issuer: ['ZeroOne IT Inc.', 'Zone 12, Alta Tierra Tiguma, Pagadian City',
      '0919-079-7137', 'billing@zerooneitinc.com', 'TIN 801-375-987-00000'],
    recipientHeading: 'Bill To', recipientAside: { heading: 'Project Name', value: bill.title },
    arranged: true, footer: 'zerooneitinc.com',
    recipient: [bill.clientName, bill.clientCompany, bill.clientAddress, bill.clientEmail],
    dates: ['Issue date ' + date(bill.issuedOn), 'Due date ' + date(bill.dueOn)]
  }, ({ pdf, text, heading, scope, divider, columns }) => {
    pdf.moveDown(0.5);
    text(bill.rateQuotationReference && `Agreed rate: ${bill.rateQuotationReference} · Effective ${bill.rateEffectiveOn}`);

    const left = pdf.page.margins.left;
    const width = pdf.page.width - left - pdf.page.margins.right;
    const fractions = !items.length ? [0.81, 0.19]
      : nonVat ? [0.51, 0.12, 0.18, 0.19] : [0.44, 0.12, 0.16, 0.09, 0.19];
    const cellWidths = fractions.map(fraction => width * fraction);
    function itemRow([description, ...values], bold = false) {
      if (pdf.y > pdf.page.height - 76) pdf.addPage();
      const page = pdf.page, y = pdf.y;
      let x = left + cellWidths[0], bottom = y;
      values.forEach((value, index) => {
        const cellWidth = cellWidths[index + 1];
        pdf.x = x;
        pdf.y = y;
        text(String(value ?? ''), { bold, align: 'right', size: 10, width: cellWidth - 5 });
        x += cellWidth;
        bottom = Math.max(bottom, pdf.y);
      });
      pdf.x = left;
      pdf.y = y;
      text(description, { bold, size: 10, width: cellWidths[0] - 7 });
      if (pdf.page === page) pdf.y = Math.max(pdf.y, bottom);
      pdf.x = left;
    }

    if (items.length || bill.projectFeatures?.length) {
      pdf.moveDown(0.45);
      divider();
      pdf.moveDown(0.35);
      const labels = ['Description', ...(items.length ? ['Quantity', 'Unit price', ...(!nonVat ? ['Tax'] : [])] : []), 'Amount'];
      itemRow(labels, true);
      divider();
      if (bill.projectFeatures?.length) {
        pdf.moveDown(0.35);
        const featureGap = 0.8;
        if (items.length) {
          scope(bill.projectFeatures, undefined, { groupGap: featureGap });
        } else {
          const rows = bill.featurePricing
            ? bill.projectFeatures.map(feature => ({ features: [feature], amount: feature.price }))
            : [{ features: bill.projectFeatures, amount: bill.subtotal ?? bill.total }];
          for (const [index, row] of rows.entries()) {
            if (index > 0) pdf.moveDown(featureGap);
            if (pdf.y > pdf.page.height - 100) pdf.addPage();
            const y = pdf.y;
            pdf.x = left + cellWidths[0];
            text(money(row.amount), { align: 'right', width: cellWidths[1] - 5 });
            pdf.x = left;
            pdf.y = y;
            scope(row.features, undefined, { width: cellWidths[0] - 7, groupGap: featureGap });
          }
        }
      }
      pdf.moveDown(0.35);
      for (const item of items) {
        itemRow([item.description, item.quantity, money(item.unitPrice), ...(!nonVat ? [`${bill.taxRate || 0}%`] : []),
          money(item.amount ?? Number(item.quantity) * Number(item.unitPrice))]);
      }
      divider();
    }
    if (!nonVat || hasDeduction) {
      pdf.moveDown(0.35);
      columns('Subtotal', money(bill.subtotal ?? bill.total));
    }
    if (!nonVat) columns(`VAT (${bill.taxRate || 0}%)`, money(bill.tax));
    if (hasDeduction) columns('Less: Advance payment / deduction', money(-bill.advancePayment));
    pdf.moveDown(0.5);
    columns('Total Amount Due', money(amountDue), { bold: true });
    divider();
    if (hasDeduction && bill.deductionNote) text(`Deduction details: ${bill.deductionNote}`);

    if (bill.notes) {
      heading('Notes');
      text(bill.notes);
    }
    heading('Payment method:');
    const instructions = billingPaymentInstructions(bill.currency, bill.paymentInstructions);
    for (const line of instructions.split('\n')) {
      const match = line.match(/^(Bank(?: name)?|Account type|Account name|Account number|Swift code)\s*:\s*(.*)$/i);
      text(match ? `${paymentLabels[match[1].toLowerCase()]} ${match[2]}` : line, { size: 10 });
    }
    pdf.moveDown();
    if (bill.billingKind === 'monthly' || bill.kind !== 'manual') {
      text(bill.recurringKind === 'maintenance'
        ? 'This statement covers the full monthly maintenance charge. Development, hardware and other one-time charges are excluded.'
        : 'This statement covers the full monthly recurring subscription charge. Setup fees and additional one-time features are excluded.', { size: 8 });
    }
    text('Please send payment confirmation or billing questions to billing@zerooneitinc.com.', { size: 8 });
    if (nonVat) text(nonVatBillingNote, { size: 8 });
    text('This billing statement is not proof of payment.', { size: 8 });
  });
}

module.exports = { renderBillingPdf };
