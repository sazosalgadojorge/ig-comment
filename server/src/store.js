// Registro local de envíos reales, para no enviar dos veces al mismo comentario o usuario.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data');
const file = path.join(dir, 'sent.json');

let cache = null;

async function load() {
  if (cache) return cache;
  try {
    cache = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    cache = {};
  }
  return cache;
}

export async function getLog() {
  return { ...(await load()) };
}

export async function record(commentId, entry) {
  const log = await load();
  log[commentId] = entry;
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(file, JSON.stringify(log, null, 2));
}

export function sentUsernames(log) {
  return new Set(
    Object.values(log)
      .filter((e) => e.status === 'sent' && e.username)
      .map((e) => e.username.toLowerCase()),
  );
}
