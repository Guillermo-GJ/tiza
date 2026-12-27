// Dibujo en canvas y exportación a PNG, PDF y SVG.
import { A4, caja, cajaDe, seCruzan, tinta, trazar, hojasConContenido } from './geometria.js';
import { urlImagen } from './api.js';
import { PDF } from './pdf.js';

export const PAPEL = { claro: '#ffffff', oscuro: '#17231f' };
export const FUENTE = 'Ubuntu, system-ui, "Segoe UI", Roboto, sans-serif';
const INTERLINEA = 1.3, PASO = 24, OPACIDAD_SUBRAYADOR = 0.35;

// ---------------------------------------------------------------- imágenes
const imagenes = new Map();
export function imagen(a, alCargar) {
  let e = imagenes.get(a);
  if (!e) {
    e = { img: new Image(), lista: false };
    e.espera = new Promise(ok => {
      e.img.onload = () => { e.lista = true; ok(true); };
      e.img.onerror = () => { imagenes.delete(a); ok(false); };
    });
    e.img.src = urlImagen(a);
    imagenes.set(a, e);
  }
  if (!e.lista && alCargar) e.espera.then(ok => ok && alCargar());
  return e;
}
const cargarImagenes = items => Promise.all(items.filter(i => i.t === 'imagen').map(i => imagen(i.a).espera));

// ---------------------------------------------------------------- texto
const medidor = document.createElement('canvas').getContext('2d');
export function medirTexto(txt, s) {
  medidor.font = `${s}px ${FUENTE}`;
  const l = txt.split('\n');
  return { w: Math.max(s * 0.5, ...l.map(t => medidor.measureText(t).width)), h: l.length * s * INTERLINEA };
}

// ---------------------------------------------------------------- elementos
const caminos = [new WeakMap(), new WeakMap(), new WeakMap()];
/** De lejos se usan menos puntos: la diferencia no llega a un píxel y se pinta mucho antes. */
function camino(it, z) {
  const nivel = it.p.length < 12 || z >= 0.5 ? 0 : z >= 0.25 ? 1 : 2, m = caminos[nivel];
  let p = m.get(it);
  if (!p) {
    p = new Path2D();
    if (!nivel) trazar(it, p);
    else {
      const q = it.p, min = nivel === 1 ? 3 : 7;
      let x = q[0], y = q[1];
      p.moveTo(x, y);
      for (let i = 2; i < q.length - 2; i += 2) if (Math.abs(q[i] - x) + Math.abs(q[i + 1] - y) >= min) p.lineTo(x = q[i], y = q[i + 1]);
      p.lineTo(q.at(-2) + 0.01, q.at(-1));
    }
    m.set(it, p);
  }
  return p;
}

/** ctx ya tiene que estar en coordenadas de la pizarra. */
export function pintarItem(ctx, it, oscuro, alCargar, z = 1) {
  if (it.t === 'trazo') {
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.lineWidth = it.w;
    ctx.strokeStyle = it.hl ? it.c : tinta(it.c, oscuro);
    if (it.hl) ctx.globalAlpha = OPACIDAD_SUBRAYADOR;
    ctx.stroke(camino(it, z));
    ctx.globalAlpha = 1;
    return;
  }
  ctx.save();
  ctx.translate(it.x, it.y);
  ctx.rotate(it.g || 0);
  if (it.t === 'imagen') {
    const e = imagen(it.a, alCargar);
    if (e.lista) {
      const W = e.img.naturalWidth, H = e.img.naturalHeight, [rx, ry, rw, rh] = it.rec;
      ctx.scale(it.ex || 1, it.ey || 1);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(e.img, rx * W, ry * H, rw * W, rh * H, -it.w / 2, -it.h / 2, it.w, it.h);
    } else {
      ctx.fillStyle = 'rgba(128,128,128,.15)';
      ctx.fillRect(-it.w / 2, -it.h / 2, it.w, it.h);
    }
  } else {
    ctx.font = `${it.s}px ${FUENTE}`;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = tinta(it.c, oscuro);
    it.txt.split('\n').forEach((t, i) => ctx.fillText(t, -it.w / 2, -it.h / 2 + (i + 0.5) * it.s * INTERLINEA));
  }
  ctx.restore();
}

