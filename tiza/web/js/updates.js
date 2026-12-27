// The button that looks for updates and installs them. Only the desktop window shows it.
import { api } from './api.js';
import { reasonOf, t } from './i18n.js';
import { ICONS } from './icons.js';
import { h, toast } from './ui.js';

const UPDATED_KEY = 'tiza-updated';
const CHECK_EVERY = 30 * 60000;

let state = { supported: false, available: false };
let checkedAt = -Infinity;
let checking;

/** Ask for the latest version. Buttons created meanwhile share the same request. */
function check() {
  checkedAt = Date.now();
  checking = api.checkUpdate().then(
    (result) => {
      state = result;
    },
    (error) => {
      if (error.status === OFFLINE) state = { ...state, supported: true };
      throw error;
    },
  );
  return checking;
}

const OFFLINE = 502;
const MESSAGES = { 409: 'update.localChanges', [OFFLINE]: 'update.offline' };
const messageOf = (error) =>
  t(MESSAGES[error.status] || 'update.error', { reason: reasonOf(error) });

export function updateButton() {
  const button = h('button', {
    type: 'button',
    onclick: () => (state.available ? install() : look()),
  });

  function render() {
    button.hidden = !state.supported;
    button.className = state.available ? 'update' : 'icon-button';
    button.title = t(state.available ? 'update.installHint' : 'update.check');
    button.innerHTML = ICONS.update;
    if (state.available) button.append(t('update.install'));
    button.setAttribute('aria-label', t(state.available ? 'update.install' : 'update.check'));
  }

  /** Run an action with the button busy, and report any error. */
  async function busy(action) {
    button.disabled = true;
    button.classList.add('busy');
    try {
      await action();
    } catch (error) {
      toast(messageOf(error));
    }
    button.disabled = false;
    button.classList.remove('busy');
    render();
  }

  const look = () =>
    busy(async () => {
      await check();
      if (!state.available) toast(t('update.none'));
    });

  const install = () =>
    busy(async () => {
      toast(t('update.working'), { sticky: true });
      await api.applyUpdate();
      localStorage.setItem(UPDATED_KEY, '1');
      location.href = '/restart'; // see tiza/desktop.py
    });

  render();
  // On its own it stays quiet: being offline is not a problem worth mentioning.
  if (Date.now() - checkedAt > CHECK_EVERY) check();
  checking.then(render, render);
  return button;
}

/** After restarting, say that the update went well. */
export function announceUpdate() {
  if (!localStorage.getItem(UPDATED_KEY)) return;
  localStorage.removeItem(UPDATED_KEY);
  toast(t('update.done'));
}
