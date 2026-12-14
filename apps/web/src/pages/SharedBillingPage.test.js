import { render, screen } from '@testing-library/react';
import loadBillingPdf from '../utils/loadBillingPdf';
import SharedBillingPage from './SharedBillingPage';

jest.mock('../utils/loadBillingPdf');
const originalFetch = global.fetch;
const objectUrlDescriptors = ['createObjectURL', 'revokeObjectURL'].map(name => [name, Object.getOwnPropertyDescriptor(URL, name)]);

afterEach(() => {
  global.fetch = originalFetch;
  objectUrlDescriptors.forEach(([name, descriptor]) => {
    if (descriptor) Object.defineProperty(URL, name, descriptor);
    else delete URL[name];
  });
  jest.resetAllMocks();
});

function mockPdfResponse() {
  const blob = new Blob(['%PDF'], { type: 'application/pdf' });
  URL.createObjectURL = jest.fn(() => 'blob:billing-pdf');
  URL.revokeObjectURL = jest.fn();
  global.fetch = jest.fn(async () => ({
    ok: true,
    blob: async () => blob,
    headers: new Headers({ 'Content-Disposition': 'inline; filename="BILL-USD.pdf"' })
  }));
  return blob;
}

test('displays the billing PDF pages with a single download link and no embedded viewer', async () => {
  const blob = mockPdfResponse();
  const renderPage = jest.fn(() => ({ promise: Promise.resolve(), cancel: jest.fn() }));
  const page = { getViewport: () => ({ width: 80, height: 100 }), render: renderPage, cleanup: jest.fn() };
  const pdf = { numPages: 2, getPage: jest.fn().mockResolvedValue(page) };
  const destroy = jest.fn().mockResolvedValue();
  loadBillingPdf.mockResolvedValue({ promise: Promise.resolve(pdf), destroy });
  const token = 'a'.repeat(64);
  const { container, unmount } = render(<SharedBillingPage token={token} />);

  expect(screen.getByRole('heading', { name: 'Billing statement' })).toBeInTheDocument();
  const download = await screen.findByRole('link', { name: 'Download billing PDF' });
  expect(download).toHaveAttribute('href', 'blob:billing-pdf');
  expect(download).toHaveAttribute('download', 'BILL-USD.pdf');
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect((await screen.findByRole('img', { name: 'Billing statement page 2 of 2' })).tagName).toBe('CANVAS');
  expect(screen.getByRole('img', { name: 'Billing statement page 1 of 2' })).toBeInTheDocument();
  expect(container.querySelector('iframe, embed, object')).toBeNull();
  expect(loadBillingPdf).toHaveBeenCalledWith(blob);
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining(`/api/billing/${token}/pdf`), expect.objectContaining({
    cache: 'no-store', referrerPolicy: 'no-referrer'
  }));
  unmount();
  expect(destroy).toHaveBeenCalledTimes(1);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:billing-pdf');
});

test('keeps the download available if the preview cannot render', async () => {
  mockPdfResponse();
  loadBillingPdf.mockRejectedValue(new Error('Renderer unavailable'));
  render(<SharedBillingPage token={'a'.repeat(64)} />);

  expect(await screen.findByRole('alert')).toHaveTextContent('Preview unavailable.');
  expect(screen.getByRole('link', { name: 'Download billing PDF' })).toBeInTheDocument();
});

test('disabled links show an error without a preview or download', async () => {
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => ({ message: 'Billing link not found or disabled.' }) }));
  render(<SharedBillingPage token={'b'.repeat(64)} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Billing link not found or disabled.');
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(loadBillingPdf).not.toHaveBeenCalled();
});
