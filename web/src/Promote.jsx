import { useEffect, useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import { api } from './api.js';
import { gatesApi } from './gatesApi.js';
import { adsApi, COUNTRY_NAMES, GOAL_TEXT, AUDIENCE_TEXT, money } from './adsApi.js';
import { adsManagerUrl, budgetPresets, goodForNew, whyPromote } from './adsData.js';
import { selectClass } from './Views';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorAlert, Loading, Notice } from '@/components/notice';
import { useConfirm } from '@/components/confirm';

const STEPS = ['Publicación', 'A quién', 'Objetivo', 'Presupuesto', 'Revisar'];
const AUDIENCES = [
  { id: 'new', title: 'Gente que no me conoce', tag: 'Recomendado', desc: 'Llega a personas nuevas. No se le muestra a quien interactuó con tu Instagram en el último año.' },
  { id: 'like', title: 'Gente parecida a mis mejores fans', desc: 'Desconocidos que se comportan como quienes descargaron tu música.', soon: true },
  { id: 'fans', title: 'Mis seguidores y fans', desc: 'Para lanzamientos: solo quienes ya interactuaron contigo.' },
];
const GOALS = [
  { id: 'reach', desc: 'El máximo de personas al menor costo, máximo 2 veces por persona a la semana.' },
  { id: 'follow', desc: 'Meta busca a quienes suelen visitar el perfil y seguir.' },
  { id: 'download', desc: 'Los lleva a tu página de descarga.' },
];
const REVIEW_GOAL = { reach: 'que te conozcan', follow: 'que te sigan', download: 'que descarguen tu música' };
const AGES = [18, 21, 25, 30, 35, 40, 45, 55, 65];

// Tarjeta elegible (radio) con el mismo aspecto en todos los pasos.
function Choice({ on, disabled, onPick, title, tag, desc }) {
  return (
    <button
      type="button" role="radio" aria-checked={on} disabled={disabled} onClick={onPick}
      className={cn('flex w-full items-start gap-3 rounded-lg border p-4 text-left transition-colors disabled:opacity-50',
        on ? 'border-primary bg-primary/5' : 'hover:bg-muted/50')}
    >
      <span className={cn('mt-0.5 size-4 shrink-0 rounded-full border-2', on ? 'border-[5px] border-primary' : 'border-muted-foreground/50')} />
      <span className="grid gap-1">
        <span className="font-medium">{title} {tag && <span className="text-sm font-normal text-primary">{tag}</span>}</span>
        <span className="text-sm text-muted-foreground">{desc}</span>
      </span>
    </button>
  );
}

function Pill({ on, onClick, children, ...rest }) {
  return <Button type="button" size="sm" variant={on ? 'default' : 'outline'} aria-pressed={on} onClick={onClick} {...rest}>{children}</Button>;
}

