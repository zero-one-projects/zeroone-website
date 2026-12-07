import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import QuotationHistory from './QuotationHistory';

afterEach(() => { jest.restoreAllMocks(); });

test('shows previous client comments and the quotation they responded to', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ history: [{ action: 'requote', name: 'Client', email: 'client@example.com', note: 'Please reduce the scope.', documentHash: 'old', respondedAt: '2026-10-25T10:00:00Z', document: { title: 'Original website', total: 5000, currency: 'PHP', items: [{ description: 'Website', quantity: 1, unitPrice: 5000, scope: [{ title: 'Pages', details: 'Five pages' }] }] } }] }) });
  render(<QuotationHistory token="admin-token" quotationId={3} />);
  expect(await screen.findByText('Requote requested')).toBeInTheDocument();
  expect(screen.getByText('Please reduce the scope.')).toBeInTheDocument();
  expect(screen.getByText('Original website')).toBeInTheDocument();
  expect(screen.getByText('Pages')).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/admin/quotations/3/history'), expect.objectContaining({ headers: { Authorization: 'Bearer admin-token' } }));
});

test('explains when the quotation has no responses yet', async () => {
  jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ history: [] }) });
  render(<QuotationHistory token="admin-token" quotationId={3} />);
  expect(await screen.findByText('No client responses yet.')).toBeInTheDocument();
});

test('downloads the saved quotation from its activity reference', async () => {
  const reference = 'ZO-2026-00295';
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:quotation');
  URL.revokeObjectURL = jest.fn();
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    expect(this.download).toBe(reference + '.pdf');
  });
  jest.spyOn(global, 'fetch').mockImplementation(async url => url.endsWith('/pdf')
    ? { ok: true, blob: async () => new Blob(['%PDF-'], { type: 'application/pdf' }) }
    : { ok: true, json: async () => ({ history: [], activity: { total: 1, page: 1, pageSize: 5, entries: [{
      id: 'quotation:295', type: 'quotation_created', changedAt: '2026-11-22T15:57:00Z', changedBy: 'Creator unavailable',
      details: [{ label: 'Quotation', value: reference, quotationId: 295 }]
    }] } }) });
  try {
    render(<QuotationHistory token="admin-token" quotationId={295} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Download quotation ' + reference }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/admin/quotations/295/pdf'),
      { headers: { Authorization: 'Bearer admin-token' } });
  } finally {
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
  }
});
