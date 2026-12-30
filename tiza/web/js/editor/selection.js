// Selecting items, and moving, rotating, stretching and cropping them.
import { inkColor } from '../color.js';
import {
  applyCrop,
  boxOfAll,
  clamp,
  corners,
  hitsPoint,
  inLasso,
  mirror,
  move,
  pictureToWorld,
  resizeFrame,
  rotate,
  scale,
  toLocal,
  toWorld,
  worldToPicture,
} from '../geometry.js';
import { t } from '../i18n.js';
import { ICONS } from '../icons.js';
import { PAPER_COLOR, drawItem, pictureTone } from '../render.js';
import { closePopover, h, iconButton, popover, reducedMotion } from '../ui.js';
import { newId } from './ids.js';
import { PALETTE } from './pens.js';

const HANDLE_REACH = 13; // px
const TURN = 260; // ms
const MAX_TURNING = 300; // items; with more, they turn at once
const BAR_REACH = 80; // px
const MIN_CROP = 0.02;
const WHOLE = [0, 0, 1, 1]; // the crop that leaves everything
const CROP_ARM = 24; // px
const CROP_FADE = 220; // ms
const DUPLICATE_OFFSET = 24;

const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];
const SIDES = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
const RESIZE_CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];

export class Selection {
  #ids = new Set();
  #cache = {};
  #barKey = '';
  #turn = null; // { x, y, angle, start }: the selection is on its way to where it already is
  #steady = null; // { ids, view, kind } for which the bar stays where it is

  constructor(editor) {
    this.editor = editor;
    /** While cropping: { image, crop, start }. The image only changes when the crop is applied. */
    this.crop = null;
    this.bar = h('div', {
      class: 'panel selection-bar',
      role: 'toolbar',
      'aria-label': t('selection.toolbar'),
      hidden: true,
    });
    // Pressing a button twice should not need chasing it, even if the selection changes its shape.
    editor.listen(this.bar, 'click', () => {
      this.#steady = { ids: this.#ids, view: editor.canvas.view, kind: this.#kind };
    });
    editor.listen(editor.canvas.live, 'pointermove', (e) => this.#releaseBar(e));
  }

  // ---------------------------------------------------------------- contents
  get size() {
    return this.#ids.size;
  }

  get items() {
    const { items } = this.editor;
    if (this.#cache.items !== items || this.#cache.ids !== this.#ids) {
      const selected = items.filter((item) => this.#ids.has(item.id));
      this.#cache = { items, ids: this.#ids, selected };
    }
    return this.#cache.selected;
  }

  get isLocked() {
    return this.size > 0 && this.items.every((item) => item.locked);
  }

  set(items) {
    this.#endTurn();
    this.#ids = new Set(items.map((item) => item.id));
    this.editor.canvas.requestLivePaint();
  }

  clear() {
    this.set([]);
  }

  selectAll() {
    this.editor.use('select');
    this.set(this.editor.items.filter((item) => !item.locked));
  }

  /** After an undo, some of the selected items may be gone. */
  forgetMissing() {
    this.set(this.items);
  }

  #replace(change) {
    this.editor.commit(
      this.editor.items.map((item) => (this.#ids.has(item.id) ? change(item) : item)),
    );
  }

  // ---------------------------------------------------------------- frame and handles
  get #zoom() {
    return this.editor.canvas.view.zoom;
  }

  /** Frame around the items. A single picture or text keeps its own rotation. */
  #frame(items = this.items) {
    if (items.length === 1 && items[0].type !== 'stroke') {
      const { x, y, w, h: height, angle } = items[0];
      return { x, y, w, h: height, angle: angle || 0 };
    }
    const [x0, y0, x1, y1] = boxOfAll(items);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, angle: 0 };
  }

  #handles(frame) {
    const { items } = this;
    const stretchable =
      items.every((item) => item.type === 'stroke') ||
      (items.length === 1 && items[0].type === 'image');
    // Handles in the middle of a side need room for themselves.
    const sides = SIDES.filter(([i]) => (i ? frame.h : frame.w) * this.#zoom > 44);
    const handles = [...CORNERS, ...(stretchable ? sides : [])].map(([i, j]) => ({
      i,
      j,
      point: toWorld(frame, (i * frame.w) / 2, (j * frame.h) / 2),
    }));
    const above = -frame.h / 2 - 26 / this.#zoom;
    return [...handles, { isRotation: true, point: toWorld(frame, 0, above) }];
  }

