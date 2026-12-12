import { useState } from 'react';
import { supabase } from '../lib';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error: err } = await supabase.auth.signInWithPassword({ email, password });
    if (err) setError(err.message);
    setBusy(false);
  }

  return (
    <div className="center-page login-bg">
      <form className="card narrow" onSubmit={submit}>
        <div className="brand big">
          <img src="/favicon.svg" alt="" width="40" height="40" />
          <div>
            <div className="brand-name">SafeSite AI</div>
            <div className="brand-sub">Construction site PPE monitoring</div>
          </div>
        </div>
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" /></label>
        <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" /></label>
        {error && <div className="alert error">{error}</div>}
        <button className="btn primary full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="muted small">Admin account is created in the Supabase dashboard (Authentication → Users).</p>
      </form>
    </div>
  );
}
