// A measurement like Presto's goes to Excel and Word from the program itself, in Spanish.
// node tests/export.mjs [file.pdf outputFolder]   (on Linux without a screen: xvfb-run -a node …)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
const root = path.resolve(import.meta.dirname, '..');
const fromApp = createRequire(path.join(root, 'app/package.json'));
const { _electron } = fromApp('@playwright/test');
const { PDFDocument, StandardFonts } = fromApp('pdf-lib');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-export-'));
let file = process.argv[2];
const out = process.argv[3] || work;
if (!file) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  ['COCINA', 'ALTILLO', 'TERRAZA'].forEach((label, r) => {
    page.drawText(label, { x: 60, y: 700 - r * 20, size: 9, font });
    ['1', '31,20', '2.531,75'].forEach((text, c) =>
      page.drawText(text, { x: 300 + c * 80 - font.widthOfTextAtSize(text, 9), y: 700 - r * 20, size: 9, font }),
    );
  });
  file = path.join(work, 'medicion.pdf');
  fs.writeFileSync(file, await doc.save());
}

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
await page.waitForFunction((name) => document.title.includes(name), path.basename(file));
await page.waitForTimeout(1200);

/** One file of an Office document, which is a zip: read through its directory. */
const part = (zip, name) => {
  for (let at = zip.indexOf('PK\x01\x02', 0, 'latin1'); at >= 0; at = zip.indexOf('PK\x01\x02', at + 4, 'latin1')) {
    if (zip.toString('utf8', at + 46, at + 46 + zip.readUInt16LE(at + 28)) !== name) continue;
    const local = zip.readUInt32LE(at + 42);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + zip.readUInt32LE(at + 20));
    return (zip.readUInt16LE(at + 10) ? inflateRawSync(data) : data).toString('utf8');
  }
  throw new Error(`no ${name}`);
};

const save = async (item, extension) => {
  const filePath = path.join(out, `exportado.${extension}`);
  fs.rmSync(filePath, { force: true });
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, filePath);
  const pane = page.getByRole('complementary', { name: 'Herramientas' });
  if (!(await pane.isVisible())) await page.getByRole('button', { name: 'Herramientas', exact: true }).click();
  const group = pane.getByRole('button', { name: 'Exportar un PDF', exact: true });
  if (await group.isVisible()) await group.click();
  await pane.getByRole('button', { name: item }).click();
  const dialog = page.getByRole('dialog', { name: /^Exportar a/ });
  if (extension === 'xlsx') assert.ok(await dialog.locator('#office-single-sheet').isChecked());
  await dialog.getByRole('button', { name: 'Exportar', exact: true }).click();
  for (let n = 0; n < 150 && !fs.existsSync(filePath); n++) await page.waitForTimeout(200);
  await page.waitForTimeout(500);
  return fs.readFileSync(filePath);
};
assert.match(part(await save(/\.xlsx/, 'xlsx'), 'xl/workbook.xml'), /<sheet name="Documento"/);
console.log('ok   to Excel, on one sheet');
assert.equal((await save(/\.docx/, 'docx')).toString('latin1', 0, 2), 'PK');
console.log('ok   to Word');
assert.equal(await page.getByRole('button', { name: /\.rtf/ }).count(), 0);
assert.deepEqual(problems, []);
await app.close().catch(() => {});
fs.rmSync(work, { recursive: true, force: true });
process.exit(0);
