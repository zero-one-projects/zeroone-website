import { useEffect, useState } from 'react';
import ClientBillGenerator from './ClientBillGenerator';
import ManualProjectBillForm from './ManualProjectBillForm';
import { getApiBaseUrl } from '../utils/apiBaseUrl';

const field = 'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal';

export default function RegisteredClientBilling({ token, clients, manualOptions, request, onGenerated, onManualGenerated }) {
  const [clientId, setClientId] = useState('');
  const [method, setMethod] = useState('standard');
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const selected = clients.find(client => client.id === clientId);
  const manualClients = manualOptions?.clients || [];
  const manualClient = manualClients.find(client => client.id === clientId);
  const useManual = Boolean(manualClient && (!selected || method === 'manual'));
  const standardClient = useManual ? null : selected;
  const clientOptions = manualOptions ? manualClients : clients;
  useEffect(() => {
    setProfile(null); setError('');
    if (!standardClient) { setLoading(false); return undefined; }
    const controller = new AbortController();
    setLoading(true);
    fetch(`${getApiBaseUrl()}/api/admin/clients/${standardClient.id}?type=${standardClient.type}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: controller.signal
    }).then(async response => {
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || 'Unable to load client billing settings.');
      if (!payload.client?.registered || payload.client.isActive === false) throw new Error('Select an active client added in the Client section.');
      return payload;
    }).then(payload => { if (!controller.signal.aborted) setProfile(payload); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [standardClient, token]);
  return <section aria-label="Create billing" className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
    <div><h3 className="text-lg font-bold">Create Billing</h3><p className="mt-2 text-sm text-slate-600">Select a registered client or company to create a bill.</p></div>
    <label className="grid gap-2 text-sm font-bold">Client / Company<select className={field} value={clientId} onChange={event => {
      setClientId(event.target.value);
      setMethod('standard');
    }}>
      <option value="">Select a registered client/company</option>
      {clientOptions.map(client => <option key={client.id} value={client.id}>
        {[client.clientName, client.clientEmail, client.isActive === false ? 'Inactive' : ''].filter(Boolean).join(' · ')}
      </option>)}
    </select></label>
    {manualOptions && !clientOptions.length && <p className="text-sm text-slate-600">No registered clients available. <a href="/admin/clients/add" className="font-bold underline">Add Client</a> first.</p>}
    {selected && manualClient && <label className="grid gap-2 text-sm font-bold">Billing method
      <select className={field} value={method} onChange={event => setMethod(event.target.value)}>
        <option value="standard">Client billing setup</option>
        <option value="manual">Manual billing or upgrade</option>
      </select>
    </label>}
    {useManual && <ManualProjectBillForm key={manualClient.id} clientId={manualClient.id} options={manualOptions}
      request={request} onGenerated={onManualGenerated} />}
    {standardClient && loading && <p role="status" className="text-sm">Loading client billing details…</p>}
    {standardClient && error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    {standardClient && profile && profile.client.id === clientId && !loading && !error && <><a href={selected.recordPath || `/admin/clients?type=${selected.type}&client=${selected.id}`} className="justify-self-start text-sm font-bold text-[#514568] underline">Manage billing details in Client Record</a><ClientBillGenerator key={profile.client.id} token={token} client={profile.client} sources={profile.billingSources || []} showClientField={false} onGenerated={onGenerated}/></>}
  </section>;
}
