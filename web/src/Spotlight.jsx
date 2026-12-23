import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from 'radix-ui';
import { ArrowDown, ArrowUp, CornerDownLeft, History, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ICONS } from './Nav.jsx';
import { SCREENS } from './nav';
import { rememberSearch, searchIndex, searchMatches } from './search';

const PAGE_SIZE = 80;

// Al aparecer el teclado del móvil, centrar la ventana en el espacio que queda visible.
function useViewport() {
  const [style, setStyle] = useState();
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setStyle({ top: viewport.offsetTop + viewport.height / 2, maxHeight: viewport.height - 24 });
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);
  return style;
}

export default function Spotlight({ workspace, reels, media, posts, history, setHistory, onNavigate,
  loading, postError, cursor, more }) {
  const input = useRef(null);
  const list = useRef(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const viewport = useViewport();
  const index = useMemo(() => searchIndex(workspace.search, reels, media, posts), [workspace.search, reels, media, posts]);
  const matches = useMemo(() => searchMatches(index, query), [index, query]);
  const searching = Boolean(query.trim());
  const recent = searching ? [] : history.map((title) => ({ title, recent: true }));
  const rows = [...recent, ...matches.slice(0, limit)];
  const current = Math.min(active, rows.length - 1);
  const pending = loading || (!workspace.data && !workspace.error);

  function change(value) {
    setQuery(value);
    setActive(0);
    setLimit(PAGE_SIZE);
    list.current.scrollTop = 0;
    input.current.focus();
  }

  function choose(item) {
    if (!item) return;
    if (item.recent) return change(item.title);
    setHistory((prev) => rememberSearch(prev, searching ? query : item.title));
    onNavigate(item);
  }

  function handleKey(event) {
    if (event.nativeEvent.isComposing || !rows.length) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      choose(rows[current]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = (current + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
      setActive(next);
      if (!next) list.current.scrollTop = 0;
      else document.getElementById('search-result-' + next)?.scrollIntoView({ block: 'nearest' });
    }
  }

  return <Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-50 bg-black/25 backdrop-blur-md motion-safe:animate-in motion-safe:fade-in dark:bg-black/45" />
    <Dialog.Content style={viewport} onOpenAutoFocus={(e) => { e.preventDefault(); input.current.focus(); }}
      className="fixed top-1/2 left-1/2 z-50 flex h-[26.25rem] max-h-[calc(100dvh-1.5rem)] w-[min(40rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-2xl outline-none motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95">
      <Dialog.Title className="sr-only">Buscar en FlashReply</Dialog.Title>
      <Dialog.Description className="sr-only">Busca secciones, contactos, eventos, publicaciones y páginas de descarga. Usa las flechas para elegir y Enter para abrir.</Dialog.Description>
      <div className="flex shrink-0 items-center gap-3 border-b px-4 sm:px-5">
        <Search aria-hidden className="size-5 shrink-0 text-muted-foreground sm:size-6" />
        <input ref={input} role="combobox" aria-label="Buscar en todo" aria-expanded="true" aria-autocomplete="list"
          aria-controls="search-options" aria-activedescendant={current >= 0 ? 'search-result-' + current : undefined}
          autoComplete="off" spellCheck={false} enterKeyHint="search" value={query} placeholder="Buscar en FlashReply…"
          className="h-15 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:h-17 sm:text-xl"
          onChange={(e) => change(e.target.value)} onKeyDown={handleKey} />
        {query && <Button variant="ghost" size="icon-sm" aria-label="Limpiar búsqueda" onClick={() => change('')}><X className="rounded-full bg-muted p-0.5" /></Button>}
        <Dialog.Close aria-label="Cerrar búsqueda" className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
          <kbd className="hidden rounded border px-1.5 py-0.5 font-sans text-xs sm:inline">Esc</kbd>
          <span className="text-sm sm:hidden">Cerrar</span>
        </Dialog.Close>
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
        <div className="flex h-8 items-center justify-between px-3 text-xs font-medium text-muted-foreground">
          <span role="status">{searching ? (matches.length === 1 ? '1 resultado' : matches.length + ' resultados') :
            recent.length ? 'Búsquedas recientes' : 'Secciones'}</span>
          {recent.length > 0 && <button className="rounded px-1 py-1 hover:text-foreground hover:underline"
            onClick={() => { setHistory([]); change(''); }}>Borrar historial</button>}
        </div>
        {workspace.error && <p className="px-3 py-1 text-sm text-destructive">{workspace.error}</p>}
        <div role="listbox" id="search-options" aria-label="Sugerencias de búsqueda">
          {rows.map((item, i) => {
            const Icon = item.recent ? History : ICONS[item.screen];
            return <div key={i} role="presentation">
              {recent.length > 0 && i === recent.length && <div aria-hidden className="mx-3 mt-2 flex h-9 items-center border-t pt-1 text-xs font-medium text-muted-foreground">Secciones</div>}
              <div id={'search-result-' + i} role="option" aria-selected={current === i}
                className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm',
                  current === i && 'bg-sidebar-accent text-sidebar-accent-foreground')}
                onPointerMove={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(item)}>
                <Icon aria-hidden className={cn('size-4 shrink-0', current !== i && 'text-muted-foreground')} />
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <span className="truncate font-medium">{item.title}</span>
                  {item.target && <span className="truncate text-xs text-muted-foreground">{SCREENS[item.screen]}{item.detail && ' · ' + item.detail}</span>}
                </div>
                {current === i && <CornerDownLeft aria-hidden className="size-4 shrink-0" />}
              </div>
            </div>;
          })}
        </div>
        {!rows.length && <div className="grid justify-items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
          <Search aria-hidden className="size-6" />
          {pending ? 'Buscando…' : 'Sin resultados. Prueba con otro nombre o palabra.'}
        </div>}
        {matches.length > limit && <Button variant="ghost" className="w-full" onClick={() => setLimit(limit + PAGE_SIZE)}>Ver más resultados</Button>}
        {searching && postError && <p className="px-3 py-1 text-sm text-muted-foreground">{postError}</p>}
        {searching && (loading || cursor || postError) && <Button variant="ghost" className="h-auto w-full whitespace-normal text-xs" disabled={loading} onClick={() => more(cursor)}>
          {loading ? 'Consultando Instagram…' : 'Buscar en más publicaciones de Instagram'}
        </Button>}
      </div>
      <div aria-hidden className="hidden shrink-0 items-center gap-4 border-t bg-muted/40 px-5 py-3 text-xs text-muted-foreground sm:flex">
        <span className="flex items-center gap-1"><ArrowUp className="size-3.5" /><ArrowDown className="size-3.5" /> Elegir</span>
        <span className="flex items-center gap-1.5"><CornerDownLeft className="size-3.5" /> {rows[current]?.recent ? 'Repetir búsqueda' : 'Abrir'}</span>
      </div>
    </Dialog.Content>
  </Dialog.Portal>;
}
