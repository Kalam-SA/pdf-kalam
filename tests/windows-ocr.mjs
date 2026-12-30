// Text recognition in the packaged app, on an invented budget drawn as a tilted picture.
// PDF_KALAM_EXE=… node tests/windows-ocr.mjs   (without it, the app from its sources)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const { _electron } = createRequire(path.join(root, 'app/package.json'))('@playwright/test');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-ocr-'));
let round = 0;
const shots = process.env.SHOTS;
const exe = process.env.PDF_KALAM_EXE;
// In Windows, Playwright sometimes does not manage to attach to a program that did open.
const open = async (tries) => {
  try {
    return await _electron.launch({
      executablePath: exe || createRequire(path.join(root, 'package.json'))('electron'),
      args: [...(exe ? [] : [root]), ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])],
      env: { ...process.env, PDF_KALAM_LANGUAGE: 'es', PDF_KALAM_DATA: path.join(work, `datos${round++}`) },
      timeout: 30000,
    });
  } catch (error) {
    if (tries <= 1) throw error;
    console.log('again:', error.message.split('\n')[0]);
    return open(tries - 1);
  }
};
const app = await open(4);
const tab = async (match) => {
  for (let i = 0; i < 200; i++) {
    for (const one of app.windows())
      if (one.url().startsWith('app:') && match(await one.title().catch(() => ''))) return one;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.fail('no tab');
};
let page = await tab((title) => title === 'PDF Kalam');
const rows = [
  ['Capítulo 02. Albañilería y señalización'],
  ['02.01', 'Hormigón de limpieza en zanjas', '348,60', '9,47', '3.301,24'],
  ['02.02', 'Tubería de evacuación, según planos', '62,40', '38,12', '2.378,69'],
  ['02.03', 'Acero S275JR en perfiles laminados', '486,75', '3,09', '1.504,06'],
];
const png = await page.evaluate((rows) => {
  const c = Object.assign(document.createElement('canvas'), { width: 2480, height: 1200 });
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 2480, 1200);
  g.rotate(0.02);
  g.font = '46px sans-serif';
  rows.forEach((row, i) => {
    g.fillStyle = i ? '#111' : '#E86725';
    row.forEach((text, k) => g.fillText(text, [120, 330, 1400, 1720, 2020][k], 200 + i * 130));
  });
  return c.toDataURL('image/png').split(',')[1];
}, rows);
const scan = path.join(work, 'presupuesto.png');
fs.writeFileSync(scan, Buffer.from(png, 'base64'));
await app.evaluate(({ dialog }, file) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
}, scan);
await page.keyboard.press('Control+O');
page = await tab((title) => title.includes('presupuesto'));
console.log(
  'several threads:',
  await page.evaluate(() => crossOriginIsolated && navigator.hardwareConcurrency),
);
await page
  .getByRole('button', { name: /^(Scan & OCR|Escaneados y OCR)/ })
  .first()
  .click();
await page
  .getByText(/^(In this file…|En este archivo…)/)
  .first()
  .click();
const start = Date.now();
await page.locator('dialog[open] button.primary').first().click();
const done = page.getByText(/^(Read|Leídas) \d+/);
await done.waitFor({ timeout: 120000 });
console.log(await done.textContent(), `${Date.now() - start} ms`);
if (shots) {
  fs.mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, 'ocr.png') });
}
await page.locator('dialog[open] button.primary').first().click();
await page.waitForTimeout(500);
const read = await page.evaluate(() =>
  [...document.querySelectorAll('.textLayer')].map((n) => n.textContent).join(' '),
);
console.log(read);
for (const text of rows.flat().flatMap((cell) => cell.split(' ')))
  assert.ok(read.includes(text), `reads ${text}`);
console.log('ok   the packaged app reads a tilted budget');
app.process().kill();
process.exit(0);
