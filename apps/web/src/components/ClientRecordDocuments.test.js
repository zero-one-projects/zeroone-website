import { fireEvent, render, screen, within } from '@testing-library/react';
import ClientRecordDocuments from './ClientRecordDocuments';

const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });
test('historical PDFs are reference records with signature pending', async () => {
  global.fetch = jest.fn(async () => ({ ok: false }));
  render(<ClientRecordDocuments token="admin-test" documents={[{ id: 'document-1', fileName: 'CustomBookingWeb1.pdf', downloadPath: '/api/admin/clients/client-1/documents/document-1' }]} />);
  fireEvent.click(screen.getByText('Other client documents'));
  expect(screen.getByText('CustomBookingWeb1.pdf')).toBeInTheDocument();
  expect(screen.getByText(/Reference only · Signature pending/)).toBeInTheDocument();
  expect(screen.queryByText('Contract signed')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to download');
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/admin/clients/client-1/documents/document-1'), { headers: { Authorization: 'Bearer admin-test' } });
});
test('clients without archived documents have no historical document section', () => {
  render(<ClientRecordDocuments token="admin-test" />);
  expect(screen.queryByText('Other client documents')).not.toBeInTheDocument();
});
test('in-person signed copies keep their recorded signing details', () => {
  render(<ClientRecordDocuments documents={[{ id: 'signed-copy', fileName: 'signed.pdf', signatureStatus: 'signed_in_person', signedOn: '2026-04-04', signerName: 'Client Signatory' }]} />);
  fireEvent.click(screen.getByText('Other client documents'));
  expect(screen.getByText('Signed in person · 2026-04-04 · Client Signatory')).toBeInTheDocument();
  expect(screen.queryByText(/Signature pending/)).not.toBeInTheDocument();
});

test('paid projects show uploaded and online agreements together, with reference documents outside the active list', () => {
  const onViewAgreement = jest.fn();
  const payment = { name: 'Upfront Payment', amount: 12000 };
  render(<ClientRecordDocuments token="admin-test" onViewAgreement={onViewAgreement} solutionLabel={() => 'Custom Development'}
    documents={[
      { id: 'project-file', fileName: 'project.pdf', downloadPath: '/api/admin/clients/1/documents/project-file' },
      { id: 'legacy-file', fileName: 'legacy.pdf' }
    ]}
    projects={[
      { id: 1, title: 'Client Portal', group: 'project', currency: 'PHP', activeProjectPayment: payment,
        confirmedAgreement: { method: 'in_person', fileId: 'project-file' } },
      { id: 2, title: 'Booking System', group: 'project', currency: 'PHP', activeProjectPayment: payment,
        confirmedAgreement: { method: 'online', quotationId: 17, reference: 'ZO-2026-00017' } },
      { id: 3, title: 'Unpaid Project', group: 'project', currency: 'PHP',
        confirmedAgreement: { method: 'online', quotationId: 18, reference: 'ZO-2026-00018' } }
    ]} />);
  const table = within(screen.getByRole('table', { name: /Active projects/ }));
  expect(table.getByRole('columnheader', { name: 'Project' })).toBeInTheDocument();
  expect(table.getByRole('row', { name: /Client Portal.*project.pdf/ })).toBeInTheDocument();
  expect(table.queryByText('legacy.pdf')).not.toBeInTheDocument();
  expect(table.queryByText('Unpaid Project')).not.toBeInTheDocument();
  const agreement = within(table.getByRole('row', { name: /Booking System.*ZO-2026-00017/ }));
  fireEvent.click(agreement.getByRole('button', { name: 'View Agreement' }));
  expect(onViewAgreement).toHaveBeenCalledWith(17);
  fireEvent.click(screen.getByText('Other client documents'));
  const other = within(screen.getByRole('table', { name: 'Other client documents' }));
  expect(other.getByRole('row', { name: /legacy.pdf Client record/ })).toBeInTheDocument();
  expect(other.queryByText('project.pdf')).not.toBeInTheDocument();
});
