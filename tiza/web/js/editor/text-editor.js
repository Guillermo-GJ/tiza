// Writing text on the board: a text area placed exactly where the text will be.
import { inkColor } from '../color.js';
import { toWorld } from '../geometry.js';
import { t } from '../i18n.js';
import { FONT, LINE_HEIGHT, measureText } from '../render.js';
import { h } from '../ui.js';
import { newId } from './ids.js';
import { DEFAULT_COLOR } from './pens.js';

export const DEFAULT_TEXT_SIZE = 24;

export class TextEditor {
  #session = null; // { item, corner, size, color, area }

  constructor(editor) {
    this.editor = editor;
  }

  get isOpen() {
    return this.#session !== null;
  }

  /** Edit a text item, or write a new one at a point if there is no item. */
  open(item, point) {
    const { editor } = this;
    const { pen } = editor;
    const size = item?.size || DEFAULT_TEXT_SIZE;
    const color = item?.color || (pen.highlighter ? DEFAULT_COLOR : pen.color);
    // Top left corner: it stays in place while the text grows.
    const corner = item
      ? toWorld(item, -item.w / 2, -item.h / 2)
      : [point[0], point[1] - (size * LINE_HEIGHT) / 2];
    const area = h('textarea', {
      class: 'text-area',
      'aria-label': t('text.label'),
      spellcheck: 'false',
      value: item?.text || '',
      oninput: () => this.place(),
      onblur: () => this.close(),
      onkeydown: (e) => {
        e.stopPropagation();
        if (e.key !== 'Escape' && !(e.key === 'Enter' && e.ctrlKey)) return;
        e.preventDefault();
        this.close();
        editor.canvas.focus();
      },
    });
    this.#session = { item, corner, size, color, area };
    if (item) {
      editor.canvas.hide(new Set([item.id]));
      editor.selection.clear();
    }
    editor.element.append(area);
    this.place();
    editor.canvas.requestPaint();
    area.focus();
  }

  /** Put the text area in its place, after typing or moving the board. */
  place() {
    if (!this.#session) return;
    const { item, corner, size, color, area } = this.#session;
    const { canvas, isDark } = this.editor;
    const { zoom } = canvas.view;
    const { w, h: height } = measureText(area.value || ' ', size);
    const [x, y] = canvas.toScreen(...corner);
    Object.assign(area.style, {
      left: `${x}px`,
      top: `${y}px`,
      width: `${(w + size) * zoom}px`,
      height: `${height * zoom}px`,
      font: `${size * zoom}px/${LINE_HEIGHT} ${FONT}`,
      color: inkColor(color, isDark),
      transform: `rotate(${item?.angle || 0}rad)`,
    });
  }

  close() {
    if (!this.#session) return;
    const { editor } = this;
    const { item, corner, size, color, area } = this.#session;
    this.#session = null;
    editor.canvas.hide(new Set());
    const text = area.value.trimEnd();
    area.remove();
    if (text === (item?.text || '')) return editor.canvas.requestPaint();
    if (!text) return editor.commit(editor.items.filter((other) => other !== item));

    const { w, h: height } = measureText(text, size);
    const angle = item?.angle || 0;
    const [x, y] = toWorld({ x: corner[0], y: corner[1], angle }, w / 2, height / 2);
    const base = item || { id: newId(), type: 'text', color, size, angle };
    const written = { ...base, text, x, y, w, h: height };
    const { items } = editor;
    editor.commit(
      item ? items.map((other) => (other === item ? written : other)) : [...items, written],
    );
  }
}
