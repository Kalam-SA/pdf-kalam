// The texts of a table are edited cell by cell.
// node tests/tables.mjs   (on Linux without a screen: xvfb-run -a node …)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const fromApp = createRequire(path.join(root, 'app/package.json'));
const { _electron } = fromApp('@playwright/test');
const { PDFDocument, StandardFonts, rgb } = fromApp('pdf-lib');
const pdfjs = await import(fromApp.resolve('pdfjs-dist/legacy/build/pdf.mjs'));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-tables-'));
const shots = process.env.SHOTS;
const step = (name) => console.log('ok  ', name);
const columns = [60, 260, 360, 480],
  rows = [760, 710, 660, 610];
const cells = [
  ['Andamio de fachada', '12', '98,00'],
  ['Red de seguridad', '4', '1.234,50'],
  ['Vallas', '1500', '7,00'],
];
const source = await PDFDocument.create();
const page1 = source.addPage([595, 842]);
const font = await source.embedFont(StandardFonts.Helvetica);
const width = (text) => font.widthOfTextAtSize(text, 12);
cells.forEach((row, r) => {
  const y = rows[r] - 16;
  page1.drawText(row[0], { x: 65, y, size: 12, font });
  page1.drawText(row[1], { x: 310 - width(row[1]) / 2, y, size: 12, font });
  page1.drawText(row[2], { x: 475 - width(row[2]), y, size: 12, font });
});
const color = rgb(0.4, 0.4, 0.4);
for (const y of rows) page1.drawLine({ start: { x: 60, y }, end: { x: 480, y }, thickness: 0.5, color });
for (const x of columns) page1.drawLine({ start: { x, y: 760 }, end: { x, y: 610 }, thickness: 0.5, color });
const file = path.join(work, 'tabla.pdf');
fs.writeFileSync(file, await source.save());

const app = await _electron.launch({
  executablePath: process.env.PDF_KALAM_EXE || createRequire(path.join(root, 'package.json'))('electron'),
  args: [process.env.PDF_KALAM_APP || root, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), file],
  env: { ...process.env, PDF_KALAM_LANGUAGE: 'es', PDF_KALAM_DATA: path.join(work, 'datos') },
});
const page =
  app.windows().find((w) => w.url().startsWith('app:')) ||
  (await app.waitForEvent('window', (w) => !w.url().includes('splash.html')));
page.setDefaultTimeout(8000);
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(String(e)));
await page.waitForFunction(() => document.title.includes('tabla.pdf'));
await page.waitForTimeout(1200);

const input = page.locator('.page-text-input');
const note = page.locator('.text-cell-note');
const edit = async (from, to) => {
  await page.locator(`.text-target[aria-label$=": ${from}"]`).first().dblclick({ force: true });
  await input.waitFor();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(to);
  await page.waitForTimeout(300);
};
const finish = async () => {
  await input.focus();
  await page.keyboard.press('Control+Enter');
  await input.waitFor({ state: 'detached' });
  await page.waitForTimeout(400);
};

assert.equal(await page.locator('.text-target').count(), 9);
await edit('Andamio de fachada', 'Andamio de fachada con red de seguridad y dos plataformas');
assert.ok(await note.isHidden());
if (shots) await page.screenshot({ path: `${shots}/celda.png` });
await finish();
await edit('98,00', '12.098,00');
assert.equal(await input.evaluate((node) => getComputedStyle(node).textAlign), 'right');
await finish();
await edit('4', 'cuatro unidades montadas');
assert.equal(await input.evaluate((node) => getComputedStyle(node).textAlign), 'center');
await finish();
step('each cell is edited by itself, on its own side');

await edit('Vallas', 'Vallas '.repeat(24).trim());
assert.ok(await note.isVisible());
if (shots) await page.screenshot({ path: `${shots}/celda-llena.png` });
await page.keyboard.press('Escape');
step('it says when the text no longer fits');

await page.keyboard.press('Control+S');
await page.waitForFunction(() => !document.title.startsWith('*'));
await page.waitForTimeout(500);
const pdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)) }).promise;
const { items } = await (await pdf.getPage(1)).getTextContent();
const drawn = items
  .filter((item) => item.str.trim())
  .map((item) => ({ text: item.str, x: item.transform[4], end: item.transform[4] + item.width, y: item.transform[5] }));
const cell = (column, row) =>
  drawn.filter(({ x, y }) => x > columns[column] && x < columns[column + 1] && y < rows[row] && y > rows[row + 1]);
assert.equal(cell(0, 0).length, 2);
for (const [c, end] of columns.slice(1).entries())
  for (const r of [0, 1, 2]) {
    assert.ok(cell(c, r).length, `text in cell ${c},${r}`);
    for (const line of cell(c, r)) assert.ok(line.end < end, `${line.text} ends in its cell`);
  }
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.6, `${a} for ${b}`);
near(cell(2, 0)[0].end, 475);
assert.ok(cell(1, 1).length > 1);
for (const line of cell(1, 1)) near((line.x + line.end - (line.text.length - line.text.trimEnd().length) * width(' ')) / 2, 310);
step('saved inside its cell, right and centred as it was');
assert.deepEqual(problems, []);
await app.close().catch(() => {});
fs.rmSync(work, { recursive: true, force: true });
process.exit(0);
