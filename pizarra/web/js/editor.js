// Editor de una pizarra.
import * as G from './geometria.js';
import * as P from './pintar.js';
import { api } from './api.js';
import { h, boton, aviso, dialogo, globo, cerrarGlobo, opciones, campo, descargar, ICONOS } from './ui.js';

export const COLORES = [
  ['#1b1f24', 'Negro (blanco en tema oscuro)'], ['#6b7280', 'Gris'], ['#1d4fd7', 'Azul'], ['#0e8fc4', 'Celeste'],
  ['#0f8a5f', 'Verde'], ['#d62f2f', 'Rojo'], ['#e0701a', 'Naranja'], ['#f4c20d', 'Amarillo'], ['#7b3fd1', 'Morado'], ['#d63a8c', 'Rosa'],
];
export const LAPICES = [
  { c: '#1b1f24', w: 2.5 }, { c: '#1d4fd7', w: 2.5 }, { c: '#d62f2f', w: 2.5 }, { c: '#0f8a5f', w: 2.5 }, { c: '#f4c20d', w: 18, hl: 1 },
];
const FIGURAS = { linea: 'Línea', flecha: 'Flecha', rect: 'Rectángulo', elipse: 'Elipse' };
const HISTORIAL = 300, TIRADOR = 13, Z_MIN = 0.1, Z_MAX = 8;
const nuevoId = () => crypto.randomUUID().slice(0, 13);
let portapapeles = null; // copia interna; también vale entre pizarras

