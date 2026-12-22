import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Check, Monitor, Moon, RefreshCw, Search, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetHeader, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { applyTheme, usePreference } from './preferences';
import { SCREENS } from './nav';
import { api, call } from './api';
import { workspaceData } from './workspaceData';

const categories = ['calendario', 'networking', 'programadas', 'dms', 'historias', 'descargas', 'ajustes'];
const clean = (v) => v.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

// Durante un despliegue gradual puede seguir respondiendo el servidor anterior.
async function summary() {
  try { return await call('/workspace'); }
  catch (e) {
    if (e.message !== 'Ruta no encontrada') throw e;
    const [calendar, contacts, posts, pages] = await Promise.all([api.calendar(), api.contacts(), api.publishList(), call('/gates')]);
    return { ...posts, events: calendar.events, people: contacts.contacts, gates: pages.gates, stories: [], sends: [], unavailable: ['Envíos', 'Historias'] };
  }
}

export function useWorkspace(screen, autos, offline) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const seq = useRef(0);
  function refresh() {
    const n = ++seq.current;
    summary().then((d) => {
      if (seq.current !== n) return;
      setData(d);
      setError(d.unavailable.length ? 'Sin actualizar · ' + d.unavailable.join(', ') : '');
    }).catch((e) => { if (seq.current === n) setError('No se pudo actualizar el resumen. ' + e.message); });
  }
  useEffect(() => {
    refresh();
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, 60000);
    window.addEventListener('focus', refresh);
    window.addEventListener('workspace-refresh', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('workspace-refresh', refresh);
    };
  }, [screen]);
  const view = useMemo(() => workspaceData(data, autos, offline), [data, autos, offline]);
  return { ...view, data, refresh, error };
}

