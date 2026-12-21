import { useEffect, useState } from 'react';
import { api, apiServer } from './api.js';
import App from './App.jsx';
import Brand from './Brand.jsx';
import { Spinner } from './Flash.jsx';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

// Pide la contraseña cuando la app está publicada (APP_PASSWORD en el servidor).
export default function Gate() {
  const [session, setSession] = useState(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.session().then(setSession).catch((e) => setError(e.message));
    const expired = () => setSession((s) => ({ ...s, authenticated: false }));
    window.addEventListener('auth-required', expired);
    return () => window.removeEventListener('auth-required', expired);
  }, []);

  async function login(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.login(password);
      setPassword('');
      setSession({ authRequired: true, authenticated: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api.logout().catch(() => {});
    setSession({ authRequired: true, authenticated: false });
  }

  if (!session) {
    return (
      <main>
        {error ? <p className="error">No pude conectar con el servidor{apiServer ? ` (${apiServer})` : ''}: {error}</p> : <Spinner />}
      </main>
    );
  }
  if (session.authenticated) return <App onLogout={session.authRequired ? logout : null} />;

  return (
    <main className="login">
      <Brand />
      <p className="muted">DMs automáticos a quienes comentan tus reels.</p>
      {apiServer && <p className="muted">Servidor: {apiServer}</p>}
      <form onSubmit={login}>
        <label>
          Contraseña
          <Input type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        <Button disabled={busy || !password}>Entrar</Button>
      </form>
    </main>
  );
}
