// Comments: their colors, and writing, answering and deleting them in the panel.
// node tests/comments.mjs   (on Linux without a screen: xvfb-run -a node …)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const fromApp = createRequire(path.join(root, 'app/package.json'));
const { _electron } = fromApp('@playwright/test');
const shots = process.env.SHOTS;
const { PDFDocument, PDFName } = fromApp('pdf-lib');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-comments-'));
const step = (name) => console.log('ok  ', name);
const source = await PDFDocument.create();
source.addPage([595, 842]);
const second = source.addPage([595, 842]);
second.drawText('Palabras resaltadas', { x: 60, y: 600, size: 24 });
const mark = (dict) => second.node.addAnnot(source.context.register(source.context.obj({ Type: 'Annot', F: 4, ...dict })));
mark({ Subtype: 'Highlight', Rect: [60, 595, 280, 625], QuadPoints: [60, 625, 280, 625, 60, 595, 280, 595], C: [1, 0.8, 0.2] });
mark({ Subtype: 'Square', Rect: [100, 300, 300, 400], C: [0.9, 0.2, 0.2], BS: { W: 2 } });
const file = path.join(work, 'notas.pdf');
fs.writeFileSync(file, await source.save());

const app = await _electron.launch({
  executablePath: process.env.PDF_KALAM_EXE || createRequire(path.join(root, 'package.json'))('electron'),
  args: [process.env.PDF_KALAM_APP || root, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), file],
  env: { ...process.env, PDF_KALAM_LANGUAGE: 'es', PDF_KALAM_DATA: path.join(work, 'datos'), PDF_KALAM_SPLASH: '0', PDF_KALAM_USER: 'persona.ejemplo' },
});
const page =
  app.windows().find((w) => w.url().startsWith('app:')) ||
  (await app.waitForEvent('window', (w) => !w.url().includes('splash.html')));
page.setDefaultTimeout(8000);
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(String(e)));
await page.waitForFunction(() => document.title.includes('notas.pdf'));
await page.waitForTimeout(1200);

/** Messages that say something went wrong. */
const errors = [];
await page.exposeFunction('sawMessage', (message) => /No se ha podido|not be/.test(message) && errors.push(message));
await page.evaluate(() =>
  new MutationObserver(() => window.sawMessage(document.querySelector('#toast').textContent)).observe(
    document.querySelector('#toast'),
    { childList: true, characterData: true, subtree: true },
  ),
);

const settled = async () => {
  await page.waitForTimeout(300);
  await page.locator('.editor[aria-busy="false"]').waitFor();
};
const clickPage = async (x, y) => {
  const box = await page.locator('.drawing-overlay').boundingBox();
  await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
};
const text = page.locator('.note-text');
const bar = page.locator('.tool-options input[type=color]').first();
const own = page.locator('.note-editor input[type=color]');
/** The color of the pixel in the middle of a note's icon, between its lines. */
const onPage = async (index) => {
  const box = await page.locator('.note-target').nth(index).boundingBox();
  const shot = await page.screenshot({ clip: { x: box.x + 2, y: box.y + 2, width: box.width - 4, height: 2 } });
  return page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const c = canvas.getContext('2d');
    c.drawImage(image, 0, 0);
    return [...c.getImageData(2, 1, 1, 1).data].slice(0, 3);
  }, `data:image/png;base64,${shot.toString('base64')}`);
};
const near = (rgb, want) => assert.ok(rgb.every((v, i) => Math.abs(v - want[i]) < 40), `${rgb} is not ${want}`);

await page.getByRole('button', { name: 'Nota', exact: true }).first().click();
await clickPage(0.3, 0.2);
await text.fill('Azul');
await bar.fill('#1144cc');
assert.equal(await own.inputValue(), '#1144cc');
await text.focus();
await page.keyboard.press('Control+Enter');
await text.waitFor({ state: 'detached' });
await settled();
near(await onPage(0), [0x11, 0x44, 0xcc]);
step('the color chosen in the bar is that of the note being written');

