import { useEffect, useState } from 'react';
import { api } from './api.js';
import { bestHours, countryShares, EUROPE, pct, sum } from './accountMetricsData.js';
import { Panel } from '@/components/panel';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

// Métricas de la cuenta: si llegas a quienes no te siguen, cuántos seguidores ganas, a qué hora conviene
// publicar y de dónde es tu audiencia (para ver si los anuncios a España/Europa suman gente).

const PERIODS = [7, 14, 28];
const GENDER = { F: 'Mujeres', M: 'Hombres', U: 'Sin dato' };

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString());
const pctText = (part, total) => { const p = pct(part, total); return p == null ? '—' : `${p}%`; };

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

const NoData = () => <p className="muted small">Sin datos todavía (Meta los da a cuentas con 100 seguidores o más).</p>;

function SectionError({ error }) {
  if (!error) return null;
  // El mensaje de Meta tal cual, para saber la razón real (un error de «permiso» de Meta no siempre es por el token).
  const meta = error.meta && (error.permission || error.meta !== error.message) ? ` (Meta: ${error.meta})` : '';
  const why = error.permission
    ? 'Meta no autoriza esta métrica para tu token. Arriba, en «Por qué Meta rechaza algunas métricas», está lo que se pudo revisar'
    : error.message;
  return <p className="muted small">Meta no dio este dato: {why}{meta}.</p>;
}

