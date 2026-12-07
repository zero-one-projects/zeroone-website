import { render, screen } from '@testing-library/react';
import AccountBalanceCard from './AccountBalanceCard';
test('cash card separates the book balance, reserved owner funds and available cash', () => {
  render(<AccountBalanceCard account={{ name: 'Company Cash', currency: 'PHP', current_balance: '155306.00', reserved_balance: '145000.00', available_balance: '10306.00', reported_balance: null, replenish_target: 0, updated_at: '2026-11-13T00:00:00Z' }} />);
  expect(screen.getByText('₱10,306.00')).toBeInTheDocument();
  expect(screen.getByText('Recorded balance: ₱155,306.00')).toBeInTheDocument();
  expect(screen.getByText(/Reserved for pending team allocations: ₱145,000.00/)).toBeInTheDocument();
  expect(screen.getByText(/Actual balance not yet verified/)).toBeInTheDocument();
  expect(screen.queryByText(/Projected after replenishment/)).not.toBeInTheDocument();
});

test('transaction-based savings show the bank snapshot only as a reference', () => {
  render(<AccountBalanceCard account={{ name: 'Company Bank', currency: 'PHP', balance_source: 'transactions', current_balance: '700.00', available_balance: '700.00', reported_balance: '62801.18', balance_date: '2026-11-14', replenish_target: 0, updated_at: '2026-11-15T00:00:00Z' }} />);
  expect(screen.getByText('Recorded book balance')).toBeInTheDocument();
  expect(screen.getByText('₱700.00')).toBeInTheDocument();
  expect(screen.getByText(/Bank reference balance as of: 2026-11-14 · ₱62,801.18/)).toBeInTheDocument();
});
