// node --test tests/pizarra.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Los módulos se cargan así para no necesitar un package.json solo por los tests.
const url = (f, ...cambios) => {
  let s = readFileSync(new URL(`../pizarra/web/js/${f}`, import.meta.url), 'utf8');
  for (const [a, b] of cambios) s = s.replace(a, b);
  return `data:text/javascript;base64,${Buffer.from(s).toString('base64')}`;
};
const uG = url('geometria.js');
const G = await import(uG);
const { PDF } = await import(url('pdf.js', ['./geometria.js', uG]));
const trazo = (p, w = 2, x = {}) => ({ id: 'a', t: 'trazo', c: '#1b1f24', w, p, ...x });
const cerca = (a, b, e = 0.02) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < e, `${a} ≠ ${b}`));

test('la goma parcial parte una recta por el sitio exacto', () => {
  const r = G.borrarParte(trazo([0, 0, 100, 0]), 50, 0, 9); // radio efectivo 9 + 1
  assert.equal(r.length, 2);
  cerca(r[0], [0, 0, 40, 0]); cerca(r[1], [60, 0, 100, 0]);
});
test('la goma parcial: no toca, borra el final, borra todo', () => {
  assert.equal(G.borrarParte(trazo([0, 0, 100, 0]), 50, 30, 9), null);
  const r = G.borrarParte(trazo([0, 0, 50, 0, 100, 0]), 100, 0, 9);
  assert.equal(r.length, 1); cerca(r[0], [0, 0, 50, 0, 90, 0]);
  assert.deepEqual(G.borrarParte(trazo([0, 0, 3, 0]), 1, 0, 20), []);
  assert.deepEqual(G.borrarParte(trazo([5, 5]), 5, 5, 3), []);
});
test('la goma de trazo entero detecta un cruce rápido entre dos puntos', () => {
  assert.ok(G.tocaTrazo(trazo([0, 0, 100, 0]), 50, -80, 50, 80, 1));
  assert.ok(!G.tocaTrazo(trazo([0, 0, 100, 0]), 120, -80, 120, 80, 1));
});
test('recortar no mueve la imagen, ni girada ni reflejada', () => {
  const it = { t: 'imagen', x: 50, y: 20, w: 200, h: 100, g: 0.7, rec: [0, 0, 1, 1], ex: -1, ey: 1 };
  const r = G.recortar(it, [0.2, 0.1, 0.5, 0.6]);
  for (const f of [[0.2, 0.1], [0.7, 0.7], [0.4, 0.3]]) cerca(G.fracAMundo(it, ...f), G.fracAMundo(r, ...f));
  cerca(G.mundoAFrac(r, ...G.fracAMundo(r, 0.33, 0.44)), [0.33, 0.44]);
  cerca([r.w, r.h], [100, 60]);
});
test('al redimensionar, la esquina contraria no se mueve', () => {
  const m = { x: 10, y: 10, w: 100, h: 50, g: 0.5 };
  const r = G.redimensionar(m, 1, 1, ...G.aMundo(m, 90, 70), true);
  cerca(G.aMundo(m, -50, -25), G.aMundo({ ...r, g: 0.5 }, -r.w / 2, -r.h / 2));
  assert.ok(Math.abs(r.w / r.h - 2) < 1e-9);
});
test('un lazo coge lo que queda dentro', () => {
  const pol = [0, 0, 100, 0, 100, 100, 0, 100];
  assert.ok(G.enLazo(trazo([10, 10, 90, 90]), pol));
  assert.ok(!G.enLazo(trazo([90, 90, 300, 300]), pol));
});
test('la tinta se distingue del papel en los dos temas', () => {
  for (const c of ['#1b1f24', '#1d4fd7', '#d62f2f', '#ffffff', '#f4c20d', '#0f8a5f', '#000000', '#000080', '#ffff00']) {
    assert.ok(G.luminancia(G.tinta(c, true)) > 0.2, c); assert.ok(G.luminancia(G.tinta(c, false)) < 0.75, c);
  }
  assert.equal(G.tinta('#d62f2f', false), '#d62f2f');
});
test('hojas A4 con contenido, sin hojas en blanco', () => {
  assert.deepEqual(G.hojasConContenido([trazo([10, 10, 20, 20]), trazo([10, 2300, 20, 2310])], 794, 1123), [[0, 0], [0, 2]]);
});
test('diferencia reconstruye cualquier cambio y es pequeña', () => {
  const aplicar = (a, ops) => { const o = []; let i = 0; for (const [t, v] of ops) { if (t === '+') o.push(...v); else { if (t === '=') o.push(...a.slice(i, i + v)); i += v; } } assert.equal(i, a.length); return o; };
  let s = 7; const az = n => (s = (s * 16807) % 2147483647) % n;
  for (let k = 0; k < 400; k++) {
    const a = Array.from({ length: az(15) }, () => ({}));
    let b = [...a];
    for (let m = az(5); m >= 0; m--) { const i = az(b.length + 1); [() => b.splice(i, 1), () => b.splice(i, 0, {}, {}), () => b.push(...b.splice(i, 1)), () => b.unshift(...b.splice(i, 1))][az(4)](); }
    assert.deepEqual(aplicar(a, G.diferencia(a, b)).map(x => b.indexOf(x)), b.map((_, i) => i));
  }
  const a = Array.from({ length: 1000 }, (_, i) => ({ i }));
  assert.equal(G.diferencia(a, [a[999], ...a.slice(0, 999)]).filter(o => o[0] === '+')[0][1].length, 1);
  assert.equal(G.diferencia(a, [...a.slice(1), a[0]]).filter(o => o[0] === '+')[0][1].length, 1);
});
test('el PDF tiene la tabla de posiciones correcta', async () => {
  const pdf = new PDF('Ñandú'); pdf.pagina(100, 100, 0, 0, 1).trazo(trazo([0, 0, 5, 5, 10, 0]), '#ff0000');
  const s = Buffer.from(await pdf.bytes()).toString('latin1');
  const x = +s.match(/startxref\n(\d+)/)[1]; assert.ok(s.startsWith('xref', x));
  [...s.slice(x).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, +m[1])));
});
