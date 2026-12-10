import { openQuotationPreview } from '../utils/openQuotationPreview';
jest.mock('../utils/openQuotationPreview', () => ({ openQuotationPreview: jest.fn().mockResolvedValue(undefined) }));

import QuotationNotifications from './QuotationNotifications';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import QuotationListPanel from './QuotationListPanel';
import QuotationsPanel from './QuotationsPanel';
import { newQuotation } from '../utils/quotation';

const originalFetch = global.fetch;
const originalClipboard = navigator.clipboard;
const sample = { id: 45, reference: 'ZO-2026-00045', document: { ...newQuotation(), clientName: 'Example client', title: 'Business website', total: 15000 }, sharePath: null, expiresAt: '2099-01-01T16:00:00Z' };
afterEach(() => { global.fetch = originalFetch; window.history.replaceState({}, '', '/'); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: originalClipboard }); });

test('list shows saved quotation details and opens the selected document', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [sample], total: 1 }) }));
  render(<QuotationListPanel token="test-session" />);
  expect(await screen.findByText('Example client')).toBeInTheDocument();
  expect(screen.getByText('Business website')).toBeInTheDocument();
  expect(screen.getByText('Not shared')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open ZO-2026-00045' })).toHaveAttribute('href', '/admin/quotations?id=45');
});

test.each([
  [401, 'Invalid or expired token.'],
  [500, 'Unable to verify your account. Please try again.']
])('quotation list offers the appropriate recovery for HTTP %i', async (status, message) => {
  global.fetch = jest.fn(async () => ({ ok: false, status, json: async () => ({ message }) }));
  render(<QuotationListPanel token="test-session" />);
  const error = await screen.findByRole('alert');
  expect(error).toHaveTextContent(message);
  if (status === 401) {
    expect(within(error).getByRole('link', { name: 'Sign in again' })).toHaveAttribute('href', '/admin/login?returnTo=%2Fadmin%2Fquotation-list');
    expect(within(error).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  } else {
    expect(within(error).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  }
});

test('signed POS rows distinguish pending admin confirmation, finalized agreement, and verified payment', async () => {
  const pending = { ...sample, document: { ...sample.document, quoteType: 'pos', acceptancePolicy: { version: 2 } }, clientResponse: { action: 'accept', current: true, signedAt: '2026-11-05T01:00:00Z' }, contractState: { status: 'pending_admin_confirmation', clientSignedAt: '2026-11-05T01:00:00Z' }, paymentStatus: 'unpaid' };
  const finalized = { ...pending, id: 46, reference: 'ZO-2026-00046', contractState: { ...pending.contractState, status: 'finalized' }, paymentStatus: 'paid' };
  const legacy = { ...pending, id: 47, reference: 'ZO-2026-00047', document: sample.document, contractState: undefined, paymentStatus: undefined };
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [pending, finalized, legacy], total: 3 }) }));
  render(<QuotationListPanel token="test-session" />);
  await screen.findByText('ZO-2026-00045');
  const pendingRow = within(screen.getByText('ZO-2026-00045').closest('tr'));
  expect(pendingRow.getByText('Pending Admin Confirmation')).toBeInTheDocument();
  expect(pendingRow.getByText('Payment: Unpaid')).toBeInTheDocument();
  const confirmedRow = within(screen.getByText('ZO-2026-00046').closest('tr'));
  expect(confirmedRow.getByText('Finalized and locked')).toBeInTheDocument();
  expect(confirmedRow.getByText('Payment: Paid')).toBeInTheDocument();
  expect(confirmedRow.queryByText('Pending Admin Confirmation')).not.toBeInTheDocument();
  const legacyRow = within(screen.getByText('ZO-2026-00047').closest('tr'));
  expect(legacyRow.getByText('Contract signed')).toBeInTheDocument();
  expect(legacyRow.queryByText(/Payment:/)).not.toBeInTheDocument();
});

