// Geometría pura, sin DOM (se prueba con Node en tests/pizarra.test.mjs).
//
// Elementos de una pizarra. Son inmutables: para cambiar uno se crea otro, y por eso
// deshacer es simplemente volver a la lista anterior.
//   trazo:  {id, t:'trazo', c, w, p:[x,y,x,y…], hl?:1 subrayador, recto?:1 sin suavizar}
//   imagen: {id, t:'imagen', a, x, y (centro), w, h, g (giro), rec:[x,y,w,h] (0..1), ex, ey, bloq?}
//   texto:  {id, t:'texto', txt, c, s (tamaño), x, y (centro), w, h, g, bloq?}

export const A4 = { w: 794, h: 1123 }; // 210 × 297 mm a 96 ppp

const cajas = new WeakMap();

/** Rectángulo [x0,y0,x1,y1] que ocupa el elemento. */
export function caja(it) {
  let b = cajas.get(it);
  if (!b) {
    b = it.t === 'trazo' ? cajaPuntos(it.p, it.w / 2) : cajaPuntos(esquinas(it).flat(), 0);
    cajas.set(it, b);
  }
  return b;
}

export function cajaPuntos(p, m = 0) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    if (p[i] < x0) x0 = p[i];
    if (p[i] > x1) x1 = p[i];
    if (p[i + 1] < y0) y0 = p[i + 1];
    if (p[i + 1] > y1) y1 = p[i + 1];
  }
  return [x0 - m, y0 - m, x1 + m, y1 + m];
}

export function cajaDe(items) {
  if (!items.length) return null;
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const it of items) {
    const c = caja(it);
    b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]);
    b[2] = Math.max(b[2], c[2]); b[3] = Math.max(b[3], c[3]);
  }
  return b;
}

/**
 * Qué hay que hacer para pasar de una lista a otra: [['=',n] conservar, ['-',n] quitar, ['+',[…]] añadir].
 * Los elementos son inmutables, así que basta con comparar referencias.
 */
export function diferencia(a, b) {
  const ops = [];
  const op = (t, v) => {
    const u = ops.at(-1);
    if (u?.[0] === t) t === '+' ? u[1].push(v) : u[1] += v; else ops.push([t, t === '+' ? [v] : v]);
  };
  let i = 0, j = 0;
  while (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; }
  if (i) op('=', i);
  const pa = new Map(), pb = new Map();
  for (let k = i; k < a.length; k++) pa.set(a[k], k);
  for (let k = j; k < b.length; k++) pb.set(b[k], k);
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) { op('=', 1); i++; j++; continue; }
    const sa = i < a.length ? pb.get(a[i]) ?? Infinity : -1, sb = j < b.length ? pa.get(b[j]) ?? Infinity : -1;
    // Si los dos siguen estando, el que se ha ido más lejos es el que se ha movido.
    if (sb < 0 || (sa >= 0 && sa - j >= sb - i)) { op('-', 1); i++; } else { op('+', b[j]); j++; }
  }
  return ops;
}

/** Elementos que están en una lista y no en la otra. */
export function cambiados(a, b) {
  const sa = new Set(a), sb = new Set(b);
  return [...a.filter(i => !sb.has(i)), ...b.filter(i => !sa.has(i))];
}

export const seCruzan = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/** Punto local de un marco girado {x,y,g} -> coordenadas de la pizarra. */
export function aMundo(m, lx, ly) {
  const c = Math.cos(m.g || 0), s = Math.sin(m.g || 0);
  return [m.x + lx * c - ly * s, m.y + lx * s + ly * c];
}

export function aLocal(m, x, y) {
  const c = Math.cos(m.g || 0), s = Math.sin(m.g || 0), dx = x - m.x, dy = y - m.y;
  return [dx * c + dy * s, -dx * s + dy * c];
}

export function esquinas(m) {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => aMundo(m, i * m.w / 2, j * m.h / 2));
}

// ---------------------------------------------------------------- distancias
function distPuntoSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function distSegSeg(ax, ay, bx, by, cx, cy, dx, dy) {
  const lado = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  if (lado(ax, ay, bx, by, cx, cy) * lado(ax, ay, bx, by, dx, dy) < 0 &&
      lado(cx, cy, dx, dy, ax, ay) * lado(cx, cy, dx, dy, bx, by) < 0) return 0;
  return Math.min(distPuntoSeg(ax, ay, cx, cy, dx, dy), distPuntoSeg(bx, by, cx, cy, dx, dy),
    distPuntoSeg(cx, cy, ax, ay, bx, by), distPuntoSeg(dx, dy, ax, ay, bx, by));
}

