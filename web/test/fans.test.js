import test from 'node:test';
import assert from 'node:assert/strict';
import { fanConversion, fansCsv, scopeFans } from '../src/lib/fans.js';

const first = { gateId: 'a', title: 'Primer tema' };
const next = { gateId: 'b', title: 'Segundo tema' };
const rows = [
  { email: 'fan@example.org', activity: [{ ...next, status: 'error' }, { ...first, status: 'requested' }, { ...first, status: 'requested' }] },
  { email: 'old@example.org', downloads: [first] },
  { email: 'new@example.org', activity: [{ ...first, status: 'connected' }] },
  { instagram: 'comentario', activity: [] },
];

test('el filtro del tema limita el contador y el último estado, sin duplicar contactos en la conversión', () => {
  const a = scopeFans(rows, 'a');
  assert.equal(a[0].latest.status, 'requested');
  assert.equal(a[0].downloads.length, 2);
  assert.deepEqual(fanConversion(a), { registered: 2, requested: 1, percent: 50 });
  const b = scopeFans(rows, 'b');
  assert.equal(b.length, 1);
  assert.equal(b[0].latest.status, 'error');
  assert.equal(b[0].downloads.length, 0);
  assert.deepEqual(fanConversion(b), { registered: 1, requested: 0, percent: 0 });
  assert.equal(fanConversion(scopeFans([rows[1]])).percent, null);
});

test('CSV conserva temas anteriores y separa las solicitudes del estado más reciente', () => {
  const csv = fansCsv(scopeFans(rows));
  assert.match(csv, /fan@example.org,2,Primer tema,.*Error de conexión,Segundo tema,Segundo tema \| Primer tema/);
  assert.match(csv, /old@example.org,,,.*Registro anterior,Primer tema,Primer tema/);
  assert.match(csv, /new@example.org,0,,.*Conectado,Primer tema/);
});
