// The colors of notes: in the bar, on the page and in the list of comments.
// node tests/comments.mjs   (on Linux without a screen: xvfb-run -a node …)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const fromApp = createRequire(path.join(root, 'app/package.json'));
const { _electron } = fromApp('@playwright/test');
const { PDFDocument, PDFName } = fromApp('pdf-lib');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-comments-'));
const step = (name) => console.log('ok  ', name);
const source = await PDFDocument.create();
source.addPage([595, 842]);
const file = path.join(work, 'notas.pdf');
fs.writeFileSync(file, await source.save());

const app = await _electron.launch({
  executablePath: process.env.PDF_KALAM_EXE || createRequire(path.join(root, 'package.json'))('electron'),
  args: [process.env.PDF_KALAM_APP || root, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), file],
  env: { ...process.env, PDF_KALAM_DATA: path.join(work, 'datos'), PDF_KALAM_SPLASH: '0' },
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
const swatch = page.locator('.comment-swatch').first();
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

const out = path.join(work, 'salida.pdf');
await app.evaluate(({ dialog }, filePath) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath });
}, out);
await page.getByRole('button', { name: 'Guardar una copia', exact: true }).click();
for (let i = 0; i < 50 && !fs.existsSync(out); i++) await page.waitForTimeout(100);
await page.waitForTimeout(300);
const saved = await PDFDocument.load(fs.readFileSync(out));
const colors = saved
  .getPage(0)
  .node.Annots()
  .asArray()
  .map((ref) => saved.context.lookup(ref))
  .filter((dict) => dict.get(PDFName.of('Subtype')) === PDFName.of('Text'))
  .map((dict) => dict.lookup(PDFName.of('C')).asArray().map((n) => Math.round(n.asNumber() * 255)));
assert.deepEqual(colors, [[0x22, 0xaa, 0x55]]);
step('the PDF keeps it');
assert.deepEqual(problems, []);
app.process().kill('SIGKILL');
process.exit(0);