await page.locator('.note-target').first().click();
await own.fill('#22aa55');
await settled();
await own.waitFor();
assert.equal(await own.inputValue(), '#22aa55');
assert.equal(await bar.inputValue(), '#22aa55');
near(await onPage(0), [0x22, 0xaa, 0x55]);
step('a note shows its new color at once, and stays open');

await page.locator('#sidebar-tab-comments').click();
const swatch = page.locator('.comment-swatch:visible').first();
await swatch.waitFor();
await settled();
const [ink, stroke, fill] = await swatch.evaluate((node) => [
  getComputedStyle(node).color,
  getComputedStyle(node.querySelector('svg')).stroke,
  getComputedStyle(node).backgroundColor,
]);
assert.equal(stroke, ink);
assert.equal(fill, 'rgb(34, 170, 85)');
step('the list shows the color, with a glyph that reads on it');

const button = (name) => page.getByRole('button', { name, exact: true }).first();
const card = page.locator('.comment-card');
const rows = page.locator('.comment-item:visible');
const closed = async () => {
  await card.waitFor({ state: 'detached' });
  await settled();
};
let copies = 0;
/** The comments of a page of the PDF as it is saved now. */
const inFile = async (index = 0) => {
  const out = path.join(work, `salida-${++copies}.pdf`);
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, out);
  await button('Guardar una copia').click();
  for (let i = 0; i < 50 && !fs.existsSync(out); i++) await page.waitForTimeout(100);
  await page.waitForTimeout(300);
  const doc = await PDFDocument.load(fs.readFileSync(out));
  const read = (dict, key) => dict.lookup(PDFName.of(key));
  return (doc.getPage(index).node.Annots()?.asArray() ?? [])
    .map((ref) => doc.context.lookup(ref))
    .map((dict) => ({
      kind: read(dict, 'Subtype').decodeText(),
      text: read(dict, 'Contents')?.decodeText() ?? '',
      author: read(dict, 'T')?.decodeText() ?? '',
      reply: dict.has(PDFName.of('IRT')),
      color: read(dict, 'C')?.asArray().map((n) => Math.round(n.asNumber() * 255)).join(),
      width: read(dict, 'BS')?.lookup?.(PDFName.of('W'))?.asNumber(),
    }))
    .filter(({ kind }) => kind !== 'Popup');
};
const picture = async (name) => shots && page.screenshot({ path: `${shots}/${name}.png` });

assert.deepEqual(
  (await inFile()).map(({ text, author, color }) => [text, author, color]),
  [['Azul', 'persona.ejemplo', '34,170,85']],
);
await closed();
step('the PDF keeps it, signed with the name in Windows');

await rows.first().click();
await text.fill('Revisar el canto');
assert.equal(await page.locator('.properties-sidebar .note-text').count(), 0);
await button('Rojo').click();
await settled();
assert.equal(await text.inputValue(), 'Revisar el canto');
near(await onPage(0), [0xe5, 0x32, 0x2d]);
await page.locator('[data-control="reply"]').fill('Lo miro');
await page.keyboard.press('Enter');
await page.locator('.reply-text', { hasText: 'Lo miro' }).waitFor();
await settled();
await picture('comentario-abierto');
await page.locator('[data-control="reply"]').fill('Sin enviar');
await clickPage(0.5, 0.9);
await closed();
let now = await inFile();
assert.deepEqual(now.map((one) => one.text).sort(), ['Lo miro', 'Revisar el canto', 'Sin enviar']);
assert.equal(now.filter((one) => one.reply).length, 2);
step('a comment is written, colored and answered in the panel, and saved on leaving it');

await rows.first().click();
await text.fill('No');
await page.keyboard.press('Escape');
await closed();
await rows.filter({ hasText: 'Revisar el canto' }).waitFor();
step('Escape leaves the words as they were');

