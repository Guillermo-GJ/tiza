// Drawing on canvas: items, paper and A4 page marks.
import { assetUrl } from './api.js';
import { inkColor } from './color.js';
import { A4, traceOutline, tracePath } from './geometry.js';
import { invertPixels, toneOf } from './picture-tone.js';

export const PAPER_COLOR = { light: '#ffffff', dark: '#31302e' };
const INK_COLOR = { light: '#1b1f24', dark: '#eeece6' };
export const FONT = 'Ubuntu, system-ui, "Segoe UI", Roboto, sans-serif';
export const LINE_HEIGHT = 1.3;
export const GRID_STEP = 24;
export const HIGHLIGHTER_OPACITY = 0.35;

// ------------------------------------------------------------------ pictures
const pictures = new Map();

/** Picture of an asset: { img, loaded, ready }. `onLoad` is called only if it was not loaded. */
export function getPicture(asset, onLoad) {
  let picture = pictures.get(asset);
  if (!picture) {
    picture = { img: new Image(), loaded: false };
    picture.ready = new Promise((resolve) => {
      picture.img.onload = () => {
        picture.loaded = true;
        resolve(true);
      };
      picture.img.onerror = () => {
        pictures.delete(asset);
        resolve(false);
      };
    });
    picture.img.src = assetUrl(asset);
    pictures.set(asset, picture);
  }
  if (!picture.loaded && onLoad) picture.ready.then((ok) => ok && onLoad());
  return picture;
}

const MAX_ADAPTED_AREA = 8e6; // px; bigger pictures lose some detail when they are adapted
const SAMPLE_SIDE = 160;

/** Copy of a picture on a canvas, smaller if it does not fit. */
function copyPicture(img, scale) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx, data: ctx.getImageData(0, 0, canvas.width, canvas.height) };
}

/** Tone that lets a loaded picture adapt to the theme (see picture-tone.js). */
export function pictureTone(asset, options) {
  const { img } = getPicture(asset);
  const scale = Math.min(1, SAMPLE_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  return toneOf(copyPicture(img, scale).data.data, options);
}

const isAdapted = (item, dark) => Boolean(item.tone) && (item.tone === 'dark') !== Boolean(dark);

/** Whether a picture still has to be adapted, which takes a while, to be drawn with a theme. */
export const needsAdapting = (item, dark) =>
  isAdapted(item, dark) && !pictures.get(item.asset)?.adapted;

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** What to draw for a loaded picture: the original, or a canvas with its colors adapted. */
export function pictureSource(item, dark) {
  const picture = getPicture(item.asset);
  if (!isAdapted(item, dark)) return picture.img;
  if (!picture.adapted) {
    const { img } = picture;
    const area = img.naturalWidth * img.naturalHeight;
    const { canvas, ctx, data } = copyPicture(img, Math.min(1, Math.sqrt(MAX_ADAPTED_AREA / area)));
    const theme = dark ? 'dark' : 'light';
    invertPixels(data.data, channels(PAPER_COLOR[theme]), channels(INK_COLOR[theme]));
    ctx.putImageData(data, 0, 0);
    picture.adapted = canvas;
  }
  return picture.adapted;
}

const PREPARATION = 200; // ms

/** Have the pictures of a board ready to be drawn, unless they take too long. */
export async function preparePictures(items, dark) {
  const start = performance.now();
  const timeout = new Promise((resolve) => setTimeout(resolve, PREPARATION));
  await Promise.race([loadPictures(items), timeout]);
  for (const item of items) {
    if (performance.now() - start > PREPARATION) return;
    if (item.type === 'image' && pictures.get(item.asset)?.loaded) pictureSource(item, dark);
  }
}

export const loadPictures = (items) =>
  Promise.all(items.filter((i) => i.type === 'image').map((i) => getPicture(i.asset).ready));

// ------------------------------------------------------------------ text
const ruler = document.createElement('canvas').getContext('2d');

export function measureText(text, size) {
  ruler.font = `${size}px ${FONT}`;
  const lines = text.split('\n');
  const width = Math.max(...lines.map((line) => ruler.measureText(line).width));
  return { w: Math.max(size * 0.5, width), h: lines.length * size * LINE_HEIGHT };
}

// ------------------------------------------------------------------ items
// From afar, strokes use fewer points: the difference is under a pixel and they draw much faster.
const DETAIL_LEVELS = [
  { minZoom: 0.5, spacing: 0 },
  { minZoom: 0.25, spacing: 3 },
  { minZoom: 0, spacing: 7 },
].map((level) => ({ ...level, paths: new WeakMap() }));

const levelOf = (stroke, zoom) =>
  stroke.points.length < 12 ? DETAIL_LEVELS[0] : DETAIL_LEVELS.find((l) => zoom >= l.minZoom);

function pathOf(stroke, level) {
  let path = level.paths.get(stroke);
  if (!path) {
    path = new Path2D();
    if (level.spacing) traceCoarse(stroke.points, level.spacing, path);
    else if (stroke.widths) traceOutline(stroke, path);
    else tracePath(stroke, path);
    level.paths.set(stroke, path);
  }
  return path;
}

function traceCoarse(points, spacing, path) {
  let [x, y] = points;
  path.moveTo(x, y);
  for (let i = 2; i < points.length - 2; i += 2) {
    if (Math.abs(points[i] - x) + Math.abs(points[i + 1] - y) < spacing) continue;
    [x, y] = [points[i], points[i + 1]];
    path.lineTo(x, y);
  }
  path.lineTo(points.at(-2) + 0.01, points.at(-1));
}

/** Draw an item. The context has to be in board coordinates already. */
export function drawItem(ctx, item, { dark, zoom = 1, onLoad } = {}) {
  if (item.type === 'stroke') return drawStroke(ctx, item, dark, zoom);
  ctx.save();
  ctx.translate(item.x, item.y);
  ctx.rotate(item.angle || 0);
  if (item.type === 'image') drawImage(ctx, item, dark, onLoad);
  else drawText(ctx, item, dark);
  ctx.restore();
}

function drawStroke(ctx, stroke, dark, zoom) {
  const level = levelOf(stroke, zoom);
  if (stroke.widths && !level.spacing) {
    ctx.fillStyle = inkColor(stroke.color, dark);
    ctx.fill(pathOf(stroke, level));
    return;
  }
  ctx.lineCap = ctx.lineJoin = 'round';
  // From afar, an uneven stroke is drawn with its usual width.
  ctx.lineWidth = stroke.widths ? stroke.width * 0.7 : stroke.width;
  ctx.strokeStyle = stroke.highlighter ? stroke.color : inkColor(stroke.color, dark);
  if (stroke.highlighter) ctx.globalAlpha = HIGHLIGHTER_OPACITY;
  ctx.stroke(pathOf(stroke, level));
  ctx.globalAlpha = 1;
}

function drawImage(ctx, item, dark, onLoad) {
  const { loaded } = getPicture(item.asset, onLoad);
  const [left, top] = [-item.w / 2, -item.h / 2];
  if (!loaded) {
    ctx.fillStyle = 'rgba(128, 128, 128, .15)';
    ctx.fillRect(left, top, item.w, item.h);
    return;
  }
  const source = pictureSource(item, dark);
  const [W, H] = [source.naturalWidth ?? source.width, source.naturalHeight ?? source.height];
  const [cx, cy, cw, ch] = item.crop;
  ctx.scale(item.flipX || 1, item.flipY || 1);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, cx * W, cy * H, cw * W, ch * H, left, top, item.w, item.h);
}

