import assert from 'node:assert/strict';
import test from 'node:test';
import { createSmoother } from '../tiza/web/js/smoothing.js';

const REACH = 18;

/** Repeatable noise between -0.5 and 0.5. */
function createNoise(seed) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647 - 0.5;
}

function smooth(points) {
  const smoother = createSmoother(REACH);
  for (const point of points) smoother.add(...point);
  const { points: flat } = smoother;
  return points.map((_, i) => [flat[2 * i], flat[2 * i + 1]]);
}

const wobble = (points) =>
  Math.max(
    ...points.slice(2).map(([x, y], i) => {
      const [[x0, y0], [x1, y1]] = [points[i], points[i + 1]];
      return Math.hypot(x - 2 * x1 + x0, y - 2 * y1 + y0);
    }),
  );

test('smoothing removes the tremor without moving the ends', () => {
  const noise = createNoise(5);
  const line = Array.from({ length: 80 }, (_, i) => [i * 3, 40 + noise() * 3]);
  const result = smooth(line);
  assert.ok(wobble(result.slice(3, -3)) < wobble(line) / 5);
  assert.deepEqual([result[0], result.at(-1)], [line[0], line.at(-1)]);
});

test('smoothing does not shrink letters', () => {
  const circle = Array.from({ length: 60 }, (_, i) => {
    const angle = (i / 59) * 2 * Math.PI;
    return [20 * Math.cos(angle), 20 * Math.sin(angle)];
  });
  for (const [x, y] of smooth(circle)) assert.ok(Math.abs(Math.hypot(x, y) - 20) < 1);
});

test('smoothing keeps the corners', () => {
  const down = Array.from({ length: 20 }, (_, i) => [60 - i * 2, i * 3]);
  const seven = [...Array.from({ length: 20 }, (_, i) => [i * 3, 0]), ...down];
  const result = smooth(seven);
  const corner = Math.min(...result.map(([x, y]) => Math.hypot(x - 60, y)));
  assert.ok(corner < 0.5, `the corner moved ${corner}`);
});

test('smoothing survives still and repeated points', () => {
  for (const points of [
    [[5, 5]],
    Array(9).fill([5, 5]),
    [
      [0, 0],
      [1, 0],
      [0, 0],
      [1, 0],
    ],
  ]) {
    assert.ok(smooth(points).flat().every(Number.isFinite));
  }
});

test('the beginning of a stroke settles, so its cost does not depend on its length', () => {
  const noise = createNoise(9);
  const points = Array.from({ length: 400 }, (_, i) => [i * 2, 30 * Math.sin(i / 9) + noise()]);
  const smoother = createSmoother(REACH);
  points.slice(0, 200).forEach((point) => smoother.add(...point));
  const before = smoother.points.slice(0, 200);
  points.slice(200).forEach((point) => smoother.add(...point));
  assert.deepEqual(smoother.points.slice(0, 200), before);
});

test('the stroke is thinner where the pen goes faster', () => {
  const smoother = createSmoother(REACH);
  const speeds = [...Array(40).fill(1), ...Array(40).fill(30), ...Array(40).fill(1)]; // px in 8 ms
  let x = 0;
  speeds.forEach((speed, i) => smoother.add((x += speed), 0, i * 8));
  const { widths } = smoother;
  assert.equal(widths.length, speeds.length);
  assert.ok(widths[20] > 90 && widths[60] < 55 && widths[100] > 90, `${widths}`);
  for (let i = 1; i < widths.length; i++) assert.ok(Math.abs(widths[i] - widths[i - 1]) < 12);
});
