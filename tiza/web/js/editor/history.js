// Undo and redo. Item lists are immutable, so remembering a step is keeping a reference.

const MAX_STEPS = 300;

export class History {
  #past = [];
  #future = [];

  push(items) {
    this.#past.push(items);
    if (this.#past.length > MAX_STEPS) this.#past.shift();
    this.#future.length = 0;
  }

  /** Take the current items and return the previous ones, or null if there are none. */
  undo(current) {
    return this.#move(this.#past, this.#future, current);
  }

  redo(current) {
    return this.#move(this.#future, this.#past, current);
  }

  #move(from, to, current) {
    if (!from.length) return null;
    to.push(current);
    return from.pop();
  }

  get canUndo() {
    return this.#past.length > 0;
  }

  get canRedo() {
    return this.#future.length > 0;
  }
}