/** ¿Pasa la goma (de A a B, radio r) por encima del trazo? */
export function tocaTrazo(it, ax, ay, bx, by, r) {
  const m = r + it.w / 2, b = caja(it);
  if (Math.max(ax, bx) + r < b[0] || Math.min(ax, bx) - r > b[2] ||
      Math.max(ay, by) + r < b[1] || Math.min(ay, by) - r > b[3]) return false;
  const p = it.p;
  if (p.length === 2) return distPuntoSeg(p[0], p[1], ax, ay, bx, by) <= m;
  for (let i = 0; i + 3 < p.length; i += 2)
    if (distSegSeg(ax, ay, bx, by, p[i], p[i + 1], p[i + 2], p[i + 3]) <= m) return true;
  return false;
}

const red = v => Math.round(v * 100) / 100;

/**
 * Goma parcial: quita del trazo lo que cae dentro del círculo.
 * Devuelve null si no lo toca, o la lista (puede ser vacía) de trozos que quedan.
 */
export function borrarParte(it, cx, cy, r) {
  const R = r + it.w / 2, b = caja(it), p = it.p;
  if (cx + R < b[0] || cx - R > b[2] || cy + R < b[1] || cy - R > b[3]) return null;
  const dentro = (x, y) => (x - cx) ** 2 + (y - cy) ** 2 < R * R;
  if (p.length === 2) return dentro(p[0], p[1]) ? [] : null;

  const trozos = [];
  let act = dentro(p[0], p[1]) ? null : [p[0], p[1]], tocado = !act;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], ay = p[i + 1], dx = p[i + 2] - ax, dy = p[i + 3] - ay;
    const fx = ax - cx, fy = ay - cy, A = dx * dx + dy * dy, B = fx * dx + fy * dy;
    const D = B * B - A * (fx * fx + fy * fy - R * R);
    if (A > 0 && D > 0) {
      const q = Math.sqrt(D), t1 = (-B - q) / A, t2 = (-B + q) / A;
      if (t1 > 0 && t1 < 1 && act) { // entra en la goma
        act.push(red(ax + t1 * dx), red(ay + t1 * dy));
        trozos.push(act); act = null; tocado = true;
      }
      if (t2 > 0 && t2 < 1 && !act) act = [red(ax + t2 * dx), red(ay + t2 * dy)]; // sale
    }
    if (act) act.push(p[i + 2], p[i + 3]);
  }
  if (!tocado) return null;
  if (act) trozos.push(act);
  const largo = t => { let l = 0; for (let i = 0; i + 3 < t.length; i += 2) l += Math.hypot(t[i + 2] - t[i], t[i + 3] - t[i + 1]); return l; };
  return trozos.filter(t => largo(t) > Math.max(0.5, it.w * 0.25)); // sin migas
}

// ---------------------------------------------------------------- dibujo
/** Recorre el trazo llamando a moveTo/lineTo/quadraticCurveTo: vale para Path2D, PDF y SVG. */
export function trazar(it, s) {
  const p = it.p, n = p.length;
  s.moveTo(p[0], p[1]);
  if (n === 2) return s.lineTo(p[0] + 0.01, p[1]); // punto
  if (it.recto || n === 4) {
    for (let i = 2; i < n; i += 2) s.lineTo(p[i], p[i + 1]);
    return;
  }
  for (let i = 2; i < n - 2; i += 2)
    s.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
  s.lineTo(p[n - 2], p[n - 1]);
}

