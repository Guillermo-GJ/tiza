import assert from 'node:assert/strict';
import test from 'node:test';
import { inkColor, luminance } from '../tiza/web/js/color.js';
import * as G from '../tiza/web/js/geometry.js';
import { dictionaries } from '../tiza/web/js/i18n.js';
import { PdfDocument } from '../tiza/web/js/pdf.js';

const stroke = (points, width = 2) => ({
  id: 's',
  type: 'stroke',
  color: '#1b1f24',
  width,
  points,
});

function assertClose(actual, expected, tolerance = 0.02) {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, i) =>
    assert.ok(Math.abs(value - expected[i]) < tolerance, `${actual} is not ${expected}`),
  );
}

/** Points of what is left of a stroke. */
const eraseUnder = (...args) => G.eraseUnder(...args)?.map(({ points }) => points) ?? null;

test('going to another view keeps one point of the screen in place', () => {
  const from = { x: 100, y: 50, zoom: 2 };
  const to = { x: -200, y: -300, zoom: 0.5 };
  assert.deepEqual(G.viewBetween(from, to, 0), from);
  assertClose(Object.values(G.viewBetween(from, to, 1)), Object.values(to), 1e-9);
  const middle = G.viewBetween(from, to, 0.5);
  assert.equal(middle.zoom, 1);
  const screenX = (to.x - from.x) / (1 / from.zoom - 1 / to.zoom);
  const still = from.x + screenX / from.zoom;
  assertClose([middle.x + screenX / middle.zoom], [still], 1e-9);
  const straight = G.viewBetween({ x: 0, y: 0, zoom: 1 }, { x: 80, y: 40, zoom: 1 }, 0.25);
  assert.deepEqual(straight, { x: 20, y: 10, zoom: 1 });
});

test('the partial eraser cuts a line at the exact spot', () => {
  for (const shape of ['circle', 'square']) {
    const pieces = eraseUnder(stroke([0, 0, 100, 0]), 50, 0, 9, shape); // reaches 9 + 1
    assert.equal(pieces.length, 2);
    assertClose(pieces[0], [0, 0, 40, 0]);
    assertClose(pieces[1], [60, 0, 100, 0]);
  }
});

test('the corners of the square eraser reach where the round one does not', () => {
  const line = stroke([0, 0, 100, 0]);
  assert.equal(eraseUnder(line, 50, 9.9, 9, 'square').length, 2);
  const [left, right] = eraseUnder(line, 50, 9.9, 9, 'square');
  assertClose([left.at(-2), right[0]], [40, 60]);
  const round = eraseUnder(line, 50, 9.9, 9, 'circle');
  assert.ok(round[1][0] - round[0].at(-2) < 4);
});

test('the square eraser handles diagonals and strokes that turn inside it', () => {
  const [a, b] = eraseUnder(stroke([0, 0, 100, 100]), 50, 50, 9, 'square');
  assertClose([...a, ...b], [0, 0, 40, 40, 60, 60, 100, 100]);
  const turn = eraseUnder(stroke([0, 0, 50, 0, 50, 100]), 50, 0, 9, 'square');
  assertClose(turn.flat(), [0, 0, 40, 0, 50, 10, 50, 100]);
});

test('the partial eraser: misses, erases an end, erases everything', () => {
  for (const shape of ['circle', 'square']) {
    assert.equal(eraseUnder(stroke([0, 0, 100, 0]), 50, 30, 9, shape), null);
    const pieces = eraseUnder(stroke([0, 0, 50, 0, 100, 0]), 100, 0, 9, shape);
    assert.equal(pieces.length, 1);
    assertClose(pieces[0], [0, 0, 50, 0, 90, 0]);
    assert.deepEqual(eraseUnder(stroke([0, 0, 3, 0]), 1, 0, 20, shape), []);
    assert.deepEqual(eraseUnder(stroke([5, 5]), 5, 5, 3, shape), []);
    assert.equal(eraseUnder(stroke([5, 5]), 12, 5, 3, shape), null);
  }
});

test('the partial eraser keeps the width of each point', () => {
  const uneven = { ...stroke([0, 0, 50, 0, 100, 0, 150, 0]), widths: [90, 80, 70, 60] };
  const [left, right] = G.eraseUnder(uneven, 75, 0, 9);
  assert.deepEqual(left.widths, [90, 80, 80]);
  assert.deepEqual(right.widths, [70, 70, 60]);
  assert.ok(!('widths' in G.eraseUnder(stroke([0, 0, 100, 0]), 50, 0, 9)[0]));
});

test('the outline of an uneven stroke follows its widths', () => {
  const uneven = { ...stroke([0, 0, 50, 0, 100, 0, 150, 0], 10), widths: [100, 100, 50, 50] };
  const visited = [];
  const sink = {
    moveTo: (x, y) => visited.push([x, y]),
    lineTo: (x, y) => visited.push([x, y]),
    quadraticCurveTo: (cx, cy, x, y) => visited.push([x, y]),
    closePath: () => visited.push('close'),
  };
  G.traceOutline(uneven, sink);
  assert.equal(visited.filter((v) => v === 'close').length, 1); // no sharp turns
  const ys = (from, to) =>
    visited.filter(([x]) => x >= from && x <= to).map(([, y]) => Math.abs(y));
  assertClose([Math.max(...ys(-5, 30)), Math.max(...ys(130, 155))], [5, 2.5]);
  const xs = visited.filter((v) => v !== 'close').map(([x]) => x);
  assertClose([Math.min(...xs), Math.max(...xs)], [-5, 152.5]); // the round ends

  const corner = { ...stroke([0, 0, 50, 0, 0, 5], 10), widths: [80, 80, 80] };
  visited.length = 0;
  G.traceOutline(corner, sink);
  assert.equal(visited.filter((v) => v === 'close').length, 2);
});

