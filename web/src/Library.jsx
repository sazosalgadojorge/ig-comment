import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FileAudio2, FileImage, Film, FolderOpen, Pencil, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { ReelBatch } from './ReelBatch';
import { CampaignForm } from './CampaignForm';
import { selectClass } from './Views';
import { libraryApi, storeOriginal, saveDraft, openDraft, downloadAsset } from './libraryApi';
import { campaignTemplate } from './campaign';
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

function Feed({ item, preview }) {
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    api.mediaPage().then((p) => setPosts(p.items.slice(0, 8))).catch((e) => setError(e.message));
  }, []);
  return <div className="grid max-w-sm gap-2">
    <p className="text-xs text-muted-foreground">Vista aproximada de la cuadrícula con tu publicación primero. El orden puede variar si hay publicaciones fijadas.</p>
    <div className="grid grid-cols-3 gap-1">
      {preview || (item.type === 'video' ? <video className="aspect-[3/4] w-full bg-muted object-cover" muted playsInline src={item.preview || item.url} /> :
        <img alt="Nueva publicación" className="aspect-[3/4] w-full object-cover" src={item.preview || item.url} />)}
      {posts.map((p) => <img key={p.id} alt={p.caption || ''} className="aspect-[3/4] w-full bg-muted object-cover" src={p.thumbnail_url || p.media_url} />)}
    </div><ErrorAlert>{error}</ErrorAlert>
  </div>;
}

const destinations = { reel: 'Reel', story: 'Historia', image: 'Foto', carousel: 'Carrusel', TikTok: 'TikTok' };
const filename = (d) => d.name || d.file?.name || d.draft?.caption || destinations[d.draft?.kind];
const typeOf = (r) => r.type || (r.file ? 'asset' : 'draft');
const isVideo = (r) => (r.mime || r.file?.type || '').startsWith('video/');
const dateOf = (r) => new Date(r.updatedAt || r.date).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });

