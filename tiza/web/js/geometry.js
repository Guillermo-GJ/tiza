// Pure geometry, free of DOM (tested with Node in tests/geometry.test.mjs).

/**
 * Board items are immutable: changing one means creating another. That makes undo a matter of
 * going back to the previous list, and lets everything derived from an item be cached.
 *
 * @typedef {{id: string, type: 'stroke', color: string, width: number, points: number[],
 *   widths?: number[], highlighter?: 1, straight?: 1}} Stroke points are [x, y, x, y, …] and widths,
 *   if it is not even, how wide it is at each point, in % of its width
 * @typedef {{id: string, type: 'image', asset: string, x: number, y: number, w: number, h: number,
 *   angle: number, crop: number[], flipX: number, flipY: number, tone?: 'light' | 'dark',
 *   locked?: 1}} Image (x, y) is the center and crop is [x, y, w, h] as fractions of the original
 *   picture. With a tone, which is the one of the original, its colors adapt to the theme
 * @typedef {{id: string, type: 'text', text: string, color: string, size: number, x: number,
 *   y: number, w: number, h: number, angle: number, locked?: 1}} Text
 * @typedef {Stroke | Image | Text} Item
 * @typedef {[number, number, number, number]} Box x0, y0, x1, y1
 */

export const A4 = { w: 794, h: 1123 }; // 210 × 297 mm at 96 dpi

export const round = (value) => Math.round(value * 100) / 100;
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * A view on the way from one to another. The zoom changes at an even pace, and it all looks like
 * zooming at one fixed point of the screen.
 */
export function viewBetween(from, to, progress) {
  const zoom = from.zoom * (to.zoom / from.zoom) ** progress;
  const change = 1 / to.zoom - 1 / from.zoom;
  const moved = Math.abs(change) < 1e-6 ? progress : (1 / zoom - 1 / from.zoom) / change;
  return { x: from.x + (to.x - from.x) * moved, y: from.y + (to.y - from.y) * moved, zoom };
}

// ------------------------------------------------------------------ boxes
const boxes = new WeakMap();

/** Bounding box of an item, line width included. @returns {Box} */
export function boxOf(item) {
  let box = boxes.get(item);
  if (!box) {
    box =
      item.type === 'stroke'
        ? boxOfPoints(item.points, item.width / 2)
        : boxOfPoints(corners(item).flat(), 0);
    boxes.set(item, box);
  }
  return box;
}

export function boxOfPoints(points, margin = 0) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i += 2) {
    if (points[i] < x0) x0 = points[i];
    if (points[i] > x1) x1 = points[i];
    if (points[i + 1] < y0) y0 = points[i + 1];
    if (points[i + 1] > y1) y1 = points[i + 1];
  }
  return [x0 - margin, y0 - margin, x1 + margin, y1 + margin];
}

/** Box around several items, or null if there are none. */
export function boxOfAll(items) {
  if (!items.length) return null;
  const all = [Infinity, Infinity, -Infinity, -Infinity];
  for (const item of items) {
    const box = boxOf(item);
    all[0] = Math.min(all[0], box[0]);
    all[1] = Math.min(all[1], box[1]);
    all[2] = Math.max(all[2], box[2]);
    all[3] = Math.max(all[3], box[3]);
  }
  return all;
}

export const overlaps = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

// ------------------------------------------------------------------ rotated frames
/** Point local to a rotated frame {x, y, angle} → board coordinates. */
export function toWorld(frame, localX, localY) {
  const cos = Math.cos(frame.angle || 0);
  const sin = Math.sin(frame.angle || 0);
  return [frame.x + localX * cos - localY * sin, frame.y + localX * sin + localY * cos];
}

export function toLocal(frame, x, y) {
  const cos = Math.cos(frame.angle || 0);
  const sin = Math.sin(frame.angle || 0);
  const dx = x - frame.x;
  const dy = y - frame.y;
  return [dx * cos + dy * sin, -dx * sin + dy * cos];
}

