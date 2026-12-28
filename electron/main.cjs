const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const certificates = require('./certificates.cjs');
const { Files, describe } = require('./files.cjs');
const { LANGUAGES, getLanguage, setLanguage, t } = require('./messages.cjs');

const APP = 'PDF Kalam';
const DIST = path.join(__dirname, '..', 'app', 'dist');
const ORIGIN = 'app://pdf';

/* ---------- Portable data: a folder beside the program, never the registry or AppData ---------- */
function portableData() {
  if (process.env.PDF_KALAM_DATA) return process.env.PDF_KALAM_DATA;
  if (!app.isPackaged) return null;
  // The single-file program unpacks itself into a temporary folder and says where it came from.
  const home = process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(process.execPath);
  const folder = path.join(home, 'PDF_KALAM-datos');
  try {
    fs.mkdirSync(folder, { recursive: true });
    fs.accessSync(folder, fs.constants.W_OK);
    const probe = path.join(folder, `.probe-${process.pid}`);
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
    return folder;
  } catch {
    return null; // A read-only place (a CD, a locked share): the user's own profile serves.
  }
}
app.setName(APP);
const data = portableData();
if (data) {
  app.setPath('userData', data);
  app.setPath('sessionData', path.join(data, 'navegador'));
}

/* ---------- The language: Spanish unless the person chose another in Settings ---------- */
const settingsFile = path.join(app.getPath('userData'), 'ajustes.json');
const readSettings = () => {
  try {
    return JSON.parse(fs.readFileSync(settingsFile, 'utf8')) || {};
  } catch {
    return {}; // None yet, or unreadable: the defaults serve.
  }
};
const chosenLanguage = process.env.PDF_KALAM_LANGUAGE || readSettings().language;
if (LANGUAGES.includes(chosenLanguage)) setLanguage(chosenLanguage);
// Dates, numbers, and the few words Chromium shows itself.
app.commandLine.appendSwitch('lang', getLanguage() === 'es' ? 'es' : 'en-US');

// Nothing here needs the network, so Chromium's own background requests go nowhere either.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
app.commandLine.appendSwitch('no-proxy-server');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

const files = new Files(path.join(app.getPath('userData'), 'recientes.json'));
let lastFolder = null;
const windows = new Map(); // webContents id → { win, pending, ready, guarded }

/** Files named on the command line: "Open with", or a PDF dropped on the program's icon. */
const filesIn = (argv, folder) =>
  argv
    .slice(app.isPackaged ? 1 : 2)
    .filter((arg) => !arg.startsWith('-') && /\.(pdf|png|jpe?g)$/i.test(arg))
    .map((arg) => path.resolve(folder, arg));

async function handOver(state) {
  if (!state.ready || !state.pending.length) return;
  const paths = state.pending.splice(0);
  try {
    state.win.webContents.send('open-items', await files.grant(paths));
  } catch (error) {
    dialog.showErrorBox(APP, `${path.basename(paths[0])}: ${describe(error).message}`);
  }
}

/* ---------- The screen shown while the program loads ---------- */
let splash = null;
function openSplash() {
  splash = new BrowserWindow({
    width: 520,
    height: 300,
    frame: false,
    resizable: false,
    center: true,
    title: APP,
    backgroundColor: '#ffffff',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  splash.on('closed', () => (splash = null));
  splash.loadFile(path.join(__dirname, 'splash', 'splash.html'), { query: { lang: getLanguage() } });
}
function closeSplash() {
  splash?.destroy();
}

function createWindow(paths = []) {
  const win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 480,
    minHeight: 420,
    title: APP,
    show: false,
    backgroundColor: '#f6f3ef',
    icon: app.isPackaged ? undefined : path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  const { id } = win.webContents;
  const state = { win, pending: paths, ready: false, guarded: false };
  windows.set(id, state);
  // Shown once the page can be used, so it never appears half drawn; in any case before long.
  state.show = () => {
    clearTimeout(late);
    closeSplash();
    if (!win.isDestroyed() && !win.isVisible()) win.show();
  };
  const late = setTimeout(state.show, 20000);
  // The page asks about unsaved changes and then closes the window itself. A page that has
  // crashed cannot, so the window closes at once.
  win.on('close', (event) => {
    if (!state.guarded || win.webContents.isCrashed()) return;
    event.preventDefault();
    win.webContents.send('close-request');
  });
  win.on('closed', () => windows.delete(id));
  win.on('unresponsive', async () => {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: t('PDF Kalam is not responding.'),
      buttons: [t('Wait'), t('Close without saving')],
      cancelId: 0,
    });
    if (response === 1 && !win.isDestroyed()) win.destroy();
  });
  win.webContents.on('render-process-gone', (_event, { reason }) => {
    if (reason === 'clean-exit' || win.isDestroyed()) return;
    dialog.showErrorBox(APP, t('This window stopped working and will be closed.'));
    win.destroy();
  });
  win.loadURL(`${ORIGIN}/index.html`);
  return win;
}

