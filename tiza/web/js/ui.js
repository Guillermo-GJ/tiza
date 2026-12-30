// Shared interface building blocks.
import { ICONS } from './icons.js';

/** h('button', { class: 'x', onclick }, ...children) */
export function h(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value == null || value === false) continue;
    if (name.startsWith('on')) element.addEventListener(name.slice(2), value);
    else if (name === 'html')
      element.innerHTML = value; // only ever used with our own SVG
    else if (name === 'value') element.value = value;
    else element.setAttribute(name, value === true ? '' : value);
  }
  element.append(...children.flat(Infinity).filter((child) => child != null && child !== false));
  return element;
}

export function iconButton(icon, label, onclick, attributes = {}) {
  return h('button', {
    type: 'button',
    class: 'icon-button',
    title: label,
    'aria-label': label.replace(/ \(.*\)$/, ''), // the shortcut is only for the tooltip
    html: ICONS[icon],
    onclick,
    ...attributes,
  });
}

// ------------------------------------------------------------------ motion
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Run a change of the page as a smooth transition, where the engine supports it. */
export function transition(change) {
  if (!document.startViewTransition || reducedMotion() || document.hidden) return change();
  return document.startViewTransition(change).updateCallbackDone;
}

/**
 * Make an element that fills the window grow out of a box of what is behind it, which vanishes. They
 * only move, scale and fade, which the graphics card does on its own: it stays smooth even if the page
 * is busy.
 */
