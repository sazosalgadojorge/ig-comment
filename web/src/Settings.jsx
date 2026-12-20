import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Setup } from './Stories.jsx';

// Ajustes: conexión con Meta, registro de envíos (exportar y respaldo) y cerrar sesión. Antes estaban repartidos
// entre el menú «Registro» del encabezado y la pestaña Historias.
export default function Settings({ me, status, onExport, onBackup, onImport, onLogout }) {
  const [stories, setStories] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.stories().then(setStories).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  return (
    <>
      <section>
        <h2>Conexión con Meta</h2>
        <ul className="checklist">
          <li className={me ? 'ok' : 'todo'}>
            <span aria-hidden="true">{me ? '✓' : '○'}</span>
            <div>
              <strong>Cuenta de Instagram</strong>
              <div className="muted small">{me ? `@${me.username}${status?.mock ? ' · modo simulación (no se llama a Meta)' : ''}` : 'Sin conectar: revisa IG_ACCESS_TOKEN en Railway'}</div>
            </div>
          </li>
        </ul>
        <p className="muted small">Si falta el permiso de métricas, Medir › Tu cuenta muestra qué revisar del token.</p>
        {error && <p className="error">{error}</p>}
        {stories && <Setup webhook={stories.webhook} lastWebhookAt={stories.replies?.lastWebhookAt} onSubscribed={load} />}
      </section>

      <section>
        <h2>Registro de envíos</h2>
        <p className="muted">Guarda a quién ya se le mandó DM, para no repetir. Descarga un respaldo de vez en cuando.</p>
        <div className="actions">
          <button onClick={onExport}>Exportar envíos (CSV)</button>
          <button onClick={onBackup}>Descargar respaldo</button>
          <label className="button file">
            Importar respaldo
            <input type="file" accept="application/json,.json" onChange={(e) => { onImport(e.target.files[0]); e.target.value = ''; }} />
          </label>
        </div>
      </section>

      {onLogout && (
        <section className="section-head">
          <span>{me ? <>Sesión iniciada como <strong>@{me.username}</strong></> : 'Sesión iniciada'}</span>
          <button onClick={onLogout}>Salir</button>
        </section>
      )}
    </>
  );
}
