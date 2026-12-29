/**
 * PDF Kalam's command icons: simple line drawings on a 20-unit grid, all with one stroke of 1.5
 * and in one colour, so they read at the 16 to 20 pixels they are shown at. No fills, shading or
 * small detail; the only solid marks are dots. glass-icons.css colours them.
 * They took the place of the original app's glass drawings, whose names they keep.
 *
 * Only command and tool names have a drawing here; interface glyphs (chevrons, close, arrows, menus,
 * status) stay Lucide line icons (lib/ui.js).
 */
const line = (...d) => d.map((one) => `<path d="${one}"/>`).join('');
const rect = (x, y, w, h, rx = 1.5) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;
const circle = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
const dot = (x, y, r = 1) => `<circle class="dot" cx="${x}" cy="${y}" r="${r}"/>`;

/* ---- Shared pieces ---- */
const sheet = line('M11.25 2.75H5.5A1.5 1.5 0 0 0 4 4.25v11.5a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5V7.5z', 'M11.25 2.75V7.5H16');
/** A sheet that leaves its lower right corner for a sign. */
const openSheet = line('M9 17.25H5.5a1.5 1.5 0 0 1-1.5-1.5V4.25a1.5 1.5 0 0 1 1.5-1.5h5.75L16 7.5v1.75');
const SIGNS = {
  plus: line('M14.25 11.75v5.5M11.5 14.5H17'),
  cross: line('M12.25 12.5l4.5 4.5M16.75 12.5l-4.5 4.5'),
  check: line('M11.25 14.75l2.1 2.1 4-4.35'),
  up: line('M14.25 17.25v-5.5M12 13.75l2.25-2.25 2.25 2.25'),
  down: line('M14.25 11.5V17M12 14.75L14.25 17l2.25-2.25'),
};
const folder = line('M4.25 3.75h3.2l1.8 2h6.5a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5H4.25a1.5 1.5 0 0 1-1.5-1.5v-9.5a1.5 1.5 0 0 1 1.5-1.5z');
const tray = 'M3 13.5v2.25a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V13.5';
const lens = circle(8.75, 8.75, 5.75) + line('M13 13l4.25 4.25');
const openPicture = line('M9 16.5H4.25a1.5 1.5 0 0 1-1.5-1.5V5a1.5 1.5 0 0 1 1.5-1.5h11.5a1.5 1.5 0 0 1 1.5 1.5v3.75', 'M3 13.75l4-3.75 2.5 2.25') + circle(12.75, 7.25, 1.25);
const pencil = line('M13.4 3.6a1.6 1.6 0 0 1 2.3 0l.7.7a1.6 1.6 0 0 1 0 2.3L7 16l-4 1 1-4z', 'M11.5 5.5l3 3');
const padlock = rect(4, 9, 12, 8.25);
const corners = line('M3 7V4.5A1.5 1.5 0 0 1 4.5 3H7M13 3h2.5A1.5 1.5 0 0 1 17 4.5V7M17 13v2.5a1.5 1.5 0 0 1-1.5 1.5H13M7 17H4.5A1.5 1.5 0 0 1 3 15.5V13');
const drop = line('M10 2.75c3 3.5 5 6 5 8.75a5 5 0 0 1-10 0c0-2.75 2-5.25 5-8.75z');
const slash = line('M3 3l14 14');
const field = rect(2.5, 5.5, 15, 9);
const polygon = line('M3.5 7.5L10.5 3l6 5-2.25 8.75h-9z');

