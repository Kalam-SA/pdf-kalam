// Editing text keeps its font, and any installed font can be chosen.
// node tests/fonts.mjs   (on Linux without a screen: xvfb-run -a node …)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const fromApp = createRequire(path.join(root, 'app/package.json'));
const { _electron } = fromApp('@playwright/test');
const { PDFDocument, PDFName, PDFOperator, PDFNumber, PDFHexString } = fromApp('pdf-lib');
const fontkit = fromApp('@pdf-lib/fontkit');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-fonts-'));
const shots = process.env.SHOTS;
const step = (name) => console.log('ok  ', name);
const windows = process.platform === 'win32';
// A font of the system with serifs, so that it is not mistaken for Noto Sans.
const own = windows
  ? { family: 'Georgia', bold: 'Georgia-Bold', name: 'Georgia', file: 'C:\\Windows\\Fonts\\georgia.ttf' }
  : { family: 'Liberation Serif', bold: 'LiberationSerif-Bold', name: 'LiberationSerif', file: execFileSync('fc-match', ['-f', '%{file}', 'Liberation Serif']).toString() };
const other = windows ? { family: 'Verdana', name: 'Verdana' } : { family: 'DejaVu Sans Mono', name: 'DejaVuSansMono' };

const source = await PDFDocument.create();
source.registerFontkit(fontkit);
const make = (customName) => source.embedFont(fs.readFileSync(own.file), { subset: true, customName });
const named = await make(`ABCDEF+${own.name}`),
  gone = await make('ABCDEF+FuenteAusente');
const page1 = source.addPage([595, 842]);
page1.drawText('casa', { x: 60, y: 760, size: 24, font: named });
page1.drawText('mesa', { x: 60, y: 700, size: 24, font: named });
page1.drawText('silla', { x: 60, y: 640, size: 24, font: named });
page1.drawText('puerta', { x: 60, y: 580, size: 24, font: gone });
// “Microsoft Print to PDF” gives the font no name, and leaves the whole font file inside.
const nameless = await source.embedFont(fs.readFileSync(own.file), { customName: 'CIDFont+F1' });
page1.drawText('techo', { x: 60, y: 520, size: 24, font: nameless });
// Spaces drawn with a code that the font has no glyph for, as some Word files have them.
const { context } = source;
const boxes = context.obj({
  Type: 'Font', Subtype: 'Type0', BaseFont: 'BCDEFG+Huecos', Encoding: 'Identity-H',
  ToUnicode: context.register(context.stream('/CMapName /X def begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfchar <0000> <0020> endbfchar endcmap')),
  DescendantFonts: [context.obj({
    Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'BCDEFG+Huecos', CIDToGIDMap: 'Identity', DW: 250,
    CIDSystemInfo: { Registry: PDFHexString.fromText('Adobe'), Ordering: PDFHexString.fromText('Identity'), Supplement: 0 },
    FontDescriptor: context.register(context.obj({
      Type: 'FontDescriptor', FontName: 'BCDEFG+Huecos', Flags: 4, FontBBox: [0, -200, 1000, 900], ItalicAngle: 0,
      Ascent: 900, Descent: -200, CapHeight: 700, StemV: 80,
      FontFile2: context.register(context.flateStream(fs.readFileSync(own.file))),
    })),
  })],
});
page1.node.setFontDictionary(PDFName.of('Huecos'), context.register(boxes));
let x = 60;
for (const [i, word] of 'Sala con dos huecos'.split(' ').entries()) {
  if (i) {
    const op = (name, ...args) => PDFOperator.of(name, args);
    page1.pushOperators(
      op('BT'),
      op('Tf', PDFName.of('Huecos'), PDFNumber.of(24)),
      op('Td', PDFNumber.of(x), PDFNumber.of(460)),
      op('Tj', PDFHexString.of('0000')),
      op('ET'),
    );
    x += 6;
  }
  page1.drawText(word, { x, y: 460, size: 24, font: named });
  x += named.widthOfTextAtSize(word, 24);
}
const lineWidth = x - 60;
const file = path.join(work, 'fuentes.pdf');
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
await page.waitForFunction(() => document.title.includes('fuentes.pdf'));
await page.waitForTimeout(1200);

const select = page.locator('.text-edit-actions .text-font-select');
const input = page.locator('.page-text-input');
const open = async (text) => {
  await page.locator(`.text-target[aria-label*="${text}"]`).first().dblclick({ force: true });
  await input.waitFor();
};
const shownIn = () =>
  input.evaluate((node) => getComputedStyle(node.querySelector('[data-part]') || node).fontFamily);
