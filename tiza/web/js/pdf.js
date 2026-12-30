// Minimal PDF writer. Strokes stay as vectors, so they are sharp at any size.
import { traceOutline, tracePath } from './geometry.js';

const number = (value) => {
  const text = value.toFixed(2);
  return text.replace(/\.?0+$/, '') || '0';
};
const numbers = (...values) => values.map(number).join(' ');
const color = (hex) => numbers(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));
const toBytes = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0) & 255);

async function deflate(data) {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Text as UTF-16 in hexadecimal, so that titles can have accents. */
function hexString(text) {
  let hex = 'feff';
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${hex}>`;
}

export class PdfDocument {
  constructor(title = '', { highlighterOpacity = 0.35 } = {}) {
    this.title = title;
    this.highlighterOpacity = highlighterOpacity;
    this.objects = [];
    this.pages = [];
    this.images = new Map();
  }

  #add(dictionary, stream) {
    this.objects.push({ dictionary, stream });
    return this.objects.length;
  }

  /**
   * Embed a picture, from JPEG data or RGBA pixels. Pictures with the same key are stored once.
   * @returns {Promise<number>} its identifier, for PdfPage.image
   */
  async addImage(key, { width, height, rgba, jpeg }) {
    if (this.images.has(key)) return this.images.get(key);
    const base = `/Type/XObject/Subtype/Image/Width ${width}/Height ${height}/BitsPerComponent 8`;
    let id;
    if (jpeg) {
      id = this.#add(`${base}/ColorSpace/DeviceRGB/Filter/DCTDecode`, jpeg);
    } else {
      const { rgb, alpha } = splitAlpha(rgba);
      let mask = '';
      if (alpha) {
        const maskDictionary = `${base}/ColorSpace/DeviceGray/Filter/FlateDecode`;
        mask = `/SMask ${this.#add(maskDictionary, await deflate(alpha))} 0 R`;
      }
      const dictionary = `${base}/ColorSpace/DeviceRGB/Filter/FlateDecode${mask}`;
      id = this.#add(dictionary, await deflate(rgb));
    }
    this.images.set(key, id);
    return id;
  }

  /** Page of width × height points showing the board from (x0, y0) at the given scale. */
  addPage(width, height, x0, y0, scale) {
    const page = new PdfPage(width, height);
    // PDF coordinates grow upwards; this matrix turns them into the board's.
    const factor = scale.toFixed(5);
    page.write(`${factor} 0 0 -${factor} ${numbers(-x0 * scale, height + y0 * scale)} cm 1 J 1 j`);
    this.pages.push(page);
    return page;
  }

  async toBytes() {
    const catalog = this.#add('');
    const tree = this.#add('');
    const highlighter = this.#add(`/Type/ExtGState/CA ${this.highlighterOpacity}`);
    const imageRefs = [...this.images.values()].map((id) => `/I${id} ${id} 0 R`).join('');
    const resources = this.#add(
      `/ExtGState<</Highlighter ${highlighter} 0 R>>/XObject<<${imageRefs}>>`,
    );
    const kids = [];
    for (const page of this.pages) {
      const content = await deflate(toBytes(page.operators.join('\n')));
      const contentId = this.#add('/Filter/FlateDecode', content);
      kids.push(
        this.#add(
          `/Type/Page/Parent ${tree} 0 R/MediaBox[0 0 ${numbers(page.width, page.height)}]` +
            `/Resources ${resources} 0 R/Contents ${contentId} 0 R`,
        ),
      );
    }
    const kidRefs = kids.map((id) => `${id} 0 R`).join(' ');
    this.objects[catalog - 1].dictionary = `/Type/Catalog/Pages ${tree} 0 R`;
    this.objects[tree - 1].dictionary = `/Type/Pages/Count ${kids.length}/Kids[${kidRefs}]`;
    const info = this.#add(`/Title${hexString(this.title)}/Producer(Tiza)`);
    return serialize(this.objects, catalog, info);
  }
}

