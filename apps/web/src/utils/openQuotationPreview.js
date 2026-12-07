import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import QuotationDocument from '../components/QuotationDocument';

export async function openQuotationPreview(quotation, { autoPrint = false } = {}) {
  const popup = window.open('', '_blank');
  if (!popup) throw new Error('Allow popups to preview or save the quotation PDF.');
  popup.opener = null;
  popup.document.write('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Quotation Preview</title></head><body><div id="quotation-preview-root"></div></body></html>');
  popup.document.close();
  const base = popup.document.createElement('base');
  base.href = `${window.location.origin}/`;
  popup.document.head.appendChild(base);
  popup.document.title = `Quotation ${quotation.reference}`;
  const styleLoads = [];
  document.querySelectorAll('style, link[rel="stylesheet"]').forEach(style => {
    const clone = style.cloneNode(true);
    if (clone.tagName === 'LINK') {
      clone.href = style.href;
      styleLoads.push(new Promise((resolve, reject) => { clone.onload = resolve; clone.onerror = reject; }));
    }
    popup.document.head.appendChild(clone);
  });
  const style = popup.document.createElement('style');
  style.textContent = 'body{margin:0;background:#f8f7fb}.quotation-preview-shell{max-width:1100px;margin:auto;padding:24px;color:#0f172a}.quotation-preview-toolbar{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px;background:white;border:1px solid #e2e8f0;border-radius:12px;font:14px Arial,sans-serif}.quotation-preview-toolbar button{padding:10px 16px;border:1px solid #d4cbe1;border-radius:8px;background:#26293c;color:white;cursor:pointer}.quotation-preview-toolbar .close{background:white;color:#514568}@media print{.quotation-preview-shell{max-width:none;margin:0;padding:0}.quotation-preview-toolbar{display:none!important}}';
  popup.document.head.appendChild(style);
  const root = createRoot(popup.document.getElementById('quotation-preview-root'));
  flushSync(() => root.render(<div className="admin-theme quotation-preview-shell"><nav className="quotation-controls quotation-preview-toolbar" aria-label="Quotation preview actions"><strong>{quotation.reference}</strong><div><button type="button" onClick={() => popup.print()}>Print / Save PDF</button> <button className="close" type="button" onClick={() => popup.close()}>Close Preview</button></div></nav><QuotationDocument document={quotation.document} reference={quotation.reference} /></div>));
  try {
    await Promise.all(styleLoads);
    await Promise.all(Array.from(popup.document.images).map(img => img.decode()));
    await popup.document.fonts.ready;
    if (popup.closed) return;
    popup.focus();
    if (autoPrint) popup.print();
  } catch {
    popup.close();
    throw new Error('Unable to load the quotation preview. Refresh and try again.');
  }
}
