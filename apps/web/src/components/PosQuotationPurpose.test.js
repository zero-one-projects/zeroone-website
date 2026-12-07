import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import PosQuotationPurpose from './PosQuotationPurpose';
const originalFetch = global.fetch;
const base = { quoteType: 'pos', posPurpose: 'new', currency: 'PHP', billingPeriod: 'monthly', clientName: 'Signed Client', clientEmail: 'client@example.com', title: 'POS', items: [{ description: 'Feature work', chargeType: 'addon', quantity: 1, unitPrice: 5000 }], contractDetails: {} };
const subscription = { id: 4, reference: 'ZO-2026-00004', clientName: 'Signed Client', clientEmail: 'client@example.com', clientAddress: 'Client address', currency: 'PHP', currentAmount: 1699, latestRecurringTotal: 1699, taxRate: 0, effectiveOn: '2026-01-01', rateHistory: [{ quotationId: 4, reference: 'ZO-2026-00004', documentHash: 'saved-hash', kind: 'new', effectiveOn: '2026-01-01', recurringTotal: 1699 }] };
afterEach(() => { global.fetch = originalFetch; });
function Harness({ initial = base, changed }) {
  const [document, setDocument] = useState(initial);
  return <PosQuotationPurpose document={document} token="admin-token" onChange={next => { setDocument(next); changed(next); }} />;
}
test('an upgrade loads the signed client and baseline rate and requires an agreed effective date', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ subscriptions: [subscription] }) }));
  const changed = jest.fn(); render(<Harness changed={changed} />);
  await screen.findByRole('option', { name: /ZO-2026-00004/ });
  fireEvent.change(screen.getByLabelText('POS subscription'), { target: { value: '4' } });
  expect(changed.mock.calls.at(-1)[0]).toMatchObject({ posPurpose: 'upgrade', baseQuotationId: 4, baseQuotationReference: subscription.reference, clientFlow: 'full', clientName: subscription.clientName, clientEmail: subscription.clientEmail, monthlySubscription: { currentAmount: 1699, additionalAmount: 0 } });
  expect(screen.getByLabelText('Agreed upgrade effective date')).toBeRequired();
  fireEvent.change(screen.getByLabelText('Agreed upgrade effective date'), { target: { value: '2026-12-01' } });
  expect(changed.mock.calls.at(-1)[0].contractDetails.billingCommencement).toContain('2026-12-01');
  expect(screen.getByText('Signed subscription and rate history')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Download signed agreement' })).toBeInTheDocument();
});
test('a registered POS client can be selected without an online quotation', async () => {
  const registered = { ...subscription, id: 'project-id', projectId: 'project-id', clientId: 'client-id',
    reference: undefined, title: 'Cloud-Based POS System', clientName: 'Registered Client', rateHistory: [] };
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ subscriptions: [subscription, registered] }) }));
  const changed = jest.fn();
  render(<Harness initial={{ ...base, clientName: registered.clientName, existingClientId: registered.clientId }} changed={changed} />);
  await screen.findByRole('option', { name: /Cloud-Based POS System · Registered project/ });
  expect(screen.queryByRole('option', { name: /ZO-2026-00004/ })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('POS subscription'), { target: { value: registered.id } });
  expect(changed.mock.calls.at(-1)[0]).toMatchObject({ existingProjectId: registered.id, existingClientId: registered.clientId,
    existingProjectTitle: registered.title, clientName: registered.clientName, baseQuotationId: undefined,
    monthlySubscription: { currentAmount: 1699, additionalAmount: 0 } });
});

test('subscription lookup errors are visible and can be retried', async () => {
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => ({ message: 'Subscription lookup failed' }) }));
  render(<Harness changed={jest.fn()} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Subscription lookup failed');
  expect(screen.getByRole('button', { name: 'Refresh subscriptions' })).toBeInTheDocument();
});
