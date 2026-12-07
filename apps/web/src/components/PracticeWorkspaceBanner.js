import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';

export default function PracticeWorkspaceBanner() {
  const [practice, setPractice] = useState(false);
  const [emails, setEmails] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (typeof fetch !== 'function') return undefined;
    let active = true;
    fetch(`${getApiBaseUrl()}/api/workspace`, { cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(data => { if (active) setPractice(data?.mode === 'practice'); }).catch(() => {});
    return () => { active = false; };
  }, []);
  if (!practice) return null;
  async function inbox() {
    setLoading(true); setError('');
    try {
      const response = await fetch(`${getApiBaseUrl()}/api/admin/practice/emails`, { headers: { Authorization: `Bearer ${localStorage.getItem('zerooneAdminToken') || ''}` } });
      if (!response.ok) throw new Error('Sign in with your Finance account to view sample emails.');
      setEmails((await response.json()).emails);
    } catch (e) { setError(e.message); } finally { setLoading(false); }
  }
  return <aside className="relative z-50 border-b border-amber-300 bg-amber-50 px-5 py-3 text-sm text-amber-950" aria-label="Practice workspace">
    <div className="flex flex-wrap items-center justify-between gap-3"><p><strong>Practice workspace</strong> · Add sample clients and transactions here. Your real records are stored separately.</p><button type="button" className="rounded-lg border border-amber-400 px-3 py-2 font-bold" disabled={loading} onClick={inbox}>{loading ? 'Loading…' : 'Sample email inbox'}</button></div>
    <p className="mt-1">Emails stay in the sample inbox. Nothing is sent to clients.</p>
    {error && <p role="alert" className="mt-2">{error}</p>}
    {emails && <div className="mt-3 max-h-80 overflow-auto rounded-lg border border-amber-200 bg-white p-3"><div className="flex justify-between gap-3"><strong>Sample email inbox</strong><button type="button" onClick={() => setEmails(null)}>Close</button></div>{!emails.length && <p className="mt-2">No sample emails yet. Emails and verification codes will appear here as you try the flow.</p>}{emails.map(email => <details key={email.id} className="mt-3 border-t pt-2"><summary className="cursor-pointer font-bold">{email.message.subject}</summary><p className="mt-2 text-xs">{email.message.toRecipients?.map(to => to.emailAddress?.address).join(', ')}</p><pre className="mt-2 whitespace-pre-wrap break-words font-sans text-sm">{email.message.body?.content}</pre></details>)}</div>}
  </aside>;
}
