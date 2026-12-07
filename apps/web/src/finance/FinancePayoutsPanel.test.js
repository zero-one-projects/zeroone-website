import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import FinancePayoutsPanel from './FinancePayoutsPanel';
import SimpleFinanceWorkspace from './SimpleFinanceWorkspace';
import { WorkspaceNavigation } from './navigation';
const receipt = (key, amount, currency = 'PHP') => ({ key, stageKey: 'setup', amount, fee: '10.00', currency, accountId: 'bank', reference: key, eligibleForPayout: true, allocated: true, monthly: false });
const makeProject = (id, group, clientName, receipts = []) => ({ id, group, client_id: clientName, clientName, clientEmail: `${clientName}@example.test`, title: 'Client Portal', currency: 'PHP', milestones: [{ id: 'setup', name: 'Setup fee', stageKey: 'setup', amount: '1000.00' }], receipts, bills: [], monthlyPeriods: [] });
const first = makeProject('first-project', 'subscription', 'Example Company', [receipt('first-receipt', '1000.00'), { ...receipt('monthly-receipt', '4500.00'), monthly: true }]);
const second = makeProject('second-project', 'hybrid', 'Example Company', [receipt('second-receipt', '3000.00')]);
const other = makeProject('other-project', 'subscription', 'Other Company', [receipt('other-receipt', '5000.00')]);
const data = { projects: [first, second, other], accounts: [{ id: 'bank', name: 'Company Bank', currency: 'PHP', is_active: 1 }], chart: [], owners: [{ id: 1, owner_key: 'alriza', name: 'Alriza' }], distributions: [], payments: [], expenses: [
 { id: 'first-expense', project_id: first.id, status: 'approved', currency: 'PHP', description: 'Project hosting', expense_date: '2026-12-07', external_reference: 'HOST-01', amount: '150.00', paid: '150.00', deducted: '50.00', deductibleRemaining: '100.00' },
 { id: 'other-expense', project_id: other.id, status: 'approved', currency: 'PHP', description: 'Other hosting', deductibleRemaining: '900.00' }
], settings: { reviewed: true }, selectedExpenses: [], filters: { from: '2026-01-01', to: '2026-12-31' } };

function chooseProject(type = 'subscription', id = first.id) {
 fireEvent.change(screen.getByLabelText('Solution type'), { target: { value: type } });
 fireEvent.change(screen.getByLabelText('Project / solution'), { target: { value: id } });
}

test('a client with multiple solution types is selected through a specific project without mixing receipts or expenses', () => {
 const openForm = jest.fn(), onSelectionChange = jest.fn();
 render(<FinancePayoutsPanel data={data} openForm={openForm} download={jest.fn()} onSelectionChange={onSelectionChange} />);
 expect(screen.getByLabelText('Project / solution')).toBeDisabled();
 fireEvent.change(screen.getByLabelText('Solution type'), { target: { value: 'subscription' } });
 expect(screen.getByRole('option', { name: 'Client Portal — Example Company (PHP)' })).toBeInTheDocument();
 expect(screen.getByRole('option', { name: 'Client Portal — Other Company (PHP)' })).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('Project / solution'), { target: { value: first.id } });
 expect(screen.getByLabelText('Client / company')).toHaveValue('Example Company');
 expect(screen.getByLabelText('Client / company')).toHaveAttribute('readonly');
 const available = screen.getByRole('heading', { name: 'Collections available for payout' }).closest('section');
 expect(within(available).getByText('₱1,000.00')).toBeInTheDocument();
 expect(within(available).queryByText('₱4,500.00')).not.toBeInTheDocument();
 const expenseHistory = screen.getByRole('heading', { name: 'Project expense history' }).closest('section');
 expect(available.nextElementSibling).toBe(expenseHistory);
 const expense = within(expenseHistory).getByRole('row', { name: /2026-12-07 Project hosting HOST-01 approved/ });
 expect(within(expense).getAllByRole('cell', { name: '₱150.00' })).toHaveLength(2);
 expect(within(expense).getByRole('cell', { name: '₱50.00' })).toBeInTheDocument();
 expect(within(expenseHistory).queryByText('Other hosting')).not.toBeInTheDocument();
 fireEvent.click(within(available).getByRole('button', { name: 'Calculate Payout' }));
 expect(openForm.mock.calls[0][1]).toBe('/projects/first-project/allocations');
 expect(openForm.mock.calls[0][3].stageKey).toBe('setup');
 const fields = openForm.mock.calls[0][2];
 expect(fields.find(f => f.name === 'sourceKeys').options.map(option => option.value)).toEqual(['first-receipt']);
 expect(fields.some(f => f.name === 'deductions')).toBe(false);
 expect(within(available).getByText('₱100.00')).toBeInTheDocument();
 expect(within(available).getByText('₱890.00')).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('Solution type'), { target: { value: 'hybrid' } });
 expect(screen.getByLabelText('Client / company')).toHaveValue('');
 expect(screen.queryByRole('button', { name: 'Calculate Payout' })).not.toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('Project / solution'), { target: { value: second.id } });
 fireEvent.click(screen.getByRole('button', { name: 'Calculate Payout' }));
 expect(openForm.mock.calls[1][1]).toBe('/projects/second-project/allocations');
 expect(screen.getByText('No expenses have been recorded for this project.')).toBeInTheDocument();
 expect(onSelectionChange).toHaveBeenCalledTimes(4);
});