// Lo que se ve del token cuando Meta responde con error 10: la causa más probable y los datos para revisarla.
function Diagnosis({ diagnosis }) {
  if (!diagnosis) return null;
  const { facts, hints } = diagnosis;
  const page = facts.pages?.find((p) => p.igId && p.igId === facts.igUserId);
  return (
    <div className="banner">
      <p><strong>Por qué Meta rechaza algunas métricas</strong></p>
      <ul className="rules">{hints.map((h) => <li key={h.kind}>{h.text}</li>)}</ul>
      <details>
        <summary>Lo que se revisó del token</summary>
        <ul className="rules small">
          <li>App con la que se generó: {facts.app?.name || 'no se pudo leer'}</li>
          <li>Permisos concedidos: {facts.permissions ? facts.permissions.filter((p) => p.status === 'granted').map((p) => p.permission).join(', ') || 'ninguno' : 'no se pudieron leer'}</li>
          <li>Página conectada a la cuenta: {page ? `${page.name} (tareas: ${page.tasks.join(', ') || 'ninguna'})` : facts.pages ? 'el token no la ve' : 'no se pudo leer'}</li>
          <li>Páginas que ve el token: {facts.pages ? facts.pages.map((p) => p.name).join(', ') || 'ninguna' : 'no se pudieron leer'}</li>
          <li>API: {facts.host} {facts.version}</li>
        </ul>
      </details>
    </div>
  );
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
          <li>En developers.facebook.com, abre tu app y agrega los permisos <code>instagram_manage_insights</code> y <code>pages_read_engagement</code> (y <code>ads_read</code> si manejas la página de Facebook desde Business Manager).</li>
          <li>Genera un token nuevo (o el del usuario del sistema) marcando esos permisos además de los que ya tenías.</li>
          <li>Reemplaza <code>IG_ACCESS_TOKEN</code> en las variables de Railway (o en tu <code>.env</code>) y vuelve a cargar esta pestaña.</li>
        </ol>
      ) : (
        <ol className="rules">
          <li>En developers.facebook.com, abre tu app, entra al caso de uso de Instagram (API con inicio de sesión de Instagram) y agrega el permiso <code>instagram_business_manage_insights</code>.</li>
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
  const { hours, top } = bestHours(data.online?.hoursUtc, offsetHours());
  const maxHour = Math.max(1, ...hours.map((h) => h.value));

  const countries = data.demographics?.country || [];
  const countryTotal = sum(countries);
  const shares = countryShares(countries);
  const ages = data.demographics?.age || [];
  const genders = data.demographics?.gender || [];

  return (
    <>
      <p className="muted">
        @{data.account.username} · {fmt(data.account.followers)} seguidores hoy · últimos {data.range.days} días
        {' '}· actualizado {new Date(data.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
      </p>

      <p className="muted small">
        Si el alcance a quienes no te siguen es bajo, Instagram casi no te está mostrando a gente nueva y es difícil ganar seguidores.
      </p>

      <Diagnosis diagnosis={data.diagnosis} />

      <div className="stat-grid">
        <div className="stat">
          <span className="stat-label">Alcance a quienes no te siguen</span>
          {reach?.splitError ? (
            <>
              <span className="stat-value">—</span>
              <span className="muted small">
                Alcanzaste {fmt(reach.total)} cuentas, pero Meta no separó cuántas no te siguen. Mira «Vistas de quienes no te siguen».
              </span>
              <SectionError error={reach.splitError} />
            </>
          ) : (
            <>
              <span className="stat-value">{pctText(reach?.nonFollowers, reach?.total)}</span>
              <span className="muted small">{fmt(reach?.nonFollowers)} de {fmt(reach?.total)} cuentas alcanzadas</span>
            </>
          )}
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
            Tus seguidores están más conectados a las <strong>{top.map(hh).join(', ')}</strong>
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
      ) : !errors.online && <p className="muted small">Sin datos todavía (Meta solo lo da a cuentas con 100 seguidores o más).</p>}
      <SectionError error={errors.online} />

      <h3 className="sub">De dónde son tus seguidores</h3>
      {shares ? (
        <>
          <p>
            España: <strong>{shares.spain}%</strong> · Europa: <strong>{shares.europe}%</strong>
            <span className="muted small"> de los países que muestra Meta (los 45 principales)</span>
          </p>
          <Bars rows={countries.slice(0, 10).map((c) => ({ key: c.key, label: countryName(c.key), value: c.value }))}
            highlight={(k) => EUROPE.has(k)} total={countryTotal} />
        </>
      ) : !errors.demographics_country && <NoData />}
      <SectionError error={errors.demographics_country} />

      <div className="demo-grid">
        <div>
          <h3 className="sub">Edad</h3>
          {ages.length > 0
            ? <Bars rows={[...ages].sort((a, b) => a.key.localeCompare(b.key)).map((a) => ({ key: a.key, label: a.key, value: a.value }))} total={sum(ages)} />
            : !errors.demographics_age && <NoData />}
          <SectionError error={errors.demographics_age} />
        </div>
        <div>
          <h3 className="sub">Género</h3>
          {genders.length > 0
            ? <Bars rows={genders.map((g) => ({ key: g.key, label: GENDER[g.key] || g.key, value: g.value }))} total={sum(genders)} />
            : !errors.demographics_gender && <NoData />}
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
      // No dejar a la vista cifras de otro período bajo el botón del período nuevo.
      setData((prev) => (prev?.range?.days === d ? prev : null));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(days); }, [days]);

  return (
    <Panel>
      <div className="section-head">
        <h2>Métricas de la cuenta</h2>
        <div className="actions">
          <Tabs value={String(days)} onValueChange={(v) => setDays(Number(v))}>
            <TabsList aria-label="Período">
              {PERIODS.map((p) => (
                <TabsTrigger key={p} value={String(p)} disabled={loading}>{p} días</TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <Button variant="outline" onClick={() => load(days, true)} disabled={loading}>{loading ? 'Cargando…' : 'Actualizar'}</Button>
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      {!data && loading && <p className="muted">Pidiendo tus métricas a Instagram…</p>}
      {data?.missingPermission && <PermissionHelp tokenType={data.tokenType} />}

      {data && !data.missingPermission && (
        <div className={loading ? 'is-loading' : ''} aria-busy={loading}>
          <MetricsView data={data} />
        </div>
      )}
    </Panel>
  );
}
