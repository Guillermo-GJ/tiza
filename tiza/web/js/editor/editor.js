// Board editor: owns the state and connects the canvas, the tools and the panels.
import { boxOfAll } from '../geometry.js';
import { t } from '../i18n.js';
import { ICONS } from '../icons.js';
import { tabletButton } from '../tablet.js';
import { closePopover, h, hop, iconButton, spread, toast } from '../ui.js';
import { BoardCanvas } from './board-canvas.js';
import { Clipboard } from './clipboard.js';
import { Dock } from './dock.js';
import { openExportDialog } from './export-dialog.js';
import { openHelp } from './help.js';
import { History } from './history.js';
import { PointerInput } from './pointer-input.js';
import { openPaperMenu } from './paper-menu.js';
import { Saver } from './saver.js';
import { Selection } from './selection.js';
import { bindShortcuts } from './shortcuts.js';
import { TextEditor } from './text-editor.js';

const ERASERS = ['strokeEraser', 'partialEraser'];

export class Editor {
  /**
   * @param {HTMLElement} root
   * @param {object} board as returned by the server
   * @param {object} app { settings, saveSettings, toggleTheme, leave }
   */
  constructor(root, board, app) {
    this.app = app;
    this.settings = app.settings;
    this.id = board.id;
    this.folder = board.folder;
    this.name = board.name;
    this.items = board.content.items;
    this.background = board.content.background || 'grid';
    this.pages = board.content.pages || '';
    this.tool = 'pen';
    this.toolBeforeEraser = 'pen';
    this.shape = 'line';
    this.gesture = null; // what the pointer is doing right now, see gestures.js
    this.pointer = null; // [x, y] on screen, while it is over the board
    this.isPanning = false; // the space bar is held down

    this.lifetime = new AbortController();
    this.canvas = new BoardCanvas(this);
    this.history = new History();
    this.selection = new Selection(this);
    this.text = new TextEditor(this);
    this.clipboard = new Clipboard(this);
    this.dock = new Dock(this);
    this.saver = new Saver(this, board);
    this.#build(root);
    this.input = new PointerInput(this);
    bindShortcuts(this);

    this.dock.position.apply();
    this.canvas.resize();
    this.canvas.focus();
  }

  /** Listen to an event until the editor is closed. */
  listen(target, type, listener, options = {}) {
    target.addEventListener(type, listener, { signal: this.lifetime.signal, ...options });
  }

  #build(root) {
    this.nameInput = h('input', {
      class: 'board-name',
      value: this.name,
      'aria-label': t('editor.name'),
      maxlength: 120,
      spellcheck: 'false',
    });
    this.listen(this.nameInput, 'change', () => this.saver.rename());
    this.listen(this.nameInput, 'keydown', (e) => {
      if (e.key === 'Escape') this.nameInput.value = this.name;
      if (e.key === 'Escape' || e.key === 'Enter') this.canvas.focus();
    });

    this.themeButton = iconButton('moon', t('theme.toggle'), () =>
      this.app.toggleTheme(() => this.onThemeChange()),
    );
    this.zoomLabel = h('span', { class: 'zoom-value' });

