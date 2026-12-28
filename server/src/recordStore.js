import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { dataDir } from './store.js';
import { isMock } from './meta.js';

const error = (message, status) => Object.assign(new Error(message), { status });

// Cada colección conserva su propio archivo y cola de escritura.
export function recordStore(name, validate, { cacheReads = false } = {}) {
  const file = path.join(dataDir, name + (isMock() ? '.mock.json' : '.json'));
  let queue = Promise.resolve();

  let cached;
  async function list() {
    try {
      // Los archivos cambian con rename. También detectamos si se restauró una copia externa.
      const stat = cacheReads && await fs.stat(file);
      const key = stat && [stat.ino, stat.size, stat.mtimeMs].join(':');
      if (key && cached?.key === key) return cached.records.slice();
      const records = JSON.parse(await fs.readFile(file, 'utf8'));
      if (!Array.isArray(records)) throw error('No se pudo leer la lista.', 500);
      if (key) cached = { key, records: records.slice() };
      return records;
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
  }

  // La comprobación de versión y de duplicados se hace dentro de la misma operación.
  function change(id, version, update) {
    const operation = queue.then(async () => {
      const records = await list();
      const index = id ? records.findIndex((record) => record.id === id) : -1;
      if (id && index < 0) throw error('El registro ya no existe. Recarga la página.', 404);
      if (id && records[index].version !== version) throw error('El registro cambió. Recarga la página antes de continuar.', 409);
      const result = update(records, index);
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(file + '.tmp', JSON.stringify(records, null, 2));
      await fs.rename(file + '.tmp', file);
      cached = null;
      return result;
    });
    queue = operation.catch(() => {});
    return operation;
  }

  function save(input, id) {
    return change(id, input?.version, (records, index) => {
      const fields = validate(input, records, id);
      const now = new Date().toISOString();
      const previous = records[index] || { id: randomUUID(), version: 0, createdAt: now };
      const record = { ...previous, ...fields, version: previous.version + 1, updatedAt: now };
      records[index < 0 ? records.length : index] = record;
      return record;
    });
  }

  function remove(id, version) {
    if (!id) return Promise.reject(error('Falta el identificador.', 400));
    return change(id, version, (records, index) => {
      records.splice(index, 1);
      return { ok: true };
    });
  }

  return { list, save, remove };
}
