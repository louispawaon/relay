import assert from 'node:assert/strict';
import test from 'node:test';
import { inkBounds } from '../phone/drawing.js';

test('signature bounds ignore transparent pixels and include marks on the edges', () => {
  const pixels = new Uint8ClampedArray(5 * 5 * 4);
  assert.equal(inkBounds(pixels, 5), null);
  pixels[3] = 255;
  pixels[(3 * 5 + 2) * 4 + 3] = 1;
  assert.deepEqual(inkBounds(pixels, 5), { left: 0, top: 0, width: 3, height: 4 });
});