test('approved allocations show only owners with unpaid shares and exclude other projects from history', () => {
 const allocation = { id: 'allocation-one', project_id: first.id, stage_key: 'setup', basis_amount: '1000.00', deductible_amount: '0.00', net_amount: '1000.00', status: 'approved', snapshot: { amounts: { alriza: '100.00', reserve: '900.00' }, percentages: { alriza: 10, reserve: 90 }, owners: [{ id: 1, key: 'alriza', name: 'Alriza' }] } };
 const openForm = jest.fn();
 render(<FinancePayoutsPanel data={{ ...data, distributions: [allocation], payments: [{ id: 'other-pay', project_id: other.id, kind: 'earnings', recipient: 'Other recipient', amount: '500.00', currency: 'PHP' }] }} openForm={openForm} download={jest.fn()} />);
 chooseProject();
 fireEvent.click(screen.getByRole('button', { name: 'Record Payout' }));
 expect(openForm.mock.calls[0][1]).toBe('/allocations/allocation-one/payments');
 expect(screen.queryByText('Other recipient')).not.toBeInTheDocument();
});

test('the payout workflow highlights the combined expenses section in the sidebar', () => {
 render(<WorkspaceNavigation permissions={{ finance: true }} page="finance" section="payouts" />);
 const expenses = screen.getByRole('link', { name: 'Disbursements' });
 expect(expenses).toHaveAttribute('href', '/admin/finance/expenses');
 expect(expenses).toHaveAttribute('aria-current', 'page');
 expect(screen.queryByRole('link', { name: 'Payouts' })).not.toBeInTheDocument();
});