/* ---------- The page's requests ---------- */
/** Answers { value } or { error }, from the app's own page only. */
function answer(channel, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      if (!event.senderFrame?.url.startsWith(`${ORIGIN}/`)) throw new Error('Refused.');
      const win = BrowserWindow.fromWebContents(event.sender);
      return { value: await handler(win, ...args) };
    } catch (error) {
      return { error: describe(error) };
    }
  });
}
answer('open', async (win) => {
  const { filePaths } = await dialog.showOpenDialog(win, {
    defaultPath: lastFolder || undefined,
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'PDF, PNG, JPEG', extensions: ['pdf', 'png', 'jpg', 'jpeg'] },
      { name: 'PDF', extensions: ['pdf'] },
    ],
  });
  if (!filePaths.length) return null;
  lastFolder = path.dirname(filePaths[0]);
  return files.grant(filePaths);
});
answer('read', (_win, file) => files.read(file));
answer('stat', (_win, file) => files.stat(file));
answer('write', (_win, file, bytes) => files.write(file, bytes));
/** `document`: the open PDF now lives there, so it joins the recent files. */
answer('save-as', async (win, name, bytes, document) => {
  const base = path.basename(String(name)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || t('Untitled.pdf');
  const extension = path.extname(base).slice(1).toLowerCase();
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: path.join(lastFolder || app.getPath('documents'), base),
    filters: extension ? [{ name: extension.toUpperCase(), extensions: [extension] }] : [],
  });
  if (canceled || !filePath) return null;
  lastFolder = path.dirname(filePath);
  files.allow(filePath);
  const item = await files.write(filePath, bytes);
  if (document) await files.remember(filePath);
  return item;
});
answer('rename', (_win, file, name) => files.rename(file, name));
answer('trash', async (_win, file) => {
  const full = files.check(file);
  await shell.trashItem(full);
  await files.forget(full);
});
answer('set-language', (_win, chosen) => {
  if (!LANGUAGES.includes(chosen)) throw new Error('Refused.');
  setLanguage(chosen);
  fs.writeFileSync(settingsFile, JSON.stringify({ ...readSettings(), language: chosen }, null, 1));
});
ipcMain.on('language', (event) => {
  event.returnValue = getLanguage();
});
ipcMain.on('can-use-installed', (event) => {
  event.returnValue = certificates.available();
});
answer('certificates', () => certificates.list());
answer('certificate-chain', (_win, thumbprint) => certificates.chain(thumbprint));
answer('certificate-trust', (_win, list, time) => certificates.trust(list, time));
answer('sign-with-certificate', (_win, thumbprint, hash, data) =>
  certificates.sign(thumbprint, hash, data),
);
answer('recent', () => files.recent());
answer('forget', (_win, file) => files.forget(file));
answer(
  'print',
  (win) =>
    new Promise((resolve, reject) => {
      win.webContents.print({ printBackground: true }, (done, reason) => {
        if (done || /cancel/i.test(reason)) resolve();
        else reject(new Error(t('The PDF could not be printed ({0}).', reason)));
      });
    }),
);
ipcMain.handle('dropped', async (_event, paths) => {
  try {
    return await files.grant(paths);
  } catch {
    return []; // The page then reads the dropped files itself.
  }
});
const stateOf = (event) => windows.get(event.sender.id);
ipcMain.on('ready', (event) => {
  const state = stateOf(event);
  if (!state) return;
  state.ready = true;
  state.show();
  handOver(state);
});
ipcMain.on('guards-close', (event) => {
  const state = stateOf(event);
  if (state) state.guarded = true;
});
ipcMain.on('close-window', (event) => stateOf(event)?.win.destroy());

/* ---------- The app's own files, and nothing from the network ---------- */
const POLICY = [
  "default-src 'self'",
  "script-src 'self' blob: 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');
async function serve(request) {
  const url = new URL(request.url);
  const file = path.normalize(path.join(DIST, decodeURIComponent(url.pathname)));
  if (url.host !== 'pdf' || !file.startsWith(DIST + path.sep))
    return new Response('Not found', { status: 404 });
  try {
    const response = await net.fetch(pathToFileURL(file).href);
    const headers = new Headers(response.headers);
    headers.set('Content-Security-Policy', POLICY);
    headers.set('X-Content-Type-Options', 'nosniff');
    if (/\.wasm$/.test(file)) headers.set('Content-Type', 'application/wasm');
    if (/\.m?js$/.test(file)) headers.set('Content-Type', 'text/javascript');
    return new Response(response.body, { status: response.status, headers });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

/** Web links go to the person's own browser; the app's license pages open in a plain window. */
function openLink({ url }) {
  if (/^(https?|mailto|tel):/i.test(url)) shell.openExternal(url).catch(() => {});
  else if (url.startsWith(`${ORIGIN}/`) && url.endsWith('.txt'))
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 820,
        height: 700,
        title: APP,
        webPreferences: { preload: undefined, sandbox: true },
      },
    };
  return { action: 'deny' };
}
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(openLink);
  contents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${ORIGIN}/`)) event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.on('context-menu', (_e, { isEditable, selectionText }) => {
    if (!isEditable && !selectionText.trim()) return;
    Menu.buildFromTemplate([
      ...(isEditable ? [{ role: 'cut', label: t('Cut') }] : []),
      { role: 'copy', label: t('Copy') },
      ...(isEditable ? [{ role: 'paste', label: t('Paste') }] : []),
    ]).popup();
  });
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  // Another launch opens its file in a window of its own, beside the PDFs already open.
  app.on('second-instance', (_event, argv, folder) => createWindow(filesIn(argv, folder)));
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    protocol.handle('app', serve);
    session.defaultSession.setSpellCheckerEnabled(false);
    session.defaultSession.setPermissionRequestHandler((_contents, permission, allow) =>
      allow(['clipboard-sanitized-write', 'fullscreen'].includes(permission)),
    );
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
      (_details, respond) => respond({ cancel: true }),
    );
    if (process.env.PDF_KALAM_SPLASH !== '0') openSplash();
    createWindow(filesIn(process.argv, process.cwd()));
  });
}
