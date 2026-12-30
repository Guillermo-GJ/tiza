import assert from 'node:assert/strict';
import test from 'node:test';
import { invertPixels, toneOf } from '../tiza/web/js/picture-tone.js';

const PAPER = [49, 48, 46];
const INK = [238, 236, 230];

/** RGBA pixels from [count, [r, g, b, a?]] runs. */
const picture = (...runs) =>
  Uint8ClampedArray.from(
    runs.flatMap(([count, [r, g, b, a = 255]]) => Array(count).fill([r, g, b, a]).flat()),
  );
const pixel = (pixels, i) => [...pixels.slice(4 * i, 4 * i + 4)];

test('tells documents from photos', () => {
  const black = [0, 0, 0];
  assert.equal(toneOf(picture([90, [255, 255, 255]], [10, black])), 'light');
  assert.equal(toneOf(picture([90, [30, 30, 30]], [10, [230, 230, 230]])), 'dark');
  assert.equal(toneOf(picture([60, [225, 220, 210]], [40, [90, 80, 70]])), 'light'); // paper
  const photo = picture(...Array.from({ length: 16 }, (_, i) => [10, Array(3).fill(i * 16)]));
  assert.equal(toneOf(photo), null);
  assert.equal(toneOf(picture([100, [120, 160, 90]])), null);
  assert.equal(toneOf(picture([100, [120, 190, 90]]), { force: true }), 'light');
  assert.equal(toneOf(picture([10, [0, 0, 0, 0]])), null);
});

test('the background becomes the paper and the text the ink', () => {
  for (const white of [255, 235]) {
    const pixels = picture([90, [white, white, white]], [10, [0, 0, 0]]);
    invertPixels(pixels, PAPER, INK);
    assert.deepEqual(pixel(pixels, 0), [...PAPER, 255]);
    assert.deepEqual(pixel(pixels, 95), [...INK, 255]);
  }
  const dark = picture([90, [30, 30, 30]], [10, [255, 255, 255]]);
  invertPixels(dark, [255, 255, 255], [27, 31, 36]);
  assert.deepEqual(pixel(dark, 0), [255, 255, 255, 255]);
  assert.deepEqual(pixel(dark, 95), [27, 31, 36, 255]);
});

test('colors keep their hue', () => {
  const pixels = picture([90, [255, 255, 255]], [5, [200, 20, 20]], [5, [0, 0, 150, 128]]);
  invertPixels(pixels, PAPER, INK);
  const [r, g, b] = pixel(pixels, 91);
  assert.ok(r > 150 && Math.abs(g - b) < 6 && r - g > 100, `${[r, g, b]}`);
  const blue = pixel(pixels, 96);
  assert.ok(blue[2] > blue[0] + 80 && blue[3] === 128, `${blue}`);
});