test('the Payouts page calculates for the chosen project and clears the form when the selection changes', async () => {
 const originalFetch = global.fetch;
 global.fetch = jest.fn(async (url, options = {}) => ({ ok: true, json: async () => options.method === 'POST' ? { message: 'Allocation calculated.' } : data }));
 try {
  render(<SimpleFinanceWorkspace token="finance" section="payouts" />);
  await screen.findByLabelText('Solution type');
  chooseProject();
  fireEvent.click(screen.getByRole('button', { name: 'Calculate Payout' }));
  const dialog = screen.getByRole('dialog', { name: 'Calculate project payout' });
  expect(dialog).toHaveAttribute('aria-modal', 'true');
  expect(within(dialog).queryByLabelText('Share recipient')).not.toBeInTheDocument();
  expect(within(dialog).queryByLabelText('Recipient percentage share')).not.toBeInTheDocument();
  const receipt = within(dialog).getByRole('checkbox', {
   name: /first-receipt.*₱1,000.00 collected.*₱890.00 after fees and project expenses/
  });
  expect(receipt).not.toBeChecked();
  fireEvent.click(receipt);
  const preview = screen.getByLabelText('Calculated share preview');
  expect(within(preview).getByText('₱89.00')).toBeInTheDocument();
  expect(within(preview).getAllByText('₱267.00')).toHaveLength(3);
  expect(within(dialog).getByRole('list', { name: 'Approved expenses deducted automatically' })).toHaveTextContent('Project hosting · ₱100.00');
  expect(within(dialog).queryByRole('checkbox', { name: /Project hosting/ })).not.toBeInTheDocument();
  expect(within(dialog).queryByLabelText('Reason / supporting basis')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Save Allocation' }));
  await screen.findByText('Allocation calculated.');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(JSON.parse(fetch.mock.calls.find(([, opts]) => opts.method === 'POST')[1].body).shares).toEqual({ alriza: 10, khalid: 30, paul: 30, reserve: 30 });
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/workspace/projects/first-project/allocations'), expect.objectContaining({ method: 'POST', body: expect.stringContaining('"sourceKeys":["first-receipt"]') }));
  fireEvent.click(screen.getByRole('button', { name: 'Calculate Payout' }));
  fireEvent.change(screen.getByLabelText('Solution type'), { target: { value: 'hybrid' } });
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Calculate project payout' })).not.toBeInTheDocument());
 } finally { global.fetch = originalFetch; }
});

test('calculates a new shareholder’s share using the Master Data split', async () => {
 const previousFetch = global.fetch;
 const payoutSettings = { revision: 3, recipients: [
  { id: 1, key: 'alriza', name: 'Alriza', percentage: 10 },
  { id: 44, key: 'user_44', name: 'Product Lead', percentage: 50 },
  { key: 'reserve', name: 'ZeroOne reserve', percentage: 40 }
 ] };
 global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ ...data, payoutSettings }) }));
 try {
  render(<SimpleFinanceWorkspace token="finance" section="payouts" />);
  await screen.findByLabelText('Solution type');
  chooseProject();
  const shares = within(screen.getByRole('table', { name: 'Shares for this project' }));
  expect(shares.getByRole('rowheader', { name: 'Product Lead' })).toBeInTheDocument();
  expect(shares.queryByRole('rowheader', { name: 'Paul' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Calculate Payout' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Calculate project payout' }));
  fireEvent.click(dialog.getByRole('checkbox', { name: /first-receipt/ }));
  const preview = within(dialog.getByRole('table', { name: 'Calculated share preview' }));
  expect(preview.getByRole('row', { name: 'Product Lead 50% ₱445.00' })).toBeInTheDocument();
  fireEvent.click(dialog.getByRole('button', { name: 'Save Allocation' }));
  await waitFor(() => expect(fetch.mock.calls.some(([, options]) => options.method === 'POST')).toBe(true));
  const [, options] = fetch.mock.calls.find(([, options]) => options.method === 'POST');
  expect(JSON.parse(options.body)).toMatchObject({ shareRevision: 3, shares: { alriza: 10, user_44: 50, reserve: 40 } });
 } finally {
  global.fetch = previousFetch;
 }
});

test('fully paid owner shares cannot be offered for another payout', () => {
 const allocation = { id: 'paid-allocation', project_id: first.id, stage_key: 'setup', basis_amount: '1000.00', deductible_amount: '0.00', net_amount: '1000.00', status: 'approved', snapshot: { amounts: { alriza: '100.00', reserve: '900.00' }, percentages: { alriza: 10, reserve: 90 }, owners: [{ id: 1, key: 'alriza', name: 'Alriza' }] } };
 render(<FinancePayoutsPanel data={{ ...data, distributions: [allocation], payments: [{ id: 'paid-share', project_id: first.id, distribution_id: allocation.id, beneficiary_id: 1, kind: 'earnings', recipient: 'Alriza', amount: '100.00', currency: 'PHP', payment_date: '2026-11-15' }] }} openForm={jest.fn()} download={jest.fn()} />);
 chooseProject();
 expect(screen.queryByRole('button', { name: 'Record Payout' })).not.toBeInTheDocument();
 expect(screen.getByText('Alriza', { selector: 'td' })).toBeInTheDocument();
});

test('payout selection excludes active unpaid projects and unallocated confirmations, and appears after recording a receipt', () => {
 const unpaid = { ...first, id: 'unpaid', clientName: 'Unpaid company', active: true, receipts: [], total: '500000.00' };
 const unallocated = { ...first, id: 'unallocated', clientName: 'Unallocated company', receipts: [{ ...receipt('unallocated', '1000'), allocated: false, accountId: null }] };
 const partial = { ...first, total: '100000.00', receipts: [receipt('partial', '1000.00')] };
 const props = { openForm: jest.fn(), download: jest.fn(), onSelectionChange: jest.fn() };
 const { rerender } = render(<FinancePayoutsPanel {...props} data={{ ...data, projects: [unpaid, unallocated, partial] }} />);
 fireEvent.change(screen.getByLabelText('Solution type'), { target: { value: 'subscription' } });
 expect(screen.queryByRole('option', { name: /Unpaid company/ })).not.toBeInTheDocument();
 expect(screen.queryByRole('option', { name: /Unallocated company/ })).not.toBeInTheDocument();
 expect(screen.getByRole('option', { name: /Example Company/ })).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('Project / solution'), { target: { value: partial.id } });
 const collections = screen.getByRole('heading', { name: 'Collections available for payout' }).closest('section');
 expect(within(collections).getByText('₱1,000.00')).toBeInTheDocument();
 expect(within(collections).queryByText('₱100,000.00')).not.toBeInTheDocument();
 rerender(<FinancePayoutsPanel {...props} data={{ ...data, projects: [{ ...unpaid, receipts: [receipt('new-payment', '1000')] }] }} />);
 expect(screen.getByRole('option', { name: /Unpaid company/ })).toBeInTheDocument();
 expect(screen.getByLabelText('Client / company')).toHaveValue('');
 expect(props.onSelectionChange).toHaveBeenCalled();
});