/** Puntos de una figura entre A y B. `igual` = cuadrado, círculo o ángulo de 15 en 15. */
export function figura(tipo, ax, ay, bx, by, w, igual) {
  let dx = bx - ax, dy = by - ay;
  if (igual) {
    if (tipo === 'linea' || tipo === 'flecha') {
      const paso = Math.PI / 12, g = Math.round(Math.atan2(dy, dx) / paso) * paso, l = Math.hypot(dx, dy);
      dx = l * Math.cos(g); dy = l * Math.sin(g);
    } else {
      const l = Math.max(Math.abs(dx), Math.abs(dy));
      dx = l * (dx < 0 ? -1 : 1); dy = l * (dy < 0 ? -1 : 1);
    }
    bx = ax + dx; by = ay + dy;
  }
  let p;
  if (tipo === 'linea') p = [ax, ay, bx, by];
  else if (tipo === 'flecha') {
    const g = Math.atan2(dy, dx), l = Math.min(10 + w * 3, Math.hypot(dx, dy) * 0.5);
    const c = a => [bx - l * Math.cos(g + a), by - l * Math.sin(g + a)];
    p = [ax, ay, bx, by, ...c(0.45), bx, by, ...c(-0.45)];
  } else if (tipo === 'rect') p = [ax, ay, bx, ay, bx, by, ax, by, ax, ay];
  else {
    p = [];
    const cx = ax + dx / 2, cy = ay + dy / 2;
    for (let i = 0; i <= 72; i++) {
      const g = i / 72 * 2 * Math.PI;
      p.push(cx + dx / 2 * Math.cos(g), cy + dy / 2 * Math.sin(g));
    }
  }
  return p.map(red);
}

// ---------------------------------------------------------------- selección
export function enPoligono(pol, x, y) {
  let d = false;
  for (let i = 0, j = pol.length - 2; i < pol.length; j = i, i += 2)
    if ((pol[i + 1] > y) !== (pol[j + 1] > y) &&
        x < (pol[j] - pol[i]) * (y - pol[i + 1]) / (pol[j + 1] - pol[i + 1]) + pol[i]) d = !d;
  return d;
}

/** ¿Queda el elemento dentro del lazo? Un trazo, si lo está más de la mitad. */
export function enLazo(it, pol) {
  if (it.t !== 'trazo') return enPoligono(pol, it.x, it.y);
  let n = 0, tot = 0;
  for (let i = 0; i < it.p.length; i += 2) {
    tot++; if (enPoligono(pol, it.p[i], it.p[i + 1])) n++;
    if (i + 3 < it.p.length) { // el punto medio cuenta: una línea recta solo tiene dos puntos
      tot++; if (enPoligono(pol, (it.p[i] + it.p[i + 2]) / 2, (it.p[i + 1] + it.p[i + 3]) / 2)) n++;
    }
  }
  return n > tot / 2;
}

export function tocaPunto(it, x, y, margen) {
  if (it.t === 'trazo') return tocaTrazo(it, x, y, x, y, margen);
  const [lx, ly] = aLocal(it, x, y);
  return Math.abs(lx) <= it.w / 2 + margen && Math.abs(ly) <= it.h / 2 + margen;
}

// ---------------------------------------------------------------- transformaciones
export function mover(it, dx, dy) {
  if (it.t === 'trazo') return { ...it, p: it.p.map((v, i) => red(v + (i % 2 ? dy : dx))) };
  return { ...it, x: it.x + dx, y: it.y + dy };
}

export function girar(it, cx, cy, g) {
  const m = { x: cx, y: cy, g };
  if (it.t === 'trazo') {
    const p = [];
    for (let i = 0; i < it.p.length; i += 2) p.push(...aMundo(m, it.p[i] - cx, it.p[i + 1] - cy).map(red));
    return { ...it, p };
  }
  const [x, y] = aMundo(m, it.x - cx, it.y - cy);
  return { ...it, x, y, g: (it.g || 0) + g };
}

/** Escala alrededor de (cx,cy). En imágenes y textos girados, sx y sy tienen que ser iguales. */
export function escalar(it, cx, cy, sx, sy) {
  if (it.t === 'trazo') return { ...it, w: red(it.w * Math.sqrt(sx * sy)) || 0.01, p: it.p.map((v, i) => red(i % 2 ? cy + (v - cy) * sy : cx + (v - cx) * sx)) };
  const o = { ...it, x: cx + (it.x - cx) * sx, y: cy + (it.y - cy) * sy, w: it.w * sx, h: it.h * sy };
  if (it.t === 'texto') o.s = it.s * sx;
  return o;
}

export function voltear(it, cx, cy, eje) { // eje: 'x' = espejo horizontal
  const h = eje === 'x';
  if (it.t === 'trazo') return { ...it, p: it.p.map((v, i) => (i % 2 ? !h : h) ? red(2 * (h ? cx : cy) - v) : v) };
  const o = { ...it, x: h ? 2 * cx - it.x : it.x, y: h ? it.y : 2 * cy - it.y };
  if (it.t === 'imagen') {
    o.g = -(it.g || 0);
    if (h) o.ex = -(it.ex || 1); else o.ey = -(it.ey || 1);
  }
  return o; // el texto se mueve, pero no se escribe al revés
}

