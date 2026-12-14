import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import BillingPdfPreview from '../components/BillingPdfPreview';

export default function SharedBillingPage({ token }) {
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const endpoint = `${getApiBaseUrl()}/api/billing/${token}/pdf`;

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl;

    async function load() {
      const response = await fetch(endpoint, {
        signal: controller.signal, cache: 'no-store', referrerPolicy: 'no-referrer'
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.message || 'Unable to load billing statement.');
      }
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const disposition = response.headers.get('Content-Disposition') || '';
      const name = disposition.match(/filename="([^"]+)"/i)?.[1] || 'billing-statement.pdf';

      objectUrl = URL.createObjectURL(blob);
      setFile({ blob, name, url: objectUrl });
    }

    load().catch(failure => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [endpoint]);

  useEffect(() => {
    const tags = ['robots', 'referrer'].map(name => {
      const tag = document.createElement('meta');
      tag.name = name;
      tag.content = name === 'robots' ? 'noindex, nofollow, noarchive' : 'no-referrer';
      document.head.appendChild(tag);
      return tag;
    });
    return () => tags.forEach(tag => tag.remove());
  }, []);

  return <main className="min-h-screen bg-white px-4 py-8 text-slate-900">
    <div className="mx-auto grid max-w-4xl gap-5">
      <h1 className="text-2xl font-bold">Billing statement</h1>
      {error ? <p role="alert">{error}</p> : !file ? <p role="status">Loading billing statement…</p> : <>
        <a className="justify-self-start rounded-lg border border-violet-200 px-4 py-2 text-sm font-bold text-violet-800 hover:bg-violet-50"
          href={file.url} download={file.name}>Download billing PDF</a>
        <BillingPdfPreview blob={file.blob} />
      </>}
    </div>
  </main>;
}
