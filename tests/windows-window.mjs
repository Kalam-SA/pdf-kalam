// The window in a real Windows, driven with the system's own mouse, which Playwright's goes past.
// node tests/windows-window.mjs   (see .github/workflows/windows-window.yml)
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import readline from 'node:readline';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const fromApp = createRequire(path.join(root, 'app/package.json'));
const { _electron } = fromApp('@playwright/test');
const { PDFDocument } = fromApp('pdf-lib');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-window-'));
const out = path.join(root, 'screen');
fs.mkdirSync(out, { recursive: true });
const step = (name) => console.log('ok  ', name);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/* The system's mouse and screen, through one PowerShell kept open. */
const shell = spawn('powershell', ['-NoProfile', '-Command', '-'], { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = readline.createInterface({ input: shell.stdout })[Symbol.asyncIterator]();
const ps = async (command) => {
  shell.stdin.write(`${command}; Write-Output '--done'\n`);
  const said = [];
  for (;;) {
    const { value, done } = await lines.next();
    if (done || value === '--done') return said;
    said.push(value);
  }
};
await ps(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing`);
await ps(`Add-Type -Name Mouse -Namespace Win -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, int e); [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'; [Win.Mouse]::SetProcessDPIAware() | Out-Null`);
const move = (x, y) => ps(`[Win.Mouse]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}) | Out-Null`);
const button = (flag) => ps(`[Win.Mouse]::mouse_event(${flag}, 0, 0, 0, 0)`);
const click = async (x, y) => {
  await move(x, y);
  await wait(150);
  await button(2);
  await button(4);
  await wait(900);
};
const picture = (name) =>
  ps(`$s = [System.Windows.Forms.SystemInformation]::VirtualScreen; $b = New-Object System.Drawing.Bitmap $s.Width, $s.Height; $g = [System.Drawing.Graphics]::FromImage($b); $g.CopyFromScreen(0, 0, 0, 0, $b.Size); $b.Save('${path.join(out, `${name}.png`)}'); $g.Dispose(); $b.Dispose()`);

/** The colours of the system's buttons: the bar's grey, and Kalam's orange somewhere on it. */
const colours = async (app, name) => {
  await move(300, 500);
  await wait(500);
  const { content, scale } = await state(app);
  const [x, y, w, h] = [content.x + content.width - 138, content.y + 2, 138, 40].map((n) => Math.round(n * scale));
  const said = await ps(
    `$b = New-Object System.Drawing.Bitmap ${w}, ${h}; $g = [System.Drawing.Graphics]::FromImage($b); $g.CopyFromScreen(${x}, ${y}, 0, 0, $b.Size); $c = @{}; for ($i = 0; $i -lt ${w}; $i++) { for ($j = 0; $j -lt ${h}; $j++) { $k = $b.GetPixel($i, $j).Name; $c[$k] = 1 + $c[$k] } }; $c.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 6 | ForEach-Object { "$($_.Name) $($_.Value)" }`,
  );
  console.log(name, said.join(', '));
  assert.match(said[0], /^ff4a4b4c /, 'grey behind the buttons');
  assert.ok(said.some((one) => one.startsWith('ffe86725 ')), 'orange signs');
};
/** A small picture of the screen, for who only has the log. */
const preview = async (name) => {
  const [text] = await ps(
    `$b = New-Object System.Drawing.Bitmap '${path.join(out, `${name}.png`)}'; $s = New-Object System.Drawing.Bitmap $b, 1024, ([int](1024 * $b.Height / $b.Width)); $m = New-Object System.IO.MemoryStream; $s.Save($m, [System.Drawing.Imaging.ImageFormat]::Jpeg); [Convert]::ToBase64String($m.ToArray())`,
  );
  for (let i = 0; i * 4000 < text.length; i++) console.log(`picture ${name} ${i} ${text.slice(i * 4000, (i + 1) * 4000)}`);
};

const doc = await PDFDocument.create();
for (let i = 1; i <= 3; i++) doc.addPage([595, 842]).drawText(`Hoja ${i}`, { x: 60, y: 760, size: 30 });
const file = path.join(work, 'Memoria de ejemplo.pdf');
fs.writeFileSync(file, await doc.save());

const electron = createRequire(path.join(root, 'package.json'))('electron');
// Playwright sometimes does not manage to attach to a program that did open. That one is
// closed before trying again, for it still has the data folder.
const launch = async (...files) => {
  const options = {
    executablePath: electron,
    args: [root, ...files],
    env: { ...process.env, PDF_KALAM_LANGUAGE: 'es', PDF_KALAM_DATA: path.join(work, 'datos'), PDF_KALAM_SPLASH: '0' },
  };
  for (let tries = 4; ; tries--) {
    try {
      return await _electron.launch({ ...options, timeout: 30000 });
    } catch (error) {
      if (tries <= 1) throw error;
      console.log('again:', error.message.split('\n')[0]);
      if (process.env.CI) spawnSync('taskkill', ['/F', '/T', '/IM', 'electron.exe']);
    }
  }
};
const state = (app) =>
  app.evaluate(({ BaseWindow, screen }) => {
    const [win] = BaseWindow.getAllWindows();
    return {
      maximized: win.isMaximized(),
      minimized: win.isMinimized(),
      bounds: win.getBounds(),
      content: win.getContentBounds(),
      area: screen.getPrimaryDisplay().workArea,
      scale: screen.getPrimaryDisplay().scaleFactor,
    };
  });
/** Where an element is on the screen, in the system's pixels. */
const place = async (app, target) => {
  const box = await target.boundingBox();
  const { content, scale } = await state(app);
  return [(content.x + box.x + box.width / 2) * scale, (content.y + box.y + box.height / 2) * scale];
};

let app = await launch(file);
let page = await app.firstWindow();
await page.waitForFunction(() => document.title.includes('Memoria'));
await wait(3000);
let now = await state(app);
console.log(JSON.stringify(now));
await picture('1-pdf');
assert.ok(now.maximized, 'it starts filling the screen');
await colours(app, 'with a PDF');
await preview('1-pdf');
step('the window starts maximized');

// A menu in the title bar answers to the mouse: that part of the bar does not move the window.
await click(...(await place(app, page.getByRole('menuitem', { name: 'Archivo', exact: true }))));
await picture('2-menu');
await page.getByRole('menuitem', { name: /^Abrir recientes/ }).waitFor({ timeout: 5000 });
await page.keyboard.press('Escape');
step('the menus in the title bar open');

// The + opens a tab with the start screen; with it hidden behind the PDF, the menus still work.
await click(...(await place(app, page.locator('.new-tab'))));
await wait(2500);
await picture('3-inicio');
const home = app.windows().find((one) => one !== page);
await home.getByRole('heading', { name: 'PDF recientes' }).waitFor({ timeout: 5000 });
await click(...(await place(app, home.locator('.other-tab-name', { hasText: 'Memoria' }))));
await click(...(await place(app, page.getByRole('menuitem', { name: 'Archivo', exact: true }))));
await page.getByRole('menuitem', { name: /^Abrir recientes/ }).waitFor({ timeout: 5000 });
await page.keyboard.press('Escape');
step('tabs in the title bar change, and the menus open with another tab behind');

// The system's buttons, over the page: restore, move by the bar, maximize again, minimize.
const buttonAt = async (fromRight) => {
  const { content, scale } = await state(app);
  return [(content.x + content.width - 23 - 46 * fromRight) * scale, (content.y + 20) * scale];
};
await click(...(await buttonAt(1)));
now = await state(app);
await picture('4-restaurada');
await preview('4-restaurada');
assert.ok(!now.maximized, 'the middle button restores it');
const from = now.bounds;
const strip = await page.locator('.tab-strip').boundingBox();
const grip = [(now.content.x + strip.x + strip.width - 40) * now.scale, (now.content.y + 20) * now.scale];
await move(...grip);
await button(2);
for (let i = 1; i <= 10; i++) await move(grip[0] - i * 6, grip[1] + i * 5), await wait(40);
await button(4);
await wait(500);
now = await state(app);
console.log('moved from', JSON.stringify(from), 'to', JSON.stringify(now.bounds));
assert.ok(now.bounds.x < from.x - 20 && now.bounds.y > from.y + 20, 'the bar moves the window');
await click(...(await buttonAt(1)));
assert.ok((await state(app)).maximized, 'and the middle button maximizes it again');
await click(...(await buttonAt(2)));
assert.ok((await state(app)).minimized, 'the first button minimizes it');
await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].restore());
await wait(800);
step('the buttons of the window work, and the bar moves it');

const closed = app.waitForEvent('close', { timeout: 10000 });
await click(...(await buttonAt(0)));
await closed;
step('the last button closes it');

app = await launch();
page = await app.firstWindow();
await page.getByRole('heading', { name: 'PDF recientes' }).waitFor();
await wait(2000);
await picture('5-arranque');
await colours(app, 'light theme');
await preview('5-arranque');
assert.ok((await state(app)).maximized);
await app.evaluate(({ nativeTheme }) => (nativeTheme.themeSource = 'dark'));
await wait(800);
await picture('6-arranque-oscuro');
await colours(app, 'dark theme');
step('without a file it starts on the list of PDFs');
await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
shell.stdin.end();
// Windows holds on to the program's files for a while after it ends. What was tried has passed by
// now, and leaving a temporary folder behind is no failure.
try {
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
} catch (error) {
  console.log('left behind:', error.path);
}
