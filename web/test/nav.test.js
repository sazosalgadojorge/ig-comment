import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCREENS, GROUPS, groupOf, screenFromHash, hashFor } from '../src/nav.js';

test('cada pantalla está en un solo grupo, salvo Inicio y Ajustes', () => {
  const grouped = GROUPS.flatMap((g) => g.screens);
  assert.equal(new Set(grouped).size, grouped.length);
  for (const id of grouped) assert.ok(SCREENS[id], id);
  assert.deepEqual(Object.keys(SCREENS).filter((id) => !grouped.includes(id)), ['inicio', 'ajustes']);
  assert.equal(groupOf('fans').id, 'medir');
  assert.equal(groupOf('inicio'), null);
});

test('la dirección guarda la pantalla y lo desconocido vuelve al inicio', () => {
  assert.equal(screenFromHash('#/publicar'), 'publicar');
  assert.equal(screenFromHash('#publicar'), 'publicar');
  assert.equal(screenFromHash('#/cuenta?x=1'), 'cuenta');
  assert.equal(screenFromHash(''), 'inicio');
  assert.equal(screenFromHash('#/toString'), 'inicio');
  assert.equal(screenFromHash('#/no-existe'), 'inicio');
  for (const id of Object.keys(SCREENS)) assert.equal(screenFromHash(hashFor(id)), id);
});

test('grupos plegables: se guardan, se ignora lo inválido y el de la pantalla actual queda abierto', async () => {
  const { parseClosedGroups, toggleGroup, isGroupOpen } = await import('../src/nav.js');
  assert.deepEqual(parseClosedGroups('["crear","otro"]'), ['crear']);
  assert.deepEqual(parseClosedGroups('no es json'), []);
  assert.deepEqual(parseClosedGroups(null), []);
  assert.deepEqual(toggleGroup(['crear'], 'crear'), []);
  assert.deepEqual(toggleGroup([], 'medir'), ['medir']);
  assert.equal(isGroupOpen(['crear'], 'crear', 'inicio'), false);
  assert.equal(isGroupOpen(['crear'], 'crear', 'publicar'), true);
  assert.equal(isGroupOpen([], 'medir', 'inicio'), true);
});
