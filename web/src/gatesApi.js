import { call, uploadFile } from './api.js';

export const gatesApi = {
  list: () => call('/gates'),
  // Con R2 el archivo va directo del navegador a R2; si no, al servidor.
  upload: async (file, onProgress, storage) => {
    if (storage !== 'r2') return uploadFile(`/gates/files?name=${encodeURIComponent(file.name)}`, file, onProgress);
    const { file: key, uploadUrl } = await call('/gates/files/r2', { method: 'POST', body: { name: file.name, size: file.size } });
    await putToUrl(uploadUrl, file, onProgress);
    return call('/gates/files/r2/confirm', { method: 'POST', body: { file: key, name: file.name } });
  },
  info: (url) => call(`/gates/soundcloud-info?url=${encodeURIComponent(url)}`),
  create: (body) => call('/gates', { method: 'POST', body }),
  update: (id, body) => call(`/gates/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  remove: (id) => call(`/gates/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  fans: () => call('/fans'),
  removeFan: (id) => call(`/fans/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

// PUT a un enlace prefirmado (sin la sesión de la app), informando el avance.
function putToUrl(url, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`R2 rechazó la subida (${xhr.status}).`)));
    // Un error sin respuesta casi siempre es el CORS del bucket.
    xhr.onerror = () => reject(new Error('No se pudo subir a R2. Revisa que el CORS del bucket permita este sitio.'));
    xhr.send(file);
  });
}

export function gateLinks(base, gate) {
  const url = gate.code ? `${base}/${gate.code}` : `${base}/d/${gate.slug}`;
  return { url, dmUrl: `${url}?ig={username}` };
}
