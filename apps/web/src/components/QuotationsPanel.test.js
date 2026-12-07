import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import QuotationsPanel from './QuotationsPanel';
import { defaultHardwareTerms, quotationTotals, newQuotation } from '../utils/quotation';
import QuotationDocument from './QuotationDocument';
import ContractDocument from './ContractDocument';

function goToStep(label) { fireEvent.click(within(screen.getByRole('navigation', { name: 'Quotation steps' })).getByRole('button', { name: new RegExp(label) })); }

const originalFetch = global.fetch;
const originalClipboard = navigator.clipboard;
afterEach(() => { global.fetch = originalFetch; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: originalClipboard }); });

test('existing client selector fills saved identity while preserving the chosen quotation category', async () => {
  const saved = { id: 'a'.repeat(64), type: 'subscription', clientName: 'Example Client Incorporated', clientEmail: 'client@example.test', clientAddress: 'Saved business address', contactPerson: 'Saved Contact', isActive: true };
  global.fetch = jest.fn(async url => ({ ok: true, json: async () => url.endsWith('/clients/directory') ? { clients: [saved, { ...saved, id: 'b'.repeat(64), clientName: 'Inactive client', isActive: false }] } : { quotations: [], total: 0, defaultContractTexts: {} } }));
  render(<QuotationsPanel token="test-session" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'project' } });
  fireEvent.click(screen.getByLabelText('Existing client'));
  expect(await screen.findByRole('option', { name: /Example Client Incorporated/ })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: /Inactive client/ })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Saved client'), { target: { value: saved.id } });
  const type = screen.getByLabelText('Quotation type');
  expect(type).toHaveValue('project');
  expect(type.closest('label').parentElement).toBe(screen.getByLabelText('Saved client').closest('label').parentElement);
  expect(screen.getByLabelText('Client / company name')).toHaveValue(saved.clientName);
  expect(screen.getByLabelText('Client / company name')).toHaveAttribute('readonly');
  expect(screen.getByLabelText('Client email')).toHaveValue(saved.clientEmail);
  expect(screen.getByLabelText('Client address')).toHaveValue(saved.clientAddress);
  fireEvent.click(screen.getByLabelText('Existing client'));
  expect(screen.queryByLabelText('Saved client')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Client / company name')).not.toHaveAttribute('readonly');
  expect(screen.getByLabelText('Client / company name')).toHaveValue('');
  expect(screen.getByLabelText('Client email')).toHaveValue('');
  expect(screen.getByLabelText('Client address')).toHaveValue('');
});