/** Fondo de la zona visible [x0,y0,x1,y1] en coordenadas de la pizarra. */
export function pintarFondo(ctx, fondo, z, v, oscuro) {
  if (fondo === 'liso') return;
  let paso = PASO;
  while (paso * z < 11) paso *= 4;
  const x0 = Math.floor(v[0] / paso) * paso, y0 = Math.floor(v[1] / paso) * paso;
  const color = oscuro ? '190,225,210' : '40,95,150';
  if (fondo === 'puntos') {
    ctx.fillStyle = `rgba(${color},${oscuro ? 0.3 : 0.38})`;
    const r = 1.1 / Math.min(1.5, Math.max(0.6, z));
    for (let y = y0; y <= v[3]; y += paso) for (let x = x0; x <= v[2]; x += paso) ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    return;
  }
  ctx.strokeStyle = `rgba(${color},${oscuro ? 0.13 : 0.17})`;
  ctx.lineWidth = 1 / z;
  ctx.beginPath();
  if (fondo === 'cuadros') for (let x = x0; x <= v[2]; x += paso) { ctx.moveTo(x, v[1]); ctx.lineTo(x, v[3]); }
  const py = fondo === 'rayas' ? paso * 1.5 : paso;
  for (let y = Math.floor(v[1] / py) * py; y <= v[3]; y += py) { ctx.moveTo(v[0], y); ctx.lineTo(v[2], y); }
  ctx.stroke();
}

export function tamHoja(orientacion) {
  return orientacion === 'h' ? { w: A4.h, h: A4.w } : A4;
}

export function pintarHojas(ctx, orientacion, z, v, oscuro) {
  const { w, h } = tamHoja(orientacion);
  ctx.strokeStyle = oscuro ? 'rgba(255,214,120,.45)' : 'rgba(190,60,40,.4)';
  ctx.lineWidth = 1.2 / z;
  ctx.setLineDash([8 / z, 6 / z]);
  ctx.beginPath();
  for (let x = Math.floor(v[0] / w) * w; x <= v[2]; x += w) { ctx.moveTo(x, v[1]); ctx.lineTo(x, v[3]); }
  for (let y = Math.floor(v[1] / h) * h; y <= v[3]; y += h) { ctx.moveTo(v[0], y); ctx.lineTo(v[2], y); }
  ctx.stroke();
  ctx.setLineDash([]);
}

// ---------------------------------------------------------------- exportar
// Opciones: { tema:'claro'|'oscuro'|'transparente', fondo:'liso'|…, hojas:''|'v'|'h', titulo }
const MARGEN = 32;
const conMargen = b => [b[0] - MARGEN, b[1] - MARGEN, b[2] + MARGEN, b[3] + MARGEN];
const aBlob = (cv, tipo, q) => new Promise((ok, mal) => cv.toBlob(b => b ? ok(b) : mal(new Error('imagen demasiado grande')), tipo, q));

async function aCanvas(items, b, k, op) {
  await cargarImagenes(items);
  const w = b[2] - b[0], h = b[3] - b[1];
  k = Math.min(k, 16000 / w, 16000 / h, Math.sqrt(1.2e8 / (w * h))); // límite de los navegadores
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
  const ctx = cv.getContext('2d'), oscuro = op.tema === 'oscuro';
  if (op.tema !== 'transparente') { ctx.fillStyle = PAPEL[op.tema]; ctx.fillRect(0, 0, cv.width, cv.height); }
  ctx.setTransform(k, 0, 0, k, -b[0] * k, -b[1] * k);
  pintarFondo(ctx, op.fondo, k, b, oscuro);
  for (const it of items) if (seCruzan(caja(it), b)) pintarItem(ctx, it, oscuro, null, op.detalle || 1);
  return cv;
}