const I = {
  /* Files */
  open: folder,
  openInto: folder + line('M10 8.5v4.75M8 11.25l2 2 2-2'),
  save: line('M4.25 2.75h9l4 4v9a1.5 1.5 0 0 1-1.5 1.5H4.25a1.5 1.5 0 0 1-1.5-1.5V4.25a1.5 1.5 0 0 1 1.5-1.5z', 'M6 17v-5.5h8V17M6.5 3v3.75h5.5'),
  download: line(tray, 'M10 3v9.5M6.5 9l3.5 3.5L13.5 9'),
  upload: line(tray, 'M10 12.5V3M6.5 6.5L10 3l3.5 3.5'),
  cloud: line('M6 15.5a3.5 3.5 0 0 1-.4-7 5 5 0 0 1 9.6-.6 3.85 3.85 0 0 1-.7 7.6z'),
  cloudUpload: line('M6.5 14.5H6a3.5 3.5 0 0 1-.4-7 5 5 0 0 1 9.6-.6 3.85 3.85 0 0 1-.7 7.6h-1', 'M10 17v-6.25M7.75 12.75L10 10.5l2.25 2.25'),
  print: line('M6 7V2.75h8V7', 'M6 14H4.25a1.5 1.5 0 0 1-1.5-1.5v-4a1.5 1.5 0 0 1 1.5-1.5h11.5a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5H14', 'M6 11.5h8v5.75H6z'),
  sheet,
  text: sheet + line('M7 10.75h6M7 13.75h6'),
  create: openSheet + SIGNS.plus,
  sheets: line('M8 2.75h4.5l4 4v5.75a1.5 1.5 0 0 1-1.5 1.5H8a1.5 1.5 0 0 1-1.5-1.5V4.25A1.5 1.5 0 0 1 8 2.75z', 'M3.5 6.5v9.25a1.5 1.5 0 0 0 1.5 1.5h7.5'),
  properties: sheet + line('M10 11.75v2.75') + dot(10, 9.5, 0.9),

  /* Edit */
  undo: line('M6.5 4L3 7.5 6.5 11', 'M3 7.5h9.25a4.5 4.5 0 0 1 0 9H8'),
  redo: line('M13.5 4L17 7.5 13.5 11', 'M17 7.5H7.75a4.5 4.5 0 0 0 0 9H12'),
  copy: rect(7.25, 7.25, 10, 10) + line('M4.25 12.75a1.5 1.5 0 0 1-1.5-1.5v-7a1.5 1.5 0 0 1 1.5-1.5h7a1.5 1.5 0 0 1 1.5 1.5'),
  cut: circle(5.5, 5.5, 2.25) + circle(5.5, 14.5, 2.25) + line('M7.4 6.8L17 14.75M7.4 13.2L17 5.25'),
  paste: line('M7.25 4H5.5A1.5 1.5 0 0 0 4 5.5v10.25a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5V5.5A1.5 1.5 0 0 0 14.5 4h-1.75') + rect(7.25, 2.5, 5.5, 3.25, 1),
  trash: line('M3.5 5.5h13M7.5 5.5V3.75a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V5.5', 'M5 5.5l.75 10.35a1.5 1.5 0 0 0 1.5 1.4h5.5a1.5 1.5 0 0 0 1.5-1.4L15 5.5'),
  edit: pencil,
  select: line('M4 3.5l4.75 13 2-5.75 5.75-2z'),
  hand: line('M7 11.5V5a1.25 1.25 0 0 1 2.5 0v4.5M9.5 9V3.75a1.25 1.25 0 0 1 2.5 0V9M12 9.25V5a1.25 1.25 0 0 1 2.5 0v6.75a5.5 5.5 0 0 1-5.5 5.5c-2 0-3.3-.9-4.3-2.6l-1.8-3.1a1.3 1.3 0 0 1 2.2-1.4L7 12'),
  addText: line('M4 6V3.75h12V6M10 3.75v12.5M7.5 16.25h5'),
  image: rect(2.75, 3.5, 14.5, 13) + line('M3 14l4-4 5.5 6M10.5 13.5l2.5-2.5 4 3.75') + circle(12.75, 7.25, 1.25),
  addImage: openPicture + SIGNS.plus,
  saveImage: openPicture + SIGNS.down,
  link: line('M8.5 11.5a3.5 3.5 0 0 0 5 0l2.75-2.75a3.54 3.54 0 0 0-5-5L10 5', 'M11.5 8.5a3.5 3.5 0 0 0-5 0L3.75 11.25a3.54 3.54 0 0 0 5 5L10 15'),
  unlink: line('M13.5 11.5l2.75-2.75a3.54 3.54 0 0 0-5-5L8.75 6.25', 'M6.5 8.5l-2.75 2.75a3.54 3.54 0 0 0 5 5l2.5-2.5') + slash,
  external: line('M11.5 3H17v5.5M17 3l-7.5 7.5', 'M15.5 11.5v4.25a1.5 1.5 0 0 1-1.5 1.5H4.5A1.5 1.5 0 0 1 3 15.75V6.25a1.5 1.5 0 0 1 1.5-1.5h4'),
  eraser: line('M7.5 16.5l-4.3-4.3a1.5 1.5 0 0 1 0-2.1l6.6-6.6a1.5 1.5 0 0 1 2.1 0l4.6 4.6a1.5 1.5 0 0 1 0 2.1l-6.3 6.3zM6.6 6.7l6.7 6.7', 'M7.5 16.5H17'),
  bold: `<g class="bold">${line('M6 3.75h4.75a3.1 3.1 0 0 1 0 6.25H6zM6 10h5.5a3.1 3.1 0 0 1 0 6.25H6z')}</g>`,
  italic: line('M8.5 3.5h6M5.5 16.5h6M11.5 3.5l-3 13'),
  underline: line('M5.5 3v5.5a4.5 4.5 0 0 0 9 0V3M4.5 17h11'),
  strike: line('M13.9 6.2A3.6 3.6 0 0 0 10.4 3.5h-.9A3.1 3.1 0 0 0 7 8.2', 'M3 10h14', 'M13 11.75a3.1 3.1 0 0 1-2.75 4.75H9.5a3.7 3.7 0 0 1-3.7-2.9'),

  /* Look and move around */
  find: lens,
  zoomIn: lens + line('M6.5 8.75H11M8.75 6.5V11'),
  zoomOut: lens + line('M6.5 8.75H11'),
  fullscreen: corners,
  book: line('M10 5.5C8.2 4 5.8 3.5 2.75 3.5v11.75c3 0 5.4.5 7.25 2 1.85-1.5 4.25-2 7.25-2V3.5C14.2 3.5 11.8 4 10 5.5z', 'M10 5.5v11.5'),
  readAloud: line('M3 7.5h2.75L9.5 4v12l-3.75-3.5H3z', 'M12.5 7.5a3.6 3.6 0 0 1 0 5M14.75 5a7 7 0 0 1 0 10'),
  pages: rect(3, 3, 5.75, 5.75, 1.25) + rect(11.25, 3, 5.75, 5.75, 1.25) + rect(3, 11.25, 5.75, 5.75, 1.25) + rect(11.25, 11.25, 5.75, 5.75, 1.25),
  outline: line('M3 4.5h14M9 10h8M9 15.5h8', 'M4 7.5V14a1.5 1.5 0 0 0 1.5 1.5H6M4 10h2'),
  bookmark: line('M6.25 2.75h7.5a1 1 0 0 1 1 1v13.5L10 13.75l-4.75 3.5V3.75a1 1 0 0 1 1-1z'),
  attachments: line('M16.75 9.25L10 16a4 4 0 0 1-5.7-5.7l6.6-6.6a2.67 2.67 0 0 1 3.8 3.8l-6.6 6.6a1.33 1.33 0 0 1-1.9-1.9l6.1-6.1'),
  layers: line('M10 2.75l7.25 3.75L10 10.25 2.75 6.5z', 'M2.75 10L10 13.75 17.25 10', 'M2.75 13.5L10 17.25l7.25-3.75'),
  signatures: line('M2.75 12.5c1.3-3.5 2.9-5.6 3.7-5 1 .8-1.6 5.3-.5 5.5 1 .2 1.5-2 2.4-2 .8 0 .3 1.75 1.4 1.75h1.5', 'M2.75 16.75h14.5', 'M11.5 6.25l2 2 3.75-4.25'),
  refresh: line('M16.75 8A7 7 0 0 0 4.2 6.2L3 8M3 4v4h4', 'M3.25 12a7 7 0 0 0 12.55 1.8L17 12M17 16v-4h-4'),
  accessibility: circle(10, 4, 1.5) + line('M3.5 7.75c4 1.2 9 1.2 13 0M10 8.75V12M7 17.25L10 12l3 5.25'),

  /* Comment and mark up */
  comment: line('M4.25 3h11.5a1.5 1.5 0 0 1 1.5 1.5V12a1.5 1.5 0 0 1-1.5 1.5H9.5L6 17v-3.5H4.25A1.5 1.5 0 0 1 2.75 12V4.5A1.5 1.5 0 0 1 4.25 3z'),
  note: line('M4.25 2.75h11.5a1.5 1.5 0 0 1 1.5 1.5v7.5l-5.5 5.5h-7.5a1.5 1.5 0 0 1-1.5-1.5V4.25a1.5 1.5 0 0 1 1.5-1.5z', 'M17 11.75h-3.75a1.5 1.5 0 0 0-1.5 1.5V17'),
  highlighter: line('M7.25 9l6-6 4 4-6 6z', 'M7.25 9l-1.75 3.25 2.5 2.5L11.25 13M6.5 13.25l-2.25 2.25', 'M9.5 17.25h7.75'),
  draw: pencil + line('M11.5 17h5.75'),
  shapes: circle(7.25, 7.25, 4.5) + line('M14.25 8.5h1.5a1.5 1.5 0 0 1 1.5 1.5v5.75a1.5 1.5 0 0 1-1.5 1.5H10a1.5 1.5 0 0 1-1.5-1.5v-1.5'),
  ellipse: '<ellipse cx="10" cy="10" rx="7.25" ry="5.25"/>',
  callout: rect(7, 3, 10.25, 7.5) + line('M9.5 10.5l-6 6'),
  stamp: line('M8.25 11.25c0-2-1.75-3-1.75-5a3.5 3.5 0 0 1 7 0c0 2-1.75 3-1.75 5', 'M4.5 17.25h11') + rect(3.5, 11.25, 13, 3, 1),
  measure: line('M2.75 13.25l10.5-10.5 4 4-10.5 10.5z', 'M6 10l1.75 1.75M9 7l1.75 1.75M12 4l1.5 1.5'),
  distance: line('M4.5 15.5l11-11M2.75 13.75l3.5 3.5M13.75 2.75l3.5 3.5'),
  perimeter: polygon + [[3.5, 7.5], [10.5, 3], [16.5, 8], [14.25, 16.75], [5.25, 16.75]].map(([x, y]) => dot(x, y, 1.6)).join(''),
  area: polygon + line('M6.5 11.75l5-5M8.5 14l5-5'),

  /* Sign and forms */
  sign: line('M2.75 12.5c2-5.5 4.5-8.5 5.6-7.5 1.3 1.2-2.6 8-1 8.2 1.3.2 2-2.7 3.2-2.7s.4 2.2 1.7 2.2c1 0 1.5-1 2.4-1 .8 0 1 .8 2.6.8', 'M2.75 16.75h14.5'),
  certificate: circle(10, 7.75, 5) + line('M7 11.75L6 17.5l4-2.25 4 2.25-1-5.75'),
  form: line('M2.75 5.5L4.25 7 7 4', 'M10 5.5h7.25', 'M10 13.75h7.25') + rect(3, 11.75, 4, 4, 0.75),
  fieldText: field + line('M6 8.25v3.5'),
  fieldCheckbox: rect(3.25, 3.25, 13.5, 13.5) + line('M6.5 10.25L9 12.75l4.75-5.25'),
  fieldRadio: circle(10, 10, 6.75) + dot(10, 10, 2.5),
  fieldDropdown: field + line('M10.75 9.25L12.5 11l1.75-1.75'),
  fieldListbox: rect(3.25, 2.75, 13.5, 14.5) + line('M6.5 6.5h7M6.5 10h7M6.5 13.5h7'),
  fieldButton: rect(2.5, 6, 15, 8, 4) + line('M7 10h6'),
  fieldSignature: rect(2.5, 4.5, 15, 11) + line('M5.5 12c1-3 2-4 2.6-3.6.8.6-1 3 .1 3.2.9.2 1.2-1.5 2-1.4.7.1.2 1.3 1.3 1.3h3'),
  calendar: rect(3, 4, 14, 13.25) + line('M3 8.25h14M6.75 2.5v3M13.25 2.5v3'),

  /* Pages */
  organize: rect(2.75, 2.75, 6, 8, 1.25) + rect(11.25, 2.75, 6, 8, 1.25) + line('M4 15.25h12M14 13.25l2 2-2 2M6 13.25l-2 2 2 2'),
  combine: rect(2.75, 2.75, 9.5, 11.5) + line('M15 6.25h.75a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-6.5a1.5 1.5 0 0 1-1.5-1.5'),
  split: line('M4 6.75v-2.5a1.5 1.5 0 0 1 1.5-1.5h9a1.5 1.5 0 0 1 1.5 1.5v2.5M4 13.25v2.5a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5v-2.5', 'M2.5 10H5M8.75 10h2.5M15 10h2.5'),
  insert: line('M5.5 6.5V4.25A1.5 1.5 0 0 1 7 2.75h8.25a1.5 1.5 0 0 1 1.5 1.5v11.5a1.5 1.5 0 0 1-1.5 1.5H7a1.5 1.5 0 0 1-1.5-1.5V13.5', 'M2.5 10h8M8 7.25L10.75 10 8 12.75'),
  extract: openSheet + SIGNS.up,
  rotateCw: line('M16.5 10a6.5 6.5 0 1 1-2-4.7L16.5 7M16.5 3v4h-4'),
  rotateCcw: line('M3.5 10a6.5 6.5 0 1 0 2-4.7L3.5 7M3.5 3v4h4'),
  crop: line('M6 2.5v10A1.5 1.5 0 0 0 7.5 14h10', 'M2.5 6h10A1.5 1.5 0 0 1 14 7.5v10'),
  removeCrop: line('M12 3h5v5M17 3l-5.5 5.5M8 17H3v-5M3 17l5.5-5.5'),
  watermark: drop,
  removeWatermark: drop + slash,
  headerFooter: rect(3.5, 2.75, 13, 14.5) + line('M6.5 6h7M6.5 14h7'),
  removeHeaderFooter: line('M9 17.25H5a1.5 1.5 0 0 1-1.5-1.5V4.25A1.5 1.5 0 0 1 5 2.75h10a1.5 1.5 0 0 1 1.5 1.5v5', 'M6.5 6h7') + SIGNS.cross,
  pageNumbers: line('M3.5 7.5h13M3.5 12.5h13M8 3L6.5 17M13.5 3L12 17'),
  bates: rect(2.5, 5, 15, 10) + rect(5.75, 7.75, 3, 4.5, 1.5) + line('M12 8.75l1.5-1v4.5'),
  background: rect(3.5, 2.75, 13, 14.5) + line('M3.75 10L11 2.75M3.75 16.75L16.25 4.25M10 17l6.25-6.25'),
  flatten: line('M10 2.5v6M7.25 6L10 8.75 12.75 6', 'M5.5 10.75L2.75 12.25 10 16.5l7.25-4.25-2.75-1.5'),
  compress: line('M10 2.5v5M7.5 5.25L10 7.75l2.5-2.5M10 17.5v-5M7.5 14.75L10 12.25l2.5 2.5M3 10h14'),

  /* Protect, recognize, check */
  lock: padlock + line('M6.5 9V6.25a3.5 3.5 0 0 1 7 0V9'),
  unlock: padlock + line('M6.5 9V6.25a3.5 3.5 0 0 1 6.8-1.2'),
  redact: sheet + `<rect class="dot" x="6.75" y="10.25" width="6.5" height="3.5" rx=".5"/>`,
  ocr: corners + line('M7 8V7h6v1M10 7v6.25'),
  standards: openSheet + SIGNS.check,
  compare: line('M7.25 3.5h-3a1.5 1.5 0 0 0-1.5 1.5v10a1.5 1.5 0 0 0 1.5 1.5h3M12.75 3.5h3a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5h-3', 'M10 2.5v15'),

  /* Convert and export */
  export: line('M10.5 2.75h-5a1.5 1.5 0 0 0-1.5 1.5v11.5a1.5 1.5 0 0 0 1.5 1.5h7', 'M10 10h7.25M14.5 7.25L17.25 10l-2.75 2.75'),
  convert: line('M3.5 6.5h12M12.5 3.5l3 3-3 3M16.5 13.5h-12M7.5 10.5l-3 3 3 3'),
  word: openSheet + line('M11 12.25l1.25 4.75 1.75-3.75L15.75 17 17 12.25'),
  excel: openSheet + rect(11.25, 11.75, 6, 5.5, 0.75) + line('M14.25 11.75v5.5M11.25 14.5h6'),
  slides: openSheet + line('M12.5 17.25V12h2a1.7 1.7 0 0 1 0 3.4h-2'),
  richText: openSheet + line('M11.75 17.25l2.5-5.5 2.5 5.5M12.75 15.4h3'),
  web: openSheet + line('M13 12.25l-2.25 2.4L13 17M15.5 12.25l2.25 2.4L15.5 17'),
  plainText: openSheet + line('M11.5 12.25H17M11.5 14.75H17M11.5 17.25h3.5'),
  picture: openSheet + line('M10.75 17.25l2.75-4.5 1.75 2.75.75-1 1.5 2.75z'),
  batch: line('M6 2.75h9.75a1.5 1.5 0 0 1 1.5 1.5V14', 'M7 9.5v4.5l3.75-2.25z') + rect(2.75, 6, 11.25, 11.25),
  tools: circle(5.75, 5.75, 2.75) + circle(14.25, 5.75, 2.75) + circle(5.75, 14.25, 2.75) + circle(14.25, 14.25, 2.75),

  /* How the pages are shown (the rail on the right) */
  viewSingle: rect(5, 3, 10, 14),
  viewTwo: rect(2.5, 4, 6.75, 12, 1.25) + rect(10.75, 4, 6.75, 12, 1.25),
  viewScroll: line('M5 2v4.5A1.5 1.5 0 0 0 6.5 8h7A1.5 1.5 0 0 0 15 6.5V2M5 18v-4.5A1.5 1.5 0 0 1 6.5 12h7a1.5 1.5 0 0 1 1.5 1.5V18'),
  viewPage: corners + rect(7.25, 6.5, 5.5, 7, 0.75),
  viewWidth: line('M2.75 3.5v13M17.25 3.5v13M5.75 10h8.5M8 7.75L5.75 10 8 12.25M12 7.75L14.25 10 12 12.25'),
};

