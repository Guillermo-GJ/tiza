// Copy, cut, paste and drop: board items, pictures and text.
import { api } from '../api.js';
import { exportPng } from '../export.js';
import { boxOfAll } from '../geometry.js';
import { reasonOf, t } from '../i18n.js';
import { getPicture, measureText, pictureTone } from '../render.js';
import { h, toast } from '../ui.js';
import { newId } from './ids.js';
import { DEFAULT_COLOR } from './pens.js';
import { Selection } from './selection.js';
import { DEFAULT_TEXT_SIZE } from './text-editor.js';

const STORAGE_KEY = 'tiza-clipboard';
const MARKER = /data-tiza="([\w-]+)"/;
const IMAGE_TYPES = 'image/png,image/jpeg,image/webp,image/gif';

// Board items are kept here; the system clipboard only gets a mark with their id. That way we
// know whether something else was copied afterwards.
let copied = null;

/** Forget what was copied if it has any of these pictures, which have been deleted. */
export function forgetPictures(names) {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (names.some((name) => stored?.includes(name))) localStorage.removeItem(STORAGE_KEY);
  if (copied?.items.some((item) => names.includes(item.asset))) copied = null;
}

const isInField = (e) => e.target.closest?.('input, textarea, dialog');
const imagesIn = (transfer) => [...transfer.files].filter((f) => f.type.startsWith('image/'));

export class Clipboard {
  constructor(editor) {
    this.editor = editor;
    editor.listen(document, 'copy', (e) => this.#copy(e));
    editor.listen(document, 'cut', (e) => this.#copy(e, { cut: true }));
    editor.listen(document, 'paste', (e) => this.#paste(e));
    editor.listen(document, 'dragover', (e) => e.preventDefault());
    editor.listen(document, 'drop', (e) => {
      e.preventDefault();
      const files = imagesIn(e.dataTransfer);
      if (files.length) this.addImages(files, editor.canvas.toBoard(e.clientX, e.clientY));
    });
  }

  #copy(event, { cut = false } = {}) {
    const { selection } = this.editor;
    if (isInField(event) || !selection.size) return;
    event.preventDefault();
    copied = { id: newId(), items: selection.items };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(copied)); // for other windows
    } catch {
      // Too big: it can only be pasted in this one.
    }
    event.clipboardData.setData('text/html', `<span data-tiza="${copied.id}">Tiza</span>`);
    if (cut) selection.delete();
  }

  #paste(event) {
    if (isInField(event)) return;
    event.preventDefault();
    const data = event.clipboardData;
    const marker = data.getData('text/html').match(MARKER);
    if (marker) return this.#pasteItems(marker[1]);
    const files = imagesIn(data);
    if (files.length) return this.addImages(files);
    const text = data.getData('text/plain').trim();
    if (text) return this.#pasteText(text);
    toast(t('clipboard.empty'));
  }

  #pasteItems(id) {
    if (copied?.id !== id) {
      try {
        copied = JSON.parse(localStorage.getItem(STORAGE_KEY));
      } catch {
        copied = null;
      }
    }
    if (copied?.id !== id) return toast(t('clipboard.gone'));
    const { canvas, pointer } = this.editor;
    const [x, y] = pointer ? canvas.toBoard(...pointer) : canvas.center();
    const [x0, y0, x1, y1] = boxOfAll(copied.items);
    this.editor.insert(Selection.clone(copied.items, x - (x0 + x1) / 2, y - (y0 + y1) / 2));
  }

  #pasteText(text) {
    const size = DEFAULT_TEXT_SIZE;
    const [x, y] = this.editor.canvas.center();
    const box = measureText(text, size);
    const item = { id: newId(), type: 'text', text, color: DEFAULT_COLOR, size, angle: 0 };
    this.editor.insert([{ ...item, x, y, ...box }]);
  }

  chooseImages() {
    const input = h('input', {
      type: 'file',
      accept: IMAGE_TYPES,
      multiple: true,
      onchange: () => input.files.length && this.addImages([...input.files]),
    });
    input.click();
  }

  async addImages(files, position = this.editor.canvas.center()) {
    const progress = toast(t('image.adding'), { sticky: true });
    const images = [];
    let failure = '';
    for (const file of files) {
      try {
        images.push(await this.#upload(file, position, images.length));
      } catch (error) {
        failure = error.status === 400 ? t('image.badFormat') : reasonOf(error);
      }
    }
    progress.close();
    if (failure) toast(t('image.error', { reason: failure }));
    if (images.length && !this.editor.lifetime.signal.aborted) this.editor.insert(images);
  }

  async #upload(file, [x, y], index) {
    const { width, height, pixelRatio, view } = this.editor.canvas;
    const asset = await api.uploadAsset(file);
    const picture = getPicture(asset);
    if (!(await picture.ready)) throw new Error(t('image.damaged'));
    // Screenshots are shown at their real size, unless they do not fit.
    const w = picture.img.naturalWidth / pixelRatio;
    const imageHeight = picture.img.naturalHeight / pixelRatio;
    const fit = Math.min(1, (width * 0.7) / w, (height * 0.65) / imageHeight);
    const factor = fit / view.zoom;
    const offset = (index * 28) / view.zoom;
    const tone = pictureTone(asset);
    return {
      id: newId(),
      type: 'image',
      asset,
      x: x + offset,
      y: y + offset,
      w: w * factor,
      h: imageHeight * factor,
      angle: 0,
      crop: [0, 0, 1, 1],
      flipX: 1,
      flipY: 1,
      ...(tone && { tone }),
    };
  }

  async copyAsImage() {
    try {
      const png = exportPng(this.editor.selection.items, { theme: 'light', background: 'blank' });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      toast(t('clipboard.copied'));
    } catch {
      toast(t('clipboard.denied'));
    }
  }
}
