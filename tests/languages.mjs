// The language the program starts in, and the Portuguese interface.
// node tests/languages.mjs   (on Linux without a screen: xvfb-run -a node …)
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const require = createRequire(path.join(root, 'package.json'));
const fromApp = createRequire(path.join(root, 'app/package.json'));
const { _electron } = fromApp('@playwright/test');
const { PDFDocument, StandardFonts } = fromApp('pdf-lib');
const { SPANISH, PORTUGUESE, languageFor } = require('./electron/messages.cjs');
const texts = (name) => JSON.parse(fs.readFileSync(path.join(root, 'app/src/i18n', name), 'utf8'));
const portuguese = { ...texts('pt-PT-words.json'), ...texts('pt-PT.json') };
const spanish = { ...texts('es-words.json'), ...texts('es.json') };
const windows = process.platform === 'win32';
const shots = process.env.SHOTS;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-lang-'));
const step = (name) => console.log('ok  ', name);

/* ---------- Which language ---------- */
for (const [preferred, expected] of [
  [['es-ES'], 'es'], [['es-CL', 'es'], 'es'], [['ca-ES', 'es-ES'], 'es'],
  [['pt-PT'], 'pt-PT'], [['pt-BR', 'en-US'], 'pt-PT'],
  [['en-US'], 'en'], [['en-GB', 'es-ES'], 'en'],
  [['fr-FR', 'pt-PT'], 'pt-PT'], [['fr-FR'], 'en'], [[], 'es'],
]) assert.equal(languageFor(preferred), expected, preferred.join());
const slots = (text) => (text.match(/\{\w+\}/g) || []).sort().join();
for (const key of Object.keys(SPANISH)) {
  assert.ok(Object.hasOwn(PORTUGUESE, key), `Portuguese lacks: ${key}`);
  assert.equal(slots(PORTUGUESE[key]), slots(key), key);
}
step('chooses a language for each Windows, and has every message');

/* ---------- The program ---------- */
/** Windows keeps the person's languages in their settings; Linux, in LANGUAGE. */
const systemIn = (tag) => {
  if (windows) execFileSync('powershell', ['-NoProfile', '-Command', `Set-WinUserLanguageList ${tag} -Force`]);
  return { LANGUAGE: tag.replace('-', '_') };
};
// In Windows, Playwright sometimes does not manage to attach to a program that did open.
const attach = async (options, tries = 4) => {
  try {
    return await _electron.launch({ ...options, timeout: 30000 });
  } catch (error) {
    if (tries <= 1) throw error;
    console.log('again:', error.message.split('\n')[0]);
    // The one that did open still has the data folder.
    if (windows && process.env.CI) spawnSync('taskkill', ['/F', '/T', '/IM', 'electron.exe']);
    return attach(options, tries - 1);
  }
};
const launch = async (tag, folder, args = [], extra = {}) => {
  const app = await attach({
    executablePath: require('electron'),
    args: [root, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), ...args],
    env: { ...process.env, ...systemIn(tag), PDF_KALAM_DATA: path.join(work, folder), PDF_KALAM_SPLASH: '0', ...extra },
  });
  const page = app.windows()[0] || (await app.firstWindow());
  page.setDefaultTimeout(15000);
  await page.waitForFunction(() => document.documentElement.lang && document.querySelector('button'));
  return { app, page };
};
const languageOf = (page) => page.evaluate(() => [document.documentElement.lang, navigator.language, (1234.5).toLocaleString()]);
const quit = async (app) => {
  const closed = app.waitForEvent('close');
  // From inside: in Windows, app.process() is the shell that started the program, which outlives it.
  // And at once, for there may be unsaved changes to ask about.
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  await closed;
};
for (const [tag, expected, heading] of [
  ['es-CL', 'es', 'PDF recientes'],
  ['en-US', 'en', 'Recent PDFs'],
  ['pt-PT', 'pt-PT', 'PDF recentes'],
]) {
  const { app, page } = await launch(tag, `sistema-${tag}`);
  const [lang, browser, number] = await languageOf(page);
  assert.equal(lang, expected, tag);
  assert.equal(browser.split('-')[0], expected.split('-')[0], tag);
  await page.getByRole('heading', { name: heading, exact: true }).waitFor();
  console.log(`     Windows in ${tag}: ${lang}, ${browser}, ${number}`);
  assert.ok(!fs.existsSync(path.join(work, `sistema-${tag}`, 'ajustes.json')), 'nothing is written down');
  await quit(app);
}
step('starts in the language of the system');

let { app, page } = await launch('es-ES', 'elegido');
await page.getByRole('button', { name: 'Ajustes' }).first().click();
await page.getByLabel('Idioma').selectOption('pt-PT');
await page.waitForFunction(() => document.documentElement.lang === 'pt-PT');
await quit(app);
({ app, page } = await launch('en-US', 'elegido'));
assert.equal((await languageOf(page))[0], 'pt-PT');
await quit(app);
step('the language chosen in Settings goes before that of the system');

