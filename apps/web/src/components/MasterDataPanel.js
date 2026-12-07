import UserPayoutCells from './UserPayoutCells';
import BillingSwitch from './BillingSwitch';
import { userAccess } from './masterDataAccess';
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
const primary = 'admin-brand-surface rounded-lg px-5 py-3 text-sm font-bold disabled:opacity-40';
const secondary = 'master-data-secondary rounded-lg border bg-white px-4 py-2.5 text-sm font-bold disabled:opacity-40';
const field = 'master-data-field w-full rounded-lg border px-3 py-2.5 text-sm font-normal';
const accessLabels = {
  admin: 'Sales Admin — no Finance access',
  paul: 'CEO — Sales & Operational Finance',
  khalid: 'Corporate Secretary — View-only Finance & My Workspace'
};
export default function MasterDataPanel({
  token,
  currentUserId,
  section = 'users'
}) {
  const tab = section === 'custom-systems' ? 'custom-systems' : section === 'systems' ? 'systems' : 'users';
  const custom = tab === 'custom-systems';
  const [users, setUsers] = useState([]),
    [payoutSettings, setPayoutSettings] = useState(null),
    [shareDraft, setShareDraft] = useState(null),
    [systems, setSystems] = useState([]),
    [search, setSearch] = useState(''),
    [draft, setDraft] = useState(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [setup, setSetup] = useState(null);
  const showShares = tab === 'users' && Boolean(payoutSettings);
  const savedShares = Object.fromEntries((payoutSettings?.recipients || []).map(({ key, percentage }) => [key, percentage]));
  const shares = shareDraft?.shares || savedShares;
  const percentages = Object.values(shares);
  const shareTotal = percentages.reduce((total, percentage) => total + Math.round(Number(percentage) * 100), 0);
  const canSaveShares = shareTotal === 10000 && percentages.every(percentage =>
    /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(String(percentage)) && Number(percentage) <= 100
  );
  const columns = tab === 'users'
    ? ['User / Email', 'Position', 'Access', 'Status', ...(showShares ? ['User type', 'Payout share'] : []), 'Actions']
    : custom ? ['Subscription System', 'Client', 'Description', 'Appear in Billing']
    : ['Subscription System', 'Appear in Billing'];

  function changeShareType(key, type) {
    setShareDraft(previous => {
      const next = { ...previous.shares };
      if (type === 'shareholder') next[key] = '0';
      else delete next[key];
      return { ...previous, shares: next };
    });
  }

  function changeShare(key, percentage) {
    setShareDraft(previous => ({ ...previous, shares: { ...previous.shares, [key]: percentage } }));
  }

  const shareCellProps = { shares, editing: Boolean(shareDraft), busy, field, changeType: changeShareType, changeShare };
  const request = useCallback(async (path, options = {}) => {
    const response = await fetch(getApiBaseUrl() + '/api/admin/master-data' + path, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? {
          'Content-Type': 'application/json'
        } : {}),
        ...options.headers
      }
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.message || 'Unable to load Master Data.');
    return payload;
  }, [token]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    Promise.all([request('/users', {
      signal: controller.signal
    }), request('/systems', {
      signal: controller.signal
    })]).then(([u, s]) => {
      if (!controller.signal.aborted) {
        setUsers(u.users);
        setPayoutSettings(u.payoutSettings || null);
        setShareDraft(null);
        setSystems(s.systems);
      }
    }).catch(e => {
      if (!controller.signal.aborted) setError(e.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [request]);
  const update = (key, value) => setDraft(d => ({
    ...d,
    [key]: value
  }));
  function openDraft(value) {
    setDraft(value);
    setError('');
    setNotice('');
    setSetup(null);
  }
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const endpoint = tab === 'users' ? '/users' : '/systems',
        payload = await request(endpoint + (draft.id ? '/' + draft.id : ''), {
          method: draft.id ? 'PATCH' : 'POST',
          body: JSON.stringify(draft)
        });
      if (tab === 'users') setUsers(rows => [...rows.filter(u => u.id !== payload.user.id), payload.user]);else setSystems(rows => [
        ...rows.filter(s => s.id !== payload.system.id),
        { ...rows.find(s => s.id === payload.system.id), ...payload.system }
      ]);
      setNotice(payload.message);
      setDraft(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function savePayoutShares(event) {
    event.preventDefault();
    if (busy || !shareDraft || !canSaveShares) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await request('/payout-shares', { method: 'PUT', body: JSON.stringify(shareDraft) });
      setPayoutSettings(response.payoutSettings);
      setShareDraft(null);
      setNotice(response.message);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  async function updateBilling(system, changes) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const payload = await request(`/systems/${system.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          id: system.id, name: system.name, description: system.description, category: system.category,
          showInBilling: system.showInBilling, ...changes
        })
      });
      setSystems(rows => rows.map(row => row.id === payload.system.id ? { ...row, ...payload.system } : row));
      setNotice(payload.message || 'Subscription system updated.');
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function createSetup(user) {
    if (busy) return;
    setBusy(true);
    setError('');
    setSetup(null);
    try {
      const payload = await request(`/users/${user.id}/setup-link`, {
        method: 'POST'
      });
      setSetup({
        ...payload,
        name: user.name
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const catalogSystems = systems.filter(system => (system.category || 'subscription') === (tab === 'custom-systems' ? 'custom' : 'subscription'));
  const visible = (tab === 'users' ? users : catalogSystems).filter(row => [row.name, row.email, row.position, row.access, row.ownerKey, tab === 'users' ? userAccess(row).title + ' ' + userAccess(row).summary : '', custom ? row.description : '', ...(row.clients || [])].join(' ').toLowerCase().includes(search.toLowerCase()));
  const summary = tab === 'users'
    ? [['Users', users.length], ['Active Users', users.filter(user => user.isActive).length], ['Inactive Users', users.filter(user => !user.isActive).length]]
    : [[tab === 'custom-systems' ? 'Custom Subscription Systems' : 'Subscription Systems', catalogSystems.length], ['Visible in Billing', catalogSystems.filter(system => system.showInBilling).length], ['Hidden from Billing', catalogSystems.filter(system => !system.showInBilling).length]];
  return <section className="master-data-panel grid min-w-0 max-w-7xl gap-3 sm:gap-4">
  <header className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0 flex-1"><p className="text-xs font-bold uppercase tracking-widest text-slate-500">Admin workspace</p><h1 className="mt-3 text-4xl font-bold">{tab === 'users' ? 'Users' : tab === 'custom-systems' ? 'Custom Subscription Systems' : 'Subscription Systems'}</h1><p className="mt-3 text-sm text-slate-600">{tab === 'users' ? 'Manage user accounts, positions, permissions, and payout shares.' : 'Manage subscription systems and choose which systems appear in Billing.'}</p></div><button type="button" className={`${primary} shrink-0`} disabled={loading || busy} onClick={() => openDraft(tab === 'users' ? {
        name: '',
        email: '',
        access: 'admin'
      } : {
        name: '',
        description: '',
        showInBilling: true,
        type: 'subscription',
        category: tab === 'custom-systems' ? 'custom' : 'subscription'
      })}>{tab === 'users' ? 'Add User' : tab === 'custom-systems' ? 'Add Custom Subscription System' : 'Add Subscription System'}</button></header>
  <div className="grid gap-4 sm:grid-cols-3">{summary.map(([title, count]) => <div key={title} className="rounded-lg border border-slate-200 bg-white p-3"><p className="text-xs text-slate-500">{title}</p><strong className="mt-1 block text-lg tabular-nums">{count}</strong></div>)}</div>
  {notice && <p role="status" className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</p>}{error && <p role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}
  {setup && <section className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-bold">Private setup link for {setup.name}</h2><p className="text-sm text-slate-600">Share privately with this user. The link works once, expires in 24 hours, and lets them choose their password and activate their account.</p><label className="grid gap-2 text-sm font-bold">Password setup link<input className={field} readOnly value={setup.setupLink} onFocus={e => e.target.select()} /></label><div className="flex gap-3"><button type="button" className={secondary} onClick={async () => {
          try {
            await navigator.clipboard.writeText(setup.setupLink);
            setNotice('Private setup link copied.');
          } catch {
            setNotice('Select and copy the private setup link.');
          }
        }}>Copy Setup Link</button><button type="button" className={secondary} onClick={() => setSetup(null)}>Hide Link</button></div></section>}
  {draft && <form onSubmit={save} className="grid gap-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"><h2 className="text-lg font-bold">{draft.id ? 'Edit' : 'Add'} {tab === 'users' ? 'User' : tab === 'custom-systems' ? 'Custom Subscription System' : 'Subscription System'}</h2><fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2"><label className="grid gap-2 text-sm font-bold">{tab === 'users' ? 'Full name' : 'System name'}<input className={field} required maxLength={tab === 'users' ? 120 : 180} value={draft.name} onChange={e => update('name', e.target.value)} /></label>{tab === 'users' ? <><label className="grid gap-2 text-sm font-bold">Login email<input className={field} required type="email" maxLength={180} value={draft.email} onChange={e => update('email', e.target.value)} /></label><label className="grid gap-2 text-sm font-bold">Position<input className={field} maxLength={120} value={draft.position ?? ''} onChange={e => update('position', e.target.value)} /></label>{!draft.id ? <label className="grid gap-2 text-sm font-bold">Account access<select className={field} value={draft.access} onChange={e => update('access', e.target.value)}>{Object.entries(accessLabels).map(([key, title]) => <option key={key} value={key} disabled={key !== 'admin' && users.some(user => user.ownerKey === key)}>{title}{users.some(user => user.ownerKey === key) ? ' (already registered)' : ''}</option>)}</select></label> : <><div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600 sm:col-span-2"><p className="font-bold text-slate-800">{userAccess(draft).title}</p><p className="mt-1 leading-6">{userAccess(draft).summary}</p></div><label className="flex items-center gap-3 text-sm font-bold"><input type="checkbox" checked={draft.isActive} disabled={draft.id === currentUserId || !users.find(u => u.id === draft.id)?.isActive} onChange={e => update('isActive', e.target.checked)} />Active user</label>{draft.ownerKey && <><label className="grid gap-2 text-sm font-bold">Corporate title<input className={field} required maxLength={120} value={draft.corporateTitle} onChange={e => update('corporateTitle', e.target.value)} /></label><label className="grid gap-2 text-sm font-bold">Project role<input className={field} required maxLength={80} value={draft.projectRole} onChange={e => update('projectRole', e.target.value)} /></label></>}</>}<p className="text-sm text-slate-500 sm:col-span-2">New and inactive users activate their accounts through a private password setup link. Paul manages financial tracking; Khalid has view-only access. Official accounting approval, posting, and Master Data remain restricted to Alriza.</p></> : <><label className="flex items-center gap-3 text-sm font-bold"><input type="checkbox" checked={draft.showInBilling} onChange={e => update('showInBilling', e.target.checked)} />Appear in Billing</label>{custom && <label className="grid gap-2 text-sm font-bold sm:col-span-2">Description (optional)<textarea className={field} maxLength={1000} rows={3} value={draft.description} onChange={e => update('description', e.target.value)} /></label>}<p className="text-sm text-slate-500 sm:col-span-2">Uncheck Appear in Billing once this system handles billing itself. Clients using this system are removed from new billing selection; existing statements remain available.</p></>}</fieldset><div className="flex justify-end gap-3"><button className={secondary} type="button" disabled={busy} onClick={() => setDraft(null)}>Cancel</button><button className={primary} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div></form>}
  <label className="grid gap-2 text-sm font-bold">Search {tab === 'users' ? 'users' : 'subscription systems'}<input className={field} type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder={tab === 'users' ? 'Name, email, or access' : custom ? 'System name, client, or description' : 'System name'} /></label>
  <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-5" id="master-data-directory" aria-label={tab === 'users' ? 'User directory' : 'Subscription system directory'}>
   <form onSubmit={savePayoutShares}>
    {showShares && !loading && <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
      {shareDraft ? <>
        <p className="mr-auto text-xs text-slate-600">Payout shares must total 100%.</p>
        <button type="button" className={secondary} disabled={busy} onClick={() => setShareDraft(null)}>Cancel</button>
        <button type="submit" className={primary} disabled={busy || !canSaveShares}>Save Payout Shares</button>
      </> : <button type="button" className={secondary} disabled={busy}
        onClick={() => setShareDraft({ revision: payoutSettings.revision, shares: savedShares })}>Edit Payout Shares</button>}
    </div>}
    <div className="overflow-x-auto">
    {loading ? <p role="status">Loading Master Data…</p> :
      <table className={`w-full text-left text-sm ${showShares ? 'min-w-[56rem]' : tab === 'systems' ? 'table-fixed' : 'min-w-[48rem] table-fixed'}`}><thead className="master-data-table-band border-b text-xs"><tr>{columns.map(title => <th className={`px-3 py-4 ${title === 'Actions' ? (showShares ? 'w-[17%]' : 'w-[25%]') : showShares && title === 'User / Email' ? 'w-[18%]' : showShares && title === 'Status' ? 'w-[14%]' : title === 'User type' ? 'w-[14%]' : title === 'Payout share' ? 'w-[10%] whitespace-nowrap' : title === 'Appear in Billing' && !custom ? 'w-[35%]' : title === 'Status' || title === 'Appear in Billing' ? 'w-[20%]' : ''}`} scope="col" key={title}>{title}</th>)}</tr></thead><tbody>{visible.map(row => <tr key={row.id} className="border-b border-slate-100 align-top last:border-b-0"><td className="px-3 py-4"><strong className="break-words text-slate-900">{row.name}</strong>{tab === 'users' && <p className="mt-1 break-all text-slate-500">{row.email}</p>}</td>{tab === 'users' && <td className="px-3 py-4">{row.position || '—'}</td>}{custom && <>
    <td className="px-3 py-4">{row.clients?.length ? row.clients.map((client, index) => <p className="break-words" key={index}>{client}</p>) : 'No linked client'}</td>
  </>}{(tab === 'users' || custom) && <td className="px-3 py-4">{tab === 'users' ? <div className="grid gap-2"><p className="font-bold text-slate-800">{userAccess(row).title}</p><p className="text-xs leading-5 text-slate-500">{userAccess(row).summary}</p></div> : row.description || '—'}</td>}<td className="px-3 py-4">{tab === 'users' ? <><span className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${row.isActive ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{row.isActive ? 'Active' : 'Inactive'}</span>{!row.isActive && <p className="mt-2 text-xs leading-5 text-slate-500">A private setup link is required to activate this account.</p>}</> : <BillingSwitch label={`Appear in Billing for ${row.name}`} checked={Boolean(row.showInBilling)} disabled={busy}
      onClick={() => updateBilling(row, { showInBilling: !row.showInBilling })} />}</td>
    {showShares && <UserPayoutCells {...shareCellProps} recipient={{ key: row.ownerKey || `user_${row.id}`, name: row.name }} />}
    {tab === 'users' && <td className="px-3 py-4"><div className="flex flex-wrap gap-2"><button type="button" className={secondary} disabled={busy} onClick={() => openDraft({
                  ...row
                })} aria-label={`Edit ${row.name}`}>Edit</button>{row.id !== currentUserId && <button type="button" className={secondary} disabled={busy} onClick={() => createSetup(row)} aria-label={`Create setup link for ${row.name}`}>Create Setup Link</button>}</div></td>}</tr>)}
    {!visible.length && <tr><td className="py-8 text-center text-slate-500" colSpan={columns.length}>No matching records.</td></tr>}
    {showShares && <tr className="border-t border-slate-200">
      <th scope="row" className="px-3 py-4 text-left" colSpan={4}>ZeroOne reserve</th>
      <UserPayoutCells {...shareCellProps} recipient={{ key: 'reserve', name: 'ZeroOne reserve' }} />
      <td />
    </tr>}
    </tbody>
    {showShares && <tfoot><tr className="master-data-table-band border-t">
      <th scope="row" colSpan={5} className="px-3 py-3 text-right">Total payout shares</th>
      <td className={`px-3 py-3 font-bold ${shareDraft && !canSaveShares ? 'text-rose-800' : ''}`} aria-live="polite">{shareTotal / 100}%</td>
      <td />
    </tr></tfoot>}
    </table>}
    </div>
   </form>
  </section>
 </section>;
}