  #isNear([x, y], [px, py], reach = HANDLE_REACH) {
    return Math.hypot(x - px, y - py) * this.#zoom <= reach;
  }

  #handleAt(point) {
    if (!this.size || this.isLocked) return null;
    return this.#handles(this.#frame()).find((handle) => this.#isNear(handle.point, point));
  }

  #isInside(point) {
    if (!this.size) return false;
    const frame = this.#frame();
    const [x, y] = toLocal(frame, ...point);
    const margin = 6 / this.#zoom;
    return Math.abs(x) <= frame.w / 2 + margin && Math.abs(y) <= frame.h / 2 + margin;
  }

  itemAt(point) {
    return this.editor.items.findLast((item) => hitsPoint(item, ...point, 6 / this.#zoom));
  }

  cursorAt(point) {
    const forHandle = ({ i, j, isRotation }, angle) => {
      if (isRotation) return 'grab';
      const eighths = Math.round((Math.atan2(j, i) + angle) / (Math.PI / 4));
      return RESIZE_CURSORS[((eighths % 4) + 4) % 4];
    };
    if (this.crop) {
      const handle = this.#cropHandleAt(point);
      if (handle) return forHandle(handle, this.crop.image.angle || 0);
      return this.#isInCrop(point) ? 'move' : 'default';
    }
    const handle = this.#handleAt(point);
    if (handle) return forHandle(handle, this.#frame().angle);
    return this.#isInside(point) && !this.isLocked ? 'move' : 'default';
  }

  // ---------------------------------------------------------------- gestures
  gestureAt(point, event) {
    this.#endTurn();
    if (this.crop) return this.#cropGesture(point);
    const handle = this.#handleAt(point);
    if (handle?.isRotation) return this.#rotateGesture(point);
    if (handle) return this.#resizeGesture(point, handle);
    if (this.#isInside(point) && !event.shiftKey && !this.isLocked) return this.#moveGesture(point);
    return this.#lassoGesture(point, event);
  }

  // Dragging over something that is not selected draws a lasso: that is how what is written on
  // top of a picture can be picked without moving the picture.
  #lassoGesture(start, event) {
    const previous = event.shiftKey ? this.items : [];
    const polygon = [...start];
    let dragging = false;
    if (!event.shiftKey) this.clear();
    return {
      move: (point) => {
        dragging ||= !this.#isNear(point, start, 5);
        if (dragging) polygon.push(...point);
      },
      draw: (ctx) => {
        if (!dragging) return;
        const { isDark } = this.editor;
        ctx.beginPath();
        for (let i = 0; i < polygon.length; i += 2) ctx.lineTo(polygon[i], polygon[i + 1]);
        ctx.closePath();
        ctx.fillStyle = isDark ? 'rgba(255, 209, 92, .1)' : 'rgba(204, 67, 40, .08)';
        ctx.fill();
        ctx.strokeStyle = this.#accent;
        ctx.lineWidth = 1.5 / this.#zoom;
        ctx.setLineDash([6 / this.#zoom, 4 / this.#zoom]);
        ctx.stroke();
        ctx.setLineDash([]);
      },
      end: () => {
        if (dragging) {
          const caught = this.editor.items.filter((i) => !i.locked && inLasso(i, polygon));
          return this.set([...previous, ...caught]);
        }
        const item = this.itemAt(start);
        if (!item) return this.set(previous);
        const others = previous.filter((other) => other !== item);
        this.set(others.length < previous.length ? others : [...previous, item]);
      },
    };
  }

  /**
   * Gesture that transforms the selection. `compute(point, event)` returns { apply, preview }:
   * `apply` turns each item into its final version; `preview`, if any, does the same by changing
   * the matrix of the canvas. With it, points are only computed once, on release, so dragging ten
   * strokes costs the same as dragging ten thousand.
   */
  #transformGesture(compute) {
    const { editor } = this;
    const { items } = this;
    let current = null;
    return {
      move: (point, event) => {
        if (!current) editor.canvas.hide(new Set(this.#ids));
        current = compute(point, event);
      },
      draw: (ctx) => {
        if (!current) return;
        const { apply, preview } = current;
        const onLoad = () => editor.canvas.requestLivePaint();
        const options = { dark: editor.isDark, zoom: this.#zoom, onLoad };
        ctx.save();
        preview?.(ctx);
        for (const item of items) drawItem(ctx, preview ? item : apply(item), options);
        ctx.restore();
      },
      /** Frame to show meanwhile; a group in motion does without it. */
      frame: () => (current && items.length === 1 ? this.#frame([current.apply(items[0])]) : null),
      end: () => {
        if (!current) return;
        editor.canvas.hide(new Set());
        this.#replace(current.apply);
      },
      cancel: () => editor.canvas.hide(new Set()),
    };
  }

  #moveGesture(start) {
    const gesture = this.#transformGesture(([x, y], event) => {
      let dx = x - start[0];
      let dy = y - start[1];
      if (event.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      return { apply: (item) => move(item, dx, dy), preview: (ctx) => ctx.translate(dx, dy) };
    });
    let dragging = false;
    return {
      ...gesture,
      move: (point, event) => {
        dragging ||= !this.#isNear(point, start, 3);
        if (dragging) gesture.move(point, event);
      },
      end: () => {
        if (dragging) return gesture.end();
        const item = this.itemAt(start);
        if (item && this.size > 1) this.set([item]);
      },
    };
  }

  #rotateGesture(start) {
    const frame = this.#frame();
    const angleTo = ([x, y]) => Math.atan2(y - frame.y, x - frame.x);
    const startAngle = angleTo(start);
    return this.#transformGesture((point, event) => {
      let angle = angleTo(point) - startAngle;
      const step = event.shiftKey ? Math.PI / 12 : Math.PI / 2;
      const snapped = Math.round((frame.angle + angle) / step) * step;
      // Right angles are sticky; with Shift it goes in steps of 15°.
      if (event.shiftKey || Math.abs(frame.angle + angle - snapped) < 0.05) {
        angle = snapped - frame.angle;
      }
      return {
        apply: (item) => rotate(item, frame.x, frame.y, angle),
        preview: (ctx) => {
          ctx.translate(frame.x, frame.y);
          ctx.rotate(angle);
          ctx.translate(-frame.x, -frame.y);
        },
      };
    });
  }

  #resizeGesture(start, { i, j, point: handlePoint }) {
    const frame = this.#frame();
    const [first, ...rest] = this.items;
    const only = rest.length ? null : first.type;
    const offset = [handlePoint[0] - start[0], handlePoint[1] - start[1]];
    // The opposite corner or side stays in place.
    const anchorX = frame.x - (i * frame.w) / 2;
    const anchorY = frame.y - (j * frame.h) / 2;
    return this.#transformGesture(([x, y], event) => {
      const proportional = !(event.shiftKey && only === 'image');
      const target = [x + offset[0], y + offset[1]];
      const box = resizeFrame(frame, i, j, ...target, proportional, 8 / this.#zoom);
      if (only === 'image') return { apply: (item) => ({ ...item, ...box }) };
      const sx = frame.w ? box.w / frame.w : 1;
      const sy = frame.h ? box.h / frame.h : 1;
      if (only === 'text') {
        return { apply: (item) => ({ ...item, ...box, size: item.size * sx }) };
      }
      return {
        apply: (item) => scale(item, anchorX, anchorY, sx, sy),
        preview: (ctx) => {
          ctx.translate(anchorX, anchorY);
          ctx.scale(sx, sy);
          ctx.translate(-anchorX, -anchorY);
        },
      };
    });
  }

  // ---------------------------------------------------------------- cropping
  startCrop() {
    this.#endTurn();
    const [image] = this.items;
    this.crop = { image, crop: [...image.crop], start: performance.now() };
    this.editor.canvas.hide(new Set([image.id]));
  }

  endCrop(apply) {
    const { image, crop } = this.crop;
    const changed = crop.some((value, i) => Math.abs(value - image.crop[i]) > 1e-4);
    this.crop = null;
    this.editor.canvas.hide(new Set());
    if (apply && changed) this.#replace((item) => applyCrop(item, crop));
    this.editor.canvas.requestPaint();
  }

  // px, py are the side in the picture; i, j, on screen. They differ if it is mirrored.
  #cropHandles() {
    const { image, crop } = this.crop;
    return [...CORNERS, ...SIDES].map(([px, py]) => ({
      px,
      py,
      i: px * (image.flipX || 1),
      j: py * (image.flipY || 1),
      point: pictureToWorld(
        image,
        crop[0] + (crop[2] * (px + 1)) / 2,
        crop[1] + (crop[3] * (py + 1)) / 2,
      ),
    }));
  }

  #cropHandleAt(point) {
    const handles = this.#cropHandles();
    const near = handles.find((h) => this.#isNear(h.point, point, HANDLE_REACH + 3));
    if (near) return near;
    // A side can be dragged from any of its points.
    const { image, crop } = this.crop;
    const frame = applyCrop(image, crop);
    const [x, y] = toLocal(frame, ...point);
    const reach = HANDLE_REACH / this.#zoom;
    const [offX, offY] = [Math.abs(x) - frame.w / 2, Math.abs(y) - frame.h / 2];
    if (offX > reach || offY > reach || (offX < -reach && offY < -reach)) return null;
    const side = offX > offY ? [Math.sign(x), 0] : [0, Math.sign(y)];
    return handles.find(({ i, j }) => i === side[0] && j === side[1]);
  }

  /** Whether a point is on what is left of the picture; `whole`, on any part of it. */
  #isInCrop(point, { whole = false } = {}) {
    const { image, crop } = this.crop;
    const frame = applyCrop(image, whole ? WHOLE : crop);
    const [x, y] = toLocal(frame, ...point);
    return Math.abs(x) <= frame.w / 2 && Math.abs(y) <= frame.h / 2;
  }

  #cropGesture(start) {
    const { image, crop: initial } = this.crop;
    const handle = this.#cropHandleAt(start);
    if (!handle && !this.#isInCrop(start, { whole: true })) {
      return { move() {}, end: () => this.endCrop(true) }; // like pressing Enter
    }
    const from = worldToPicture(image, ...start);
    return {
      move: (point) => {
        const to = worldToPicture(image, ...point);
        const crop = [...initial];
        for (const axis of [0, 1]) {
          const delta = to[axis] - from[axis];
          const begin = initial[axis];
          const length = initial[axis + 2];
          const side = handle && [handle.px, handle.py][axis];
          if (!handle) {
            crop[axis] = clamp(begin + delta, 0, 1 - length);
          } else if (side < 0) {
            crop[axis] = clamp(begin + delta, 0, begin + length - MIN_CROP);
            crop[axis + 2] = begin + length - crop[axis];
          } else if (side > 0) {
            crop[axis + 2] = clamp(length + delta, MIN_CROP, 1 - begin);
          }
        }
        this.crop.crop = crop;
      },
    };
  }

  // ---------------------------------------------------------------- drawing
  get #accent() {
    return this.editor.isDark ? '#ffd15c' : '#cc4328';
  }

  draw(ctx) {
    if (this.#turn) this.#drawTurn(ctx);
    else if (this.crop) this.#drawCrop(ctx);
    else if (this.size) this.#drawFrame(ctx);
  }

  #outline(ctx, points) {
    ctx.beginPath();
    for (const point of points) ctx.lineTo(...point);
    ctx.closePath();
    ctx.stroke();
  }

  #drawHandle(ctx, [x, y]) {
    const side = 9 / this.#zoom;
    ctx.fillStyle = PAPER_COLOR[this.editor.isDark ? 'dark' : 'light'];
    ctx.lineWidth = 1.8 / this.#zoom;
    ctx.beginPath();
    ctx.roundRect(x - side / 2, y - side / 2, side, side, side / 4);
    ctx.fill();
    ctx.stroke();
  }

  #drawFrame(ctx) {
    const { gesture, canvas } = this.editor;
    const transforming = gesture?.frame && canvas.hidden.size > 0;
    const frame = transforming ? gesture.frame() : this.#frame();
    if (!frame) return;
    ctx.strokeStyle = this.#accent;
    ctx.lineWidth = 1.5 / this.#zoom;
    if (this.isLocked) ctx.setLineDash([5 / this.#zoom, 5 / this.#zoom]);
    this.#outline(ctx, corners(frame));
    ctx.setLineDash([]);
    if (this.isLocked || gesture) return;

    const handles = this.#handles(frame);
    const rotation = handles.pop();
    ctx.beginPath();
    ctx.moveTo(...toWorld(frame, 0, -frame.h / 2));
    ctx.lineTo(...rotation.point);
    ctx.stroke();
    for (const { point } of handles) this.#drawHandle(ctx, point);
    ctx.beginPath();
    ctx.arc(...rotation.point, 5.5 / this.#zoom, 0, 2 * Math.PI);
    ctx.fillStyle = this.#accent;
    ctx.fill();
  }

  /** What will be cut off is dimmed, along with the rest of the board. */
  #drawCrop(ctx) {
    const { canvas, isDark, gesture } = this.editor;
    const { image, crop, start } = this.crop;
    const progress = reducedMotion() ? 1 : clamp((performance.now() - start) / CROP_FADE, 0, 1);
    if (progress < 1) canvas.requestLivePaint();
    const pixel = 1 / this.#zoom;
    const onLoad = () => canvas.requestLivePaint();
    const whole = applyCrop(image, WHOLE);
    drawItem(ctx, whole, { dark: isDark, onLoad });

    const frame = corners(applyCrop(image, crop));
    const [left, top] = canvas.toBoard(0, 0);
    ctx.beginPath();
    ctx.rect(left, top, canvas.width * pixel, canvas.height * pixel);
    ctx.moveTo(...frame[3]);
    for (const point of frame) ctx.lineTo(...point);
    ctx.fillStyle = `rgba(18, 17, 15, ${0.62 * progress})`;
    ctx.fill('evenodd');

    // Between two corners, or between two sides.
    const between = ([ax, ay], [bx, by], part) => [ax + (bx - ax) * part, ay + (by - ay) * part];
    const [a, b, c, d] = frame;
    if (gesture) {
      ctx.beginPath();
      for (const third of [1 / 3, 2 / 3]) {
        ctx.moveTo(...between(a, b, third));
        ctx.lineTo(...between(d, c, third));
        ctx.moveTo(...between(a, d, third));
        ctx.lineTo(...between(b, c, third));
      }
      ctx.strokeStyle = 'rgba(128, 128, 128, .55)';
      ctx.lineWidth = pixel;
      ctx.stroke();
    }
    ctx.lineWidth = 1.5 * pixel;
    ctx.strokeStyle = 'rgba(255, 255, 255, .5)';
    ctx.setLineDash([5 * pixel, 5 * pixel]);
    this.#outline(ctx, corners(whole));
    ctx.setLineDash([]);
    ctx.strokeStyle = '#fff';
    this.#outline(ctx, frame);

    // Thick corners and sides, which are what can be dragged.
    ctx.beginPath();
    frame.forEach((corner, i) => {
      const next = frame[(i + 1) % 4];
      const length = Math.hypot(next[0] - corner[0], next[1] - corner[1]);
      if (!length) return;
      const arm = (Math.min(CROP_ARM * pixel, length / 3) / length) * progress;
      ctx.moveTo(...corner);
      ctx.lineTo(...between(corner, next, arm));
      ctx.moveTo(...next);
      ctx.lineTo(...between(next, corner, arm));
      if (length < 5 * CROP_ARM * pixel) return;
      ctx.moveTo(...between(corner, next, 0.5 - arm / 2));
      ctx.lineTo(...between(corner, next, 0.5 + arm / 2));
    });
    ctx.lineCap = 'round';
    for (const [color, width] of [
      [isDark ? '#1d1c1a' : '#fff', 8],
      [this.#accent, 5],
    ]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * pixel;
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }

  // ---------------------------------------------------------------- actions
  delete() {
    if (!this.size || this.isLocked) return;
    this.editor.commit(this.editor.items.filter((item) => !this.#ids.has(item.id)));
    this.clear();
  }

  nudge(dx, dy) {
    this.#replace((item) => move(item, dx, dy));
  }

  /** Unlocked copies of some items, displaced. */
  static clone(items, dx, dy) {
    return items.map((item) => {
      const { locked: _, ...copy } = move(item, dx, dy);
      return { ...copy, id: newId() };
    });
  }

  duplicate() {
    if (!this.size) return;
    this.editor.insert(Selection.clone(this.items, DUPLICATE_OFFSET, DUPLICATE_OFFSET));
  }

  rotateRight() {
    const { x, y } = this.#frame();
    const left = this.#turnLeft();
    this.#replace((item) => rotate(item, x, y, Math.PI / 2));
    if (reducedMotion() || this.size > MAX_TURNING) return;
    this.#turn = { x, y, angle: left - Math.PI / 2, start: performance.now() };
    this.editor.canvas.hide(this.#ids);
  }

  /** The angle that is still missing in the animation of a turn. */
  #turnLeft() {
    if (!this.#turn) return 0;
    const progress = clamp((performance.now() - this.#turn.start) / TURN, 0, 1);
    return this.#turn.angle * (1 - progress) ** 3;
  }

  #endTurn() {
    if (!this.#turn) return;
    this.#turn = null;
    this.editor.canvas.hide(new Set());
  }

  #drawTurn(ctx) {
    const { canvas, isDark } = this.editor;
    const angle = this.#turnLeft();
    if (!angle) this.#endTurn();
    else canvas.requestLivePaint();
    const { x, y } = this.#turn ?? { x: 0, y: 0 };
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.translate(-x, -y);
    const options = { dark: isDark, zoom: this.#zoom, onLoad: () => canvas.requestLivePaint() };
    for (const item of this.items) drawItem(ctx, item, options);
    this.#drawFrame(ctx);
    ctx.restore();
  }

  flip() {
    const { x } = this.#frame();
    this.#replace((item) => mirror(item, x));
  }

  sendToFront() {
    const others = this.editor.items.filter((item) => !this.#ids.has(item.id));
    this.editor.commit([...others, ...this.items]);
  }

  sendToBack() {
    const others = this.editor.items.filter((item) => !this.#ids.has(item.id));
    this.editor.commit([...this.items, ...others]);
  }

  setLocked(locked) {
    this.#replace(({ locked: _, ...item }) => (locked ? { ...item, locked: 1 } : item));
    if (locked) this.editor.use('pen');
  }

  setColor(color) {
    this.#replace((item) => (item.type === 'image' ? item : { ...item, color }));
  }

  /** Whether every selected picture follows the theme. */
  get #adapts() {
    return this.items.every((item) => item.type !== 'image' || item.tone);
  }

  /** Make the selected pictures follow the theme, or keep their own colors. */
  toggleAdapting() {
    const adapt = !this.#adapts;
    this.#replace((item) => {
      if (item.type !== 'image' || Boolean(item.tone) === adapt) return item;
      const { tone: _, ...original } = item;
      return adapt ? { ...item, tone: pictureTone(item.asset, { force: true }) } : original;
    });
  }

  // ---------------------------------------------------------------- floating bar
  get #kind() {
    return this.crop ? 'crop' : this.isLocked ? 'locked' : 'normal';
  }

  /** Let the bar go back next to the selection once the pointer has moved away from it. */
  #releaseBar({ clientX, clientY }) {
    if (!this.#steady) return;
    const { left, top, right, bottom } = this.bar.getBoundingClientRect();
    const away = [clientX - clamp(clientX, left, right), clientY - clamp(clientY, top, bottom)];
    if (Math.hypot(...away) < BAR_REACH) return;
    this.#steady = null;
    this.editor.canvas.requestLivePaint();
  }

  /** Show the bar next to the selection, with the actions that make sense for it. */
  placeBar() {
    const { editor, bar } = this;
    const visible = (this.size || this.crop) && !editor.gesture && !editor.text.isOpen;
    bar.hidden = !visible;
    if (!visible) {
      this.#barKey = '';
      this.#steady = null;
      return;
    }
    const { items } = this;
    const kind = this.#kind;
    const isImage = items.length === 1 && items[0].type === 'image';
    const hasInk = items.some((item) => item.type !== 'image');
    const hasImages = items.some((item) => item.type === 'image');
    const adapts = hasImages && this.#adapts;
    const isCut = this.crop?.crop.some((value, i) => Math.abs(value - WHOLE[i]) > 1e-4);
    const key = [kind, isImage, hasInk, hasImages, adapts, isCut].join();
    if (key !== this.#barKey) {
      this.#barKey = key;
      bar.replaceChildren(...this.#barButtons(kind, { isImage, hasInk, hasImages, adapts, isCut }));
    }
    const steady = this.#steady;
    if (steady?.ids === this.#ids && steady.view === editor.canvas.view && steady.kind === kind)
      return;
    this.#steady = null;

    const PADDING = 10;
    const outline = this.crop ? corners(applyCrop(this.crop.image, WHOLE)) : corners(this.#frame());
    const points = outline.map((point) => editor.canvas.toScreen(...point));
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    const { offsetWidth: width, offsetHeight: height } = bar;
    const center = (Math.min(...xs) + Math.max(...xs)) / 2;
    const { width: screenWidth, height: screenHeight } = editor.canvas;
    let top = Math.min(...ys) - (kind === 'normal' ? 46 : 14) - height;
    if (top < 64) top = Math.max(...ys) + 14;
    if (top > screenHeight - 150) top = 72; // the selection fills the screen
    bar.style.left = `${clamp(center - width / 2, PADDING, screenWidth - width - PADDING)}px`;
    bar.style.top = `${Math.max(64, top)}px`;
  }

  #barButtons(kind, { isImage, hasInk, hasImages, adapts, isCut }) {
    if (kind === 'crop') {
      const button = (className, onclick, label, key) =>
        h(
          'button',
          { type: 'button', class: className, onclick, title: key && `${t(label)} (${key})` },
          t(label),
        );
      const showAll = () => {
        this.crop.crop = WHOLE;
        this.editor.canvas.requestLivePaint();
      };
      return [
        h('span', { class: 'crop-hint', html: ICONS.crop }, t('selection.cropHint')),
        isCut && button('text', showAll, 'selection.fullImage'),
        button('text', () => this.endCrop(false), 'action.cancel', 'Esc'),
        button('primary', () => this.endCrop(true), 'selection.crop', t('key.enter')),
      ].filter(Boolean);
    }
    if (kind === 'locked') {
      return [iconButton('unlock', t('selection.unlock'), () => this.setLocked(false))];
    }
    const colorButton = h('button', {
      type: 'button',
      class: 'icon-button',
      title: t('selection.color'),
      'aria-label': t('selection.color'),
      html: '<span class="color-wheel"></span>',
      onclick: () => this.#openColorMenu(colorButton),
    });
    return [
      isImage && iconButton('crop', t('selection.crop'), () => this.startCrop()),
      hasImages &&
        iconButton('adapt', t('selection.adapt'), () => this.toggleAdapting(), {
          'aria-pressed': String(adapts),
        }),
      hasInk && colorButton,
      iconButton('rotate', t('selection.rotate'), () => this.rotateRight()),
      iconButton('flip', t('selection.flip'), () => this.flip()),
      iconButton('duplicate', t('selection.duplicate'), () => this.duplicate()),
      iconButton('copyImage', t('selection.copyImage'), () => this.editor.clipboard.copyAsImage()),
      iconButton('toFront', t('selection.front'), () => this.sendToFront()),
      iconButton('toBack', t('selection.back'), () => this.sendToBack()),
      iconButton('lock', t('selection.lock'), () => this.setLocked(true)),
      iconButton('trash', t('selection.delete'), () => this.delete()),
    ].filter(Boolean);
  }

  #openColorMenu(anchor) {
    const swatches = PALETTE.map(([color, name]) =>
      h('button', {
        type: 'button',
        class: 'swatch',
        title: t(name),
        'aria-label': t(name),
        style: `--color: ${inkColor(color, this.editor.isDark)}`,
        onclick: () => {
          closePopover();
          this.setColor(color);
        },
      }),
    );
    popover(anchor, h('div', { class: 'palette' }, swatches));
  }
}
