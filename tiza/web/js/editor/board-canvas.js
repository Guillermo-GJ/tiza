// Paints the board without its cost depending on how much is written on it.
//
// The painted board is kept in a snapshot and only what changes is redone: the area of an erased
// stroke, the strip that appears when moving… When zooming, the snapshot is shown stretched while
// the new one is painted in slices, so the pen never has to wait.
//
// There are two layers: `base` shows the snapshot and `live`, on top, what is moving right now
// (the stroke being drawn, the selection, the eraser).
import { boxOf, boxOfAll, changedItems, clamp, overlaps, viewBetween } from '../geometry.js';
import { t } from '../i18n.js';
import { drawBackground, drawItem, drawPageMarks, needsAdapting, PAPER_COLOR } from '../render.js';
import { h, reducedMotion } from '../ui.js';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;
const HOME = { x: -40, y: -80, zoom: 1 };
const SLICE = 30000; // stroke points painted per frame
const FLIGHT = 420; // ms to get to another view
const REPAINT_DELAY = 90; // ms without zooming before the sharp version starts

function costOf(item, dark) {
  if (item.type === 'image' && needsAdapting(item, dark)) return SLICE;
  if (item.type !== 'stroke') return 200;
  return (item.points.length / 2) * (item.widths ? 3 : 1); // outlines take longer to prepare
}

const isSameView = (a, b) => a.x === b.x && a.y === b.y && a.zoom === b.zoom;

export class BoardCanvas {
  #viewKey;
  #snapshot = document.createElement('canvas');
  #snapshotContext = this.#snapshot.getContext('2d');
  #snapshotView = null;
  #stale = true; // the snapshot has to be painted again from scratch
  #dirtyBoxes = [];
  #job = null; // snapshot being painted in slices
  #jobTimer = 0;
  #flight = null; // { from, to, start }: the view is moving on its own
  #framePending = false;
  #liveFramePending = false;

  constructor(editor) {
    this.editor = editor;
    this.#viewKey = `tiza-view-${editor.id}`;
    this.view = { ...HOME, ...this.#storedView() };
    this.hidden = new Set(); // items drawn on the live layer instead
    this.base = h('canvas');
    this.live = h('canvas', {
      class: 'live',
      tabindex: '0',
      'aria-label': t('editor.canvas'),
    });
    this.elements = [this.base, this.live];
    this.baseContext = this.base.getContext('2d');
    this.liveContext = this.live.getContext('2d');
    editor.listen(window, 'resize', () => this.resize());
  }

  #storedView() {
    try {
      return JSON.parse(localStorage.getItem(this.#viewKey));
    } catch {
      return null;
    }
  }

  focus() {
    this.live.focus({ preventScroll: true });
  }

  resize() {
    this.pixelRatio = devicePixelRatio || 1;
    this.width = innerWidth;
    this.height = innerHeight;
    for (const canvas of this.elements) {
      canvas.width = Math.round(this.width * this.pixelRatio);
      canvas.height = Math.round(this.height * this.pixelRatio);
    }
    this.invalidate();
    this.paint();
  }

  // ---------------------------------------------------------------- view
  toBoard(x, y) {
    const { view } = this;
    return [view.x + x / view.zoom, view.y + y / view.zoom];
  }

  toScreen(x, y) {
    const { view } = this;
    return [(x - view.x) * view.zoom, (y - view.y) * view.zoom];
  }

  /** Board coordinates of the middle of the screen. */
  center() {
    return this.toBoard(this.width / 2, this.height / 2);
  }

  #visibleBox({ x, y, zoom } = this.view) {
    return [x, y, x + this.width / zoom, y + this.height / zoom];
  }

  /** The closest view in whole pixels, so that moving can reuse what is already painted. */
  #aligned({ x, y, zoom }) {
    const scale = zoom * this.pixelRatio;
    return { x: Math.round(x * scale) / scale, y: Math.round(y * scale) / scale, zoom };
  }

  setView(x, y, zoom) {
    this.stop();
    this.#show(this.#aligned({ x, y, zoom }));
  }

  #show(view) {
    const zoomed = view.zoom !== this.view.zoom;
    this.view = view;
    localStorage.setItem(this.#viewKey, JSON.stringify(this.view));
    if (zoomed) this.editor.input.updateCursor();
    this.editor.text.place();
    this.requestPaint();
  }

