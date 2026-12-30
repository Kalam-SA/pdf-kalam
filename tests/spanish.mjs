// The Spanish interface, the loading screen, Spanish OCR, and signing with certificates.
// node tests/spanish.mjs   (needs openssl; on Linux without a screen: xvfb-run -a node …)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const fromApp = createRequire(path.join(root, 'app/package.json'));
const { _electron } = fromApp('@playwright/test');
const { PDFDocument, StandardFonts } = fromApp('pdf-lib');
const texts = (name) => JSON.parse(fs.readFileSync(path.join(root, 'app/src/i18n', name), 'utf8'));
const catalogue = { ...texts('es-words.json'), ...texts('es.json') };

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-es-'));
const shots = process.env.SHOTS;
const step = (name) => console.log('ok  ', name);
// LANGUAGE is where Linux keeps the person's languages.
const env = { ...process.env, LANGUAGE: 'es_ES', PDF_KALAM_DATA: path.join(work, 'datos') };

/* A made-up authority and signer, in the two encodings .p12 files come in. */
const ssl = (...args) => execFileSync('openssl', args, { cwd: work, stdio: 'pipe' });
fs.writeFileSync(path.join(work, 'ext.cnf'), 'keyUsage=critical,digitalSignature,nonRepudiation\nextendedKeyUsage=emailProtection,clientAuth\n');
ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.crt', '-days', '30', '-subj', '/C=ES/O=Autoridad de prueba/CN=AC de prueba');
ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'f.key', '-out', 'f.csr', '-utf8', '-subj', '/C=ES/O=Empresa de prueba/CN=PERSONA FICTICIA MUÑOZ - 00000000T');
ssl('x509', '-req', '-in', 'f.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '30', '-extfile', 'ext.cnf', '-out', 'f.crt');
const p12 = (out, ...more) =>
  ssl('pkcs12', '-export', '-inkey', 'f.key', '-in', 'f.crt', '-certfile', 'ca.crt', '-out', out, '-passout', 'pass:clave-ñ-1', ...more);
p12('moderno.p12');
p12('antiguo.pfx', '-legacy');

const source = await PDFDocument.create();
const font = await source.embedFont(StandardFonts.Helvetica);
const logo = await source.embedPng(fs.readFileSync(path.join(root, 'app/public/favicon-48x48.png')));
for (let i = 1; i <= 2; i++)
  source.addPage([595, 842]).drawText(`Contrato de prueba, hoja ${i}`, { x: 60, y: 760, size: 24, font });
source.getPage(0).drawImage(logo, { x: 440, y: 740, width: 60, height: 60 });
const file = path.join(work, 'contrato.pdf');
fs.writeFileSync(file, await source.save());

const launch = async (args, extra = {}) => {
  const app = await _electron.launch({
    executablePath: process.env.PDF_KALAM_EXE || createRequire(path.join(root, 'package.json'))('electron'),
    args: [process.env.PDF_KALAM_APP || root, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), ...args],
    env: { ...env, ...extra },
  });
  return app;
};
const isSplash = (page) => page.url().includes('splash.html');
const mainPage = async (app) => {
  const known = app.windows().find((w) => w.url().startsWith('app:'));
  return known || app.waitForEvent('window', (w) => !isSplash(w));
};
const saveTo = (app, to) =>
  app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, to);

/** Texts on screen that the catalogue translates but still read in English. */
const english = new Set(Object.entries(catalogue).filter(([en, es]) => en !== es && !Object.values(catalogue).includes(en) && /[a-z]{3}|[A-Z]{4}/.test(en) && !/\{/.test(en)).map(([en]) => en));
const leftovers = new Set();
const seen = new Set();
async function scan(page) {
  const texts = await page.evaluate(() => {
    const out = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) if (!walk.currentNode.parentElement.closest('script,style')) out.push(walk.currentNode.data);
    for (const node of document.querySelectorAll('*'))
      for (const name of ['aria-label', 'title', 'placeholder', 'alt'])
        if (node.getAttribute(name)) out.push(node.getAttribute(name));
    return out.map((one) => one.trim()).filter(Boolean);
  });
  for (const text of texts) {
    seen.add(text);
    if (english.has(text) || /\b(the|this|with|and|page|pages|of|to|for|e\.g)\b/i.test(text.replace(/\{\w+\}/g, ''))) leftovers.add(text);
  }
}

