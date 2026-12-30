// Export to PNG, PDF and SVG, and board thumbnails.
//
// Options: { theme: 'light' | 'dark' | 'transparent', background, pages: '' | 'portrait' |
// 'landscape', title }
import { assetUrl } from './api.js';
import { inkColor } from './color.js';
import {
  boxOf,
  boxOfAll,
  overlaps,
  pagesWithContent,
  traceOutline,
  tracePath,
} from './geometry.js';
import { PdfDocument } from './pdf.js';
import {
  drawBackground,
  drawItem,
  FONT,
  getPicture,
  GRID_STEP,
  HIGHLIGHTER_OPACITY,
  LINE_HEIGHT,
  loadPictures,
  pageSize,
  pictureSource,
  PAPER_COLOR,
  rowHeight,
} from './render.js';

const MARGIN = 32;
const POINTS_PER_PIXEL = 0.75; // 72 dpi over 96 dpi
const MAX_PDF_SIDE = 14400;
const MAX_CANVAS_SIDE = 16000;
const MAX_CANVAS_AREA = 1.2e8;

const withMargin = ([x0, y0, x1, y1]) => [x0 - MARGIN, y0 - MARGIN, x1 + MARGIN, y1 + MARGIN];
const short = (value) => +value.toFixed(2);

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

const toBlob = (canvas, type, quality) =>
  new Promise((resolve, reject) => {
    const done = (blob) => (blob ? resolve(blob) : reject(new Error('the picture is too big')));
    canvas.toBlob(done, type, quality);
  });

