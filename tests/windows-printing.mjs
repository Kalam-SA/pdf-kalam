// Prints on "Microsoft Print to PDF" with PDF_KALAM-impresion.exe and measures what comes out.
// Only in Windows: node tests/windows-printing.mjs   (needs pdf-lib and scripts/printer.mjs)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, rgb } from 'pdf-lib';
const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'printed');
fs.mkdirSync(out, { recursive: true });
const program = path.join(root, 'build/printer/PDF_KALAM-impresion.exe');
const step = (name) => console.log('ok  ', name);
const mm = 72 / 25.4;
const printer = 'Microsoft Print to PDF';

function ask(action, request, bytes = Buffer.alloc(0)) {
  const input = Buffer.concat([Buffer.from(`${JSON.stringify(request)}\n`), bytes]);
  const { stdout, error } = spawnSync(program, [action], { input, timeout: 120000 });
  if (error) throw error;
  const answer = JSON.parse(stdout.toString('utf8').trim().split('\n').at(-1));
  if (answer.error) throw new Error(`${action}: ${answer.error.code} ${answer.error.message}`);
  return answer;
}

/** Draws a page of a PDF at 10 dots a millimetre, to look at what came out. */
function look(bytes, index, [width, height]) {
  const file = path.join(out, 'sheet.ppm');
  const sheet = [width * 100, height * 100];
  ask('draw', { length: bytes.length, dpi: 254, output: file, pages: [{ index, sheet, place: [0, 0, ...sheet] }] }, bytes);
  const picture = fs.readFileSync(file);
  fs.rmSync(file);
  const start = picture.indexOf('255\n') + 4;
  const wide = Math.round(width * 10);
  return {
    dot: (x, y) => [...picture.subarray(start + (Math.round(y * 10) * wide + Math.round(x * 10)) * 3).subarray(0, 3)],
    /** Left, top, right and bottom, in millimetres, of the dots that pass. */
    extent: (passes) => {
      const box = [Infinity, Infinity, -1, -1];
      for (let i = start, dot = 0; i < picture.length; i += 3, dot++) {
        if (!passes(picture[i], picture[i + 1], picture[i + 2])) continue;
        const [x, y] = [(dot % wide) / 10, Math.floor(dot / wide) / 10];
        box[0] = Math.min(box[0], x);
        box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x);
        box[3] = Math.max(box[3], y);
      }
      return box;
    },
  };
}
const near = (found, expected, slack) =>
  assert.ok(found.every((value, i) => Math.abs(value - expected[i]) <= slack), `${found} is not ${expected}`);

const { printers } = ask('list', {});
console.log(printers);
assert.ok(printers.includes(printer));
step('the printers of Windows are listed');

const found = ask('describe', { printer });
console.log(JSON.stringify({ ...found, settings: { ...found.settings, devmode: '…' } }));
const A3 = found.papers.find(({ id }) => id === 8);
const A4 = found.papers.find(({ id }) => id === 9);
assert.deepEqual([A4.size, A3.size], [[21000, 29700], [29700, 42000]]);
assert.equal(A4.margins.length, 4);
step('the driver gives its papers and margins');

/* An A4 and an A1, each with a square 100 mm wide, and something see-through on the second. */
const source = await PDFDocument.create();
for (const [width, height] of [[210, 297], [841, 594]]) {
  const page = source.addPage([width * mm, height * mm]);
  page.drawText('Plano de prueba, 1:50 ñ', { x: 30 * mm, y: 200 * mm, size: 30 });
  page.drawRectangle({ x: 30 * mm, y: 30 * mm, width: 100 * mm, height: 100 * mm, borderWidth: 1, borderColor: rgb(1, 0, 0) });
  if (width > 800) page.drawRectangle({ x: 80 * mm, y: 80 * mm, width: 100 * mm, height: 100 * mm, color: rgb(0, 0, 1), opacity: 0.4 });
}
const bytes = Buffer.from(await source.save());
const pages = [
  { index: 0, paper: 9, landscape: false, sheet: [21000, 29700], place: [0, 0, 21000, 29700] },
  { index: 1, paper: 8, landscape: true, sheet: [42000, 29700], place: [-25, 0, 42050, 29700] },
  { index: 0, paper: 9, landscape: false, sheet: [21000, 29700], place: [0, 0, 21000, 29700], blank: true },
];
for (const [name, extra] of [['lines', {}], ['picture', { picture: true, dpi: 300 }], ['gray', { gray: true, color: false }]]) {
  const file = path.join(out, `${name}.pdf`);
  fs.rmSync(file, { force: true });
  const answer = ask('print', { printer, devmode: found.settings.devmode, title: `Prueba ${name}`, output: file, length: bytes.length, copies: 1, pages, ...extra }, bytes);
  assert.deepEqual(answer, { done: true, otherPaper: false });
  // The spooler writes the file a little later.
  for (let i = 0; i < 60 && !(fs.existsSync(file) && fs.statSync(file).size); i++) await new Promise((r) => setTimeout(r, 500));
  await new Promise((r) => setTimeout(r, 3000));
  const printed = await PDFDocument.load(fs.readFileSync(file));
  const sizes = printed.getPages().map((page) => Object.values(page.getSize()).map((n) => Math.round(n / mm)));
  console.log(name, fs.statSync(file).size, sizes);
  assert.deepEqual(sizes, [[210, 297], [420, 297], [210, 297]]);
  const result = fs.readFileSync(file);
  const [a4, a3, blank] = sizes.map((size, i) => look(result, i, size));
  // The square: red, or a middle gray, away from the black of the text above it.
  const red = name === 'gray' ? (r, g, b) => r < 200 && r > 30 && r === g && g === b : (r, g, b) => r > 200 && g < 90 && b < 90;
  const [square, half] = [a4.extent(red), a3.extent(red)];
  console.log(name, 'A4', square, 'A1 on A3', half, 'see-through', a3.dot(80, 220), 'blank', blank.extent((r) => r < 250));
  if (name !== 'gray') {
    // 100 mm at 30 mm from the left and the bottom; half of that on A3.
    near(square, [30, 167, 130, 267], 0.5);
    near(half, [15, 232, 65, 282], 0.5);
    near(a3.dot(80, 220), [153, 153, 255], 12);
  } else assert.equal(new Set(a3.dot(80, 220)).size, 1);
  assert.equal(blank.extent((r) => r < 250)[2], -1);
  step(`pages of two sizes print in one job (${name})`);
}
assert.throws(() => ask('describe', { printer: 'No existe' }), /not-found/);
step('a printer that is gone is told apart');
