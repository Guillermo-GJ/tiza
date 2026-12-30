// What the pointer does while it is held down. A gesture is an object with:
//   move(point, event)  for every point, in board coordinates
//   flush()             optional, once per event, after all its points
//   draw(ctx)           optional, paints on the live layer
//   end(point, event)   optional, when the pointer is released
//   cancel()            optional, leaves everything as it was
import {
  boxOf,
  boxOfPoints,
  eraseUnder,
  overlaps,
  round,
  shapePoints,
  touchesStroke,
} from '../geometry.js';
import { drawItem } from '../render.js';
import { createSmoother } from '../smoothing.js';
import { newId } from './ids.js';

const SMOOTHING = 0.6; // 1 follows the pointer exactly; less removes the tremor of the hand
const REACH = 18; // px of the stroke that count to improve each of its points

function newStroke({ color, width, highlighter }, points, extra) {
  const stroke = { id: newId(), type: 'stroke', color, width, points, ...extra };
  if (highlighter) stroke.highlighter = 1;
  return stroke;
}

/** Follows the pointer closely: it only removes the noise. */
function plainInk(start) {
  const points = start.map(round);
  let [smoothX, smoothY] = start;
  const add = (x, y, minDistance) => {
    const distance = Math.hypot(x - points.at(-2), y - points.at(-1));
    if (distance >= minDistance) points.push(round(x), round(y));
  };
  return {
    points: () => points,
    move(x, y, pixel) {
      smoothX += (x - smoothX) * SMOOTHING;
      smoothY += (y - smoothY) * SMOOTHING;
      add(smoothX, smoothY, 0.8 * pixel);
    },
    end: (x, y, pixel) => add(x, y, 0.3 * pixel),
  };
}

/** Corrects the handwriting on the way. */
function improvedInk(start, pixel) {
  const smoother = createSmoother(REACH * pixel);
  let last = start;
  const add = (x, y, minDistance) => {
    if (Math.hypot(x - last[0], y - last[1]) < minDistance) return;
    last = [x, y];
    smoother.add(x, y);
  };
  smoother.add(...start);
  return {
    points: () => smoother.points.map(round),
    move: (x, y) => add(x, y, 0.8 * pixel),
    end: (x, y) => add(x, y, 0.3 * pixel),
  };
}

export function penGesture(editor, start) {
  const { canvas } = editor;
  const pixel = 1 / canvas.view.zoom;
  const ink = editor.settings.improveWriting ? improvedInk(start, pixel) : plainInk(start);
  const stroke = newStroke(editor.pen, ink.points());
  return {
    move: ([x, y]) => ink.move(x, y, pixel),
    // A copy, because the cached path of an item assumes that it never changes.
    draw: (ctx) => drawItem(ctx, { ...stroke, points: ink.points() }, { dark: editor.isDark }),
    end([x, y]) {
      ink.end(x, y, pixel);
      stroke.points = ink.points();
      const before = editor.items;
      editor.items = [...before, stroke];
      canvas.drawOnTop(stroke);
      editor.recordChange(before);
    },
  };
}

export function shapeGesture(editor, start) {
  const { pen, shape } = editor;
  let end = start;
  let stroke = null;
  return {
    move(point, event) {
      end = point;
      const points = shapePoints(shape, ...start, ...point, pen.width, event.shiftKey);
      stroke = newStroke(pen, points, { straight: 1 });
    },
    draw(ctx) {
      if (stroke) drawItem(ctx, stroke, { dark: editor.isDark });
    },
    end() {
      const size = Math.hypot(end[0] - start[0], end[1] - start[1]) * editor.canvas.view.zoom;
      if (stroke && size > 4) editor.commit([...editor.items, stroke]);
    },
  };
}

export function eraserGesture(editor, start, tool) {
  const before = editor.items;
  const { canvas } = editor;
  const shape = editor.eraserShape(tool);
  let path = [start];

  /** What is left of some strokes after the eraser goes from A to B. */
  function erase(strokes, a, b, radius) {
    if (tool === 'strokeEraser') {
      return strokes.filter((stroke) => !touchesStroke(stroke, ...a, ...b, radius));
    }
    const distance = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(distance / (radius / 2)));
    for (let k = 1; k <= steps; k++) {
      const x = a[0] + ((b[0] - a[0]) * k) / steps;
      const y = a[1] + ((b[1] - a[1]) * k) / steps;
      strokes = strokes.flatMap((stroke) => {
        const pieces = eraseUnder(stroke, x, y, radius, shape);
        return pieces ? pieces.map((points) => ({ ...stroke, id: newId(), points })) : [stroke];
      });
    }
    return strokes;
  }

  // Runs once per pointer event and only looks closely at the strokes it goes over.
  function flush() {
    const radius = editor.eraserRadius;
    const area = boxOfPoints(path.flat(), radius);
    const legs = path.length > 1 ? path.slice(1).map((b, i) => [path[i], b]) : [[path[0], path[0]]];
    path = [path.at(-1)];
    const remains = new Map();
    for (const item of editor.items) {
      if (item.type !== 'stroke' || !overlaps(boxOf(item), area)) continue;
      let pieces = [item];
      for (const [a, b] of legs) pieces = erase(pieces, a, b, radius);
      if (pieces.length !== 1 || pieces[0] !== item) remains.set(item, pieces);
    }
    if (!remains.size) return;
    editor.items = editor.items.flatMap((item) => remains.get(item) || [item]);
    for (const item of remains.keys()) canvas.invalidateBox(boxOf(item));
  }

  flush();
  return {
    eraser: tool,
    move: (point) => path.push(point),
    flush,
    end() {
      if (editor.items !== before) editor.recordChange(before);
    },
    cancel() {
      const erased = editor.items;
      editor.items = before;
      canvas.invalidateDiff(erased, before);
    },
  };
}

export function panGesture(editor, event) {
  const { canvas } = editor;
  const { x, y, zoom } = canvas.view;
  const [startX, startY] = [event.clientX, event.clientY];
  return {
    isPan: true,
    move: (_, e) =>
      canvas.setView(x - (e.clientX - startX) / zoom, y - (e.clientY - startY) / zoom, zoom),
  };
}

/** The text box opens on release: before that, the click would take the focus away from it. */
export function textGesture(editor) {
  return { move() {}, end: (point) => editor.text.open(null, point) };
}