export async function exportarPNG(items, op) {
  return aBlob(await aCanvas(items, conMargen(cajaDe(items)), 2, op), 'image/png');
}

export async function miniatura(items, op) {
  const c = cajaDe(items) || [0, 0, 480, 300];
  const w = Math.max(480, c[2] - c[0] + 40), alto = w * 0.625; // proporción de la tarjeta, desde arriba
  const x = (c[0] + c[2] - w) / 2, y = c[3] - c[1] + 40 < alto ? (c[1] + c[3] - alto) / 2 : c[1] - 20;
  return aBlob(await aCanvas(items, [x, y, x + w, y + alto], 480 / w, { ...op, detalle: 480 / w }), 'image/webp', 0.85);
}

function lienzoTexto(it, oscuro) {
  const k = Math.min(4, 4000 / it.w, 4000 / it.h), cv = document.createElement('canvas');
  cv.width = Math.ceil(it.w * k); cv.height = Math.ceil(it.h * k);
  const ctx = cv.getContext('2d');
  ctx.scale(cv.width / it.w, cv.height / it.h);
  pintarItem(ctx, { ...it, x: it.w / 2, y: it.h / 2, g: 0 }, oscuro);
  return cv;
}

export async function exportarPDF(items, op) {
  await cargarImagenes(items);
  const pdf = new PDF(op.titulo), oscuro = op.tema === 'oscuro', PT = 0.75; // 96 ppp -> puntos
  let hojas, w, h;
  if (op.hojas) {
    ({ w, h } = tamHoja(op.hojas));
    hojas = hojasConContenido(items, w, h).map(([i, j]) => [i * w, j * h, (i + 1) * w, (j + 1) * h]);
  } else {
    hojas = [conMargen(cajaDe(items))];
    w = hojas[0][2] - hojas[0][0]; h = hojas[0][3] - hojas[0][1];
  }
  const esc = Math.min(PT, 14400 / w, 14400 / h); // tamaño máximo de una página PDF
  const ids = new Map();
  for (const it of items) {
    if (it.t === 'trazo') continue;
    if (it.t === 'texto') {
      const cv = lienzoTexto(it, oscuro);
      ids.set(it, await pdf.imagen(it, cv.width, cv.height, cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data));
      continue;
    }
    const e = imagen(it.a);
    if (!e.lista) continue;
    if (!pdf.imagenes.has(it.a)) {
      const cv = document.createElement('canvas');
      cv.width = e.img.naturalWidth; cv.height = e.img.naturalHeight;
      const ctx = cv.getContext('2d');
      ctx.drawImage(e.img, 0, 0);
      const jpg = it.a.endsWith('.jpg') ? new Uint8Array(await (await aBlob(cv, 'image/jpeg', 0.92)).arrayBuffer()) : null;
      await pdf.imagen(it.a, cv.width, cv.height, jpg ? null : ctx.getImageData(0, 0, cv.width, cv.height).data, jpg);
    }
    ids.set(it, pdf.imagenes.get(it.a));
  }
  for (const b of hojas) {
    const pag = pdf.pagina(w * esc, h * esc, b[0], b[1], esc);
    if (oscuro) pag.rect(b[0], b[1], w, h, PAPEL.oscuro);
    fondoPDF(pag, op.fondo, b, oscuro);
    for (const it of items) {
      if (!seCruzan(caja(it), b)) continue;
      if (it.t === 'trazo') pag.trazo(it, it.hl ? it.c : tinta(it.c, oscuro));
      else if (ids.has(it)) pag.imagen(ids.get(it), it.t === 'texto' ? { ...it, ex: 1, ey: 1 } : it);
    }
  }
  return new Blob([await pdf.bytes()], { type: 'application/pdf' });
}

