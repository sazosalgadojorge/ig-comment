import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Monitor, Moon, Plus, Search, Sun } from 'lucide-react';
import { ICONS } from './Nav.jsx';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import Notifications from './Notifications';
import { Button } from '@/components/ui/button';
import { Dialog } from 'radix-ui';
import { applyTheme, usePreference } from './preferences';
import { api, call } from './api';
import { workspaceData } from './workspaceData';

const loadSpotlight = () => import('./Spotlight');
const Spotlight = lazy(loadSpotlight);
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';

// Durante un despliegue gradual puede seguir respondiendo el servidor anterior.
async function summary() {
  try { return await call('/workspace'); }
  catch (e) {
    if (e.message !== 'Ruta no encontrada') throw e;
    const [calendar, contacts, posts, pages, log, stories] = await Promise.allSettled([
      api.calendar(), api.contacts(), api.publishList(), call('/gates'), api.log(), api.stories(),
    ]);
    const unavailable = [calendar, contacts, posts, pages, log, stories].map((r, i) =>
      r.status === 'rejected' && ['Calendario', 'Networking', 'Programadas', 'Descargas', 'Envíos', 'Historias'][i]).filter(Boolean);
    return {
      timeZone: calendar.value?.timeZone || posts.value?.timeZone || 'America/Santiago',
      scheduled: posts.value?.scheduled || [], history: posts.value?.history || [],
      releases: calendar.value?.releases || [], events: calendar.value?.events || [], people: contacts.value?.contacts || [], gates: pages.value?.gates || [],
      stories: (stories.value?.replies?.events || []).map(({ mid, status, sentAt, at }) => ({ id: mid, status, sentAt, at })),
      sends: Object.values(log.value || {}).filter((r) => typeof r?.at === 'string' && ['sent', 'replied', 'manual'].includes(r.status))
        .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8).map(({ at, username, mediaId }) => ({ at, username, mediaId })),
      unavailable,
    };
  }
}

export function useWorkspace(screen, autos, offline) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const lastRead = useRef(0);
  function refresh(force = false) {
    if (force !== true && Date.now() - lastRead.current < 10000) return;
    lastRead.current = Date.now();
    const n = ++seq.current;
    summary().then((d) => {
      if (seq.current !== n) return;
      setData(d);
      setError(d.unavailable.length ? 'Sin actualizar · ' + d.unavailable.join(', ') : '');
    }).catch((e) => { if (seq.current === n) setError('No se pudo actualizar el resumen. ' + e.message); });
  }
  useEffect(() => { refresh(); }, [screen]);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, 60000);
    window.addEventListener('focus', refresh);
    let pending;
    const changed = () => {
      clearTimeout(pending);
      pending = setTimeout(() => refresh(true), 150);
    };
    window.addEventListener('workspace-refresh', changed);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      clearTimeout(pending);
      window.removeEventListener('workspace-refresh', changed);
    };
  }, []);
  const view = useMemo(() => workspaceData(data, autos, offline), [data, autos, offline]);
  return { ...view, data, refresh, error };
}

const shortcuts = [
  ['publicar', 'Nueva publicación'], ['lanzamientos', 'Nuevo lanzamiento'], ['calendario', 'Nuevo evento'], ['networking', 'Nuevo contacto'],
  ['sellos', 'Nuevo sello'], ['descargas', 'Nueva página de descarga'], ['dms', 'Configurar reel'],
];

export function WorkspaceTools({ workspace, jump, reels, media, busy }) {
  const [panel, setPanel] = useState('');
  const [history, setHistory] = usePreference('search.history', []);
  const [theme, setTheme] = usePreference('theme', 'auto');
  const [posts, setPosts] = useState([]);
  const [cursor, setCursor] = useState('');
  const [loading, setLoading] = useState(false);
  const [postError, setPostError] = useState('');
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
  const { refresh } = workspace;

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
        if (!document.querySelector('[role="dialog"]:not([data-notifications]), [role="alertdialog"]')) setPanel('search');
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    if (panel) refresh();
    if (panel === 'search' && !posts.length) {
      more('');
    }
  }, [panel]);
  function open(item) {
    if (!item) return;
    setPanel('');
    jump(item);
  }
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;
  return <div className="flex items-center gap-1">
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon-sm" aria-label="Acciones rápidas" title="Acciones rápidas"><Plus /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} collisionPadding={10} className="w-60 rounded-xl p-1.5">
        {shortcuts.map(([screen, title]) => {
          const Icon = ICONS[screen];
          return <DropdownMenuItem key={screen} className="min-h-10 gap-3 rounded-md"
            disabled={screen === 'dms' && busy} onSelect={() => open({ screen, target: { create: true } })}>
            <Icon />{title}
          </DropdownMenuItem>;
        })}
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog.Root open={panel === 'search'} onOpenChange={(v) => setPanel(v ? 'search' : '')}>
      <Dialog.Trigger asChild>
        <Button variant="outline" size="sm" aria-label="Buscar en FlashReply" aria-keyshortcuts="Meta+k Control+k"
          onPointerEnter={loadSpotlight} onFocus={loadSpotlight}>
          <Search /><span className="hidden lg:inline">Buscar</span>
          <kbd className="hidden text-xs text-muted-foreground xl:inline">{shortcut}</kbd>
        </Button>
      </Dialog.Trigger>
      {panel === 'search' && <Suspense fallback={null}>
        <Spotlight workspace={workspace} reels={reels} media={media} posts={posts} history={history} setHistory={setHistory}
          onNavigate={open} loading={loading} postError={postError} cursor={cursor} more={more} />
      </Suspense>}
    </Dialog.Root>
    <Notifications workspace={workspace} open={panel === 'alerts'} onNavigate={open}
      onOpenChange={(v) => setPanel((prev) => v ? 'alerts' : prev === 'alerts' ? '' : prev)} />
    <label className="relative grid size-8 place-items-center rounded-md hover:bg-muted focus-within:ring-2" title="Apariencia">
      <ThemeIcon className="size-4" />
      <select className="absolute inset-0 w-full cursor-pointer opacity-0" aria-label="Apariencia" value={theme} onChange={(e) => setTheme(e.target.value)}>
        <option value="auto">Sistema</option><option value="light">Claro</option><option value="dark">Oscuro</option>
      </select>
    </label>
  </div>;
}
