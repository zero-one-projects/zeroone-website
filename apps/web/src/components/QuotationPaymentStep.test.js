import { fireEvent, render, screen } from '@testing-library/react';
import QuotationPaymentStep from './QuotationPaymentStep';
const quotation = { reference: 'ZO-2026-00001', contractText: '1. **20% Down Payment (DP)** — before project start.', document: { quoteType: 'project', title: 'Example project', total: 5000, currency: 'PHP' } };
test('payment uses the accepted down-payment milestone and does not invent bank details', () => {
  render(<QuotationPaymentStep quotation={quotation} />);
  expect(screen.getByText(/Amount Currently Due \(20%\)/).nextElementSibling).toHaveTextContent('1,000.00');
  expect(screen.getByText(/contact Zero One’s billing team/)).toBeInTheDocument();
  expect(screen.getByText(/Signing alone does not confirm payment/)).toBeInTheDocument();
});
test('configured bank instructions are shown and initial charges exclude recurring amounts', () => {
  render(<QuotationPaymentStep quotation={{ ...quotation, document: { ...quotation.document, hasRecurring: true, recurringTotal: 1000, initialPaymentPercent: 50, paymentInstructions: 'Example Bank\nAccount name: Example Company' } }} />);
  expect(screen.getByText(/Amount Currently Due \(50%\)/).nextElementSibling).toHaveTextContent('2,500.00');
  expect(screen.getByText(/Example Bank/)).toBeInTheDocument();
});

test('client can see payment instructions while awaiting admin confirmation and signing does not mark paid', () => {
  const signed = { ...quotation, contractState: { status: 'pending_admin_confirmation' }, document: { ...quotation.document, acceptancePolicy: { version: 2 }, paymentInstructions: 'Approved Bank Instructions' } };
  const { rerender } = render(<QuotationPaymentStep quotation={signed} />);
  expect(screen.getByText('Pending Admin Confirmation')).toBeInTheDocument();
  expect(screen.getByText('Approved Bank Instructions')).toBeInTheDocument();
  expect(screen.getByText('Payment status: Awaiting payment verification')).toBeInTheDocument();
  rerender(<QuotationPaymentStep quotation={{ ...signed, paymentStatus: 'paid', contractState: { status: 'finalized' } }} />);
  expect(screen.getByText('Finalized and locked')).toBeInTheDocument();
  expect(screen.getByText('Payment status: Paid')).toBeInTheDocument();
});

test('bank details supplied outside a legacy signed document appear after signing', () => {
  render(<QuotationPaymentStep quotation={{ ...quotation, paymentInstructions: 'Bank: AUB (ASIA UNITED BANK)\nAccount name: Zero One Information Technology Inc.\nAccount number: 310-11-003883-1', document: { ...quotation.document, paymentInstructions: '' } }} />);
  expect(screen.getByText(/AUB/)).toHaveTextContent('310-11-003883-1');
  expect(screen.getByText(/AUB/)).toHaveTextContent('Zero One Information Technology Inc.');
});

test('a 50 percent down payment on a 30000 contract shows 15000 due separately from the total', () => {
  render(<QuotationPaymentStep quotation={{ ...quotation, document: { ...quotation.document, total: 30000, initialPaymentPercent: 50 } }} />);
  expect(screen.getByText('Total Contract Amount').nextElementSibling).toHaveTextContent('30,000.00');
  expect(screen.getByText('Amount Currently Due (50%)').nextElementSibling).toHaveTextContent('15,000.00');
  expect(screen.getByText('Balance Scheduled After This Payment').nextElementSibling).toHaveTextContent('15,000.00');
});

test('POS payment summary shows full setup due, zero scheduled balance, and separate go-live subscription', () => {
  const { defaultPosPaymentTerms } = require('../utils/quotation');
  render(<QuotationPaymentStep quotation={{ ...quotation, document: { quoteType: 'pos', title: 'Cloud-Based POS System', currency: 'PHP', total: 10000, initialPaymentPercent: 100, hasRecurring: true, recurringTotal: 1699, billingPeriod: 'monthly', contractDetails: { paymentTerms: defaultPosPaymentTerms }, items: [{ description: 'Setup', chargeType: 'setup', quantity: 1, unitPrice: 10000 }] } }} />);
  expect(screen.getByText('Total One-Time Setup Fee').nextElementSibling).toHaveTextContent('10,000.00');
  expect(screen.getByText('Amount Currently Due (100%)').nextElementSibling).toHaveTextContent('10,000.00');
  expect(screen.getByText('Remaining Setup Balance After This Payment').nextElementSibling).toHaveTextContent('₱0.00');
  expect(screen.getByText('Monthly Subscription Fee').nextElementSibling).toHaveTextContent('1,699.00/month');
  expect(screen.getByText(/Monthly subscription billing will begin upon the official go-live/)).toBeInTheDocument();
  expect(screen.getByText(/payable in full \(100%\)/)).toHaveTextContent('before the commencement of system setup');
});

test('locks proof submission after upload and on return while review is pending', async () => {
  const originalFetch = global.fetch;
  const originalCrypto = Object.getOwnPropertyDescriptor(window, 'crypto');
  Object.defineProperty(window, 'crypto', { configurable: true, value: { randomUUID: () => '12345678-1234-4234-8234-123456789012' } });
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ proof: { id: 'receipt-1' } }) }));
  const current = { ...quotation, documentVersion: 'version' };
  const props = { token: 'link', session: { challengeId: 'challenge', verificationProof: 'proof' }, onDownload: jest.fn() };
  try {
    const initial = render(<QuotationPaymentStep {...props} quotation={current} />);
    const submit = screen.getByRole('button', { name: 'Submit Proof of Payment' });
    fireEvent.click(submit);
    fireEvent.change(screen.getByLabelText('Transaction reference'), { target: { value: 'BANK-123' } });
    fireEvent.change(screen.getByLabelText(/Receipt or payment confirmation/), {
      target: { files: [new File(['receipt'], 'receipt.png', { type: 'image/png' })] }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Proof to Sales & Billing' }));

    expect(await screen.findByText('Proof of payment submitted')).toBeInTheDocument();
    expect(submit).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Download Signed Contract' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(submit).toBeDisabled();
    initial.unmount();

    const returning = render(<QuotationPaymentStep {...props} quotation={{ ...current, paymentProofPending: true }} />);
    expect(screen.getByRole('button', { name: 'Submit Proof of Payment' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('awaiting review');
    returning.rerender(<QuotationPaymentStep {...props} quotation={{ ...current, paymentStatus: 'partial' }} />);
    expect(screen.getByRole('button', { name: 'Submit Proof of Payment' })).toBeEnabled();
    returning.rerender(<QuotationPaymentStep {...props} quotation={{ ...current, paymentStatus: 'paid' }} />);
    expect(screen.getByRole('button', { name: 'Submit Proof of Payment' })).toBeDisabled();
  } finally {
    global.fetch = originalFetch;
    if (originalCrypto) Object.defineProperty(window, 'crypto', originalCrypto);
    else delete window.crypto;
  }
});