/* ---------- Everything in Portuguese ---------- */
const source = await PDFDocument.create();
const font = await source.embedFont(StandardFonts.Helvetica);
for (let i = 1; i <= 2; i++) source.addPage([595, 842]).drawText(`Contrato ${i}`, { x: 60, y: 760, size: 24, font });
const file = path.join(work, 'contrato.pdf');
fs.writeFileSync(file, await source.save());
({ app, page } = await launch('pt-PT', 'completo', [file]));
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(String(e)));
await page.waitForFunction(() => document.title.includes('contrato.pdf'));
await page.waitForTimeout(800);
const known = new Set(Object.values(portuguese));
/** Texts that are still in English or Spanish, although there is a Portuguese one. */
const foreign = new Set(
  [...Object.keys(portuguese), ...Object.values(spanish)].filter((one) => !known.has(one) && /[a-z]{3}|[A-Z]{4}/.test(one) && !/\{/.test(one)),
);
const leftovers = new Set();
const seen = new Set();
const scan = async () => {
  for (const text of await page.evaluate(() => {
    const out = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) if (!walk.currentNode.parentElement.closest('script,style,#language-select')) out.push(walk.currentNode.data);
    for (const node of document.querySelectorAll('*'))
      for (const name of ['aria-label', 'title', 'placeholder', 'alt']) if (node.getAttribute(name)) out.push(node.getAttribute(name));
    return out.map((one) => one.trim()).filter(Boolean);
  })) {
    seen.add(text);
    if (foreign.has(text) || /\b(the|this|with|and|page|pages|of|to|for|el|los|las|una|página del)\b/i.test(text.replace(/\{\w+\}/g, ''))) leftovers.add(text);
  }
};
/** What does not fit where it is, with the room the Spanish texts were given. */
const cut = new Set();
const measure = async () => {
  for (const one of await page.evaluate(() =>
    [...document.querySelectorAll('button, label, .tool-row *, h1, h2, h3, option')]
      .filter((n) => n.childElementCount === 0 && n.clientWidth > 0 && n.scrollWidth > n.clientWidth + 1)
      .map((n) => n.textContent.trim())
      .filter(Boolean),
  )) cut.add(one);
};
await page.locator('.tools-more').click();
await scan();
await measure();
if (shots) await page.screenshot({ path: `${shots}/pt-editor.png` });
const tools = await page.evaluate(() => [...document.querySelectorAll('.tool-row')].map((row) => row.dataset.tool));
for (const tool of tools) {
  await page.locator(`.tool-row[data-tool="${tool}"]`).click();
  await page.waitForTimeout(300);
  await scan();
  await measure();
  if (shots) await page.screenshot({ path: `${shots}/pt-tool-${tool}.png` });
  const dialog = page.locator('dialog[open]');
  if (await dialog.count()) {
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
  } else if (await page.locator('.tools-back').isVisible()) await page.locator('.tools-back').click();
}
assert.ok(tools.length > 20, 'every tool was opened');
await page.locator('.tools-more').click();
await page.getByRole('button', { name: 'Selecionar', exact: true }).first().click();
for (const name of ['Ficheiro', 'Editar', 'Ver', 'Página']) {
  const menu = page.getByRole('menuitem', { name, exact: true }).or(page.getByRole('button', { name, exact: true }));
  await menu.first().click();
  await page.waitForTimeout(150);
  await scan();
  await measure();
  if (shots) await page.screenshot({ path: `${shots}/pt-menu-${name}.png` });
  await page.keyboard.press('Escape');
}
await page.getByRole('button', { name: 'Definições' }).first().click();
await page.getByLabel('Idioma').waitFor();
await scan();
if (shots) await page.screenshot({ path: `${shots}/pt-ajustes.png` });
await page.getByRole('button', { name: 'Atalhos de teclado' }).click();
await page.waitForTimeout(200);
await scan();
if (shots) await page.screenshot({ path: `${shots}/pt-atalhos.png` });
await page.keyboard.press('Escape');
console.log(`     ${seen.size} texts seen; cut:`, [...cut]);
assert.deepEqual([...leftovers], [], 'no English or Spanish');
assert.deepEqual(problems, [], 'no errors in the page');
await quit(app);
step('every tool, menu and dialog is in Portuguese');

/* ---------- Text recognition in Portuguese ---------- */
({ app, page } = await launch('pt-PT', 'ocr'));
const png = await page.evaluate(() => {
  const c = Object.assign(document.createElement('canvas'), { width: 1800, height: 850 });
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1800, 850);
  g.fillStyle = '#000';
  g.font = '60px sans-serif';
  ['Medição das instalações elétricas', 'Betão armado, lajes e fundações', 'Condições do orçamento: 1.234,56 €', 'Ligação à rede pública de águas'].forEach((line, i) => g.fillText(line, 100, 180 + i * 150));
  return c.toDataURL('image/png').split(',')[1];
});
const scanned = path.join(work, 'digitalização.png');
fs.writeFileSync(scanned, Buffer.from(png, 'base64'));
await quit(app);
({ app, page } = await launch('pt-PT', 'ocr', [scanned]));
await page.getByRole('button', { name: /^Digitalizações e OCR/ }).first().click();
await page.getByText('Neste ficheiro…').first().click();
if (shots) await page.screenshot({ path: `${shots}/pt-ocr.png` });
await page.locator('dialog[open] button.primary').first().click();
await page.getByText(/^Lidas \d+ palavras em 1 página/).first().waitFor({ timeout: 60000 });
await page.locator('dialog[open] button.primary').first().click();
await page.waitForTimeout(500);
const read = await page.evaluate(() => [...document.querySelectorAll('.textLayer, [class*=text-layer]')].map((n) => n.textContent).join(' '));
console.log('     OCR:', read.replace(/\s+/g, ' ').trim());
for (const word of ['Medição', 'instalações', 'elétricas', 'Betão', 'fundações', 'Condições', 'orçamento', '1.234,56', 'Ligação', 'à', 'pública', 'águas'])
  assert.ok(read.includes(word), `OCR reads ${word}`);
await quit(app);
step('OCR reads Portuguese');
console.log('All passed.');
