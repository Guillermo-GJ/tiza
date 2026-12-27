// Piezas de interfaz compartidas.
const T = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const ICONOS = {
  seleccionar: T('<path d="M7 4.5c5-3 12-1 13 4s-4 8-9 8c-2 0-4-.4-5.500-1.300C2 13 2.500 7 7 4.500Z" stroke-dasharray="3.200 2.600"/><circle cx="6.500" cy="17" r="2"/><path d="M6.500 19c0 1.500-.8 2.200-2 3"/>'),
  mano: T('<path d="M8 12V6.200a1.400 1.400 0 0 1 2.800 0V11m0-1V4.700a1.400 1.400 0 0 1 2.800 0V11m0-4.800a1.400 1.400 0 0 1 2.800 0V12m0-3a1.400 1.400 0 0 1 2.800 0v5.500c0 4-2.500 6.500-6 6.500-3 0-4.500-1.200-6-3.500l-3-4.700c-1-1.600 1-3 2.300-1.700L8 13.500"/>'),
  gomaTrazo: T('<path d="m13.500 5 6 6-7.500 7.500H8L4.500 15a1.500 1.500 0 0 1 0-2.100L12 5a1 1 0 0 1 1.500 0Z"/><path d="m9 8.500 6.500 6.500M8 21c4-1.500 8 1 13-.500"/>'),
  gomaParte: T('<path d="m13.500 5 6 6-7.500 7.500H8L4.500 15a1.500 1.500 0 0 1 0-2.100L12 5a1 1 0 0 1 1.500 0Z"/><path d="m9 8.500 6.500 6.500M3 21h3m12 0h3"/><path d="M9.500 21h5" stroke-dasharray=".1 2.400"/>'),
  figuras: T('<rect x="3.500" y="3.500" width="10" height="10" rx="1"/><circle cx="15" cy="15" r="5.500"/>'),
  linea: T('<path d="M5 19 19 5"/>'), flecha: T('<path d="M5 19 19 5m-8 0h8v8"/>'),
  rect: T('<rect x="4" y="6" width="16" height="12" rx=".5"/>'), elipse: T('<ellipse cx="12" cy="12" rx="8.500" ry="6.500"/>'),
  texto: T('<path d="M5 7V5h14v2M12 5v14m-3 0h6"/>'),
  imagen: T('<rect x="3.500" y="4.500" width="17" height="15" rx="1.500"/><circle cx="9" cy="10" r="1.600"/><path d="m4 17 5-4 3.500 2.500L16 12l4.500 4"/>'),
  deshacer: T('<path d="M8.500 5 4.500 9l4 4M5 9h9a5 5 0 0 1 0 10h-4"/>'), rehacer: T('<path d="m15.500 5 4 4-4 4M19 9h-9a5 5 0 0 0 0 10h4"/>'),
  mas: T('<path d="M12 5v14M5 12h14"/>'), menos: T('<path d="M5 12h14"/>'),
  sol: T('<circle cx="12" cy="12" r="4"/><path d="M12 2.500v2m0 15v2M2.500 12h2m15 0h2M5.300 5.300l1.400 1.400m10.600 10.600 1.400 1.400m0-13.400-1.400 1.400M6.700 17.300l-1.400 1.400"/>'),
  luna: T('<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500Z"/>'),
  exportar: T('<path d="M12 15V4m-4 4 4-4 4 4M5 13v5.500A1.500 1.500 0 0 0 6.500 20h11a1.500 1.500 0 0 0 1.500-1.500V13"/>'),
  volver: T('<path d="m14.500 5-7 7 7 7"/>'), papel: T('<path d="M4 4h16v16H4zM4 9.300h16M4 14.700h16M9.300 4v16M14.700 4v16"/>'),
  ocultar: T('<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>'), ayuda: T('<circle cx="12" cy="12" r="8.500"/><path d="M9.700 9.500a2.400 2.400 0 1 1 3.500 2.200c-.8.4-1.200.9-1.200 1.800m0 2.700v.1"/>'),
  recortar: T('<path d="M7 2.500V17h14.500M2.500 7H17v14.500"/>'), girar: T('<path d="M19 5v5h-5M18.500 10A7.500 7.500 0 1 0 19 14"/>'),
  voltear: T('<path d="M12 3v18" stroke-dasharray="2.500 2.500"/><path d="M9 7v10H3zM15 7v10h6z"/>'),
  duplicar: T('<rect x="8" y="8" width="12" height="12" rx="1.500"/><path d="M16 8V5.500A1.500 1.500 0 0 0 14.500 4h-9A1.500 1.500 0 0 0 4 5.500v9A1.500 1.500 0 0 0 5.500 16H8"/>'),
  copiarImagen: T('<rect x="5" y="4.500" width="14" height="16" rx="1.500"/><path d="M9 4.500V3h6v1.500M5 17l4-3.500 3 2 3-3 4 3.500"/>'),
  frente: T('<rect x="8" y="8" width="8" height="8" fill="currentColor"/><path d="M5 13H4V4h9v1m6 6h1v9h-9v-1"/>'), fondo: T('<path d="M4 4h9v9H4zM11 13v7h9v-9h-7" /><path d="M5 5h7v7H5z" fill="currentColor" opacity=".25"/>'),
  bloquear: T('<rect x="5" y="11" width="14" height="9" rx="1.500"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'), desbloquear: T('<rect x="5" y="11" width="14" height="9" rx="1.500"/><path d="M8 11V8a4 4 0 0 1 7.500-2"/>'),
  borrar: T('<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l.8 12.500h9.400L17.500 7M10.500 10.500v5.500m3-5.500v5.500"/>'), listo: T('<path d="m5 12.500 4.500 4.500L19 7.500"/>'),
  puntos: T('<path d="M12 5.500v.1m0 6.400v.1m0 6.400v.1" stroke-width="3"/>'), buscar: T('<circle cx="11" cy="11" r="6"/><path d="m15.500 15.500 5 5"/>'), carpeta: T('<path d="M3.500 6.500A1.500 1.500 0 0 1 5 5h4l2 2.500h8a1.500 1.500 0 0 1 1.500 1.500v8.500A1.500 1.500 0 0 1 19 19H5a1.500 1.500 0 0 1-1.500-1.500Z"/>'),
};