/** Cambia el tamaño de un marco tirando del tirador (hx,hy ∈ {-1,0,1}) hasta (px,py). */
export function redimensionar(m, hx, hy, px, py, proporcional, min = 8) {
  const [lx, ly] = aLocal(m, px, py);
  let w = hx ? Math.max(min, hx * lx + m.w / 2) : m.w, h = hy ? Math.max(min, hy * ly + m.h / 2) : m.h;
  if (proporcional && hx && hy) {
    const k = Math.max(w / m.w, h / m.h);
    w = m.w * k; h = m.h * k;
  }
  const [x, y] = aMundo(m, hx * (w - m.w) / 2, hy * (h - m.h) / 2);
  return { x, y, w, h };
}

// ---------------------------------------------------------------- recorte
/** Posición en la imagen original (0..1) -> pizarra. */
export function fracAMundo(it, fx, fy) {
  const [rx, ry, rw, rh] = it.rec;
  return aMundo(it, ((fx - rx) / rw - 0.5) * it.w * (it.ex || 1), ((fy - ry) / rh - 0.5) * it.h * (it.ey || 1));
}

export function mundoAFrac(it, x, y) {
  const [rx, ry, rw, rh] = it.rec, [lx, ly] = aLocal(it, x, y);
  return [rx + (lx * (it.ex || 1) / it.w + 0.5) * rw, ry + (ly * (it.ey || 1) / it.h + 0.5) * rh];
}

/** Aplica un recorte nuevo sin que la imagen se mueva ni cambie de escala. */
export function recortar(it, rec) {
  const [x, y] = fracAMundo(it, rec[0] + rec[2] / 2, rec[1] + rec[3] / 2);
  return { ...it, x, y, w: it.w * rec[2] / it.rec[2], h: it.h * rec[3] / it.rec[3], rec };
}

// ---------------------------------------------------------------- hojas
/** Hojas de w×h (rejilla desde 0,0) que tienen algo, en orden de lectura: [[col,fila]…]. */
export function hojasConContenido(items, w, h) {
  const v = new Set();
  const pon = b => {
    for (let j = Math.floor(b[1] / h); j <= Math.floor(b[3] / h); j++)
      for (let i = Math.floor(b[0] / w); i <= Math.floor(b[2] / w); i++) v.add(`${i},${j}`);
  };
  for (const it of items) {
    if (it.t !== 'trazo' || it.p.length === 2) { pon(caja(it)); continue; }
    for (let i = 0; i + 3 < it.p.length; i += 2) { // por tramos: una diagonal no llena hojas vacías
      const n = Math.ceil(Math.hypot(it.p[i + 2] - it.p[i], it.p[i + 3] - it.p[i + 1]) / 100) || 1;
      for (let k = 0; k <= n; k++) {
        const x = it.p[i] + (it.p[i + 2] - it.p[i]) * k / n, y = it.p[i + 1] + (it.p[i + 3] - it.p[i + 1]) * k / n;
        v.add(`${Math.floor(x / w)},${Math.floor(y / h)}`);
      }
    }
  }
  return [...v].map(s => s.split(',').map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

// ---------------------------------------------------------------- color
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255);

export function luminancia(c) {
  const [r, g, b] = rgb(c).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const vistos = new Map();
/** Color con el que se ve una tinta en cada tema: si no se distinguiría del fondo, se aclara u oscurece. */
export function tinta(c, oscuro) {
  const k = c + oscuro;
  if (!vistos.has(k)) vistos.set(k, calcularTinta(c, oscuro));
  return vistos.get(k);
}

function calcularTinta(c, oscuro) {
  const L = luminancia(c);
  if (oscuro ? L > 0.2 : L < 0.75) return c;
  const [r, g, b] = rgb(c), max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  let l2 = 1 - l;
  for (let i = 0; i < 20; i++) {
    const hex = hslHex(h, s, l2), L2 = luminancia(hex);
    if (oscuro ? L2 > 0.2 : L2 < 0.75) return hex;
    l2 += oscuro ? 0.04 : -0.04;
  }
  return oscuro ? '#ffffff' : '#000000';
}

function hslHex(h, s, l) {
  l = Math.max(0, Math.min(1, l));
  const f = n => { const k = (n + h * 2) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return '#' + [f(0), f(8), f(4)].map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
}
