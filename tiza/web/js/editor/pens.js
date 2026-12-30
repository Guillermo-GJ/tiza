// Pens: the default set, the palette and the scale of the width slider.
import { clamp } from '../geometry.js';

export const PALETTE = [
  ['#1b1f24', 'color.black'],
  ['#6b7280', 'color.gray'],
  ['#1d4fd7', 'color.blue'],
  ['#0e8fc4', 'color.sky'],
  ['#0f8a5f', 'color.green'],
  ['#d62f2f', 'color.red'],
  ['#e0701a', 'color.orange'],
  ['#f4c20d', 'color.yellow'],
  ['#7b3fd1', 'color.purple'],
  ['#d63a8c', 'color.pink'],
];
export const DEFAULT_COLOR = PALETTE[0][0];
export const MAX_PENS = 9;

export const defaultWidth = (pen) => (pen.highlighter ? 18 : 2.5);

/** Widths to choose with one click, from the thinnest. They include the default ones. */
export const widthLevels = (pen) =>
  pen.highlighter ? [8, 12, 18, 26, 36] : [1.2, 2.5, 4.5, 8, 14];

export const DEFAULT_PENS = [
  { color: '#1b1f24', width: 2.5 },
  { color: '#1d4fd7', width: 2.5 },
  { color: '#d62f2f', width: 2.5 },
  { color: '#0f8a5f', width: 2.5 },
  { color: '#f4c20d', width: 18, highlighter: 1 },
];

// The slider is not linear: thin widths need more precision.
const MIN_WIDTH = 0.8;
const MAX_WIDTH = 40;

export const widthToSlider = (width) =>
  Math.round(Math.sqrt(clamp((width - MIN_WIDTH) / (MAX_WIDTH - MIN_WIDTH), 0, 1)) * 100);

export const sliderToWidth = (value) =>
  Math.round((MIN_WIDTH + (MAX_WIDTH - MIN_WIDTH) * (value / 100) ** 2) * 10) / 10;