// Promocionar una publicación de Instagram en cinco pasos. target.mediaId la deja elegida (botón de «Publicaciones»).
export default function Promote({ target, go }) {
  const [confirm, confirmDialog] = useConfirm();
  const [status, setStatus] = useState(null);
  const [posts, setPosts] = useState(null);
  const [gates, setGates] = useState({ base: '', list: [] });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [step, setStep] = useState(target?.mediaId ? 1 : 0);
  const [f, setF] = useState({ mediaId: target?.mediaId || '', audience: 'new', goal: 'reach', daily: null, days: 7, countries: ['CL'], ageMin: 18, ageMax: 34, interests: [], link: '', activate: false });
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [pick, setPick] = useState('recent');
  const [pq, setPq] = useState('');
  const set = (patch) => setF((x) => ({ ...x, ...patch }));

  useEffect(() => {
    adsApi.status().then(setStatus).catch((e) => setError(e.message));
    api.postMetrics().then((d) => setPosts(d.posts)).catch((e) => setError(e.message));
    gatesApi.list().then((d) => setGates({ base: d.base, list: d.gates || [] })).catch(() => {});
  }, []);

  // Búsqueda de intereses con una pausa corta mientras se escribe.
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return undefined; }
    const t = setTimeout(() => adsApi.interests(q).then((d) => setFound(d.interests)).catch(() => setFound([])), 300);
    return () => clearTimeout(t);
  }, [q]);

  const good = useMemo(() => goodForNew(posts || []), [posts]);
  // Por defecto las más recientes; «Sugeridas» filtra las buenas para gente nueva. El buscador mira el texto.
  const shown = useMemo(() => {
    const needle = pq.trim().toLowerCase();
    return [...(posts || [])]
      .filter((p) => pick !== 'good' || good.has(p.id))
      .filter((p) => !needle || (p.caption || '').toLowerCase().includes(needle))
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  }, [posts, good, pick, pq]);
  const post = posts?.find((p) => p.id === f.mediaId) || (target?.post?.id === f.mediaId ? target.post : null);
  const currency = status?.currency || 'USD';
  const presets = budgetPresets(currency, status?.maxDaily);
  const daily = f.daily ?? presets[Math.min(1, presets.length - 1)];
  const total = daily * f.days;
  const gateLink = (g) => `${gates.base}/${g.code}`;

  const stepOk = [
    !!post,
    f.audience !== 'like' && f.countries.length > 0,
    f.goal !== 'download' || !!f.link,
    daily > 0 && f.days >= 1 && f.days <= 30,
    true,
  ];

  async function submit() {
    if (f.activate && !(await confirm({
      title: '¿Crear y activar ahora?',
      description: `Empieza a gastar de inmediato: hasta ${money(daily, currency)} por día durante ${f.days} días (máximo ${money(total, currency)}).`,
      confirmLabel: 'Crear y activar',
    }))) return;
    setBusy(true);
    setError('');
    try {
      const created = await adsApi.create({ ...f, daily, caption: post?.caption, permalink: post?.permalink });
      setDone(created);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (status && !status.configured) {
    return (
      <Card className="page-section my-4">
        <CardHeader>
          <CardTitle>Conecta tu cuenta publicitaria</CardTitle>
          <CardDescription>Para promocionar desde aquí, el servidor necesita acceso a tu cuenta de anuncios de Meta.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          {status.error && <ErrorAlert>{status.error}</ErrorAlert>}
          {status.missing?.length > 0 && <p className="m-0">Falta: <strong>{status.missing.join(', ')}</strong>.</p>}
          <ol className="m-0 grid list-decimal gap-2 pl-5">
            <li>En Business Manager, genera el token del usuario del sistema con los permisos <code>ads_management</code> y <code>ads_read</code> (además de los de Instagram que ya tiene).</li>
            <li>Copia el ID de tu cuenta publicitaria (<code>act_…</code>) y el de la página de Facebook conectada a tu Instagram.</li>
            <li>En Railway, agrega <code>META_AD_ACCOUNT_ID</code> y <code>META_PAGE_ID</code>. Opcional: <code>ADS_MAX_DAILY</code>, el tope por día.</li>
          </ol>
        </CardContent>
      </Card>
    );
  }

  if (done) {
    return (
      <Card className="page-section my-4">
        <CardHeader>
          <CardTitle>{done.activationUnknown ? 'Activación por confirmar' : done.needsAd ? 'Falta elegir el anuncio en Meta' : done.status === 'ACTIVE' ? 'Promoción creada y activa' : 'Promoción creada en pausa'}</CardTitle>
          <CardDescription>{done.activationUnknown ? 'Consulta el estado en Mis anuncios antes de volver a intentarlo.' : done.needsAd ?
            'Meta bloqueó la creación del anuncio porque la app está en desarrollo. La campaña y el conjunto quedaron en pausa. En Meta, crea un anuncio con «Usar publicación existente», elige el reel y revisa las fechas y el presupuesto antes de activar el conjunto y la campaña.' :
            done.status === 'ACTIVE' ? 'Meta revisará la promoción antes de mostrarla.' : 'Actívala desde «Mis anuncios» cuando quieras.'}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {done.needsAd && <Button className="h-auto whitespace-normal" asChild><a href={adsManagerUrl(done)} target="_blank" rel="noreferrer">Terminar en el Administrador de anuncios</a></Button>}
          <Button variant={done.needsAd ? 'outline' : 'default'} onClick={() => go('anuncios')}>Ver mis anuncios</Button>
          <Button variant="outline" onClick={() => { setDone(null); setStep(0); set({ mediaId: '' }); }}>Promocionar otra</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      {confirmDialog}
      {status?.mock && <Notice className="my-4" title="Modo simulado">Nada llega a Meta ni gasta dinero.</Notice>}
      <ol className="my-4 flex flex-wrap gap-2 p-0" aria-label="Pasos">
        {STEPS.map((label, i) => (
          <li key={label} className="list-none">
            <button
              type="button" onClick={() => i < step && setStep(i)} disabled={i > step}
              aria-current={i === step ? 'step' : undefined}
              className={cn('flex items-center gap-2 rounded-full px-3 py-1.5 text-sm', i === step ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground', i < step && 'hover:text-foreground')}
            >
              <span className={cn('grid size-5 place-items-center rounded-full text-xs font-semibold', i === step ? 'bg-primary text-primary-foreground' : 'bg-muted')}>
                {i < step ? <Check className="size-3" /> : i + 1}
              </span>
              {label}
            </button>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-start gap-6">
        <Card className="min-w-0 flex-[999_1_520px]">
          <CardContent className="grid gap-5">
            <ErrorAlert>{error}</ErrorAlert>

            {step === 0 && (
              <>
                <div className="grid gap-1">
                  <h2 className="m-0 text-xl font-semibold">¿Qué quieres promocionar?</h2>
                  <p className="m-0 text-sm text-muted-foreground">Toca la que quieras. Las marcadas «Sugerida» le gustaron a gente que no te sigue.</p>
                </div>
                {!posts && <Loading>Cargando tus publicaciones…</Loading>}
                {posts && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill on={pick === 'recent'} onClick={() => setPick('recent')}>Recientes {posts.length}</Pill>
                    <Pill on={pick === 'good'} onClick={() => setPick('good')} disabled={!good.size}>Sugeridas {good.size}</Pill>
                    <Input aria-label="Buscar por texto" placeholder="Buscar por texto…" value={pq} onChange={(e) => setPq(e.target.value)} className="h-9 min-w-40 flex-1" />
                  </div>
                )}
                {posts && !shown.length && <p className="m-0 text-sm text-muted-foreground">No hay publicaciones con ese filtro.</p>}
                <div role="radiogroup" aria-label="Publicación" className="grid max-h-[32rem] grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-4">
                  {shown.map((p) => {
                    const on = f.mediaId === p.id;
                    return (
                      <button
                        key={p.id} type="button" role="radio" aria-checked={on} onClick={() => set({ mediaId: p.id })}
                        aria-label={`${p.caption || 'Sin texto'}, ${new Date(p.timestamp).toLocaleDateString()}`}
                        title={p.caption || '(sin texto)'}
                        className={cn('group relative aspect-[3/4] overflow-hidden rounded-lg bg-muted text-left outline-none ring-offset-2 ring-offset-background focus-visible:ring-2 focus-visible:ring-primary',
                          on && 'ring-2 ring-primary')}
                      >
                        {p.thumbnail
                          ? <img src={p.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover transition-transform group-hover:scale-105" />
                          : <span className="absolute inset-0 grid place-items-center p-2 text-center text-xs text-muted-foreground">{(p.caption || '(sin texto)').slice(0, 60)}</span>}
                        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 pt-6 pb-1.5 text-[11px] leading-tight text-white">
                          <span className="block font-semibold tabular-nums">{(p.metrics?.views ?? 0).toLocaleString()} vistas</span>
                          <span className="block opacity-80">{new Date(p.timestamp).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · {p.type === 'reel' ? 'Reel' : p.type === 'carousel' ? 'Carrusel' : 'Foto'}</span>
                        </span>
                        {good.has(p.id) && <span className="absolute top-1.5 left-1.5 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-primary">Sugerida</span>}
                        {on && <span className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-primary text-primary-foreground"><Check className="size-4" /></span>}
                      </button>
                    );
                  })}
                </div>
                {post && <p className="m-0 truncate text-sm"><span className="text-muted-foreground">Elegida:</span> {post.caption || '(sin texto)'}</p>}
              </>
            )}

            {step === 1 && (
              <>
                <h2 className="m-0 text-xl font-semibold">¿A quién quieres llegar?</h2>
                <div role="radiogroup" aria-label="Público" className="grid gap-2">
                  {AUDIENCES.map((a) => (
                    <Choice key={a.id} on={f.audience === a.id} disabled={a.soon} onPick={() => set({ audience: a.id })}
                      title={a.title} tag={a.soon ? 'Próximamente' : a.tag} desc={a.desc} />
                  ))}
                </div>
                <div className="grid gap-2">
                  <Label>Países</Label>
                  <div className="flex flex-wrap gap-2">
                    {(status?.countries || Object.keys(COUNTRY_NAMES)).map((c) => (
                      <Pill key={c} on={f.countries.includes(c)} onClick={() => set({ countries: f.countries.includes(c) ? f.countries.filter((x) => x !== c) : [...f.countries, c] })}>{COUNTRY_NAMES[c] || c}</Pill>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="grid gap-2">
                    <Label htmlFor="age-min">Edad desde</Label>
                    <select id="age-min" className={selectClass} value={f.ageMin} onChange={(e) => set({ ageMin: Number(e.target.value), ageMax: Math.max(f.ageMax, Number(e.target.value)) })}>
                      {AGES.filter((a) => a < 65).map((a) => <option key={a} value={a}>{a}</option>)}
                    </select>
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="age-max">hasta</Label>
                    <select id="age-max" className={selectClass} value={f.ageMax} onChange={(e) => set({ ageMax: Number(e.target.value) })}>
                      {AGES.filter((a) => a > f.ageMin).map((a) => <option key={a} value={a}>{a === 65 ? '65+' : a}</option>)}
                    </select>
                  </div>
                </div>
                {f.audience === 'new' && (
                  <div className="grid gap-2">
                    <Label htmlFor="interest-q">Intereses <span className="font-normal text-muted-foreground">(opcional)</span></Label>
                    {f.interests.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {f.interests.map((i) => (
                          <Badge key={i.id} variant="secondary" className="gap-1 py-1">
                            {i.name}
                            <button type="button" aria-label={`Quitar ${i.name}`} onClick={() => set({ interests: f.interests.filter((x) => x.id !== i.id) })}><X className="size-3" /></button>
                          </Badge>
                        ))}
                      </div>
                    )}
                    <Input id="interest-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Busca: reggaetón, DJ, techno…" />
                    {found.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {found.filter((x) => !f.interests.some((i) => i.id === x.id)).map((x) => (
                          <Button key={x.id} type="button" size="sm" variant="outline" onClick={() => { set({ interests: [...f.interests, { id: x.id, name: x.name }].slice(0, 10) }); setQ(''); }}>+ {x.name}</Button>
                        ))}
                      </div>
                    )}
                    <p className="m-0 text-sm text-muted-foreground">Edad e intereses son pistas: la IA de Meta (Advantage+) puede ampliarlas si encuentra gente que responde mejor. Los países sí son un límite.</p>
                  </div>
                )}
              </>
            )}

            {step === 2 && (
              <>
                <h2 className="m-0 text-xl font-semibold">¿Qué quieres que haga esa gente?</h2>
                <div role="radiogroup" aria-label="Objetivo" className="grid gap-2">
                  {GOALS.map((g) => <Choice key={g.id} on={f.goal === g.id} onPick={() => set({ goal: g.id })} title={GOAL_TEXT[g.id]} desc={g.desc} />)}
                </div>
                {f.goal === 'download' && (
                  <div className="grid gap-2">
                    <Label htmlFor="gate">Página de descarga</Label>
                    {gates.list.length ? (
                      <select id="gate" className={selectClass} value={f.link} onChange={(e) => set({ link: e.target.value })}>
                        <option value="">Elige una página…</option>
                        {gates.list.map((g) => <option key={g.id} value={gateLink(g)}>{g.title || g.slug}</option>)}
                      </select>
                    ) : <p className="m-0 text-sm text-muted-foreground">Todavía no tienes páginas de descarga. Crea una en «Páginas de descarga».</p>}
                  </div>
                )}
              </>
            )}

            {step === 3 && (
              <>
                <div className="grid gap-1">
                  <h2 className="m-0 text-xl font-semibold">¿Cuánto y por cuántos días?</h2>
                  <p className="m-0 text-sm text-muted-foreground">Nunca se gasta más de lo que ves aquí.</p>
                </div>
                <div className="grid gap-2">
                  <Label>Por día</Label>
                  <div className="flex flex-wrap gap-2">
                    {presets.map((v) => <Pill key={v} on={daily === v} onClick={() => set({ daily: v })}>{money(v, currency)}</Pill>)}
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="days">Duración</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    {[3, 7, 14].map((v) => <Pill key={v} on={f.days === v} onClick={() => set({ days: v })}>{v} días</Pill>)}
                    <Input id="days" type="number" min={1} max={30} className="w-24" value={f.days} onChange={(e) => set({ days: Math.min(30, Math.max(1, Math.round(Number(e.target.value) || 1))) })} />
                  </div>
                </div>
                <div className="rounded-lg bg-muted p-4">
                  <p className="m-0 text-sm text-muted-foreground">Total máximo</p>
                  <p className="m-0 text-3xl font-semibold tabular-nums">{money(total, currency)}</p>
                </div>
                <p className="m-0 text-sm text-muted-foreground">Tope por día: {money(status?.maxDaily ?? 0, currency)} (se cambia con ADS_MAX_DAILY).</p>
              </>
            )}

            {step === 4 && (
              <>
                <h2 className="m-0 text-xl font-semibold">Revisa antes de crear</h2>
                <p className="m-0 text-lg leading-relaxed">
                  Vas a mostrar <strong>«{(post?.caption || '').slice(0, 50) || 'tu publicación'}»</strong> a <strong>{f.audience === 'new' ? 'gente que no te conoce' : 'tus seguidores y fans'}</strong> en{' '}
                  <strong>{f.countries.map((c) => COUNTRY_NAMES[c] || c).join(', ')}</strong>, para <strong>{REVIEW_GOAL[f.goal]}</strong>,
                  con <strong>{money(daily, currency)} por día durante {f.days} días</strong>. Gasto máximo: <strong>{money(total, currency)}</strong>.
                </p>
                <p className="m-0 text-sm text-muted-foreground">Solo en Instagram: feed, reels y explorar.</p>
                <label className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" className="size-5 accent-primary" checked={f.activate} onChange={(e) => set({ activate: e.target.checked })} />
                  Activarla apenas se cree (si no, queda en pausa)
                </label>
              </>
            )}

            <div className="flex justify-between gap-3 border-t pt-4">
              <Button variant="outline" onClick={() => (step ? setStep(step - 1) : go('publicaciones'))}>{step ? 'Atrás' : 'Cancelar'}</Button>
              {step < 4
                ? <Button onClick={() => setStep(step + 1)} disabled={!stepOk[step]}>Siguiente</Button>
                : <Button onClick={submit} disabled={busy || !stepOk.every(Boolean)}>{busy ? 'Creando…' : f.activate ? 'Crear y activar' : 'Crear en pausa'}</Button>}
            </div>
          </CardContent>
        </Card>

        <aside className="grid min-w-0 max-w-sm flex-[1_1_300px] gap-4">
          <Card>
            <CardContent className="grid gap-3 text-sm">
              <p className="m-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">Resumen</p>
              {post ? (
                <div className="flex items-center gap-3">
                  {post.thumbnail ? <img src={post.thumbnail} alt="" referrerPolicy="no-referrer" className="h-16 w-12 shrink-0 rounded object-cover" /> : <span className="h-16 w-12 shrink-0 rounded bg-muted" />}
                  <div className="grid min-w-0 gap-1">
                    <span className="truncate font-medium">{post.caption || '(sin texto)'}</span>
                    {good.has(post.id) && <Badge variant="secondary" className="w-fit px-1.5 py-0 text-[10px] text-primary">Buena para gente nueva</Badge>}
                  </div>
                </div>
              ) : <p className="m-0 text-muted-foreground">Elige una publicación.</p>}
              <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
                <dt className="text-muted-foreground">Público</dt><dd className="m-0">{AUDIENCE_TEXT[f.audience] || '—'}</dd>
                <dt className="text-muted-foreground">Objetivo</dt><dd className="m-0">{GOAL_TEXT[f.goal]}</dd>
                <dt className="text-muted-foreground">Presupuesto</dt><dd className="m-0">{money(daily, currency)}/día · {f.days} días</dd>
                <dt className="text-muted-foreground">Máximo</dt><dd className="m-0 font-semibold">{money(total, currency)}</dd>
              </dl>
            </CardContent>
          </Card>
          {whyPromote(post) && (
            <Card className="border-primary/30">
              <CardContent className="grid gap-1 text-sm">
                <p className="m-0 font-medium text-primary">Por qué esta publicación</p>
                <p className="m-0 text-muted-foreground">{whyPromote(post)}</p>
              </CardContent>
            </Card>
          )}
        </aside>
      </div>
    </>
  );
}
