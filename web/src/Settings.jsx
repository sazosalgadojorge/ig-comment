import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Setup } from './Stories.jsx';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

// Ajustes: conexión con Meta, registro de envíos (exportar y respaldo) y cerrar sesión. Antes estaban repartidos
// entre el menú «Registro» del encabezado y la pestaña Historias.
export default function Settings({ me, status, onExport, onBackup, onImport, onLogout }) {
  const [stories, setStories] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.stories().then(setStories).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const title = 'font-serif text-lg font-medium';
  return (
    <div className="mt-4 grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle className={title}>Conexión con Meta</CardTitle>
          <CardDescription>Si falta el permiso de métricas, Medir › Tu cuenta muestra qué revisar del token.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="checklist">
            <li className={me ? 'ok' : 'todo'}>
              <span aria-hidden="true">{me ? '✓' : '○'}</span>
              <div>
                <strong>Cuenta de Instagram</strong>
                <div className="muted small">{me ? `@${me.username}${status?.mock ? ' · modo simulación (no se llama a Meta)' : ''}` : 'Sin conectar: revisa IG_ACCESS_TOKEN en Railway'}</div>
              </div>
            </li>
          </ul>
          {error && <p className="error">{error}</p>}
          {stories && <Setup webhook={stories.webhook} lastWebhookAt={stories.replies?.lastWebhookAt} onSubscribed={load} />}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className={title}>Registro de envíos</CardTitle>
          <CardDescription>Guarda a quién ya se le mandó DM, para no repetir. Descarga un respaldo de vez en cuando.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={onExport}>Exportar envíos (CSV)</Button>
          <Button variant="outline" onClick={onBackup}>Descargar respaldo</Button>
          <Button variant="outline" asChild>
            <label className="cursor-pointer">
              Importar respaldo
              <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => { onImport(e.target.files[0]); e.target.value = ''; }} />
            </label>
          </Button>
        </CardContent>
      </Card>

      {onLogout && (
        <Card className="flex-row flex-wrap items-center justify-between gap-3 px-6">
          <span>{me ? <>Sesión iniciada como <strong>@{me.username}</strong></> : 'Sesión iniciada'}</span>
          <Button variant="outline" onClick={onLogout}>Salir</Button>
        </Card>
      )}
    </div>
  );
}
