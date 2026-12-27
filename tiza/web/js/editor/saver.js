// Autosave. Only the differences are sent, so saving costs the same on a small or a huge board.
import { api } from '../api.js';
import { renderThumbnail } from '../export.js';
import { diff } from '../geometry.js';
import { reasonOf, t } from '../i18n.js';
import { dialog, h, toast } from '../ui.js';
import { newId } from './ids.js';

const SAVE_DELAY = 900;
const RETRY_DELAY = 4000;

export class Saver {
  #rev;
  #changes = 0; // how many changes there have been…
  #savedChanges = 0; // …and up to which one is saved
  #savedItems;
  #request = null; // kept until it succeeds, to be able to repeat it
  #saving = null;
  #timer = 0;
  #inConflict = false;
  #thumbnailOutdated;

  constructor(editor, board) {
    this.editor = editor;
    this.#rev = board.rev;
    this.#savedItems = editor.items;
    this.#thumbnailOutdated = !board.thumbnail && editor.items.length > 0;
    this.status = h('span', { class: 'status', 'aria-live': 'polite' }, t('save.saved'));
    editor.listen(window, 'beforeunload', (e) => {
      if (!this.#isDirty) return;
      this.save();
      e.preventDefault();
    });
    editor.listen(document, 'visibilitychange', () => {
      if (document.hidden) this.save().then(() => this.#saveThumbnail());
    });
    editor.listen(window, 'popstate', () => this.leave());
  }

  get #isDirty() {
    return this.#changes !== this.#savedChanges;
  }

  #showStatus(text, isError = false) {
    this.status.textContent = text;
    this.status.classList.toggle('error', isError);
  }

  #schedule(delay) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.save(), delay);
  }

  markDirty() {
    this.#changes++;
    this.#thumbnailOutdated = true;
    if (this.#inConflict) return;
    this.#showStatus(t('save.saving'));
    this.#schedule(SAVE_DELAY);
  }

  /** Save now. Resolves to whether everything is saved. */
  async save() {
    clearTimeout(this.#timer);
    if (this.#saving) {
      const ok = await this.#saving;
      return ok && this.#isDirty ? this.save() : ok;
    }
    if (!this.#isDirty) return true;
    if (this.#inConflict) return false;
    this.#saving = this.#send();
    const ok = await this.#saving;
    this.#saving = null;
    return ok;
  }

  async #send() {
    const { editor } = this;
    // If it fails, the very same request is sent again, with the same token: maybe it was saved
    // and only the answer got lost.
    this.#request ??= {
      changes: this.#changes,
      items: editor.items,
      body: {
        rev: this.#rev,
        token: newId(),
        ops: diff(this.#savedItems, editor.items),
        props: { version: 1, background: editor.background, pages: editor.pages },
      },
    };
    try {
      const { rev } = await api.save(editor.id, this.#request.body);
      this.#rev = rev;
      this.#savedChanges = this.#request.changes;
      this.#savedItems = this.#request.items;
      this.#request = null;
    } catch (error) {
      if (error.status === 409) {
        this.#resolveConflict();
      } else {
        this.#showStatus(t('save.error', { reason: reasonOf(error) }), true);
        this.#schedule(RETRY_DELAY);
      }
      return false;
    }
    if (this.#isDirty) this.#schedule(SAVE_DELAY);
    else this.#showStatus(t('save.saved'));
    return true;
  }

  async #resolveConflict() {
    const { editor } = this;
    this.#inConflict = true;
    this.#showStatus(t('save.unsaved'), true);
    const answer = await dialog(t('conflict.title'), h('p', {}, t('conflict.text')), [
      [t('conflict.other'), 'other'],
      [t('conflict.copy'), 'copy', 'primary'],
    ]);
    try {
      let next = editor.id;
      if (answer !== 'other') {
        const name = t('board.copy', { name: editor.name });
        next = (await api.create(name, editor.folder, editor.content())).id;
      }
      this.#savedChanges = this.#changes;
      editor.app.leave(next);
    } catch {
      toast(t('save.failed'), {
        action: t('action.retry'),
        onAction: () => this.#resolveConflict(),
      });
    }
  }

  async rename() {
    const { editor } = this;
    const name = editor.nameInput.value.trim();
    if (name && name !== editor.name) {
      try {
        editor.name = (await api.update(editor.id, { name })).name;
        document.title = `${editor.name} · Tiza`;
      } catch (error) {
        toast(t('editor.renameError', { reason: reasonOf(error) }));
      }
    }
    editor.nameInput.value = editor.name;
  }

  async #saveThumbnail() {
    if (!this.#thumbnailOutdated) return;
    this.#thumbnailOutdated = false;
    try {
      const { id, items, isDark } = this.editor;
      await api.saveThumbnail(id, await renderThumbnail(items, isDark ? 'dark' : 'light'));
    } catch {
      this.#thumbnailOutdated = true;
    }
  }

  async saveEverything() {
    this.editor.settle();
    await this.rename();
    const ok = await this.save();
    if (ok) await this.#saveThumbnail();
    return ok;
  }

  /** Save and go back to the library. */
  async leave() {
    const ok = await this.saveEverything();
    if (!ok) {
      if (this.#inConflict) return;
      const answer = await dialog(t('leave.title'), h('p', {}, t('leave.text')), [
        [t('leave.discard'), 'discard', 'danger'],
        [t('leave.stay'), '', 'primary'],
      ]);
      if (answer !== 'discard') return;
    }
    this.editor.app.leave(null);
  }

  stop() {
    clearTimeout(this.#timer);
  }
}