export function Library({ network, draft, items, busy, restore, pick, feedPreview, binding, bind, apply, lock, reviewing, onCreated }) {
  const [records, setRecords] = useState([]);
  const [hasAudio, setHasAudio] = useState(false);
  const opened = useRef(false);
  const [local, setLocal] = useState([]);
  const [panel, setPanel] = useState(binding.panel || '');
  const [query, setQuery] = useState('');
  const [form, setForm] = useState(null);
  const [picked, setPicked] = useState([]);
  const [batch, setBatch] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState(null);
  const [feed, setFeed] = useState(false);
  const [confirm, dialog] = useConfirm();
  const request = useRef(0);
  const ig = network === 'instagram';
  const canPreview = ig && items[0] && draft.kind !== 'story' && (draft.kind !== 'reel' || (draft.shareToFeed && !draft.graduation));
  const { current, campaignId } = binding;
  const campaigns = records.filter((r) => r.type === 'campaign');
  const campaign = campaigns.find((r) => r.id === campaignId);
  const assets = records.filter((r) => r.type === 'asset' && !r.mime.startsWith('audio/'));
  const drafts = records.filter((r) => r.type === 'draft' && r.network === network && (!campaignId || r.draft.campaignId === campaignId));
  const chosen = picked.map((id) => assets.find((asset) => asset.id === id)).filter(Boolean);
  const audio = records.filter((r) => r.type === 'asset' && r.mime.startsWith('audio/'));
  const videos = assets.filter(isVideo);
  const linked = new Set(drafts.flatMap((r) => [r.draft.cover?.assetId, ...r.files.map((f) => f.assetId)]));
  const compatible = (r) => typeOf(r) === 'asset' ? ig || isVideo(r) : r.network === network;
  const source = panel === 'audio' ? audio : panel === 'local' ? local.filter(compatible) : panel === 'draft' ? drafts : assets.filter(compatible);
  const rows = source.filter((r) => filename(r)?.toLowerCase().includes(query.toLowerCase()));
  const entry = { network, draft: { ...draft, campaignId: campaignId || '' }, date: Date.now(),
    files: items.map((it) => it.original || { url: it.url, type: it.type, name: it.name }) };

  async function refresh(full = true) {
    const seq = ++request.current;
    const { records: list, hasAudio } = full ? { records: await libraryApi.list() } : await libraryApi.campaigns();
    if (request.current === seq) {
      setRecords(list);
      setHasAudio(hasAudio ?? list.some((r) => r.mime?.startsWith('audio/')));
    }
  }

  useEffect(() => {
    const load = () => refresh(Boolean(panel)).catch((e) => setError(e.message));
    load();
    const focus = () => { if (!document.hidden) load(); };
    window.addEventListener('focus', focus);
    return () => { request.current++; window.removeEventListener('focus', focus); };
  }, [panel]);

  useEffect(() => {
    library('getAll').then((r) => setLocal(r.reverse())).catch(() => {});
  }, []);

  useEffect(() => {
    if (!binding.draftId || opened.current || panel !== 'draft' || !records.length) return;
    opened.current = true;
    const match = drafts.find((r) => r.id === binding.draftId);
    if (match) resume(match);
    else setError('Este borrador ya no está disponible.');
  }, [records, panel, binding.draftId]);

  function show(name) {
    setQuery('');
    setPicked([]);
    setPanel(panel === name ? '' : name);
    setError('');
    setNotice('');
  }

  async function run(work, resumable = false) {
    lock('Biblioteca…');
    setError(''); setNotice(''); setRetry(null);
    try {
      if (work && await work() === false) return;
      if (!resumable) await refresh(Boolean(panel)).catch((e) => setError(e.message));
      else if (panel) await refresh().catch((e) => setError(e.message));
    } catch (e) {
      setError(e.message);
      setNotice('');
      if (resumable && (!e.status || e.status >= 500)) setRetry(() => work);
      if (resumable) await refresh().catch(() => {});
    } finally { lock(''); }
  }

  function save(copy) {
    const target = copy ? null : current;
    run(async () => {
      const saved = await saveDraft(entry, target, setNotice);
      bind({ campaignId, current: { id: saved.id, version: saved.version } });
      setNotice('Borrador guardado en la cuenta.');
      setPanel('draft'); setQuery('');
    }, true);
  }

  function addAssets(files) {
    if (!files.length) return;
    run(async () => {
      let reused = 0;
      const uploaded = new Set();
      for (const file of files) {
        const { reused: duplicate, asset } = await storeOriginal(file, setNotice);
        if (duplicate) reused++;
        if (isVideo(asset)) uploaded.add(asset.id);
      }
      if (ig && uploaded.size > 1) setPicked([...uploaded].slice(0, 60));
      setNotice(reused ? 'Ya en la biblioteca · ' + reused + ' de ' + files.length + '. Se reutilizaron los originales.' : 'Archivos guardados · ' + files.length);
      setPanel('asset'); setQuery('');
    }, true);
  }

  async function resume(r) {
    const isDraft = typeOf(r) === 'draft';
    if (r.draft?.batchId) {
      const entries = records.filter((e) => e.draft?.batchId === r.draft.batchId).reverse();
      setBatch({ entries, assets, campaign: campaigns.find((c) => c.id === r.draft.campaignId) });
      return;
    }
    if (isDraft && (items.length || draft.caption) && !await confirm({ title: '¿Reemplazar el contenido actual?', description: 'Se perderán los cambios sin guardar.', confirmLabel: 'Abrir borrador' })) return;
    run(async () => {
      setNotice('Abriendo ' + filename(r) + '…');
      if (isDraft) {
        const data = r.type ? await openDraft(r, records) : r;
        bind({ current: r.type ? { id: r.id, version: r.version } : null, campaignId: data.draft.campaignId || '' });
        setFeed(false);
        restore(data);
      } else {
        await pick(r.file || await downloadAsset(r));
      }
      setPanel(''); setNotice('');
      return false; // Al cerrar el panel ya se recarga el resumen.
    });
  }

  async function remove(r) {
    if (!await confirm({ title: r.type ? '¿Eliminar de la cuenta?' : '¿Eliminar de este navegador?', description: r.type === 'campaign' ? 'También se eliminarán su sala de lanzamiento, sus tareas y sus notas. Se conservan los archivos y las publicaciones.' : filename(r), confirmLabel: 'Eliminar', destructive: true })) return;
    run(async () => {
      if (!r.type) {
        await library('delete', r.id);
        setLocal((list) => list.filter((d) => d.id !== r.id));
      } else {
        await libraryApi.remove(r);
        if (panel === 'audio' && audio.length === 1) setPanel('');
        if (current?.id === r.id) bind({ campaignId });
        if (campaignId === r.id) bind({ current });
      }
    });
  }

  function importLocal(r) {
    run(async () => {
      if (r.file) await storeOriginal(r.file, setNotice);
      else await saveDraft(r, null, setNotice);
      setNotice('Importado a tu cuenta. Se conserva la copia de este navegador.');
    }, true);
  }

  async function useTemplate() {
    const template = campaignTemplate(campaign);
    if (!await confirm({ title: '¿Aplicar la plantilla de ' + campaign.name + '?',
      description: 'Se reemplazarán los campos incluidos en la plantilla. Las respuestas de Instagram quedan en simulación hasta que tú las actives.',
      confirmLabel: 'Aplicar plantilla' })) return;
    apply(template);
    setNotice('Plantilla aplicada. Puedes editar esta publicación por separado.');
  }

  const buttons = [['asset', 'Biblioteca'], ['draft', 'Borradores'], ...(hasAudio ? [['audio', 'Audios']] : []), ...(local.some(compatible) ? [['local', 'En este navegador']] : [])];
  return <div className="grid min-w-0 gap-2 border-b pb-4 text-sm">
    {dialog}
    {batch && <ReelBatch {...batch} photos={assets.filter((asset) => !isVideo(asset))} close={() => { setBatch(null); setPicked([]); }} refresh={refresh} onCreated={onCreated} />}
    <fieldset disabled={busy} className="grid min-w-0 gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={!draft.caption && !items.length} onClick={() => save(false)}>{current ? 'Actualizar borrador' : 'Guardar borrador'}</Button>
        {current && <Button size="sm" variant="ghost" onClick={() => save(true)}>Guardar copia</Button>}
        {buttons.map(([id, label]) => <Button key={id} size="sm" variant={panel === id ? 'secondary' : 'outline'} aria-expanded={panel === id} onClick={() => show(id)}>
          {id === 'asset' && <FolderOpen />}{label}
        </Button>)}
        {canPreview && <Button type="button" size="sm" variant="ghost" onClick={() => setFeed(!feed)}>{feed ? 'Ocultar feed' : 'Vista previa del feed'}</Button>}
      </div>
      {!reviewing && <div className="flex min-w-0 flex-wrap items-center gap-2 lg:ml-auto">
        {campaigns.length > 0 && <>
          <select className={selectClass + ' max-w-full sm:max-w-64'} value={campaignId || ''} aria-label="Campaña"
            onChange={(e) => { bind({ current, campaignId: e.target.value }); setNotice(''); }}>
            <option value="">Sin campaña</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {campaign && <>
            <Button variant="ghost" size="icon-sm" aria-label="Editar campaña" onClick={() => setForm(campaign)}><Pencil /></Button>
            <Button variant="ghost" size="icon-sm" aria-label="Eliminar campaña" onClick={() => remove(campaign)}><Trash2 /></Button>
            {draft.kind !== 'story' && <Button variant="outline" size="sm" onClick={useTemplate}>Aplicar plantilla</Button>}
            {campaign.date && <span className="text-xs text-muted-foreground">Lanzamiento · {campaign.date.split('-').reverse().join('/')}</span>}
          </>}
        </>}
        <Button size="sm" variant="ghost" onClick={() => setForm({})}><Plus />Nueva campaña</Button>
      </div>}
      </div>
      {panel && <div className="grid min-w-0 gap-3 rounded-xl border bg-muted/25 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input className="min-w-24 flex-1 bg-background" type="search" placeholder={panel === 'draft' ? 'Buscar borradores' : 'Buscar archivos'} value={query} onChange={(e) => setQuery(e.target.value)} />
          {panel === 'asset' && <Button size="sm" asChild><label className="cursor-pointer"><Upload />Subir archivos
            <input type="file" multiple className="sr-only" accept={ig ? 'image/*,video/*' : 'video/*'} onChange={(e) => { addAssets([...e.target.files]); e.target.value = ''; }} />
          </label></Button>}
          <Button size="icon-sm" variant="ghost" aria-label="Actualizar biblioteca" onClick={() => run()}><RefreshCw /></Button>
        </div>
        <p className="text-xs text-muted-foreground">{panel === 'audio' ? 'Audios privados de la Sala de lanzamiento. Para borrar un audio, desvincúlalo primero de todas las salas.' : panel === 'local' ? 'Importa elementos a tu cuenta sin borrar la copia local.' : panel === 'asset'
          ? 'Para reanudar, vuelve a elegir el archivo. Puedes preparar hasta 60 reels por lote.'
          : 'Borradores de ' + (ig ? 'Instagram' : 'TikTok') + (campaign ? ' · ' + campaign.name : '')}</p>
        {ig && panel === 'asset' && videos.length > 0 && <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setPicked(chosen.length ? [] : rows.filter(isVideo).slice(0, 60).map((a) => a.id))}>{chosen.length ? 'Quitar selección' : 'Seleccionar videos'}</Button>
          {chosen.length > 0 && <Button size="sm" onClick={() => setBatch({ assets: chosen, campaign })}>Preparar {chosen.length} {chosen.length === 1 ? 'reel' : 'reels'}</Button>}
        </div>}
        {!rows.length && <p className="py-3 text-center text-muted-foreground">{query ? 'Sin resultados.' : panel === 'asset' ? 'Sube fotos o videos para reutilizarlos.' : 'Aún no hay borradores aquí.'}</p>}
        <ul className="grid max-h-64 min-w-0 gap-2 overflow-y-auto sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => {
            const asset = r.draft ? assets.find((a) => a.id === (r.draft.cover?.assetId || r.files[0]?.assetId)) : r;
            const group = campaigns.find((c) => c.id === r.draft?.campaignId);
            return <li key={r.id} className="flex min-w-0 items-center gap-1 rounded-lg border bg-background p-2">
              {ig && panel === 'asset' && isVideo(r) && <input type="checkbox" className="mr-1 size-4 shrink-0 accent-primary" aria-label={'Seleccionar ' + r.name}
                checked={picked.includes(r.id)} disabled={chosen.length >= 60 && !picked.includes(r.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, r.id] : picked.filter((id) => id !== r.id))} />}
              {panel === 'audio' ? <span className="flex min-w-0 flex-1 items-center gap-2"><FileAudio2 className="size-4 shrink-0" /><span className="truncate">{r.name}</span></span> :
              <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-primary" onClick={() => resume(r)}>
                {asset?.thumbnail ? <img className="size-11 shrink-0 rounded-md object-cover" alt="" src={asset.thumbnail} /> :
                  <span className="grid size-11 shrink-0 place-items-center rounded-md bg-muted">{asset && isVideo(asset) ? <Film size={18} /> : <FileImage size={18} />}</span>}
                <span className="grid min-w-0 gap-0.5">
                  <span className="truncate font-medium" title={filename(r)}>{filename(r)}</span>
                  <span className="truncate text-xs text-muted-foreground">{r.draft ? [r.draft.batchId ? 'Abrir lote' : destinations[r.draft.kind], r.draft.graduation && 'De prueba', group?.name, dateOf(r)].filter(Boolean).join(' · ') :
                    [(isVideo(r) ? 'Video' : 'Foto'), Math.ceil((r.size || r.file?.size) / 1024) + ' KB', linked.has(r.id) && campaign?.name].filter(Boolean).join(' · ')}</span>
                </span>
              </button>}
              {!r.type && <Button size="xs" variant="outline" onClick={() => importLocal(r)}>Importar</Button>}
              <Button size="icon-sm" variant="ghost" aria-label={'Eliminar ' + filename(r)} onClick={() => remove(r)}><Trash2 /></Button>
            </li>;
          })}
        </ul>
      </div>}
    </fieldset>
    {notice && <p className="truncate text-xs text-muted-foreground" role="status">{notice}</p>}
    <ErrorAlert>{error}</ErrorAlert>
    {retry && <Button size="sm" variant="outline" className="justify-self-start" disabled={busy} onClick={() => run(retry, true)}>Reanudar carga</Button>}
    {form && <CampaignForm initial={form} close={() => setForm(null)} save={async (fields) => {
      const saved = await libraryApi.save(fields, form.id ? form : null);
      bind({ current, campaignId: saved.id });
      setForm(null);
      await refresh(Boolean(panel)).catch((e) => setError(e.message));
    }} />}
    {feed && canPreview && <Feed item={items[0]} preview={feedPreview} />}
  </div>;
}