test('discarding a payout draft releases its payment for recalculation', async () => {
 const originalFetch = global.fetch;
 let discarded = false;
 const allocation = { id: 'draft', project_id: first.id, stage_key: 'setup', status: 'for_review',
  basis_amount: '1000.00', deductible_amount: '110.00', net_amount: '890.00',
  snapshot: { amounts: { reserve: '890.00' }, percentages: { reserve: 100 }, owners: [] } };
 global.fetch = jest.fn(async (url, options = {}) => {
  if (options.method === 'POST') {
   discarded = true;
   return { ok: true, json: async () => ({ message: 'Payout draft discarded.' }) };
  }
  const project = { ...first, receipts: first.receipts.map(row => ({ ...row, eligibleForPayout: discarded })) };
  return { ok: true, json: async () => ({ ...data, projects: [project], distributions: discarded ? [] : [allocation] }) };
 });
 try {
  render(<SimpleFinanceWorkspace token="finance" section="payouts" />);
  await screen.findByLabelText('Solution type');
  chooseProject();
  expect(screen.queryByRole('button', { name: 'Calculate Payout' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Discard Draft' }));
  const dialog = screen.getByRole('dialog', { name: 'Discard payout draft' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Discard Draft' }));
  await screen.findByRole('button', { name: 'Calculate Payout' });
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/allocations/draft/discard'), expect.objectContaining({ method: 'POST' }));
  expect(screen.queryByRole('button', { name: 'Review & Approve' })).not.toBeInTheDocument();
 } finally {
  global.fetch = originalFetch;
 }
});

test('Review & Approve opens a visible popup, submits the selected allocation, and refreshes to Record Payout', async () => {
 const originalFetch = global.fetch;
 let approved = false;
 const allocation = { id: 'review-allocation', project_id: first.id, stage_key: 'setup', basis_amount: '1000.00', deductible_amount: '100.00', net_amount: '900.00', status: 'for_review', snapshot: { stageName: 'Setup fee', amounts: { alriza: '90.00', reserve: '810.00' }, percentages: { alriza: 10, reserve: 90 }, owners: [{ id: 1, key: 'alriza', name: 'Alriza' }] } };
 global.fetch = jest.fn(async (url, init = {}) => {
  if (init.method === 'POST') { approved = true; return { ok: true, json: async () => ({ message: 'Payout allocation approved.' }) }; }
  return { ok: true, json: async () => ({ ...data, distributions: [{ ...allocation, status: approved ? 'approved' : 'for_review' }] }) };
 });
 try {
  render(<SimpleFinanceWorkspace token="finance" section="payouts" />);
  await screen.findByLabelText('Solution type');
  chooseProject();
  fireEvent.click(screen.getByRole('button', { name: 'Review & Approve' }));
  const popup = screen.getByRole('dialog', { name: 'Review payout allocation' });
  expect(popup).toHaveAttribute('aria-modal', 'true');
  const shares = within(within(popup).getByRole('table', { name: 'Shares to approve' }));
  expect(shares.getByRole('row', { name: 'Alriza 10% ₱90.00' })).toBeInTheDocument();
  expect(shares.getByRole('row', { name: 'ZeroOne reserve 90% ₱810.00' })).toBeInTheDocument();
  expect(within(popup).getByLabelText('Approval reason')).toBeRequired();
  fireEvent.change(within(popup).getByLabelText('Approval reason'), { target: { value: 'Verified collected payment and project expenses.' } });
  fireEvent.click(within(popup).getByRole('button', { name: 'Approve Allocation' }));
  await screen.findByText('Payout allocation approved.');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/allocations/review-allocation/approve'), expect.objectContaining({ method: 'POST', body: expect.stringContaining('Verified collected payment and project expenses.') }));
  await screen.findByRole('button', { name: 'Record Payout' });
  expect(screen.queryByRole('button', { name: 'Review & Approve' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Record Payout' }));
  expect(screen.getByRole('dialog', { name: 'Record owner payout' })).toBeInTheDocument();
 } finally { global.fetch = originalFetch; }
});

test('a rejected approval stays open and displays the error next to the entered approval reason', async () => {
 const originalFetch = global.fetch;
 const allocation = { id: 'review-error', project_id: first.id, stage_key: 'setup', basis_amount: '1000.00', deductible_amount: '0.00', net_amount: '1000.00', status: 'for_review', snapshot: { amounts: { alriza: '100.00', reserve: '900.00' }, percentages: { alriza: 10, reserve: 90 }, owners: [{ id: 1, key: 'alriza', name: 'Alriza' }] } };
 global.fetch = jest.fn(async (url, init = {}) => init.method === 'POST' ? { ok: false, json: async () => ({ message: 'Payment sources changed. Recalculate.' }) } : { ok: true, json: async () => ({ ...data, distributions: [allocation] }) });
 try {
  render(<SimpleFinanceWorkspace token="finance" section="payouts" />);
  await screen.findByLabelText('Solution type');
  chooseProject();
  fireEvent.click(screen.getByRole('button', { name: 'Review & Approve' }));
  const popup = screen.getByRole('dialog', { name: 'Review payout allocation' });
  fireEvent.change(within(popup).getByLabelText('Approval reason'), { target: { value: 'Review this allocation' } });
  fireEvent.click(within(popup).getByRole('button', { name: 'Approve Allocation' }));
  expect(await within(popup).findByRole('alert')).toHaveTextContent('Payment sources changed. Recalculate.');
  expect(within(popup).getByLabelText('Approval reason')).toHaveValue('Review this allocation');
  fireEvent.click(within(popup).getByRole('button', { name: 'Close payout review' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 } finally { global.fetch = originalFetch; }
});

test('recording a payout shows the expected balance separately and submits the amount released', async () => {
 const originalFetch = global.fetch;
 const allocation = {
  id: 'release-allocation', project_id: first.id, stage_key: 'setup', status: 'approved',
  snapshot: {
   amounts: { alriza: '100.00', paul: '200.00', reserve: '700.00' },
   percentages: { alriza: 10, paul: 20, reserve: 70 },
   owners: [{ id: 1, key: 'alriza', name: 'Alriza' }, { id: 2, key: 'paul', name: 'Paul' }]
  }
 };
 const priorPayment = { id: 'prior', project_id: first.id, distribution_id: allocation.id, beneficiary_id: 1, kind: 'earnings', currency: 'PHP', amount: '25.00' };
 global.fetch = jest.fn(async (url, init = {}) => ({
  ok: true,
  json: async () => init.method === 'POST' ? { message: 'Payout recorded.' } : { ...data, distributions: [allocation], payments: [priorPayment] }
 }));
 try {
  render(<SimpleFinanceWorkspace token="finance" section="payouts" />);
  await screen.findByLabelText('Solution type');
  chooseProject();
  fireEvent.click(screen.getByRole('button', { name: 'Record Payout' }));
  const popup = within(screen.getByRole('dialog', { name: 'Record owner payout' }));
  const owner = popup.getByLabelText('Owner receiving payment');
  const expected = popup.getByLabelText('Expected amount');
  const actual = popup.getByLabelText('Payout amount actually released');
  expect(within(owner).getByRole('option', { name: 'Alriza', exact: true })).toBeInTheDocument();
  expect(expected).toHaveAttribute('readonly');
  fireEvent.change(owner, { target: { value: '2' } });
  expect(expected).toHaveValue('₱200.00');
  fireEvent.change(owner, { target: { value: '1' } });
  expect(expected).toHaveValue('₱75.00');
  expect(actual).toHaveValue('');
  fireEvent.change(actual, { target: { value: '40.00' } });
  fireEvent.change(popup.getByLabelText('Receiving / paying cash or bank account'), { target: { value: 'bank' } });
  fireEvent.change(popup.getByLabelText('Payout reference'), { target: { value: 'PAYOUT-40' } });
  fireEvent.click(popup.getByRole('button', { name: 'Save record' }));
  await screen.findByText('Payout recorded.');
  const [url, request] = fetch.mock.calls.find(([, init]) => init.method === 'POST');
  expect(url).toContain('/allocations/release-allocation/payments');
  const body = JSON.parse(request.body);
  expect(body).toMatchObject({ ownerId: '1', amount: '40.00' });
  expect(body).not.toHaveProperty('expectedAmount');
 } finally { global.fetch = originalFetch; }
});
