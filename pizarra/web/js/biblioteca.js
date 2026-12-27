// Pantalla de inicio: todas las pizarras, por carpetas.
import { api, urlMiniatura } from './api.js';
import { h, boton, aviso, dialogo, globo, cerrarGlobo, campo, ICONOS } from './ui.js';

const PAPELERA = '\0papelera';
const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
function hace(ms) {
  const m = (Date.now() - ms) / 60000;
  if (m < 1) return 'ahora mismo';
  if (m < 60) return rtf.format(-Math.round(m), 'minute');
  if (m < 60 * 24) return rtf.format(-Math.round(m / 60), 'hour');
  if (m < 60 * 24 * 7) return rtf.format(-Math.round(m / 1440), 'day');
  return new Date(ms).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
}
const simple = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function abrirBiblioteca(raiz, { abrir, cambiarTema }) {
  let todas = [], borradas = [], carpeta = sessionStorage.getItem('pizarra-carpeta') || '', busca = '';
  document.title = 'Pizarra';
  const lista = h('div', { class: 'tarjetas' }), carpetas = h('nav', { class: 'carpetas', 'aria-label': 'Carpetas' });
  const oscuro = () => document.documentElement.dataset.tema === 'oscuro';
  const bTema = boton(oscuro() ? 'sol' : 'luna', 'Tema claro u oscuro', () => { cambiarTema(); bTema.innerHTML = ICONOS[oscuro() ? 'sol' : 'luna']; });
  raiz.replaceChildren(h('div', { class: 'biblioteca' },
    h('header', {}, h('h1', {}, 'Pizarra'),
      h('label', { class: 'buscar' }, h('span', { html: ICONOS.buscar }), h('input', { type: 'search', placeholder: 'Buscar', 'aria-label': 'Buscar pizarras', oninput: e => { busca = simple(e.target.value.trim()); pintar(); } })),
      bTema, h('button', { type: 'button', class: 'principal', onclick: nueva }, 'Nueva pizarra')),
    carpetas, h('main', {}, lista)));

  async function cargar() {
    try { [todas, borradas] = await Promise.all([api.listar(), api.papelera()]); pintar(); } catch (e) {
      lista.replaceChildren(h('div', { class: 'vacio' }, h('p', {}, `No se pueden cargar las pizarras: ${e.message}.`), h('button', { type: 'button', onclick: cargar }, 'Reintentar')));
    }
  }

  async function nueva() {
    try { abrir((await api.crear(undefined, carpeta === PAPELERA ? '' : carpeta)).id); } catch (e) { aviso(`No se pudo crear la pizarra: ${e.message}`); }
  }

  function pintar() {
    const nombres = [...new Set(todas.map(p => p.carpeta).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    if (carpeta && carpeta !== PAPELERA && !nombres.includes(carpeta)) carpeta = '';
    if (carpeta === PAPELERA && !borradas.length) carpeta = '';
    const b = (v, t, n) => h('button', { type: 'button', 'aria-current': v === carpeta ? 'page' : null, onclick: () => { carpeta = v; sessionStorage.setItem('pizarra-carpeta', v); pintar(); } }, h('span', {}, t), h('span', { class: 'cuenta' }, String(n)));
    carpetas.replaceChildren(b('', 'Todas', todas.length), ...nombres.map(n => b(n, n, todas.filter(p => p.carpeta === n).length)), borradas.length ? b(PAPELERA, 'Papelera', borradas.length) : '');
    const enPapelera = carpeta === PAPELERA;
    const ver = (enPapelera ? borradas : todas).filter(p => (enPapelera || !carpeta || p.carpeta === carpeta) && (!busca || simple(`${p.nombre} ${p.carpeta}`).includes(busca)));
    if (ver.length) return lista.replaceChildren(...ver.map(p => tarjeta(p, enPapelera)));
    lista.replaceChildren(h('div', { class: 'vacio' }, busca ? h('p', {}, 'Ninguna pizarra coincide con la búsqueda.')
      : [h('p', {}, 'Aún no hay pizarras. Crea la primera y empieza a escribir; se guarda sola.'), h('button', { type: 'button', class: 'principal', onclick: nueva }, 'Nueva pizarra')]));
  }

  function tarjeta(p, enPapelera) {
    const img = p.miniatura ? h('img', { src: urlMiniatura(p), alt: '', loading: 'lazy' }) : '';
    return h('article', { class: 'tarjeta' },
      h('button', { type: 'button', class: 'abrir', onclick: () => enPapelera ? restaurar(p) : abrir(p.id) }, h('span', { class: 'hoja' }, img), h('span', { class: 'titulo' }, p.nombre),
        h('span', { class: 'detalle' }, enPapelera ? 'Pulsa para restaurarla' : [p.carpeta, hace(p.modificada)].filter(Boolean).join(' · '))),
      !enPapelera && boton('puntos', `Opciones de ${p.nombre}`, e => menu(e.currentTarget, p)));
  }

  const hacer = f => async () => { cerrarGlobo(); try { await f(); await cargar(); } catch (e) { aviso(`No se pudo hacer: ${e.message}`); } };
  const restaurar = p => hacer(async () => { await api.restaurar(p.id); aviso(`«${p.nombre}» restaurada`); })();

  function menu(ancla, p) {
    globo(ancla, [
      h('button', { type: 'button', onclick: () => { cerrarGlobo(); editar(p); } }, 'Nombre y carpeta'),
      h('button', { type: 'button', onclick: hacer(() => api.duplicar(p.id)) }, 'Duplicar'),
      h('button', { type: 'button', class: 'peligro', onclick: hacer(async () => { await api.borrar(p.id); aviso(`«${p.nombre}» está en la papelera`, 'Deshacer', () => restaurar(p)); }) }, 'Borrar')], 'menu');
  }

  async function editar(p) {
    const nombre = h('input', { value: p.nombre, maxlength: 120, 'aria-label': 'Nombre' }), carp = h('input', { value: p.carpeta, maxlength: 120, list: 'lista-carpetas', 'aria-label': 'Carpeta', placeholder: 'Sin carpeta' });
    const c = h('div', {}, campo('Nombre', nombre), campo('Carpeta (elige una o escribe una nueva)', carp), h('datalist', { id: 'lista-carpetas' }, [...new Set(todas.map(x => x.carpeta).filter(Boolean))].map(x => h('option', { value: x }))));
    // El botón principal va primero en el formulario para que Intro guarde.
    if (await dialogo('Nombre y carpeta', c, [['Guardar', 'si', 'principal'], ['Cancelar', '']]) === 'si') hacer(() => api.cambiar(p.id, { nombre: nombre.value, carpeta: carp.value }))();
  }
  cargar();
}