    this.element = h(
      'div',
      { class: 'editor' },
      this.canvas.elements,
      h(
        'div',
        { class: 'panel top-left' },
        iconButton('back', t('editor.back'), () => this.saver.leave()),
        this.nameInput,
        this.saver.status,
      ),
      h(
        'div',
        { class: 'panel top-right' },
        tabletButton(),
        iconButton('paper', t('editor.paper'), (e) => openPaperMenu(this, e.currentTarget)),
        iconButton('export', t('editor.export'), () => openExportDialog(this)),
        this.themeButton,
        iconButton('fullscreen', t('editor.hide'), () => this.toggleTeachingMode()),
        iconButton('help', t('editor.help'), openHelp),
      ),
      this.dock.element,
      this.selection.bar,
      h(
        'div',
        { class: 'panel zoom' },
        iconButton('minus', t('editor.zoomOut'), () => this.canvas.zoomBy(1 / 1.25)),
        this.zoomLabel,
        iconButton('plus', t('editor.zoomIn'), () => this.canvas.zoomBy(1.25)),
        iconButton('home', t('editor.home'), (e) => {
          hop(e.currentTarget.firstElementChild);
          this.canvas.goHome();
        }),
        iconButton('fit', t('editor.fit'), (e) => {
          spread(e.currentTarget.querySelector('path'));
          this.canvas.showEverything();
        }),
      ),
      iconButton('fullscreen', t('editor.show'), () => this.toggleTeachingMode(), {
        class: 'icon-button show-buttons',
      }),
    );
    document.title = `${this.name} · Tiza`;
    this.#updateThemeButton();
    root.replaceChildren(this.element);
    this.listen(document, 'fullscreenchange', () => {
      if (!document.fullscreenElement) this.element.classList.remove('teaching');
    });
  }

  // ---------------------------------------------------------------- state
  get isDark() {
    return document.documentElement.dataset.theme === 'dark';
  }

  get pen() {
    return this.settings.pens[this.settings.pen] || this.settings.pens[0];
  }

  get isErasing() {
    return ERASERS.includes(this.tool);
  }

  /** Radius of the eraser, in board units: on screen it is always the same size. */
  get eraserRadius() {
    return this.settings.eraserRadius / this.canvas.view.zoom;
  }

  eraserShape(tool = this.tool) {
    return tool === 'partialEraser' ? this.settings.eraserShape : 'circle';
  }

  content() {
    return { version: 1, background: this.background, pages: this.pages, items: this.items };
  }

  /** Change the paper: `background` or `pages`. */
  setPaper(changes) {
    Object.assign(this, changes);
    this.canvas.invalidate();
    this.saver.markDirty();
  }

  /** Replace the items as one step that can be undone. */
  commit(items) {
    const before = this.items;
    this.items = items;
    this.recordChange(before);
    this.canvas.invalidateDiff(before, items);
  }

  /** Make undo go back to `before`, for changes that were already applied while dragging. */
  recordChange(before) {
    this.history.push(before);
    this.saver.markDirty();
    this.canvas.requestPaint();
  }

  undo() {
    this.#travel('undo');
  }

  redo() {
    this.#travel('redo');
  }

  #travel(direction) {
    if (this.gesture) return this.cancelGesture(); // halfway through a stroke, it drops the stroke
    if (this.selection.crop) return this.selection.endCrop(false);
    const items = this.history[direction](this.items);
    if (!items) return;
    const before = this.items;
    this.items = items;
    this.selection.forgetMissing();
    this.saver.markDirty();
    this.canvas.invalidateDiff(before, items);
    this.canvas.requestPaint();
  }

  cancelGesture() {
    this.gesture?.cancel?.();
    this.gesture = null;
    this.canvas.requestPaint();
  }

  // ---------------------------------------------------------------- tools
  use(tool) {
    if (this.selection.crop) this.selection.endCrop(true);
    if (ERASERS.includes(tool)) {
      if (!this.isErasing) this.toolBeforeEraser = this.tool;
      this.settings.eraser = tool;
      this.app.saveSettings();
    }
    this.tool = tool;
    if (tool !== 'select') this.selection.clear();
    this.dock.update();
    this.canvas.requestPaint();
  }

  usePen(index) {
    if (!this.settings.pens[index]) return;
    this.settings.pen = index;
    this.app.saveSettings();
    this.use('pen');
  }

  /** Turn on or off the correction of the handwriting while writing. */
  toggleImproveWriting() {
    this.settings.improveWriting = !this.settings.improveWriting;
    this.app.saveSettings();
    this.dock.update();
    toast(t(this.settings.improveWriting ? 'tool.improveOn' : 'tool.improveOff'));
  }

  useShape(shape) {
    this.shape = shape;
    this.use('shape');
  }

  toggleEraser() {
    this.use(this.isErasing ? this.toolBeforeEraser : this.settings.eraser);
  }

  /** Hide every button and go full screen, to share the screen while teaching. */
  toggleTeachingMode() {
    const teaching = this.element.classList.toggle('teaching');
    closePopover();
    if (teaching) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen();
    this.canvas.focus();
  }

  onThemeChange() {
    this.#updateThemeButton();
    this.dock.rebuildPens();
    this.dock.update();
    this.canvas.invalidate();
    this.canvas.paint();
  }

  #updateThemeButton() {
    this.themeButton.innerHTML = ICONS[this.isDark ? 'sun' : 'moon'];
  }

  /** Called by the canvas after painting. */
  onPaint() {
    this.zoomLabel.textContent = `${Math.round(this.canvas.view.zoom * 100)} %`;
    this.dock.updateHistoryButtons();
  }

  // ---------------------------------------------------------------- items
  /** Add items and leave them selected. */
  insert(items) {
    this.commit([...this.items, ...items]);
    this.use('select');
    this.selection.set(items);
  }

  bounds() {
    return boxOfAll(this.items);
  }

  /** Finish whatever is half done: a text being written, a crop. */
  settle() {
    this.text.close();
    if (this.selection.crop) this.selection.endCrop(true);
  }

  saveEverything() {
    return this.saver.saveEverything();
  }

  destroy() {
    this.lifetime.abort();
    this.saver.stop();
    closePopover();
  }
}
