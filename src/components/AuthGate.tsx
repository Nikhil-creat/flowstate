'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { api, getToken, setToken } from '@/lib/api';

export default function AuthGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { setAuthed(!!getToken()); setReady(true); }, []);
  if (!ready) return null;
  if (authed) return <>{children}</>;

  async function submit() {
    setBusy(true); setError('');
    try {
      const { token } = await api(`/api/auth/${mode}`, { method: 'POST', body: { email, password } });
      setToken(token); setAuthed(true);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <main className="auth">
      <div className="auth-card">
        <h1>FlowState</h1>
        <p className="muted">Draw a workflow, let AI fill the gaps, and watch it run.</p>
        <label>Email<input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" /></label>
        <label>Password (8+ characters)<input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} onKeyDown={(e) => e.key === 'Enter' && submit()} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy} onClick={submit}>{mode === 'login' ? 'Sign in' : 'Create account'}</button>
        <button className="link" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>
      </div>
    </main>
  );
}
