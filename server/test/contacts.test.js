import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'flashreply-contacts-'));
process.env.MOCK_META = '1';
const { contacts, followUps } = await import('../src/contacts.js');

test('un sello comparte ficha, requisitos y seguimiento con Networking', async () => {
  const item = { name: 'Sello QA', role: 'Sello', arContact: 'Andrea', demoPolicy: 'Acepta demos',
    requirements: 'Enlace privado', demoUrl: 'https://example.org/demos', followUp: '2026-12-24' };
  const saved = await contacts.save(item);
  assert.equal(saved.requirements, item.requirements);
  assert.equal(saved.arContact, item.arContact);
  assert.equal(saved.demoUrl, item.demoUrl);
  assert.equal((await followUps())[0].isLabel, true);
  await assert.rejects(contacts.save({ ...saved, demoUrl: 'javascript:alert(1)' }, saved.id), { status: 400 });
  await assert.rejects(contacts.save({ ...saved, demoPolicy: 'Otra' }, saved.id), { status: 400 });
  await contacts.remove(saved.id, saved.version);
});

test('permite alias repetidos, evita duplicados de Instagram aun con altas simultáneas', async () => {
  const attempts = await Promise.allSettled([
    contacts.save({ name: 'Sofía', instagram: 'https://www.instagram.com/DJ.Sofi/?igsh=a' }),
    contacts.save({ name: 'Sofi', instagram: '@dj.sofi' }),
  ]);
  assert.equal(attempts[1].reason.status, 409);
  const saved = attempts[0].value;
  assert.equal(saved.instagram, 'dj.sofi');
  const other = await contacts.save({ name: 'Sofía' });
  assert.equal(other.role, 'Productor');
  const file = await readFile(join(process.env.DATA_DIR, 'contacts.mock.json'), 'utf8');
  assert.deepEqual(JSON.parse(file), [saved, other]);
});

test('editar o borrar la ficha actualiza el calendario sin copiar datos privados', async () => {
  const person = await contacts.save({ name: 'DJ', notes: 'Detalles de la reunión', followUp: '2026-12-31' });
  const updated = await contacts.save({ ...person, followUp: '2027-01-03' }, person.id);
  await assert.rejects(contacts.remove(person.id, person.version), { status: 409 });
  const entries = await followUps();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].start, '2027-01-03');
  assert.equal(entries[0].contactId, person.id);
  assert.equal(entries[0].notes, undefined);
  await contacts.remove(updated.id, updated.version);
  assert.deepEqual(await followUps(), []);
});

test('rechaza fichas sin nombre, fechas inválidas y enlaces no aptos para abrir', async () => {
  for (const input of [{ name: ' ' }, { followUp: '2026-02-29' }, { email: 'mal' }, { link: 'javascript:alert(1)' }]) {
    await assert.rejects(contacts.save({ name: 'Contacto', ...input }), { status: 400 });
  }
});

test('una ficha conserva su historial al cambiar de etapa y rechaza fotografías inseguras', async () => {
  const input = { name: 'Productor', favorite: true, tags: 'Remix', conversations: [{ date: '2026-12-21', text: 'Envié el demo' }] };
  const saved = await contacts.save(input);
  const moved = await contacts.save({ ...saved, stage: 'Contactado' }, saved.id);
  assert.deepEqual(moved.conversations, input.conversations);
  assert.equal(moved.favorite, true);
  await assert.rejects(contacts.save({ ...input, photo: 'javascript:test' }), { status: 400 });
  await assert.rejects(contacts.save({ ...input, conversations: [{ text: 'Sin fecha' }] }), { status: 400 });
});
