// Pointer of the pen. Wayland gives tablets a pointer of their own, which disappears when the pen
// is lifted and that some programs never show, so Tiza draws it: a ring that is easy to follow
// without looking at the hand and that waits, dimmed, where the pen was last seen.
import { h } from './ui.js';

const html = document.documentElement;
const element = h('div', { class: 'pen-pointer', 'aria-hidden': 'true' });

/** What the tip draws on the board: its color, opacity and radius, or null if it does not draw. */
export function setPenTip(tip) {
  element.classList.toggle('tip', Boolean(tip));
  if (!tip) return;
  element.style.setProperty('--tip-color', tip.color);
  element.style.setProperty('--tip-opacity', tip.opacity);
  element.style.setProperty('--tip-size', `${tip.radius * 2}px`);
}

function follow(e) {
  if (e.pointerType !== 'pen') {
    delete html.dataset.pointer;
    return element.remove();
  }
  // Dialogs are above everything else, so the pointer has to be inside them.
  const parent = document.querySelector('dialog[open]') || document.body;
  if (element.parentNode !== parent) parent.append(element);
  html.dataset.pointer = 'pen';
  element.classList.toggle('on-board', e.target.classList?.contains('live') ?? false);
  element.classList.remove('away');
  if (e.type === 'pointerdown') element.classList.add('pressed');
  if (e.type === 'pointerup') element.classList.remove('pressed');
  element.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
}

for (const type of ['pointermove', 'pointerdown', 'pointerup']) {
  addEventListener(type, follow, { capture: true, passive: true });
}
addEventListener('pointercancel', () => element.classList.remove('pressed'), true);
html.addEventListener('pointerleave', () => element.classList.add('away'));
