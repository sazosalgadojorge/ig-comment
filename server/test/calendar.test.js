import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'calendar-'));
process.env.MOCK_META = '1';
process.env.REPOST_TZ = 'America/Santiago';
const { validateEvent, saveEvent, listEvents, deleteEvent } = await import('../src/calendar.js');

const show = { title: 'Show', category: 'show', allDay: false, start: '2026-12-31T23:00', end: '2027-01-01T02:00' };
const release = { title: 'Estreno', category: 'release', allDay: true, start: '2028-02-29', end: '2028-02-29' };

test('conserva la fecha de un estreno y convierte un show nocturno de Santiago a UTC', () => {
  assert.equal(validateEvent(release).start, '2028-02-29');
  assert.equal(validateEvent(show).start, '2027-01-01T02:00:00.000Z');
  assert.equal(validateEvent(show).end, '2027-01-01T05:00:00.000Z');
  assert.throws(() => validateEvent({ ...show, start: show.end }), { status: 400 });
  assert.throws(() => validateEvent({ ...release, start: '2027-02-29' }), { status: 400 });
  assert.throws(() => validateEvent({ ...show, start: '2026-03-08T02:30' }, 'America/New_York'), { status: 400 });
});

test('conserva altas simultáneas y rechaza cambios y borrados con una versión antigua', async () => {
  const [a, b] = await Promise.all([saveEvent(show), saveEvent(release)]);
  const updated = await saveEvent({ ...show, version: a.version, title: 'Show actualizado' }, a.id);
  assert.equal(updated.id, a.id);
  await assert.rejects(saveEvent({ ...show, version: a.version }, a.id), { status: 409 });
  await assert.rejects(deleteEvent(a.id, a.version), { status: 409 });
  assert.deepEqual(await listEvents(), [updated, b]);
  await deleteEvent(a.id, updated.version);
  assert.deepEqual(await listEvents(), [b]);
});

test('valida frecuencia, fin de la serie y avisos', () => {
  const recurring = { ...show, repeat: 'weekly', until: '2027-01-01', reminder: '60' };
  assert.equal(validateEvent(recurring).reminder, '60');
  for (const part of [{ repeat: 'minute' }, { until: '2026-12-30' }, { reminder: '500' }]) {
    assert.throws(() => validateEvent({ ...recurring, ...part }), { status: 400 });
  }
});

test('guarda el cobro de una fecha, lo marca pagado y lo quita', async () => {
  const fee = { amount: '350000.4', currency: 'CLP', client: '  Club Matta ' };
  assert.deepEqual(validateEvent({ ...show, fee }).fee, { amount: 350000, currency: 'CLP', client: 'Club Matta', paidAt: '' });
  assert.equal(validateEvent({ ...show, fee: { amount: 120.456, currency: 'USD' } }).fee.amount, 120.46);
  assert.equal(validateEvent(show).fee, null);
  for (const bad of [{ amount: 0 }, { amount: 'x' }, { amount: 10, currency: 'ARS' }, { amount: 10, paidAt: '2027-02-30' }, { amount: 10, client: 5 }]) {
    assert.throws(() => validateEvent({ ...show, fee: bad }), { status: 400 });
  }
  assert.throws(() => validateEvent({ ...show, repeat: 'weekly', fee }), { status: 400 });

  const saved = await saveEvent({ ...show, fee });
  const paid = await saveEvent({ ...show, version: saved.version, fee: { ...saved.fee, paidAt: '2027-01-03' } }, saved.id);
  assert.equal(paid.fee.paidAt, '2027-01-03');
  const cleared = await saveEvent({ ...show, version: paid.version }, saved.id);
  assert.equal(cleared.fee, null);
  await deleteEvent(saved.id, cleared.version);
});
