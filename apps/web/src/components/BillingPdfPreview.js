import { useEffect, useRef, useState } from 'react';
import loadBillingPdf from '../utils/loadBillingPdf';

export default function BillingPdfPreview({ blob }) {
  const pagesRef = useRef(null);
  const [status, setStatus] = useState('loading');

  useEffect(() => {
    const pages = pagesRef.current;
    let cancelled = false;
    let loadingTask;
    let renderTask;

    async function render() {
      loadingTask = await loadBillingPdf(blob);
      if (cancelled) {
        await loadingTask.destroy();
        return;
      }

      const pdf = await loadingTask.promise;
      for (let number = 1; number <= pdf.numPages && !cancelled; number++) {
        const page = await pdf.getPage(number);
        if (cancelled) return;

        const viewport = page.getViewport({ scale: 2 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        canvas.className = 'block h-auto w-full bg-white';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', `Billing statement page ${number} of ${pdf.numPages}`);

        renderTask = page.render({ canvas, viewport });
        await renderTask.promise;
        if (cancelled) return;
        pages.append(canvas);
        page.cleanup();
        if (number === 1) setStatus('ready');
      }
    }

    render().catch(() => {
      if (!cancelled) setStatus('error');
    });

    return () => {
      cancelled = true;
      renderTask?.cancel();
      loadingTask?.destroy().catch(() => {});
      pages.replaceChildren();
    };
  }, [blob]);

  return <section aria-label="Billing statement preview">
    {status === 'loading' && <p role="status" className="text-sm text-slate-600">Loading PDF preview…</p>}
    {status === 'error' && <p role="alert" className="text-sm text-slate-600">Preview unavailable. Use the download button to open the PDF.</p>}
    <div ref={pagesRef} className="grid gap-4" />
  </section>;
}