const finish = async () => {
  await input.focus();
  await page.keyboard.press('Control+Enter');
  await input.waitFor({ state: 'detached' });
  await page.waitForTimeout(400);
};
const type = async (text) => {
  await page.keyboard.press('Control+A');
  await page.keyboard.type(text);
  await page.waitForTimeout(500);
};

await open('casa');
assert.equal(await select.locator('option').first().textContent(), own.family);
assert.ok((await select.locator('option').count()) > 3, 'the installed fonts are listed');
await type('Lo cambiamos: año');
assert.match(await shownIn(), new RegExp(`Installed ${own.name}\\b`));
assert.ok(await page.locator('.text-font-note').isHidden());
if (shots) await page.screenshot({ path: `${shots}/fuente-propia.png` });
await finish();
step('letters the PDF lacks are written in the same font');

await open('mesa');
await select.selectOption(other.family);
await page.waitForTimeout(500);
assert.match(await shownIn(), new RegExp(`Installed ${other.name}\\b`));
if (shots) await page.screenshot({ path: `${shots}/fuente-elegida.png` });
await finish();
step('another installed font is chosen');

// The same choice is in the bar, beside the size.
const bar = page.locator('.tool-options .text-font-select');
await open('mesa');
assert.equal(await bar.locator('option').first().textContent(), other.family);
await bar.selectOption(own.family);
await page.waitForTimeout(500);
assert.equal(await select.inputValue(), own.family);
assert.match(await shownIn(), new RegExp(`Installed ${own.name}\\b`));
if (shots) await page.screenshot({ path: `${shots}/fuente-barra.png` });
await page.keyboard.press('Escape');
step('the font is chosen from the bar too');

await open('silla');
await page.locator('.style-toggle').first().click();
await page.waitForTimeout(500);
assert.match(await shownIn(), new RegExp(`Installed ${own.bold}`));
await finish();
step('bold stays in the same font');

await open('techo');
assert.equal(await select.locator('option').first().textContent(), own.family);
await type('Tejado ñ');
assert.match(await shownIn(), new RegExp(`Installed ${own.name}\\b`));
await finish();
step('a font without a name in the PDF is recognised');

await open('Sala');
await page.waitForTimeout(500);
if (shots) await page.screenshot({ path: `${shots}/huecos.png` });
const drawn = await input.evaluate((node) => {
  const range = document.createRange();
  range.selectNodeContents(node);
  const { width } = range.getBoundingClientRect();
  return { width: width / parseFloat(getComputedStyle(node).fontSize), family: node.querySelectorAll('[data-part]')[1].style.fontFamily };
});
assert.match(drawn.family, /^"Blank Spaces"/);
assert.ok(Math.abs(drawn.width - lineWidth / 24) < 0.15, `${drawn.width} for ${lineWidth / 24}`);
await page.keyboard.press('Escape');
step('spaces without a glyph are blank and keep their width');

await open('puerta');
await type('Puerta ñ');
assert.ok(await page.locator('.text-font-note').isVisible());
if (shots) await page.screenshot({ path: `${shots}/fuente-ausente.png` });
await finish();
step('it says when the font is not installed');

// An edited text opens again under the name of its font.
await open('Lo cambiamos: año');
assert.equal(await select.locator('option').first().textContent(), own.family);
await page.keyboard.press('Escape');
await page.keyboard.press('Control+S');
await page.waitForFunction(() => !document.title.startsWith('*'));
await page.waitForTimeout(500);
const saved = await PDFDocument.load(fs.readFileSync(file));
const fonts = saved.getPage(0).node.Resources().lookup(PDFName.of('Font'));
const names = fonts.keys().map((key) => fonts.lookup(key).lookup(PDFName.of('BaseFont')).decodeText());
for (const name of [own.name, own.bold, other.name, 'NotoSans-Regular'])
  assert.ok(names.some((one) => one.replace(/^[A-Z]{6}\+/, '').startsWith(name)), `${name} in ${names}`);
step(`saved with ${names.length} fonts: ${names.join(', ')}`);
if (process.env.KEEP) fs.copyFileSync(file, process.env.KEEP);
assert.deepEqual(problems, []);
await app.close().catch(() => {});
fs.rmSync(work, { recursive: true, force: true });
process.exit(0);