export function abrirEditor(raiz, doc, aj, { guardarAjustes, cambiarTema, salir }) {
  // ------------------------------------------------------------ estado
  let items = doc.contenido.items, fondo = doc.contenido.fondo || 'cuadros', hojas = doc.contenido.hojas || '';
  let rev = doc.rev, nombre = doc.nombre;
  let herr = 'lapiz', previa = 'lapiz', figura = 'linea';
  let sel = new Set(), gesto = null, corte = null, textoAbierto = null;
  let puntero = null, espacio = false;
  const atras = [], adelante = [];
  const claveVista = `pizarra-vista-${doc.id}`;
  let vista = { x: -40, y: -80, z: 1 };
  try { vista = { ...vista, ...JSON.parse(localStorage.getItem(claveVista)) }; } catch { /* vista por defecto */ }
  const fin = new AbortController(), en = (o, t, f, x) => o.addEventListener(t, f, { signal: fin.signal, ...x });
  const oscuro = () => document.documentElement.dataset.tema === 'oscuro';
  const lapiz = () => aj.lapices[aj.lapiz] || aj.lapices[0];

  // ------------------------------------------------------------ interfaz
  const base = h('canvas'), vivo = h('canvas', { class: 'vivo', tabindex: '0', 'aria-label': 'Pizarra' });
  const estado = h('span', { class: 'estado', 'aria-live': 'polite' }, 'Guardado');
  const entradaNombre = h('input', { class: 'nombre', value: nombre, 'aria-label': 'Nombre de la pizarra', maxlength: 120, spellcheck: 'false' });
  const bDeshacer = boton('deshacer', 'Deshacer (Ctrl+Z)', () => deshacer()), bRehacer = boton('rehacer', 'Rehacer (Ctrl+Mayús+Z)', () => rehacer());
  const muelle = h('div', { class: 'muelle', role: 'toolbar', 'aria-label': 'Herramientas' });
  const barraSel = h('div', { class: 'barra-sel', role: 'toolbar', 'aria-label': 'Selección', hidden: true });
  const zoomTxt = h('button', { type: 'button', class: 'zoom-valor', title: 'Ver todo (Ctrl+0)', onclick: () => verTodo() });
  const bTema = boton(oscuro() ? 'sol' : 'luna', 'Tema claro u oscuro', () => { cambiarTema(); bTema.innerHTML = ICONOS[oscuro() ? 'sol' : 'luna']; pintarMuelle(); repintar(); });
  const ed = h('div', { class: 'editor' }, base, vivo,
    h('div', { class: 'grupo arriba-izq' }, boton('volver', 'Volver a mis pizarras', () => volver()), entradaNombre, estado),
    h('div', { class: 'grupo arriba-der' },
      boton('papel', 'Papel', e => menuPapel(e.currentTarget)), boton('exportar', 'Exportar (Ctrl+E)', () => exportar()), bTema,
      boton('ocultar', 'Ocultar botones para dar clase (F)', () => limpiar()), boton('ayuda', 'Atajos (?)', () => ayuda())),
    muelle, barraSel,
    h('div', { class: 'grupo zoom' }, boton('menos', 'Alejar (-)', () => zoom(1 / 1.25)), zoomTxt, boton('mas', 'Acercar (+)', () => zoom(1.25))),
    boton('ocultar', 'Mostrar botones (F)', () => limpiar(), { class: 'icono mostrar' }));
  raiz.replaceChildren(ed);
  document.title = `${nombre} · Pizarra`;

  function pintarMuelle() {
    const b = (ic, t, id, clic) => boton(ic, t, clic || (() => usar(id)), { 'aria-pressed': String(herr === id) });
    muelle.replaceChildren(
      h('div', { class: 'tramo' }, bDeshacer, bRehacer),
      h('div', { class: 'tramo' }, b('seleccionar', 'Seleccionar (V)', 'seleccionar'), b('mano', 'Mover la pizarra (H o espacio)', 'mano')),
      h('div', { class: 'tramo lapices' }, aj.lapices.map((l, i) => h('button', {
        type: 'button', class: 'lapiz', style: `--tinta:${l.hl ? l.c : G.tinta(l.c, oscuro())}`,
        title: `${l.hl ? 'Subrayador' : 'Lápiz'} ${i + 1} (${i + 1}). Pulsa otra vez para cambiarlo`, 'aria-label': `${l.hl ? 'Subrayador' : 'Lápiz'} ${i + 1}`,
        'aria-pressed': String(herr === 'lapiz' && aj.lapiz === i), html: svgLapiz(l),
        onclick: e => { if (herr === 'lapiz' && aj.lapiz === i) menuLapiz(e.currentTarget, i); else { aj.lapiz = i; guardarAjustes(); usar('lapiz'); } },
      })), aj.lapices.length < 9 && boton('mas', 'Añadir un lápiz', () => {
        aj.lapices.push({ c: COLORES[aj.lapices.length % COLORES.length][0], w: 2.5 }); aj.lapiz = aj.lapices.length - 1;
        guardarAjustes(); usar('lapiz'); menuLapiz(muelle.querySelectorAll('.lapiz')[aj.lapiz], aj.lapiz);
      })),
      h('div', { class: 'tramo' }, ['gomaTrazo', 'gomaParte'].map(t => b(t, t === 'gomaTrazo' ? 'Goma: borra el trazo entero (E)' : 'Goma: borra solo por donde pasa (Mayús+E)', t,
        e => herr === t ? menuGoma(e.currentTarget) : usar(t)))),
      h('div', { class: 'tramo' },
        boton(herr === 'figura' ? figura : 'figuras', 'Figuras', e => menuFiguras(e.currentTarget), { 'aria-pressed': String(herr === 'figura') }),
        b('texto', 'Texto (T)', 'texto'), boton('imagen', 'Insertar imagen (o pega con Ctrl+V)', () => elegirImagen())));
    cursor();
  }

  function svgLapiz(l) {
    const g = Math.min(1, l.w / (l.hl ? 40 : 14)); // el grosor se nota en la punta
    return l.hl
      ? '<svg viewBox="0 0 28 60"><path class="cuerpo" d="M4 60V26l4-7h12l4 7v34z"/><path class="punta" d="M9 19V8l10-4v15z"/><path class="banda" d="M4 34h20v7H4z"/></svg>'
      : `<svg viewBox="0 0 28 60"><path class="cuerpo" d="M5 60V26L${11 - g * 3} 12h${6 + g * 6}L23 26v34z"/><path class="punta" d="M${11 - g * 3} 12Q14 ${3 - g} ${17 + g * 3} 12z"/><path class="banda" d="M5 34h18v7H5z"/></svg>`;
  }

  function usar(id) {
    if (corte) cerrarCorte(true);
    if (!esGoma(herr) && esGoma(id)) previa = herr;
    if (esGoma(id)) { aj.goma = id; guardarAjustes(); }
    herr = id;
    if (id !== 'seleccionar') sel.clear();
    pintarMuelle(); pedir();
  }
  const esGoma = t => t === 'gomaTrazo' || t === 'gomaParte';
  const alternarGoma = () => usar(esGoma(herr) ? previa : aj.goma || 'gomaTrazo');

  function cursor() {
    let c = 'crosshair';
    if (herr === 'mano' || espacio) c = gesto?.pan ? 'grabbing' : 'grab';
    else if (herr === 'seleccionar') c = 'default';
    else if (herr === 'texto') c = 'text';
    else if (esGoma(herr)) c = 'none';
    else if (herr === 'lapiz') {
      const l = lapiz(), r = Math.max(2.5, Math.min(30, l.w * vista.z / 2)), t = Math.ceil(r + 2) * 2;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${t}" height="${t}"><circle cx="${t / 2}" cy="${t / 2}" r="${r}" fill="${l.hl ? l.c : G.tinta(l.c, oscuro())}" fill-opacity="${l.hl ? 0.5 : 1}" stroke="${oscuro() ? '#000' : '#fff'}"/></svg>`;
      c = `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${t / 2} ${t / 2}, crosshair`;
    }
    vivo.style.cursor = c;
  }

  // ------------------------------------------------------------ menús
  function menuLapiz(ancla, i) {
    const l = aj.lapices[i];
    const cambio = o => { Object.assign(l, o); if (!l.hl) delete l.hl; guardarAjustes(); pintarMuelle(); muestra(); };
    const linea = h('div', { class: 'muestra' });
    const muestra = () => {
      const w = Math.min(34, l.w * vista.z);
      linea.innerHTML = `<svg viewBox="0 0 220 40"><path d="M20 24C50 0 74 42 110 20s62-14 90 2" fill="none" stroke-linecap="round" stroke="${l.hl ? l.c : G.tinta(l.c, oscuro())}" stroke-opacity="${l.hl ? 0.45 : 1}" stroke-width="${w}"/></svg>`;
      for (const b of paleta.querySelectorAll('.color')) b.setAttribute('aria-pressed', String(b.dataset.c === l.c));
    };
    const grosor = h('input', { type: 'range', min: 0, max: 100, 'aria-label': 'Grosor', value: aPaso(l.w), oninput: e => cambio({ w: dePaso(+e.target.value) }) });
    const paleta = h('div', { class: 'paleta' }, COLORES.map(([c, t]) => h('button', {
      type: 'button', class: 'color', 'data-c': c, title: t, 'aria-label': t, style: `--c:${G.tinta(c, oscuro())}`, onclick: () => cambio({ c }),
    })), h('label', { class: 'color otro', title: 'Otro color' }, h('input', { type: 'color', value: l.c, 'aria-label': 'Otro color', oninput: e => cambio({ c: e.target.value }) })));
    globo(ancla, [
      opciones('Tipo', [['', 'Lápiz'], ['hl', 'Subrayador']], l.hl ? 'hl' : '', v => { cambio(v ? { hl: 1, w: Math.max(l.w, 14) } : { hl: 0, w: Math.min(l.w, 6) }); grosor.value = aPaso(l.w); }),
      linea, campo('Grosor', grosor), paleta,
      aj.lapices.length > 1 && h('button', { type: 'button', class: 'texto peligro', onclick: () => { aj.lapices.splice(i, 1); aj.lapiz = Math.max(0, i - 1); guardarAjustes(); cerrarGlobo(); pintarMuelle(); } }, 'Quitar este lápiz'),
    ]);
    muestra();
  }
  // Escala no lineal: más precisión en los grosores finos.
  const aPaso = w => Math.round(Math.sqrt((w - 0.8) / 39.2) * 100), dePaso = v => Math.round((0.8 + 39.2 * (v / 100) ** 2) * 10) / 10;

  function menuGoma(ancla) {
    globo(ancla, campo('Tamaño de la goma', h('input', {
      type: 'range', min: 4, max: 60, value: aj.radioGoma, 'aria-label': 'Tamaño de la goma',
      oninput: e => { aj.radioGoma = +e.target.value; guardarAjustes(); puntero = [innerWidth / 2, innerHeight / 2]; pintarVivo(); },
    })));
  }

  function menuFiguras(ancla) {
    const g = globo(ancla, [opciones('Figura', Object.entries(FIGURAS), herr === 'figura' ? figura : null, v => { figura = v; cerrarGlobo(); usar('figura'); }, true),
      h('p', { class: 'nota' }, 'Usa el color y el grosor del lápiz elegido. Con Mayús salen cuadrados, círculos y ángulos rectos.')]);
    if (g) g.querySelector('button').focus();
  }

  function menuPapel(ancla) {
    globo(ancla, [
      campo('Fondo', opciones('Fondo', [['cuadros', 'Cuadros'], ['puntos', 'Puntos'], ['rayas', 'Rayas'], ['liso', 'Liso']], fondo, v => { fondo = v; repintar(); sucio(); })),
      campo('Marcar hojas A4', opciones('Marcar hojas A4', [['', 'No'], ['v', 'Verticales'], ['h', 'Horizontales']], hojas, v => { hojas = v; repintar(); sucio(); })),
      h('p', { class: 'nota' }, 'La pizarra no tiene límites. Las marcas enseñan por dónde se cortará al exportar a PDF en hojas A4.')]);
  }

  async function exportar() {
    if (!items.length) return aviso('La pizarra está vacía: no hay nada que exportar.');
    const op = { formato: 'pdf', paginas: hojas || 'una', tema: 'claro', cuadricula: false, soloSel: false, ...aj.exportar, soloSel: sel.size > 0 };
    if (hojas) op.paginas = hojas;
    const cuerpo = h('div', { class: 'exportar' });
    const pinta = () => cuerpo.replaceChildren(
      campo('Formato', opciones('Formato', [['pdf', 'PDF'], ['png', 'PNG'], ['svg', 'SVG']], op.formato, v => { op.formato = v; if (v === 'pdf' && op.tema === 'transparente') op.tema = 'claro'; pinta(); })),
      op.formato === 'pdf' ? campo('Páginas', opciones('Páginas', [['una', 'Todo en una'], ['v', 'A4 vertical'], ['h', 'A4 horizontal']], op.paginas, v => { op.paginas = v; })) : '',
      campo('Papel', opciones('Papel', [['claro', 'Blanco'], ['oscuro', 'Oscuro'], ...(op.formato === 'pdf' ? [] : [['transparente', 'Transparente']])], op.tema, v => { op.tema = v; })),
      op.formato === 'svg' ? '' : casilla(`Incluir el fondo (${{ cuadros: 'cuadros', puntos: 'puntos', rayas: 'rayas', liso: 'liso' }[fondo]})`, op.cuadricula, v => { op.cuadricula = v; }),
      sel.size ? casilla('Solo lo seleccionado', op.soloSel, v => { op.soloSel = v; }) : '');
    pinta();
    if (await dialogo('Exportar', cuerpo, [['Cancelar', ''], ['Exportar', 'si', 'principal']]) !== 'si') return;
    const { soloSel, ...recordar } = op;
    aj.exportar = recordar; guardarAjustes();
    const lista = soloSel ? items.filter(i => sel.has(i.id)) : items;
    const o = { tema: op.tema, fondo: op.cuadricula ? fondo : 'liso', hojas: op.paginas === 'una' ? '' : op.paginas, titulo: nombre };
    const a = aviso('Exportando…', null, null, true);
    try {
      const blob = await { pdf: P.exportarPDF, png: P.exportarPNG, svg: P.exportarSVG }[op.formato](lista, o);
      descargar(blob, `${nombre}.${op.formato}`);
      a.remove(); if (!window.pizarraEscritorio) aviso(`Descargado: ${nombre}.${op.formato}`);
    } catch (e) { a.remove(); aviso(`No se pudo exportar: ${e.message}`); }
  }
  const casilla = (t, v, f) => h('label', { class: 'casilla' }, h('input', { type: 'checkbox', checked: v, onchange: e => f(e.target.checked) }), t);

  function ayuda() {
    const f = (t, ...k) => h('tr', {}, h('td', {}, k.map((x, i) => [i ? ' ' : '', h('kbd', {}, x)])), h('td', {}, t));
    dialogo('Atajos', h('div', { class: 'ayuda' }, h('table', {},
      f('Deshacer', 'Ctrl+Z'), f('Rehacer', 'Ctrl+Mayús+Z'), f('Elegir lápiz', '1', '…', '9'), f('Goma, y otra vez para volver al lápiz', 'E', 'F9'),
      f('Goma que borra solo una parte', 'Mayús+E'), f('Seleccionar', 'V'), f('Mover la pizarra', 'espacio', 'rueda'), f('Acercar y alejar', 'Ctrl+rueda', '+', '-'), f('Ver todo', 'Ctrl+0'),
      f('Pegar una captura, copiar, cortar', 'Ctrl+V', 'Ctrl+C', 'Ctrl+X'), f('Duplicar lo seleccionado', 'Ctrl+D'), f('Seleccionar todo', 'Ctrl+A'),
      f('Borrar lo seleccionado', 'Supr'), f('Texto', 'T'), f('Exportar', 'Ctrl+E'), f('Ocultar los botones para dar clase', 'F')),
      h('p', { class: 'nota' }, 'Botones de la tableta Repaper: uno pone y quita la goma (F9) y el otro deshace (Ctrl+Z). Se cambian al arrancar el modo tableta, con --boton1 y --boton2.')),
    [['Cerrar', '', 'principal']]);
  }

  function limpiar() {
    const l = ed.classList.toggle('limpia');
    cerrarGlobo();
    if (l) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen();
    vivo.focus();
  }
  en(document, 'fullscreenchange', () => { if (!document.fullscreenElement) ed.classList.remove('limpia'); });

  // ------------------------------------------------------------ pintar
  const cb = base.getContext('2d'), cv = vivo.getContext('2d');
  let ancho = 0, alto = 0, dpr = 1, pendBase = false, pendVivo = false;

  function medidas() {
    dpr = devicePixelRatio || 1; ancho = innerWidth; alto = innerHeight;
    for (const c of [base, vivo]) { c.width = Math.round(ancho * dpr); c.height = Math.round(alto * dpr); }
    repintar();
  }
  const visible = () => [vista.x, vista.y, vista.x + ancho / vista.z, vista.y + alto / vista.z];
  const aPiz = (x, y) => [vista.x + x / vista.z, vista.y + y / vista.z];
  const aPan = (x, y) => [(x - vista.x) * vista.z, (y - vista.y) * vista.z];

  // Para que no se note cuánto hay escrito, la pizarra se guarda ya pintada en `foto` y solo se
  // rehace lo que cambia: la zona de un trazo borrado, la franja que asoma al moverse… Al ampliar
  // se enseña la foto estirada y la nueva se pinta por trozos, sin parar el lápiz.
  let foto = document.createElement('canvas'), cf = foto.getContext('2d'), vf = null, mala = true, trabajo = null, temporizadorFoto = 0;
  let zonas = [], ocultos = new Set();
  const TROZO = 30000; // puntos de trazo por fotograma

  function pedir() { if (!pendBase) { pendBase = true; requestAnimationFrame(pintarBase); } }
  function repintar() { mala = true; trabajo = null; pedir(); }
  function repintarZona(b) { if (b) { zonas.push(b); pedir(); } }
  function repintarCambio(antes, ahora) {
    const c = G.cambiados(antes, ahora);
    if (c.length < 12) c.forEach(i => repintarZona(G.caja(i))); else repintarZona(G.cajaDe(c));
  }
  /** Oculta unos elementos (porque se están moviendo, recortando…) o vuelve a mostrarlos. */
  function ocultar(ids) {
    const b = G.cajaDe(items.filter(i => ocultos.has(i.id) || ids.has(i.id)));
    ocultos = ids; repintarZona(b);
  }

  const peso = i => i.t === 'trazo' ? i.p.length / 2 : 200;
  function pesoDe(b) { let n = 0; for (const i of items) if (G.seCruzan(G.caja(i), b)) n += peso(i); return n; }
  const ponerEn = (c, v) => c.setTransform(dpr * v.z, 0, 0, dpr * v.z, -v.x * v.z * dpr, -v.y * v.z * dpr);

  function zonaFoto(c, v, b) {
    const k = v.z * dpr, x0 = Math.max(0, Math.floor((b[0] - v.x) * k) - 2), y0 = Math.max(0, Math.floor((b[1] - v.y) * k) - 2);
    const x1 = Math.min(foto.width, Math.ceil((b[2] - v.x) * k) + 2), y1 = Math.min(foto.height, Math.ceil((b[3] - v.y) * k) + 2);
    if (x1 <= x0 || y1 <= y0) return;
    const r = [v.x + x0 / k, v.y + y0 / k, v.x + x1 / k, v.y + y1 / k], o = oscuro();
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0); c.beginPath(); c.rect(x0, y0, x1 - x0, y1 - y0); c.clip();
    c.fillStyle = P.PAPEL[o ? 'oscuro' : 'claro']; c.fillRect(x0, y0, x1 - x0, y1 - y0);
    ponerEn(c, v);
    P.pintarFondo(c, fondo, v.z, r, o);
    for (const it of items) if (!ocultos.has(it.id) && G.seCruzan(G.caja(it), r)) P.pintarItem(c, it, o, () => repintarZona(G.caja(it)), v.z);
    if (hojas) P.pintarHojas(c, hojas, v.z, r, o);
    c.restore();
  }

  function moverFoto() {
    const k = vf.z * dpr, dx = Math.round((vf.x - vista.x) * k), dy = Math.round((vf.y - vista.y) * k), W = foto.width, H = foto.height;
    if (!dx && !dy) { vf = vista; return; }
    cf.setTransform(1, 0, 0, 1, 0, 0);
    cf.globalCompositeOperation = 'copy'; cf.drawImage(foto, dx, dy); cf.globalCompositeOperation = 'source-over';
    vf = vista;
    const z = (x0, y0, x1, y1) => zonaFoto(cf, vf, [vf.x + x0 / k, vf.y + y0 / k, vf.x + x1 / k, vf.y + y1 / k]);
    if (dx) z(dx > 0 ? 0 : W + dx, 0, dx > 0 ? dx : W, H);
    if (dy) z(0, dy > 0 ? 0 : H + dy, W, dy > 0 ? dy : H);
  }

  function empezarTrabajo() {
    if (fin.signal.aborted) return;
    const c = document.createElement('canvas'); c.width = foto.width; c.height = foto.height;
    const ctx = c.getContext('2d'), v = visible(), o = oscuro();
    ctx.fillStyle = P.PAPEL[o ? 'oscuro' : 'claro']; ctx.fillRect(0, 0, c.width, c.height);
    ponerEn(ctx, vista); P.pintarFondo(ctx, fondo, vista.z, v, o);
    trabajo = { c, ctx, vista, items, ocultos, o, i: 0, cola: items.filter(i => !ocultos.has(i.id) && G.seCruzan(G.caja(i), v)) };
    pedir();
  }
  function seguirTrabajo() {
    const t = trabajo;
    if (t.vista !== vista) { trabajo = null; return; }
    for (let n = 0; t.i < t.cola.length && n < TROZO; t.i++) { const it = t.cola[t.i]; n += peso(it); P.pintarItem(t.ctx, it, t.o, () => repintarZona(G.caja(it)), t.vista.z); }
    if (t.i < t.cola.length) return pedir();
    if (hojas) P.pintarHojas(t.ctx, hojas, vista.z, visible(), t.o);
    foto = t.c; cf = t.ctx; vf = t.vista; trabajo = null; mala = t.ocultos !== ocultos;
    if (t.items !== items) repintarCambio(t.items, items); // lo escrito mientras tanto
  }

  function pintarBase() {
    if (!pendBase || fin.signal.aborted) return;
    pendBase = false;
    if (trabajo) seguirTrabajo();
    const v = visible();
    if (!trabajo && (mala || vf.z !== vista.z || Math.abs(vf.x - vista.x) * vista.z >= ancho || Math.abs(vf.y - vista.y) * vista.z >= alto)) {
      if (pesoDe(v) <= TROZO || foto.width !== base.width || foto.height !== base.height) {
        foto.width = base.width; foto.height = base.height; vf = vista; zonas = []; mala = false;
        zonaFoto(cf, vf, v);
      } else if (mala) empezarTrabajo();
      else { clearTimeout(temporizadorFoto); temporizadorFoto = setTimeout(empezarTrabajo, 90); }
    } else if (vf.z === vista.z && !trabajo) moverFoto();
    const z = zonas; zonas = [];
    if (z.reduce((n, b) => n + pesoDe(b), 0) > 2 * TROZO) { if (!trabajo) { mala = true; pedir(); } }
    else for (const b of z) zonaFoto(cf, vf, b);
    cb.setTransform(1, 0, 0, 1, 0, 0);
    if (vf === vista) cb.drawImage(foto, 0, 0);
    else {
      cb.fillStyle = P.PAPEL[oscuro() ? 'oscuro' : 'claro']; cb.fillRect(0, 0, base.width, base.height);
      ponerEn(cb, vista); P.pintarFondo(cb, fondo, vista.z, v, oscuro());
      cb.setTransform(1, 0, 0, 1, 0, 0);
      const k = vista.z / vf.z;
      cb.drawImage(foto, (vf.x - vista.x) * vista.z * dpr, (vf.y - vista.y) * vista.z * dpr, foto.width * k, foto.height * k);
    }
    zoomTxt.textContent = `${Math.round(vista.z * 100)} %`;
    bDeshacer.disabled = !atras.length; bRehacer.disabled = !adelante.length;
    pintarVivoYa();
  }
  function pintarVivo() { if (!pendVivo) { pendVivo = true; requestAnimationFrame(() => pendVivo && pintarVivoYa()); } }
  function pintarVivoYa() {
    pendVivo = false;
    cv.setTransform(1, 0, 0, 1, 0, 0); cv.clearRect(0, 0, vivo.width, vivo.height);
    ponerEn(cv, vista);
    gesto?.pintar?.(cv);
    if (corte) pintarCorte();
    else if (sel.size) pintarSeleccion();
    if (puntero && !gesto?.pan && !espacio && (esGoma(herr) || gesto?.goma)) {
      const [x, y] = aPiz(...puntero);
      cv.beginPath(); cv.arc(x, y, aj.radioGoma / vista.z, 0, 7);
      cv.fillStyle = 'rgba(128,140,136,.18)'; cv.fill();
      cv.lineWidth = 1.5 / vista.z; cv.strokeStyle = oscuro() ? '#dfe8e4' : '#44504c'; cv.stroke();
    }
    colocarBarra();
  }

  // ------------------------------------------------------------ vista
  function ponerVista(x, y, z) {
    const cambioZ = z !== vista.z, k = z * dpr;
    vista = { x: Math.round(x * k) / k, y: Math.round(y * k) / k, z }; // a píxeles enteros, para reutilizar lo pintado
    localStorage.setItem(claveVista, JSON.stringify(vista));
    if (cambioZ) cursor();
    if (textoAbierto) textoAbierto.colocar();
    pedir();
  }
  function zoom(f, px = ancho / 2, py = alto / 2) {
    const z = Math.max(Z_MIN, Math.min(Z_MAX, vista.z * f)), [x, y] = aPiz(px, py);
    ponerVista(x - px / z, y - py / z, z);
  }
  function verTodo() {
    const b = G.cajaDe(items);
    if (!b) return ponerVista(-40, -80, 1);
    const z = Math.max(Z_MIN, Math.min(1.5, (ancho - 80) / (b[2] - b[0]), (alto - 200) / (b[3] - b[1])));
    ponerVista((b[0] + b[2]) / 2 - ancho / 2 / z, (b[1] + b[3]) / 2 - (alto - 40) / 2 / z, z);
  }
  en(vivo, 'wheel', e => {
    e.preventDefault();
    const k = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? alto : 1;
    if (e.ctrlKey || e.metaKey) return zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * k)) * 0.0022), e.clientX, e.clientY);
    const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
    ponerVista(vista.x + dx * k / vista.z, vista.y + dy * k / vista.z, vista.z);
  }, { passive: false });

  // ------------------------------------------------------------ cambios e historial
  function apuntar(antes) {
    atras.push(antes);
    if (atras.length > HISTORIAL) atras.shift();
    adelante.length = 0;
    sucio();
  }
  function cambiar(nuevos) { const antes = items; items = nuevos; apuntar(antes); repintarCambio(antes, items); }
  const sustituir = f => items.map(i => sel.has(i.id) ? f(i) : i);

  function ir(de, a) {
    if (gesto) { gesto.cancelar?.(); gesto = null; pedir(); return; } // deshacer a medio trazo lo descarta
    if (corte) return cerrarCorte(false);
    if (!de.length) return;
    const antes = items;
    a.push(items); items = de.pop();
    const hay = new Set(items.map(i => i.id));
    sel = new Set([...sel].filter(i => hay.has(i)));
    sucio(); repintarCambio(antes, items); pedir();
  }
  const deshacer = () => ir(atras, adelante), rehacer = () => ir(adelante, atras);

  // ------------------------------------------------------------ gestos
  const dedos = new Map();
  en(vivo, 'pointerdown', e => {
    vivo.focus({ preventScroll: true });
    if (textoAbierto) { textoAbierto.cerrar(); if (herr === 'texto') return; }
    if (e.pointerType === 'touch') { dedos.set(e.pointerId, [e.clientX, e.clientY]); vivo.setPointerCapture(e.pointerId); return empezarDedos(); }
    if (gesto) return;
    // Lápices con botón o goma propios: borran mientras se mantienen pulsados.
    const gomaLapiz = e.pointerType === 'pen' && (e.button === 5 || e.button === 2);
    if (e.button > 1 && !gomaLapiz) return;
    e.preventDefault();
    vivo.setPointerCapture(e.pointerId);
    puntero = [e.clientX, e.clientY];
    const p = aPiz(...puntero);
    if (e.button === 1 || espacio || herr === 'mano') gesto = gPan(e);
    else if (gomaLapiz || esGoma(herr)) gesto = gGoma(p, gomaLapiz ? aj.goma || 'gomaTrazo' : herr);
    else if (corte) gesto = gCorte(p);
    else if (herr === 'lapiz') gesto = gLapiz(p);
    else if (herr === 'figura') gesto = gFigura(p);
    else if (herr === 'texto') gesto = { mover() {}, fin: q => escribir(null, q) }; // al soltar: si no, el clic le quita el foco
    else gesto = gSeleccion(p, e);
    if (gesto) gesto.id = e.pointerId;
    pintarVivo();
  });
  en(vivo, 'pointermove', e => {
    if (dedos.has(e.pointerId)) { dedos.set(e.pointerId, [e.clientX, e.clientY]); return moverDedos(); }
    puntero = [e.clientX, e.clientY];
    if (gesto && gesto.id === e.pointerId) {
      const todos = e.getCoalescedEvents?.() || [];
      for (const c of todos.length ? todos : [e]) gesto?.mover(aPiz(c.clientX, c.clientY), e);
      gesto?.trasMover?.();
    } else if (herr === 'seleccionar') vivo.style.cursor = cursorSeleccion(aPiz(...puntero));
    if (gesto || esGoma(herr)) pintarVivo();
  });
  const soltar = e => {
    if (dedos.delete(e.pointerId)) return empezarDedos();
    if (!gesto || gesto.id !== e.pointerId) return;
    const g = gesto; gesto = null;
    if (e.type === 'pointercancel') g.cancelar?.(); else g.fin?.(aPiz(e.clientX, e.clientY), e);
    if (g.pan) cursor();
    pintarVivo();
  };
  en(vivo, 'pointerup', soltar); en(vivo, 'pointercancel', soltar);
  en(vivo, 'pointerleave', () => { if (!gesto) { puntero = null; pintarVivo(); } });
  en(vivo, 'contextmenu', e => e.preventDefault());

  // Un dedo mueve la pizarra y dos además amplían: así la mano apoyada no pinta.
  let dedos0 = null;
  function empezarDedos() {
    const d = [...dedos.values()].slice(0, 2);
    dedos0 = d.length ? { d, vista } : null;
  }
  function moverDedos() {
    if (!dedos0) return;
    const d = [...dedos.values()].slice(0, 2), { d: a, vista: v } = dedos0;
    const centro = q => q.length > 1 ? [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2] : q[0];
    const lejos = q => Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]) || 1;
    const [ax, ay] = centro(a), [bx, by] = centro(d);
    const z = d.length > 1 ? Math.max(Z_MIN, Math.min(Z_MAX, v.z * lejos(d) / lejos(a))) : v.z;
    ponerVista(v.x + ax / v.z - bx / z, v.y + ay / v.z - by / z, z);
  }

  function gPan(e) {
    const v = vista, x = e.clientX, y = e.clientY;
    vivo.style.cursor = 'grabbing';
    return { pan: true, mover: (_, e) => ponerVista(v.x - (e.clientX - x) / v.z, v.y - (e.clientY - y) / v.z, v.z) };
  }

  const r2 = v => Math.round(v * 100) / 100;
  function gLapiz(p) {
    const l = lapiz(), it = { id: nuevoId(), t: 'trazo', c: l.c, w: l.w, p: p.map(r2) };
    if (l.hl) it.hl = 1;
    let [sx, sy] = p;
    const meter = (x, y, min) => {
      const q = it.p, n = q.length;
      if (Math.hypot(x - q[n - 2], y - q[n - 1]) * vista.z >= min) q.push(r2(x), r2(y));
    };
    return {
      mover([x, y]) { sx += (x - sx) * 0.6; sy += (y - sy) * 0.6; meter(sx, sy, 0.8); }, // quita el temblor
      pintar: c => P.pintarItem(c, { ...it }, oscuro()),
      fin([x, y]) {
        meter(x, y, 0.3);
        const antes = items; items = [...items, it]; apuntar(antes);
        // Lo nuevo va encima de todo: se añade sin repintar el resto.
        if (vf) { ponerEn(cf, vf); P.pintarItem(cf, it, oscuro()); }
        pedir();
      },
    };
  }

  function gFigura(p) {
    const l = lapiz(), it = { id: nuevoId(), t: 'trazo', c: l.c, w: l.w, recto: 1, p: [...p, ...p] };
    if (l.hl) it.hl = 1;
    let q = p;
    return {
      mover(a, e) { q = a; it.p = G.figura(figura, ...p, ...a, l.w, e.shiftKey); },
      pintar: c => P.pintarItem(c, { ...it }, oscuro()),
      fin() { if (Math.hypot(q[0] - p[0], q[1] - p[1]) * vista.z > 4) cambiar([...items, it]); },
    };
  }

  function gGoma(p, tipo) {
    const antes = items;
    let cola = [p];
    const quitar = (lista, a, b, r) => {
      if (tipo === 'gomaTrazo') return lista.filter(i => !G.tocaTrazo(i, ...a, ...b, r));
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (r / 2)));
      for (let k = 1; k <= n; k++) {
        const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n;
        lista = lista.flatMap(i => G.borrarParte(i, x, y, r)?.map(q => ({ ...i, id: nuevoId(), p: q })) || [i]);
      }
      return lista;
    };
    // Se borra una vez por aviso del puntero, mirando solo los trazos por los que pasa.
    const pasar = () => {
      const r = aj.radioGoma / vista.z, b = G.cajaPuntos(cola.flat(), r), tramos = cola.length > 1 ? cola.slice(1).map((q, i) => [cola[i], q]) : [[cola[0], cola[0]]];
      cola = [cola.at(-1)];
      const quedan = new Map();
      for (const i of items) if (i.t === 'trazo' && G.seCruzan(G.caja(i), b)) {
        let l = [i];
        for (const [x, y] of tramos) l = quitar(l, x, y, r);
        if (l.length !== 1 || l[0] !== i) quedan.set(i, l);
      }
      if (!quedan.size) return;
      items = items.flatMap(i => quedan.get(i) || [i]);
      for (const i of quedan.keys()) repintarZona(G.caja(i));
    };
    pasar();
    return {
      goma: true,
      mover(q) { cola.push(q); }, trasMover: pasar,
      fin() { if (items !== antes) { apuntar(antes); pedir(); } },
      cancelar() { const a = items; items = antes; repintarCambio(a, antes); },
    };
  }

  // ------------------------------------------------------------ selección
  let cache = [];
  function elegidos() {
    if (cache[0] !== items || cache[1] !== sel || cache[2] !== sel.size) cache = [items, sel, sel.size, items.filter(i => sel.has(i.id))];
    return cache[3];
  }
  const bloqueado = () => { const e = elegidos(); return e.length > 0 && e.every(i => i.bloq); };
  function marco(e = elegidos()) {
    if (e.length === 1 && e[0].t !== 'trazo') return { x: e[0].x, y: e[0].y, w: e[0].w, h: e[0].h, g: e[0].g || 0 };
    const b = G.cajaDe(e);
    return { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, w: b[2] - b[0], h: b[3] - b[1], g: 0 };
  }
  function tiradores(m, e = elegidos()) {
    const lados = e.every(i => i.t === 'trazo') || (e.length === 1 && e[0].t === 'imagen');
    const t = [];
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1], ...(lados ? [[0, -1], [1, 0], [0, 1], [-1, 0]] : [])])
      if ((i && j) || (i ? m.h : m.w) * vista.z > 44) t.push({ i, j, p: G.aMundo(m, i * m.w / 2, j * m.h / 2) });
    t.push({ giro: true, p: G.aMundo(m, 0, -m.h / 2 - 26 / vista.z) });
    return t;
  }
  function tiradorEn(p) {
    if (!sel.size || bloqueado()) return null;
    const m = marco();
    return tiradores(m).find(t => Math.hypot(t.p[0] - p[0], t.p[1] - p[1]) * vista.z <= TIRADOR);
  }
  const enMarco = p => { if (!sel.size) return false; const m = marco(), [x, y] = G.aLocal(m, ...p), d = 6 / vista.z; return Math.abs(x) <= m.w / 2 + d && Math.abs(y) <= m.h / 2 + d; };
  const itemEn = p => { for (let i = items.length - 1; i >= 0; i--) if (G.tocaPunto(items[i], ...p, 6 / vista.z)) return items[i]; return null; };
  const flechas = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
  const cursorTirador = (t, g) => t.giro ? 'grab' : flechas[((Math.round((Math.atan2(t.j, t.i) + g) / (Math.PI / 4)) % 4) + 4) % 4];
  function cursorSeleccion(p) {
    if (espacio) return 'grab';
    if (corte) { const t = tiradorCorte(p); return t ? cursorTirador(t, corte.it.g || 0) : 'move'; }
    const t = tiradorEn(p);
    return t ? cursorTirador(t, marco().g) : enMarco(p) && !bloqueado() ? 'move' : 'default';
  }

  function cuadrado(c, p, t = 9) {
    const s = t / vista.z;
    c.fillStyle = oscuro() ? '#17231f' : '#fff'; c.lineWidth = 1.8 / vista.z;
    c.beginPath(); c.rect(p[0] - s / 2, p[1] - s / 2, s, s); c.fill(); c.stroke();
  }
  const acento = () => oscuro() ? '#ffd15c' : '#0c7a5f';
  function perfil(c, puntos) { c.beginPath(); puntos.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.closePath(); c.stroke(); }

  function pintarSeleccion() {
    if (gesto && 'marco' in gesto && !gesto.marco && ocultos.size) return; // un grupo en movimiento: basta con verlo
    const m = gesto?.marco || marco(), bloq = bloqueado();
    cv.strokeStyle = acento(); cv.lineWidth = 1.5 / vista.z;
    if (bloq) cv.setLineDash([5 / vista.z, 5 / vista.z]);
    perfil(cv, G.esquinas(m)); cv.setLineDash([]);
    if (bloq || gesto) return;
    const ts = tiradores(m), g = ts.at(-1);
    cv.beginPath(); cv.moveTo(...G.aMundo(m, 0, -m.h / 2)); cv.lineTo(...g.p); cv.stroke();
    for (const t of ts) if (!t.giro) cuadrado(cv, t.p);
    cv.beginPath(); cv.arc(...g.p, 5.5 / vista.z, 0, 7); cv.fillStyle = acento(); cv.fill();
  }

  function gSeleccion(p, e) {
    const t = tiradorEn(p);
    if (t) return gTransformar(p, t);
    if (enMarco(p) && !e.shiftKey && !bloqueado()) return gMover(p);
    // Arrastrar sobre algo sin seleccionar hace un lazo: así se puede coger lo escrito encima de una foto.
    const pol = [...p], antes = e.shiftKey ? new Set(sel) : new Set();
    let movido = false;
    if (!e.shiftKey) sel.clear();
    return {
      mover(q) { if (movido || Math.hypot(q[0] - p[0], q[1] - p[1]) * vista.z > 5) { movido = true; pol.push(...q); } },
      pintar(c) {
        if (!movido) return;
        c.beginPath(); for (let i = 0; i < pol.length; i += 2) c.lineTo(pol[i], pol[i + 1]); c.closePath();
        c.fillStyle = oscuro() ? 'rgba(255,209,92,.1)' : 'rgba(12,122,95,.08)'; c.fill();
        c.strokeStyle = acento(); c.lineWidth = 1.5 / vista.z; c.setLineDash([6 / vista.z, 4 / vista.z]); c.stroke(); c.setLineDash([]);
      },
      fin() {
        sel = antes;
        if (movido) for (const i of items) { if (!i.bloq && G.enLazo(i, pol)) sel.add(i.id); }
        else { const i = itemEn(p); if (i) sel.has(i.id) ? sel.delete(i.id) : sel.add(i.id); }
      },
    };
  }

  /**
   * Mover, girar o estirar lo seleccionado. calcular(q, e) devuelve { hacer: elemento => elemento,
   * ver?: ctx => … }. Con `ver`, mientras dura el gesto solo se cambia la matriz del canvas y los
   * puntos se calculan una vez, al soltar: cuesta lo mismo con diez trazos que con diez mil.
   */
  function gCambio(calcular) {
    const lista = elegidos();
    let c = null;
    return {
      mover(q, e) { if (!c) ocultar(new Set(sel)); c = calcular(q, e); },
      pintar(ctx) {
        if (!c) return;
        ctx.save();
        if (c.ver) c.ver(ctx);
        for (const i of lista) P.pintarItem(ctx, c.ver ? i : c.hacer(i), oscuro(), pintarVivo, vista.z);
        ctx.restore();
      },
      get marco() { return c && lista.length === 1 ? marco([c.hacer(lista[0])]) : null; },
      fin() { if (!c) return; const f = c.hacer; ocultar(new Set()); cambiar(sustituir(f)); },
      cancelar() { ocultar(new Set()); },
    };
  }
  function gMover(p) {
    const g = gCambio((q, e) => {
      let dx = q[0] - p[0], dy = q[1] - p[1];
      if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? dy = 0 : dx = 0;
      return { hacer: i => G.mover(i, dx, dy), ver: c => c.translate(dx, dy) };
    });
    const { mover, fin: f } = g;
    let movido = false;
    g.mover = (q, e) => { if (movido || Math.hypot(q[0] - p[0], q[1] - p[1]) * vista.z > 3) { movido = true; mover(q, e); } };
    g.fin = () => { if (movido) return f(); const i = itemEn(p); if (i && sel.size > 1) sel = new Set([i.id]); };
    return g;
  }
  function gTransformar(p, t) {
    const e0 = elegidos(), m = marco(), uno = e0.length === 1 && e0[0].t !== 'trazo';
    if (t.giro) {
      const a0 = Math.atan2(p[1] - m.y, p[0] - m.x);
      return gCambio((q, e) => {
        let g = Math.atan2(q[1] - m.y, q[0] - m.x) - a0;
        const total = m.g + g, paso = e.shiftKey ? Math.PI / 12 : Math.PI / 2, cerca = Math.round(total / paso) * paso;
        if (e.shiftKey || Math.abs(total - cerca) < 0.05) g = cerca - m.g; // se imanta a los ángulos rectos
        return { hacer: i => G.girar(i, m.x, m.y, g), ver: c => { c.translate(m.x, m.y); c.rotate(g); c.translate(-m.x, -m.y); } };
      });
    }
    const dx = t.p[0] - p[0], dy = t.p[1] - p[1];
    return gCambio((q, e) => {
      const r = G.redimensionar(m, t.i, t.j, q[0] + dx, q[1] + dy, !(e.shiftKey && uno && e0[0].t === 'imagen'), 8 / vista.z);
      if (uno && e0[0].t === 'imagen') return { hacer: i => ({ ...i, ...r }) };
      const sx = m.w ? r.w / m.w : 1, sy = m.h ? r.h / m.h : 1;
      if (uno) return { hacer: i => ({ ...i, ...r, s: i.s * sx }) };
      const ax = m.x - t.i * m.w / 2, ay = m.y - t.j * m.h / 2;
      return { hacer: i => G.escalar(i, ax, ay, sx, sy), ver: c => { c.translate(ax, ay); c.scale(sx, sy); c.translate(-ax, -ay); } };
    });
  }

  let firmaBarra = '';
  function colocarBarra() {
    const ver = (sel.size || corte) && !gesto && !textoAbierto;
    barraSel.hidden = !ver;
    if (!ver) { firmaBarra = ''; return; }
    const e = elegidos(), una = e.length === 1 && e[0].t === 'imagen', bloq = bloqueado();
    const firma = corte ? 'corte' : [bloq, una, e.some(i => i.t !== 'imagen'), oscuro()].join();
    if (firma !== firmaBarra) {
      firmaBarra = firma;
      barraSel.replaceChildren(...(corte ? [
        boton('listo', 'Aplicar recorte (Intro)', () => cerrarCorte(true)),
        h('button', { type: 'button', class: 'texto', onclick: () => { corte.rec = [0, 0, 1, 1]; pintarVivo(); } }, 'Imagen entera'),
      ] : bloq ? [boton('desbloquear', 'Desbloquear', () => bloquear(false))] : [
        una && boton('recortar', 'Recortar', () => abrirCorte()),
        e.some(i => i.t !== 'imagen') && h('button', { type: 'button', class: 'icono', title: 'Color', 'aria-label': 'Color', html: '<span class="gota"></span>', onclick: e => menuColorSel(e.currentTarget) }),
        boton('girar', 'Girar 90°', () => { const m = marco(); cambiar(sustituir(i => G.girar(i, m.x, m.y, Math.PI / 2))); }),
        boton('voltear', 'Reflejar', () => { const m = marco(); cambiar(sustituir(i => G.voltear(i, m.x, m.y, 'x'))); }),
        boton('duplicar', 'Duplicar (Ctrl+D)', () => duplicar()),
        boton('copiarImagen', 'Copiar como imagen para otros programas', () => copiarImagen()),
        boton('frente', 'Traer al frente', () => cambiar([...items.filter(i => !sel.has(i.id)), ...elegidos()])),
        boton('fondo', 'Enviar al fondo', () => cambiar([...elegidos(), ...items.filter(i => !sel.has(i.id))])),
        boton('bloquear', 'Bloquear (para escribir encima)', () => bloquear(true)),
        boton('borrar', 'Borrar (Supr)', () => borrarSel()),
      ]).filter(Boolean));
    }
    const it = corte?.it, q = it ? [[0, 0], [1, 0], [1, 1], [0, 1]].map(f => G.fracAMundo(it, ...f)) : G.esquinas(marco());
    const ps = q.map(p => aPan(...p)), xs = ps.map(p => p[0]), ys = ps.map(p => p[1]);
    const r = barraSel.getBoundingClientRect(), giro = corte || bloq ? 14 : 46;
    let y = Math.min(...ys) - giro - r.height;
    if (y < 64) y = Math.max(...ys) + 14;
    if (y > alto - 150) y = 72; // la selección llena la pantalla
    barraSel.style.left = `${Math.max(10, Math.min(ancho - r.width - 10, (Math.min(...xs) + Math.max(...xs)) / 2 - r.width / 2))}px`;
    barraSel.style.top = `${Math.max(64, y)}px`;
  }

  function menuColorSel(ancla) {
    globo(ancla, h('div', { class: 'paleta' }, COLORES.map(([c, t]) => h('button', { type: 'button', class: 'color', title: t, 'aria-label': t, style: `--c:${G.tinta(c, oscuro())}`,
      onclick: () => { cambiar(sustituir(i => i.t === 'imagen' ? i : { ...i, c })); cerrarGlobo(); } }))));
  }
  function bloquear(b) { cambiar(sustituir(i => { const { bloq, ...o } = i; return b ? { ...o, bloq: 1 } : o; })); if (b) { sel.clear(); usar('lapiz'); } }
  function borrarSel() { if (!sel.size || bloqueado()) return; cambiar(items.filter(i => !sel.has(i.id))); sel.clear(); }
  function anadir(nuevos) { cambiar([...items, ...nuevos]); usar('seleccionar'); sel = new Set(nuevos.map(i => i.id)); pedir(); }
  const clonar = (l, dx, dy) => l.map(i => { const { bloq, ...o } = G.mover(i, dx, dy); return { ...o, id: nuevoId() }; });
  const duplicar = () => sel.size && anadir(clonar(elegidos(), 24, 24));

  // ------------------------------------------------------------ recorte
  function abrirCorte() {
    const it = elegidos()[0];
    corte = { it, rec: [...it.rec] }; ocultar(new Set([it.id]));
  }
  function cerrarCorte(aplicar) {
    const { it, rec } = corte;
    corte = null; ocultar(new Set());
    if (aplicar && rec.some((v, i) => Math.abs(v - it.rec[i]) > 1e-4)) cambiar(items.map(i => i.id === it.id ? G.recortar(it, rec) : i));
    pedir();
  }
  // i,j en la pantalla; fi,fj en la imagen (cambian si está reflejada).
  const tiradoresCorte = () => [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]].map(([fi, fj]) => ({
    fi, fj, i: fi * (corte.it.ex || 1), j: fj * (corte.it.ey || 1),
    p: G.fracAMundo(corte.it, corte.rec[0] + corte.rec[2] * (fi + 1) / 2, corte.rec[1] + corte.rec[3] * (fj + 1) / 2) }));
  const tiradorCorte = p => tiradoresCorte().find(t => Math.hypot(t.p[0] - p[0], t.p[1] - p[1]) * vista.z <= TIRADOR + 3);
  function gCorte(p) {
    const t = tiradorCorte(p), r0 = [...corte.rec], f0 = G.mundoAFrac(corte.it, ...p), min = 0.02;
    return { mover(q) {
      const f = G.mundoAFrac(corte.it, ...q), d = [f[0] - f0[0], f[1] - f0[1]], r = [...r0];
      for (const e of [0, 1]) {
        const lado = t ? [t.fi, t.fj][e] : null, ini = r0[e], final = ini + r0[e + 2];
        if (!t) r[e] = Math.max(0, Math.min(1 - r0[e + 2], ini + d[e]));
        else if (lado < 0) { r[e] = Math.max(0, Math.min(final - min, ini + d[e])); r[e + 2] = final - r[e]; }
        else if (lado > 0) r[e + 2] = Math.max(min, Math.min(1 - ini, r0[e + 2] + d[e]));
      }
      corte.rec = r;
    } };
  }
  function pintarCorte() {
    const { it, rec } = corte;
    cv.globalAlpha = 0.3; P.pintarItem(cv, G.recortar(it, [0, 0, 1, 1]), oscuro(), pintarVivo); cv.globalAlpha = 1;
    const r = G.recortar(it, rec);
    P.pintarItem(cv, r, oscuro(), pintarVivo);
    cv.strokeStyle = acento(); cv.lineWidth = 2 / vista.z;
    perfil(cv, G.esquinas(r));
    for (const t of tiradoresCorte()) cuadrado(cv, t.p, 11);
  }

  // ------------------------------------------------------------ texto
  function escribir(it, p) {
    const s = it?.s || 24, c = it?.c || (lapiz().hl ? COLORES[0][0] : lapiz().c);
    const area = h('textarea', { class: 'escribir', 'aria-label': 'Texto', spellcheck: 'false', value: it?.txt || '' });
    if (it) { ocultar(new Set([it.id])); sel.clear(); }
    const o = {
      colocar() {
        const m = P.medirTexto(area.value || ' ', s), z = vista.z;
        const q = it ? G.aMundo(it, -it.w / 2, -it.h / 2) : [p[0], p[1] - s * 0.65], [x, y] = aPan(...q);
        Object.assign(area.style, { left: `${x}px`, top: `${y}px`, width: `${(m.w + s) * z}px`, height: `${m.h * z}px`, font: `${s * z}px/1.3 ${P.FUENTE}`, color: G.tinta(c, oscuro()), transform: `rotate(${it?.g || 0}rad)` });
      },
      cerrar() {
        if (textoAbierto !== o) return;
        textoAbierto = null; ocultar(new Set());
        const txt = area.value.replace(/\s+$/, '');
        area.remove();
        if (txt === (it?.txt || '')) return pedir();
        if (!txt) return cambiar(items.filter(i => i !== it));
        const m = P.medirTexto(txt, s), b = it ? { x: 0, y: 0, g: it.g } : null;
        // La esquina de arriba a la izquierda no se mueve al cambiar el texto.
        const [x, y] = it ? G.aMundo({ ...b, x: G.aMundo(it, -it.w / 2, -it.h / 2)[0], y: G.aMundo(it, -it.w / 2, -it.h / 2)[1] }, m.w / 2, m.h / 2) : [p[0] + m.w / 2, p[1] - s * 0.65 + m.h / 2];
        const n = { ...(it || { id: nuevoId(), t: 'texto', c, s, g: 0 }), txt, x, y, ...m };
        cambiar(it ? items.map(i => i === it ? n : i) : [...items, n]);
      },
    };
    textoAbierto = o;
    area.addEventListener('input', o.colocar);
    area.addEventListener('blur', () => o.cerrar());
    area.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && e.ctrlKey)) { e.preventDefault(); o.cerrar(); vivo.focus(); } });
    ed.append(area); o.colocar(); pedir();
    area.focus();
  }
  en(vivo, 'dblclick', e => {
    if (herr !== 'seleccionar' || corte) return;
    const it = itemEn(aPiz(e.clientX, e.clientY));
    if (it && !it.bloq && it.t === 'texto') escribir(it);
    else if (it && !it.bloq && it.t === 'imagen') { sel = new Set([it.id]); abrirCorte(); }
  });

  // ------------------------------------------------------------ imágenes y portapapeles
  async function ponerImagenes(archivos, donde) {
    const nuevas = [];
    const a = aviso(archivos.length > 1 ? 'Añadiendo imágenes…' : 'Añadiendo imagen…', null, null, true);
    let fallo = '';
    for (const f of archivos) {
      try {
        const id = await api.subirImagen(f), e = P.imagen(id);
        if (!await e.espera) throw new Error('el archivo está dañado');
        const W = e.img.naturalWidth / dpr, H = e.img.naturalHeight / dpr; // una captura se ve a su tamaño real
        const k = Math.min(1, ancho * 0.7 / W, alto * 0.65 / H) / vista.z, n = nuevas.length * 28 / vista.z;
        const [x, y] = donde || aPiz(ancho / 2, alto / 2);
        nuevas.push({ id: nuevoId(), t: 'imagen', a: id, x: x + n, y: y + n, w: W * k, h: H * k, g: 0, rec: [0, 0, 1, 1], ex: 1, ey: 1 });
      } catch (e) { fallo = e.codigo === 400 ? 'el formato no se admite (usa PNG, JPG, WebP o GIF)' : e.message; }
    }
    a.remove();
    if (fallo) aviso(`No se pudo añadir la imagen: ${fallo}.`);
    if (nuevas.length && !fin.signal.aborted) anadir(nuevas);
  }
  function elegirImagen() {
    const i = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple: true, onchange: () => i.files.length && ponerImagenes([...i.files]) });
    i.click();
  }
  en(ed, 'dragover', e => e.preventDefault());
  en(ed, 'drop', e => {
    e.preventDefault();
    const f = [...e.dataTransfer.files].filter(f => f.type.startsWith('image/'));
    if (f.length) ponerImagenes(f, aPiz(e.clientX, e.clientY));
  });

  const enCampo = e => e.target.closest?.('input, textarea, dialog');
  const MARCA = /data-pizarra="([\w-]+)"/;
  function copiar(e, cortar) {
    if (enCampo(e) || !sel.size) return;
    e.preventDefault();
    portapapeles = { id: nuevoId(), items: elegidos() };
    try { localStorage.setItem('pizarra-portapapeles', JSON.stringify(portapapeles)); } catch { /* muy grande: solo en esta ventana */ }
    e.clipboardData.setData('text/html', `<span data-pizarra="${portapapeles.id}">Pizarra</span>`);
    if (cortar) borrarSel();
  }
  en(document, 'copy', e => copiar(e, false)); en(document, 'cut', e => copiar(e, true));
  en(document, 'paste', e => {
    if (enCampo(e)) return;
    e.preventDefault();
    const d = e.clipboardData, marca = d.getData('text/html').match(MARCA);
    if (marca) {
      let p = portapapeles;
      if (p?.id !== marca[1]) try { p = JSON.parse(localStorage.getItem('pizarra-portapapeles')); } catch { p = null; }
      if (p?.id !== marca[1]) return aviso('Lo copiado ya no está disponible. Cópialo otra vez.');
      const b = G.cajaDe(p.items), [x, y] = aPiz(...(puntero || [ancho / 2, alto / 2]));
      return anadir(clonar(p.items, x - (b[0] + b[2]) / 2, y - (b[1] + b[3]) / 2));
    }
    const f = [...d.files].filter(f => f.type.startsWith('image/'));
    if (f.length) return ponerImagenes(f);
    const txt = d.getData('text/plain').trim();
    if (!txt) return aviso('No hay ninguna imagen ni texto en el portapapeles.');
    const m = P.medirTexto(txt, 24), [x, y] = aPiz(ancho / 2, alto / 2);
    anadir([{ id: nuevoId(), t: 'texto', txt, c: COLORES[0][0], s: 24, g: 0, x, y, ...m }]);
  });
  async function copiarImagen() {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': P.exportarPNG(elegidos(), { tema: 'claro', fondo: 'liso' }) })]);
      aviso('Copiado como imagen. Pégalo en cualquier programa.');
    } catch { aviso('El navegador no ha dejado copiar la imagen. Usa Exportar.'); }
  }

  // ------------------------------------------------------------ teclado
  en(document, 'keydown', e => {
    if (enCampo(e) || document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey, paso = (e.shiftKey ? 24 : 2) / vista.z;
    const flecha = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
    let f;
    if (ctrl) f = {
      z: e.shiftKey ? rehacer : deshacer, y: rehacer, d: duplicar, e: exportar, 0: verTodo, '+': () => zoom(1.25), '=': () => zoom(1.25), '-': () => zoom(1 / 1.25),
      a: () => { usar('seleccionar'); sel = new Set(items.filter(i => !i.bloq).map(i => i.id)); pedir(); },
      s: () => { guardarYa(); },
    }[k];
    else if (e.altKey) return;
    else if (k === ' ') { if (e.target.closest?.('button')) return; f = () => { if (!espacio) { espacio = true; cursor(); pintarVivo(); } }; }
    else if (k === 'escape') f = () => { if (cerrarGlobo()) return; if (gesto) { gesto.cancelar?.(); gesto = null; } else if (corte) cerrarCorte(false); else sel.clear(); pedir(); };
    else if (k === 'enter' && corte) f = () => cerrarCorte(true);
    else if (k === 'delete' || k === 'backspace') f = borrarSel;
    else if (flecha && sel.size && !bloqueado()) f = () => cambiar(sustituir(i => G.mover(i, flecha[0] * paso, flecha[1] * paso)));
    else if (flecha) f = () => ponerVista(vista.x + flecha[0] * 60 / vista.z, vista.y + flecha[1] * 60 / vista.z, vista.z);
    else if (/^[1-9]$/.test(k)) f = () => { if (aj.lapices[k - 1]) { aj.lapiz = k - 1; guardarAjustes(); usar('lapiz'); } };
    else f = {
      f9: alternarGoma, e: () => e.shiftKey ? usar('gomaParte') : alternarGoma(), v: () => usar('seleccionar'), h: () => usar('mano'), t: () => usar('texto'),
      f: limpiar, '+': () => zoom(1.25), '-': () => zoom(1 / 1.25), '?': ayuda,
    }[k];
    if (f && !(e.repeat && ['f', 'f9', 'e', '?'].includes(k))) { e.preventDefault(); if (!(gesto && k !== 'z' && k !== 'escape' && k !== 'f9')) f(); }
  });
  en(document, 'keyup', e => { if (e.key === ' ') { espacio = false; cursor(); pintarVivo(); } });
  en(window, 'blur', () => { espacio = false; });
  en(window, 'resize', medidas);

  // ------------------------------------------------------------ guardar
  let cambios = 0, guardados = 0, itemsGuardados = items, envio = null, temporizador = 0, guardando = null, bloqueadoPor409 = false, miniVieja = !doc.miniatura && items.length > 0;
  const ponEstado = (t, mal) => { estado.textContent = t; estado.classList.toggle('mal', !!mal); };
  function sucio() {
    cambios++; miniVieja = true;
    if (bloqueadoPor409) return;
    ponEstado('Guardando…');
    clearTimeout(temporizador); temporizador = setTimeout(guardarYa, 900);
  }
  function guardarYa() {
    clearTimeout(temporizador);
    if (guardando) return guardando.then(ok => ok && cambios !== guardados ? guardarYa() : ok);
    if (cambios === guardados) return Promise.resolve(true);
    if (bloqueadoPor409) return Promise.resolve(false);
    // Solo se manda lo que ha cambiado. Si falla se repite el mismo envío, con la misma clave,
    // por si llegó a guardarse y lo que se perdió fue la respuesta.
    envio ||= { n: cambios, items, cambio: { rev, clave: nuevoId(), ops: G.diferencia(itemsGuardados, items), resto: { version: 1, fondo, hojas } } };
    guardando = api.guardar(doc.id, envio.cambio).then(m => {
      rev = m.rev; guardados = envio.n; itemsGuardados = envio.items; envio = null;
      if (cambios === guardados) ponEstado('Guardado'); else temporizador = setTimeout(guardarYa, 900);
      return true;
    }, e => {
      if (e.codigo === 409) conflicto();
      else { ponEstado(`Sin guardar: ${e.message}. Reintentando…`, true); temporizador = setTimeout(guardarYa, 4000); }
      return false;
    }).finally(() => { guardando = null; });
    return guardando;
  }
  const contenido = () => ({ version: 1, fondo, hojas, items });

  async function conflicto() {
    bloqueadoPor409 = true;
    ponEstado('Sin guardar', true);
    const r = await dialogo('Esta pizarra se ha cambiado en otra ventana', h('p', {}, 'Para no perder nada, elige con qué versión te quedas aquí.'),
      [['Abrir la otra versión', 'otra'], ['Guardar la mía como copia', 'copia', 'principal']]);
    try {
      if (r === 'otra') { guardados = cambios; return salir(doc.id); }
      const m = await api.crear(`${nombre} (copia)`, doc.carpeta, contenido());
      guardados = cambios; salir(m.id);
    } catch (e) { bloqueadoPor409 = false; ponEstado(`Sin guardar: ${e.message}`, true); aviso('No se pudo guardar.', 'Reintentar', conflicto); }
  }

  async function guardarMiniatura() {
    if (!miniVieja) return;
    miniVieja = false;
    try { await api.miniatura(doc.id, await P.miniatura(items, { tema: oscuro() ? 'oscuro' : 'claro', fondo: 'liso' })); } catch { miniVieja = true; }
  }

  async function volver() {
    textoAbierto?.cerrar(); if (corte) cerrarCorte(true);
    await renombrar();
    if (!await guardarYa()) {
      if (bloqueadoPor409) return;
      const r = await dialogo('No se han podido guardar los últimos cambios', h('p', {}, 'Comprueba que el programa de la pizarra sigue en marcha.'), [['Salir sin guardar', 'salir', 'peligro'], ['Seguir aquí', '', 'principal']]);
      if (r !== 'salir') return;
    }
    await guardarMiniatura();
    salir();
  }
  async function renombrar() {
    const v = entradaNombre.value.trim();
    if (!v || v === nombre) { entradaNombre.value = nombre; return; }
    try { nombre = (await api.cambiar(doc.id, { nombre: v })).nombre; document.title = `${nombre} · Pizarra`; } catch (e) { aviso(`No se pudo cambiar el nombre: ${e.message}`); }
    entradaNombre.value = nombre;
  }
  en(entradaNombre, 'change', renombrar);
  en(entradaNombre, 'keydown', e => { if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') entradaNombre.value = nombre; vivo.focus(); } });
  en(window, 'beforeunload', e => { if (cambios !== guardados) { guardarYa(); e.preventDefault(); } });
  en(document, 'visibilitychange', () => { if (document.hidden) guardarYa().then(guardarMiniatura); });
  en(window, 'popstate', () => volver());

  pintarMuelle(); medidas(); vivo.focus();
  return {
    /** Para cerrar la ventana: guarda todo y dice si ha podido. */
    async guardarTodo() {
      textoAbierto?.cerrar(); if (corte) cerrarCorte(true);
      await renombrar();
      const ok = await guardarYa();
      if (ok) await guardarMiniatura();
      return ok;
    },
    cerrar() { fin.abort(); clearTimeout(temporizador); cerrarGlobo(); },
  };
}
