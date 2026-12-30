// Smooths handwriting while it is being written.
//
// Every point moves to a curve fitted to its neighbors, before and after it (local quadratic
// regression). That removes the tremor of the hand without shrinking letters nor falling behind
// the pen: the line is corrected as soon as more of it is known, so only its last bit changes.
// Fast strokes have their points further apart, so they are smoothed over a longer stretch.
//
// The width follows the speed, like ink does: thick when going slowly and thin when going fast.

const MIN_NEIGHBORS = 3; // on each side, however far apart they are
const CORNER = Math.cos((70 * Math.PI) / 180); // sharper turns are kept, like the tip of a "7"

const SPEED_SPAN = 4; // points on each side that count for the speed…
const WIDTH_SPAN = 3; // …and for the width, so that it changes gradually
const NARROWEST = 35; // %

const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * @param {number} reach how far the neighbors of a point are looked for, in the units of points
 * @param {number} pixel size of a pixel of the screen, in the same units
 */
export function createSmoother(reach, pixel = 1) {
  const span = reach / 2; // stretch on each side of a point to see whether it is a corner
  const xs = [];
  const ys = [];
  const lengths = []; // along the stroke, up to each point
  const sharpness = []; // cosine of the turn at each point, once enough of what follows is known
  const times = []; // ms
  const speedWidths = []; // width at each point according only to its speed
  const widths = [];
  const smooth = []; // x, y, x, y…
  let settled = 0; // points that will not change any more

  /**
   * Point from which to look at the turn at `i`, in a direction. It is at least two points away:
   * looking only at the next one, any tremor would seem a corner.
   */
  function lookout(i, direction) {
    const last = direction < 0 ? 0 : xs.length - 1;
    let j = i + direction;
    while (j !== last && (Math.abs(j - i) < 2 || Math.abs(lengths[j] - lengths[i]) < span)) {
      j += direction;
    }
    return j;
  }

  function turnAt(i) {
    if (i === 0 || i === xs.length - 1) return 1;
    const a = lookout(i, -1);
    const b = lookout(i, 1);
    const [ux, uy, vx, vy] = [xs[i] - xs[a], ys[i] - ys[a], xs[b] - xs[i], ys[b] - ys[i]];
    return (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
  }

  /** Whether it is the sharpest point of a sharp turn. */
  function isCorner(i) {
    const turn = sharpness[i];
    if (turn > CORNER) return false;
    for (const direction of [-1, 1]) {
      for (let j = i + direction; j > 0 && j < xs.length - 1; j += direction) {
        if (Math.abs(lengths[j] - lengths[i]) > span) break;
        if (sharpness[j] < turn || (sharpness[j] === turn && direction < 0)) return false;
      }
    }
    return true;
  }

  /** How far the neighbors of a point are looked for: within reach, but never too few. */
  function windowOf(i, direction) {
    const far = lengths[i + direction * MIN_NEIGHBORS] ?? lengths[i];
    return Math.max(reach, Math.abs(far - lengths[i]) * 1.2);
  }

  /** Whether everything that a point depends on is already known. */
  function isSettled(i) {
    const last = xs.length - 1;
    if (i + MIN_NEIGHBORS > last) return false;
    // The corners among its neighbors, which depend on the turns around them…
    const end = lengths[i] + windowOf(i, 1) + span;
    let j = i;
    while (j < last && lengths[j + 1] <= end) j++;
    // …and these, on what comes next.
    return j < last && lookout(j, 1) < last;
  }

  function smoothPoint(i) {
    const last = xs.length - 1;
    if (i === 0 || i === last || isCorner(i)) return [xs[i], ys[i]];
    // Sums of the weighted regression x(s) = a + b·s + c·s², with s measured from the point.
    let [s0, s1, s2, s3, s4] = [1, 0, 0, 0, 0];
    let [x0, x1, x2, y0, y1, y2] = [0, 0, 0, 0, 0, 0]; // relative to the point
    for (const direction of [-1, 1]) {
      const window = windowOf(i, direction);
      for (let j = i + direction; j >= 0 && j <= last; j += direction) {
        const s = lengths[j] - lengths[i];
        const u = Math.abs(s) / window;
        if (u >= 1) break;
        const weight = (1 - u ** 3) ** 3;
        const [dx, dy] = [xs[j] - xs[i], ys[j] - ys[i]];
        const [ws, wss] = [weight * s, weight * s * s];
        s0 += weight;
        s1 += ws;
        s2 += wss;
        s3 += wss * s;
        s4 += wss * s * s;
        x0 += weight * dx;
        x1 += ws * dx;
        x2 += wss * dx;
        y0 += weight * dy;
        y1 += ws * dy;
        y2 += wss * dy;
        if (isCorner(j)) break; // each side of a corner is smoothed on its own
      }
    }
    // Value of the parabola at s = 0, by Cramer's rule.
    const [a, b, c] = [s2 * s4 - s3 * s3, s2 * s3 - s1 * s4, s1 * s3 - s2 * s2];
    const determinant = s0 * a + s1 * b + s2 * c;
    if (Math.abs(determinant) <= 1e-9 * s0 * s2 * s4) return [xs[i], ys[i]];
    return [
      xs[i] + (x0 * a + x1 * b + x2 * c) / determinant,
      ys[i] + (y0 * a + y1 * b + y2 * c) / determinant,
    ];
  }

  /** Width, in %, for the speed around a point. */
  function speedWidth(i) {
    const from = Math.max(0, i - SPEED_SPAN);
    const to = Math.min(xs.length - 1, i + SPEED_SPAN);
    const distance = (lengths[to] - lengths[from]) / pixel;
    const speed = distance / Math.max(1, times[to] - times[from]); // px/ms
    return Math.max(NARROWEST, 100 - (80 * speed) / (speed + 1));
  }

  function updateWidths() {
    const n = xs.length;
    for (let i = Math.max(0, n - 1 - SPEED_SPAN); i < n; i++) speedWidths[i] = speedWidth(i);
    for (let i = Math.max(0, n - 1 - SPEED_SPAN - WIDTH_SPAN); i < n; i++) {
      const around = speedWidths.slice(Math.max(0, i - WIDTH_SPAN), i + WIDTH_SPAN + 1);
      widths[i] = Math.round(average(around));
    }
  }

  return {
    /** Add a point. Only the end of the stroke is computed again, however long it is. */
    add(x, y, time = 0) {
      const n = xs.length;
      lengths.push(n ? lengths[n - 1] + Math.hypot(x - xs[n - 1], y - ys[n - 1]) : 0);
      xs.push(x);
      ys.push(y);
      times.push(time);
      updateWidths();
      for (let i = settled; i <= n; i++) sharpness[i] = turnAt(i);
      for (let i = settled; i <= n; i++) [smooth[2 * i], smooth[2 * i + 1]] = smoothPoint(i);
      while (isSettled(settled)) settled++;
    },
    /** Smoothed points, as x, y, x, y… */
    points: smooth,
    /** How wide the stroke is at each point, in %. */
    widths,
  };
}
