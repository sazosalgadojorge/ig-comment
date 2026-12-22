// Cloudflare R2 (API compatible con S3) para los archivos de las páginas de descarga.
// Solo enlaces prefirmados (AWS Signature V4 en la URL): el navegador sube directo a R2 y el fan
// descarga directo de R2, sin pasar por el disco ni el tráfico del servidor. Sin dependencias.
import { createHash, createHmac } from 'node:crypto';

const env = (k) => (process.env[k] || '').trim();
const config = () => ({
  accountId: env('R2_ACCOUNT_ID'),
  accessKeyId: env('R2_ACCESS_KEY_ID'),
  secretAccessKey: env('R2_SECRET_ACCESS_KEY'),
  bucket: env('R2_BUCKET'),
});
export const isConfigured = () => Object.values(config()).every(Boolean);

const nativeFetch = (...a) => globalThis.fetch(...a);
let fetchImpl = nativeFetch;
export function _setFetch(fn) {
  fetchImpl = fn || nativeFetch;
}

// Codificación de S3 (RFC 3986): encodeURIComponent también deja sin codificar !'()*.
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const hmac = (key, s) => createHmac('sha256', key).update(s).digest();

// URL prefirmada genérica. `host`, `region` y `path` se pueden dar para probar con los ejemplos de AWS.
export function presign({ method, host, path, region = 'auto', accessKeyId, secretAccessKey, expires = 3600, query = {}, now = new Date() }) {
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${region}/s3/aws4_request`;
  const params = {
    ...query,
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${accessKeyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': 'host',
  };
  const canonicalQuery = Object.keys(params)
    .sort()
    .map((k) => `${enc(k)}=${enc(params[k])}`)
    .join('&');
  const canonicalPath = path.split('/').map(enc).join('/');
  const canonical = [method, canonicalPath, canonicalQuery, `host:${host}`, '', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const key = ['s3', 'aws4_request'].reduce(hmac, hmac(hmac(`AWS4${secretAccessKey}`, day), region));
  const signature = createHmac('sha256', key).update(toSign).digest('hex');
  return `https://${host}${canonicalPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

// URL prefirmada de un objeto del bucket configurado.
export function objectUrl(method, key, { expires = 3600, query } = {}) {
  const c = config();
  return presign({ method, host: `${c.accountId}.r2.cloudflarestorage.com`, path: `/${c.bucket}/${key}`, accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, expires, query });
}

const fail = (message, status = 502) => Object.assign(new Error(message), { status });

// Tamaño y primeros bytes (para reconocer el formato). null si el objeto no existe.
export async function inspect(key, bytes = 16) {
  const res = await fetchImpl(objectUrl('GET', key, { expires: 300 }), { headers: { Range: `bytes=0-${bytes - 1}` }, signal: AbortSignal.timeout(10000) });
  if (res.status === 404) return null;
  if (!res.ok) throw fail(`R2 respondió ${res.status}`);
  const head = Buffer.from(await res.arrayBuffer()).subarray(0, bytes);
  // Con Range, el total viene en «Content-Range: bytes 0-15/123456».
  const total = Number(/\/(\d+)$/.exec(res.headers.get('content-range') || '')?.[1] ?? res.headers.get('content-length'));
  return { head, size: Number.isFinite(total) ? total : head.length };
}

export async function exists(key) {
  const res = await fetchImpl(objectUrl('HEAD', key, { expires: 300 }), { method: 'HEAD', signal: AbortSignal.timeout(10000) });
  if (res.status === 404) return false;
  if (!res.ok) throw fail(`R2 respondió ${res.status}`);
  return true;
}

export async function remove(key) {
  const res = await fetchImpl(objectUrl('DELETE', key, { expires: 300 }), { method: 'DELETE', signal: AbortSignal.timeout(10000) });
  if (!res.ok && res.status !== 404) throw fail(`R2 respondió ${res.status} al borrar`);
}
