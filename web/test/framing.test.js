import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rect, frames, defaultCrop } from '../src/lib/framing.js';

test('ajustar conserva los bordes del flyer y centra la foto horizontal', () => {
  assert.deepEqual(rect(1080, 1920, '4:5'), [160.3125, 0, 759.375, 1350]);
  assert.deepEqual(rect(1920, 1080, '1:1'), [0, 236.25, 1080, 607.5]);
});

test('rellenar permite recorrer los cuatro extremos sin dejar huecos', () => {
  for (const [frame, [w, h]] of Object.entries(frames)) {
    for (const [width, height] of [[720, 1920], [3000, 500], [900, 900]]) {
      for (const x of [0, 50, 100]) for (const y of [0, 50, 100]) {
        const [left, top, dw, dh] = rect(width, height, frame, { ...defaultCrop, fit: false, zoom: 2, x, y });
        assert.ok(left <= 0 && top <= 0 && left + dw >= w && top + dh >= h);
        assert.equal(left, (w - dw) * x / 100);
        assert.equal(top, (h - dh) * y / 100);
      }
    }
  }
});
