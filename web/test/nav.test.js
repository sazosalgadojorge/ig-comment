import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCREENS, GROUPS, groupOf, routeFromLocation, pathFor, linkTo } from '../src/nav.js';

test('cada pantalla está en un solo grupo, salvo Inicio y Ajustes', () => {
  const grouped = GROUPS.flatMap((g) => g.screens);
  assert.equal(new Set(grouped).size, grouped.length);
  for (const id of grouped) assert.ok(SCREENS[id], id);
  assert.deepEqual(Object.keys(SCREENS).filter((id) => !grouped.includes(id)), ['inicio', 'ajustes']);
  assert.equal(groupOf('fans').id, 'medir');
  assert.equal(groupOf('inicio'), null);
});

const route = (location) => routeFromLocation(new URL(location, 'https://test.example'));

test('las secciones tienen enlaces directos y admiten los marcadores anteriores', () => {
  for (const id of Object.keys(SCREENS)) {
    const path = id === 'inicio' ? '/' : '/' + id;
    assert.equal(pathFor(id), path);
    assert.deepEqual(route(path), { screen: id, url: path, target: null });
    assert.deepEqual(route('/#' + path), route(path));
    assert.deepEqual(route('/#' + id), route(path));
  }
  assert.equal(route('/descargas/').url, '/descargas');
  assert.equal(route('/#/toString').url, '/');
  assert.equal(route('/#/no-existe').url, '/');
  assert.equal(route('/desconocida').screen, 'inicio');
  assert.equal(pathFor('constructor'), '/');
});

test('los enlaces antiguos conservan parámetros, retornos de TikTok y fichas de contactos', () => {
  assert.equal(route('/#/cuenta?x=1').url, '/cuenta?x=1');
  assert.equal(route('/?tiktok=ok#/crear/publicar').url, '/publicar?tiktok=ok');
  assert.equal(route('/?tiktok=error&motivo=Prueba#/publicar?x=1').url, '/publicar?tiktok=error&motivo=Prueba&x=1');
  assert.equal(route('/calendario#hoy').url, '/calendario#hoy');
  for (const name of ['networking', 'sellos', 'lanzamientos']) {
    const path = pathFor(name, 'id-123');
    assert.equal(path, '/' + name + '/id-123');
    assert.equal(route(path).target.id, 'id-123');
    assert.deepEqual(route('/#' + path), route(path));
  }
  assert.equal(pathFor('descargas', 'id-123'), '/descargas');
  assert.equal(route('/networking/..%2Ffans').target, null);
});

test('un enlace interno permite abrir otra pestaña y evita recargar al navegar en la misma', () => {
  const calls = [];
  const link = linkTo('fans', (id) => calls.push(id));
  const event = { button: 0, preventDefault: () => calls.push('handled') };
  assert.equal(link.href, '/fans');
  link.onClick({ ...event, metaKey: true });
  link.onClick({ ...event, ctrlKey: true });
  link.onClick({ ...event, button: 1 });
  assert.deepEqual(calls, []);
  link.onClick(event);
  assert.deepEqual(calls, ['handled', 'fans']);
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