test('the stroke eraser notices a fast crossing between two points', () => {
  assert.ok(G.touchesStroke(stroke([0, 0, 100, 0]), 50, -80, 50, 80, 1));
  assert.ok(!G.touchesStroke(stroke([0, 0, 100, 0]), 120, -80, 120, 80, 1));
});

test('cropping does not move the picture, even rotated and mirrored', () => {
  const image = {
    type: 'image',
    x: 50,
    y: 20,
    w: 200,
    h: 100,
    angle: 0.7,
    crop: [0, 0, 1, 1],
    flipX: -1,
    flipY: 1,
  };
  const cropped = G.applyCrop(image, [0.2, 0.1, 0.5, 0.6]);
  for (const point of [
    [0.2, 0.1],
    [0.7, 0.7],
    [0.4, 0.3],
  ]) {
    assertClose(G.pictureToWorld(image, ...point), G.pictureToWorld(cropped, ...point));
  }
  const roundTrip = G.worldToPicture(cropped, ...G.pictureToWorld(cropped, 0.33, 0.44));
  assertClose(roundTrip, [0.33, 0.44]);
  assertClose([cropped.w, cropped.h], [100, 60]);
});

test('resizing keeps the opposite corner in place', () => {
  const frame = { x: 10, y: 10, w: 100, h: 50, angle: 0.5 };
  const box = G.resizeFrame(frame, 1, 1, ...G.toWorld(frame, 90, 70), true);
  const corner = G.toWorld({ ...box, angle: 0.5 }, -box.w / 2, -box.h / 2);
  assertClose(corner, G.toWorld(frame, -50, -25));
  assert.ok(Math.abs(box.w / box.h - 2) < 1e-9);
});

test('mirroring twice leaves everything as it was', () => {
  const line = stroke([1, 2, 30, 4]);
  assert.deepEqual(G.mirror(G.mirror(line, 10), 10).points, line.points);
});

test('a lasso picks what is inside', () => {
  const polygon = [0, 0, 100, 0, 100, 100, 0, 100];
  assert.ok(G.inLasso(stroke([10, 10, 90, 90]), polygon));
  assert.ok(!G.inLasso(stroke([90, 90, 300, 300]), polygon));
});

test('only pages with something on them are exported', () => {
  const items = [stroke([10, 10, 20, 20]), stroke([10, 2300, 20, 2310])];
  assert.deepEqual(G.pagesWithContent(items, G.A4.w, G.A4.h), [
    [0, 0],
    [0, 2],
  ]);
});

test('ink stands out from the board in both themes', () => {
  const inks = ['#1b1f24', '#1d4fd7', '#d62f2f', '#ffffff', '#f4c20d', '#000000', '#000080'];
  for (const ink of inks) {
    assert.ok(luminance(inkColor(ink, true)) > 0.25, ink);
    assert.ok(luminance(inkColor(ink, false)) < 0.75, ink);
  }
  assert.equal(inkColor('#d62f2f', false), '#d62f2f');
});

test('diff rebuilds any change', () => {
  const applyOps = (items, ops) => {
    const result = [];
    let i = 0;
    for (const [op, value] of ops) {
      if (op === '+') {
        result.push(...value);
        continue;
      }
      if (op === '=') result.push(...items.slice(i, i + value));
      i += value;
    }
    assert.equal(i, items.length);
    return result;
  };
  let seed = 7;
  const random = (n) => (seed = (seed * 16807) % 2147483647) % n;
  for (let round = 0; round < 400; round++) {
    const before = Array.from({ length: random(15) }, () => ({}));
    const after = [...before];
    for (let n = random(5); n >= 0; n--) {
      const i = random(after.length + 1);
      const changes = [
        () => after.splice(i, 1),
        () => after.splice(i, 0, {}, {}),
        () => after.push(...after.splice(i, 1)),
        () => after.unshift(...after.splice(i, 1)),
      ];
      changes[random(4)]();
    }
    const rebuilt = applyOps(before, G.diff(before, after));
    assert.equal(rebuilt.length, after.length);
    rebuilt.forEach((item, i) => assert.equal(item, after[i]));
  }
});

test('moving one item to the front or to the back only sends that item', () => {
  const items = Array.from({ length: 1000 }, (_, i) => ({ i }));
  const inserted = (after) =>
    G.diff(items, after).flatMap(([op, value]) => (op === '+' ? value : []));
  assert.equal(inserted([items[999], ...items.slice(0, 999)]).length, 1);
  assert.equal(inserted([...items.slice(1), items[0]]).length, 1);
});

test('the PDF index points at every object', async () => {
  const pdf = new PdfDocument('Ñandú');
  pdf.addPage(100, 100, 0, 0, 1).stroke(stroke([0, 0, 5, 5, 10, 0]), '#ff0000');
  const text = Buffer.from(await pdf.toBytes()).toString('latin1');
  const xref = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.ok(text.startsWith('xref', xref));
  [...text.slice(xref).matchAll(/(\d{10}) 00000 n/g)].forEach((match, i) =>
    assert.ok(text.startsWith(`${i + 1} 0 obj`, Number(match[1]))),
  );
});

test('both languages have the same texts and placeholders', () => {
  const { en, es } = dictionaries;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(es).sort());
  const placeholders = (text) => (text.match(/\{\w+\}/g) || []).sort();
  for (const key of Object.keys(en)) {
    assert.deepEqual(placeholders(en[key]), placeholders(es[key]), key);
  }
});
