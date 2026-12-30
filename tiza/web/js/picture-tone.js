// Pictures that follow the theme, like a screenshot of a problem: dark text on white paper becomes
// light text on the dark board. Works on RGBA pixels, free of DOM (tested in Node).

const LIGHT = 185; // lightness, from 0 to 255, from which a background is light…
const DARK = 75; // …and up to which it is dark
const LEVELS = 16; // groups of similar lightness
const MAX_SAMPLES = 40000; // pixels to look at
const UNIFORM = 0.5; // part of the picture that its background has to fill

/** Most common lightness, and the part of the picture that is close to it. */
export function backgroundOf(pixels) {
  const counts = new Array(LEVELS).fill(0);
  const sums = new Array(LEVELS).fill(0);
  let total = 0;
  const step = 4 * Math.ceil(pixels.length / 4 / MAX_SAMPLES);
  for (let i = 0; i < pixels.length; i += step) {
    if (pixels[i + 3] < 128) continue;
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const lightness = (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
    const level = Math.floor((lightness / 256) * LEVELS);
    counts[level]++;
    sums[level] += lightness;
    total++;
  }
  if (!total) return { lightness: 255, share: 0 };
  const level = counts.indexOf(Math.max(...counts));
  const near = (counts[level - 1] ?? 0) + counts[level] + (counts[level + 1] ?? 0);
  return { lightness: sums[level] / counts[level], share: near / total };
}

/**
 * 'light' or 'dark' if the picture is a document, with an even background; null if it is a photo,
 * which would look like a negative. With `force`, the closest one.
 */
export function toneOf(pixels, { force = false } = {}) {
  const { lightness, share } = backgroundOf(pixels);
  if (force) return lightness > 127 ? 'light' : 'dark';
  if (share < UNIFORM) return null;
  if (lightness >= LIGHT) return 'light';
  return lightness <= DARK ? 'dark' : null;
}

/**
 * Turn light into dark and the other way round, in place, keeping the colors: red stays red. The
 * background of the picture becomes exactly `paper`, and what contrasts most with it, `ink`.
 * @param {[number, number, number]} paper
 * @param {[number, number, number]} ink
 */
export function invertPixels(pixels, paper, ink) {
  const background = 255 - backgroundOf(pixels).lightness;
  // Distance from the background, from 0 to 1, once inverted.
  const range = background < 128 ? 255 - background : -background;
  // Big pictures have millions of pixels: the result for each value is computed only once.
  const tables = paper.map((from, k) =>
    Uint8ClampedArray.from({ length: 256 }, (_, value) => {
      const distance = Math.max(0, Math.min(1, (value - background) / range));
      return from + distance * (ink[k] - from);
    }),
  );
  const [red, green, blue] = tables;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const max = r > g ? (r > b ? r : b) : g > b ? g : b;
    const min = r < g ? (r < b ? r : b) : g < b ? g : b;
    const shift = 255 - max - min;
    pixels[i] = red[r + shift];
    pixels[i + 1] = green[g + shift];
    pixels[i + 2] = blue[b + shift];
  }
}
