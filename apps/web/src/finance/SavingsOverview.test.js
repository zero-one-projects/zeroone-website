import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import SavingsOverview from './SavingsOverview';
import SimpleFinanceWorkspace from './SimpleFinanceWorkspace';

const accounts = [
  { id: 'peso', name: 'AUB — PHP', kind: 'bank', currency: 'PHP', current_balance: '62801.18', reported_balance: '62801.18', ledger_balance: '700.00', balance_date: '2026-11-14', replenish_target: '22519.12', is_active: 1 },
  { id: 'dollar', name: 'Dollar Savings — USD', kind: 'bank', currency: 'USD', current_balance: '500.00', reported_balance: '500.00', ledger_balance: '100.00', balance_date: '2026-11-14', replenish_target: '0.00', is_active: 1 },
  { id: 'cash', name: 'Company Cash', kind: 'cash', currency: 'PHP', current_balance: '0.00', is_active: 1 },
  { id: 'old', name: 'Archived account', kind: 'bank', currency: 'PHP', current_balance: '0.00', is_active: 0 }
];

test('savings use recorded income less deductions without manual edits or a combined currency total', () => {
  render(<SavingsOverview accounts={accounts} onSave={jest.fn()} />);
  expect(screen.getByText('₱700.00')).toBeInTheDocument();
  expect(screen.getByText('₱23,219.12')).toBeInTheDocument();
  expect(screen.getAllByText('$100.00')).toHaveLength(2);
  expect(screen.queryByText('₱62,801.18')).not.toBeInTheDocument();
  expect(screen.queryByText('Company Cash')).not.toBeInTheDocument();
  expect(screen.queryByText('Archived account')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Edit savings/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('columnheader', { name: 'Actions' })).not.toBeInTheDocument();
});

test('adding a savings account collects only its identity and cannot override the calculated balance', async () => {
  const onSave = jest.fn(async () => {});
  render(<SavingsOverview accounts={accounts} onSave={onSave} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add Savings Account' }));
  expect(screen.queryByLabelText('Current savings')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Balance as of')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Account name'), { target: { value: 'New savings account' } });
  fireEvent.change(screen.getByLabelText('Account currency'), { target: { value: 'USD' } });
  const accountNumber = screen.getByLabelText('Account number');
  expect(accountNumber).toBeRequired();
  expect(accountNumber.checkValidity()).toBe(false);
  fireEvent.change(accountNumber, { target: { value: '000-11-123789-0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Account' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: 'New savings account', currency: 'USD', accountNumber: '000-11-123789-0', reportedBalance: '', replenishTarget: '0.00' })));
  expect(screen.queryByRole('heading', { name: 'Add savings account' })).not.toBeInTheDocument();
});

test('cancelling a savings account does not create a record', () => {
  const onSave = jest.fn(); render(<SavingsOverview accounts={accounts} onSave={onSave} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add Savings Account' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onSave).not.toHaveBeenCalled();
});

test('recorded payment refresh updates savings without submitting a manual balance', async () => {
  const originalFetch = global.fetch;
  const data = { projects: [], accounts: accounts.map(a => ({ ...a })), expenses: [], settings: { reviewed: true }, filters: { from: '2026-01-01', to: '2026-12-31' }, cashFlow: [], moneyFlow: [] };
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ ...data, accounts: [...data.accounts], bankMonitoring: data.accounts.filter(a => a.kind === 'bank' && a.is_active).map(account => ({ currency: account.currency, account, balance: account.ledger_balance, history: [] })) }) }));
  try {
    render(<SimpleFinanceWorkspace token="test-finance" section="flow" />);
    const overview = await screen.findByRole('region', { name: 'Corporate bank monitoring' });
    expect(within(overview).getByText('$100.00')).toBeInTheDocument();
    data.accounts = data.accounts.map(a => a.id === 'dollar' ? { ...a, ledger_balance: '125.50' } : a);
    act(() => window.dispatchEvent(new Event('billing-payment-updated')));
    await waitFor(() => expect(within(overview).getByText('$125.50')).toBeInTheDocument());
    const requests = global.fetch.mock.calls.filter(([, options]) => options.method !== 'GET');
    expect(requests).toHaveLength(2);
    for (const [url, options] of requests) {
      expect(url).toMatch(/\/bank-collections\/sync$/);
      expect(options).toMatchObject({ method: 'POST', body: '{}' });
    }
  } finally { global.fetch = originalFetch; }
});
