import { render, screen } from '@testing-library/react';
import ClientFinanceRecord from './ClientFinanceRecord';

test('shows historical expenses and separates monthly receipts from project contributions', () => {
  render(<ClientFinanceRecord finance={{
    receipts: [{ id: 77, date: '2026-04-28', reference: 'Bill #77', description: 'Corrected down payment', amount: '59500.00', currency: 'PHP' }],
    expenses: [{ id: 'expense', date: '2026-05-22', reference: 'printer', description: 'Printer', amount: '10000.00', paid: '10000.00', currency: 'PHP' }],
    allocations: [{ id: 'project', stage: 'Setup', date: '2026-08-24', amount: '-2500.00', currency: 'PHP', kind: 'project_company_share' }, { id: 'month', stage: 'October', date: '2026-10-06', amount: '1690.51', currency: 'PHP', kind: 'monthly_receipt_net' }],
    reservations: [{ id: 'team', amount: '145000.00', currency: 'PHP', effectiveOn: '2026-09-01' }]
  }} />);
  expect(screen.getByText('ZeroOne project shares')).toBeInTheDocument();
  expect(screen.getByText('Monthly subscription receipts, after fees')).toBeInTheDocument();
  expect(screen.getByText('Team allocations awaiting payout confirmation')).toBeInTheDocument();
  expect(screen.getByText('₱59,500.00')).toBeInTheDocument();
  expect(screen.getByText('Paid')).toBeInTheDocument();
  expect(screen.queryByText(/Recorded team payouts/)).not.toBeInTheDocument();
});
test('does not display private Finance history when the API omits it', () => {
  const { container } = render(<ClientFinanceRecord finance={null} />);
  expect(container).toBeEmptyDOMElement();
});

test.each(['project', 'hybrid'])('shows team payouts for %s clients', solutionType => {
  render(<ClientFinanceRecord finance={{ payouts: [] }} solutionTypes={[solutionType]} />);
  expect(screen.getByText('Recorded team payouts (0)')).toBeInTheDocument();
});

test.each(['subscription', 'solutions'])('hides team payouts for %s clients', solutionType => {
  render(<ClientFinanceRecord finance={{ payouts: [] }} solutionTypes={[solutionType]} />);
  expect(screen.queryByText(/Recorded team payouts/)).not.toBeInTheDocument();
});