function fondoPDF(pag, fondo, b, oscuro) {
  if (fondo === 'liso') return;
  const puntos = fondo === 'puntos', py = fondo === 'rayas' ? PASO * 1.5 : PASO;
  const x0 = Math.ceil(b[0] / PASO) * PASO, y0 = Math.ceil(b[1] / py) * py, f = v => +v.toFixed(2);
  pag.op(`q ${oscuro ? '0.17 0.24 0.21' : puntos ? '0.68 0.75 0.83' : '0.86 0.9 0.94'} RG ${puntos ? `2 w [0 ${PASO}] 0 d` : '0.7 w'}`);
  for (let y = y0; y <= b[3]; y += py) pag.op(`${f(puntos ? x0 : b[0])} ${f(y)} m ${f(b[2])} ${f(y)} l S`);
  if (fondo === 'cuadros') for (let x = x0; x <= b[2]; x += PASO) pag.op(`${f(x)} ${f(b[1])} m ${f(x)} ${f(b[3])} l S`);
  pag.op('Q');
}

const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export async function exportarSVG(items, op) {
  await cargarImagenes(items);
  const b = conMargen(cajaDe(items)), w = b[2] - b[0], h = b[3] - b[1], oscuro = op.tema === 'oscuro', f = v => +v.toFixed(2);
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${f(w)}" height="${f(h)}" viewBox="${b.slice(0, 2).map(f).join(' ')} ${f(w)} ${f(h)}">`];
  if (op.titulo) out.push(`<title>${esc(op.titulo)}</title>`);
  if (op.tema !== 'transparente') out.push(`<rect x="${f(b[0])}" y="${f(b[1])}" width="${f(w)}" height="${f(h)}" fill="${PAPEL[op.tema]}"/>`);
  for (const it of items) {
    if (it.t === 'trazo') {
      let d = '';
      trazar(it, {
        moveTo: (x, y) => { d += `M${f(x)} ${f(y)}`; }, lineTo: (x, y) => { d += `L${f(x)} ${f(y)}`; },
        quadraticCurveTo: (a, c, x, y) => { d += `Q${f(a)} ${f(c)} ${f(x)} ${f(y)}`; },
      });
      out.push(`<path d="${d}" fill="none" stroke="${it.hl ? it.c : tinta(it.c, oscuro)}" stroke-width="${it.w}"${it.hl ? ` stroke-opacity="${OPACIDAD_SUBRAYADOR}"` : ''} stroke-linecap="round" stroke-linejoin="round"/>`);
      continue;
    }
    const tr = `translate(${f(it.x)} ${f(it.y)}) rotate(${f((it.g || 0) * 180 / Math.PI)})`;
    if (it.t === 'texto') {
      out.push(`<g transform="${tr}" fill="${tinta(it.c, oscuro)}" font-size="${f(it.s)}" font-family="${esc(FUENTE)}">` + it.txt.split('\n').map((t, i) =>
        `<text xml:space="preserve" x="${f(-it.w / 2)}" y="${f(-it.h / 2 + (i + 0.5) * it.s * INTERLINEA)}" dominant-baseline="central">${esc(t)}</text>`).join('') + '</g>');
      continue;
    }
    if (!imagen(it.a).lista) continue;
    const blob = await (await fetch(urlImagen(it.a))).blob();
    const datos = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
    const [rx, ry, rw, rh] = it.rec, W = it.w / rw, H = it.h / rh;
    out.push(`<g transform="${tr} scale(${it.ex || 1} ${it.ey || 1})"><svg x="${f(-it.w / 2)}" y="${f(-it.h / 2)}" width="${f(it.w)}" height="${f(it.h)}" viewBox="${f(rx * W)} ${f(ry * H)} ${f(it.w)} ${f(it.h)}"><image width="${f(W)}" height="${f(H)}" preserveAspectRatio="none" href="${datos}"/></svg></g>`);
  }
  out.push('</svg>');
  return new Blob([out.join('\n')], { type: 'image/svg+xml' });
}
