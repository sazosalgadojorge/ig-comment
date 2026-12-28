import { lazy, Suspense, useEffect, useState } from 'react';
import { api, apiServer } from './api.js';

import { HomeSkeleton } from './HomeSkeletons';
import { routeFromLocation } from './nav.js';
import Brand from './Brand.jsx';
import { Spinner } from './Flash.jsx';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { ErrorAlert } from '@/components/notice';

const App = lazy(() => import('./App.jsx'));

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
    if (!error && routeFromLocation(window.location).screen === 'inicio') return <HomeSkeleton />;
    return (
      <main data-slot="page" className="mx-auto grid min-h-svh max-w-md place-items-center p-6">
        {error ? <ErrorAlert title="No pude conectar con el servidor">{apiServer ? `${apiServer}: ` : ''}{error}</ErrorAlert> : <Spinner />}
      </main>
    );
  }
  if (session.authenticated) return <Suspense fallback={<HomeSkeleton />}><App onLogout={session.authRequired ? logout : null} /></Suspense>;

  return (
    <main data-slot="page" className="grid min-h-svh place-items-center bg-muted p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <Brand />
          <CardDescription>DMs automáticos a quienes comentan tus reels.{apiServer ? ` Servidor: ${apiServer}` : ''}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={login} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="password">Contraseña</Label>
              <Input id="password" type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <ErrorAlert>{error}</ErrorAlert>
            <Button type="submit" className="w-full" disabled={busy || !password}>Entrar</Button>
          </form>
          <div className="mt-5 flex justify-center gap-4 text-xs text-muted-foreground">
            <a className="hover:underline" href={(apiServer || '') + '/privacidad'}>Privacidad</a>
            <a className="hover:underline" href={(apiServer || '') + '/eliminar-datos'}>Eliminar mis datos</a>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