/**
 * Every name the app asks for that has a drawing: the Lucide names its menus, toolbars and panels
 * use for commands, and the tool names of the tools pane (shell/icons.js).
 */
export const GLASS_ICONS = {
  /* Lucide names (lib/ui.js icon()) */
  FolderOpen: I.open,
  FolderInput: I.openInto,
  Cloud: I.cloud,
  CloudUpload: I.cloudUpload,
  Save: I.save,
  Download: I.download,
  Upload: I.upload,
  Printer: I.print,
  Undo2: I.undo,
  Redo2: I.redo,
  Copy: I.copy,
  Scissors: I.split,
  ZoomIn: I.zoomIn,
  ZoomOut: I.zoomOut,
  Image: I.image,
  Images: I.image,
  ImageDown: I.saveImage,
  MousePointer2: I.select,
  Hand: I.hand,
  Type: I.addText,
  Highlighter: I.highlighter,
  Pencil: I.draw,
  Square: I.shapes,
  Circle: I.ellipse,
  StickyNote: I.note,
  Signature: I.sign,
  ListChecks: I.form,
  Stamp: I.stamp,
  Link: I.link,
  Unlink: I.unlink,
  ExternalLink: I.external,
  Lock: I.lock,
  LockOpen: I.unlock,
  Crop: I.crop,
  Expand: I.removeCrop,
  Droplets: I.watermark,
  Shrink: I.compress,
  Trash2: I.trash,
  RotateCw: I.rotateCw,
  RotateCcw: I.rotateCcw,
  FilePlus2: I.create,
  FileInput: I.insert,
  FileOutput: I.extract,
  Files: I.sheets,
  FileText: I.text,
  BookOpen: I.book,
  Volume2: I.readAloud,
  Bookmark: I.bookmark,
  Layers: I.layers,
  ListTree: I.outline,
  LayoutGrid: I.pages,
  MessageSquareText: I.comment,
  Paperclip: I.attachments,
  Accessibility: I.accessibility,
  Maximize: I.fullscreen,
  Hash: I.pageNumbers,
  PanelTopBottomDashed: I.headerFooter,
  RefreshCw: I.refresh,
  Bold: I.bold,
  Italic: I.italic,
  Underline: I.underline,
  Strikethrough: I.strike,
  /* Commands named by what they do (menu items and tools-pane commands) */
  find: I.find,
  eraser: I.eraser,
  sanitize: I.eraser,
  cut: I.cut,
  paste: I.paste,
  calendar: I.calendar,
  pdfFile: I.sheet,
  'sticky-note': I.note,
  callout: I.callout,
  'field-text': I.fieldText,
  'field-checkbox': I.fieldCheckbox,
  'field-radio': I.fieldRadio,
  'field-dropdown': I.fieldDropdown,
  'field-listbox': I.fieldListbox,
  'field-date': I.calendar,
  'field-button': I.fieldButton,
  'field-signature': I.fieldSignature,
  'measure-distance': I.distance,
  'measure-perimeter': I.perimeter,
  'measure-area': I.area,
  'export-docx': I.word,
  'export-xlsx': I.excel,
  'export-pptx': I.slides,
  'export-rtf': I.richText,
  'export-html': I.web,
  'export-txt': I.plainText,
  'export-image': I.picture,
  'remove-watermark': I.removeWatermark,
  'remove-header-footer': I.removeHeaderFooter,
  /* Tool names (shell/icons.js toolIcon()) */
  export: I.export,
  edit: I.edit,
  create: I.create,
  combine: I.combine,
  organize: I.organize,
  comment: I.comment,
  'fill-sign': I.sign,
  certificate: I.certificate,
  ocr: I.ocr,
  protect: I.lock,
  redact: I.redact,
  compress: I.compress,
  form: I.form,
  compare: I.compare,
  accessibility: I.accessibility,
  stamp: I.stamp,
  watermark: I.watermark,
  'header-footer': I.headerFooter,
  bates: I.bates,
  'page-numbers': I.pageNumbers,
  background: I.background,
  batch: I.batch,
  standards: I.standards,
  print: I.print,
  split: I.split,
  'insert-pages': I.insert,
  extract: I.extract,
  rotate: I.rotateCw,
  crop: I.crop,
  link: I.link,
  'add-text': I.addText,
  'add-image': I.addImage,
  measure: I.measure,
  flatten: I.flatten,
  'read-aloud': I.readAloud,
  attachments: I.attachments,
  layers: I.layers,
  signatures: I.signatures,
  'document-properties': I.properties,
  'all-tools': I.tools,
  convert: I.convert,
  /* The view buttons */
  'view-single': I.viewSingle,
  'view-two': I.viewTwo,
  'view-scroll': I.viewScroll,
  'view-page': I.viewPage,
  'view-width': I.viewWidth,
  'view-rotate': I.rotateCw,
};

export const hasGlassIcon = (name) => Object.hasOwn(GLASS_ICONS, name);

/** The icon as markup; null when there is no drawing. */
export function glassIconMarkup(name, size = 18) {
  const body = GLASS_ICONS[name];
  if (body == null) return null;
  return `<svg class="ico" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="${size}" height="${size}" aria-hidden="true" focusable="false">${body}</svg>`;
}

const NS = 'http://www.w3.org/2000/svg';
/** The icon as an <svg> element, for the DOM helpers; null when there is no drawing. */
export function glassIcon(name, size = 18) {
  const body = GLASS_ICONS[name];
  if (body == null) return null;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'ico');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.innerHTML = body;
  return svg;
}
