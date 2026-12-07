import { useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import './finance.css';
export default function OwnerSetupPage() {
  const [password, setPassword] = useState(''),
    [confirm, setConfirm] = useState(''),
    [message, setMessage] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  return <main className="admin-theme finance-setup"><form className="finance-card finance-form" onSubmit={async e => {
      e.preventDefault();
      setError('');
      if (password !== confirm) {
        setError('Passwords do not match.');
        return;
      }
      setBusy(true);
      try {
        const response = await fetch(getApiBaseUrl() + '/api/auth/owner-setup', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            token: window.location.hash.slice(1),
            password
          })
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.message);
        setMessage(payload.message);
        window.history.replaceState({}, '', window.location.pathname);
        setPassword('');
        setConfirm('');
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(false);
      }
    }}><h1>Set up your ZeroOne login</h1><p>Choose a password for your ZeroOne account. The private setup link is valid for one use.</p>{message ? <><p role="status">{message}</p><a href="/admin/login">Sign in →</a></> : <fieldset disabled={busy}><label>Password<input type="password" autoComplete="new-password" minLength={12} maxLength={200} required value={password} onChange={e => setPassword(e.target.value)} /></label><label>Confirm password<input type="password" autoComplete="new-password" minLength={12} maxLength={200} required value={confirm} onChange={e => setConfirm(e.target.value)} /></label>{error && <p role="alert">{error}</p>}<button className="admin-brand-surface finance-primary">{busy ? 'Saving…' : 'Set password'}</button></fieldset>}</form></main>;
}
