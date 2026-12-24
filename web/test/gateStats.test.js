import test from 'node:test';
import assert from 'node:assert/strict';
import { dailySeries, pageFigures } from '../src/lib/gateStats.js';

test('las páginas calculan la conversión sobre visitas, incluso cuando no piden correo', () => {
  const figures = Object.fromEntries(pageFigures({ visits: 3, downloads: 1, signups: 0 }));
  assert.equal(figures['Conversión'], '33%');
  assert.equal(figures.Registros, '0');
  assert.equal(Object.fromEntries(pageFigures())['Conversión'], '—');
  assert.equal(Object.fromEntries(pageFigures({ visits: 5 }))['Conversión'], '0%');
});

test('el gráfico conserva los últimos 30 días con actividad y completa las métricas en cero', () => {
  const daily = Object.fromEntries(Array.from({ length: 31 }, (_, i) => ['2026-12-' + String(31 - i).padStart(2, '0'), { visits: 31 - i }]));
  const visits = dailySeries(daily, 'visits');
  assert.equal(visits.length, 30);
  assert.deepEqual(visits[0], { date: '2026-12-02', value: 2 });
  assert.deepEqual(dailySeries(daily, 'downloads').at(-1), { date: '2026-12-31', value: 0 });
  assert.deepEqual(dailySeries(undefined, 'visits'), []);
});