export function WorkspaceTools({ workspace, jump, reels, media }) {
  const [panel, setPanel] = useState('');
  const [q, setQ] = useState('');
  const [read, setRead] = usePreference('read', []);
  const [muted, setMuted] = usePreference('muted', []);
  const [theme, setTheme] = usePreference('theme', 'auto');
  const [filter, setFilter] = usePreference('notifications.filter', 'all');
  const [posts, setPosts] = useState([]);
  const [cursor, setCursor] = useState('');
  const [loading, setLoading] = useState(false);
  const [limit, setLimit] = useState(80);
  async function more(after) {
    setLoading(true);
    try {
      const p = await api.mediaPage(after);
      setPosts((old) => [...old, ...(p.items || [])]);
      setCursor(p.after || '');
      setPostError('');
    } catch { setPostError('No se pudieron consultar las publicaciones de Instagram.'); }
    finally { setLoading(false); }
  }
  const [postError, setPostError] = useState('');
  const { alerts, search, refresh, error } = workspace;
  const notices = alerts.filter((n) => !muted.includes(n.screen));
  const unread = notices.filter((n) => !read.includes(n.key));
  const mark = (items) => setRead((prev) => [...new Set([...items.map((n) => n.key), ...prev])].slice(0, 2000));
  const toggle = (set, key) => set((prev) => prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]);

  useEffect(() => {
    const change = () => applyTheme(theme);
    change();
    const m = matchMedia('(prefers-color-scheme: dark)');
    m.addEventListener('change', change);
    return () => m.removeEventListener('change', change);
  }, [theme]);
  useEffect(() => {
    const key = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!document.querySelector('[role="dialog"]')) setPanel('search');
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    setQ('');
    if (panel) refresh();
    if (panel === 'search' && !posts.length) {
      more('');
    }
  }, [panel]);
  const known = panel !== 'search' ? new Map() : new Map([...Object.values(reels).map((r) => r.media), ...media, ...posts].filter(Boolean).map((p) => [p.id, p]));
  const terms = clean(q.trim().replace(/^@/, '')).split(/\s+/);
  const results = panel !== 'search' ? [] : [...search, ...[...known.values()].map((p) => ({ title: p.caption || 'Publicación ' + p.id, detail: 'Instagram · ' + p.id, screen: 'dms', target: { id: p.id, media: p } }))]
    .filter((r) => terms.every((t) => clean([SCREENS[r.screen], r.title, r.detail].join(' ')).includes(t)));
  function open(item) {
    if (!item) return;
    if (item.key) mark([item]);
    setPanel('');
    jump(item);
  }
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;
  const items = panel === 'search' ? results.slice(0, limit) : filter === 'all' ? notices : unread;
  return <div className="flex items-center gap-1">
    <Button variant="outline" size="sm" aria-label="Buscar en FlashReply" onClick={() => setPanel('search')}><Search /><span className="hidden lg:inline">Buscar</span><kbd className="hidden text-xs text-muted-foreground xl:inline">⌘ K</kbd></Button>
    <Button variant="ghost" size="icon-sm" aria-label={'Notificaciones · ' + unread.length + ' sin leer'} className="relative" onClick={() => setPanel('alerts')}><Bell />
      {!!unread.length && <span className="absolute -top-1 -right-1 rounded-full bg-primary px-1 text-[10px] text-primary-foreground">{unread.length}</span>}
    </Button>
    <label className="relative grid size-8 place-items-center rounded-md hover:bg-muted focus-within:ring-2" title="Apariencia">
      <ThemeIcon className="size-4" />
      <select className="absolute inset-0 w-full cursor-pointer opacity-0" aria-label="Apariencia" value={theme} onChange={(e) => setTheme(e.target.value)}>
        <option value="auto">Sistema</option><option value="light">Claro</option><option value="dark">Oscuro</option>
      </select>
    </label>
    <Sheet open={!!panel} onOpenChange={(v) => { if (!v) setPanel(''); }}>
      <SheetContent className="w-full gap-3 overflow-y-auto p-5 sm:max-w-lg">
        <SheetHeader className="p-0">
          <SheetTitle>{panel === 'search' ? 'Buscar en FlashReply' : 'Notificaciones'}</SheetTitle>
          <SheetDescription>{panel === 'search' ? 'Secciones, contactos, eventos, publicaciones recientes y descargas' : 'Avisos dentro de la app · Se actualizan cada minuto'}</SheetDescription>
        </SheetHeader>
        {panel === 'search' ? <>
          <Input autoFocus type="search" placeholder="Buscar por nombre o texto…" aria-label="Buscar en todo" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') open(results[0]); }} />
          {postError && <p className="text-sm text-muted-foreground">{postError}</p>}
        </> : <>
          <div className="flex flex-wrap gap-1">
            {['all', 'new'].map((v) => <Button key={v} size="sm" variant={filter === v ? 'secondary' : 'ghost'} onClick={() => setFilter(v)}>{v === 'all' ? 'Todas' : 'Sin leer (' + unread.length + ')'}</Button>)}
            <Button size="sm" variant="ghost" disabled={!unread.length} onClick={() => mark(unread)}>Leer todas</Button>
            <Button size="icon-sm" aria-label="Actualizar avisos" variant="ghost" onClick={refresh}><RefreshCw /></Button>
          </div>
          <details className="text-sm"><summary>Elegir avisos</summary>
            {categories.map((id) => <label key={id} className="mt-2 flex gap-2"><input type="checkbox" checked={!muted.includes(id)} onChange={() => toggle(setMuted, id)} />{SCREENS[id]}</label>)}
          </details>
        </>}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="divide-y">
          {!items.length && <p className="py-6 text-sm text-muted-foreground">{panel === 'search' ? 'Sin resultados' : 'Sin avisos pendientes'}</p>}
          {items.map((item, i) => <div key={item.key || i} className="flex items-center gap-2">
            <button className="grid min-w-0 flex-1 gap-1 rounded-md px-2 py-3 text-left text-sm hover:bg-muted" onClick={() => open(item)}>
              <span className="truncate text-xs text-muted-foreground">{SCREENS[item.screen]}{item.detail && ' · ' + item.detail}</span>
              <span className="line-clamp-2 wrap-anywhere">{item.title}</span>
            </button>
            {item.key && <Button variant="ghost" size="icon-sm" aria-label={read.includes(item.key) ? 'Marcar sin leer' : 'Marcar como leída'} onClick={() => toggle(setRead, item.key)}>
              {read.includes(item.key) ? <Check /> : <span className="size-2 rounded-full bg-primary" />}
            </Button>}
          </div>)}
        </div>
        {panel === 'search' && results.length > limit && <Button variant="outline" onClick={() => setLimit(limit + 80)}>Ver más resultados</Button>}
        {panel === 'search' && (loading || cursor || postError) && <Button variant="outline" disabled={loading} onClick={() => more(cursor)}>
          {loading ? 'Consultando Instagram…' : 'Buscar en más publicaciones de Instagram'}
        </Button>}
      </SheetContent>
    </Sheet>
  </div>;
}

export function Today({ workspace, jump }) {
  return <div className="grid min-w-0 gap-5 lg:grid-cols-2">
    {workspace.error && <p className="text-sm text-destructive lg:col-span-2">{workspace.error}</p>}
    {['day', 'activity'].map((k) => <section key={k} className="min-w-0">
      <div className="mb-2 flex items-center justify-between border-b pb-3">
        <h2 className="font-semibold">{k === 'day' ? 'Mi día' : 'Actividad reciente'}</h2>
        {k === 'day' && <button className="text-sm text-primary" onClick={() => jump({ screen: 'calendario' })}>Ver calendario →</button>}
      </div>
      <div className="max-h-52 overflow-y-auto">
        {!workspace[k].length && <p className="py-4 text-sm text-muted-foreground">{!workspace.data ? 'Sin datos' : k === 'day' ? 'Hoy no tienes compromisos.' : 'Sin movimientos recientes.'}</p>}
        {workspace[k].map((item, i) => <button key={i} className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-muted" onClick={() => jump(item)}>
          <span className="truncate">{item.title}</span><span className="shrink-0 text-xs text-muted-foreground">{item.detail}</span>
        </button>)}
      </div>
    </section>)}
  </div>;
}
