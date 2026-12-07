import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import QuotationsPanel from './QuotationsPanel';
import QuotationDocument from './QuotationDocument';
import ContractDocument from './ContractDocument';
import { defaultBusinessTerms } from '../utils/businessModels.mjs';
const originalFetch = global.fetch;
const originalConfirm = window.confirm;
afterEach(() => { global.fetch = originalFetch; window.confirm = originalConfirm; });
async function editor() {
  window.confirm = jest.fn(() => true);
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [], defaultContractTexts: { project: 'Project contract', pos: 'POS contract', subscription: 'Custom subscription contract', hybrid: 'Hybrid contract' } }) }));
  render(<QuotationsPanel token="test" />);
  await screen.findByText(/No quotations yet/);
}
test('all four models show the right ownership, pricing fields and subscription subtype', async () => {
  await editor();
  expect(screen.getByLabelText('Software ownership').value).toContain('Client owns');
  expect(screen.getByLabelText('Warranty period')).toHaveValue('Three months from the official Go-Live date.');
  expect(screen.getByLabelText('Milestone 1 percentage')).toHaveValue(30);
  expect(screen.getByLabelText('Milestone 2 percentage')).toHaveValue(50);
  expect(screen.getByLabelText('Milestone 3 percentage')).toHaveValue(20);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'solutions' } });
  fireEvent.change(screen.getByLabelText('Subscription solution'), { target: { value: 'pos' } });
  expect(screen.getByLabelText('Quotation type')).toHaveValue('solutions');
  expect(screen.queryByLabelText('Subscription type')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Software ownership').value).toContain('ZeroOne retains');
  expect(screen.queryByLabelText('Milestone 1 percentage')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Monthly subscription (PHP)')).toHaveValue(0);
  expect(screen.queryByLabelText('Item 2 charge type')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'subscription' } });
  expect(screen.queryByLabelText('Subscription solution')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Subscription billing')).toBeDisabled();
  expect(screen.getByLabelText('Payment structure').value).toContain('setup/development fee');
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'hybrid' } });
  expect(screen.getByLabelText('Software ownership').value).toContain('Client owns');
  expect(screen.getByLabelText('Maintenance billing')).toHaveValue('monthly');
  expect(screen.getByLabelText('Maintenance billing')).toBeDisabled();
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Quotation steps' })).getByRole('button', { name: /Pricing & Billing/ }));
  expect(screen.getByRole('button', { name: '+ Add Monthly Maintenance' })).toBeInTheDocument();
  expect(screen.getByLabelText('Contract terms (optional override)')).toHaveValue('Hybrid contract');
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Quotation steps' })).getByRole('button', { name: /Scope & Features/ }));
  expect(screen.getByRole('button', { name: 'Add feature / module' })).toBeInTheDocument();
});
test('hybrid summary and client/PDF preview keep maintenance separate and retain edited terms', async () => {
  await editor();
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'hybrid' } });
  fireEvent.change(screen.getAllByLabelText('Unit price')[0], { target: { value: '10000' } });
  fireEvent.change(screen.getAllByLabelText('Unit price')[1], { target: { value: '1500' } });
  fireEvent.change(screen.getByLabelText('Maintenance and support'), { target: { value: 'Agreed weekday support only.' } });
  fireEvent.change(screen.getByLabelText('Billing commencement'), { target: { value: 'December 1, 2026' } });
  fireEvent.change(screen.getByLabelText('Payment terms'), { target: { value: 'Development fee due at signing.' } });
  expect(screen.getByLabelText('Quotation total')).toHaveTextContent('₱10,000.00');
  expect(screen.getByLabelText('Recurring total')).toHaveTextContent('₱1,500.00 / month');
  const summary = screen.getByRole('region', { name: 'Quotation summary' });
  expect(summary).toHaveTextContent('Maintenance Fee');
  expect(summary).toHaveTextContent('Agreed weekday support only.');
  const preview = screen.getByLabelText('Quotation preview');
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Quotation steps' })).getByRole('button', { name: /Review & Generate/ }));
  expect(within(preview).getByText('Monthly Maintenance Fee Total:')).toBeInTheDocument();
  expect(preview).toHaveTextContent('December 1, 2026');
  expect(preview).toHaveTextContent('Development fee due at signing.');
});
test.each([QuotationDocument, ContractDocument])('business terms and feature scope appear in quotation and contract rendering', Component => {
  const document = { quoteType: 'hybrid', title: 'Hybrid', currency: 'PHP', billingPeriod: 'monthly', items: [{ description: 'Development', quantity: 1, unitPrice: 10000 }, { description: 'Maintenance', chargeType: 'recurring', quantity: 1, unitPrice: 1000 }], businessTerms: { ...defaultBusinessTerms('hybrid'), ownership: 'Client-specific ownership clause.' }, projectFeatures: [{ id: 'report', category: 'Reports', title: 'Sales exports', description: 'CSV by date', status: 'included' }], contractText: 'Hybrid contract', clientName: 'Client', issuedOn: '2026-11-12', validUntil: '2026-11-27', discount: 0, taxRate: 0 };
  render(<Component document={document} />);
  expect(screen.getByRole('region', { name: 'Business model and agreed terms' })).toHaveTextContent('Client-specific ownership clause.');
  expect(screen.getByRole('region', { name: 'Agreed features and scope of work' })).toHaveTextContent('Sales exports');
});

test('ownership and billing rules are automatic and read-only when switching between subscription and hybrid', async () => {
  await editor();
  for (const [type, owner, fee] of [['subscription', 'ZeroOne retains', 'Subscription Fee'], ['hybrid', 'Client owns', 'Maintenance Fee']]) {
    fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: type } });
    for (const label of ['Software ownership', 'Payment structure', 'Subscription / maintenance terms']) expect(screen.getByLabelText(label)).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Software ownership').value).toContain(owner);
    const preview = screen.getByLabelText('Quotation preview');
    expect(preview).toHaveTextContent(owner);
    expect(preview).toHaveTextContent(fee);
  }
});
