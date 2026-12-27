// Ink adapts to the theme: what is written in black looks white on the dark board.

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export function luminance(hex) {
  const [r, g, b] = channels(hex).map((v) =>
    v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const isVisible = (hex, dark) => (dark ? luminance(hex) > 0.25 : luminance(hex) < 0.75);

const cache = new Map();

/** Color an ink is shown with: if it would blend into the board, its lightness is flipped. */
export function inkColor(hex, dark) {
  const key = `${hex}${dark}`;
  if (!cache.has(key)) cache.set(key, adapt(hex, dark));
  return cache.get(key);
}

function adapt(hex, dark) {
  if (isVisible(hex, dark)) return hex;
  const [r, g, b] = channels(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const delta = max - min;
  const saturation = delta ? delta / (1 - Math.abs(2 * lightness - 1)) : 0;
  let hue = 0;
  if (delta && max === r) hue = ((g - b) / delta + 6) % 6;
  else if (delta && max === g) hue = (b - r) / delta + 2;
  else if (delta) hue = (r - g) / delta + 4;

  let adapted = 1 - lightness;
  for (let i = 0; i < 20; i++) {
    const candidate = hslToHex(hue, saturation, adapted);
    if (isVisible(candidate, dark)) return candidate;
    adapted += dark ? 0.04 : -0.04;
  }
  return dark ? '#ffffff' : '#000000';
}

function hslToHex(hue, saturation, lightness) {
  lightness = Math.max(0, Math.min(1, lightness));
  const channel = (n) => {
    const k = (n + hue * 2) % 12;
    const amount = saturation * Math.min(lightness, 1 - lightness);
    return lightness - amount * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  const toHex = (v) =>
    Math.round(Math.max(0, Math.min(1, v)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(channel(0))}${toHex(channel(8))}${toHex(channel(4))}`;
}
