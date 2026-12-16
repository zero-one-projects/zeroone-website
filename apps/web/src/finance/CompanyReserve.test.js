import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import CompanyReserve from './CompanyReserve';
import { fundedProjects, receivingAccount } from './bankAccounts';
test('bank routing uses the configured account and excludes unfunded or inactive projects', () => {
 const accounts = [{ id: 'php', kind: 'bank', currency: 'PHP', is_active: 1 }, { id: 'usd', kind: 'bank', currency: 'USD', is_active: 1 }];
 expect(receivingAccount({ accounts, bankDestinations: [{ currency: 'PHP', account_id: 'php' }] }, 'PHP').id).toBe('php');
 expect(receivingAccount({ accounts, bankDestinations: [] }, 'USD')).toBeNull();
 expect(fundedProjects([{ id: 'funded', active: true, currency: 'PHP', receipts: [{ currency: 'PHP', amount: '1.00' }] }, { id: 'unfunded', active: true, currency: 'PHP', receipts: [] }, { id: 'inactive', active: false, currency: 'PHP', receipts: [{ currency: 'PHP', amount: 500 }] }]).map(p => p.id)).toEqual(['funded']);
});
test('Company Reserve shows distinct banks, actual paid expenses and internal reserve allocations', () => {
 const data = { accounts: [], settings: { reviewed: false }, filters: { to: '2026-11-30' }, fundsByCurrency: { PHP: { reserve: 200, monthly: 10 }, USD: { reserve: 20, monthly: 1 } }, bankMonitoring: ['PHP', 'USD'].map(currency => ({ currency, account: { name: currency + ' bank' }, balance: currency === 'PHP' ? 1000 : 50, income: 100, expenses: 10, otherOutflows: 0, opening: 0, closing: 90, processingFees: 0, pendingPosting: 1, history: [] })) };
 render(<CompanyReserve data={data} openForm={jest.fn()} />);
 const peso = screen.getByRole('region', { name: 'AUB Peso Account' });
 const summary = within(screen.getByRole('table'));
 const pesoRow = within(summary.getByRole('row', { name: /PHP bank PHP/ }));
 const dollarRow = within(summary.getByRole('row', { name: /USD bank USD/ }));
 expect(pesoRow.getByRole('cell', { name: '₱1,000.00' })).toBeInTheDocument();
 expect(pesoRow.getByRole('cell', { name: '₱10.00' })).toBeInTheDocument();
 expect(dollarRow.getByRole('cell', { name: '$50.00' })).toBeInTheDocument();
 expect(dollarRow.getByRole('cell', { name: '$10.00' })).toBeInTheDocument();
 expect(within(peso).getByText('₱200.00')).toBeInTheDocument();
 expect(screen.getByRole('heading', { name: 'PHP bank transaction history' })).toBeInTheDocument();
 expect(screen.getByRole('heading', { name: 'USD bank transaction history' })).toBeInTheDocument();
});
test('bank summary shows the reported savings, date and masked account ending alongside the recorded balance', () => {
 const account = { name: 'Example savings', account_ending: '789-0', reported_balance: '124.56', balance_date: '2026-11-03' };
 const bank = { currency: 'PHP', account, balance: '100.00', history: [] };
 render(<CompanyReserve data={{ accounts: [], settings: {}, filters: {}, bankMonitoring: [bank] }} openForm={jest.fn()} />);
 const row = within(screen.getByRole('row', { name: /Example savings/ }));
 expect(row.getByText('ending in 789-0')).toBeInTheDocument();
 expect(row.getByText('₱124.56')).toBeInTheDocument();
 expect(row.getByText('As of 2026-11-03')).toBeInTheDocument();
 expect(row.getByText('₱100.00')).toBeInTheDocument();
});
test('designated balances appear as reserve in their own currency and retain the approved allocation amounts', () => {
 const data = {
  accounts: [], settings: {}, filters: { to: '2026-12-31' },
  fundsByCurrency: { PHP: { reserve: '15.00' }, USD: { reserve: '3.00' } },
  bankMonitoring: [
   { currency: 'PHP', account: { name: 'Example PHP', reported_balance: '124.56', reported_as_reserve: 1, balance_date: '2026-12-16' }, history: [] },
   { currency: 'USD', account: { name: 'Example USD', reported_balance: '25.00', reported_as_reserve: 1, balance_date: '2026-12-16' }, history: [] }
  ]
 };
 render(<CompanyReserve data={data} openForm={jest.fn()} />);
 const peso = within(screen.getByRole('region', { name: 'AUB Peso Account' }));
 const dollar = within(screen.getByRole('region', { name: 'Dollar Savings Account' }));
 expect(peso.getByText('Reported company reserve · as of 2026-12-16')).toBeInTheDocument();
 expect(peso.getByText('₱124.56')).toBeInTheDocument();
 expect(peso.getByText('₱15.00')).toBeInTheDocument();
 expect(dollar.getByText('$25.00')).toBeInTheDocument();
 expect(dollar.getByText('$3.00')).toBeInTheDocument();
});
test('missing routing opens a bank configuration form in the correct currency', () => {
 const openForm = jest.fn();
 render(<CompanyReserve data={{ accounts: [{ id: 'usd', name: 'Dollar', kind: 'bank', currency: 'USD' }, { id: 'php', name: 'Peso', kind: 'bank', currency: 'PHP' }], settings: {}, filters: {} }} openForm={openForm} />);
 fireEvent.click(within(screen.getByRole('region', { name: 'Dollar Savings Account' })).getByRole('button'));
 expect(openForm.mock.calls[0][1]).toBe('/bank-destinations/USD');
 expect(openForm.mock.calls[0][2][0].options).toEqual([{ value: 'usd', label: 'Dollar' }]);
});