test('quotation setup pairs the solution with its type and the POS client with its purpose', async () => {
  const client = { id: 'a'.repeat(64), clientName: 'Saved Company', clientEmail: 'saved@example.test' };
  const pos = { id: 4, clientName: 'POS Company', clientEmail: 'pos@example.test', title: 'Cloud-Based POS System',
    currentAmount: 1699, latestRecurringTotal: 1699, currency: 'PHP', rateHistory: [] };
  global.fetch = jest.fn(async url => ({ ok: true, json: async () => url.endsWith('/clients/directory') ? { clients: [client] } :
    url.endsWith('/pos-subscriptions') ? { subscriptions: [pos] } : { quotations: [], total: 0 } }));
  render(<QuotationsPanel token="test-session" />);
  await screen.findByText(/No quotations yet/);
  const setup = screen.getByRole('region', { name: 'Quotation setup' });
  const existing = within(setup).getByRole('checkbox', { name: 'Existing client' });
  const type = within(setup).getByLabelText('Quotation type');
  expect(existing).not.toBeChecked();
  expect(existing).toBeDisabled();
  expect(type).toHaveValue('');
  expect(screen.getByLabelText('Project / quotation title')).toBeDisabled();
  expect(screen.getByRole('button', { name: /Next: Scope/ })).toBeDisabled();
  fireEvent.change(type, { target: { value: 'solutions' } });
  const solution = within(setup).getByLabelText('Subscription solution');
  expect(solution).toHaveValue('');
  expect(within(setup).getByRole('option', { name: 'Choose a subscription solution' })).toHaveProperty('selected', true);
  expect(screen.getByLabelText('Project / quotation title')).toBeDisabled();
  fireEvent.change(solution, { target: { value: 'pos' } });
  expect(type.closest('label').parentElement).toBe(solution.closest('label').parentElement);
  const purpose = within(setup).getByLabelText('Quotation purpose');
  expect(purpose).toHaveValue('new');
  expect(purpose.closest('label').parentElement).toBe(within(setup).getByLabelText('Subscription billing').closest('label').parentElement);
  expect(within(setup).queryByRole('checkbox', { name: 'Existing client' })).not.toBeInTheDocument();
  expect(within(setup).queryByLabelText('Select client')).not.toBeInTheDocument();
  expect(Array.from(purpose.options).map(option => option.label)).toEqual(['New client', 'Existing client', 'Upgrade Current Solution']);
  fireEvent.change(purpose, { target: { value: 'existing' } });
  await screen.findByRole('option', { name: /Saved Company/ });
  const picker = within(setup).getByLabelText('Select client');
  expect(purpose.closest('label').parentElement).toBe(picker.closest('label').parentElement);
  expect(purpose.closest('label').parentElement).not.toBe(within(setup).getByLabelText('Subscription billing').closest('label').parentElement);
  fireEvent.change(picker, { target: { value: client.id } });
  expect(screen.getByLabelText('Client / company name')).toHaveValue('Saved Company');
  await waitFor(() => expect(screen.queryByLabelText('POS subscription')).not.toBeInTheDocument());
  fireEvent.change(solution, { target: { value: 'sync_court' } });
  expect(within(setup).queryByRole('checkbox', { name: 'Existing client' })).not.toBeInTheDocument();
  expect(purpose).toHaveValue('new');
  expect(screen.queryByLabelText('Select client')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Client / company name')).toHaveValue('');
});

test('the upgrade purpose lists only eligible POS clients and requires linking their subscription', async () => {
  const posClient = { id: 'a'.repeat(64), clientName: 'POS Company', clientEmail: 'pos@example.test' };
  const otherClient = { id: 'b'.repeat(64), clientName: 'Other Company', clientEmail: 'other@example.test' };
  const inactiveClient = { id: 'c'.repeat(64), clientName: 'Inactive Company', clientEmail: 'inactive@example.test', isActive: false };
  const pos = { id: 'project-1', projectId: 'project-1', clientId: posClient.id, title: 'Main Branch',
    currentAmount: 1699, latestRecurringTotal: 1699, currency: 'PHP', rateHistory: [] };
  global.fetch = jest.fn(async url => ({ ok: true, json: async () => url.endsWith('/clients/directory')
    ? { clients: [posClient, otherClient, inactiveClient] } : url.endsWith('/pos-subscriptions')
      ? { subscriptions: [pos, { ...pos, id: 'project-2', clientId: inactiveClient.id }] } : { quotations: [], total: 0 } }));
  render(<QuotationsPanel token="test-session" />);
  await screen.findByText(/No quotations yet/);
  const type = screen.getByLabelText('Quotation type');
  expect(within(type).queryByRole('option', { name: 'Upgrade Current Solution' })).not.toBeInTheDocument();
  fireEvent.change(type, { target: { value: 'solutions' } });
  fireEvent.change(screen.getByLabelText('Subscription solution'), { target: { value: 'pos' } });
  expect(screen.queryByLabelText('Select client')).not.toBeInTheDocument();
  const purpose = screen.getByLabelText('Quotation purpose');
  fireEvent.change(purpose, { target: { value: 'upgrade' } });
  const picker = screen.getByLabelText('Select client');
  await within(picker).findByRole('option', { name: /POS Company/ });
  expect(within(picker).queryByRole('option', { name: /Other Company|Inactive Company/ })).not.toBeInTheDocument();
  fireEvent.change(picker, { target: { value: posClient.id } });
  const subscription = screen.getByLabelText('POS subscription');
  expect(subscription).toBeRequired();
  expect(within(subscription).queryByRole('option', { name: 'New POS subscription' })).not.toBeInTheDocument();
  fireEvent.change(subscription, { target: { value: pos.id } });
  expect(screen.getByLabelText('Current monthly subscription (PHP)')).toHaveValue(1699);
  expect(screen.getByLabelText('Agreed upgrade effective date')).toBeRequired();

  fireEvent.change(purpose, { target: { value: 'existing' } });
  expect(type).toHaveValue('solutions');
  expect(screen.getByLabelText('Subscription solution')).toHaveValue('pos');
  const regularPicker = screen.getByLabelText('Select client');
  await waitFor(() => expect(regularPicker).toBeEnabled());
  expect(within(regularPicker).getByRole('option', { name: /Other Company/ })).toBeEnabled();
  expect(within(regularPicker).getByRole('option', { name: /Inactive Company/ })).toBeDisabled();
  fireEvent.change(regularPicker, { target: { value: posClient.id } });
  expect(screen.queryByLabelText('POS subscription')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Monthly subscription (PHP)')).toHaveValue(0);
});

test.each(['project', 'subscription'])('a %s upgrade can select a project from the chosen client and clears when the client changes', async quoteType => {
  const clients = [
    { id: 'a'.repeat(64), clientName: 'Example Client', clientEmail: 'one@example.test' },
    { id: 'b'.repeat(64), clientName: 'Second Client', clientEmail: 'two@example.test' }
  ];
  global.fetch = jest.fn(async url => ({ ok: true, json: async () =>
    url.endsWith('/clients/directory') ? { clients } :
      url.endsWith(`/${clients[0].id}/quotation-projects`) ? { projects: [{ id: 'assist', title: 'Assist Vertical' }] } :
        { quotations: [], projects: [], total: 0 }
  }));
  render(<QuotationsPanel token="test-session" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: quoteType } });
  fireEvent.click(screen.getByLabelText('Existing client'));
  await screen.findByRole('option', { name: /Example Client/ });
  fireEvent.change(screen.getByLabelText('Saved client'), { target: { value: clients[0].id } });
  expect(screen.getByLabelText('Quotation for')).toHaveValue('new');
  fireEvent.change(screen.getByLabelText('Quotation for'), { target: { value: 'upgrade' } });
  await screen.findByRole('option', { name: 'Assist Vertical' });
  const upgradePicker = screen.getByLabelText(quoteType === 'subscription' ? 'Custom subscription solution' : 'Existing project');
  fireEvent.change(upgradePicker, { target: { value: 'assist' } });
  expect(upgradePicker).toHaveValue('assist');
  if (quoteType === 'subscription') expect(screen.queryByLabelText('Existing project')).not.toBeInTheDocument();
  if (quoteType === 'subscription') {
    const currentAmount = screen.getByLabelText('Current monthly subscription (PHP)');
    const additionalAmount = screen.getByLabelText('Additional monthly subscription (PHP)');
    fireEvent.change(currentAmount, { target: { value: '2500' } });
    fireEvent.change(additionalAmount, { target: { value: '500' } });
    expect(screen.getByLabelText('Recurring total')).toHaveTextContent('₱3,000.00 / month');
  }
  await waitFor(() => expect(screen.getByLabelText('Saved client')).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Saved client'), { target: { value: clients[1].id } });
  expect(screen.getByLabelText('Quotation for')).toHaveValue('new');
  fireEvent.change(screen.getByLabelText('Quotation for'), { target: { value: 'upgrade' } });
  await screen.findByRole('option', { name: 'No eligible projects found' });
  expect(screen.queryByRole('option', { name: 'Assist Vertical' })).not.toBeInTheDocument();
});

test('quotation preview uses rounded line totals and tax after discount', () => {
  expect(quotationTotals({ items: [{ quantity: 2, unitPrice: 12500.25 }], discount: 1000, taxRate: 12 }))
    .toMatchObject({ subtotal: 25000.5, tax: 2880.06, total: 26880.56 });
  expect(quotationTotals({ items: [{ quantity: 1.5, unitPrice: 10.01 }], discount: 0, taxRate: 0 }).total).toBe(15.02);
});

test('selecting an existing client does not load their previous system or overwrite the new quotation', async () => {
  const saved = { id: 'a'.repeat(64), type: 'subscription', clientName: 'Existing company', clientEmail: 'client@example.test', clientAddress: 'Saved address', contactPerson: 'Saved Person', isActive: true, systemId: 'old-system', billingProfile: { title: 'Old agreement', monthlyFee: 4500 }, contractText: 'Previous contract terms' };
  global.fetch = jest.fn(async url => ({ ok: true, json: async () => url.endsWith('/clients/directory') ? { clients: [saved] } : url.includes('/subscription-systems') ? { systems: [{ id: 'old-system', name: 'Old client system', category: 'custom', showInBilling: true }, { id: 'new-system', name: 'New quotation system', category: 'custom', showInBilling: true }] } : { quotations: [], total: 0, defaultContractTexts: {} } }));
  render(<QuotationsPanel token="test-session" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'subscription' } });
  fireEvent.change(screen.getByLabelText('Project / quotation title'), { target: { value: 'New client request' } });
  await screen.findByRole('option', { name: 'New quotation system' });
  fireEvent.click(screen.getByLabelText('Existing client'));
  await screen.findByRole('option', { name: /Existing company/ });
  fireEvent.change(screen.getByLabelText('Saved client'), { target: { value: saved.id } });
  expect(screen.getByLabelText('Custom subscription solution')).toHaveValue('');
  expect(screen.getByLabelText('Project / quotation title')).toHaveValue('New client request');
  expect(screen.getByLabelText('Client / company name')).toHaveValue(saved.clientName);
  expect(screen.queryByText('Previous contract terms')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Custom subscription solution'), { target: { value: 'new-system' } });
  fireEvent.change(screen.getByLabelText('Saved client'), { target: { value: saved.id } });
  expect(screen.getByLabelText('Custom subscription solution')).toHaveValue('new-system');
});

