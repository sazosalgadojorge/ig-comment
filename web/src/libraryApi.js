import { call, uploadFile } from './api';

const PART = 4 * 1024 * 1024;
const originals = new WeakMap();
const idPath = (id) => '/library/' + encodeURIComponent(id);

export const libraryApi = {
  releases: async (id) => (await call(id ? idPath(id) + '/room' : '/library/releases')).records,
  campaigns: () => call('/library/campaigns'),
  posts: async (id, metrics = false) => (await call(idPath(id) + '/posts' + (metrics ? '?metrics=1' : ''))).posts,
  list: async () => (await call('/library')).records,
  save: (body, current) => current
    ? call(idPath(current.id), { method: 'PUT', body: { ...body, version: current.version } })
    : call('/library', { method: 'POST', body }),
  remove: ({ id, version }) => call(idPath(id), { method: 'DELETE', body: { version } }),
};

async function thumbnail(file) {
  if (file.type.startsWith('audio/')) return {};
  const video = file.type.startsWith('video/') || /\.(mov|mp4)$/i.test(file.name);
  const el = document.createElement(video ? 'video' : 'img');
  const url = URL.createObjectURL(file);
  let timer;
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(reject, 5000);
      el[video ? 'onloadeddata' : 'onload'] = resolve;
      el.onerror = reject;
      if (video) { el.muted = true; el.playsInline = true; el.preload = 'auto'; }
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    const w = video ? el.videoWidth : el.naturalWidth;
    const h = video ? el.videoHeight : el.naturalHeight;
    const side = Math.min(w, h);
    canvas.width = canvas.height = 120;
    canvas.getContext('2d').drawImage(el, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 120, 120);
    return { thumbnail: canvas.toDataURL('image/jpeg', 0.72), duration: video ? el.duration : undefined };
  } catch { return {}; }
  finally { clearTimeout(timer); URL.revokeObjectURL(url); }
}

export async function storeOriginal(file, report) {
  if (!file.size || file.size > 300 * 1024 * 1024) throw new Error('El archivo debe pesar entre 1 byte y 300 MB.');
  report('Identificando ' + file.name + '…');
  const hashes = [];
  for (let start = 0; start < file.size; start += PART) {
    const bytes = await file.slice(start, start + PART).arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    hashes.push(Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join(''));
  }
  const body = { size: file.size, name: file.name, hashes, ...await thumbnail(file) };
  const start = await call('/library/uploads', { method: 'POST', body });
  let result = start;
  while (!result.asset) {
    const offset = result.offset;
    const chunk = file.slice(offset, offset + PART, 'application/octet-stream');
    const progress = (n) => report(file.name + ' · ' + Math.round((offset + n * chunk.size) / file.size * 100) + '%');
    progress(0);
    result = await uploadFile('/library/uploads/' + start.hash + '/' + offset, chunk, progress);
  }
  originals.set(file, result.asset.id);
  return result;
}

export async function saveDraft(entry, current, report) {
  const draft = { ...entry.draft };
  const files = [];
  for (const file of entry.files) {
    if (file.url) files.push(file);
    else files.push({ assetId: (await storeOriginal(file, report)).asset.id });
  }
  if (draft.cover?.original) {
    const { asset } = await storeOriginal(draft.cover.original, report);
    draft.cover = { assetId: asset.id, crop: draft.cover.crop };
  }
  return libraryApi.save({ type: 'draft', network: entry.network, files, draft }, current);
}

export async function downloadAsset(asset) {
  if (!asset) throw new Error('No se encontró el original. Vuelve a abrir la biblioteca.');
  const blob = await call(idPath(asset.id) + '/file', undefined, 'blob');
  if (blob.size !== asset.size) throw new Error('La descarga quedó incompleta. Vuelve a abrir el archivo.');
  const file = new File([blob], asset.name, { type: asset.mime });
  originals.set(file, asset.id);
  return file;
}

export async function openDraft(entry, records) {
  const loaded = new Map();
  async function read(id) {
    if (!loaded.has(id)) loaded.set(id, await downloadAsset(records.find((r) => r.id === id)));
    return loaded.get(id);
  }
  const draft = { ...entry.draft };
  const files = [];
  for (const item of entry.files) files.push(item.url ? item : await read(item.assetId));
  if (draft.cover) draft.cover = { original: await read(draft.cover.assetId), crop: draft.cover.crop };
  return { files, draft };
}

// Solo la copia preparada para publicar queda accesible a la red social.
export function prepareVideo(file, progress) {
  const id = originals.get(file);
  return id ? call(idPath(id) + '/prepare', { method: 'POST' }) : uploadFile('/publish/media', file, progress);
}
