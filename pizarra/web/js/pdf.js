// Generador de PDF mínimo: los trazos salen como vectores, así que no se pixelan al ampliar.
import { trazar } from './geometria.js';

const n = v => { const s = v.toFixed(2); return s.includes('.') ? s.replace(/\.?0+$/, '') || '0' : s; };
const bytes = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255);

async function comprimir(datos) {
  const r = new Response(new Blob([datos]).stream().pipeThrough(new CompressionStream('deflate')));
  return new Uint8Array(await r.arrayBuffer());
}

export class PDF {
  constructor(titulo = '') { this.titulo = titulo; this.objs = []; this.paginas = []; this.imagenes = new Map(); }

  _obj(dic, flujo) { this.objs.push([dic, flujo]); return this.objs.length; }

  /** rgba: Uint8ClampedArray de un canvas. Las iguales (misma clave) se guardan una vez. */
  async imagen(clave, w, h, rgba, jpeg) {
    if (this.imagenes.has(clave)) return this.imagenes.get(clave);
    const base = `/Type/XObject/Subtype/Image/Width ${w}/Height ${h}/BitsPerComponent 8`;
    let id;
    if (jpeg) id = this._obj(`${base}/ColorSpace/DeviceRGB/Filter/DCTDecode`, jpeg);
    else {
      const color = new Uint8Array(w * h * 3), alfa = new Uint8Array(w * h);
      let transp = false;
      for (let i = 0, j = 0, k = 0; i < rgba.length; i += 4) {
        color[j++] = rgba[i]; color[j++] = rgba[i + 1]; color[j++] = rgba[i + 2];
        if ((alfa[k++] = rgba[i + 3]) !== 255) transp = true;
      }
      const m = transp ? `/SMask ${this._obj(`${base}/ColorSpace/DeviceGray/Filter/FlateDecode`, await comprimir(alfa))} 0 R` : '';
      id = this._obj(`${base}/ColorSpace/DeviceRGB/Filter/FlateDecode${m}`, await comprimir(color));
    }
    this.imagenes.set(clave, id);
    return id;
  }

  /** Página de w×h puntos que muestra el rectángulo de la pizarra que empieza en (x0,y0). */
  pagina(w, h, x0, y0, escala) {
    const p = new Pagina(w, h);
    p.op(`${escala.toFixed(5)} 0 0 ${(-escala).toFixed(5)} ${n(-x0 * escala)} ${n(h + y0 * escala)} cm 1 J 1 j`);
    this.paginas.push(p);
    return p;
  }

  async bytes() {
    const raiz = this._obj(''), arbol = this._obj('');
    const gs = this._obj('/Type/ExtGState/CA 0.35');
    const xo = [...this.imagenes.values()].map(i => `/I${i} ${i} 0 R`).join('');
    const rec = this._obj(`/ExtGState<</S ${gs} 0 R>>/XObject<<${xo}>>`);
    const hijos = [];
    for (const p of this.paginas) {
      const c = this._obj('/Filter/FlateDecode', await comprimir(bytes(p.ops.join('\n'))));
      hijos.push(this._obj(`/Type/Page/Parent ${arbol} 0 R/MediaBox[0 0 ${n(p.w)} ${n(p.h)}]/Resources ${rec} 0 R/Contents ${c} 0 R`));
    }
    this.objs[raiz - 1][0] = `/Type/Catalog/Pages ${arbol} 0 R`;
    this.objs[arbol - 1][0] = `/Type/Pages/Count ${hijos.length}/Kids[${hijos.map(i => `${i} 0 R`).join(' ')}]`;
    const t = [...this.titulo].flatMap(c => { const u = []; for (let i = 0; i < c.length; i++) u.push(c.charCodeAt(i).toString(16).padStart(4, '0')); return u; }).join('');
    const info = this._obj(`/Title<feff${t}>/Producer(Pizarra)`);

    const partes = [], pos = [];
    let largo = 0;
    const pon = b => { if (typeof b === 'string') b = bytes(b); partes.push(b); largo += b.length; };
    pon('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    this.objs.forEach(([dic, flujo], i) => {
      pos.push(largo);
      pon(`${i + 1} 0 obj\n<<${dic}${flujo ? `/Length ${flujo.length}` : ''}>>\n`);
      if (flujo) { pon('stream\n'); pon(flujo); pon('\nendstream\n'); }
      pon('endobj\n');
    });
    const xref = largo;
    pon(`xref\n0 ${pos.length + 1}\n0000000000 65535 f \n${pos.map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}` +
      `trailer\n<</Size ${pos.length + 1}/Root ${raiz} 0 R/Info ${info} 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(largo);
    let o = 0;
    for (const p of partes) { out.set(p, o); o += p.length; }
    return out;
  }
}

const color = c => [1, 3, 5].map(i => n(parseInt(c.slice(i, i + 2), 16) / 255)).join(' ');

class Pagina {
  constructor(w, h) { this.w = w; this.h = h; this.ops = []; }
  op(s) { this.ops.push(s); }

  rect(x, y, w, h, c) { this.op(`${color(c)} rg ${n(x)} ${n(y)} ${n(w)} ${n(h)} re f`); }

  trazo(it, c) {
    let x = 0, y = 0;
    const s = {
      moveTo: (a, b) => { this.op(`${n(a)} ${n(b)} m`); x = a; y = b; },
      lineTo: (a, b) => { this.op(`${n(a)} ${n(b)} l`); x = a; y = b; },
      quadraticCurveTo: (a, b, c, d) => {
        this.op([x + 2 / 3 * (a - x), y + 2 / 3 * (b - y), c + 2 / 3 * (a - c), d + 2 / 3 * (b - d), c, d].map(n).join(' ') + ' c');
        x = c; y = d;
      },
    };
    this.op(`q ${it.hl ? '/S gs ' : ''}${color(c)} RG ${n(it.w)} w`);
    trazar(it, s);
    this.op('S Q');
  }

  /** Dibuja la imagen `id` en el marco de `it`, respetando giro, espejo y recorte. */
  imagen(id, it) {
    const c = Math.cos(it.g || 0), s = Math.sin(it.g || 0), [rx, ry, rw, rh] = it.rec || [0, 0, 1, 1];
    const W = it.w / rw, H = it.h / rh;
    this.op(`q ${c.toFixed(5)} ${s.toFixed(5)} ${(-s).toFixed(5)} ${c.toFixed(5)} ${n(it.x)} ${n(it.y)} cm ${it.ex || 1} 0 0 ${it.ey || 1} 0 0 cm`);
    this.op(`${n(-it.w / 2)} ${n(-it.h / 2)} ${n(it.w)} ${n(it.h)} re W n`);
    // El PDF dibuja las imágenes de abajo arriba: de ahí el alto negativo.
    this.op(`${n(W)} 0 0 ${n(-H)} ${n(-it.w / 2 - rx * W)} ${n(-it.h / 2 - ry * H + H)} cm /I${id} Do Q`);
  }
}
