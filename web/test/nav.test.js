import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCREENS, GROUPS, PRIMARY, MOBILE, MORE, groupOf, routeFromLocation, pathFor, linkTo } from '../src/nav.js';

test('cada pantalla está en un solo grupo, salvo Inicio y Ajustes', () => {
  const grouped = GROUPS.flatMap((g) => g.screens);
  assert.equal(new Set(grouped).size, grouped.length);
  for (const id of grouped) assert.ok(SCREENS[id], id);
  assert.deepEqual(Object.keys(SCREENS).filter((id) => !grouped.includes(id)), ['inicio', 'ajustes']);
  assert.equal(groupOf('fans').id, 'contactos');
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

test('ocho accesos principales y cinco botones móviles dan acceso a las mismas pantallas', () => {
  assert.deepEqual(PRIMARY.map((g) => g.label), ['Inicio', 'Contenido', 'Lanzamientos', 'Agenda', 'Contactos', 'Automatizaciones', 'Anuncios', 'Estadísticas']);
  assert.deepEqual(MOBILE, ['inicio', 'agenda', 'nueva', 'contenido', 'mas']);
  const direct = PRIMARY.filter((g) => MOBILE.includes(g.id));
  assert.deepEqual([...direct, ...MORE].flatMap((g) => g.screens).sort(), Object.keys(SCREENS).filter((id) => id !== 'ajustes').sort());
  assert.ok(GROUPS.every((g) => g.screens.length <= 3));
  assert.deepEqual(groupOf('cobros').screens, ['calendario', 'cobros']);
  assert.deepEqual(groupOf('programadas').screens, ['publicar', 'programadas']);
});

test('los enlaces guardados de los cuatro grupos anteriores abren las vistas nuevas', () => {
  for (const previous of ['crear/cobros', 'medir/fans', 'responder/historias', 'promover/anuncios', 'crear/lanzamientos/id-1']) {
    assert.deepEqual(route('/#/' + previous), route(previous.slice(previous.indexOf('/'))));
  }
  assert.equal(route('/#/lanzamientos/descargas').target.id, 'descargas');
  assert.equal(route('/#/constructor/fans').screen, 'inicio');
});
