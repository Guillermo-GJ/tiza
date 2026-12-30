// How the library moves: boards that change place glide there, and those that leave fly to the
// folder where they are now. It only looks at what is on screen before and after a change.
import { hop, reducedMotion } from './ui.js';

const GLIDE = { duration: 420, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)' };
const FLIGHT = { duration: 460, easing: 'cubic-bezier(0.45, 0, 0.2, 1)', fill: 'forwards' };
const VANISH = { duration: 240, easing: 'ease-in', fill: 'both' };
const STAGGER = 35; // ms
const VANISHED = { opacity: [1, 0], transform: ['none', 'scale(0.8)'] };

const isStill = () => reducedMotion() || document.hidden;
const isOnScreen = ({ top, bottom }) => bottom > 0 && top < innerHeight;
const middle = ({ left, top, width, height }) => [left + width / 2, top + height / 2];

/** Where each board on screen is: a map from its id to { element, box }. */
export function placesOf(grid) {
  const places = new Map();
  if (isStill()) return places;
  for (const element of grid.querySelectorAll('.card')) {
    const box = element.getBoundingClientRect();
    if (isOnScreen(box)) places.set(element.dataset.id, { element, box });
  }
  return places;
}

/**
 * Animate the change from the places of before to the current ones. `destinationOf(id)` returns the
 * element where a board that is no longer there has gone, or nothing if it does not exist anymore.
 */
export function moveCards(grid, before, destinationOf) {
  if (!before.size || isStill()) return;
  const after = placesOf(grid);
  for (const [id, { element, box }] of after) {
    const old = before.get(id)?.box;
    if (!old) {
      element.animate({ opacity: [0, 1], transform: ['scale(0.88)', 'none'] }, GLIDE);
    } else if (old.left !== box.left || old.top !== box.top) {
      const from = `translate(${old.left - box.left}px, ${old.top - box.top}px)`;
      element.animate({ transform: [from, 'none'] }, GLIDE);
    }
  }
  for (const [id, { element, box }] of before) {
    if (!after.has(id) && !grid.querySelector(`[data-id="${id}"]`)) {
      leave(element, box, destinationOf(id));
    }
  }
}

function leave(element, box, destination) {
  element.classList.remove('dragging');
  element.classList.add('flying');
  element.setAttribute('aria-hidden', 'true');
  element.inert = true;
  Object.assign(element.style, {
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
  });
  document.body.append(element);
  let animation;
  if (destination) {
    const [x, y] = middle(box);
    const [toX, toY] = middle(destination.getBoundingClientRect());
    const end = `translate(${toX - x}px, ${toY - y}px) scale(0.08)`;
    animation = element.animate(
      { transform: ['none', end], opacity: [1, 0.9, 0], offset: [0, 0.75, 1] },
      FLIGHT,
    );
    setTimeout(() => destination.isConnected && hop(destination), FLIGHT.duration * 0.8);
  } else {
    animation = element.animate(VANISHED, VANISH);
  }
  animation.finished.finally(() => element.remove());
}

/** Make every board on screen vanish, one after another. */
export function vanish(grid) {
  const cards = [...placesOf(grid).values()];
  const animations = cards.map(({ element }, i) =>
    element.animate(VANISHED, { ...VANISH, delay: Math.min(i, 12) * STAGGER }),
  );
  return Promise.allSettled(animations.map((animation) => animation.finished));
}

/** Slide the mark of the current folder from where it was. */
export function slideMark(button, from) {
  if (!from || isStill()) return;
  const { left, top } = button.getBoundingClientRect();
  const start = `translate(${from.left - left}px, ${from.top - top}px)`;
  button.animate({ transform: [start, 'none'] }, { ...GLIDE, pseudoElement: '::before' });
}
