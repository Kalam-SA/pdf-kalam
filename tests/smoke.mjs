// Drives the real desktop app: open, edit, save, copies, recent files, closing, OCR, export.
// node tests/smoke.mjs   (on Linux without a screen: xvfb-run -a node tests/smoke.mjs)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const fromApp = createRequire(path.join(root, 'app/package.json'));
const { _electron } = fromApp('@playwright/test');
const { PDFDocument, StandardFonts } = fromApp('pdf-lib');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-'));
const shots = process.env.SHOTS;
const file = path.join(work, 'Presupuesto ñ 2026.pdf');
const source = await PDFDocument.create();
const font = await source.embedFont(StandardFonts.Helvetica);
for (let i = 1; i <= 3; i++)
  source.addPage([595, 842]).drawText(`Presupuesto de prueba, hoja ${i}`, { x: 60, y: 760, size: 24, font });
fs.writeFileSync(file, await source.save());

const args = [process.env.PDF_KALAM_APP || root, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])];
// The checks below read the English texts; tests/spanish.mjs covers the Spanish ones.
const env = {
  ...process.env,
  PDF_KALAM_DATA: path.join(work, 'datos'),
  PDF_KALAM_LANGUAGE: 'en',
  PDF_KALAM_SPLASH: '0',
};
const launch = async (...extra) => {
  const app = await _electron.launch({
    executablePath: createRequire(path.join(root, 'package.json'))('electron'),
    args: [...args, ...extra],
    env,
  });
  const page = await app.firstWindow();
  const problems = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(String(e)));
  return { app, page, problems };
};
const pages = async (f) => (await PDFDocument.load(fs.readFileSync(f))).getPageCount();
/** Answers the system's save dialog: a path, or null to cancel. */
const saveTo = (app, to) =>
  app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async (_w, o) => {
      globalThis.lastOptions = o;
      return filePath ? { canceled: false, filePath } : { canceled: true };
    };
  }, to);
const step = (name) => console.log('ok  ', name);
const title = (page, text) => page.waitForFunction((t) => document.title.includes(t), text);
const clean = (page) => page.waitForFunction(() => !document.title.startsWith('*'));
const dirty = (page) => page.waitForFunction(() => document.title.startsWith('*'));
const toast = (page, text) => page.getByText(text).first().waitFor();

let { app, page, problems } = await launch(file);
/** The page of the tab with this PDF. */
const tabOf = async (name) => {
  for (let i = 0; i < 100; i++) {
    for (const one of app.windows()) if ((await one.title().catch(() => '')).includes(name)) return one;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.fail(`no tab for ${name}`);
};
await title(page, 'Presupuesto ñ 2026.pdf');
await page.getByText('Presupuesto de prueba, hoja 1').first().waitFor({ state: 'attached' });
if (shots) await page.waitForTimeout(1500), await page.screenshot({ path: `${shots}/editor.png` });
step('a PDF given on the command line opens and renders');

// A whole page, with nothing to scroll; the wheel turns pages, and the rail changes the view.
const view = () =>
  page.evaluate(() => {
    const area = document.querySelector('.workspace');
    return {
      page: Number(document.querySelector('.page-navigation input').value),
      scrolls: area.scrollHeight > area.clientHeight + 1,
      on: [...document.querySelectorAll('.view-btn[aria-pressed="true"]')].map((b) => b.title).join(),
    };
  });
const viewIs = async (expected) => {
  for (let i = 0; i < 50 && JSON.stringify(await view()) !== JSON.stringify(expected); i++) await page.waitForTimeout(100);
  assert.deepEqual(await view(), expected);
};
await viewIs({ page: 1, scrolls: false, on: 'Single page,Fit page' });
await page.mouse.move(700, 450);
for (const [turn, at] of [[100, 2], [100, 3], [100, 3], [-100, 2], [-100, 1], [-100, 1]]) {
  await page.waitForTimeout(250);
  await page.mouse.wheel(0, turn);
  await viewIs({ page: at, scrolls: false, on: 'Single page,Fit page' });
}
const press = (name) => page.locator('.view-controls').getByRole('button', { name, exact: true }).click();
await press('Fit width');
await viewIs({ page: 1, scrolls: true, on: 'Single page,Fit width' });
await press('Two-page');
await viewIs({ page: 1, scrolls: false, on: 'Two-page,Fit width' });
await press('Fit page');
await press('Scrolling');
await viewIs({ page: 1, scrolls: true, on: 'Scrolling,Fit page' });
await press('Single page');
await viewIs({ page: 1, scrolls: false, on: 'Single page,Fit page' });
step('a whole page without scrolling, turned with the wheel, and the view buttons');

const before = fs.readFileSync(file);
await page.keyboard.press('Control+Shift+D');
const confirmDelete = page.locator('dialog[open] button.danger, dialog[open] button.primary');
if (await confirmDelete.count()) await confirmDelete.first().click();
await dirty(page);
assert.ok(before.equals(fs.readFileSync(file)), 'nothing is written before Save');
await page.keyboard.press('Control+S');
await toast(page, 'PDF saved.');
await clean(page);
assert.equal(await pages(file), 2);
assert.deepEqual(fs.readdirSync(work).filter((f) => f.endsWith('.tmp')), []);
step('deleting a page and Ctrl+S writes the same file');

await saveTo(app, null);
await page.keyboard.press('Control+Shift+R');
await dirty(page);
await page.keyboard.press('Control+Shift+S');
await page.waitForTimeout(700);
assert.ok((await page.title()).startsWith('*'), 'a cancelled Save as keeps the changes unsaved');
const second = path.join(work, 'Otra copia.pdf');
await saveTo(app, second);
await page.keyboard.press('Control+Shift+S');
await toast(page, 'Saved as Otra copia.pdf.');
assert.equal(await pages(second), 2);
await title(page, 'Otra copia.pdf');
step('Save as: cancel and save');

// Someone else changes the file: Save must ask first.
fs.writeFileSync(second, before);
fs.utimesSync(second, new Date(Date.now() + 5000), new Date(Date.now() + 5000));
await page.keyboard.press('Control+Shift+R');
await dirty(page);
await page.keyboard.press('Control+S');
await page.getByText('This PDF changed elsewhere').waitFor();
await page.getByRole('button', { name: 'Replace it' }).click();
await toast(page, 'PDF saved.');
assert.equal(await pages(second), 2);
step('a file changed by another program is not overwritten unasked');

// Export to Word through the tools.
const word = path.join(work, 'salida.docx');
await saveTo(app, word);
await page.getByRole('button', { name: /^Export/ }).first().click();
await page.getByText(/Word/).first().click();
const go = page.locator('dialog[open]').getByRole('button', { name: 'Export', exact: true });
await go.click({ timeout: 5000 }).catch(() => {});
await toast(page, /Exported to/);
assert.equal(fs.readFileSync(word).subarray(0, 2).toString(), 'PK');
step('export to Word');

// Closing with changes asks; cancelling keeps the window.
await page.keyboard.press('Control+Shift+R');
await dirty(page);
await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close());
await page.locator('dialog.leave-save-dialog').waitFor();
if (shots) await page.screenshot({ path: `${shots}/close.png` });
await page.getByRole('button', { name: 'Cancel' }).click();
assert.equal(app.windows().length, 1);
await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close());
const gone = app.waitForEvent('close');
await page.getByRole('button', { name: 'Save and leave' }).click();
await gone;
step('closing with unsaved changes asks, saves, and closes');