/** h('button', {class:'x', onclick}, hijos…) */
export function h(tag, at = {}, ...hijos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(at)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v; // solo con los iconos de arriba
    else if (k === 'value') e.value = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...hijos.flat().filter(x => x != null && x !== false));
  return e;
}

export const boton = (icono, nombre, onclick, at = {}) =>
  h('button', { type: 'button', class: 'icono', title: nombre, 'aria-label': nombre.replace(/ \(.*\)$/, ''), html: ICONOS[icono], onclick, ...at });

let avisoActual;
export function aviso(texto, accion, alPulsar, fijo) {
  avisoActual?.remove();
  const a = avisoActual = h('div', { class: 'aviso', role: 'status' }, h('span', {}, texto),
    accion && h('button', { type: 'button', onclick: () => { a.remove(); alPulsar(); } }, accion));
  document.body.append(a);
  if (!fijo) setTimeout(() => a.remove(), accion ? 8000 : 3500);
  return a;
}

/** Diálogo con botones [[texto, valor, clase?]…]. Resuelve con el valor, o null si se cierra. */
export function dialogo(titulo, contenido, botones) {
  return new Promise(ok => {
    const d = h('dialog', { 'aria-label': titulo },
      h('form', { method: 'dialog' }, h('h2', {}, titulo), contenido,
        h('div', { class: 'botones' }, botones.map(([t, v, c]) => h('button', { value: v, class: c }, t)))));
    d.addEventListener('close', () => { d.remove(); ok(d.returnValue || null); });
    d.addEventListener('click', e => { if (e.target === d) d.close(); });
    document.body.append(d);
    d.showModal();
  });
}

let globoActual;
export function cerrarGlobo() { const g = globoActual; globoActual = null; g?.nodo.remove(); g?.ancla?.setAttribute('aria-expanded', 'false'); return !!g; }

/** Panel pequeño junto a un botón. Se cierra al pulsar fuera o con Escape. */
export function globo(ancla, contenido, clase = '') {
  const repetido = globoActual?.ancla === ancla;
  cerrarGlobo();
  if (repetido) return null;
  const nodo = h('div', { class: `globo ${clase}` }, contenido);
  document.body.append(nodo);
  const a = (ancla.closest('.muelle') || ancla).getBoundingClientRect(), x = ancla.getBoundingClientRect(), g = nodo.getBoundingClientRect(), M = 10;
  nodo.style.left = `${Math.max(M, Math.min(innerWidth - g.width - M, x.left + x.width / 2 - g.width / 2))}px`;
  const abajo = a.top < innerHeight / 2;
  nodo.style.top = `${Math.max(M, Math.min(innerHeight - g.height - M, abajo ? a.bottom + M : a.top - g.height - (ancla.closest('.muelle') ? 26 : M)))}px`;
  ancla.setAttribute('aria-expanded', 'true');
  globoActual = { nodo, ancla };
  return nodo;
}
addEventListener('pointerdown', e => {
  if (globoActual && !globoActual.nodo.contains(e.target) && !globoActual.ancla.contains(e.target)) cerrarGlobo();
}, true);

/** Grupo de opciones excluyentes. opciones: [[valor, texto o icono]…] */
export function opciones(nombre, lista, valor, alCambiar, conIconos) {
  const g = h('div', { class: 'opciones', role: 'radiogroup', 'aria-label': nombre });
  for (const [v, t] of lista) g.append(h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(v === valor),
    ...(conIconos ? { title: t, 'aria-label': t, html: ICONOS[v] } : {}),
    onclick: e => {
      for (const b of g.children) b.setAttribute('aria-checked', String(b === e.currentTarget));
      alCambiar(v);
    },
  }, conIconos ? null : t));
  return g;
}

export const campo = (nombre, control) => h('div', { class: 'campo' }, h('span', { class: 'rotulo' }, nombre), control);

export function descargar(blob, nombre) {
  const url = URL.createObjectURL(blob);
  h('a', { href: url, download: nombre.replace(/[\\/:*?"<>|]+/g, '-') }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
