import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import BillingPaymentReminders from './BillingPaymentReminders';

const originalFetch = global.fetch;
const bill = {
  id: 88,
  reference: 'BILL-TEST',
  clientId: 'a'.repeat(64),
  clientType: 'client',
  period: '2026-11',
  document: { clientName: 'Client to review', title: 'Custom development', items: [{ description: 'Go-Live Payment', amount: 140000 }], dueOn: '2026-11-13', currency: 'PHP', total: 140000, amountDue: 40000 }
};
const respond = data => ({ ok: true, json: async () => data });
afterEach(() => { global.fetch = originalFetch; });

test('due bills show their project, amount due and red count, then disappear on refresh after payment', async () => {
  let statements = [bill];
  global.fetch = jest.fn(async () => respond({ count: statements.length, statements }));
  render(<BillingPaymentReminders token="admin-test" />);
  expect(await screen.findByLabelText('1 bills due for payment review')).toHaveClass('bg-red-600');
  expect(screen.getByText('Custom development')).toBeInTheDocument();
  expect(screen.getByText(/₱40,000.00 due/)).toBeInTheDocument();
  statements = [];
  await act(async () => { window.dispatchEvent(new Event('billing-payment-updated')); });
  await waitFor(() => expect(screen.queryByText('Client to review')).not.toBeInTheDocument());
  expect(screen.queryByLabelText('1 bills due for payment review')).not.toBeInTheDocument();
});

test('Review Billing opens the selected statement from Client Record and closes back to the reminder', async () => {
  const otherBill = { ...bill, id: 89, reference: 'BILL-OTHER' };
  global.fetch = jest.fn(async () => respond({ count: 2, statements: [otherBill, bill] }));
  render(<BillingPaymentReminders token="admin-test" />);
  const reminder = (await screen.findByText(/BILL-TEST · Due/)).closest('li');
  const trigger = within(reminder).getByRole('button', { name: 'Review Billing' });
  fireEvent.click(trigger);
  const review = within(screen.getByRole('dialog', { name: 'Review Billing' }));
  expect(review.getByText('BILL-TEST')).toBeInTheDocument();
  expect(review.getByText('Go-Live Payment')).toBeInTheDocument();
  expect(review.getByText('₱40,000.00')).toBeInTheDocument();
  expect(review.queryByText('BILL-OTHER')).not.toBeInTheDocument();
  expect(review.getByRole('button', { name: 'Preview' })).toBeEnabled();
  fireEvent.click(review.getByRole('button', { name: 'Mark as Paid' }));
  const payment = within(screen.getByRole('dialog', { name: 'Mark billing statement as paid' }));
  expect(payment.getByText(/BILL-TEST · ₱40,000.00/)).toBeInTheDocument();
  fireEvent.click(payment.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(review.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('a reminder can preview the selected bill PDF', async () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:billing-review');
  URL.revokeObjectURL = jest.fn();
  global.fetch = jest.fn(async url => url.endsWith('/88/pdf')
    ? { ok: true, blob: async () => new Blob(['%PDF']) }
    : respond({ count: 1, statements: [bill] }));
  try {
    render(<BillingPaymentReminders token="admin-test" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Review Billing' }));
    const review = within(screen.getByRole('dialog', { name: 'Review Billing' }));
    fireEvent.click(review.getByRole('button', { name: 'Preview' }));
    const preview = within(await screen.findByRole('dialog', { name: 'Billing PDF preview' }));
    expect(preview.getByTitle('Billing statement PDF')).toHaveAttribute('src', 'blob:billing-review');
    fireEvent.click(preview.getByRole('button', { name: 'Close Preview' }));
    expect(review.getByText('BILL-TEST')).toBeVisible();
  } finally {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});
