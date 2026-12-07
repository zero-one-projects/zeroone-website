import { fireEvent, render, screen, within } from '@testing-library/react';
import ClientRecordDocuments from './ClientRecordDocuments';

const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });
test('historical PDFs are reference records with signature pending', async () => {
  global.fetch = jest.fn(async () => ({ ok: false }));
  render(<ClientRecordDocuments token="admin-test" documents={[{ id: 'document-1', fileName: 'CustomBookingWeb1.pdf', downloadPath: '/api/admin/clients/client-1/documents/document-1' }]} />);
  expect(screen.getByText('CustomBookingWeb1.pdf')).toBeInTheDocument();
  expect(screen.getByText(/Reference only · Signature pending/)).toBeInTheDocument();
  expect(screen.queryByText('Contract signed')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to download');
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/admin/clients/client-1/documents/document-1'), { headers: { Authorization: 'Bearer admin-test' } });
});
test('clients without archived documents have no historical document section', () => {
  const { container } = render(<ClientRecordDocuments token="admin-test" />);
  expect(container).toBeEmptyDOMElement();
});
test('in-person signed copies keep their recorded signing details', () => {
  render(<ClientRecordDocuments documents={[{ id: 'signed-copy', fileName: 'signed.pdf', signatureStatus: 'signed_in_person', signedOn: '2026-04-04', signerName: 'Client Signatory' }]} />);
  expect(screen.getByText('Signed in person · 2026-04-04 · Client Signatory')).toBeInTheDocument();
  expect(screen.queryByText(/Signature pending/)).not.toBeInTheDocument();
});

test('uploaded contracts and quotation agreements show their project in the same table', () => {
 const onViewAgreement = jest.fn();
 render(<ClientRecordDocuments token="admin-test" onViewAgreement={onViewAgreement}
  documents={[
   { id: 'project-file', fileName: 'project.pdf', purpose: 'project_contract', projectTitle: 'Assist Vertical' },
   { id: 'legacy-file', fileName: 'legacy.pdf' }
  ]}
  quotations={[{ id: 17, reference: 'ZO-2026-00017', title: 'Booking System', solutionType: 'project', total: 12000, currency: 'PHP' }]} />);
 const table = within(screen.getByRole('table'));
 expect(table.getByRole('columnheader', { name: 'Project' })).toBeInTheDocument();
 expect(table.getByRole('row', { name: /project.pdf Assist Vertical/ })).toBeInTheDocument();
 expect(table.getByRole('row', { name: /legacy.pdf Client record/ })).toBeInTheDocument();
 const agreement = within(table.getByRole('row', { name: /ZO-2026-00017 Booking System/ }));
 fireEvent.click(agreement.getByRole('button', { name: 'View Agreement' }));
 expect(onViewAgreement).toHaveBeenCalledWith(17);
});
