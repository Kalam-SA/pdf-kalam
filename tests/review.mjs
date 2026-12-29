// What Kalam asked for in the 0.8.3: links on text, choosing which marks to remove, extracting
// to a tab, bookmarks from the panel, and the theme in every tab.
// node tests/review.mjs   (on Linux without a screen: xvfb-run -a node tests/review.mjs)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const fromApp = createRequire(path.join(root, 'app/package.json'));
const { _electron } = fromApp('@playwright/test');
const { PDFDocument, PDFName, StandardFonts } = fromApp('pdf-lib');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-repaso-'));
const shots = process.env.SHOTS;
const step = (name) => console.log('ok  ', name);

const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
for (let i = 1; i <= 4; i++)
  doc.addPage([595, 842]).drawText(`Consulta la memoria del proyecto, hoja ${i}`, { x: 60, y: 600, size: 18, font });
const file = path.join(work, 'obra.pdf');
fs.writeFileSync(file, await doc.save());

const app = await _electron.launch({
  executablePath: createRequire(path.join(root, 'package.json'))('electron'),
  args: [process.env.PDF_KALAM_APP || root, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), file],
  env: { ...process.env, PDF_KALAM_DATA: path.join(work, 'datos'), PDF_KALAM_LANGUAGE: 'es', PDF_KALAM_SPLASH: '0' },
});
const problems = [];
const watch = (page) => page.on('pageerror', (e) => problems.push(String(e)));
app.windows().forEach(watch);
app.on('window', watch);
const until = async (what, check) => {
  for (let i = 0; i < 80; i++) {
    const value = await check().catch(() => false);
    if (value) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`waited for: ${what}`);
};
const tabOf = (name) =>
  until(`a tab for ${name}`, async () => {
    for (const page of app.windows()) if ((await page.title()).includes(name)) return page;
  });
const page = await tabOf('obra');
page.setDefaultTimeout(8000);
await page.getByText('hoja 1').first().waitFor({ state: 'attached' });
await page.waitForTimeout(800);
const picture = async (name, on = page) => shots && on.screenshot({ path: `${shots}/${name}.png` });
const saved = async () => {
  await page.keyboard.press('Control+S');
  await page.waitForFunction(() => !document.title.startsWith('*'));
  await page.waitForTimeout(300);
  return PDFDocument.load(fs.readFileSync(file));
};
const linksOf = (pdf, index) =>
  (pdf.getPage(index).node.Annots()?.asArray() ?? [])
    .map((ref) => pdf.context.lookup(ref))
    .filter((dict) => dict.lookup(PDFName.of('Subtype')) === PDFName.of('Link'));

/* ---------- Bookmarks ---------- */
await page.getByRole('tab', { name: 'Marcadores' }).click();
await page.getByText('Este PDF aún no tiene marcadores.').waitFor();
await picture('marcadores-vacio');
const name = async (text) => {
  await page.locator('dialog[open] input').fill(text);
  await page.keyboard.press('Enter');
};
await page.locator('.outline-add').click();
await name('Memoria');
const item = page.getByRole('treeitem', { name: 'Memoria', exact: true });
await item.waitFor();
await page.getByRole('button', { name: 'Opciones de Memoria' }).click();
await page.getByRole('menuitem', { name: /Cambiar nombre/ }).click();
await name('Memoria técnica');
await page.getByRole('treeitem', { name: 'Memoria técnica' }).waitFor();
await page.getByRole('treeitem', { name: 'Memoria técnica' }).focus();
await page.keyboard.press('F2');
await name('Presupuesto');
await page.getByRole('treeitem', { name: 'Presupuesto' }).waitFor();
await picture('marcadores');
await page.getByRole('button', { name: 'Opciones de Presupuesto' }).click();
await page.getByRole('menuitem', { name: 'Quitar marcador' }).click();
await page.getByText('Este PDF aún no tiene marcadores.').waitFor();
assert.ok(await page.getByRole('tab', { name: 'Marcadores' }).isVisible(), 'the tab stays');
step('bookmarks are added, renamed and removed from the panel');

/* ---------- Links on text ---------- */
const target = page.locator('.text-target').first();
const link = page.locator('.tool-options').getByRole('button', { name: 'Enlace…' });
await target.dblclick({ force: true });
await page.locator('.page-text-input').waitFor();
// The word "memoria" only.
await page.evaluate(() => {
  const input = document.querySelector('.page-text-input');
  const at = (input.value ?? input.textContent).indexOf('memoria');
  if (input.setSelectionRange) return input.setSelectionRange(at, at + 7);
  const walk = document.createTreeWalker(input, NodeFilter.SHOW_TEXT);
  const node = walk.nextNode();
  getSelection().setBaseAndExtent(node, at, node, at + 7);
});
await picture('enlace-boton');
await link.click();
await page.locator('#link-url').fill('kalam.example/memoria');
await picture('enlace-dialogo');
await page.keyboard.press('Enter');
await page.locator('.link-targets > *').first().waitFor({ state: 'attached' });
let [made] = linksOf(await saved(), 0);
const rect = made.lookup(PDFName.of('Rect')).asArray().map((n) => n.asNumber());
const start = 60 + font.widthOfTextAtSize('Consulta la ', 18);
const width = font.widthOfTextAtSize('memoria', 18);
assert.ok(Math.abs(rect[0] - start) < 3 && Math.abs(rect[2] - start - width) < 3, `over the word: ${rect}, ${start}+${width}`);
assert.ok(rect[1] < 600 && rect[3] > 610 && rect[3] - rect[1] < 32, `on its line: ${rect}`);
step('a link goes over the words selected in a text being edited');

