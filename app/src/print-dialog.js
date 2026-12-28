/**
 * The print window: the printer and its papers, trays and settings sheet, and a preview of each
 * sheet with what will be on it. core/print-layout.js decides where the pages go;
 * electron/printing.cjs prints them.
 */
import * as pdfjs from 'pdfjs-dist';
import { call } from './bridge.js';
import { fromPoints, planPrint, suggestedPaper } from './core/print-layout.js';
import { button, el, toast } from './lib/ui.js';

export const canPrintDirectly = () => Boolean(globalThis.desktop?.installedPrinters);

/** The choices of the last job, offered again while the tab is open. */
let last = null;

const millimetres = (value) => Math.round(value / 100);
const percentage = (scale) => `${Number((scale * 100).toFixed(1)).toLocaleString()} %`;

/**
 * Opens the window. `pdf` is the PDF.js document, `title` the name of the job, `pages` the
 * choice of pages ({ list, indices }), `modal` and `safe` those of the editor, `layers` the
 * layers to print, `prepare` makes the bytes to print, and `fallback` opens the system's window.
 */
export function openPrintDialog({
  pdf,
  title,
  pages,
  modal,
  safe,
  layers,
  prepare,
  dpi,
  fallback,
}) {
  let printer = null, // What the driver says of the printer chosen.
    devmode = null, // Its settings, as the driver keeps them.
    sizes = [],
    plan = null,
    shown = 0,
    drawing = 0,
    asking = 0;
  const pictures = new Map();

  /* The controls. */
  let sequence = 0;
  const field = (label, control, ...beside) => {
    control.id ||= `print-field-${++sequence}`;
    return el(
      'div',
      { class: 'field' },
      el('label', { for: control.id }, label),
      beside.length ? el('div', { class: 'field-inline' }, control, ...beside) : control,
    );
  };
  const select = (name, options = []) => {
    const node = el('select', { class: 'input', 'data-control': `print-${name}` });
    fill(node, options);
    return node;
  };
  function fill(node, options, value = node.value) {
    node.replaceChildren(...options.map(([key, label]) => el('option', { value: key }, label)));
    if (options.some(([key]) => String(key) === String(value))) node.value = value;
  }
  const check = (name, label, checked = false) => {
    const input = el('input', { type: 'checkbox', checked, 'data-control': `print-${name}` });
    return { input, row: el('label', { class: 'choice-row' }, input, el('span', {}, label)) };
  };
  const number = (name, value, min, max, label) =>
    el('input', {
      type: 'number',
      class: 'input count-input',
      value,
      min,
      max,
      step: 1,
      required: true,
      'aria-label': label,
      'data-control': `print-${name}`,
    });

  const printers = select('printer');
  const properties = button('Properties…', 'Settings2', () => safe(openProperties)(), 'btn', {
    'data-control': 'print-properties',
  });
  const copies = number('copies', last?.copies ?? 1, 1, 999, 'Copies');
  const collate = check('collate', 'Collate', last?.collate ?? true);
  const papers = select('paper');
  const bySize = check('by-size', 'Print each page on the paper of its size', last?.bySize);
  const bins = select('bin');
  const scaling = select('scaling', [
    ['shrink', 'Reduce pages that do not fit'],
    ['fit', 'Fit to the paper'],
    ['actual', 'Actual size (100%)'],
    ['custom', 'Custom scale'],
  ]);
  if (last) scaling.value = last.scaling;
  const percent = number('percent', last?.percent ?? 100, 1, 1000, 'Scale (%)');
  const inside = check('inside', 'Keep inside the printer’s margins', last?.insideMargins);
  const orientation = select('orientation', [
    ['auto', 'As each page'],
    ['portrait', 'Portrait'],
    ['landscape', 'Landscape'],
  ]);
  const duplex = select('duplex', [
    [1, 'One side'],
    [2, 'Both sides, turning on the long edge'],
    [3, 'Both sides, turning on the short edge'],
  ]);
  const gray = check('gray', 'Black and white', last?.gray);
  const picture = check('picture', 'Print as a picture (if something comes out wrong)');

  const paperLabel = el('span', {}, 'Paper');
  const paperField = field(paperLabel, papers);
  const binField = field('Tray', bins);
  const duplexField = field('Two-sided', duplex);
  const form = el(
    'form',
    { class: 'print-options' },
    field('Printer', printers, properties),
    el('div', { class: 'print-row' }, field('Copies', copies), collate.row),
    pages.list,
    el('div', { class: 'field-grid' }, paperField, binField),
    bySize.row,
    field('Scale', scaling, percent),
    inside.row,
    el('div', { class: 'field-grid' }, field('Orientation', orientation), duplexField),
    gray.row,
    picture.row,
  );

  /* The preview. */
  const canvas = el('canvas', { 'data-control': 'print-preview', role: 'img' });
  const caption = el('p', { class: 'print-caption', 'data-control': 'print-caption' });
  const warning = el('p', {
    class: 'print-warning',
    role: 'status',
    'data-control': 'print-warning',
    hidden: true,
  });
  const position = el('span', { class: 'print-position' });
  const step = (by) => () => {
    shown = Math.max(0, Math.min((plan?.sheets.length ?? 1) - 1, shown + by));
    draw();
  };
  const previous = button('Previous sheet', 'ChevronLeft', step(-1), 'icon-btn');
  const next = button('Next sheet', 'ChevronRight', step(1), 'icon-btn');
  for (const node of [previous, next]) node.querySelector('span')?.remove();
  const total = el('p', { class: 'muted print-total', 'data-control': 'print-total' });
  const preview = el(
    'div',
    { class: 'print-preview' },
    el('div', { class: 'print-paper' }, canvas),
    el('div', { class: 'print-pager' }, previous, position, next),
    caption,
    warning,
    total,
  );
  const wait = el('p', { class: 'muted', role: 'status' }, 'Asking the printer…');

  const printButton = button('Print', 'Printer', safe(print), 'btn primary', {
    'data-control': 'print-start',
  });
  const dialog = modal('Print', el('div', { class: 'print-body' }, form, preview), [
    wait,
    button('Cancel', null, () => dialog.close()),
    printButton,
  ]);
  dialog.classList.add('print-dialog');
  printButton.disabled = properties.disabled = true;

  /* What the controls say. */
  const options = () => ({
    paper: Number(papers.value),
    bySize: bySize.input.checked,
    bin: bins.value === '' ? null : Number(bins.value),
    scaling: scaling.value,
    percent: Math.min(1000, Math.max(1, Number(percent.value) || 100)),
    insideMargins: inside.input.checked,
    orientation: orientation.value,
    copies: Math.min(999, Math.max(1, Math.round(Number(copies.value)) || 1)),
    collate: collate.input.checked,
    duplex: printer?.duplex ? Number(duplex.value) : 1,
    gray: gray.input.checked,
  });
  /** The choices the driver's own sheet also has. */
  const shared = (from) => ({
    paper: from.paper,
    bin: from.bin,
    copies: from.copies,
    collate: from.collate,
    duplex: printer.duplex ? from.duplex : null,
    color: printer.color ? !from.gray : null,
  });

  function update() {
    if (!printer) return;
    percent.hidden = scaling.value !== 'custom';
    collate.row.hidden = Number(copies.value) < 2;
    paperLabel.textContent = bySize.input.checked ? 'Paper for other sizes' : 'Paper';
    let chosen;
    try {
      chosen = pages.indices();
    } catch {
      chosen = []; // A range half written.
    }
    plan = chosen.length
      ? planPrint(
          chosen.map((index) => sizes[index]),
          printer,
          options(),
        )
      : null;
    printButton.disabled = !plan;
    shown = Math.min(shown, Math.max(0, (plan?.sheets.length ?? 1) - 1));
    draw();
  }

  /** A page drawn once, as it prints, for the previews that show it. */
  function pageCanvas(index) {
    if (!pictures.has(index)) {
      const task = (async () => {
        const page = await pdf.getPage(index + 1);
        const natural = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: 1100 / Math.max(natural.width, natural.height),
        });
        const picture = el('canvas', {
          width: Math.max(1, Math.round(viewport.width)),
          height: Math.max(1, Math.round(viewport.height)),
        });
        await page.render({
          canvasContext: picture.getContext('2d'),
          viewport,
          intent: 'print',
          annotationMode: pdfjs.AnnotationMode.ENABLE,
          optionalContentConfigPromise: layers(),
        }).promise;
        return picture;
      })();
      pictures.set(index, task);
      task.catch(() => pictures.delete(index));
      // A long document keeps only the pages last looked at.
      if (pictures.size > 12) pictures.delete(pictures.keys().next().value);
    }
    return pictures.get(index);
  }

  async function draw() {
    const turn = ++drawing;
    const sheet = plan?.sheets[shown];
    previous.disabled = !sheet || shown === 0;
    next.disabled = !sheet || shown >= plan.sheets.length - 1;
    warning.hidden = true;
    canvas.hidden = !sheet;
    if (!sheet) {
      position.textContent = '';
      caption.textContent = 'Choose the pages to print.';
      total.textContent = '';
      return;
    }
    position.textContent = `Page ${sheet.index + 1} · ${shown + 1} of ${plan.sheets.length}`;
    caption.textContent = `${sheet.paperName}, ${millimetres(sheet.sheet[0])} × ${millimetres(sheet.sheet[1])} mm · scale ${percentage(sheet.scale)}`;
    const counts = new Map();
    for (const one of plan.sheets) counts.set(one.paperName, (counts.get(one.paperName) ?? 0) + 1);
    total.textContent = [...counts].map(([name, count]) => `${name}: ${count}`).join(' · ');
    const cut = plan.sheets.filter((one) => one.cut).length;
    const warn = (message) => {
      warning.textContent = message;
      warning.hidden = false;
    };
    if (cut)
      warn(
        sheet.cut
          ? 'This page is larger than the paper and will be cut.'
          : `${cut} of the pages are larger than the paper and will be cut.`,
      );
    const page = await pageCanvas(sheet.index);
    if (turn !== drawing || !dialog.open) return;

    const [width, height] = sheet.sheet;
    const scale = 700 / Math.max(width, height);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.setAttribute('aria-label', caption.textContent);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (gray.input.checked) ctx.filter = 'grayscale(1)';
    ctx.drawImage(page, ...sheet.place.map((value) => value * scale));
    ctx.filter = 'none';
    if (!sheet.margins) return;
    const [left, top, right, bottom] = sheet.margins.map((value) => value * scale);
    if (!cut && sheet.onMargins && inked(ctx, canvas, [left, top, right, bottom]))
      warn(
        'Something on this page is in the margin the printer cannot reach. To print it whole, keep it inside the printer’s margins.',
      );
    ctx.strokeStyle = '#8a8a8a';
    ctx.setLineDash([5, 5]);
    ctx.strokeRect(left, top, canvas.width - left - right, canvas.height - top - bottom);
  }

  /* The printers. */
  async function choosePrinter(kept) {
    const turn = ++asking;
    const name = printers.value;
    wait.hidden = false;
    printButton.disabled = properties.disabled = true;
    try {
      const found = await call(globalThis.desktop.printer(name, kept));
      if (turn !== asking || !dialog.open) return;
      if (!found.papers.length) throw new Error('This printer does not say which papers it has.');
      printer = found;
      devmode = found.settings.devmode;
      show(found.settings, Boolean(kept));
      properties.disabled = false;
      update();
    } catch (error) {
      if (turn !== asking || !dialog.open) return;
      printer = plan = null;
      draw();
      throw error;
    } finally {
      if (turn === asking) wait.hidden = true;
    }
  }
  /** Shows the printer's settings; `chosen` when the person has just chosen them in its sheet. */
  function show(settings, chosen) {
    const label = ({ id, name, size }) => {
      const measures = `${millimetres(size[0])} × ${millimetres(size[1])} mm`;
      return [id, name ? `${name} (${measures})` : measures];
    };
    const again = !chosen && last?.printer === printers.value ? last : null;
    const page = sizes[pages.indices()[0]] ?? sizes[0];
    fill(
      papers,
      printer.papers.map(label),
      chosen
        ? settings.paper
        : (again?.paper ?? suggestedPaper(printer.papers, settings.paper, page).id),
    );
    fill(
      bins,
      printer.bins.map(({ id, name }) => [id, name]),
      again?.bin ?? settings.bin,
    );
    binField.hidden = !printer.bins.length;
    duplexField.hidden = !printer.duplex;
    duplex.value = again?.duplex ?? settings.duplex;
    gray.row.hidden = !printer.color;
    if (printer.color) gray.input.checked = again?.gray ?? !settings.color;
    if (chosen) {
      copies.value = settings.copies;
      collate.input.checked = settings.collate;
    }
  }
  async function openProperties() {
    const name = printers.value;
    properties.disabled = printButton.disabled = true;
    try {
      const answer = await call(
        globalThis.desktop.printerProperties(name, devmode, shared(options())),
      );
      if (!dialog.open || printers.value !== name) return;
      if (answer.settings) await choosePrinter(answer.settings.devmode);
    } finally {
      properties.disabled = !printer;
      printButton.disabled = !plan;
    }
  }
  /** With each page on its own paper, the tray has to follow the paper too. */
  function followSize() {
    if (!bySize.input.checked) return;
    const automatic = printer?.bins.find(({ id }) => id === 7 || id === 15);
    if (automatic) bins.value = automatic.id;
  }

  async function print() {
    if (!plan || printButton.disabled) return;
    const chosen = options();
    const job = {
      ...shared(chosen),
      copies: plan.copies,
      collate: plan.collate,
      printer: printers.value,
      devmode,
      title,
      gray: chosen.gray && printer.color,
      picture: picture.input.checked || dpi < 600,
      dpi,
      pages: plan.print.map(({ index, paper, landscape, bin, blank, sheet, place }) => ({
        index,
        paper,
        landscape,
        bin,
        blank,
        sheet,
        place,
      })),
    };
    last = { ...chosen, printer: printers.value };
    dialog.close();
    await sendJob(job, { modal, prepare });
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    safe(print)();
  });
  form.addEventListener('input', (e) => {
    if (e.target === printers) return;
    if (e.target === bySize.input) followSize();
    if (e.target === copies || e.target === percent) e.target.reportValidity();
    update();
  });
  printers.addEventListener('change', () => safe(() => choosePrinter())());
  dialog.addEventListener('close', () => {
    drawing++;
    asking++;
    pictures.clear();
  });

  safe(async () => {
    try {
      const [{ printers: names, usual }] = await Promise.all([
        call(globalThis.desktop.printers()),
        measure(pdf).then((found) => (sizes = found)),
      ]);
      if (!dialog.open) return;
      if (!names.length) throw new Error('There are no printers installed in Windows.');
      fill(
        printers,
        names.map((name) => [name, name]),
        names.includes(last?.printer) ? last.printer : usual,
      );
      printers.focus();
    } catch (error) {
      // Without the printing program there is still the system's own window.
      if (!dialog.open) return;
      dialog.close();
      toast(error.message, { error: true });
      fallback();
      return;
    }
    await choosePrinter();
  })();
  return dialog;
}

