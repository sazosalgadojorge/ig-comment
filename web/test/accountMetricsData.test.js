import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestHours, countryShares, pct } from '../src/accountMetricsData.js';

test('mejores horas: pasa de UTC a la hora local', () => {
  const utc = Array(24).fill(1);
  utc[0] = 50; // 00:00 UTC = 21:00 en Chile (UTC-3)
  utc[1] = 40;
  utc[23] = 30;
  const { hours, top } = bestHours(utc, -3);
  assert.equal(hours.length, 24);
  assert.equal(hours[0].hour, 0);
  assert.deepEqual(top, [20, 21, 22]);
  assert.equal(hours.find((h) => h.hour === 21).value, 50);
});

test('mejores horas: sin nadie conectado no inventa horas', () => {
  assert.deepEqual(bestHours(Array(24).fill(0), -3), { hours: [], top: [] });
  assert.deepEqual(bestHours(null, -3), { hours: [], top: [] });
});

test('países: parte de España y de Europa', () => {
  assert.deepEqual(countryShares([{ key: 'CL', value: 70 }, { key: 'ES', value: 20 }, { key: 'FR', value: 10 }]), { spain: 20, europe: 30 });
  assert.deepEqual(countryShares([{ key: 'CL', value: 10 }]), { spain: 0, europe: 0 });
  assert.equal(countryShares([]), null);
});

test('porcentaje: sin total no hay porcentaje', () => {
  assert.equal(pct(5, 0), null);
  assert.equal(pct(null, 10), null);
  assert.equal(pct(1, 3), 33);
});