// New text, whole.
await page.locator('.tool-btn[data-tool="text"], [data-tool="text"]').first().click();
const sheet = await page.locator('.drawing-overlay').boundingBox();
await page.mouse.click(sheet.x + sheet.width * 0.2, sheet.y + sheet.height * 0.6);
await page.locator('textarea.page-text-input').fill('Ver la web de Kalam');
await link.click();
await page.locator('#link-page').fill('3');
await page.keyboard.press('Enter');
await until('the second link', async () => (await page.locator('.link-targets > *').count()) === 2);
let links = linksOf(await saved(), 0);
assert.equal(links.length, 2);
assert.ok(links[1].lookup(PDFName.of('Dest')), 'it goes to a page');
const wide = links[1].lookup(PDFName.of('Rect')).asArray().map((n) => n.asNumber());
assert.ok(wide[2] - wide[0] > 60 && wide[2] - wide[0] < 260, `as wide as the words: ${wide}`);
await picture('enlace-puesto');
step('new text takes a link too');
await page.locator('[data-tool="select"]').first().click();
// Away from the linked word, which opens its link.
await page.locator('.text-target').first().dblclick({ force: true, position: { x: 15, y: 8 } });
await page.locator('.page-text-input').waitFor();
await link.click();
await page.locator('#link-url').waitFor();
assert.match(await page.locator('#link-url').inputValue(), /memoria/, 'the link it has');
await page.getByRole('button', { name: 'Quitar enlace' }).click();
await until('one link', async () => (await page.locator('.link-targets > *').count()) === 1);
step('the button changes or removes a link that is there');

/* ---------- Headers, footers and watermarks ---------- */
const tool = async (id) => {
  if (await page.locator('.tools-back').isVisible()) await page.locator('.tools-back').click();
  if (await page.locator('.tools-more').isVisible()) {
    if (!(await page.locator(`.tool-row[data-tool="${id}"]`).isVisible())) await page.locator('.tools-more').click();
  }
  await page.locator(`.tool-row[data-tool="${id}"]`).click();
};
const accept = async () => {
  await page.locator('dialog[open] button.primary').click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await page.waitForTimeout(400);
};
for (const text of ['BORRADOR', 'CONFIDENCIAL']) {
  await tool('watermark');
  await page.locator('#watermark-text').fill(text);
  await page.locator('dialog[open] .choice-row', { hasText: 'Todas' }).click();
  await accept();
}
await tool('edit');
await page.getByRole('button', { name: 'Quitar marcas de agua' }).click();
const rows = page.locator('dialog[open] li');
await rows.first().waitFor();
await picture('quitar');
assert.deepEqual((await rows.allInnerTexts()).map((one) => one.trim()), [
  'Marca de agua: «BORRADOR» (páginas 1-4)',
  'Marca de agua: «CONFIDENCIAL» (páginas 1-4)',
]);
await rows.first().click();
await accept();
await page.getByRole('button', { name: 'Quitar marcas de agua' }).click();
await rows.first().waitFor();
assert.deepEqual((await rows.allInnerTexts()).map((one) => one.trim()), ['Marca de agua: «CONFIDENCIAL» (páginas 1-4)']);
await page.keyboard.press('Escape');
step('only the watermark chosen is removed');

/* ---------- Extracting ---------- */
await page.locator('.tools-back').click();
await saved();
await tool('extract');
await page.getByLabel('Intervalo de páginas').fill('2-3');
await page.getByText('Quitar las páginas de este PDF').click();
await picture('extraer');
await page.locator('dialog[open] button.primary').click();
const extracted = await tabOf('páginas 2-3');
await extracted.getByText('hoja 2').first().waitFor({ state: 'attached' });
assert.match(await extracted.title(), /^\*/, 'not saved yet');
await picture('extraido', extracted);
assert.equal((await saved()).getPageCount(), 2, 'they left the original');
step('pages are extracted to a tab of their own, and taken out');

/* ---------- The theme ---------- */
const themes = () => Promise.all(app.windows().map((one) => one.evaluate(() => document.documentElement.dataset.theme ?? 'system')));
await page.evaluate(() => localStorage.getItem('pdf-editor:theme'));
await page.getByRole('menuitem', { name: 'Ver', exact: true }).click();
await page.getByRole('menuitem', { name: /Apariencia e idioma/ }).click();
await page.locator('#theme-select').selectOption('dark');
await until('dark in both', async () => (await themes()).join() === 'dark,dark');
await page.evaluate(() => globalThis.desktop.newTab(false));
await until('dark in a new one', async () => (await themes()).join() === 'dark,dark,dark');
await page.locator('#theme-select').selectOption('system');
await until('the system’s in all', async () => (await themes()).join() === 'system,system,system');
step('the theme changes in every tab, and new ones have it');

assert.deepEqual(problems, []);
console.log('All passed. Files in', work);
await app.evaluate(({ app: program }) => program.exit(0)).catch(() => {});
