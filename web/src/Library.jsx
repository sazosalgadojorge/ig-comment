import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { api } from './api';
import { ErrorAlert } from '@/components/notice';
import { useConfirm } from '@/components/confirm';

async function library(op, item) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('flashreply-media', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('items', { keyPath: 'id', autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('items', op === 'getAll' ? 'readonly' : 'readwrite');
      const req = tx.objectStore('items')[op](item);
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

function Feed({ item }) {
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    api.mediaPage().then((p) => setPosts(p.items.slice(0, 8))).catch((e) => setError(e.message));
  }, []);
  return <div className="grid max-w-sm gap-2">
    <p className="text-xs text-muted-foreground">Vista aproximada de la cuadrícula con tu publicación primero. El orden puede variar si hay publicaciones fijadas.</p>
    <div className="grid grid-cols-3 gap-1">
      {item.type === 'video' ? <video className="aspect-[3/4] w-full bg-muted object-cover" muted playsInline src={item.preview || item.url} /> :
        <img alt="Nueva publicación" className="aspect-[3/4] w-full object-cover" src={item.preview || item.url} />}
      {posts.map((p) => <img key={p.id} alt={p.caption || ''} className="aspect-[3/4] w-full bg-muted object-cover" src={p.thumbnail_url || p.media_url} />)}
    </div><ErrorAlert>{error}</ErrorAlert>
  </div>;
}

export function Library({ network, draft, items, busy, restore, pick }) {
  const [entries, setEntries] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [feed, setFeed] = useState(false);
  const [confirm, dialog] = useConfirm();
  async function run(work) {
    setSaving(true);
    setError('');
    try {
      if (work) await work();
      setEntries((await library('getAll')).reverse());
    } catch (e) { setError('Revisa el espacio y los permisos del navegador. ' + e.message); }
    finally { setSaving(false); }
  }
  useEffect(() => { run(); }, []);
  const drafts = entries.filter((d) => d.network === network);
  const assets = entries.filter((d) => d.file && (network !== 'tiktok' || d.file.type.startsWith('video/')));
  const save = () => run(() => library('add', { network, draft, date: Date.now(), files: items.map((it) => it.original || { url: it.url, type: it.type, name: it.name }) }));
  async function remove(d) {
    if (await confirm({ title: '¿Eliminar de este navegador?', description: d.file?.name || d.draft.caption, confirmLabel: 'Eliminar', destructive: true })) run(() => library('delete', d.id));
  }
  async function resume(d) {
    if ((items.length || draft.caption) && !await confirm({ title: '¿Reemplazar el contenido actual?', description: 'Se perderán los cambios sin guardar.', confirmLabel: 'Abrir borrador' })) return;
    setFeed(false);
    restore(d);
  }
  return <div className="grid min-w-0 gap-3">
    {dialog}
    <fieldset disabled={busy || saving} className="grid min-w-0 gap-2 border-b pb-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" type="button" variant="outline" disabled={!draft.caption && !items.length} onClick={save}>Guardar borrador</Button>
        <Button size="sm" variant="outline" asChild>
          <label className="cursor-pointer focus-within:ring-2 focus-within:ring-ring has-disabled:pointer-events-none has-disabled:opacity-50">
            Añadir a la biblioteca
            <input className="sr-only" type="file" multiple accept={network === 'tiktok' ? 'video/*' : 'image/*,video/*'} onChange={(e) => {
              const files = [...e.target.files];
              e.target.value = '';
              run(async () => { for (const file of files) await library('add', { file }); });
            }} />
          </label>
        </Button>
        {network === 'instagram' && draft.kind !== 'story' && (draft.kind !== 'reel' || draft.shareToFeed) && items[0] && <Button type="button" size="sm" variant="outline" onClick={() => setFeed(!feed)}>{feed ? 'Ocultar feed' : 'Vista previa del feed'}</Button>}
      </div>
      <p className="text-xs text-muted-foreground">Los borradores y archivos se guardan en este navegador.{drafts.length > 0 && ' Al abrir un borrador se vuelven a subir sus archivos para revisión.'}</p>
      {(drafts.length > 0 || assets.length > 0) && <div className="flex min-w-0 flex-wrap gap-x-8 gap-y-3 pt-2">
        {[['Mis borradores', drafts], ['Biblioteca', assets]].map(([title, rows]) => rows.length > 0 && (
          <section key={title} className="min-w-0 flex-1 basis-72">
            <h3 className="mb-1 font-medium">{title} ({rows.length})</h3>
            <ul className="max-h-44 divide-y overflow-y-auto">
              {rows.map((d) => <li key={d.id} className="flex items-center gap-2 py-1">
                <button type="button" className="min-w-0 flex-1 truncate text-left text-primary hover:underline" onClick={() => d.file ? pick(d.file) : resume(d)}>
                  {d.file ? '+ ' + d.file.name : new Date(d.date).toLocaleString('es-CL') + ' · ' + (d.draft.caption || d.draft.kind)}
                </button>
                <Button size="xs" variant="ghost" type="button" onClick={() => remove(d)}>Eliminar</Button>
              </li>)}
            </ul>
          </section>
        ))}
      </div>}
    </fieldset>
    {feed && items[0] && draft.kind !== 'story' && (draft.kind !== 'reel' || draft.shareToFeed) && <Feed item={items[0]} />}
    <ErrorAlert>{error}</ErrorAlert>
  </div>;
}