export function corners(frame) {
  const signs = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  return signs.map(([i, j]) => toWorld(frame, (i * frame.w) / 2, (j * frame.h) / 2));
}

// ------------------------------------------------------------------ differences between lists
/**
 * How to turn one list into another: ['=', n] keep, ['-', n] drop, ['+', […]] insert.
 * Items are immutable, so comparing references is enough.
 */
export function diff(before, after) {
  const ops = [];
  const push = (op, value) => {
    const last = ops.at(-1);
    if (last?.[0] !== op) ops.push([op, op === '+' ? [value] : value]);
    else if (op === '+') last[1].push(value);
    else last[1] += value;
  };
  let i = 0;
  let j = 0;
  while (i < before.length && j < after.length && before[i] === after[j]) {
    i++;
    j++;
  }
  if (i) push('=', i);
  const positionBefore = new Map();
  const positionAfter = new Map();
  for (let k = i; k < before.length; k++) positionBefore.set(before[k], k);
  for (let k = j; k < after.length; k++) positionAfter.set(after[k], k);
  while (i < before.length || j < after.length) {
    if (before[i] === after[j]) {
      push('=', 1);
      i++;
      j++;
      continue;
    }
    // If both items are still around, the one that travelled further is the one that moved.
    const a = i < before.length ? (positionAfter.get(before[i]) ?? Infinity) : -1;
    const b = j < after.length ? (positionBefore.get(after[j]) ?? Infinity) : -1;
    if (b < 0 || (a >= 0 && a - j >= b - i)) {
      push('-', 1);
      i++;
    } else {
      push('+', after[j]);
      j++;
    }
  }
  return ops;
}

/** Items that are in one list but not in the other. */
export function changedItems(a, b) {
  const inA = new Set(a);
  const inB = new Set(b);
  return [...a.filter((item) => !inB.has(item)), ...b.filter((item) => !inA.has(item))];
}

// ------------------------------------------------------------------ distances
function pointToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? clamp(((px - ax) * dx + (py - ay) * dy) / length, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function segmentToSegment(ax, ay, bx, by, cx, cy, dx, dy) {
  const side = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const crossing =
    side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0 &&
    side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0;
  if (crossing) return 0;
  return Math.min(
    pointToSegment(ax, ay, cx, cy, dx, dy),
    pointToSegment(bx, by, cx, cy, dx, dy),
    pointToSegment(cx, cy, ax, ay, bx, by),
    pointToSegment(dx, dy, ax, ay, bx, by),
  );
}

// ------------------------------------------------------------------ erasers
/** Does an eraser of the given radius touch the stroke on its way from A to B? */
export function touchesStroke(stroke, ax, ay, bx, by, radius) {
  const reach = radius + stroke.width / 2;
  const path = boxOfPoints([ax, ay, bx, by], radius);
  if (!overlaps(path, boxOf(stroke))) return false;
  const p = stroke.points;
  if (p.length === 2) return pointToSegment(p[0], p[1], ax, ay, bx, by) <= reach;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const distance = segmentToSegment(ax, ay, bx, by, p[i], p[i + 1], p[i + 2], p[i + 3]);
    if (distance <= reach) return true;
  }
  return false;
}

/**
 * Part of a segment inside the eraser, as [t1, t2] with 0 ≤ t1 < t2 ≤ 1, or null.
 * The eraser is centered at the origin.
 */
const insideEraser = {
  circle(x, y, dx, dy, radius) {
    const a = dx * dx + dy * dy;
    const c = x * x + y * y - radius * radius;
    if (!a) return c < 0 ? [0, 1] : null;
    const b = x * dx + y * dy;
    const discriminant = b * b - a * c;
    if (discriminant <= 0) return null;
    const root = Math.sqrt(discriminant);
    return clipInterval((-b - root) / a, (-b + root) / a);
  },
  square(x, y, dx, dy, radius) {
    let from = 0;
    let to = 1;
    for (const [start, delta] of [
      [x, dx],
      [y, dy],
    ]) {
      if (!delta) {
        if (Math.abs(start) >= radius) return null;
        continue;
      }
      const enter = (-radius * Math.sign(delta) - start) / delta;
      const leave = (radius * Math.sign(delta) - start) / delta;
      from = Math.max(from, enter);
      to = Math.min(to, leave);
    }
    return clipInterval(from, to);
  },
};