async function drawToCanvas(items, box, scale, options) {
  await loadPictures(items);
  const w = box[2] - box[0];
  const h = box[3] - box[1];
  scale = Math.min(
    scale,
    MAX_CANVAS_SIDE / w,
    MAX_CANVAS_SIDE / h,
    Math.sqrt(MAX_CANVAS_AREA / (w * h)),
  );
  const canvas = createCanvas(w * scale, h * scale);
  const ctx = canvas.getContext('2d');
  const dark = options.theme === 'dark';
  if (options.theme !== 'transparent') {
    ctx.fillStyle = PAPER_COLOR[options.theme];
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.setTransform(scale, 0, 0, scale, -box[0] * scale, -box[1] * scale);
  drawBackground(ctx, options.background, scale, box, dark);
  for (const item of items) {
    if (overlaps(boxOf(item), box)) drawItem(ctx, item, { dark, zoom: options.zoom });
  }
  return canvas;
}

export async function exportPng(items, options) {
  const canvas = await drawToCanvas(items, withMargin(boxOfAll(items)), 2, options);
  return toBlob(canvas, 'image/png');
}

/** Small picture of the top of the board, with the proportions of a library card. */
export async function renderThumbnail(items, theme) {
  const WIDTH = 480;
  const RATIO = 0.625;
  const [x0, y0, x1, y1] = boxOfAll(items) || [0, 0, WIDTH, WIDTH * RATIO];
  const w = Math.max(WIDTH, x1 - x0 + 40);
  const h = w * RATIO;
  const left = (x0 + x1 - w) / 2;
  const top = y1 - y0 + 40 < h ? (y0 + y1 - h) / 2 : y0 - 20;
  const scale = WIDTH / w;
  const options = { theme, background: 'blank', zoom: scale };
  const canvas = await drawToCanvas(items, [left, top, left + w, top + h], scale, options);
  return toBlob(canvas, 'image/webp', 0.85);
}

// ------------------------------------------------------------------ PDF
export async function exportPdf(items, options) {
  await loadPictures(items);
  const dark = options.theme === 'dark';
  const pdf = new PdfDocument(options.title, { highlighterOpacity: HIGHLIGHTER_OPACITY });

  let size;
  let boxes;
  if (options.pages) {
    size = pageSize(options.pages);
    boxes = pagesWithContent(items, size.w, size.h).map(([column, row]) => [
      column * size.w,
      row * size.h,
      (column + 1) * size.w,
      (row + 1) * size.h,
    ]);
  } else {
    const box = withMargin(boxOfAll(items));
    size = { w: box[2] - box[0], h: box[3] - box[1] };
    boxes = [box];
  }
  const { w, h } = size;
  const scale = Math.min(POINTS_PER_PIXEL, MAX_PDF_SIDE / w, MAX_PDF_SIDE / h);

  const embedded = new Map();
  for (const item of items) {
    if (item.type !== 'stroke') embedded.set(item, await embed(pdf, item, dark));
  }
  for (const box of boxes) {
    const page = pdf.addPage(w * scale, h * scale, box[0], box[1], scale);
    if (dark) page.fillRect(box[0], box[1], w, h, PAPER_COLOR.dark);
    writeBackground(page, options.background, box, dark);
    for (const item of items) {
      if (!overlaps(boxOf(item), box)) continue;
      if (item.type === 'stroke') {
        page.stroke(item, item.highlighter ? item.color : inkColor(item.color, dark));
      } else if (embedded.get(item)) {
        page.image(embedded.get(item), item);
      }
    }
  }
  return new Blob([await pdf.toBytes()], { type: 'application/pdf' });
}

/** Text goes in as a picture: it always looks right, whatever fonts the reader has. */
async function embed(pdf, item, dark) {
  if (item.type === 'text') {
    const scale = Math.min(4, 4000 / item.w, 4000 / item.h);
    const canvas = createCanvas(Math.ceil(item.w * scale), Math.ceil(item.h * scale));
    const ctx = canvas.getContext('2d');
    ctx.scale(canvas.width / item.w, canvas.height / item.h);
    drawItem(ctx, { ...item, x: item.w / 2, y: item.h / 2, angle: 0 }, { dark });
    return pdf.addImage(item, pixelsOf(canvas));
  }
  const { img, loaded } = getPicture(item.asset);
  if (!loaded) return null;
  const source = pictureSource(item, dark);
  if (source !== img) return pdf.addImage(source, pixelsOf(source));
  if (pdf.images.has(item.asset)) return pdf.images.get(item.asset);
  const canvas = createCanvas(img.naturalWidth, img.naturalHeight);
  canvas.getContext('2d').drawImage(img, 0, 0);
  if (!item.asset.endsWith('.jpg')) return pdf.addImage(item.asset, pixelsOf(canvas));
  // Encoded again so that the rotation stored by cameras is applied.
  const blob = await toBlob(canvas, 'image/jpeg', 0.92);
  const jpeg = new Uint8Array(await blob.arrayBuffer());
  return pdf.addImage(item.asset, { width: canvas.width, height: canvas.height, jpeg });
}

function pixelsOf(canvas) {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  return { width, height, rgba: data };
}

function writeBackground(page, background, box, dark) {
  if (background === 'blank') return;
  const dots = background === 'dots';
  const rowStep = rowHeight(background);
  const x0 = Math.ceil(box[0] / GRID_STEP) * GRID_STEP;
  const y0 = Math.ceil(box[1] / rowStep) * rowStep;
  const lightColor = dots ? '0.68 0.75 0.83' : '0.86 0.9 0.94';
  page.write(`q ${dark ? '0.28 0.28 0.27' : lightColor} RG`);
  page.write(dots ? `2 w [0 ${GRID_STEP}] 0 d` : '0.7 w');
  const line = (xa, ya, xb, yb) =>
    page.write(`${short(xa)} ${short(ya)} m ${short(xb)} ${short(yb)} l S`);
  for (let y = y0; y <= box[3]; y += rowStep) line(dots ? x0 : box[0], y, box[2], y);
  if (background === 'grid') {
    for (let x = x0; x <= box[2]; x += GRID_STEP) line(x, box[1], x, box[3]);
  }
  page.write('Q');
}

// ------------------------------------------------------------------ SVG
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeXml = (text) => text.replace(/[&<>"]/g, (c) => ESCAPES[c]);

export async function exportSvg(items, options) {
  const box = withMargin(boxOfAll(items));
  const [x, y] = box.map(short);
  const w = short(box[2] - box[0]);
  const h = short(box[3] - box[1]);
  const dark = options.theme === 'dark';
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">`,
    `<title>${escapeXml(options.title || '')}</title>`,
  ];
  if (options.theme !== 'transparent') {
    const fill = PAPER_COLOR[options.theme];
    parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`);
  }
  for (const item of items) {
    if (item.type === 'stroke') parts.push(strokeToSvg(item, dark));
    else if (item.type === 'text') parts.push(textToSvg(item, dark));
    else parts.push(await imageToSvg(item, dark));
  }
  parts.push('</svg>');
  return new Blob([parts.join('\n')], { type: 'image/svg+xml' });
}

function strokeToSvg(item, dark) {
  let d = '';
  const add = (command, ...values) => {
    d += command + values.map(short).join(' ');
  };
  const trace = item.widths ? traceOutline : tracePath;
  trace(item, {
    moveTo: (...point) => add('M', ...point),
    lineTo: (...point) => add('L', ...point),
    quadraticCurveTo: (...points) => add('Q', ...points),
    closePath: () => add('Z'),
  });
  const color = item.highlighter ? item.color : inkColor(item.color, dark);
  if (item.widths) return `<path d="${d}" fill="${color}"/>`;
  const opacity = item.highlighter ? ` stroke-opacity="${HIGHLIGHTER_OPACITY}"` : '';
  return (
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${item.width}"${opacity}` +
    ' stroke-linecap="round" stroke-linejoin="round"/>'
  );
}

const svgTransform = (item) =>
  `translate(${short(item.x)} ${short(item.y)}) rotate(${short(((item.angle || 0) * 180) / Math.PI)})`;

function textToSvg(item, dark) {
  const lines = item.text.split('\n').map((line, i) => {
    const y = short(-item.h / 2 + (i + 0.5) * item.size * LINE_HEIGHT);
    const position = `x="${short(-item.w / 2)}" y="${y}"`;
    return `<text xml:space="preserve" ${position} dominant-baseline="central">${escapeXml(line)}</text>`;
  });
  return (
    `<g transform="${svgTransform(item)}" fill="${inkColor(item.color, dark)}"` +
    ` font-size="${short(item.size)}" font-family="${escapeXml(FONT)}">${lines.join('')}</g>`
  );
}

/** Picture as a data URL, with its colors adapted if they have to be. */
async function pictureData(item, dark) {
  const { img, loaded } = getPicture(item.asset);
  const source = loaded && pictureSource(item, dark);
  if (source && source !== img) return source.toDataURL();
  const response = await fetch(assetUrl(item.asset));
  if (!response.ok) return '';
  const blob = await response.blob();
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });
}

async function imageToSvg(item, dark) {
  const data = await pictureData(item, dark);
  if (!data) return '';
  const [cx, cy, cw, ch] = item.crop;
  const [fullW, fullH] = [item.w / cw, item.h / ch];
  const [w, h] = [short(item.w), short(item.h)];
  const viewBox = `${short(cx * fullW)} ${short(cy * fullH)} ${w} ${h}`;
  return (
    `<g transform="${svgTransform(item)} scale(${item.flipX || 1} ${item.flipY || 1})">` +
    `<svg x="${short(-item.w / 2)}" y="${short(-item.h / 2)}" width="${w}" height="${h}" viewBox="${viewBox}">` +
    `<image width="${short(fullW)}" height="${short(fullH)}" preserveAspectRatio="none" href="${data}"/></svg></g>`
  );
}
