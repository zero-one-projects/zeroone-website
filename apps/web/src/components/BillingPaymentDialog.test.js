import { fireEvent, render, screen } from '@testing-library/react';
import BillingPaymentDialog from './BillingPaymentDialog';

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = jest.fn(function () { this.setAttribute('open', ''); });
  HTMLDialogElement.prototype.close = jest.fn(function () { this.removeAttribute('open'); });
});
test('records gross client payment with an editable net deposit and separate processor fee', () => {
  const onConfirm = jest.fn();
  render(<BillingPaymentDialog bill={{ reference: 'BILL-TEST', document: { total: 1699, currency: 'PHP' } }} onConfirm={onConfirm} />);
  fireEvent.change(screen.getByLabelText('Payment mode'), { target: { value: 'bank' } });
  fireEvent.change(screen.getByLabelText('Payment reference'), { target: { value: 'HITPAY-123' } });
  fireEvent.click(screen.getByLabelText('A payment processor deducted a fee'));
  fireEvent.change(screen.getByLabelText('Payment processor'), { target: { value: 'HitPay' } });
  fireEvent.change(screen.getByLabelText(/Net amount received/), { target: { value: '1690.51' } });
  expect(screen.getByLabelText('Processing fee / deduction')).toHaveValue(8.49);
  fireEvent.click(screen.getByLabelText('I confirm this payment has been received and verified.'));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Payment Received' }));
  expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ processingFee: '8.49', feeProvider: 'HitPay' }));
  fireEvent.change(screen.getByLabelText('Processing fee / deduction'), { target: { value: '99' } });
  expect(screen.getByLabelText(/Net amount received/)).toHaveValue(1600);
  fireEvent.change(screen.getByLabelText('Processing fee / deduction'), { target: { value: '1699' } });
  expect(screen.getByRole('button', { name: 'Confirm Payment Received' })).toBeDisabled();
  fireEvent.click(screen.getByLabelText('A payment processor deducted a fee'));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Payment Received' }));
  expect(onConfirm.mock.calls[1][0]).not.toHaveProperty('processingFee');
});