function clipInterval(from, to) {
  const interval = [Math.max(0, from), Math.min(1, to)];
  return interval[0] < interval[1] ? interval : null;
}

/**
 * Remove the part of a stroke that is under the eraser.
 * @param {'circle' | 'square'} shape
 * @returns {{points: number[], widths?: number[]}[] | null} the remaining pieces, or null if it was
 *   not touched
 */
export function eraseUnder(stroke, cx, cy, radius, shape = 'circle') {
  const reach = radius + stroke.width / 2;
  if (!overlaps([cx - reach, cy - reach, cx + reach, cy + reach], boxOf(stroke))) return null;
  const { points: p, widths } = stroke;
  const inside = insideEraser[shape];
  const pointAt = (i) => ({ points: [p[i], p[i + 1]], widths: widths && [widths[i / 2]] });
  const extend = (piece, width, ...point) => {
    piece.points.push(...point);
    piece.widths?.push(width);
  };
  if (p.length === 2) return inside(p[0] - cx, p[1] - cy, 0, 0, reach) ? [] : null;

  const pieces = [];
  let current = pointAt(0);
  let touched = false;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const [x, y] = [p[i], p[i + 1]];
    const [dx, dy] = [p[i + 2] - x, p[i + 3] - y];
    const interval = inside(x - cx, y - cy, dx, dy, reach);
    if (!interval) {
      current ??= pointAt(i);
      extend(current, widths?.[i / 2 + 1], p[i + 2], p[i + 3]);
      continue;
    }
    touched = true;
    const [from, to] = interval;
    const at = (t) => [round(x + t * dx), round(y + t * dy)];
    if (from > 0) {
      current ??= pointAt(i);
      extend(current, widths?.[i / 2], ...at(from));
    }
    if (current) pieces.push(current);
    current = null;
    if (to < 1) {
      const width = widths?.[i / 2 + 1];
      current = { points: at(to), widths: widths && [width] };
      extend(current, width, p[i + 2], p[i + 3]);
    }
  }
  if (!touched) return null;
  if (current) pieces.push(current);
  const crumb = Math.max(0.5, stroke.width * 0.25);
  return pieces
    .filter(({ points }) => pathLength(points) > crumb)
    .map(({ points, widths }) => (widths ? { points, widths } : { points }));
}

function pathLength(points) {
  let length = 0;
  for (let i = 0; i + 3 < points.length; i += 2) {
    length += Math.hypot(points[i + 2] - points[i], points[i + 3] - points[i + 1]);
  }
  return length;
}

// ------------------------------------------------------------------ drawing
/** Describe a stroke through moveTo/lineTo/quadraticCurveTo: works for Path2D, PDF and SVG. */
export function tracePath(stroke, sink) {
  const p = stroke.points;
  const n = p.length;
  sink.moveTo(p[0], p[1]);
  if (n === 2) return sink.lineTo(p[0] + 0.01, p[1]); // a dot
  if (stroke.straight || n === 4) {
    for (let i = 2; i < n; i += 2) sink.lineTo(p[i], p[i + 1]);
    return;
  }
  for (let i = 2; i < n - 2; i += 2) {
    const [x, y] = [p[i], p[i + 1]];
    sink.quadraticCurveTo(x, y, (x + p[i + 2]) / 2, (y + p[i + 3]) / 2);
  }
  sink.lineTo(p[n - 2], p[n - 1]);
}

const CIRCLE_STEPS = 8;
const TURN = Math.cos(Math.PI / 6); // sharper turns than this get a round joint