test('existing savings can be designated as reserve from the restricted Finance view', () => {
 const openForm = jest.fn();
 const account = { id: 'peso', name: 'Example savings', reported_balance: '124.56', balance_date: '2026-12-16' };
 render(<CompanyReserve data={{ accounts: [account], settings: {}, filters: {}, bankMonitoring: [{ currency: 'PHP', account, history: [] }] }} openForm={openForm} />);
 fireEvent.click(screen.getByRole('button', { name: 'Edit Monitoring' }));
 expect(openForm).toHaveBeenCalledWith('Edit savings monitoring · Example savings', '/savings-accounts/peso',
  expect.arrayContaining([expect.objectContaining({ name: 'reportedAsReserve' })]),
  expect.objectContaining({ reportedBalance: '124.56', balanceDate: '2026-12-16' }), 'PATCH');
});

test('company expense history displays only approved costs and keeps currencies separate', () => {
 const data = { accounts: [{ id: 'php', name: 'AUB Peso' }, { id: 'usd', name: 'Dollar Savings' }], settings: { reviewed: true }, filters: { to: '2026-11-30' }, bankMonitoring: ['PHP','USD'].map(currency => ({ currency, account: { name: currency + ' bank' }, history: [] })), generalCompanyExpenses: [
  ...['draft', 'submitted', 'under_review', 'rejected', 'cancelled'].map(status => ({
   id: status, currency: 'PHP', description: 'Unapproved ' + status, status, expense_date: '2026-11-15'
  })),
  { id: 'office', currency: 'PHP', description: 'Office rent', category: 'office', expense_date: '2026-11-15', amount: '1000', paid: '500', remaining: '500', status: 'approved', payment_status: 'partially_paid', planned_account_id: 'php' },
  { id: 'domain', currency: 'USD', description: 'Domain renewal', category: 'domain', expense_date: '2026-11-15', amount: '20', paid: '20', remaining: '0', status: 'approved', payment_status: 'paid', planned_account_id: 'usd' }
 ] };
 render(<CompanyReserve data={data} openForm={jest.fn()} />);
 const pesoHistory = screen.getByRole('heading', { name: 'PHP general company expense history' }).closest('section');
 const usdHistory = screen.getByRole('heading', { name: 'USD general company expense history' }).closest('section');
 expect(within(pesoHistory).getByText('Office rent')).toBeInTheDocument();
 expect(within(pesoHistory).queryByText(/Unapproved/)).not.toBeInTheDocument();
 expect(within(pesoHistory).getByText('partially paid')).toBeInTheDocument();
 expect(within(pesoHistory).queryByText('Domain renewal')).not.toBeInTheDocument();
 expect(within(usdHistory).getByText('Domain renewal')).toBeInTheDocument();
 expect(within(usdHistory).getByText('paid')).toBeInTheDocument();
});

test('bank and company expense notes use independent histories', async () => {
 const saveHistoryNote = jest.fn().mockResolvedValue(undefined);
 const data = { accounts: [], settings: {}, filters: {}, bankMonitoring: [{ currency: 'PHP',
  account: { id: 'peso', name: 'AUB' }, history: [] }], historyNotes: {
  'bank:PHP:peso': [{ id: 'note:1', type: 'work_note', note: 'Bank context' }],
  'company-expenses:PHP': [{ id: 'note:2', type: 'work_note', note: 'Expense context' }]
 } };
 render(<CompanyReserve data={data} openForm={jest.fn()} saveHistoryNote={saveHistoryNote} />);
 const bank = within(screen.getByRole('region', { name: 'PHP bank transaction history' }));
 const expenses = within(screen.getByRole('region', { name: 'PHP general company expense history' }));
 expect(bank.getByText('Bank context')).toBeInTheDocument();
 expect(expenses.getByText('Expense context')).toBeInTheDocument();
 expect(expenses.queryByText('Bank context')).not.toBeInTheDocument();
 fireEvent.change(bank.getByLabelText('Work notes'), { target: { value: 'New bank note' } });
 fireEvent.click(bank.getByRole('button', { name: 'Post note' }));
 expect(saveHistoryNote).toHaveBeenCalledWith('PHP', 'bank', { note: 'New bank note', accountId: 'peso' });
 fireEvent.change(expenses.getByLabelText('Work notes'), { target: { value: 'New expense note' } });
 fireEvent.click(expenses.getByRole('button', { name: 'Post note' }));
 expect(saveHistoryNote).toHaveBeenCalledWith('PHP', 'company-expenses', { note: 'New expense note' });
 await waitFor(() => expect(expenses.getByLabelText('Work notes')).toHaveValue(''));
});