let app = await launch([file]);
const windows = [];
app.windows().forEach((one) => windows.push(one));
app.on('window', (one) => windows.push(one));
let page = await mainPage(app);
/** The page of the tab with this PDF. */
const tabOf = async (name) => {
  for (let i = 0; i < 100; i++) {
    for (const one of app.windows()) if ((await one.title().catch(() => '')).includes(name)) return one;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.fail(`no tab for ${name}`);
};

page.setDefaultTimeout(8000);
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(String(e)));
await page.waitForFunction(() => document.title.includes('contrato.pdf'));
await page.getByText('Contrato de prueba, hoja 1').first().waitFor({ state: 'attached' });
await page.waitForTimeout(800);
const visible = await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().map((w) => w.isVisible()));
assert.equal(visible.length, 1, 'the loading screen is gone');
assert.ok(visible[0], 'the main window is shown');
assert.equal(await page.evaluate(() => document.documentElement.lang), 'es');
assert.ok(windows.some(isSplash), 'a loading screen came first');
step('a loading screen, and then the app in Spanish');

// The tools and their dialogs, whose options and presets are put together from single words.
await page.locator('.tools-more').click();
const tools = await page.evaluate(() => [...document.querySelectorAll('.tool-row')].map((row) => row.dataset.tool));
for (const tool of tools) {
  await page.locator(`.tool-row[data-tool="${tool}"]`).click();
  await page.waitForTimeout(300);
  await scan(page);
  const dialog = page.locator('dialog[open]');
  if (await dialog.count()) {
    if (tool === 'stamp') await dialog.getByText('FIRMAR AQUÍ').waitFor();
    if (tool === 'watermark') assert.equal(await dialog.locator('#watermark-text').inputValue(), 'CONFIDENCIAL');
    if (tool === 'page-numbers') await dialog.locator('option', { hasText: 'Página 1 de 2' }).waitFor({ state: 'attached' });
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
  } else if (await page.locator('.tools-back').isVisible()) await page.locator('.tools-back').click();
}
assert.ok(tools.length > 20, 'every tool was opened');
for (const text of ['Pequeño', 'Abajo en el centro', 'Adelantar la página', 'BORRADOR']) assert.ok(seen.has(text), text);
assert.deepEqual([...leftovers], [], 'no English in the tools');
await page.locator('.tools-more').click();
await page.getByRole('button', { name: 'Seleccionar', exact: true }).first().click();
step('every tool and its dialog are in Spanish');
await scan(page);
if (shots) await page.screenshot({ path: `${shots}/es-editor.png` });

// Every menu, and every group of tools.
for (const name of ['Archivo', 'Edición', 'Ver', 'Página']) {
  const menu = page.getByRole('menuitem', { name, exact: true }).or(page.getByRole('button', { name, exact: true }));
  await menu.first().click();
  await page.waitForTimeout(150);
  await scan(page);
  if (shots && name === 'Archivo') await page.screenshot({ path: `${shots}/es-menu.png` });
  await page.keyboard.press('Escape');
}
await page.getByRole('button', { name: 'Ver más' }).click();
for (const name of ['Editar un PDF', 'Exportar un PDF', 'Añadir comentarios', 'Preparar un formulario', 'Usar un certificado', 'Proteger un PDF', 'Censurar un PDF', 'Organizar páginas', 'Escaneados y OCR', 'Medir']) {
  const tool = page.getByRole('button', { name: new RegExp(`^${name}`) }).first();
  if (!(await tool.count())) { console.log('    not found:', name); continue; }
  await tool.scrollIntoViewIfNeeded();
  await tool.click();
  await page.waitForTimeout(250);
  await scan(page);
  await page.getByRole('button', { name: 'Volver a todas las herramientas' }).first().click({ timeout: 2000 });
}
console.log(`     ${seen.size} texts seen; in English:`, [...leftovers]);

/* ---------- An image, whose fields were once looked up by their English names ---------- */
await page.locator('.image-target').first().click({ force: true });
await page.locator('.image-edit-panel [data-control=width]').waitFor();
assert.equal(await page.locator('.image-edit-panel [data-control=width]').inputValue(), '60');
await scan(page);
await page.keyboard.press('Shift+ArrowRight');
await page.waitForFunction(() => document.title.startsWith('*'));
await page.keyboard.press('Control+S');
await page.getByText('PDF guardado.').first().waitFor();
step('an image moves and is saved');