assert.deepEqual(problems, [], 'no errors in the page');

// Second run, without a file: the start screen, recent files, OCR of a picture, the network.
({ app, page, problems } = await launch());
await page.waitForFunction(() => document.title === 'PDF Kalam');
await page.getByRole('button', { name: 'Presupuesto ñ 2026.pdf', exact: true }).waitFor();
if (shots) await page.screenshot({ path: `${shots}/home.png` });
const text = await page.evaluate(() => document.body.innerText);
assert.equal(text.match(/.*\b(puter|cloud|sign in)\b.*/i)?.[0], undefined, 'no trace of the cloud');
await page.getByRole('button', { name: 'Otra copia.pdf', exact: true }).click();
await title(page, 'Otra copia.pdf');
step('recent files are listed and open');

const blocked = await page.evaluate(() =>
  fetch('https://js.puter.com/v2/').then(() => 'reached', () => 'blocked'),
);
assert.equal(blocked, 'blocked');
const refused = await page.evaluate(() => globalThis.desktop.read('/etc/hostname'));
assert.ok(refused.error, 'the page cannot read files nobody opened');
step('no network, and no access to other files');
problems.length = 0;

// OCR: a page that is only a picture.
const png = await page.evaluate(async () => {
  const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 500 });
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1600, 500);
  g.fillStyle = '#000';
  g.font = '90px sans-serif';
  g.fillText('Hello scanned world', 100, 270);
  return c.toDataURL('image/png').split(',')[1];
});
const scan = path.join(work, 'escaneo.png');
fs.writeFileSync(scan, Buffer.from(png, 'base64'));
await app.evaluate(({ dialog }, filePath) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
}, scan);
await page.keyboard.press('Control+O');
page = await tabOf('escaneo.pdf');
await page.getByRole('button', { name: /Scan & OCR/ }).first().click();
await page.getByText('In this file…').first().click();
await page.locator('dialog[open] button.primary').first().click();
assert.equal(await page.evaluate(() => crossOriginIsolated), true, 'recognition may use several threads');
await page.getByText('Read 3 words on 1 page.').waitFor({ timeout: 60000 });
await page.locator('dialog[open]').getByRole('button', { name: 'Done' }).click();
await page.getByText('scanned', { exact: false }).first().waitFor({ state: 'attached', timeout: 60000 });
step('a picture opens as a PDF and OCR reads it');
const ocr = path.join(work, 'ocr.pdf');
await saveTo(app, ocr);
await page.keyboard.press('Control+S');
await toast(page, 'Saved as ocr.pdf.');
step('a new PDF asks where to go');
assert.deepEqual(problems, [], 'no errors in the page');
const closed = app.waitForEvent('close');
await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close());
await closed;
console.log('All passed. Files in', work);