function drawText(ctx, item, dark) {
  ctx.font = `${item.size}px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = inkColor(item.color, dark);
  item.text.split('\n').forEach((line, i) => {
    ctx.fillText(line, -item.w / 2, -item.h / 2 + (i + 0.5) * item.size * LINE_HEIGHT);
  });
}

// ------------------------------------------------------------------ paper
/** Paper pattern over the given box, in board coordinates. */
export function drawBackground(ctx, background, zoom, box, dark) {
  if (background === 'blank') return;
  let step = GRID_STEP;
  while (step * zoom < 11) step *= 4;
  const x0 = Math.floor(box[0] / step) * step;
  const y0 = Math.floor(box[1] / step) * step;
  const color = dark ? '236, 233, 222' : '40, 95, 150';
  if (background === 'dots') {
    ctx.fillStyle = `rgba(${color}, ${dark ? 0.32 : 0.38})`;
    const radius = 1.1 / Math.min(1.5, Math.max(0.6, zoom));
    for (let y = y0; y <= box[3]; y += step) {
      for (let x = x0; x <= box[2]; x += step) {
        ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
      }
    }
    return;
  }
  ctx.strokeStyle = `rgba(${color}, ${dark ? 0.12 : 0.17})`;
  ctx.lineWidth = 1 / zoom;
  ctx.beginPath();
  if (background === 'grid') {
    for (let x = x0; x <= box[2]; x += step) {
      ctx.moveTo(x, box[1]);
      ctx.lineTo(x, box[3]);
    }
  }
  const rowStep = rowHeight(background, step);
  for (let y = Math.floor(box[1] / rowStep) * rowStep; y <= box[3]; y += rowStep) {
    ctx.moveTo(box[0], y);
    ctx.lineTo(box[2], y);
  }
  ctx.stroke();
}

export const rowHeight = (background, step = GRID_STEP) =>
  background === 'lines' ? step * 1.5 : step;

export const pageSize = (orientation) => (orientation === 'landscape' ? { w: A4.h, h: A4.w } : A4);

export function drawPageMarks(ctx, orientation, zoom, box, dark) {
  const { w, h } = pageSize(orientation);
  ctx.strokeStyle = dark ? 'rgba(255, 214, 120, .5)' : 'rgba(190, 60, 40, .4)';
  ctx.lineWidth = 1.2 / zoom;
  ctx.setLineDash([8 / zoom, 6 / zoom]);
  ctx.beginPath();
  for (let x = Math.floor(box[0] / w) * w; x <= box[2]; x += w) {
    ctx.moveTo(x, box[1]);
    ctx.lineTo(x, box[3]);
  }
  for (let y = Math.floor(box[1] / h) * h; y <= box[3]; y += h) {
    ctx.moveTo(box[0], y);
    ctx.lineTo(box[2], y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}