/**
 * Describe the outline of a stroke with `widths`, to be filled with the nonzero rule. Both sides
 * are smooth curves like the one of tracePath, joined by round ends.
 */
export function traceOutline({ points: p, widths, width }, sink) {
  const n = p.length / 2;
  const radius = (i) => (width * widths[i]) / 200;
  const directions = [];
  for (let i = 0; i < n; i++) {
    const [a, b] = [Math.max(0, i - 1) * 2, Math.min(n - 1, i + 1) * 2];
    const [dx, dy] = [p[b] - p[a], p[b + 1] - p[a + 1]];
    const length = Math.hypot(dx, dy);
    directions.push(length ? [dx / length, dy / length] : (directions[i - 1] ?? [1, 0]));
  }
  // Point at one side of the stroke: 1 is the left, looking forwards, and -1 the right.
  const at = (i, side) => {
    const [dx, dy] = directions[i];
    const offset = radius(i) * side;
    return [p[2 * i] + dy * offset, p[2 * i + 1] - dx * offset];
  };
  /** Arc of whole steps, clockwise on screen, from an angle. */
  const arc = (x, y, r, from, steps) => {
    const step = (2 * Math.PI) / CIRCLE_STEPS;
    const outer = r / Math.cos(step / 2);
    for (let k = 1; k <= steps; k++) {
      const [middle, end] = [from + (k - 0.5) * step, from + k * step];
      sink.quadraticCurveTo(
        x + outer * Math.cos(middle),
        y + outer * Math.sin(middle),
        x + r * Math.cos(end),
        y + r * Math.sin(end),
      );
    }
  };
  /** One side, from the point `i` to the other end of the stroke. */
  const traceSide = (i, side) => {
    for (i += side; i > 0 && i < n - 1; i += side) {
      const [x, y] = at(i, side);
      const [nextX, nextY] = at(i + side, side);
      sink.quadraticCurveTo(x, y, (x + nextX) / 2, (y + nextY) / 2);
    }
    sink.lineTo(...at(i, side));
    const [dx, dy] = directions[i];
    const from = Math.atan2(-dx * side, dy * side);
    arc(p[2 * i], p[2 * i + 1], radius(i), from, CIRCLE_STEPS / 2);
  };
  sink.moveTo(...at(0, 1));
  traceSide(0, 1);
  traceSide(n - 1, -1);
  sink.closePath();

  // The sides pinch the stroke where it turns sharply.
  for (let i = 1; i < n - 1; i++) {
    const [x, y] = [p[2 * i], p[2 * i + 1]];
    const [ax, ay, bx, by] = [
      x - p[2 * i - 2],
      y - p[2 * i - 1],
      p[2 * i + 2] - x,
      p[2 * i + 3] - y,
    ];
    if (ax * bx + ay * by >= TURN * Math.hypot(ax, ay) * Math.hypot(bx, by)) continue;
    // Where the curve goes by, which is not the point itself.
    const [cx, cy] = [x + (bx - ax) / 8, y + (by - ay) / 8];
    sink.moveTo(cx + radius(i), cy);
    arc(cx, cy, radius(i), 0, CIRCLE_STEPS);
    sink.closePath();
  }
}

/**
 * Points of a shape drawn from A to B.
 * @param {'line' | 'arrow' | 'rectangle' | 'ellipse'} kind
 * @param {boolean} regular square, circle, or angle in steps of 15°
 */