test('mixed POS pricing keeps setup and add-ons separate from the subscription', () => {
  const doc = { quoteType: 'pos', billingPeriod: 'monthly', items: [{ description: 'Setup', chargeType: 'setup', quantity: 1, unitPrice: 10000 }, { description: 'Extra reports', chargeType: 'addon', quantity: 1, unitPrice: 2000 }, { description: 'POS plan', chargeType: 'recurring', quantity: 1, unitPrice: 1500 }], discount: 500, taxRate: 12, currency: 'PHP' };
  expect(quotationTotals(doc)).toMatchObject({ total: 12880, recurringTotal: 1680, subtotal: 12000, recurringTax: 180 });
  render(<QuotationDocument document={doc} reference="POS-TEST" />);
  expect(screen.queryByText('Setup fee · one-time')).not.toBeInTheDocument();
  expect(screen.getByText('Additional feature · one-time')).toBeInTheDocument();
  expect(screen.getByText('One-time total:')).toBeInTheDocument();
  expect(screen.getByText('₱1,680/month')).toBeInTheDocument();
});

test('choosing a quotation category and subscription solution loads its own saved contract', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [], total: 0, defaultContractText: 'One-time payment agreement', defaultContractTexts: { project: 'One-time payment agreement', subscription: 'Subscription agreement', pos: 'POS agreement' } }) }));
  render(<QuotationsPanel token="test-session" />);
  fireEvent.change(screen.getByLabelText('After the client accepts'), { target: { value: 'full' } });
  await waitFor(() => expect(screen.getByLabelText('Contract terms (optional override)')).toHaveValue('One-time payment agreement'));
  expect(screen.getByRole('option', { name: 'Custom Development' })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'Subscription-Based Solutions' })).toBeInTheDocument();
  expect(within(screen.getByLabelText('Quotation type')).getAllByRole('option')).toHaveLength(5);
  expect(screen.getByRole('option', { name: 'Custom Subscription Systems' })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'Hybrid Solutions' })).toBeInTheDocument();
  expect(screen.queryByLabelText('Subscription solution')).not.toBeInTheDocument();
  expect(screen.getByText('Saved one-time payment contract loaded.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'subscription' } });
  expect(screen.getByLabelText('Contract terms (optional override)')).toHaveValue('Subscription agreement');
  expect(screen.queryByLabelText('Subscription solution')).not.toBeInTheDocument();
  expect(screen.getByText('Saved subscription contract loaded.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Project / quotation title'), { target: { value: 'Old quote' } });
  fireEvent.change(screen.getByLabelText('Client / company name'), { target: { value: 'Previous client' } });
  fireEvent.change(screen.getByLabelText('Project timeline'), { target: { value: '8 weeks' } });
  fireEvent.change(screen.getByLabelText('Monthly subscription (PHP)'), { target: { value: '25000' } });
  goToStep('Pricing & Billing');
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'solutions' } });
  fireEvent.change(screen.getByLabelText('Subscription solution'), { target: { value: 'pos' } });
  expect(screen.getByLabelText('Project / quotation title')).toBeVisible();
  expect(screen.getByLabelText('Project / quotation title')).toHaveValue('Cloud-Based POS System');
  expect(screen.getByLabelText('Client / company name')).toHaveValue('');
  expect(screen.getByLabelText('Project timeline')).toHaveValue('');
  expect(screen.getByLabelText('Monthly subscription (PHP)')).toHaveValue(0);
  expect(screen.getByLabelText('Contract terms (optional override)')).toHaveValue('POS agreement');
  expect(screen.getByLabelText('Subscription solution')).toHaveValue('pos');
  expect(screen.getByRole('option', { name: 'Sync Court - Booking System' })).toBeInTheDocument();
});

