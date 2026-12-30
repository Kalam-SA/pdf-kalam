// Tabs, recent files, and what a second launch does, in the real desktop app.
// node tests/tabs.mjs   (on Linux without a screen: xvfb-run -a node tests/tabs.mjs)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const fromApp = createRequire(path.join(root, 'app/package.json'));
const { _electron } = fromApp('@playwright/test');
const { PDFDocument } = fromApp('pdf-lib');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-tabs-'));
const shots = process.env.SHOTS;
const step = (name) => console.log('ok  ', name);
const pdf = async (name, folder = work) => {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]).drawText(name, { x: 60, y: 760, size: 24 });
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${name}.pdf`);
  fs.writeFileSync(file, await doc.save());
  return file;
};
const [uno, dos, tres, cuatro] = await Promise.all(['uno', 'dos', 'tres', 'cuatro'].map((n) => pdf(n)));
const damaged = path.join(work, 'roto.pdf');
fs.writeFileSync(damaged, 'no es un PDF');

const electron = createRequire(path.join(root, 'package.json'))('electron');
const args = [process.env.PDF_KALAM_APP || root, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])];
const env = { ...process.env, PDF_KALAM_LANGUAGE: 'es', PDF_KALAM_DATA: path.join(work, 'datos'), PDF_KALAM_SPLASH: '0' };
const problems = [];
const launch = async (...files) => {
  const app = await _electron.launch({ executablePath: electron, args: [...args, ...files], env });
  const watch = (page) => page.on('pageerror', (e) => problems.push(String(e)));
  app.windows().forEach(watch);
  app.on('window', watch);
  return app;
};
/** Starts the program again, as the Explorer does with a file. */
const again = (...files) =>
  new Promise((done) => spawn(electron, [...args, ...files], { env, stdio: 'ignore' }).on('exit', done));
const until = async (what, check) => {
  for (let i = 0; i < 100; i++) {
    if (await check().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`waited for: ${what}`);
};
/** Per window: the titles of its tabs, and the page shown. */
const layout = (app) =>
  app.evaluate(({ BaseWindow }) =>
    BaseWindow.getAllWindows().map((win) => ({
      title: win.getTitle(),
      tabs: win.contentView.children.map((view) => view.webContents.getTitle()),
      shown: win.contentView.children.filter((view) => view.getVisible()).map((view) => view.webContents.getTitle()),
    })),
  );
const showing = (app, name) =>
  until(`${name} on screen`, async () => (await layout(app)).some(({ shown, title }) => shown.length === 1 && shown[0].includes(name) && title.includes(name)));
const pageOf = async (app, name) => {
  for (const page of app.windows()) if ((await page.title()).includes(name)) return page;
  assert.fail(`no page for ${name}`);
};
const tabNames = (page) =>
  page.locator('.tab-strip > :is(.document-tab, .other-tab)').evaluateAll((nodes) =>
    nodes.map((n) => (n.querySelector('.document-name, .other-tab-name span') || n).textContent.trim()),
  );
/** Keys for the program itself, which Playwright's own go past, in the tab being shown. */
const press = (app, keyCode, ...modifiers) =>
  app.evaluate(({ BaseWindow }, { keyCode, modifiers }) => {
    const windows = BaseWindow.getAllWindows();
    const win = windows.find((one) => one.isFocused()) || windows.at(-1);
    const { webContents } = win.contentView.children.find((view) => view.getVisible());
    webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  }, { keyCode, modifiers });
/** Turns the page, once it is there to turn. */
const change = async (page, text) => {
  await page.getByText(text, { exact: true }).last().waitFor({ state: 'attached' });
  await until('a change', async () => {
    if (!(await page.title()).startsWith('*')) await page.keyboard.press('Control+Shift+R');
    await page.waitForTimeout(300);
    return (await page.title()).startsWith('*');
  });
};

let app = await launch(uno, dos);
await showing(app, 'uno');
await until('two tabs', async () => (await layout(app))[0].tabs.filter((t) => /uno|dos/.test(t)).length === 2);
let page = await pageOf(app, 'uno');
await until('the tabs drawn', async () => (await tabNames(page)).join() === 'uno,dos');
assert.ok(await page.getByRole('button', { name: 'Ver más' }).isVisible(), 'the tools are open');
assert.ok(!(await page.evaluate(() => document.activeElement.matches('.skip-link'))));
step('two files on the command line open in two tabs');

await again(tres);
await showing(app, 'tres');
assert.equal((await layout(app)).length, 1);
await again(uno);
await showing(app, 'uno');
assert.equal((await layout(app))[0].tabs.length, 3);
step('a second launch adds a tab, and shows a PDF that is already open');

await page.locator('.other-tab-name', { hasText: 'dos' }).click();
await showing(app, 'dos');
page = await pageOf(app, 'dos');
await press(app, 'Tab', 'control');
await showing(app, 'tres');
await press(app, 'Tab', 'control');
await showing(app, 'uno');
await press(app, 'Tab', 'control', 'shift');
await showing(app, 'tres');
for (const name of ['uno', 'dos', 'tres'])
  assert.ok(await (await pageOf(app, name)).locator('.editor:not(.hide-tools), :not(.hide-tools) > .tools-panel').count(), `tools of ${name}`);
step('clicks and Ctrl+Tab change tabs');

// The File menu's recent files.
page = await pageOf(app, 'tres');
await app.evaluate(({ dialog }, filePaths) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths });
}, [cuatro]);
await page.keyboard.press('Control+O');
await showing(app, 'cuatro');
page = await pageOf(app, 'cuatro');
await page.locator('.document-tab .tab-close').click();
await until('cuatro closed', async () => !(await layout(app))[0].tabs.some((t) => t.includes('cuatro')));
step('Open adds a tab, and its cross closes it');
page = await pageOf(app, (await layout(app))[0].shown[0]);
await page.getByRole('menuitem', { name: 'Archivo', exact: true }).click();
await page.getByRole('menuitem', { name: 'Abrir recientes' }).click();
await page.getByRole('menuitem', { name: /^cuatro\.pdf/ }).waitFor();
if (shots) await page.screenshot({ path: `${shots}/tabs-recientes.png` });
await page.getByRole('menuitem', { name: /^cuatro\.pdf/ }).click();
await showing(app, 'cuatro');
step('File > Open recent opens a PDF in a new tab');

// Unsaved changes are shown, and asked about.
page = await pageOf(app, 'cuatro');
await change(page, 'cuatro');
await page.locator('.other-tab-name', { hasText: 'uno' }).click();
await showing(app, 'uno');
page = await pageOf(app, 'uno');
await page.locator('.other-tab .tab-unsaved').waitFor();
if (shots) await page.screenshot({ path: `${shots}/tabs.png` });
await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close());
await showing(app, 'cuatro');
page = await pageOf(app, 'cuatro');
await page.locator('dialog.leave-save-dialog').waitFor();
await page.getByRole('button', { name: 'Cancelar' }).click();
await page.waitForTimeout(400);
assert.equal((await layout(app))[0].tabs.length, 4, 'nothing closes when one tab stays');
step('closing the window asks in the tab with changes, and cancelling keeps every tab');
await press(app, 'W', 'control');
await page.locator('dialog.leave-save-dialog').waitFor();
await page.getByRole('button', { name: 'Salir sin guardar' }).click().catch(() => {}); // The page goes with it.
await until('one tab less', async () => (await layout(app))[0].tabs.length === 3);
step('Ctrl+W asks too, and closes only its tab');

// A new tab, and combining into it.
page = await pageOf(app, (await layout(app))[0].shown[0]);
await page.getByRole('button', { name: 'Pestaña nueva', exact: true }).click();
await until('the start screen', async () => (await layout(app))[0].shown[0] === 'PDF Kalam');
assert.equal((await layout(app))[0].tabs.length, 4);
page = app.windows().at(-1);
await page.getByRole('heading', { name: 'PDF recientes' }).waitFor();
await again(cuatro);
await showing(app, 'cuatro');
assert.equal((await layout(app))[0].tabs.length, 4, 'the start screen makes way');
step('a new tab has the start screen, and the next PDF uses it');

// A blank PDF asked for from a PDF gets a tab of its own.
await pageOf(app, 'cuatro').then((one) => one.evaluate(() => globalThis.desktop.newTab(true)));
await showing(app, 'Sin título');
await press(app, 'W', 'control');
await until('it closed', async () => (await layout(app))[0].tabs.length === 4);
await again(cuatro);
await showing(app, 'cuatro');
step('a blank PDF opens in a tab of its own');

// Moving a tab with unsaved changes to a window of its own.
page = await pageOf(app, 'cuatro');
await change(page, 'cuatro');
await app.evaluate(({ Menu }) => {
  const build = Menu.buildFromTemplate;
  Menu.buildFromTemplate = (template) => {
    Menu.buildFromTemplate = build;
    return { popup: () => template[1].click() };
  };
});
await page.locator('.document-tab').click({ button: 'right' });
await until('two windows', async () => (await layout(app)).length === 2);
assert.deepEqual((await layout(app)).map(({ tabs }) => tabs.length).sort(), [1, 3]);
assert.ok((await page.title()).startsWith('*'), 'its changes went along');
await until('its tabs drawn', async () => (await tabNames(page)).join() === 'cuatro');
step('a tab moves to a window of its own as it is');

// The last tab goes to the list of PDFs, and from there the window closes.
await press(app, 'W', 'control');
await page.getByRole('button', { name: 'Salir sin guardar' }).click().catch(() => {}); // The page goes with it.
await page.getByRole('heading', { name: 'PDF recientes' }).waitFor();
if (shots) await page.screenshot({ path: `${shots}/tabs-inicio.png` });
await press(app, 'W', 'control');
await until('one window', async () => (await layout(app)).length === 1);
step('the last tab goes to the start screen, and then closes the window');

await again(damaged);
await until('the damaged file explained', async () => {
  page = app.windows().at(-1);
  return page.getByText('Este archivo no es un PDF. Elige un archivo PDF.').isVisible();
});
await page.getByRole('heading', { name: 'PDF recientes' }).waitFor();
if (shots) await page.screenshot({ path: `${shots}/tabs-roto.png` });
assert.equal((await layout(app))[0].tabs.length, 4);
step('a damaged file is explained, over the start screen');
const ended = app.waitForEvent('close');
await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close());
await ended;
step('closing without changes closes every tab at once');
assert.deepEqual(problems, []);
fs.rmSync(work, { recursive: true, force: true });
