import { api } from './api.js';
import { abrirEditor, LAPICES } from './editor.js';
import { abrirBiblioteca } from './biblioteca.js';
import { aviso } from './ui.js';

const raiz = document.getElementById('app'), html = document.documentElement;
const aj = { lapices: LAPICES, lapiz: 0, goma: 'gomaTrazo', radioGoma: 14 };
let editor = null, t = 0;

const guardarAjustes = () => { clearTimeout(t); t = setTimeout(() => api.guardarAjustes(aj).catch(() => {}), 500); };
function cambiarTema() {
  aj.tema = html.dataset.tema = html.dataset.tema === 'oscuro' ? 'claro' : 'oscuro';
  localStorage.setItem('pizarra-tema', aj.tema);
  guardarAjustes();
}

async function ir(id, sustituir) {
  editor?.cerrar(); editor = null;
  const url = id ? `#${id}` : '/';
  if (sustituir) history.replaceState(null, '', url); else if (location.hash !== (id ? url : '')) history.pushState(null, '', url);
  if (!id) return abrirBiblioteca(raiz, { abrir: ir, cambiarTema });
  try {
    editor = abrirEditor(raiz, await api.leer(id), aj, { guardarAjustes, cambiarTema, salir: x => ir(x, true) });
  } catch (e) {
    ir(null, true);
    aviso(e.codigo === 404 ? 'Esa pizarra ya no existe.' : `No se pudo abrir la pizarra: ${e.message}`);
  }
}
addEventListener('popstate', () => { if (!editor) ir(location.hash.slice(1) || null, true); }); // con el editor abierto lo atiende él, que guarda antes

// Lo que usa la ventana de escritorio (pizarra/escritorio.py).
window.pizarra = {
  avisar: aviso,
  async cerrar() { if (!editor || await editor.guardarTodo()) location.href = '/cerrar'; },
};

const guardados = await api.ajustes().catch(() => ({}));
Object.assign(aj, guardados);
if (!Array.isArray(aj.lapices) || !aj.lapices.length) aj.lapices = LAPICES;
if (aj.tema) html.dataset.tema = aj.tema;
ir(location.hash.slice(1) || null, true);
