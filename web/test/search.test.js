import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rememberSearch, searchIndex, searchMatches } from '../src/search.js';

test('historial reciente sin duplicados, con un máximo de seis búsquedas', () => {
  const history = ['Reel', 'Ensayo', 'Música', 'Estudio', 'Fans', 'Ajustes'];
  assert.deepEqual(rememberSearch(history, '  @musica '), ['@musica', 'Reel', 'Ensayo', 'Estudio', 'Fans', 'Ajustes']);
  assert.deepEqual(rememberSearch(history, '    '), history);
  assert.deepEqual(rememberSearch(history, 'Texto  de    prueba'), ['Texto de prueba', ...history.slice(0, 5)]);
});

test('el buscador prioriza títulos y permite combinar términos, categorías y usuarios', () => {
  const section = { screen: 'networking', title: 'Networking', detail: 'Sección' };
  const person = { screen: 'networking', title: 'Sofía', detail: 'Productora · @sofi', target: { id: '1' } };
  const event = { screen: 'calendario', title: 'Ensayo con Sofía', target: { id: '2' } };
  const index = searchIndex([section, event, person], {}, [], []);
  assert.deepEqual(searchMatches(index, ''), [section]);
  assert.deepEqual(searchMatches(index, 'sofia'), [person, event]);
  assert.deepEqual(searchMatches(index, '@sofi networking'), [person]);
  assert.deepEqual(searchMatches(index, 'sofia calendario ensayo'), [event]);
  assert.deepEqual(searchMatches(index, 'inexistente'), []);
});

test('un reel repetido conserva el destino y la información más reciente', () => {
  const post = { id: '42', caption: 'Estreno' };
  const index = searchIndex([], { foo: { media: { ...post, caption: 'Anterior' } } }, [post], [post]);
  const found = searchMatches(index, 'instagram 42');
  assert.equal(found.length, 1);
  assert.equal(found[0].title, 'Estreno');
  assert.equal(found[0].target.media, post);
});