// The panel is closed, or shows something else, when the note is pressed.
await page.locator('#sidebar-tab-pages').click();
await page.locator('.note-target').first().click();
await text.waitFor();
await text.fill('Desde la página');
await page.locator('#sidebar-tab-pages').click();
await closed();
await page.locator('.sidebar-head button').click();
await page.waitForTimeout(500);
await page.locator('.note-target').first().click();
await text.waitFor();
assert.equal(await text.inputValue(), 'Desde la página');
await page.locator('#page-sidebar').waitFor({ state: 'visible' });
await clickPage(0.5, 0.9);
await closed();
step('a note pressed on the page opens in the panel');

const before = await rows.count();
await rows.first().hover();
await picture('comentario-acciones');
await page.locator('.comment-item-actions:visible').getByRole('button', { name: 'Eliminar comentario' }).click();
await settled();
await page.waitForFunction((n) => document.querySelectorAll('.comment-item').length === n - 1, before);
await button('Deshacer').click();
await page.waitForFunction((n) => document.querySelectorAll('.comment-item').length === n, before);
await settled();
assert.equal((await inFile()).length, 3);
await rows.first().hover();
await page.locator('.comment-item-actions:visible').getByRole('button', { name: 'Responder' }).click();
await page.locator('[data-control="reply"]:focus').waitFor();
await page.keyboard.press('Escape');
await closed();
step('a row deletes its comment, which can be undone, or answers it');

// A highlight on another page: its words, its color, and a zoom while they are written.
await page.locator('.comment-item[data-comment-page="1"]').first().click();
await card.locator('.note-text:focus').waitFor();
await text.fill('Palabras del resaltado');
await button('Acercar').click();
await settled();
await page.waitForTimeout(500);
assert.equal(await text.inputValue(), 'Palabras del resaltado');
await button('Verde').click();
await settled();
await page.waitForTimeout(500);
await page.locator('.comments-page').first().click();
await closed();
now = await inFile(1);
const highlight = now.find((one) => one.kind === 'Highlight');
assert.deepEqual([highlight?.text, highlight?.color], ['Palabras del resaltado', '92,184,92']);
step('a highlight takes words and another color');

// A shape: its words in the panel, its line in the settings.
await page.locator('.comment-item[data-comment-page="1"]').last().click();
await card.locator('textarea:focus').waitFor();
await page.keyboard.type('Aquí va la grúa');
await button('Azul').click();
await settled();
await page.waitForTimeout(500);
const settings = page.locator('.properties-sidebar .annotation-props');
assert.equal(await settings.locator('textarea').count(), 0);
await settings.getByRole('combobox').selectOption('4');
await settled();
await page.waitForTimeout(500);
await picture('forma');
assert.equal(await card.locator('textarea').first().inputValue(), 'Aquí va la grúa');
assert.equal(
  await card.locator('.comment-swatch').evaluate((node) => getComputedStyle(node).backgroundColor),
  'rgb(74, 144, 217)',
);
assert.equal(await settings.locator('input[type=color]').first().inputValue(), '#4a90d9');
await page.locator('[data-control="reply"]').fill('De acuerdo');
await page.keyboard.press('Enter');
await page.locator('.reply-text', { hasText: 'De acuerdo' }).waitFor();
await settled();
now = await inFile(1);
const shape = now.find((one) => one.kind === 'Square');
assert.deepEqual([shape.text, shape.color, shape.width], ['Aquí va la grúa', '74,144,217', 4]);
step('a shape has its words in the panel, and its line in its settings');

// Deleting from another page leaves the reader where they are.
await page.locator('#sidebar-tab-pages').click();
await page.locator('.thumbnail').first().click();
await settled();
await page.locator('#sidebar-tab-comments').click();
await page.locator('.comment-item[data-comment-page="1"]:visible').first().focus();
await page.keyboard.press('Delete');
await settled();
await page.waitForTimeout(500);
assert.equal((await inFile(1)).filter((one) => !one.reply).length, 1);
step('the Delete key deletes a comment of another page');
await page.getByText(/· 2 respuestas/).waitFor();
assert.deepEqual(errors, []);
assert.deepEqual(problems, []);
app.process().kill('SIGKILL');
process.exit(0);
