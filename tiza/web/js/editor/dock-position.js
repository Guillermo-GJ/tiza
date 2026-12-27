// Moving the dock: anywhere on the board, or against a side, where it turns vertical.
import { clamp } from '../geometry.js';
import { closePopover } from '../ui.js';

const MARGIN = 12;
const TOP_MARGIN = 66; // below the panels at the top
const EDGE = 48; // px from a side at which the dock becomes vertical
const HOME_REACH = 60; // px from its usual place at which it snaps back

/**
 * The position is stored as { edge: 'left' | 'right', y } or { x, y }, the center of the dock as
 * a fraction of the window, so that it stays put when the window changes size. Without a
 * position, it is centered at the bottom.
 */
export class DockPosition {
  constructor(editor, dock, grip) {
    this.editor = editor;
    this.dock = dock;
    editor.listen(grip, 'pointerdown', (e) => this.#drag(e, grip));
    editor.listen(grip, 'dblclick', () => this.#save(null));
    editor.listen(window, 'resize', () => this.apply());
  }

  #save(position) {
    this.editor.settings.dock = position;
    this.editor.app.saveSettings();
    this.apply();
  }

  apply(position = this.editor.settings.dock) {
    const { dock } = this;
    const edge = position?.edge || '';
    dock.classList.toggle('vertical', edge !== '');
    dock.dataset.edge = edge;
    const { offsetWidth: width, offsetHeight: height } = dock;
    const maxX = innerWidth - width - MARGIN;
    const maxY = innerHeight - height - MARGIN;
    let x = (innerWidth - width) / 2;
    let y = maxY;
    if (edge) x = edge === 'left' ? MARGIN : maxX;
    else if (position) x = position.x * innerWidth - width / 2;
    if (position) y = position.y * innerHeight - height / 2;
    dock.style.left = `${clamp(x, MARGIN, Math.max(MARGIN, maxX))}px`;
    dock.style.top = `${clamp(y, Math.min(TOP_MARGIN, maxY), Math.max(MARGIN, maxY))}px`;
  }

  #drag(event, grip) {
    if (event.button !== 0) return;
    event.preventDefault();
    closePopover();
    const { dock } = this;
    const box = dock.getBoundingClientRect();
    const offsetX = event.clientX - (box.left + box.width / 2);
    const offsetY = event.clientY - (box.top + box.height / 2);
    let position;

    const move = (e) => {
      if (!position && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 4) return;
      const y = (e.clientY - offsetY) / innerHeight;
      if (e.clientX < EDGE) position = { edge: 'left', y: e.clientY / innerHeight };
      else if (e.clientX > innerWidth - EDGE)
        position = { edge: 'right', y: e.clientY / innerHeight };
      else position = { x: (e.clientX - offsetX) / innerWidth, y };
      dock.classList.add('moving');
      this.apply(position);
    };
    const end = () => {
      grip.removeEventListener('pointermove', move);
      dock.classList.remove('moving');
      if (position) this.#save(this.#isHome(position) ? null : position);
    };
    grip.setPointerCapture(event.pointerId);
    grip.addEventListener('pointermove', move);
    grip.addEventListener('lostpointercapture', end, { once: true });
  }

  #isHome({ edge, x, y }) {
    if (edge) return false;
    const homeY = innerHeight - MARGIN - this.dock.offsetHeight / 2;
    return Math.hypot(x * innerWidth - innerWidth / 2, y * innerHeight - homeY) < HOME_REACH;
  }
}