export function shapePoints(kind, ax, ay, bx, by, width, regular) {
  let dx = bx - ax;
  let dy = by - ay;
  const isLine = kind === 'line' || kind === 'arrow';
  if (regular && isLine) {
    const step = Math.PI / 12;
    const angle = Math.round(Math.atan2(dy, dx) / step) * step;
    const length = Math.hypot(dx, dy);
    [dx, dy] = [length * Math.cos(angle), length * Math.sin(angle)];
  } else if (regular) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    [dx, dy] = [side * (dx < 0 ? -1 : 1), side * (dy < 0 ? -1 : 1)];
  }
  [bx, by] = [ax + dx, ay + dy];

  let points;
  if (kind === 'line') {
    points = [ax, ay, bx, by];
  } else if (kind === 'arrow') {
    const angle = Math.atan2(dy, dx);
    const head = Math.min(10 + width * 3, Math.hypot(dx, dy) * 0.5);
    const barb = (turn) => [bx - head * Math.cos(angle + turn), by - head * Math.sin(angle + turn)];
    points = [ax, ay, bx, by, ...barb(0.45), bx, by, ...barb(-0.45)];
  } else if (kind === 'rectangle') {
    points = [ax, ay, bx, ay, bx, by, ax, by, ax, ay];
  } else {
    points = [];
    const SEGMENTS = 72;
    for (let i = 0; i <= SEGMENTS; i++) {
      const angle = (i / SEGMENTS) * 2 * Math.PI;
      points.push(ax + (dx / 2) * (1 + Math.cos(angle)), ay + (dy / 2) * (1 + Math.sin(angle)));
    }
  }
  return points.map(round);
}

