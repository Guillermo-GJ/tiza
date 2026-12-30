// Keyboard shortcuts.
import { closePopover } from '../ui.js';
import { openExportDialog } from './export-dialog.js';
import { openHelp } from './help.js';

const ARROWS = {
  arrowleft: [-1, 0],
  arrowright: [1, 0],
  arrowup: [0, -1],
  arrowdown: [0, 1],
};
const NO_REPEAT = new Set(['f', 'f9', 'e', 's', '?']);
const DURING_GESTURE = new Set(['z', 'escape', 'f9']); // the rest wait until it is over

export function bindShortcuts(editor) {
  const { canvas, selection } = editor;

  const withControl = {
    z: (e) => (e.shiftKey ? editor.redo() : editor.undo()),
    y: () => editor.redo(),
    d: () => selection.duplicate(),
    a: () => selection.selectAll(),
    e: () => openExportDialog(editor),
    s: () => editor.saver.save(),
    0: () => canvas.showEverything(),
    1: () => canvas.goHome(),
    '+': () => canvas.zoomBy(1.25),
    '=': () => canvas.zoomBy(1.25),
    '-': () => canvas.zoomBy(1 / 1.25),
  };

  const plain = {
    f9: () => editor.toggleEraser(), // sent by a button of the Repaper tablet
    e: (e) => (e.shiftKey ? editor.use('partialEraser') : editor.toggleEraser()),
    v: () => editor.use('select'),
    h: () => editor.use('pan'),
    t: () => editor.use('text'),
    s: () => editor.toggleImproveWriting(),
    f: () => editor.toggleTeachingMode(),
    '+': () => canvas.zoomBy(1.25),
    '-': () => canvas.zoomBy(1 / 1.25),
    '?': () => openHelp(),
    delete: () => selection.delete(),
    backspace: () => selection.delete(),
    escape() {
      if (closePopover()) return;
      if (editor.gesture) return editor.cancelGesture();
      if (selection.crop) return selection.endCrop(false);
      selection.clear();
    },
  };

  function holdSpace() {
    if (editor.isPanning) return;
    editor.isPanning = true;
    editor.input.updateCursor();
    canvas.requestLivePaint();
  }

  function actionFor(e, key) {
    if (e.ctrlKey || e.metaKey) return withControl[key];
    if (e.altKey) return null;
    if (key === ' ') return e.target.closest?.('button') ? null : holdSpace;
    if (key === 'enter' && selection.crop) return () => selection.endCrop(true);
    if (/^[1-9]$/.test(key)) return () => editor.usePen(key - 1);
    const arrow = ARROWS[key];
    if (!arrow) return plain[key];
    if (selection.size && !selection.isLocked) {
      const step = (e.shiftKey ? 24 : 2) / canvas.view.zoom;
      return () => selection.nudge(arrow[0] * step, arrow[1] * step);
    }
    return () => canvas.panBy(arrow[0] * 60, arrow[1] * 60);
  }

  editor.listen(document, 'keydown', (e) => {
    if (e.key === 'Escape' && e.target.closest?.('.popover')) {
      closePopover();
      return canvas.focus();
    }
    if (e.target.closest?.('input, textarea, dialog')) return;
    if (document.querySelector('dialog[open]')) return;
    const key = e.key.toLowerCase();
    const action = actionFor(e, key);
    if (!action || (e.repeat && NO_REPEAT.has(key))) return;
    e.preventDefault();
    if (!editor.gesture || DURING_GESTURE.has(key)) action(e);
  });

  function releaseSpace() {
    editor.isPanning = false;
    editor.input.updateCursor();
    canvas.requestLivePaint();
  }
  editor.listen(document, 'keyup', (e) => e.key === ' ' && releaseSpace());
  editor.listen(window, 'blur', releaseSpace);
}