test('a subscription uses feature prices and a separate recurring fee without duplicate line items', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [], total: 0, defaultContractTexts: { project: 'Project terms', subscription: 'Subscription terms' } }) }));
  render(<QuotationsPanel token="test-session" />);
  fireEvent.change(screen.getByLabelText('After the client accepts'), { target: { value: 'full' } });
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'subscription' } });
  expect(screen.queryByLabelText('Item 1 charge type')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Unit price')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Subscription payment commencement')).toHaveValue('After the official system go-live date.');
  goToStep('Pricing & Billing');
  expect(screen.queryByRole('table', { name: 'One-time feature charges' })).not.toBeInTheDocument();
  goToStep('Scope & Features');
  fireEvent.click(screen.getByRole('button', { name: 'Add feature / module' }));
  fireEvent.change(screen.getByLabelText('Feature 1 price (PHP)'), { target: { value: '5000' } });
  fireEvent.change(screen.getByLabelText('1. Feature'), { target: { value: 'Setup Fee' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add feature / module' }));
  fireEvent.change(screen.getByLabelText('2. Feature'), { target: { value: 'Payment Integration' } });
  fireEvent.change(screen.getByLabelText('Feature 2 price (PHP)'), { target: { value: '2000' } });
  goToStep('Pricing & Billing');
  const charges = within(screen.getByRole('table', { name: 'One-time feature charges' }));
  expect(charges.getByRole('row', { name: 'Setup Fee ₱5,000.00' })).toBeInTheDocument();
  expect(charges.getByRole('row', { name: 'Payment Integration ₱2,000.00' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Monthly subscription (PHP)'), { target: { value: '1500' } });
  expect(screen.getByLabelText('Quotation total')).toHaveTextContent('₱7,000.00');
  expect(screen.getByLabelText('Recurring total')).toHaveTextContent('₱1,500.00 / month');
  fireEvent.change(screen.getByLabelText('Additional monthly subscription (PHP)'), { target: { value: '250' } });
  expect(screen.getByLabelText('Quotation total')).toHaveTextContent('₱7,000.00');
  expect(screen.getByLabelText('Recurring total')).toHaveTextContent('₱1,750.00 / month');
  goToStep('Review & Generate');
  const preview = within(screen.getByRole('region', { name: 'Quotation preview' }));
  const scope = within(preview.getByRole('region', { name: 'Agreed features and scope of work' }));
  const setupHeading = scope.getByRole('heading', { name: 'Setup Fee' });
  const paymentHeading = scope.getByRole('heading', { name: 'Payment Integration' });
  expect(setupHeading.nextElementSibling).toHaveTextContent('PHP 5,000');
  expect(paymentHeading.nextElementSibling).toHaveTextContent('PHP 2,000');
  expect(preview.getAllByText('PHP 5,000')).toHaveLength(1);
  expect(preview.getAllByText('PHP 2,000')).toHaveLength(1);
  expect(preview.queryByText('Setup fee · one-time')).not.toBeInTheDocument();
  expect(preview.queryByRole('cell', { name: 'PHP 0' })).not.toBeInTheDocument();
  expect(preview.queryByRole('row', { name: 'Setup Fee PHP 5,000' })).not.toBeInTheDocument();
  expect(preview.queryByRole('row', { name: 'Payment Integration PHP 2,000' })).not.toBeInTheDocument();
  expect(preview.getByText('One-time total:').nextElementSibling).toHaveTextContent('PHP 7,000');
});

test('new save resets the form, opens a copy-link popup, and keeps edits on later updates', async () => {
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  let stored;
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) };
    if (options.method) {
      stored = { id: 1, reference: 'ZO-2026-00001', sharePath: '/quotation/saved-client-link', document: JSON.parse(options.body).document };
      stored.document.total = quotationTotals(stored.document).total;
      return { ok: true, json: async () => ({ quotation: stored }) };
    }
    return { ok: true, json: async () => ({ quotations: stored ? [stored] : [], total: stored ? 1 : 0 }) };
  });
  render(<QuotationsPanel token="test-session" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'project' } });
  goToStep('Review & Generate');
  expect(screen.getByRole('button', { name: 'Print / Save PDF' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Project / quotation title'), { target: { value: 'Business website' } });
  fireEvent.change(screen.getByLabelText('Client / company name'), { target: { value: 'Example client' } });
  goToStep('Pricing & Billing');
  fireEvent.change(screen.getByLabelText('Project amount (PHP)'), { target: { value: '5000' } });
  goToStep('Scope & Features');
  fireEvent.click(screen.getByRole('button', { name: 'Add feature / module' }));
  fireEvent.change(screen.getByLabelText('Sub feature', { exact: true }), { target: { value: 'Customer pages' } });
  fireEvent.change(screen.getByLabelText('Project timeline'), { target: { value: '10–12 weeks' } });
  goToStep('Review & Generate');
  fireEvent.click(screen.getByRole('button', { name: 'Save Quotation' }));
  await screen.findByText('ZO-2026-00001 saved successfully.');
  expect(screen.getByRole('dialog', { name: 'Your client link is ready' })).toBeInTheDocument();
  expect(screen.getByLabelText('Client quotation link')).toHaveValue(`${window.location.origin}/quotation/saved-client-link`);
  fireEvent.click(screen.getByRole('button', { name: 'Copy Link' }));
  await screen.findByText('Client link copied.');
  expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/quotation/saved-client-link`);
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.getByLabelText('Client / company name')).toHaveValue('');
  expect(screen.getByLabelText('Project / quotation title')).toHaveValue('');
  expect(screen.getByLabelText('Project amount (PHP)')).toHaveValue('0');
  const list = screen.getByRole('complementary', { name: 'Saved quotations' });
  fireEvent.click(within(list).getByText('Recent saved quotations'));
  fireEvent.click(await within(list).findByRole('button', { name: /ZO-2026-00001/ }));
  expect(screen.getByLabelText('Client / company name')).toHaveValue('Example client');
  expect(screen.getByLabelText('Sub feature', { exact: true })).toHaveValue('Customer pages');
  expect(screen.getByLabelText('Project amount (PHP)')).toHaveValue('5000');
  expect(screen.getByLabelText('Project timeline')).toHaveValue('10–12 weeks');
  fireEvent.change(screen.getByLabelText('Client / company name'), { target: { value: 'Updated client' } });
  goToStep('Review & Generate');
  expect(screen.getByRole('button', { name: 'Print / Save PDF' })).toBeDisabled();
  goToStep('Review & Generate');
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/quotations/1'), expect.objectContaining({ method: 'PUT' })));
  await screen.findByText('ZO-2026-00001 saved successfully.');
  expect(stored.document.clientName).toBe('Updated client');
  expect(stored.document.clientFlow).toBe('full');
  expect(screen.getByLabelText('Client / company name')).toHaveValue('Updated client');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('a saved Custom Development quotation places its fee amount beside the first feature', () => {
  const document = { ...newQuotation(), title: 'Custom project', clientName: 'Client',
    items: [{ description: 'Setup fee', chargeType: 'setup', quantity: 1, unitPrice: 0 },
      { description: 'Subscription Fee', chargeType: 'one_time', quantity: 1, unitPrice: 199999.80 }],
    projectFeatures: [{ id: 'reports', title: 'Reports', category: 'Dashboard', status: 'included' }] };
  render(<QuotationDocument document={document} reference="ZO-TEST" />);
  const scope = within(screen.getByRole('region', { name: 'Agreed features and scope of work' }));
  const firstFeature = scope.getByRole('heading', { name: 'Dashboard' });
  expect(scope.getByText('PHP 199,999.80').parentElement).toBe(firstFeature.parentElement);
  expect(scope.getByText('Reports')).toBeInTheDocument();
  expect(screen.queryByText('Project fee')).not.toBeInTheDocument();
  expect(screen.queryByText('Subscription Fee')).not.toBeInTheDocument();
});

test('print document follows the branded two-column quotation layout', () => {
  render(<QuotationDocument reference="ZO-2026-00012" document={{
    title: 'Custom E-Commerce Platform', clientName: 'Grip Hub Ph',
    issuedOn: '2026-07-03', validUntil: '2026-08-03', currency: 'PHP',
    items: [{ description: 'Custom E-Commerce Platform', quantity: 1, unitPrice: 218000,
      scope: [{ title: 'Customer Website Pages', details: 'Home page, About us, Shop' }] }],
    discount: 0, taxRate: 0, timeline: '10–12 weeks', notes: ''
  }} />);
  expect(screen.getByRole('img', { name: 'ZeroOne Information Technology Inc.' })).toBeInTheDocument();
  expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Description', 'Amount']);
  expect(screen.getByText('July 03, 2026', { exact: false })).toBeInTheDocument();
  expect(screen.getByText('Customer Website Pages')).toBeInTheDocument();
  expect(screen.getByText('Home page, About us, Shop')).toBeInTheDocument();
  expect(screen.getAllByText('PHP 218,000.00')).toHaveLength(2);
  expect(screen.getByText(/10–12 weeks/)).toBeInTheDocument();
  expect(screen.getByText('*** NOTHING FOLLOWS ***')).toBeInTheDocument();
});

test('reports save failures without claiming the quotation was saved', async () => {
  global.fetch = jest.fn(async (url, options = {}) => options.method ?
    { ok: false, json: async () => ({ message: 'Please sign in again.' }) } :
    { ok: true, json: async () => ({ quotations: [], total: 0 }) });
  render(<QuotationsPanel token="expired" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'project' } });
  fireEvent.change(screen.getByLabelText('Project / quotation title'), { target: { value: 'Test project' } });
  fireEvent.change(screen.getByLabelText('Client / company name'), { target: { value: 'Test client' } });
  fireEvent.change(screen.getByLabelText('Project timeline'), { target: { value: '10–12 weeks' } });
  goToStep('Review & Generate');
  fireEvent.submit(screen.getByRole('button', { name: 'Save Quotation' }).closest('form'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Please sign in again.');
  goToStep('Review & Generate');
  expect(screen.getByRole('button', { name: 'Print / Save PDF' })).toBeDisabled();
});

test.each([
  { editing: false, clientFlow: 'quotation_only' }, { editing: true, clientFlow: 'quotation_only' },
  { editing: false, clientFlow: 'full' }, { editing: true, clientFlow: 'full' }
])('POS $clientFlow save clears the form and opens the client-link popup (editing: $editing)', async ({ editing, clientFlow }) => {
  const before = window.location.pathname + window.location.search;
  window.history.replaceState({}, '', editing ? '/admin/quotations?id=197' : '/admin/quotations');
  let stored = editing ? { id: 197, reference: 'ZO-2026-00197', documentVersion: 'saved-pos', sharePath: '/quotation/saved-pos-link', document: { ...newQuotation(), quoteType: 'pos', posPurpose: 'new', clientFlow, title: 'Saved POS', clientName: 'Existing client', clientAddress: 'Old address', items: [{ description: 'Setup', chargeType: 'setup', quantity: 1, unitPrice: 5000 }], acceptancePolicy: clientFlow === 'full' ? { version: 2 } : undefined } } : null;
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) };
    if (url.endsWith('/payments')) return { ok: true, json: async () => ({ payments: [], paymentStatus: 'unpaid' }) };
    if (url.endsWith('/payment-proofs')) return { ok: true, json: async () => ({ proofs: [] }) };
    if (options.method === 'POST' || options.method === 'PUT') {
      const document = JSON.parse(options.body).document;
      stored = { id: 197, reference: 'ZO-2026-00197', documentVersion: 'saved-pos', sharePath: '/quotation/saved-pos-link', document: { ...document, ...quotationTotals(document), acceptancePolicy: clientFlow === 'full' ? { version: 2 } : undefined } };
      return { ok: true, json: async () => ({ quotation: stored }) };
    }
    if (url.endsWith('/197')) return { ok: true, json: async () => ({ quotation: stored }) };
    return { ok: true, json: async () => ({ quotations: stored ? [stored] : [], defaultContractTexts: { pos: 'POS template terms' }, defaultPaymentInstructions: 'Default bank instructions' }) };
  });
  try {
    render(<QuotationsPanel token="admin-token" />);
    if (editing) await screen.findByDisplayValue('Saved POS');
    else { await screen.findByText(/No quotations yet/); fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'solutions' } }); fireEvent.change(screen.getByLabelText('Subscription solution'), { target: { value: 'pos' } }); }
    fireEvent.change(screen.getByLabelText('After the client accepts'), { target: { value: clientFlow } });
    fireEvent.change(screen.getByLabelText('Project / quotation title'), { target: { value: 'POS for next client' } });
    fireEvent.change(screen.getByLabelText('Client / company name'), { target: { value: 'New POS client' } });
    fireEvent.change(screen.getByLabelText('Client address'), { target: { value: '123 Client Street' } });
    fireEvent.change(screen.getByLabelText('Project timeline'), { target: { value: '10–12 weeks' } });
    fireEvent.change(screen.getByLabelText('Monthly subscription (PHP)'), { target: { value: '1699' } });
    fireEvent.change(screen.getByLabelText('Additional monthly subscription (PHP)'), { target: { value: '250' } });
    fireEvent.change(screen.getByLabelText('Additional monthly subscription description (optional)'), { target: { value: 'Extended storage' } });
    goToStep('Scope & Features');
    fireEvent.click(screen.getByRole('button', { name: 'Add feature / module' }));
    fireEvent.change(screen.getByLabelText('Sub feature', { exact: true }), { target: { value: 'POS configuration' } });
    fireEvent.change(screen.getByLabelText('Feature 1 price (PHP)'), { target: { value: '38000' } });
  goToStep('Review & Generate');
    fireEvent.submit(screen.getByRole('button', { name: editing ? 'Save Changes' : 'Save Quotation' }).closest('form'));
    await screen.findByText('ZO-2026-00197 saved successfully.');
    expect(stored.document.clientName).toBe('New POS client');
    expect(stored.document.clientFlow).toBe(clientFlow);
    expect(Number(stored.document.items[0].unitPrice)).toBe(editing ? 5000 : 0);
    expect(stored.document.projectFeatures[0].price).toBe('38000');
    expect(stored.document.items.find(item => item.chargeType === 'recurring').unitPrice).toBe('1699');
    expect(stored.document.items.find(item => item.subscriptionRole === 'additional')).toMatchObject({
      description: 'Extended storage', unitPrice: '250'
    });
    expect(stored.document.recurringTotal).toBe(1949);
    expect(stored.document.items[0].description).toBe(editing ? 'Setup' : 'Setup fee');
    expect(screen.getByLabelText('Quotation type')).toHaveValue('');
    expect(screen.getByLabelText('Client / company name')).toBeDisabled();
    expect(screen.getByLabelText('Client / company name')).toHaveValue('');
    expect(screen.getByLabelText('Client address')).toHaveValue('');
    expect(screen.getByLabelText('Project / quotation title')).toHaveValue('');
    expect(screen.queryByLabelText('Item 1 description')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Unit price')).not.toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Quotation steps' })).getByRole('button', { name: /Review & Generate/ })).toBeDisabled();
    expect(screen.queryByRole('region', { name: 'Contract acceptance and status' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Your client link is ready' })).toBeInTheDocument();
    expect(screen.getByLabelText('Client quotation link')).toHaveValue(`${window.location.origin}/quotation/saved-pos-link`);
    expect(window.location.search).toBe('');
  } finally { window.history.replaceState({}, '', before); }
});

test('new quotations follow the selected PDF and can switch back to the kept default contract', async () => {
  const pdf = { id:'12345678-1234-4234-8234-123456789012', fileName:'Selected contract.pdf', pageCount:2, byteLength:1000, sha256:'a'.repeat(64) };
  global.fetch = jest.fn(async()=>({ok:true,json:async()=>({quotations:[],defaultContractText:'My saved default',defaultContractTexts:{project:'My saved default'},defaultContracts:{project:{source:'pdf',pdf}}})}));
  render(<QuotationsPanel token="admin-token" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'project' } });
  fireEvent.change(screen.getByLabelText('After the client accepts'), { target: { value: 'full' } });
  await screen.findByText('Selected contract.pdf');
  expect(screen.getByLabelText('Contract source')).toHaveValue('pdf');
  expect(screen.queryByLabelText('Contract terms (optional override)')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Contract source'),{target:{value:'default'}});
  expect(screen.getByLabelText('Contract terms (optional override)')).toHaveValue('My saved default');
  fireEvent.change(screen.getByLabelText('Contract source'),{target:{value:'pdf'}});
  expect(screen.getByText('Selected contract.pdf')).toBeInTheDocument();
});

test('new quotations load editable default payment instructions and preserve edits', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [], defaultPaymentInstructions: 'Bank: AUB\nAccount number: 310-11-003883-1' }) }));
  render(<QuotationsPanel token="test-session" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'project' } });
  fireEvent.change(screen.getByLabelText('After the client accepts'), { target: { value: 'full' } });
  const field = screen.getByLabelText('Bank / payment instructions');
  await waitFor(() => expect(field).toHaveValue('Bank: AUB\nAccount number: 310-11-003883-1'));
  fireEvent.change(field, { target: { value: 'Client-specific instructions' } });
  expect(field).toHaveValue('Client-specific instructions');
});


test('Custom Development uses project pricing and milestones while legacy milestone line items still print', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [] }) }));
  render(<QuotationsPanel token="test-session" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'project' } });
  goToStep('Pricing & Billing');
  expect(screen.getByLabelText('Project amount (PHP)')).toBeVisible();
  expect(screen.getByRole('region', { name: 'Project payment milestones' })).toBeVisible();
  expect(screen.queryByLabelText('Item 1 charge type')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '+ Add Item' })).not.toBeInTheDocument();
  const doc = { items: [{ description: 'Development completion', chargeType: 'milestone', quantity: 1, unitPrice: 7000 }], currency: 'PHP', discount: 0, taxRate: 0 };
  expect(quotationTotals(doc)).toMatchObject({ total: 7000, recurringTotal: 0, hasRecurring: false });
  const preview = render(<QuotationDocument document={doc} reference="MILESTONE-TEST" />);
  expect(within(preview.container).getByText('Milestone payment')).toBeInTheDocument();
  expect(within(preview.container).queryByText('Additional feature · one-time')).not.toBeInTheDocument();
});

test('leaving Create Quotation resets its fields and wizard step', async () => {
  global.fetch = jest.fn(async (url) => ({ ok: true, json: async () => url.includes('/billing') ? { subscriptions: [], statements: [], total: 0 } : { quotations: [], total: 0 } }));
  render(<QuotationsPanel token="test-session" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'project' } });
  fireEvent.change(screen.getByLabelText('Project / quotation title'), { target: { value: 'Discard this draft' } });
  fireEvent.change(screen.getByLabelText('Client / company name'), { target: { value: 'Draft client' } });
  goToStep('Pricing & Billing');
  fireEvent.change(screen.getByLabelText('Project amount (PHP)'), { target: { value: '25000' } });
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Create Quotation' }), { key: 'End' });
  expect(screen.queryByRole('tab', { name: 'Billing' })).not.toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Quotation List' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Quotation List' }), { key: 'ArrowRight' });
  expect(screen.getByLabelText('Quotation type')).toHaveValue('');
  expect(screen.getByLabelText('Project / quotation title')).toBeVisible();
  expect(screen.getByLabelText('Project / quotation title')).toHaveValue('');
  expect(screen.getByLabelText('Client / company name')).toHaveValue('');
  expect(screen.getByLabelText('Project amount (PHP)')).toHaveValue('0');
});

test('new POS quotation combines its base rate and an optional additional monthly charge', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [], total: 0, defaultContractText: 'Project agreement', defaultContractTexts: { project: 'Project agreement', pos: 'POS agreement' } }) }));
  render(<QuotationsPanel token="test-session" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'solutions' } });
  fireEvent.change(screen.getByLabelText('Subscription solution'), { target: { value: 'pos' } });
  expect(screen.getByLabelText('Project / quotation title')).toHaveValue('Cloud-Based POS System');
  fireEvent.change(screen.getByLabelText('After the client accepts'), { target: { value: 'full' } });
  expect(screen.getByLabelText('Initial payment (%)')).toHaveValue(100);
  expect(screen.getByLabelText('Payment due date / terms').value).toContain('payable in full (100%)');
  expect(screen.queryByLabelText('Item 1 description')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Show monthly subscription after Go-Live')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Monthly subscription (PHP)')).not.toHaveAttribute('readonly');
  fireEvent.change(screen.getByLabelText('Monthly subscription (PHP)'), { target: { value: '1699' } });
  expect(screen.getByLabelText('Monthly subscription (PHP)')).toHaveValue(1699);
  expect(screen.queryByLabelText('Item 2 charge type')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Item 3 charge type')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Additional monthly subscription (PHP)'), { target: { value: '2000' } });
  expect(screen.queryByLabelText('Item 3 charge type')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Additional monthly subscription description (optional)'), { target: { value: 'Extra user accounts' } });
  goToStep('Review & Generate');
  const preview = screen.getByRole('region', { name: 'Quotation preview' });
  const addOn = within(preview).getByText('Extra user accounts').closest('tr');
  expect(within(addOn).getByText('/ month')).toBeInTheDocument();
  expect(within(preview).queryByText('Subscription Fee · monthly')).not.toBeInTheDocument();
  expect(within(preview).getByRole('region', { name: 'Monthly subscription after Go-Live' })).toHaveTextContent('initial monthly subscription of ₱3,699.00 per month');
  expect(within(preview).getByRole('region', { name: 'Monthly subscription after Go-Live' })).toHaveTextContent('only after the official Go-Live of your POS System');
  expect(screen.getByLabelText('Recurring total')).toHaveTextContent('3,699');
  expect(screen.getByLabelText('Subscription billing')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Additional monthly subscription (PHP)'), { target: { value: '2500' } });
  expect(screen.getByLabelText('Recurring total')).toHaveTextContent('4,199');
  fireEvent.change(screen.getByLabelText('After the client accepts'), { target: { value: 'full' } });
  expect(screen.getByLabelText('Subscription payment commencement')).toHaveValue('The monthly subscription will only commence after the official Go-Live of your POS System.');
  fireEvent.change(screen.getByLabelText('Additional monthly subscription (PHP)'), { target: { value: '0' } });
  expect(screen.queryByLabelText('Item 3 charge type')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Subscription payment commencement')).toHaveValue('The monthly subscription will only commence after the official Go-Live of your POS System.');
  expect(within(preview).getByRole('region', { name: 'Monthly subscription after Go-Live' })).not.toHaveTextContent('revised');
  expect(within(preview).queryByText('Extra user accounts')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Recurring total')).toHaveTextContent('1,699');
  fireEvent.change(screen.getByLabelText('Additional monthly subscription description (optional)'), { target: { value: '' } });
  expect(screen.getByLabelText('Subscription billing')).toBeEnabled();
  fireEvent.change(screen.getByLabelText('Subscription billing'), { target: { value: 'yearly' } });
  expect(screen.queryByLabelText('Additional monthly subscription (PHP)')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Yearly subscription fee (PHP)')).toHaveValue(1699);
});

test('client flow selector hides contract and payment setup and restores it when enabled', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [], defaultContractText: 'Saved terms', defaultPaymentInstructions: 'Bank details' }) }));
  render(<QuotationsPanel token="test-session" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'project' } });
  expect(screen.getByLabelText('After the client accepts')).toHaveValue('full');
  fireEvent.change(screen.getByLabelText('After the client accepts'), { target: { value: 'quotation_only' } });
  expect(screen.getByLabelText('After the client accepts')).toHaveValue('quotation_only');
  expect(screen.queryByRole('region', { name: 'Payment configuration' })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Contract terms (optional override)')).not.toBeInTheDocument();
  expect(screen.getByText(/Send that follow-up separately when ready/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('After the client accepts'), { target: { value: 'full' } });
  expect(screen.getByLabelText('Bank / payment instructions')).toHaveValue('Bank details');
  expect(screen.getByLabelText('Contract terms (optional override)')).toHaveValue('Saved terms');
});

test.each(['project', 'pos'])('%s requote requires a saved edit and prompts the admin to generate a replacement link', async quoteType => {
  const { newQuotation } = require('../utils/quotation');
  window.history.replaceState({}, '', '/admin/quotations?id=24');
  let row = { id: 24, reference: 'ZO-2026-00024', sharePath: null, document: { ...newQuotation(), quoteType, posPurpose: quoteType === 'pos' ? 'new' : undefined, title: 'Original project', clientName: 'Client', clientAddress: 'Client address', contractText: 'Saved agreement', items: [{ description: 'Service', quantity: 1, unitPrice: 100 }] }, clientResponse: { action: 'requote', current: true, name: 'Client', email: 'client@example.com', note: 'Add online ordering.', respondedAt: '2026-11-03T01:00:00Z' } };
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.endsWith('/counts')) return { ok: true, json: async () => ({ unreadCount: 1, quotations: { 24: 1 } }) };
    if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) };
    if (options.method === 'PUT') row = { ...row, document: JSON.parse(options.body).document, clientResponse: { ...row.clientResponse, current: false } };
    if (options.method === 'POST') row = { ...row, sharePath: '/quotation/replacement-link' };
    return { ok: true, json: async () => url.includes('?page=') ? { quotations: [row] } : { quotation: row } };
  });
  render(<QuotationsPanel token="admin-token" />);
  await screen.findByDisplayValue('Original project');
  goToStep('Review & Generate');
  await screen.findByRole('heading', { name: 'Requote requested' });
  goToStep('Review & Generate');
  expect(screen.getByRole('button', { name: 'Generate Client Link' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Project / quotation title'), { target: { value: 'Project with online ordering' } });
  fireEvent.change(screen.getByLabelText('Project timeline'), { target: { value: '10–12 weeks' } });
  goToStep('Review & Generate');
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  expect(await screen.findByRole('dialog', { name: 'Generate a new client link?' })).toHaveTextContent('previous link is inactive');
  expect(global.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Generate New Link' }));
  expect(await screen.findByRole('dialog', { name: 'Your client link is ready' })).toBeInTheDocument();
  expect(screen.getByLabelText('Client quotation link')).toHaveValue(`${window.location.origin}/quotation/replacement-link`);
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/24/share'), expect.objectContaining({ method: 'POST' }));
  if (quoteType === 'pos') {
    expect(screen.getByLabelText('Client / company name')).toHaveValue('');
    expect(within(screen.getByRole('navigation', { name: 'Quotation steps' })).getByRole('button', { name: /Review & Generate/ })).toBeDisabled();
  }
  window.history.replaceState({}, '', '/');
});


test('quotation hides zero subscription additions and shows a single monthly total without tax', () => {
  const doc = { currency: 'PHP', billingPeriod: 'monthly', items: [
    { description: 'Waived setup', chargeType: 'setup', quantity: 1, unitPrice: 0 },
    { description: 'Current subscription', chargeType: 'recurring', subscriptionRole: 'current', quantity: 1, unitPrice: 1699 },
    { description: 'Additional monthly subscription charge', chargeType: 'recurring', subscriptionRole: 'additional', quantity: 1, unitPrice: 0 }
  ], taxRate: 0, discount: 0 };
  const view = render(<QuotationDocument document={doc} />);
  expect(screen.queryByText('Additional monthly subscription charge')).not.toBeInTheDocument();
  expect(screen.getByText('Waived setup')).toBeInTheDocument();
  expect(screen.queryByText('Setup fee · one-time')).not.toBeInTheDocument();
  expect(screen.queryByText('Subscription Fee subtotal:')).not.toBeInTheDocument();
  expect(screen.getByText('Monthly Subscription Fee Total:')).toBeInTheDocument();
  expect(screen.getByText('Base Monthly Subscription')).toBeInTheDocument();
  expect(screen.getByText('Prepared For:')).toBeInTheDocument();
  expect(screen.getByText('Project:')).toBeInTheDocument();
  expect(screen.getByText('Quotation No.')).toBeInTheDocument();
  expect(screen.getByText('₱1,699/month')).toBeInTheDocument();
  view.rerender(<QuotationDocument document={{ ...doc, taxRate: 12, items: doc.items.map(item => item.subscriptionRole === 'additional' ? { ...item, unitPrice: 100 } : item) }} />);
  expect(screen.getByText('Additional monthly subscription charge')).toBeInTheDocument();
  expect(screen.getByText('Subscription Fee subtotal:')).toBeInTheDocument();
  expect(screen.getByText('Subscription Fee tax:')).toBeInTheDocument();
  expect(screen.getByText('₱2,014.88/month')).toBeInTheDocument();
});

test('Sync Court starts with setup and subscription options and its own starter agreement', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [], defaultContractTexts: { project: 'Project agreement', sync_court: '' } }) }));
  render(<QuotationsPanel token="admin-token" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'solutions' } });
  fireEvent.change(screen.getByLabelText('Subscription solution'), { target: { value: 'sync_court' } });
  expect(screen.getByLabelText('Project / quotation title')).toHaveValue('Sync Court Subscription');
  expect(screen.queryByLabelText('Item 1 charge type')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Item 1 description')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Item 2 charge type')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Monthly subscription (PHP)'), { target: { value: '2500' } });
  expect(screen.getByLabelText('Additional monthly subscription (PHP)')).toHaveValue(0);
  expect(screen.queryByLabelText('Item 2 charge type')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Item 3 charge type')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('System name')).not.toBeInTheDocument();
  const pricing = within(screen.getByLabelText('Monthly subscription configuration'));
  expect(pricing.getByLabelText('Monthly subscription after Go-Live')).toHaveTextContent('Sync Court');
  fireEvent.change(screen.getByLabelText('After the client accepts'), { target: { value: 'full' } });
  expect(screen.getByLabelText('Contract terms (optional override)').value).toContain('Sync Court AGREEMENT');
  expect(screen.getByLabelText('Payment due date / terms')).toHaveValue('');
  expect(screen.getByLabelText('Initial payment (%)')).toHaveValue(100);
});


test('hardware can be selected or added and prints as a one-time purchase', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [] }) }));
  render(<QuotationsPanel token="test-session" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'hybrid' } });
  fireEvent.change(screen.getByLabelText('Item 1 charge type'), { target: { value: 'hardware' } });
  expect(screen.getByLabelText('Item 1 charge type')).toHaveValue('hardware');
  goToStep('Pricing & Billing');
  fireEvent.click(screen.getByRole('button', { name: '+ Add Hardware' }));
  const types = screen.getAllByLabelText(/Item \d+ charge type/);
  expect(types[types.length - 1]).toHaveValue('hardware');
  const doc = { quoteType: 'pos', billingPeriod: 'monthly', currency: 'PHP', discount: 500, taxRate: 12, items: [
    { description: 'Receipt printer', chargeType: 'hardware', quantity: 2, unitPrice: 3500 },
    { description: 'POS subscription', chargeType: 'recurring', quantity: 1, unitPrice: 1500 }
  ] };
  expect(quotationTotals(doc)).toMatchObject({ subtotal: 7000, total: 7280, recurringTotal: 1680 });
  const preview = render(<QuotationDocument document={doc} reference="HARDWARE-TEST" />);
  expect(within(preview.container).getByText('Hardware · one-time')).toBeInTheDocument();
  const contract = render(<ContractDocument document={doc} reference="HARDWARE-TEST" contractText="Agreed terms" />);
  expect(within(contract.container).getByText('Receipt printer — Hardware')).toBeInTheDocument();
});


test('hardware terms appear automatically, remain editable, and are included in quotation and contract previews', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [] }) }));
  render(<QuotationsPanel token="test-session" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'hybrid' } });
  expect(screen.queryByLabelText('Hardware procurement and payment terms', { selector: 'textarea' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Item 1 charge type'), { target: { value: 'hardware' } });
  const field = screen.getByLabelText('Hardware procurement and payment terms', { selector: 'textarea' });
  expect(field).toHaveValue(defaultHardwareTerms);
  fireEvent.change(field, { target: { value: 'Client-specific hardware payment and delivery terms.' } });
  goToStep('Pricing & Billing');
  fireEvent.click(screen.getByRole('button', { name: '+ Add Item' }));
  expect(field).toHaveValue('Client-specific hardware payment and delivery terms.');
  const doc = { quoteType: 'project', currency: 'PHP', discount: 0, taxRate: 0, items: [{ description: 'Printer', chargeType: 'hardware', quantity: 1, unitPrice: 3500 }], contractDetails: { hardwareTerms: field.value } };
  for (const Component of [QuotationDocument, ContractDocument]) {
    const view = render(<Component document={doc} reference="HW-TERMS" />);
    expect(within(view.container).getByText(field.value)).toBeInTheDocument();
    view.unmount();
  }
  fireEvent.change(screen.getByLabelText('Item 1 charge type'), { target: { value: 'one_time' } });
  expect(screen.queryByLabelText('Hardware procurement and payment terms', { selector: 'textarea' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Item 1 charge type'), { target: { value: 'hardware' } });
  expect(screen.getByLabelText('Hardware procurement and payment terms', { selector: 'textarea' })).toHaveValue(doc.contractDetails.hardwareTerms);
  goToStep('Pricing & Billing');
  fireEvent.click(screen.getByRole('button', { name: 'Use standard hardware terms' }));
  expect(screen.getByLabelText('Hardware procurement and payment terms', { selector: 'textarea' })).toHaveValue(defaultHardwareTerms);
});

test('POS agreements can take effect upon signing or use an explicitly agreed calendar date', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [], total: 0, defaultContractTexts: { project: 'Project terms', pos: 'POS terms' } }) }));
  render(<QuotationsPanel token="test-session" />);
  await screen.findByText(/No quotations yet/);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'solutions' } });
  fireEvent.change(screen.getByLabelText('Subscription solution'), { target: { value: 'pos' } });
  fireEvent.change(screen.getByLabelText('After the client accepts'), { target: { value: 'full' } });
  const rule = screen.getByLabelText(/Agreement effective date rule/);
  expect(rule).toHaveValue('signing');
  expect(screen.queryByLabelText('Agreement date')).not.toBeInTheDocument();
  fireEvent.change(rule, { target: { value: 'fixed' } });
  expect(screen.getByLabelText('Agreement date')).toHaveValue(screen.getByLabelText('Issue date').value);
  fireEvent.change(screen.getByLabelText('Agreement date'), { target: { value: '2026-12-01' } });
  expect(screen.getByLabelText('Agreement date')).toHaveValue('2026-12-01');
});

test('accepted agreements open a review dialog outside the editor with final downloads and payment reviews', async () => {
  const before = window.location.pathname + window.location.search;
  window.history.replaceState({}, '', '/admin/quotations?id=991');
  const row = { id: 991, reference: 'ZO-LOCKED', documentVersion: 'locked-version', document: { ...newQuotation(), quoteType: 'pos', clientFlow: 'full', title: 'Locked signed agreement', clientName: 'Accepted Client', clientAddress: 'Accepted address', contractText: 'Frozen agreed terms', acceptancePolicy: { version: 1, title: 'Electronic Acceptance and Confirmation', terms: 'Recorded acceptance terms.' } }, contractState: { status: 'finalized', locked: true, providerAcceptance: { name: 'Authorized Staff', confirmedAt: '2026-11-05T01:00:00Z' } }, clientResponse: { action: 'accept', current: true, signedAt: '2026-11-05T00:00:00Z' } };
  global.fetch = jest.fn(async url => ({ ok: true, json: async () => url.endsWith('/991') ? { quotation: row } : url.endsWith('/payment-proofs') ? { proofs: [] } : url.endsWith('/payments') ? { payments: [], paymentStatus: 'unpaid' } : url.endsWith('/history') ? { history: [] } : { quotations: [row], total: 1, unreadCount: 0 } }));
  try {
    HTMLDialogElement.prototype.showModal = jest.fn(function () { this.setAttribute('open', ''); });
    HTMLDialogElement.prototype.close = jest.fn(function () { this.removeAttribute('open'); });
    render(<QuotationsPanel token="admin-token" />);
    await screen.findByRole('dialog', { name: 'Client details & approval' });
    await screen.findByText('No proof of payment submitted yet.');
    expect(screen.queryByLabelText('Project / quotation title')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download Final Contract PDF' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Refresh proofs' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Verify Payment' })).toBeEnabled();
    expect(screen.getByText('Unpaid')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'New Quotation' }));
    expect(screen.getByLabelText('Project / quotation title')).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'project' } });
    expect(screen.getByLabelText('Project / quotation title')).toBeEnabled();
  } finally { window.history.replaceState({}, '', before); }
});