// ------------------------------------------------------------------ selecting
export function inPolygon(polygon, x, y) {
  let inside = false;
  for (let i = 0, j = polygon.length - 2; i < polygon.length; j = i, i += 2) {
    const [xi, yi, xj, yj] = [polygon[i], polygon[i + 1], polygon[j], polygon[j + 1]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Is the item inside the lasso? A stroke is if more than half of it is. */
export function inLasso(item, polygon) {
  if (item.type !== 'stroke') return inPolygon(polygon, item.x, item.y);
  const p = item.points;
  let inside = 0;
  let total = 0;
  const check = (x, y) => {
    total++;
    if (inPolygon(polygon, x, y)) inside++;
  };
  for (let i = 0; i < p.length; i += 2) {
    check(p[i], p[i + 1]);
    // Midpoints count too: a straight line only has two points.
    if (i + 3 < p.length) check((p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
  }
  return inside > total / 2;
}

export function hitsPoint(item, x, y, margin) {
  if (item.type === 'stroke') return touchesStroke(item, x, y, x, y, margin);
  const [localX, localY] = toLocal(item, x, y);
  return Math.abs(localX) <= item.w / 2 + margin && Math.abs(localY) <= item.h / 2 + margin;
}

// ------------------------------------------------------------------ transforming
const mapPoints = (points, fx, fy) =>
  points.map((value, i) => round(i % 2 ? fy(value) : fx(value)));

export function move(item, dx, dy) {
  if (item.type !== 'stroke') return { ...item, x: item.x + dx, y: item.y + dy };
  const points = mapPoints(
    item.points,
    (x) => x + dx,
    (y) => y + dy,
  );
  return { ...item, points };
}

export function rotate(item, cx, cy, angle) {
  const frame = { x: cx, y: cy, angle };
  if (item.type !== 'stroke') {
    const [x, y] = toWorld(frame, item.x - cx, item.y - cy);
    return { ...item, x, y, angle: (item.angle || 0) + angle };
  }
  const points = [];
  for (let i = 0; i < item.points.length; i += 2) {
    points.push(...toWorld(frame, item.points[i] - cx, item.points[i + 1] - cy).map(round));
  }
  return { ...item, points };
}

/** Scale around (cx, cy). For rotated pictures and texts, sx and sy have to be equal. */
export function scale(item, cx, cy, sx, sy) {
  const scaleX = (x) => cx + (x - cx) * sx;
  const scaleY = (y) => cy + (y - cy) * sy;
  if (item.type === 'stroke') {
    const width = Math.max(0.1, round(item.width * Math.sqrt(sx * sy)));
    return { ...item, width, points: mapPoints(item.points, scaleX, scaleY) };
  }
  const scaled = { ...item, x: scaleX(item.x), y: scaleY(item.y), w: item.w * sx, h: item.h * sy };
  if (item.type === 'text') scaled.size = item.size * sx;
  return scaled;
}

/** Mirror horizontally around x = cx. Text moves, but is never written backwards. */
export function mirror(item, cx) {
  const flip = (x) => 2 * cx - x;
  if (item.type === 'stroke') {
    return { ...item, points: mapPoints(item.points, flip, (y) => y) };
  }
  const mirrored = { ...item, x: flip(item.x) };
  if (item.type === 'image') {
    mirrored.angle = -(item.angle || 0);
    mirrored.flipX = -(item.flipX || 1);
  }
  return mirrored;
}

/** Resize a frame by dragging the handle (hx, hy ∈ {-1, 0, 1}) to (px, py). */
export function resizeFrame(frame, hx, hy, px, py, proportional, min = 8) {
  const [localX, localY] = toLocal(frame, px, py);
  let w = hx ? Math.max(min, hx * localX + frame.w / 2) : frame.w;
  let h = hy ? Math.max(min, hy * localY + frame.h / 2) : frame.h;
  if (proportional && hx && hy) {
    const factor = Math.max(w / frame.w, h / frame.h);
    [w, h] = [frame.w * factor, frame.h * factor];
  }
  const [x, y] = toWorld(frame, (hx * (w - frame.w)) / 2, (hy * (h - frame.h)) / 2);
  return { x, y, w, h };
}

// ------------------------------------------------------------------ cropping
/** Position in the original picture (0..1) → board coordinates. */
export function pictureToWorld(image, fx, fy) {
  const [cx, cy, cw, ch] = image.crop;
  const localX = ((fx - cx) / cw - 0.5) * image.w * (image.flipX || 1);
  const localY = ((fy - cy) / ch - 0.5) * image.h * (image.flipY || 1);
  return toWorld(image, localX, localY);
}

export function worldToPicture(image, x, y) {
  const [cx, cy, cw, ch] = image.crop;
  const [localX, localY] = toLocal(image, x, y);
  return [
    cx + ((localX * (image.flipX || 1)) / image.w + 0.5) * cw,
    cy + ((localY * (image.flipY || 1)) / image.h + 0.5) * ch,
  ];
}

/** Apply a new crop without the picture moving or changing scale. */
export function applyCrop(image, crop) {
  const [x, y] = pictureToWorld(image, crop[0] + crop[2] / 2, crop[1] + crop[3] / 2);
  const w = (image.w * crop[2]) / image.crop[2];
  const h = (image.h * crop[3]) / image.crop[3];
  return { ...image, x, y, w, h, crop };
}

// ------------------------------------------------------------------ pages
/** Pages of w × h (a grid starting at 0, 0) that have something, in reading order. */
export function pagesWithContent(items, w, h) {
  const pages = new Set();
  const addPoint = (x, y) => pages.add(`${Math.floor(x / w)},${Math.floor(y / h)}`);
  const addBox = ([x0, y0, x1, y1]) => {
    for (let row = Math.floor(y0 / h); row <= Math.floor(y1 / h); row++) {
      for (let column = Math.floor(x0 / w); column <= Math.floor(x1 / w); column++) {
        pages.add(`${column},${row}`);
      }
    }
  };
  for (const item of items) {
    const p = item.points;
    if (item.type !== 'stroke' || p.length === 2) {
      addBox(boxOf(item));
      continue;
    }
    // Along the stroke, not by its box: a diagonal must not create blank pages.
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [dx, dy] = [p[i + 2] - p[i], p[i + 3] - p[i + 1]];
      const steps = Math.ceil(Math.hypot(dx, dy) / 100) || 1;
      for (let k = 0; k <= steps; k++) {
        addPoint(p[i] + (dx * k) / steps, p[i + 1] + (dy * k) / steps);
      }
    }
  }
  return [...pages]
    .map((key) => key.split(',').map(Number))
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}
