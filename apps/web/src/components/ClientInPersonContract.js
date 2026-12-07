import { useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
export default function ClientInPersonContract({ client, token, onSaved }) {
  const [file, setFile] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const registration = client.registration;
  const inPerson = registration?.method === 'in_person';
  if (!inPerson && registration?.method !== 'existing_agreement') return null;
  async function save(event) {
    event.preventDefault(); if (!file || busy) return;
    if (file.size > 2 * 1024 * 1024) { setError('PDF contracts must be 2 MB or smaller.'); return; }
    setBusy(true); setError('');
    try {
      const body = new FormData(); body.append('contract', file);
      const response = await fetch(`${getApiBaseUrl()}/api/admin/clients/${client.id}/contract`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body });
      const result = await response.json(); if (!response.ok) throw new Error(result.message || 'Unable to attach contract.');
      onSaved();
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }
  return <section aria-label={inPerson ? 'In-person contract' : 'Manually added contract'} className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"><h3 className="text-lg font-bold">{inPerson ? 'Contract signed in person' : 'Contract for manually added client'}</h3>{inPerson && <p className="mt-2 text-sm">Signed on {registration.signedOn} by {registration.signerName}</p>}<p className="mt-2 text-sm text-slate-600">{inPerson ? 'Manually added client with an agreement signed in person.' : 'Manually added client with an existing agreement.'}</p>{inPerson && registration.notes && <p className="mt-3 whitespace-pre-wrap text-sm">{registration.notes}</p>}{registration.contractFileId ? <p className="mt-3 text-sm text-emerald-700">Contract uploaded. Open the contract records below to download the PDF.</p> : <form onSubmit={save} className="mt-4 grid gap-3"><p className="text-sm text-slate-600">Upload the existing contract to keep a copy in this client’s record.</p><label className="grid gap-2 text-sm font-bold">Contract PDF (maximum 2 MB)<input type="file" accept="application/pdf,.pdf" required disabled={busy} onChange={event => setFile(event.target.files?.[0] || null)} /></label><button type="submit" disabled={!file || busy} className="admin-brand-surface justify-self-start rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-40">{busy ? 'Uploading…' : 'Upload Contract'}</button></form>}{error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}</section>;
}
