// Records how the pen moves, as it arrives and before any correction, to tune the handwriting with
// real data. It is only loaded with `tiza --record DIR`, and everything stays in that folder.
import { api } from './api.js';
import { reasonOf, t } from './i18n.js';
import { toast } from './ui.js';

let samples = null;

/** The browser groups several samples in each event. */
function add(e) {
  const events = e.getCoalescedEvents?.() || [];
  for (const { clientX, clientY, timeStamp, pressure } of events.length ? events : [e]) {
    samples.push([clientX, clientY, Math.round(timeStamp * 10) / 10, pressure]);
  }
}

const listen = (type, listener) => addEventListener(type, listener, true);

listen('pointerdown', (e) => {
  if (!e.target.classList?.contains('live')) return;
  samples = [];
  add(e);
});
listen('pointermove', (e) => samples && add(e));
listen('pointerup', async (e) => {
  if (!samples) return;
  add(e);
  const stroke = {
    pointer: e.pointerType,
    tool: document.querySelector('.dock [aria-pressed="true"]')?.getAttribute('aria-label'),
    pixelRatio: devicePixelRatio,
    samples,
  };
  samples = null;
  try {
    await api.record(stroke);
  } catch (error) {
    toast(t('record.error', { reason: reasonOf(error) }));
  }
});

setTimeout(() => toast(t('record.on')), 1000); // once the language is known