function splitAlpha(rgba) {
  const pixels = rgba.length / 4;
  const rgb = new Uint8Array(pixels * 3);
  const alpha = new Uint8Array(pixels);
  let transparent = false;
  for (let i = 0; i < pixels; i++) {
    rgb[3 * i] = rgba[4 * i];
    rgb[3 * i + 1] = rgba[4 * i + 1];
    rgb[3 * i + 2] = rgba[4 * i + 2];
    alpha[i] = rgba[4 * i + 3];
    if (alpha[i] !== 255) transparent = true;
  }
  return { rgb, alpha: transparent ? alpha : null };
}

function serialize(objects, catalog, info) {
  const chunks = [];
  let length = 0;
  const write = (data) => {
    const bytes = typeof data === 'string' ? toBytes(data) : data;
    chunks.push(bytes);
    length += bytes.length;
  };
  write('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  const offsets = objects.map(({ dictionary, stream }, i) => {
    const offset = length;
    write(`${i + 1} 0 obj\n<<${dictionary}${stream ? `/Length ${stream.length}` : ''}>>\n`);
    if (stream) {
      write('stream\n');
      write(stream);
      write('\nendstream\n');
    }
    write('endobj\n');
    return offset;
  });
  const xref = length;
  const size = offsets.length + 1;
  write(`xref\n0 ${size}\n0000000000 65535 f \n`);
  for (const offset of offsets) write(`${String(offset).padStart(10, '0')} 00000 n \n`);
  write(`trailer\n<</Size ${size}/Root ${catalog} 0 R/Info ${info} 0 R>>\n`);
  write(`startxref\n${xref}\n%%EOF\n`);

  const result = new Uint8Array(length);
  let position = 0;
  for (const chunk of chunks) {
    result.set(chunk, position);
    position += chunk.length;
  }
  return result;
}

class PdfPage {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.operators = [];
  }

  write(operators) {
    this.operators.push(operators);
  }

  fillRect(x, y, w, h, hex) {
    this.write(`${color(hex)} rg ${numbers(x, y, w, h)} re f`);
  }

  stroke(item, hex) {
    let [x, y] = [0, 0];
    this.write(
      `q ${item.highlighter ? '/Highlighter gs ' : ''}${color(hex)} ${item.widths ? 'rg' : 'RG'}`,
    );
    this.write(`${number(item.width)} w`);
    const trace = item.widths ? traceOutline : tracePath;
    trace(item, {
      moveTo: (x1, y1) => {
        this.write(`${numbers(x1, y1)} m`);
        [x, y] = [x1, y1];
      },
      lineTo: (x1, y1) => {
        this.write(`${numbers(x1, y1)} l`);
        [x, y] = [x1, y1];
      },
      // PDF only has cubic curves.
      quadraticCurveTo: (cx, cy, x1, y1) => {
        const toward = (from, control) => from + (2 / 3) * (control - from);
        const c1 = [toward(x, cx), toward(y, cy)];
        const c2 = [toward(x1, cx), toward(y1, cy)];
        this.write(`${numbers(...c1, ...c2, x1, y1)} c`);
        [x, y] = [x1, y1];
      },
      closePath: () => this.write('h'),
    });
    this.write(item.widths ? 'f Q' : 'S Q');
  }

  /** Draw an embedded picture in the frame of `item`, with its rotation, flip and crop. */
  image(id, item) {
    const cos = Math.cos(item.angle || 0).toFixed(5);
    const sin = Math.sin(item.angle || 0).toFixed(5);
    const minusSin = (-Math.sin(item.angle || 0)).toFixed(5);
    const [cx, cy, cw, ch] = item.crop || [0, 0, 1, 1];
    const [fullW, fullH] = [item.w / cw, item.h / ch];
    const [left, top] = [-item.w / 2, -item.h / 2];
    this.write(`q ${cos} ${sin} ${minusSin} ${cos} ${numbers(item.x, item.y)} cm`);
    this.write(`${item.flipX || 1} 0 0 ${item.flipY || 1} 0 0 cm`);
    this.write(`${numbers(left, top, item.w, item.h)} re W n`);
    // PDF draws pictures bottom-up, hence the negative height.
    const position = numbers(left - cx * fullW, top - cy * fullH + fullH);
    this.write(`${number(fullW)} 0 0 ${number(-fullH)} ${position} cm /I${id} Do Q`);
  }
}
