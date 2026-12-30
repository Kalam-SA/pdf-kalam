// The print window, with tests/fake-printer.mjs standing in for the printers of Windows.
// node tests/printing.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const fromApp = createRequire(path.join(root, 'app/package.json'));
const { _electron } = fromApp('@playwright/test');
const { PDFDocument, PDFName, rgb } = fromApp('pdf-lib');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-print-'));
const shots = process.env.SHOTS;
const step = (name) => console.log('ok  ', name);
const mm = 72 / 25.4;

/* An A4 with a field and a layer, an A3 and an A1 plan. */
const source = await PDFDocument.create();
for (const [name, width, height] of [
  ['A4', 210, 297],
  ['A3', 420, 297],
  ['A1', 841, 594],
]) {
  const page = source.addPage([width * mm, height * mm]);
  page.drawText(`Plano ${name}`, { x: 30 * mm, y: (height / 2) * mm, size: height / 6 });
  page.drawRectangle({ x: 20 * mm, y: 20 * mm, width: (width - 40) * mm, height: (height - 40) * mm, borderWidth: 2, borderColor: rgb(0.8, 0.3, 0.1) });
}
// Drawn 1 mm from the edge of the A3, where the printer cannot reach.
source.getPage(1).drawRectangle({ x: mm, y: mm, width: 418 * mm, height: 295 * mm, borderWidth: 2, borderColor: rgb(0, 0, 0) });
const field = source.getForm().createTextField('nombre');
field.setText('RELLENO');
field.addToPage(source.getPage(0), { x: 100, y: 200, width: 200, height: 30 });
const { context } = source;
const layer = (name) => context.register(context.obj({ Type: 'OCG', Name: name }));
const [seen, hidden] = [layer('Seen'), layer('Hidden')];
source.catalog.set(
  PDFName.of('OCProperties'),
  context.obj({ OCGs: [seen, hidden], D: { BaseState: 'ON', OFF: [hidden] } }),
);
const file = path.join(work, 'planos.pdf');
fs.writeFileSync(file, await source.save());

const app = await _electron.launch({
  executablePath: createRequire(path.join(root, 'package.json'))('electron'),
  args: [process.env.PDF_KALAM_APP || root, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), file],
  env: {
    ...process.env,
    PDF_KALAM_LANGUAGE: 'es',
    PDF_KALAM_DATA: path.join(work, 'datos'),
    PDF_KALAM_SPLASH: '0',
    PDF_KALAM_PRINTER: JSON.stringify(['node', path.join(root, 'tests/fake-printer.mjs')]),
    FAKE_PRINTER_OUT: work,
  },
});
const page = app.windows().find((w) => w.url().startsWith('app:')) || (await app.waitForEvent('window'));
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.waitForFunction(() => document.title.startsWith('planos'));
await page.locator('canvas').first().waitFor();

const control = (name) => page.locator(`[data-control="print-${name}"]`);
const caption = (pattern) => control('caption').filter({ hasText: pattern }).waitFor({ timeout: 8000 });
const shot = async (name) => {
  await page.waitForTimeout(400);
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
};
const job = () => JSON.parse(fs.readFileSync(path.join(work, 'job.json'), 'utf8'));
const open = async () => {
  await page.getByRole('button', { name: /^Imprimir/ }).first().click();
  await caption(/mm/);
};
const print = async () => {
  const file = path.join(work, 'job.json');
  fs.rmSync(file, { force: true });
  await control('start').click();
  // The message of the job before may still be there.
  for (let i = 0; i < 100 && !fs.existsSync(file); i++) await page.waitForTimeout(50);
  await page.getByText(/^El PDF se ha enviado a/).first().waitFor();
};

await open();
assert.equal(await control('printer').inputValue(), 'Oficina A3');
assert.deepEqual(await control('bin').locator('option').allTextContents(), ['Automática', 'Bandeja 1', 'Bandeja 2']);
await caption('A4, 210 × 297 mm · escala 100 %');
await shot('imprimir-a4');
step('the window offers the printer, its trays, and the paper of the page');

await control('paper').selectOption('8');
const next = page.getByRole('button', { name: 'Hoja siguiente' });
await next.click();
await caption('A3, 420 × 297 mm · escala 100 %');
await control('warning').filter({ hasText: 'márgenes de la impresora' }).waitFor();
await next.click();
await caption('A3, 420 × 297 mm · escala 50 %');
await shot('imprimir-a1-en-a3');
step('an A1 plan goes to A3 at exactly 50 %, and what falls on the margins is pointed out');

await control('scaling').selectOption('actual');
await control('warning').filter({ hasText: 'saldrá cortada' }).waitFor();
await control('scaling').selectOption('shrink');
await control('inside').check();
await caption(/escala 4[89][,.]\d %/);
await control('inside').uncheck();
step('a page that will be cut is pointed out');

await control('bin').selectOption('257');
await control('by-size').check();
assert.equal(await control('bin').inputValue(), '7');
assert.equal(await control('total').textContent(), 'A4: 1 · A3: 2');
await control('copies').fill('2');
await print();
const first = job();
assert.deepEqual(first.pages.map((one) => [one.paper, one.landscape, one.bin]), [[9, false, 7], [8, true, 7], [8, true, 7]]);
assert.deepEqual(first.pages[2].place, [-25, 0, 42050, 29700]);
assert.deepEqual([first.copies, first.collate, first.duplex, first.color], [2, true, 1, true]);
step('each page goes to the paper of its size, with the tray left to the printer');

const sent = await PDFDocument.load(fs.readFileSync(path.join(work, 'job.pdf')));
assert.equal(sent.getForm().getFields().length, 0);
const layers = sent.catalog.lookup(PDFName.of('OCProperties')).lookup(PDFName.of('D'));
assert.equal(layers.lookup(PDFName.of('OFF')).size(), 1);
step('the PDF sent has its fields drawn in and its layers settled');

await open();
await control('properties').click();
await page.waitForFunction(() => document.querySelector('[data-control="print-bin"]').value === '258');
const asked = JSON.parse(fs.readFileSync(path.join(work, 'properties.json'), 'utf8'));
assert.equal(asked.paper, 8);
assert.match(asked.window, /^\d+$/);
assert.equal(await control('paper').inputValue(), '8');
await print();
assert.deepEqual([job().devmode, job().duplex, job().pages[1].bin], ['BBBB', 2, 258]);
step('what is chosen in the settings sheet of the printer is kept');

await open();
await control('printer').selectOption('Obra A4');
await control('bin').waitFor({ state: 'hidden' });
assert.ok(await control('duplex').isHidden());
await control('copies').fill('2');
await print();
assert.deepEqual([job().copies, job().pages.map((one) => one.index).join('')], [1, '012012']);
step('a simpler printer offers less, and the copies are made for it');

assert.deepEqual(errors, []);
await app.close();
fs.rmSync(work, { recursive: true, force: true });