/* ---------- Certificates ---------- */
async function sign(certificate, output, password = 'clave-ñ-1') {
  const certificates = page.getByRole('button', { name: /^Usar un certificado/ });
  if (await certificates.count()) await certificates.first().click();
  await page.getByRole('button', { name: /^Firmar digitalmente/ }).first().click();
  const box = await page.locator('.page-surface, .page, canvas').first().boundingBox();
  const at = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.45 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 260, at.y + 80, { steps: 6 });
  await page.mouse.up();
  await page.getByText('Elige un certificado digital').first().waitFor();
  if (await page.getByLabel('Usar un archivo de certificado (.pfx o .p12)').count())
    await page.getByLabel('Usar un archivo de certificado (.pfx o .p12)').check();
  await page.locator('dialog[open] input[type=file]').setInputFiles(path.join(work, certificate));
  await page.getByLabel('Contraseña', { exact: true }).fill('otra');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByText('La contraseña de este certificado no es correcta.').waitFor();
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  if (shots) await page.screenshot({ path: `${shots}/es-certificado.png` });
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByLabel('Motivo (opcional)').fill('Aprobación del presupuesto');
  await page.getByLabel('Lugar (opcional)').fill('Madrid');
  await scan(page);
  await page.locator('dialog[open]').getByRole('button', { name: 'Firmar', exact: true }).click();
  await page.getByText('Firmado. Guarda el PDF para conservar la firma.').first().waitFor();
  await saveTo(app, output);
  await page.keyboard.press('Control+Shift+S');
  await page.waitForFunction((name) => document.title === name || document.title.startsWith(name), path.basename(output));
}
const signedModern = path.join(work, 'firmado-moderno.pdf');
await sign('moderno.p12', signedModern);
await page.waitForTimeout(500);
if (shots) await page.screenshot({ path: `${shots}/es-firmado.png` });
step('signs with a modern .p12 (AES)');
const signedLegacy = path.join(work, 'firmado-dos-veces.pdf');
await sign('antiguo.pfx', signedLegacy);
step('signs again with an old .pfx (3DES/RC2)');
assert.deepEqual(problems, [], 'no errors in the page');
if (shots) for (const f of [signedModern, signedLegacy]) fs.copyFileSync(f, path.join(shots, path.basename(f)));
if (shots) fs.copyFileSync(path.join(work, 'ca.crt'), path.join(shots, 'ca.crt'));

/* ---------- The language ---------- */
await page.keyboard.press('Escape');
await page.getByRole('button', { name: 'Ajustes' }).first().click();
await page.getByLabel('Idioma').waitFor();
await scan(page);
if (shots) await page.screenshot({ path: `${shots}/es-ajustes.png` });
await page.getByLabel('Idioma').selectOption('en');
await page.waitForFunction(() => document.documentElement.lang === 'en');
await page.getByRole('button', { name: 'Settings' }).first().waitFor();
step('Settings changes the language');
await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close());
await app.waitForEvent('close').catch(() => {});
app = await launch([], { PDF_KALAM_SPLASH: '0' });
page = await mainPage(app);
await page.getByRole('heading', { name: 'Recent PDFs' }).waitFor();
step('the language is remembered');
await page.evaluate(() => globalThis.desktop.setLanguage('es'));
await page.reload();
await page.waitForFunction(() => document.documentElement.lang === 'es');

/* ---------- Spanish OCR ---------- */
const png = await page.evaluate(() => {
  const c = Object.assign(document.createElement('canvas'), { width: 1800, height: 700 });
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1800, 700);
  g.fillStyle = '#000';
  g.font = '60px sans-serif';
  ['Medición de la instalación eléctrica', 'Año 2026, señalización y albañilería', 'Precio según presupuesto: 1.234,56 €'].forEach((line, i) => g.fillText(line, 100, 180 + i * 150));
  return c.toDataURL('image/png').split(',')[1];
});
const scanned = path.join(work, 'escaneo.png');
fs.writeFileSync(scanned, Buffer.from(png, 'base64'));
await app.evaluate(({ dialog }, filePath) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
}, scanned);
await page.keyboard.press('Control+O');
page = await tabOf('escaneo.pdf');
await page.getByRole('button', { name: /^Escaneados y OCR/ }).first().click();
await page.getByText('En este archivo…').first().click();
await scan(page);
await page.locator('dialog[open] button.primary').first().click();
await page.getByText(/^Leídas \d+ palabras en 1 página/).first().waitFor({ timeout: 60000 });
await scan(page);
if (shots) await page.screenshot({ path: `${shots}/ocr-terminado.png` });
await page.locator('dialog[open] button.primary').first().click();
await page.waitForTimeout(500);
const read = await page.evaluate(() => [...document.querySelectorAll('.textLayer, [class*=text-layer]')].map((n) => n.textContent).join(' '));
const recognized = path.join(work, 'reconocido.pdf');
await saveTo(app, recognized);
await page.keyboard.press('Control+S');
await page.waitForFunction(() => document.title.startsWith('reconocido'));
console.log('     OCR:', read.replace(/\s+/g, ' ').trim().slice(0, 200));
for (const word of ['Medición', 'instalación', 'eléctrica', 'Año', 'señalización', 'albañilería', 'según', '1.234,56'])
  assert.ok(read.includes(word), `OCR reads ${word}`);
step('OCR reads accents and ñ');
console.log('     in English:', [...leftovers]);
app.process().kill();
console.log('All passed. Files in', work);
