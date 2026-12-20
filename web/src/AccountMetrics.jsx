import { useEffect, useState } from 'react';
import { api } from './api.js';

// Métricas de la cuenta: si llegas a quienes no te siguen, cuántos seguidores ganas, a qué hora conviene
// publicar y de dónde es tu audiencia (para ver si los anuncios a España/Europa suman gente).

const PERIODS = [7, 14, 28];
const EUROPE = new Set(['ES', 'PT', 'FR', 'IT', 'DE', 'GB', 'IE', 'NL', 'BE', 'LU', 'CH', 'AT', 'SE', 'NO', 'DK', 'FI', 'IS', 'PL', 'CZ', 'SK', 'HU', 'RO', 'BG', 'GR', 'HR', 'SI', 'RS', 'BA', 'ME', 'MK', 'AL', 'EE', 'LV', 'LT', 'UA', 'MT', 'CY', 'AD', 'MC']);
const GENDER = { F: 'Mujeres', M: 'Hombres', U: 'Sin dato' };

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString());
const pct = (part, total) => (part == null || !total ? null : Math.round((part / total) * 100));
const pctText = (part, total) => { const p = pct(part, total); return p == null ? '—' : `${p}%`; };
const sum = (list) => (list || []).reduce((t, r) => t + (Number(r.value) || 0), 0);

let regionNames = null;
function countryName(code) {
  try {
    regionNames ||= new Intl.DisplayNames(['es'], { type: 'region' });
    return regionNames.of(code) || code;
  } catch {
    return code;
  }
}

// Desplazamiento del navegador para pasar las horas UTC del servidor a la hora local.
const offsetHours = () => Math.round(-new Date().getTimezoneOffset() / 60);
const zoneName = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'tu zona horaria';
  }
};
const hh = (h) => `${String(h).padStart(2, '0')}:00`;

function SectionError({ error }) {
  if (!error) return null;
  return <p className="muted small">Meta no dio este dato: {error.permission ? 'falta el permiso de métricas.' : error.message}</p>;
}

