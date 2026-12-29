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
  assert.deepEqual(validateEvent({ ...show, fee }).fee, { amount: 350000, currency: 'CLP', client: 'Club Matta', contactId: '', payments: [], expenses: [], paidAt: '', remindAt: '' });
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

test('registra anticipos, completa el saldo al marcar pagado y guarda los gastos', () => {
  const base = { amount: 400000, client: 'Productora', contactId: 'abc-123' };
  const partial = validateEvent({ ...show, fee: { ...base, payments: [{ amount: 200000, date: '2026-12-01', note: ' Anticipo ' }] } }).fee;
  assert.deepEqual(partial.payments, [{ amount: 200000, date: '2026-12-01', note: 'Anticipo' }]);
  assert.equal(partial.paidAt, '');
  const done = validateEvent({ ...show, fee: { ...partial, paidAt: '2027-01-05' } }).fee;
  assert.deepEqual(done.payments.map((p) => [p.amount, p.date]), [[200000, '2026-12-01'], [200000, '2027-01-05']]);
  assert.equal(done.paidAt, '2027-01-05');
  // Al quitar un abono vuelve a quedar pendiente, aunque llegue el paidAt derivado de antes.
  assert.equal(validateEvent({ ...show, fee: { ...done, paidAt: '', payments: done.payments.slice(0, 1) } }).fee.paidAt, '');
  assert.throws(() => validateEvent({ ...show, fee: { ...base, payments: [{ amount: 500000, date: '2026-12-01' }] } }), /suman más/);
  assert.throws(() => validateEvent({ ...show, fee: { ...base, payments: [{ amount: 10, date: '2026-13-01' }] } }), { status: 400 });
  assert.throws(() => validateEvent({ ...show, fee: { ...base, contactId: '../x' } }), { status: 400 });
  const costs = validateEvent({ ...show, fee: { ...base, expenses: [{ label: ' Transporte ', amount: '25000' }] } }).fee.expenses;
  assert.deepEqual(costs, [{ label: 'Transporte', amount: 25000 }]);
  assert.throws(() => validateEvent({ ...show, fee: { ...base, expenses: [{ label: '', amount: 10 }] } }), { status: 400 });
});

test('pospone la pregunta de pago y la descarta al completar el cobro', () => {
  const base = { amount: 1000, remindAt: '2027-01-08' };
  assert.equal(validateEvent({ ...show, fee: base }).fee.remindAt, '2027-01-08');
  assert.equal(validateEvent({ ...show, fee: { ...base, paidAt: '2027-01-09' } }).fee.remindAt, '');
  assert.throws(() => validateEvent({ ...show, fee: { ...base, remindAt: 'mañana' } }), { status: 400 });
});
