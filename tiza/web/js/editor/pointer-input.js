// Mouse, pen and touch on the board.
import { inkColor } from '../color.js';
import { clamp } from '../geometry.js';
import { setPenTip } from '../pen-pointer.js';
import { eraserGesture, panGesture, penGesture, shapeGesture, textGesture } from './gestures.js';

const LEFT = 0;
const MIDDLE = 1;
const RIGHT = 2; // also the side button of a pen
const PEN_ERASER = 5; // the other end of some pens

const WHEEL_LINE = 32;
const ZOOM_SPEED = 0.0022;
const RING_RADIUS = 9;

export class PointerInput {
  #fingers = new Map();
  #pinch = null;

  constructor(editor) {
    this.editor = editor;
    this.surface = editor.canvas.live;
    const on = (type, listener, options) => editor.listen(this.surface, type, listener, options);
    on('pointerdown', (e) => this.#down(e));
    on('pointermove', (e) => this.#move(e));
    on('pointerup', (e) => this.#up(e));
    on('pointercancel', (e) => this.#up(e));
    on('pointerleave', () => {
      if (editor.gesture) return;
      editor.pointer = null;
      editor.canvas.requestLivePaint();
    });
    on('dblclick', (e) => this.#doubleClick(e));
    on('contextmenu', (e) => e.preventDefault());
    on('wheel', (e) => this.#wheel(e), { passive: false });
    this.updateCursor();
  }

  #down(e) {
    const { editor, surface } = this;
    const { canvas } = editor;
    canvas.focus();
    if (editor.text.isOpen) {
      editor.text.close();
      if (editor.tool === 'text') return;
    }
    if (e.pointerType === 'touch') {
      this.#fingers.set(e.pointerId, [e.clientX, e.clientY]);
      surface.setPointerCapture(e.pointerId);
      return this.#startPinch();
    }
    if (editor.gesture) return;
    // Pens with a button or an eraser of their own erase while it is held.
    const penEraser = e.pointerType === 'pen' && [RIGHT, PEN_ERASER].includes(e.button);
    if (e.button !== LEFT && e.button !== MIDDLE && !penEraser) return;
    e.preventDefault();
    surface.setPointerCapture(e.pointerId);
    editor.pointer = [e.clientX, e.clientY];
    editor.gesture = this.#gestureFor(e, penEraser);
    editor.gesture.pointerId = e.pointerId;
    if (editor.gesture.isPan) this.updateCursor();
    canvas.requestLivePaint();
  }

  #gestureFor(e, penEraser) {
    const { editor } = this;
    const point = editor.canvas.toBoard(e.clientX, e.clientY);
    if (e.button === MIDDLE || editor.isPanning || editor.tool === 'pan') {
      return panGesture(editor, e);
    }
    if (penEraser) return eraserGesture(editor, point, editor.settings.eraser);
    if (editor.isErasing) return eraserGesture(editor, point, editor.tool);
    if (editor.tool === 'pen') return penGesture(editor, point, e);
    if (editor.tool === 'shape') return shapeGesture(editor, point);
    if (editor.tool === 'text') return textGesture(editor);
    return editor.selection.gestureAt(point, e);
  }

  #move(e) {
    const { editor } = this;
    const { canvas } = editor;
    if (this.#fingers.has(e.pointerId)) {
      this.#fingers.set(e.pointerId, [e.clientX, e.clientY]);
      return this.#movePinch();
    }
    editor.pointer = [e.clientX, e.clientY];
    if (editor.gesture?.pointerId === e.pointerId) {
      // The browser groups several points per frame; using them all gives smoother strokes.
      const points = e.getCoalescedEvents?.() || [];
      for (const point of points.length ? points : [e]) {
        editor.gesture?.move(canvas.toBoard(point.clientX, point.clientY), e, point.timeStamp);
      }
      editor.gesture?.flush?.();
    } else if (editor.tool === 'select') {
      this.surface.style.cursor = this.#selectCursor();
    }
    if (editor.gesture || editor.isErasing) canvas.requestLivePaint();
  }

  #up(e) {
    const { editor } = this;
    if (this.#fingers.delete(e.pointerId)) return this.#startPinch();
    const { gesture } = editor;
    if (gesture?.pointerId !== e.pointerId) return;
    editor.gesture = null;
    if (e.type === 'pointercancel') gesture.cancel?.();
    else gesture.end?.(editor.canvas.toBoard(e.clientX, e.clientY), e);
    if (gesture.isPan) this.updateCursor();
    editor.canvas.requestLivePaint();
  }

  #doubleClick(e) {
    const { editor } = this;
    if (editor.tool !== 'select' || editor.selection.crop) return;
    const item = editor.selection.itemAt(editor.canvas.toBoard(e.clientX, e.clientY));
    if (!item || item.locked) return;
    if (item.type === 'text') editor.text.open(item);
    if (item.type === 'image') {
      editor.selection.set([item]);
      editor.selection.startCrop();
    }
  }

  #wheel(e) {
    e.preventDefault();
    const { canvas } = this.editor;
    const unit = { 1: WHEEL_LINE, 2: canvas.height }[e.deltaMode] || 1;
    if (e.ctrlKey || e.metaKey) {
      const delta = clamp(e.deltaY * unit, -120, 120);
      return canvas.zoomBy(Math.exp(-delta * ZOOM_SPEED), e.clientX, e.clientY);
    }
    const sideways = e.shiftKey && !e.deltaX;
    const [dx, dy] = sideways ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
    canvas.panBy(dx * unit, dy * unit);
  }

  // ---------------------------------------------------------------- touch
  // One finger moves the board and two also zoom: a hand resting on the screen never draws.
  #startPinch() {
    const fingers = [...this.#fingers.values()].slice(0, 2);
    this.#pinch = fingers.length ? { fingers, view: this.editor.canvas.view } : null;
  }

  #movePinch() {
    if (!this.#pinch) return;
    const { canvas } = this.editor;
    const { fingers: start, view } = this.#pinch;
    const now = [...this.#fingers.values()].slice(0, 2);
    const middle = ([a, b]) => (b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a);
    const spread = ([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
    const [fromX, fromY] = middle(start);
    const [toX, toY] = middle(now);
    const zoom = now[1] ? clamp((view.zoom * spread(now)) / spread(start), 0.1, 8) : view.zoom;
    canvas.setView(
      view.x + fromX / view.zoom - toX / zoom,
      view.y + fromY / view.zoom - toY / zoom,
      zoom,
    );
  }

  // ---------------------------------------------------------------- cursor
  updateCursor() {
    const { editor } = this;
    let cursor = 'crosshair';
    if (editor.gesture?.isPan) cursor = 'grabbing';
    else if (editor.tool === 'pan' || editor.isPanning) cursor = 'grab';
    else if (editor.tool === 'select') cursor = 'default';
    else if (editor.tool === 'text') cursor = 'text';
    else if (editor.isErasing) cursor = 'none';
    else if (editor.tool === 'pen') cursor = this.#penCursor();
    this.surface.style.cursor = cursor;
    const writes = editor.tool === 'pen' && !editor.isPanning;
    setPenTip(writes ? this.#penTip() : null, { hidden: editor.isErasing && !editor.isPanning });
  }

  #selectCursor() {
    const { editor } = this;
    if (editor.isPanning) return 'grab';
    return editor.selection.cursorAt(editor.canvas.toBoard(...editor.pointer));
  }

  #penTip() {
    const { pen, isDark, canvas } = this.editor;
    return {
      radius: clamp((pen.width * canvas.view.zoom) / 2, 2.5, 30),
      color: pen.highlighter ? pen.color : inkColor(pen.color, isDark),
      opacity: pen.highlighter ? 0.5 : 1,
    };
  }

  /** A dot with the color and the width of the pen, in a ring that makes it easy to find. */
  #penCursor() {
    const { radius, color, opacity } = this.#penTip();
    const [ink, halo] = this.editor.isDark ? ['#fff', '#000'] : ['#000', '#fff'];
    const ring = Math.max(radius + 3, RING_RADIUS);
    const size = Math.ceil(ring + 2) * 2;
    const center = size / 2;
    const circle = (r, attributes) =>
      `<circle cx="${center}" cy="${center}" r="${r}" ${attributes}/>`;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
      circle(ring, `fill="none" stroke="${halo}" stroke-opacity=".7" stroke-width="3"`) +
      circle(ring, `fill="none" stroke="${ink}" stroke-opacity=".55" stroke-width="1.2"`) +
      circle(radius, `fill="${color}" fill-opacity="${opacity}" stroke="${halo}"`) +
      '</svg>';
    const url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    return `url("${url}") ${center} ${center}, crosshair`;
  }
}
