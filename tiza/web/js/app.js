import { api, loadLibrary } from './api.js';
import { Editor } from './editor/editor.js';
import { DEFAULT_PENS } from './editor/pens.js';
import { reasonOf, setLanguage, systemLanguage, t } from './i18n.js';
import { openLibrary } from './library.js';
import './pen-pointer.js';
import { growFrom, toast, transition } from './ui.js';
import { announceUpdate } from './updates.js';

const root = document.getElementById('app');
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
  return growFrom(from, () => {
    editor?.destroy();
    editor = new Editor(root, board, {
      settings,
      saveSettings,
      toggleTheme,
      leave: (next) => navigate(next, { replace: true }),
    });
  });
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