  /** Move smoothly to another view. Anything else that moves the board takes over. */
  #flyTo(x, y, zoom) {
    this.stop();
    const to = this.#aligned({ x, y, zoom });
    if (reducedMotion() || document.hidden) return this.#show(to);
    if (isSameView(this.view, to)) return;
    const flight = { from: this.view, to, start: performance.now() };
    this.#flight = flight;
    // With a lot written, the destination is painted on the way.
    if (this.#costOfBox(this.#visibleBox(to)) > SLICE) this.#startJob(to);
    const step = (now) => {
      if (this.#flight !== flight || this.editor.lifetime.signal.aborted) return;
      const progress = clamp((now - flight.start) / FLIGHT, 0, 1);
      if (progress === 1) {
        this.#flight = null;
        return this.#show(to);
      }
      const view = viewBetween(flight.from, to, 1 - (1 - progress) ** 4);
      this.#show(view.zoom === this.view.zoom ? this.#aligned(view) : view);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** Stay where the board is, if it was moving on its own. */
  stop() {
    if (this.#flight) this.requestPaint();
    this.#flight = null;
  }

  panBy(dx, dy) {
    const { x, y, zoom } = this.view;
    this.setView(x + dx / zoom, y + dy / zoom, zoom);
  }

  /** Zoom keeping a point of the screen in place; by default, the middle. */
  zoomBy(factor, screenX = this.width / 2, screenY = this.height / 2) {
    const zoom = clamp(this.view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const [x, y] = this.toBoard(screenX, screenY);
    this.setView(x - screenX / zoom, y - screenY / zoom, zoom);
  }

  /** Zoom to 100 %. If it already was, go to the start of the board. */
  goHome() {
    const { zoom } = this.#flight?.to ?? this.view;
    if (zoom !== 1) {
      const [x, y] = this.center();
      return this.#flyTo(x - this.width / 2, y - this.height / 2, 1);
    }
    const [x, y] = this.editor.bounds() ?? [0, 0];
    this.#flyTo(x + HOME.x, y + HOME.y, 1);
  }

  showEverything() {
    const box = this.editor.bounds();
    if (!box) return this.#flyTo(HOME.x, HOME.y, HOME.zoom);
    const [x0, y0, x1, y1] = box;
    const fits = Math.min((this.width - 80) / (x1 - x0), (this.height - 200) / (y1 - y0));
    const zoom = clamp(fits, MIN_ZOOM, 1.5);
    const x = (x0 + x1) / 2 - this.width / 2 / zoom;
    const y = (y0 + y1) / 2 - (this.height - 40) / 2 / zoom;
    this.#flyTo(x, y, zoom);
  }

  // ---------------------------------------------------------------- what has to be painted
  requestPaint() {
    if (this.#framePending) return;
    this.#framePending = true;
    requestAnimationFrame(() => this.#framePending && this.paint());
  }

  requestLivePaint() {
    if (this.#liveFramePending) return;
    this.#liveFramePending = true;
    requestAnimationFrame(() => this.#liveFramePending && this.paintLive());
  }

  invalidate() {
    this.#stale = true;
    this.#job = null;
    this.requestPaint();
  }

  invalidateBox(box) {
    if (!box) return;
    this.#dirtyBoxes.push(box);
    this.requestPaint();
  }

  invalidateDiff(before, after) {
    const changed = changedItems(before, after);
    if (changed.length < 12) changed.forEach((item) => this.invalidateBox(boxOf(item)));
    else this.invalidateBox(boxOfAll(changed));
  }

  /** Choose which items are left out of the base layer. */
  hide(ids) {
    const affected = this.editor.items.filter((i) => this.hidden.has(i.id) || ids.has(i.id));
    this.hidden = ids;
    this.invalidateBox(boxOfAll(affected));
  }

  /** A new item goes on top of everything: it is added without painting the rest again. */
  drawOnTop(item) {
    if (this.#snapshotView) {
      this.#toBoardSpace(this.#snapshotContext, this.#snapshotView);
      drawItem(this.#snapshotContext, item, { dark: this.editor.isDark });
    }
    this.requestPaint();
  }

  // ---------------------------------------------------------------- painting
  #toBoardSpace(ctx, view) {
    const scale = view.zoom * this.pixelRatio;
    ctx.setTransform(scale, 0, 0, scale, -view.x * scale, -view.y * scale);
  }

  #costOfBox(box) {
    let cost = 0;
    for (const item of this.editor.items) {
      if (overlaps(boxOf(item), box)) cost += costOf(item, this.editor.isDark);
    }
    return cost;
  }

  #drawItemInto(ctx, item, view) {
    drawItem(ctx, item, {
      dark: this.editor.isDark,
      zoom: view.zoom,
      onLoad: () => this.invalidateBox(boxOf(item)),
    });
  }

  #fillPaper(ctx, x, y, w, h) {
    ctx.fillStyle = PAPER_COLOR[this.editor.isDark ? 'dark' : 'light'];
    ctx.fillRect(x, y, w, h);
  }

  /** Paint again one area of the snapshot. */
  #paintBox(box) {
    const { editor } = this;
    const ctx = this.#snapshotContext;
    const view = this.#snapshotView;
    const scale = view.zoom * this.pixelRatio;
    const x0 = Math.max(0, Math.floor((box[0] - view.x) * scale) - 2);
    const y0 = Math.max(0, Math.floor((box[1] - view.y) * scale) - 2);
    const x1 = Math.min(this.#snapshot.width, Math.ceil((box[2] - view.x) * scale) + 2);
    const y1 = Math.min(this.#snapshot.height, Math.ceil((box[3] - view.y) * scale) + 2);
    if (x1 <= x0 || y1 <= y0) return;
    const area = [
      view.x + x0 / scale,
      view.y + y0 / scale,
      view.x + x1 / scale,
      view.y + y1 / scale,
    ];
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(x0, y0, x1 - x0, y1 - y0);
    ctx.clip();
    this.#fillPaper(ctx, x0, y0, x1 - x0, y1 - y0);
    this.#toBoardSpace(ctx, view);
    drawBackground(ctx, editor.background, view.zoom, area, editor.isDark);
    for (const item of editor.items) {
      if (!this.hidden.has(item.id) && overlaps(boxOf(item), area)) {
        this.#drawItemInto(ctx, item, view);
      }
    }
    if (editor.pages) drawPageMarks(ctx, editor.pages, view.zoom, area, editor.isDark);
    ctx.restore();
  }

  /** Shift the snapshot to the current view and paint only the strips that come into sight. */
  #shiftSnapshot() {
    const { view } = this;
    const from = this.#snapshotView;
    const scale = view.zoom * this.pixelRatio;
    const { width, height } = this.#snapshot;
    const dx = Math.round((from.x - view.x) * scale);
    const dy = Math.round((from.y - view.y) * scale);
    this.#snapshotView = view;
    if (!dx && !dy) return;
    const ctx = this.#snapshotContext;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(this.#snapshot, dx, dy);
    ctx.globalCompositeOperation = 'source-over';
    const paintStrip = (x0, y0, x1, y1) =>
      this.#paintBox([
        view.x + x0 / scale,
        view.y + y0 / scale,
        view.x + x1 / scale,
        view.y + y1 / scale,
      ]);
    if (dx) paintStrip(dx > 0 ? 0 : width + dx, 0, dx > 0 ? dx : width, height);
    if (dy) paintStrip(0, dy > 0 ? 0 : height + dy, width, dy > 0 ? dy : height);
  }

  #startJob(view = this.view) {
    const { editor } = this;
    if (editor.lifetime.signal.aborted) return;
    const canvas = document.createElement('canvas');
    canvas.width = this.#snapshot.width;
    canvas.height = this.#snapshot.height;
    const ctx = canvas.getContext('2d');
    const box = this.#visibleBox(view);
    this.#fillPaper(ctx, 0, 0, canvas.width, canvas.height);
    this.#toBoardSpace(ctx, view);
    drawBackground(ctx, editor.background, view.zoom, box, editor.isDark);
    const { items } = editor;
    const { hidden } = this;
    const queue = items.filter((i) => !hidden.has(i.id) && overlaps(boxOf(i), box));
    this.#job = { canvas, ctx, view, items, hidden, queue, next: 0 };
    this.requestPaint();
  }

  #continueJob() {
    const job = this.#job;
    const { to } = this.#flight ?? {};
    if (!isSameView(job.view, to ?? this.view)) {
      this.#job = null;
      return;
    }
    for (let cost = 0; job.next < job.queue.length && cost < SLICE; job.next++) {
      const item = job.queue[job.next];
      cost += costOf(item, this.editor.isDark);
      this.#drawItemInto(job.ctx, item, job.view);
    }
    if (job.next < job.queue.length) return this.requestPaint();
    // Moving away from the destination, it covers the whole screen; moving closer, only at the end.
    if (to?.zoom >= this.view.zoom) return;

    const { editor } = this;
    const { view } = job;
    if (editor.pages) {
      drawPageMarks(job.ctx, editor.pages, view.zoom, this.#visibleBox(view), editor.isDark);
    }
    this.#snapshot = job.canvas;
    this.#snapshotContext = job.ctx;
    this.#snapshotView = job.view;
    this.#job = null;
    this.#stale = job.hidden !== this.hidden;
    if (job.items !== editor.items) this.invalidateDiff(job.items, editor.items); // written meanwhile
  }

  /** Bring the snapshot up to date, or as close as one frame allows. */
  #updateSnapshot() {
    const { view, base } = this;
    if (this.#job) this.#continueJob();
    const from = this.#snapshotView;
    const farAway =
      !from ||
      from.zoom !== view.zoom ||
      Math.abs(from.x - view.x) * view.zoom >= this.width ||
      Math.abs(from.y - view.y) * view.zoom >= this.height;
    const isReady = from && this.#flight && isSameView(from, this.#flight.to); // before arriving

    if (!this.#job && (this.#stale || (farAway && !isReady))) {
      const box = this.#visibleBox();
      const resized = this.#snapshot.width !== base.width || this.#snapshot.height !== base.height;
      if (resized || !from || this.#costOfBox(box) <= SLICE) {
        this.#snapshot.width = base.width;
        this.#snapshot.height = base.height;
        this.#snapshotView = view;
        this.#dirtyBoxes = [];
        this.#stale = false;
        this.#paintBox(box);
      } else if (this.#stale) {
        this.#startJob(this.#flight?.to);
      } else {
        clearTimeout(this.#jobTimer);
        this.#jobTimer = setTimeout(() => this.#startJob(this.#flight?.to), REPAINT_DELAY);
      }
    } else if (!this.#job && !isReady) {
      this.#shiftSnapshot();
    }

    const boxes = this.#dirtyBoxes;
    this.#dirtyBoxes = [];
    const cost = boxes.reduce((total, box) => total + this.#costOfBox(box), 0);
    if (cost <= 2 * SLICE) {
      boxes.forEach((box) => this.#paintBox(box));
    } else if (!this.#job) {
      this.#stale = true;
      this.requestPaint();
    }
  }

  paint() {
    this.#framePending = false;
    if (this.editor.lifetime.signal.aborted) return;
    this.#updateSnapshot();
    const { baseContext: ctx, view, base } = this;
    const from = this.#snapshotView;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (from === view) {
      ctx.drawImage(this.#snapshot, 0, 0);
    } else {
      this.#fillPaper(ctx, 0, 0, base.width, base.height);
      this.#toBoardSpace(ctx, view);
      const { background, isDark } = this.editor;
      drawBackground(ctx, background, view.zoom, this.#visibleBox(), isDark);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const scale = view.zoom * this.pixelRatio;
      const ratio = view.zoom / from.zoom;
      ctx.drawImage(
        this.#snapshot,
        (from.x - view.x) * scale,
        (from.y - view.y) * scale,
        this.#snapshot.width * ratio,
        this.#snapshot.height * ratio,
      );
    }
    this.editor.onPaint();
    this.paintLive();
  }

  paintLive() {
    this.#liveFramePending = false;
    const { editor, liveContext: ctx, live, view } = this;
    if (editor.lifetime.signal.aborted) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, live.width, live.height);
    this.#toBoardSpace(ctx, view);
    editor.gesture?.draw?.(ctx);
    editor.selection.draw(ctx);
    this.#drawEraser(ctx);
    editor.selection.placeBar();
  }

  #drawEraser(ctx) {
    const { editor } = this;
    const tool = editor.gesture?.eraser || (editor.isErasing && editor.tool);
    if (!tool || !editor.pointer || editor.gesture?.isPan || editor.isPanning) return;
    const [x, y] = this.toBoard(...editor.pointer);
    const radius = editor.eraserRadius;
    ctx.beginPath();
    if (editor.eraserShape(tool) === 'square') {
      ctx.rect(x - radius, y - radius, 2 * radius, 2 * radius);
    } else {
      ctx.arc(x, y, radius, 0, 2 * Math.PI);
    }
    ctx.fillStyle = 'rgba(128, 140, 136, .18)';
    ctx.fill();
    ctx.lineWidth = 1.5 / this.view.zoom;
    ctx.strokeStyle = editor.isDark ? '#e6eeea' : '#44504c';
    ctx.stroke();
  }
}
