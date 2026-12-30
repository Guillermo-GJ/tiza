// Line icons, drawn on a 24 × 24 grid.
const icon = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;

export const ICONS = {
  folder: icon(
    '<path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5V17a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17Z"/>',
  ),
  newFolder: icon(
    '<path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5V17a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17ZM12 11v5m-2.5-2.5h5"/>',
  ),
  boards: icon(
    '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  ),
  grip: icon(
    '<path d="M9 6v.01M15 6v.01M9 12v.01M15 12v.01M9 18v.01M15 18v.01" stroke-width="2.6"/>',
  ),
  home: icon('<path d="M4 11.5 12 4.5l8 7M6 10v9.5h12V10M10 19.5v-5h4v5"/>'),
  fit: icon(
    '<rect x="7.5" y="8.5" width="9" height="7" rx="1"/><path d="M3.5 8V4.5H7M17 4.5h3.5V8M20.5 16v3.5H17M7 19.5H3.5V16"/>',
  ),
  reset: icon('<path d="M5 5v5h5M5.5 10A7.5 7.5 0 1 1 5 14"/>'),
  select: icon(
    '<path d="M7 4.5c5-3 12-1 13 4s-4 8-9 8c-2 0-4-.4-5.5-1.3C2 13 2.5 7 7 4.5Z" stroke-dasharray="3.2 2.6"/><circle cx="6.5" cy="17" r="2"/><path d="M6.5 19c0 1.5-.8 2.2-2 3"/>',
  ),
  pan: icon(
    '<path d="M8 12V6.2a1.4 1.4 0 0 1 2.8 0V11m0-1V4.7a1.4 1.4 0 0 1 2.8 0V11m0-4.8a1.4 1.4 0 0 1 2.8 0V12m0-3a1.4 1.4 0 0 1 2.8 0v5.5c0 4-2.5 6.5-6 6.5-3 0-4.5-1.2-6-3.5l-3-4.7c-1-1.6 1-3 2.3-1.7L8 13.5"/>',
  ),
  strokeEraser: icon(
    '<path d="m13.5 5 6 6-7.5 7.5H8L4.5 15a1.5 1.5 0 0 1 0-2.1L12 5a1 1 0 0 1 1.5 0Z"/><path d="m9 8.5 6.5 6.5M8 21c4-1.5 8 1 13-.5"/>',
  ),
  partialEraser: icon(
    '<path d="m13.5 5 6 6-7.5 7.5H8L4.5 15a1.5 1.5 0 0 1 0-2.1L12 5a1 1 0 0 1 1.5 0Z"/><path d="m9 8.5 6.5 6.5M3 21h3m12 0h3"/><path d="M9.5 21h5" stroke-dasharray=".1 2.4"/>',
  ),
  improve: icon(
    '<path d="M3 17.5c2.5-7 5-7 5.5-2.5s2.5 4.5 4.5 0 3.5-3 4 0 1.5 2.5 3.5 1.5"/><path d="M17 3l.9 2.6 2.6.9-2.6.9L17 10l-.9-2.6-2.6-.9 2.6-.9Z" fill="currentColor" stroke-width="1"/>',
  ),
  shapes: icon(
    '<rect x="3.5" y="3.5" width="10" height="10" rx="1"/><circle cx="15" cy="15" r="5.5"/>',
  ),
  line: icon('<path d="M5 19 19 5"/>'),
  arrow: icon('<path d="M5 19 19 5m-8 0h8v8"/>'),
  rectangle: icon('<rect x="4" y="6" width="16" height="12" rx=".5"/>'),
  ellipse: icon('<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>'),
  text: icon('<path d="M5 7V5h14v2M12 5v14m-3 0h6"/>'),
  image: icon(
    '<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 5-4 3.5 2.5L16 12l4.5 4"/>',
  ),
  undo: icon('<path d="M8.5 5 4.5 9l4 4M5 9h9a5 5 0 0 1 0 10h-4"/>'),
  redo: icon('<path d="m15.5 5 4 4-4 4M19 9h-9a5 5 0 0 0 0 10h4"/>'),
  plus: icon('<path d="M12 5v14M5 12h14"/>'),
  minus: icon('<path d="M5 12h14"/>'),
  sun: icon(
    '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2m0 15v2M2.5 12h2m15 0h2M5.3 5.3l1.4 1.4m10.6 10.6 1.4 1.4m0-13.4-1.4 1.4M6.7 17.3l-1.4 1.4"/>',
  ),
  moon: icon('<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z"/>'),
  export: icon(
    '<path d="M12 15V4m-4 4 4-4 4 4M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13"/>',
  ),
  back: icon('<path d="m14.5 5-7 7 7 7"/>'),
  paper: icon('<path d="M4 4h16v16H4zM4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16"/>'),
  fullscreen: icon('<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>'),
  help: icon(
    '<circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.5a2.4 2.4 0 1 1 3.5 2.2c-.8.4-1.2.9-1.2 1.8m0 2.7v.1"/>',
  ),
  crop: icon('<path d="M7 2.5V17h14.5M2.5 7H17v14.5"/>'),
  adapt: icon(
    '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17Z" fill="currentColor"/>',
  ),
  rotate: icon('<path d="M19 5v5h-5M18.5 10A7.5 7.5 0 1 0 19 14"/>'),
  flip: icon('<path d="M12 3v18" stroke-dasharray="2.5 2.5"/><path d="M9 7v10H3zM15 7v10h6z"/>'),
  duplicate: icon(
    '<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  ),
  copyImage: icon(
    '<rect x="5" y="4.5" width="14" height="16" rx="1.5"/><path d="M9 4.5V3h6v1.5M5 17l4-3.5 3 2 3-3 4 3.5"/>',
  ),
  toFront: icon(
    '<rect x="8" y="8" width="8" height="8" fill="currentColor"/><path d="M5 13H4V4h9v1m6 6h1v9h-9v-1"/>',
  ),
  toBack: icon(
    '<path d="M4 4h9v9H4zM11 13v7h9v-9h-7" /><path d="M5 5h7v7H5z" fill="currentColor" opacity=".25"/>',
  ),
  lock: icon(
    '<rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  ),
  unlock: icon(
    '<rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
  ),
  trash: icon(
    '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10.5 10.5v5.5m3-5.5v5.5"/>',
  ),
  tablet: icon(
    '<rect x="3" y="5" width="15" height="14" rx="2"/><path d="M6.5 15.5c1.5-4 3-4 3.5-1.5s1.5 1.5 2.3 0M13.5 13.5l.6-2.7 5.7-5.7a1.5 1.5 0 0 1 2.1 2.1l-5.7 5.7Z" />',
  ),
  update: icon(
    '<path d="M19.5 5v4.5H15M4.5 19v-4.5H9M18.9 9.5A7.5 7.5 0 0 0 5.6 8M5.1 14.5A7.5 7.5 0 0 0 18.4 16"/>',
  ),
  check: icon('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  more: icon('<path d="M12 5.5v.1m0 6.4v.1m0 6.4v.1" stroke-width="3"/>'),
  search: icon('<circle cx="11" cy="11" r="6"/><path d="m15.5 15.5 5 5"/>'),
};
