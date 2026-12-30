import { api, loadLibrary } from './api.js';
import { Editor } from './editor/editor.js';
import { DEFAULT_PENS } from './editor/pens.js';
import { reasonOf, setLanguage, systemLanguage, t } from './i18n.js';
import { openLibrary } from './library.js';
import './pen-pointer.js';
import { preparePictures } from './render.js';
import { growFrom, h, reducedMotion, toast, transition } from './ui.js';
import { announceUpdate } from './updates.js';

let root = document.getElementById('app');
let covered = null; // the library, while a board grows on top of it
const html = document.documentElement;

const settings = {
  pens: DEFAULT_PENS,
  pen: 0,
  eraser: 'strokeEraser',
  eraserShape: 'circle',
  eraserRadius: 14,
  improveWriting: false,
};
let editor = null;
let settingsTimer = 0;
let navigations = 0;

function saveSettings() {
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => api.saveSettings(settings).catch(() => {}), 500);
}

/** `repaint` runs inside the transition, so canvases change along with the rest. */
function toggleTheme(repaint = () => {}) {
  return transition(() => {
    settings.theme = html.dataset.theme = html.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('tiza-theme', settings.theme);
    saveSettings();
    repaint();
  });
}

function changeLanguage(language) {
  settings.language = language;
  setLanguage(language);
  saveSettings();
}

/** Open a board, growing out of the element `from`, or the library when there is no id. */
async function navigate(id, { replace = false, from } = {}) {
  const turn = ++navigations;
  const isOutdated = () => turn !== navigations; // another one started while this one was loading
  const url = id ? `#${id}` : '/';
  if (replace) history.replaceState(null, '', url);
  else if (location.hash !== (id ? url : '')) history.pushState(null, '', url);

  if (!id) {
    const content = await loadLibrary().catch((error) => error);
    if (isOutdated()) return;
    return transition(() => {
      covered?.remove();
      editor?.destroy();
      editor = null;
      openLibrary(root, { content, open: navigate, toggleTheme, changeLanguage });
    });
  }
  let board;
  try {
    board = await api.read(id);
  } catch (error) {
    if (isOutdated()) return;
    await navigate(null, { replace: true });
    const missing = error.status === 404;
    return toast(
      missing ? t('library.missing') : t('library.openError', { reason: reasonOf(error) }),
    );
  }
  if (isOutdated()) return;
  const open = () => {
    covered?.remove();
    editor?.destroy();
    editor = new Editor(root, board, {
      settings,
      saveSettings,
      toggleTheme,
      leave: (next) => navigate(next, { replace: true }),
    });
  };
  if (!from || reducedMotion()) return transition(open);

  // The board grows on top of the library, which stays in its place until it is covered.
  await preparePictures(board.content.items, html.dataset.theme === 'dark');
  if (isOutdated()) return;
  const library = root;
  const box = from.getBoundingClientRect();
  root = h('div');
  document.body.append(root);
  open();
  covered = library;
  growFrom(editor.element, box, library).then(() => library.remove());
}

addEventListener('popstate', () => {
  // With a board open, the editor handles it: it has to save first.
  if (!editor) navigate(location.hash.slice(1) || null, { replace: true });
});

// Used by the desktop window (tiza/desktop.py).
window.tiza = {
  notify: (key, values) => toast(t(key, values)),
  async close() {
    if (!editor || (await editor.saveEverything())) location.href = '/close';
  },
};

// With `tiza --record`.
if (new URLSearchParams(location.search).has('record')) import('./recorder.js');

Object.assign(settings, await api.settings().catch(() => ({})));
if (!settings.pens?.length) settings.pens = DEFAULT_PENS;
if (settings.theme) html.dataset.theme = settings.theme;
setLanguage(settings.language || systemLanguage());
navigate(location.hash.slice(1) || null, { replace: true }).then(announceUpdate);