function Bars({ rows, highlight = () => false, total }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="hbars">
      {rows.map((r) => (
        <li key={r.key} className={highlight(r.key) ? 'hl' : ''}>
          <span className="hbar-label">{r.label}</span>
          <span className="hbar-track"><span className="hbar-fill" style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="hbar-value">{total ? pctText(r.value, total) : fmt(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

function PermissionHelp({ tokenType }) {
  return (
    <div className="banner">
      <p><strong>Tu token no tiene el permiso de métricas de Instagram.</strong> Sin él, Meta no entrega estas cifras.</p>
      {tokenType === 'facebook' ? (
        <ol className="rules">
          <li>En developers.facebook.com, abre tu app y agrega los permisos <code>instagram_manage_insights</code> y <code>pages_read_engagement</code>.</li>
          <li>Genera un token nuevo (o el del usuario del sistema) marcando esos permisos además de los que ya tenías.</li>
          <li>Reemplaza <code>IG_ACCESS_TOKEN</code> en las variables de Railway (o en tu <code>.env</code>) y vuelve a cargar esta pestaña.</li>
        </ol>
      ) : (
        <ol className="rules">
          <li>En developers.facebook.com, abre tu app &gt; Instagram &gt; Configuración de la API con inicio de sesión de Instagram y agrega el permiso <code>instagram_business_manage_insights</code>.</li>
          <li>Genera un token nuevo para tu cuenta con ese permiso además de los que ya tenías (comentarios, mensajes y publicar).</li>
          <li>Reemplaza <code>IG_ACCESS_TOKEN</code> en las variables de Railway (o en tu <code>.env</code>) y vuelve a cargar esta pestaña.</li>
        </ol>
      )}
    </div>
  );
}

// Lo que se ve con las métricas ya cargadas (separado para poder probarlo sin Meta).
export function MetricsView({ data }) {
  const errors = data.errors || {};
  const reach = data.reach;
  const views = data.views;
  const follows = data.follows;
  const net = follows?.follows != null && follows?.unfollows != null ? follows.follows - follows.unfollows : null;
  const daily = data.followerCount || [];
  const maxDaily = Math.max(1, ...daily.map((d) => d.value));

  // Horas en la zona del navegador, con las 3 de más seguidores conectados.
  const off = offsetHours();
  const hours = data.online ? data.online.hoursUtc.map((value, utc) => ({ hour: (utc + off + 24) % 24, value })).sort((a, b) => a.hour - b.hour) : [];
  const top = [...hours].sort((a, b) => b.value - a.value).slice(0, 3).map((h) => h.hour);
  const maxHour = Math.max(1, ...hours.map((h) => h.value));

  const countries = data.demographics?.country || [];
  const countryTotal = sum(countries);
  const spain = countries.find((c) => c.key === 'ES')?.value;
  const europe = sum(countries.filter((c) => EUROPE.has(c.key)));
  const ages = data.demographics?.age || [];
  const genders = data.demographics?.gender || [];

  return (
    <>
      <p className="muted">
        @{data.account.username} · {fmt(data.account.followers)} seguidores hoy · últimos {data.range.days} días
        {' '}· actualizado {new Date(data.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
      </p>

      <div className="stat-grid">
        <div className="stat">
          <span className="stat-label">Alcance a quienes no te siguen</span>
          <span className="stat-value">{pctText(reach?.nonFollowers, reach?.total)}</span>
          <span className="muted small">{fmt(reach?.nonFollowers)} de {fmt(reach?.total)} cuentas alcanzadas</span>
          <SectionError error={errors.reach} />
        </div>
        <div className="stat">
          <span className="stat-label">Vistas de quienes no te siguen</span>
          <span className="stat-value">{pctText(views?.nonFollowers, views?.total)}</span>
          <span className="muted small">{fmt(views?.nonFollowers)} de {fmt(views?.total)} vistas</span>
          <SectionError error={errors.views} />
        </div>
        <div className="stat">
          <span className="stat-label">Seguidores en el período</span>
          <span className="stat-value">{net == null ? '—' : `${net > 0 ? '+' : ''}${fmt(net)}`}</span>
          <span className="muted small">{fmt(follows?.follows)} te siguieron · {fmt(follows?.unfollows)} dejaron de seguirte</span>
          <SectionError error={errors.follows} />
        </div>
      </div>

      <h3 className="sub">Seguidores nuevos por día</h3>
      {daily.length > 0 ? (
        <>
          <div className="vbars" role="img" aria-label="Seguidores nuevos por día">
            {daily.map((d) => (
              <span key={d.date} className="vbar" style={{ height: `${Math.max(2, (d.value / maxDaily) * 100)}%` }}
                title={`${new Date(`${d.date}T12:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' })}: ${d.value}`} />
            ))}
          </div>
          <p className="muted small">
            {fmt(sum(daily))} en {daily.length} días · del {new Date(`${daily[0].date}T12:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' })}
            {' '}al {new Date(`${daily.at(-1).date}T12:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' })}. Meta no incluye hoy.
          </p>
        </>
      ) : !errors.followerCount && <p className="muted small">Sin datos (Meta solo lo da a cuentas con 100 seguidores o más).</p>}
      <SectionError error={errors.followerCount} />

      <h3 className="sub">Mejor hora para publicar</h3>
      {hours.length > 0 ? (
        <>
          <p>
            Tus seguidores están más conectados a las <strong>{[...top].sort((a, b) => a - b).map(hh).join(', ')}</strong>
            <span className="muted small"> ({zoneName()}, promedio de {data.online.days} días)</span>. Publica un poco antes.
          </p>
          <div className="vbars hours" role="img" aria-label="Seguidores conectados por hora">
            {hours.map((h) => (
              <span key={h.hour} className={`vbar${top.includes(h.hour) ? ' hl' : ''}`} style={{ height: `${Math.max(2, (h.value / maxHour) * 100)}%` }}
                title={`${hh(h.hour)}: ${fmt(h.value)} conectados`} />
            ))}
          </div>
          <div className="hours-axis muted small"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
        </>
      ) : !errors.online && <p className="muted small">Sin datos todavía.</p>}
      <SectionError error={errors.online} />

      <h3 className="sub">De dónde son tus seguidores</h3>
      {countries.length > 0 && (
        <>
          <p>
            España: <strong>{pctText(spain || 0, countryTotal)}</strong> · Europa: <strong>{pctText(europe, countryTotal)}</strong>
            <span className="muted small"> de los países que muestra Meta (los 45 principales)</span>
          </p>
          <Bars rows={countries.slice(0, 10).map((c) => ({ key: c.key, label: countryName(c.key), value: c.value }))}
            highlight={(k) => EUROPE.has(k)} total={countryTotal} />
        </>
      )}
      <SectionError error={errors.demographics_country} />

      <div className="demo-grid">
        <div>
          <h3 className="sub">Edad</h3>
          {ages.length > 0 && <Bars rows={[...ages].sort((a, b) => a.key.localeCompare(b.key)).map((a) => ({ key: a.key, label: a.key, value: a.value }))} total={sum(ages)} />}
          <SectionError error={errors.demographics_age} />
        </div>
        <div>
          <h3 className="sub">Género</h3>
          {genders.length > 0 && <Bars rows={genders.map((g) => ({ key: g.key, label: GENDER[g.key] || g.key, value: g.value }))} total={sum(genders)} />}
          <SectionError error={errors.demographics_gender} />
        </div>
      </div>
    </>
  );
}

export default function AccountMetrics() {
  const [days, setDays] = useState(28);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load(d = days, fresh = false) {
    setLoading(true);
    setError('');
    try {
      setData(await api.accountInsights(d, fresh));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(days); }, [days]);

  return (
    <section>
      <div className="section-head">
        <h2>Métricas de la cuenta</h2>
        <div className="actions">
          <nav className="tabs" aria-label="Período">
            {PERIODS.map((p) => (
              <button key={p} className={days === p ? 'active' : ''} onClick={() => setDays(p)} disabled={loading}>{p} días</button>
            ))}
          </nav>
          <button onClick={() => load(days, true)} disabled={loading}>{loading ? 'Cargando…' : 'Actualizar'}</button>
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      {!data && loading && <p className="muted">Pidiendo tus métricas a Instagram…</p>}
      {data?.missingPermission && <PermissionHelp tokenType={data.tokenType} />}

      {data && !data.missingPermission && <MetricsView data={data} />}
    </section>
  );
}