/** The size of every page as it is read, in hundredths of a millimetre. */
async function measure(pdf) {
  const sizes = [];
  for (let index = 0; index < pdf.numPages; index++) {
    const { width, height } = (await pdf.getPage(index + 1)).getViewport({ scale: 1 });
    sizes.push({ index, width: fromPoints(width), height: fromPoints(height) });
  }
  return sizes;
}

/** Whether something is drawn outside the margins, which are given in dots of the canvas. */
function inked(ctx, { width, height }, [left, top, right, bottom]) {
  // A dot aside, since what is just inside the margin also colours the dot next to it.
  const strips = [
    [0, 0, left - 1, height],
    [width - right + 1, 0, right - 1, height],
    [0, 0, width, top - 1],
    [0, height - bottom + 1, width, bottom - 1],
  ];
  let dots = 0;
  for (const [x, y, w, h] of strips) {
    if (w < 1 || h < 1) continue;
    const { data } = ctx.getImageData(Math.ceil(x), Math.ceil(y), Math.floor(w), Math.floor(h));
    for (let i = 0; i < data.length; i += 4)
      if (data[i] < 200 || data[i + 1] < 200 || data[i + 2] < 200) dots++;
  }
  return dots > 4;
}

let progressed = null;
globalThis.desktop?.onPrintProgress?.((page) => progressed?.(page));

