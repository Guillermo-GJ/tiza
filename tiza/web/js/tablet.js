// The button that turns a Repaper tablet on, through repaper-linux (see tiza/tablet.py).
import { api } from './api.js';
import { reasonOf, t } from './i18n.js';
import { ICONS } from './icons.js';
import { field, h, popover, segmented, toast } from './ui.js';

const ROTATION_KEY = 'tiza-tablet-rotation';
const CHECK_EVERY = 5000;
// Degrees the tablet is turned, by the side its cable comes out of.
const ROTATIONS = { left: 270, top: 0, right: 90, bottom: 180 };
const REASONS = ['unplugged', 'driver', 'permission', 'failed'];

let state = { supported: false, on: false };
let busy = false;
let message = '';
let timer = 0;
let render = () => {}; // of the button on screen; there is only one at a time

const side = () => localStorage.getItem(ROTATION_KEY) || 'left';

function update(newState) {
  state = newState;
  clearTimeout(timer);
  if (state.on) timer = setTimeout(watch, CHECK_EVERY);
  render();
}

/** While it is on, notice when it is unplugged. */
async function watch() {
  const current = await api.tablet().catch(() => state);
  if (busy) return;
  if (!current.on) toast(t('tablet.lost'));
  update(current);
}

async function run(action, text) {
  busy = true;
  message = text;
  render();
  let result = { ...state, on: false };
  try {
    result = await action();
    message = '';
  } catch (error) {
    const known = REASONS.includes(error.message);
    message = known ? t(`tablet.${error.message}`) : reasonOf(error);
    if (!document.querySelector('.popover.tablet')) toast(message);
  }
  busy = false;
  update(result);
}

const turnOn = () => run(() => api.startTablet(ROTATIONS[side()]), t('tablet.starting'));
const turnOff = () => run(() => api.stopTablet(), '');

export function tabletButton() {
  let cable;
  const status = h('p', { role: 'status' });
  const action = h('button', {
    type: 'button',
    class: 'primary',
    onclick: () => (state.on ? turnOff() : turnOn()),
  });
  const button = h('button', {
    type: 'button',
    class: 'icon-button',
    title: t('tablet.tablet'),
    'aria-label': t('tablet.tablet'),
    html: ICONS.tablet,
    onclick() {
      // One click is enough to turn it on; the panel tells how it went.
      if (open() && !state.on && !busy) turnOn();
    },
  });

  function open() {
    const sides = Object.keys(ROTATIONS).map((name) => [name, t(`tablet.${name}`)]);
    cable = segmented(t('tablet.cable'), sides, side(), (name) => {
      localStorage.setItem(ROTATION_KEY, name);
      if (state.on && !busy) turnOn();
    });
    render();
    const content = [status, field(t('tablet.cable'), cable), action];
    return popover(button, content, 'wide tablet');
  }

  render = () => {
    button.hidden = !state.supported;
    button.setAttribute('aria-pressed', String(state.on));
    button.classList.toggle('working', busy);
    status.textContent = message || t(state.on ? 'tablet.on' : 'tablet.off');
    action.textContent = t(state.on ? 'tablet.turnOff' : 'tablet.turnOn');
    action.disabled = busy;
    cable?.toggleAttribute('inert', busy);
  };
  render();
  if (!busy) api.tablet().then(update, () => {});
  return button;
}
