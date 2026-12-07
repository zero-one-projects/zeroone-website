import { render, screen } from '@testing-library/react';
import { FinanceTableFilters } from './Forms';
import HistoricalCompanyAllocations from './HistoricalCompanyAllocations';
test('historical company shares and monthly receipts appear in separate tables', () => {
  render(<FinanceTableFilters.Provider value={{ search: '', status: '' }}><HistoricalCompanyAllocations rows={[
    { id: '1', client: 'Project client', stage: 'Final', currency: 'PHP', amount: '32000.00', kind: 'project_company_share' },
    { id: '2', client: 'Subscription client', stage: 'November', currency: 'PHP', amount: '1684.67', kind: 'monthly_receipt_net' }
  ]} /></FinanceTableFilters.Provider>);
  expect(screen.getByRole('heading', { name: 'Historical project company shares' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Monthly client receipts — after processing fees' })).toBeInTheDocument();
  expect(screen.getByText(/separate from actual bank balances/)).toBeInTheDocument();
});
