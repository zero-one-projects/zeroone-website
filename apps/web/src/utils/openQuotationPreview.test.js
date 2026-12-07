import { createRoot } from 'react-dom/client';
import { openQuotationPreview } from './openQuotationPreview';
jest.mock('react-dom/client', () => ({ createRoot: jest.fn(() => ({ render: jest.fn() })) }));
const originalOpen = window.open;
beforeEach(() => { createRoot.mockReturnValue({ render: jest.fn() }); });
afterEach(() => { window.open = originalOpen; jest.clearAllMocks(); });
function previewWindow() {
  const popup = { document: document.implementation.createHTMLDocument(), opener: window, closed: false, focus: jest.fn(), print: jest.fn(), close: jest.fn() };
  Object.defineProperty(popup.document, 'fonts', { value: { ready: Promise.resolve() } });
  window.open = jest.fn(() => popup);
  return popup;
}
const quotation = { reference: 'ZO-2026-00045', document: { title: 'Example quotation' } };
test('preview isolates the saved quotation, retains styling and waits before opening print', async () => {
  const popup = previewWindow();
  await openQuotationPreview(quotation, { autoPrint: true });
  expect(popup.opener).toBeNull();
  expect(popup.document.title).toBe('Quotation ZO-2026-00045');
  expect(popup.document.querySelector('base').href).toBe(`${window.location.origin}/`);
  expect(createRoot).toHaveBeenCalledWith(popup.document.getElementById('quotation-preview-root'));
  expect(popup.focus).toHaveBeenCalledTimes(1);
  expect(popup.print).toHaveBeenCalledTimes(1);
});
test('preview action opens the document without automatically printing', async () => {
  const popup = previewWindow();
  await openQuotationPreview(quotation);
  expect(popup.focus).toHaveBeenCalledTimes(1);
  expect(popup.print).not.toHaveBeenCalled();
});
test('blocked popups report a useful error instead of claiming a PDF was produced', async () => {
  window.open = jest.fn(() => null);
  await expect(openQuotationPreview(quotation)).rejects.toThrow('Allow popups');
});
