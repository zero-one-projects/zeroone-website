const { isNonVatBilling, nonVatBillingNote, billingPaymentInstructions } = require('./billing');
const { renderSalesDocumentPdf } = require('./sales-document-pdf');

function renderBillingPdf({ reference, document: bill }) {
  return renderSalesDocumentPdf({
    reference, title: 'BILLING STATEMENT', pdfTitle: reference, currency: bill.currency,
    email: 'billing@zerooneitinc.com', recipientHeading: 'Bill to', arranged: true, project: bill.title,
    recipient: [bill.clientName, bill.clientCompany, bill.clientAddress, bill.clientEmail],
    dates: [bill.issuedOn && 'Issued ' + bill.issuedOn, bill.dueOn && 'Due ' + bill.dueOn]
  }, ({ pdf, text, heading, money, scope, divider, columns }) => {
    text(bill.period && 'Billing period: ' + bill.period);
    text(bill.rateQuotationReference && `Agreed rate: ${bill.rateQuotationReference} · Effective ${bill.rateEffectiveOn}`);
    pdf.moveDown(0.8);
    divider();
    pdf.moveDown(0.4);
    columns('Description', 'Amount', { bold: true });
    divider();
    scope(bill.projectFeatures || []);
    pdf.moveDown(0.35);
    for (const item of bill.items || []) {
      const amount = item.amount ?? Number(item.quantity) * Number(item.unitPrice);
      const description = item.quantity === 1 ? item.description : `${item.description} (${item.quantity} × ${money(item.unitPrice)})`;
      columns(description, money(amount));
    }
    divider();
    pdf.moveDown(0.35);
    columns('Subtotal', money(bill.subtotal ?? bill.total));
    const nonVat = isNonVatBilling(bill);
    if (!nonVat) columns(`VAT (${bill.taxRate || 0}%)`, money(bill.tax));
    if (bill.advancePayment > 0) {
      columns('Less: Advance payment / deduction', money(-bill.advancePayment));
      text(bill.deductionNote);
    }
    pdf.moveDown(0.5);
    columns('Total amount due', money(bill.amountDue ?? bill.total), { bold: true });
    divider();

    heading('Payment instructions');
    text(billingPaymentInstructions(bill.currency, bill.paymentInstructions));
    if (bill.notes) {
      heading('Notes');
      text(bill.notes);
    }
    pdf.moveDown();
    if (bill.billingKind === 'monthly' || bill.kind !== 'manual') {
      text(bill.recurringKind === 'maintenance'
        ? 'This statement covers the monthly maintenance charge. Development, hardware, and other one-time charges are excluded.'
        : 'This statement covers the monthly subscription charge. Setup fees and additional one-time features are excluded.', { size: 9 });
    }
    text('Please send payment confirmation or billing questions to billing@zerooneitinc.com.', { size: 9 });
    if (nonVat) text(nonVatBillingNote, { size: 9 });
    text('This billing statement is not proof of payment.', { size: 9 });
  });
}

module.exports = { renderBillingPdf };