/** Prints a job while a small window shows how far it is and lets the person stop it. */
async function sendJob(job, { modal, prepare }) {
  const count = job.pages.length;
  let cancelled = false,
    finished = false;
  const progress = el('p', { class: 'muted', role: 'status' }, 'Preparing pages…');
  const cancel = () => {
    if (finished || cancelled) return;
    cancelled = true;
    globalThis.desktop.cancelPrint();
  };
  const dialog = modal('Printing', el('div', { class: 'stack' }, progress), [
    button('Cancel', null, () => dialog.close()),
  ]);
  dialog.addEventListener('close', cancel);
  progressed = (page) => {
    progress.textContent = `Sending page ${page} of ${count} to the printer…`;
  };
  try {
    const bytes = await prepare();
    if (cancelled) return;
    const answer = await call(globalThis.desktop.printJob(job, bytes));
    finished = true;
    if (answer.cancelled) {
      toast('Printing was cancelled.');
      return;
    }
    if (answer.otherPaper)
      toast(
        `The PDF was sent to ${job.printer}, but the printer changed the size of the paper. Check the scale before using it.`,
        { persist: true },
      );
    else toast(`The PDF was sent to ${job.printer}.`);
  } finally {
    finished = true;
    progressed = null;
    if (dialog.open) dialog.close();
  }
}
