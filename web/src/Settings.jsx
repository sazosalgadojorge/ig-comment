import { useEffect, useState } from 'react';
import { api, call } from './api.js';
import { Setup } from './Stories.jsx';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Circle, CircleCheck } from 'lucide-react';
import { ErrorAlert } from '@/components/notice';

// Ajustes: conexión con Meta, registro de envíos (exportar y respaldo) y cerrar sesión. Antes estaban repartidos
// entre el menú «Registro» del encabezado y la pestaña Historias.
export default function Settings({ me, status, onExport, onBackup, onImport, onLogout }) {
  const [storage, setStorage] = useState(null);
  const [tiktok, setTiktok] = useState('Consultando…');
  const mb = (bytes) => (bytes / 1048576).toLocaleString('es-CL', { maximumFractionDigits: 2 }) + ' MB';
  useEffect(() => {
    call('/storage').then(setStorage).catch((e) => setError(e.message));
    api.tiktokStatus().then((t) => setTiktok(t.error ? 'Revisar conexión' : t.simulated ? 'Simulación' : t.connected ? 'Conectado' : t.configured ? 'Sin conectar' : 'Sin configurar')).catch(() => setTiktok('No disponible'));
  }, []);
  const [stories, setStories] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.stories().then(setStories).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  return (
    <div className="mt-4 grid gap-4">
      <Card className="page-section">
        <CardHeader>
          <CardTitle>Conexión con Meta</CardTitle>
          <CardDescription>Estado de la cuenta y los avisos de historias.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex items-start gap-2 text-sm">
            {me ? <CircleCheck className="mt-0.5 size-4 shrink-0" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
            <div>
              <div className="font-medium">Cuenta de Instagram</div>
              <div className="text-muted-foreground">{me ? `@${me.username}${status?.mock ? ' · modo simulación (no se llama a Meta)' : ''}` : 'Sin conectar: revisa IG_ACCESS_TOKEN en Railway'}</div>
            </div>
          </div>
          <ErrorAlert>{error}</ErrorAlert>
          {stories && <Setup webhook={stories.webhook} lastWebhookAt={stories.replies?.lastWebhookAt} onSubscribed={load} />}
        </CardContent>
      </Card>

      <Card className="page-section">
        <CardHeader>
          <CardTitle>Integraciones y almacenamiento</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <p>TikTok · {tiktok}</p><p>SoundCloud · {storage ? storage.soundcloud ? 'Configurado' : 'Sin configurar' : '—'}</p>
          <p>Datos y archivos locales · {storage ? mb(storage.disk) : '—'}</p>
          {storage?.available != null && <p className={storage.available < 600 * 1048576 ? 'text-destructive' : ''}>
            Espacio libre del volumen · {mb(storage.available)} de {mb(storage.capacity)}
            {storage.available < 600 * 1048576 && ' · Revisa el espacio antes de subir videos.'}
          </p>}
          <p>Descargas vinculadas en R2 · {storage ? mb(storage.remote) : '—'}</p>
        </CardContent>
      </Card>

      <Card className="page-section">
        <CardHeader>
          <CardTitle>Registro de envíos</CardTitle>
          <CardDescription>El registro permite evitar envíos duplicados.</CardDescription>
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
        <Card className="page-section">
          <CardHeader>
            <CardTitle>Sesión</CardTitle>
            <CardDescription>{me ? `Iniciada como @${me.username}` : 'Sesión iniciada'}</CardDescription>
            <CardAction><Button variant="outline" onClick={onLogout}>Salir</Button></CardAction>
          </CardHeader>
        </Card>
      )}
    </div>
  );
}