export function growFrom(element, { left, top, width }, behind) {
  // Gone before the end: its last buttons would flicker around the edges.
  behind.animate({ opacity: [1, 0] }, { duration: 260, fill: 'forwards' });
  element.animate({ opacity: [0, 1] }, { duration: 130, easing: 'ease-out' });
  const start = `translate(${left}px, ${top}px) scale(${width / innerWidth})`;
  return element.animate(
    { transform: [start, 'none'], transformOrigin: ['0 0', '0 0'] },
    // It waits for the first frame, which is the slowest one, to be on the screen.
    { duration: 520, delay: 35, fill: 'backwards', easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
  ).finished;
}

function react(icon, keyframes) {
  if (!reducedMotion()) icon.animate(keyframes, { duration: 450, easing: 'ease-out' });
}

/** The icon jumps when it is pressed. */
export const hop = (icon) =>
  react(icon, {
    transform: ['none', 'translateY(-4px)', 'translateY(1px) scale(1.06, 0.92)', 'none'],
    offset: [0, 0.35, 0.7, 1],
  });

/** A part of the icon shrinks and opens again when it is pressed. */
export const spread = (part) =>
  react(part, {
    transform: ['none', 'scale(0.72)', 'scale(1.12)', 'none'],
    offset: [0, 0.3, 0.7, 1],
    transformOrigin: Array(4).fill('12px 12px'),
  });

/** Play the exit animation of an element and then remove it. */
function dismiss(element) {
  if (!element.isConnected || element.classList.contains('leaving')) return;
  element.classList.add('leaving');
  const animations = element.getAnimations();
  if (!animations.length) return element.remove();
  Promise.allSettled(animations.map((a) => a.finished)).then(() => element.remove());
}

// ------------------------------------------------------------------ toasts
let currentToast;

export function toast(message, { action, onAction, sticky } = {}) {
  if (currentToast) dismiss(currentToast);
  const element = h(
    'div',
    { class: 'toast', role: 'status' },
    h('span', {}, message),
    action &&
      h(
        'button',
        {
          type: 'button',
          onclick() {
            dismiss(element);
            onAction();
          },
        },
        action,
      ),
  );
  currentToast = element;
  document.body.append(element);
  if (!sticky) setTimeout(() => dismiss(element), action ? 8000 : 3500);
  return { close: () => dismiss(element) };
}

// ------------------------------------------------------------------ dialogs
/**
 * Modal dialog. Buttons are [text, value, class] and it resolves to the value of the one
 * pressed, or null if the dialog was closed in any other way.
 */
export function dialog(title, content, buttons) {
  return new Promise((resolve) => {
    const element = h(
      'dialog',
      { 'aria-label': title },
      h(
        'form',
        { method: 'dialog' },
        h('h2', {}, title),
        content,
        h(
          'div',
          { class: 'dialog-buttons' },
          buttons.map(([text, value, className]) => h('button', { value, class: className }, text)),
        ),
      ),
    );
    element.addEventListener('close', () => {
      const exit = element.getAnimations({ subtree: true }).map((a) => a.finished);
      Promise.allSettled(exit).then(() => element.remove());
      resolve(element.returnValue || null);
    });
    element.addEventListener('click', (e) => {
      if (e.target === element) element.close();
    });
    document.body.append(element);
    element.showModal();
  });
}

// ------------------------------------------------------------------ popovers
let currentPopover;

export function closePopover() {
  if (!currentPopover) return false;
  const { element, anchor } = currentPopover;
  currentPopover = null;
  dismiss(element);
  anchor.setAttribute('aria-expanded', 'false');
  return true;
}

/** Small panel next to a button. Clicking the button again, outside, or Escape closes it. */
export function popover(anchor, content, className = '') {
  const reopened = currentPopover?.anchor === anchor;
  closePopover();
  if (reopened) return null;
  const element = h('div', { class: `popover ${className}` }, content);
  document.body.append(element);

  const MARGIN = 10;
  const dock = anchor.closest('.dock');
  const button = anchor.getBoundingClientRect();
  const box = (dock || anchor).getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = element;
  const center = button.left + button.width / 2;
  const middle = button.top + button.height / 2;
  const gap = dock ? 26 : MARGIN; // the current pen sticks out of the dock
  const below = box.top < innerHeight / 2;
  let left = center - width / 2;
  let top = below ? box.bottom + MARGIN : box.top - height - gap;
  if (dock?.dataset.edge) {
    left = dock.dataset.edge === 'left' ? box.right + gap : box.left - width - gap;
    top = middle - height / 2;
  }
  left = Math.max(MARGIN, Math.min(innerWidth - width - MARGIN, left));
  top = Math.max(MARGIN, Math.min(innerHeight - height - MARGIN, top));
  element.style.left = `${left}px`;
  element.style.top = `${top}px`;
  // It grows out of the button that opened it.
  element.style.transformOrigin = `${center - left}px ${middle - top}px`;

  anchor.setAttribute('aria-expanded', 'true');
  currentPopover = { element, anchor };
  return element;
}

addEventListener(
  'pointerdown',
  (e) => {
    if (!currentPopover) return;
    const { element, anchor } = currentPopover;
    if (!element.contains(e.target) && !anchor.contains(e.target)) closePopover();
  },
  true,
);

// ------------------------------------------------------------------ form controls
/**
 * Exclusive options with a thumb that slides to the chosen one. Options are [value, label];
 * with `icons`, the value is also the name of the icon to show.
 */
export function segmented(label, options, value, onChange, { icons } = {}) {
  const group = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label });
  const moveThumb = (index) => {
    group.style.setProperty('--index', index);
    group.classList.toggle('empty', index < 0);
  };
  options.forEach(([optionValue, text], index) => {
    const button = h(
      'button',
      {
        type: 'button',
        role: 'radio',
        'aria-checked': String(optionValue === value),
        ...(icons && { title: text, 'aria-label': text, html: ICONS[optionValue] }),
        onclick() {
          for (const other of group.children) {
            other.setAttribute('aria-checked', String(other === button));
          }
          moveThumb(index);
          onChange(optionValue);
        },
      },
      icons ? null : text,
    );
    group.append(button);
  });
  group.style.setProperty('--count', options.length);
  moveThumb(options.findIndex(([optionValue]) => optionValue === value));
  return group;
}

export const field = (label, control) =>
  h('div', { class: 'field' }, h('span', { class: 'field-label' }, label), control);

/** Drop-down list. Options are [value, label]. */
export const select = (label, options, value, onChange) =>
  h(
    'select',
    { 'aria-label': label, onchange: (e) => onChange(e.target.value) },
    options.map(([optionValue, text]) =>
      h('option', { value: optionValue, selected: optionValue === value }, text),
    ),
  );

export const checkbox = (label, checked, onChange) =>
  h(
    'label',
    { class: 'checkbox' },
    h('input', { type: 'checkbox', checked, onchange: (e) => onChange(e.target.checked) }),
    label,
  );

export const note = (text) => h('p', { class: 'note' }, text);

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  h('a', { href: url, download: name.replace(/[\\/:*?"<>|]+/g, '-') }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