test('search requests the matching server results and supports paging', async () => {
  global.fetch = jest.fn(async (url) => ({ ok: true, json: async () => ({ quotations: [sample], total: url.includes('search=missing') ? 0 : 25 }) }));
  render(<QuotationListPanel token="test-session" />);
  await screen.findByText('Example client');
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  await waitFor(() => expect(global.fetch).toHaveBeenLastCalledWith(expect.stringContaining('page=2'), expect.anything()));
  await screen.findByText('Example client');
  fireEvent.change(screen.getByLabelText('Search quotations'), { target: { value: 'Example client' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  await waitFor(() => expect(global.fetch).toHaveBeenLastCalledWith(expect.stringContaining('page=1&search=Example+client'), expect.anything()));
});

test('expired history waits for a quotation type and opens the saved PDF print flow', async () => {
  const expired = { ...sample, id: 46, reference: 'ZO-2026-00046', expiresAt: '2020-01-01T16:00:00Z',
    document: { ...sample.document, quoteType: 'pos', validUntil: '2020-01-01', title: 'Expired POS quote' } };
  global.fetch = jest.fn(async url => ({ ok: true, json: async () => url.includes('scope=expired_history')
    ? { quotations: [expired], total: 1 }
    : { quotations: [sample], total: 1 } }));
  render(<QuotationListPanel token="test-session" />);
  await screen.findByText('Business website');
  fireEvent.click(screen.getByRole('button', { name: 'Expired quotation history' }));
  expect(screen.getByText('Choose a quotation type to view expired quotations.')).toBeInTheDocument();
  expect(screen.queryByText('Business website')).not.toBeInTheDocument();
  expect(global.fetch.mock.calls.some(([url]) => url.includes('scope=expired_history'))).toBe(false);
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'solutions' } });
  await screen.findByText('Expired POS quote');
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('scope=expired_history&quoteType=solutions'), expect.anything());
  fireEvent.click(screen.getByRole('button', { name: 'Download PDF for ZO-2026-00046' }));
  await waitFor(() => expect(openQuotationPreview).toHaveBeenCalledWith(expired, { autoPrint: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Current quotations' }));
  expect(await screen.findByText('Business website')).toBeInTheDocument();
});

test('editor loads a quotation directly by its ID, even outside the first saved page', async () => {
  window.history.replaceState({}, '', '/admin/quotations?id=45');
  global.fetch = jest.fn(async (url) => ({ ok: true, json: async () => url.endsWith('/45') ? { quotation: sample } : { quotations: [], total: 0 } }));
  render(<QuotationsPanel token="test-session" />);
  await waitFor(() => expect(screen.getByLabelText('Client / company name')).toHaveValue('Example client'));
  expect(screen.getByLabelText('Project / quotation title')).toHaveValue('Business website');
  fireEvent.click(screen.getByRole('button', { name: 'New Quotation' }));
  expect(window.location.search).toBe('');
  expect(screen.getByLabelText('Client / company name')).toHaveValue('');
});

test('list copies the existing saved link without generating a different token', async () => {
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [{ ...sample, sharePath: '/quotation/original-link' }], total: 1 }) }));
  render(<QuotationListPanel token="test-session" />);
  await screen.findByText('ZO-2026-00045');
  fireEvent.click(screen.getByLabelText('More actions for ZO-2026-00045'));
  fireEvent.click(screen.getByRole('button', { name: 'Copy link for ZO-2026-00045' }));
  await screen.findByText('Client link copied for ZO-2026-00045.');
  expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/quotation/original-link`);
  expect(global.fetch.mock.calls.filter(([url]) => !url.includes('/quotation-notifications/'))).toHaveLength(1);
});

test('blocked clipboard access opens a popup for manual copying', async () => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: jest.fn().mockRejectedValue(new Error('blocked')) } });
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [{ ...sample, sharePath: '/quotation/original-link' }], total: 1 }) }));
  render(<QuotationListPanel token="test-session" />);
  await screen.findByText('ZO-2026-00045');
  fireEvent.click(screen.getByLabelText('More actions for ZO-2026-00045'));
  fireEvent.click(screen.getByRole('button', { name: 'Copy link for ZO-2026-00045' }));
  expect(await screen.findByRole('dialog', { name: 'Your client link is ready' })).toBeInTheDocument();
  expect(screen.getByLabelText('Client quotation link')).toHaveValue(`${window.location.origin}/quotation/original-link`);
});

test('quotation tabs clear the in-progress draft when switching to the list', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [], total: 0 }) }));
  render(<QuotationsPanel token="test-session" />);
  expect(screen.getByRole('tab', { name: 'Create Quotation' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.change(screen.getByLabelText('Quotation type'), { target: { value: 'project' } });
  fireEvent.change(screen.getByLabelText('Project / quotation title'), { target: { value: 'Unsaved website draft' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Quotation List' }));
  expect(await screen.findByLabelText('Search quotations')).toBeInTheDocument();
  await screen.findByText('No saved quotations yet. Create your first quotation to get started.');
  expect(screen.queryByLabelText('Project / quotation title')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Create Quotation' }));
  expect(screen.getByLabelText('Project / quotation title')).toHaveValue('');
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Create Quotation' }), { key: 'ArrowRight' });
  expect(screen.getByRole('tab', { name: 'Quotation List' })).toHaveAttribute('aria-selected', 'true');
  await screen.findByText('No saved quotations yet. Create your first quotation to get started.');
});

test('icon actions support selecting all rows and deleting the group with one emailed code', async () => {
  const second = { ...sample, id: 46, reference: 'ZO-2026-00046' };
  let deleted = false;
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.endsWith('/bulk-delete-verification')) return { ok: true, json: async () => ({ challengeId: 'bulk-challenge' }) };
    if (url.endsWith('/bulk-delete')) { deleted = true; return { ok: true, json: async () => ({ message: 'Deleted' }) }; }
    return { ok: true, json: async () => ({ quotations: deleted ? [] : [sample, second], total: deleted ? 0 : 2 }) };
  });
  render(<QuotationListPanel token="test-session" />);
  await screen.findByRole('link', { name: 'Open ZO-2026-00045' });
  expect(screen.getByRole('link', { name: 'Open ZO-2026-00045' })).toHaveTextContent('');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select ZO-2026-00045' }));
  expect(screen.getByRole('checkbox', { name: 'Select all quotations on this page' }).indeterminate).toBe(true);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select all quotations on this page' }));
  expect(screen.getByRole('checkbox', { name: 'Select ZO-2026-00046' })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Delete selected (2)' }));
  expect(screen.getByRole('dialog', { name: 'Delete 2 quotations?' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Send Deletion Code' }));
  fireEvent.change(await screen.findByLabelText('Deletion verification code'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));
  await screen.findByText('2 quotations deleted. Client links are no longer available.');
  await screen.findByText('No saved quotations yet. Create your first quotation to get started.');
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/bulk-delete'), expect.objectContaining({ method: 'POST', body: JSON.stringify({ ids: [45, 46], challengeId: 'bulk-challenge', code: '123456' }) }));
});


test('red badges show unread responses on the list tab and matching quotation rows and update when read', async () => {
  let counts = { unreadCount: 3, quotations: { 45: 2, 99: 1 } };
  global.fetch = jest.fn(async url => ({ ok: true, json: async () => url.endsWith('/counts') ? counts : { quotations: [sample], total: 1 } }));
  render(<QuotationsPanel token="test-session" initialTab="list" />);
  expect(await screen.findByRole('status', { name: '3 unread client responses' })).toHaveTextContent('3');
  expect(await screen.findByRole('status', { name: '2 unread client responses for ZO-2026-00045' })).toHaveTextContent('2');
  expect(screen.getByRole('status', { name: '3 unread client responses' })).toHaveClass('bg-red-600');
  counts = { unreadCount: 1, quotations: { 45: 1 } };
  act(() => window.dispatchEvent(new Event('quotation-notifications-read')));
  expect(await screen.findByRole('status', { name: '1 unread client response' })).toHaveTextContent('1');
  expect(await screen.findByRole('status', { name: '1 unread client response for ZO-2026-00045' })).toHaveTextContent('1');
  counts = { unreadCount: 0, quotations: {} };
  act(() => window.dispatchEvent(new Event('quotation-notifications-read')));
  await waitFor(() => expect(screen.queryByRole('status', { name: /unread client response/ })).not.toBeInTheDocument());
});


test('deleting a quotation immediately refreshes the list, tab badge, and notification bell', async () => {
  let deleted = false;
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.endsWith('/delete-verification')) return { ok: true, json: async () => ({ challengeId: 'delete-code' }) };
    if (options.method === 'DELETE') { deleted = true; return { ok: true, json: async () => ({ message: 'Deleted' }) }; }
    if (url.endsWith('/counts')) return { ok: true, json: async () => ({ unreadCount: deleted ? 0 : 1, quotations: deleted ? {} : { 45: 1 } }) };
    if (url.endsWith('/quotation-notifications')) return { ok: true, json: async () => ({ unreadCount: deleted ? 0 : 1, notifications: deleted ? [] : [{ id: 1, quotationId: 45, reference: sample.reference, clientName: 'Example client', title: 'Business website', action: 'accept', isRead: false, respondedAt: '2026-11-03T01:00:00Z', href: '/admin/quotations?id=45' }] }) };
    return { ok: true, json: async () => ({ quotations: deleted ? [] : [sample], total: deleted ? 0 : 1 }) };
  });
  render(<><QuotationNotifications token="test-session" /><QuotationsPanel token="test-session" initialTab="list" /></>);
  await screen.findByRole('status', { name: '1 unread client response' });
  await screen.findByRole('button', { name: 'Notifications, 1 unread' });
  await screen.findByText('ZO-2026-00045');
  fireEvent.click(screen.getByLabelText('More actions for ZO-2026-00045'));
  fireEvent.click(screen.getByRole('button', { name: 'Delete ZO-2026-00045' }));
  fireEvent.click(screen.getByRole('button', { name: 'Send Deletion Code' }));
  fireEvent.change(await screen.findByLabelText('Deletion verification code'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));
  await screen.findByText('No saved quotations yet. Create your first quotation to get started.');
  await screen.findByRole('button', { name: 'Notifications, 0 unread' });
  expect(screen.queryByRole('status', { name: /unread client response/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Open ZO-2026-00045' })).not.toBeInTheDocument();
});

test('accepted quotations open client review and disappear from the pending list after approval', async () => {
  HTMLDialogElement.prototype.showModal = jest.fn(function () { this.setAttribute('open', ''); });
  HTMLDialogElement.prototype.close = jest.fn(function () { this.removeAttribute('open'); });
  let transferred = false;
  const accepted = { ...sample, documentVersion: 'accepted-version', document: { ...sample.document, acceptancePolicy: undefined, clientFlow: 'quotation_only', clientEmail: 'accepted@example.test', clientAddress: 'Accepted address' }, clientResponse: { action: 'accept', current: true } };
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.endsWith('/approve-client')) { transferred = true; return { ok: true, json: async () => ({ quotation: { ...accepted, contractState: { clientApproval: { approvedAt: '2026-11-11' } } } }) }; }
    if (url.endsWith('/45')) return { ok: true, json: async () => ({ quotation: accepted }) };
    if (url.endsWith('/payments')) return { ok: true, json: async () => ({ payments: [], paymentStatus: 'unpaid' }) };
    if (url.endsWith('/payment-proofs')) return { ok: true, json: async () => ({ proofs: [] }) };
    if (url.endsWith('/history')) return { ok: true, json: async () => ({ history: [] }) };
    return { ok: true, json: async () => ({ quotations: transferred ? [] : [accepted], total: transferred ? 0 : 1 }) };
  });
  render(<QuotationListPanel token="test-session" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Review client' }));
  const dialog = await screen.findByRole('dialog', { name: 'Client details & approval' });
  expect(await within(dialog).findByText('accepted@example.test')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: `Open ${sample.reference}` })).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Approve Client & Transfer' }));
  await screen.findByText('Client approved and transferred to Client Records.');
  await waitFor(() => expect(screen.queryByText(sample.reference)).not.toBeInTheDocument());
  expect(screen.queryByRole('dialog', { name: 'Client details & approval' })).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/45/approve-client'), expect.objectContaining({ method: 'POST', body: JSON.stringify({ documentVersion: 'accepted-version' }) }));
});


test('status filters request server-wide results and reset pagination', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [sample], total: 25 }) }));
  render(<QuotationListPanel token="test" />);
  await screen.findByText('ZO-2026-00045');
  expect(within(screen.getByText(sample.reference).closest('tr')).getByText('Draft')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  await waitFor(() => expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining('page=2'), expect.anything()));
  fireEvent.change(screen.getByLabelText('Quotation status'), { target: { value: 'accepted' } });
  await waitFor(() => expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining('page=1&search=&scope=pending&status=accepted'), expect.anything()));
});

test('preview and PDF icon actions use the saved quotation and retain separate print behavior', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ quotations: [sample], total: 1 }) }));
  render(<QuotationListPanel token="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Preview ZO-2026-00045' }));
  expect(openQuotationPreview).toHaveBeenLastCalledWith(sample, { autoPrint: false });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Download PDF for ZO-2026-00045' })).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button', { name: 'Download PDF for ZO-2026-00045' }));
  expect(openQuotationPreview).toHaveBeenLastCalledWith(sample, { autoPrint: true });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Download PDF for ZO-2026-00045' })).not.toBeDisabled());
  expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
});
