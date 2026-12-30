const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const certificates = require('./certificates.cjs');
const person = require('./person.cjs');
const printing = require('./printing.cjs');
const signin = require('./signin.cjs');
const { Files, describe } = require('./files.cjs');
const { Tabs } = require('./tabs.cjs');
const { LANGUAGES, getLanguage, languageFor, setLanguage, t } = require('./messages.cjs');

const APP = 'PDF Kalam';
const DIST = path.join(__dirname, '..', 'app', 'dist');
const ORIGIN = 'app://pdf';

/* ---------- Portable data: a folder beside the program, never the registry or AppData ---------- */
function portableData() {
  if (process.env.PDF_KALAM_DATA) return process.env.PDF_KALAM_DATA;
  if (!app.isPackaged) return null;
  // Installed for everybody (scripts/msi.mjs adds this file): each person has their own data.
  if (fs.existsSync(path.join(process.resourcesPath, 'instalado'))) return null;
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

/* ---------- The language: that of Windows unless the person chose another in Settings ---------- */
const settingsFile = path.join(app.getPath('userData'), 'ajustes.json');
const readSettings = () => {
  try {
    return JSON.parse(fs.readFileSync(settingsFile, 'utf8')) || {};
  } catch {
    return {}; // None yet, or unreadable: the defaults serve.
  }
};
const chosenLanguage = process.env.PDF_KALAM_LANGUAGE || readSettings().language;
setLanguage(
  LANGUAGES.includes(chosenLanguage)
    ? chosenLanguage
    : languageFor(app.getPreferredSystemLanguages()),
);
// Dates, numbers, and the few words Chromium shows itself.
app.commandLine.appendSwitch('lang', getLanguage() === 'en' ? 'en-US' : getLanguage());

// Nothing here needs the network, so Chromium's own background requests go nowhere either. A company's
// copy asks Microsoft for the person's account, and only that server has an address.
app.commandLine.appendSwitch(
  'host-resolver-rules',
  `MAP * ~NOTFOUND${signin.host ? `, EXCLUDE ${signin.host}` : ''}`,
);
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
/** Files named on the command line: "Open with", or a PDF dropped on the program's icon. */
const filesIn = (argv, folder) =>
  argv
    .slice(app.isPackaged ? 1 : 2)
    .filter((arg) => !arg.startsWith('-') && /\.(pdf|png|jpe?g)$/i.test(arg))
    .map((arg) => path.resolve(folder, arg));

/* ---------- The screen shown while the program loads ---------- */
let splash = null;
function openSplash() {
  splash = new BrowserWindow({
    width: 360,
    height: 316,
    frame: false,
    resizable: false,
    center: true,
    title: APP,
    // The page draws the rounded corners, so they are the same in Windows 10 and 11.
    transparent: true,
    roundedCorners: false,
    hasShadow: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  splash.on('closed', () => (splash = null));
  splash.loadFile(path.join(__dirname, 'splash', 'splash.html'), { query: { lang: getLanguage() } });
}
function closeSplash() {
  splash?.destroy();
}

const tabs = new Tabs({
  name: APP,
  files,
  load: (contents) => contents.loadURL(`${ORIGIN}/index.html`),
  shown: closeSplash,
});
const sendRecent = async () => tabs.broadcast('recent', await files.recent());
files.onRecent = () => sendRecent().catch(() => {});

/* ---------- The page's requests ---------- */
/** Answers { value } or { error }, from the app's own page only. */
function answer(channel, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      if (!event.senderFrame?.url.startsWith(`${ORIGIN}/`)) throw new Error('Refused.');
      const tab = tabs.of(event.sender);
      return { value: await handler(tab.window.win, ...args, tab) };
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
answer('set-language', (_win, chosen, tab) => {
  if (!LANGUAGES.includes(chosen)) throw new Error('Refused.');
  setLanguage(chosen);
  fs.writeFileSync(settingsFile, JSON.stringify({ ...readSettings(), language: chosen }, null, 1));
  tabs.reload(tab);
});
ipcMain.on('account', (event) => {
  event.returnValue = person.account();
});
answer('person', () => person.fullName());
answer('signed-in', () => signin.account());
answer('sign-out', () => signin.signOut());
ipcMain.on('language', (event) => {
  event.returnValue = getLanguage();
});
ipcMain.on('can-use-installed', (event) => {
  event.returnValue = certificates.available();
});
answer('certificates', () => certificates.list());
answer('certificate-chain', (_win, thumbprint) => certificates.chain(thumbprint));
answer('certificate-trust', (_win, list, time) => certificates.trust(list, time));
/* Asking whether a certificate has been revoked uses the network, as the sign-in of a company does. */
const checksRevocation = () => readSettings().checkRevocation !== false;
answer('certificate-revocation', (_win, list, time) =>
  checksRevocation() ? certificates.revocation(list, time) : { off: true },
);
answer('checks-revocation', () => checksRevocation());
answer('set-checks-revocation', (_win, on) => {
  fs.writeFileSync(settingsFile, JSON.stringify({ ...readSettings(), checkRevocation: on === true }, null, 1));
});
answer('sign-with-certificate', (_win, thumbprint, hash, data) =>
  certificates.sign(thumbprint, hash, data),
);
answer('recent', () => files.recent());
answer('forget', (_win, file) => files.forget(file));
answer('forget-all', () => files.forgetAll());

/* The tabs. */
answer('open-tabs', async (_win, paths, tab) => {
  await files.stat(paths[0]); // One that is gone is for the page to explain.
  for (const file of paths) files.check(file);
  tabs.open(paths, tab.window);
});
answer('open-document', (_win, { name, bytes, unsaved }, tab) => {
  tabs.createTab(tab.window, { document: { name: String(name), bytes, unsaved: Boolean(unsaved) } });
});
const onTab = (channel, handler) =>
  ipcMain.on(channel, (event, ...args) => {
    const tab = tabs.of(event.sender);
    if (tab) handler(tab, ...args);
  });
/** One of the tabs of the page's own window. */
const sibling = (tab, id) => tab.window.tabs.find((one) => one.id === id);
const onSibling = (channel, handler) =>
  onTab(channel, (tab, id) => {
    const other = sibling(tab, id);
    if (other) handler(other);
  });
onTab('tab-state', (tab, info) => tabs.update(tab, info));
onTab('tab-settled', (tab, done) => tabs.settled(tab, Boolean(done)));
onTab('tab-new', (tab, blank) => tabs.createTab(tab.window, blank ? { blank: true } : null));
onTab('tab-show', (tab) => tabs.activate(tab));
onSibling('tab-activate', (tab) => tabs.activate(tab));
onSibling('tab-close', (tab) => tabs.requestClose(tab));
onSibling('tab-menu', (tab) => tabs.menu(tab));
ipcMain.on('can-use-printers', (event) => {
  event.returnValue = printing.available();
});
answer('printers', () => printing.list());
answer('printer', (_win, name, devmode) => printing.describe(name, devmode));
answer('printer-properties', (win, name, devmode, current) =>
  printing.properties(win, name, devmode, current),
);
answer('print-job', (_win, job, bytes, tab) => printing.print(tab, job, bytes));
onTab('print-cancel', (tab) => printing.cancel(tab));
/* The system's own print window, when there is no printing program. */
answer(
  'print',
  (_win, tab) =>
    new Promise((resolve, reject) => {
      tab.view.webContents.print({ printBackground: true }, (done, reason) => {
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
onTab('ready', (tab) => {
  tabs.ready(tab);
  sendRecent().catch(() => {});
});
onTab('guards-close', (tab) => (tab.guarded = true));
onTab('close-window', (tab) => tabs.allow(tab));
onTab('close-refused', (tab) => tabs.refuse(tab));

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
    // A page isolated from others may use several threads, which text recognition does.
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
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
  // Another launch opens its files in tabs of the window already open; if the person has yet to sign
  // in, they wait with the first ones.
  const waiting = [];
  let allowed = false;
  app.on('second-instance', (_event, argv, folder) => {
    if (allowed) tabs.launch(filesIn(argv, folder));
    else waiting.push(...filesIn(argv, folder));
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    protocol.handle('app', serve);
    session.defaultSession.setSpellCheckerEnabled(false);
    session.defaultSession.setPermissionRequestHandler((_contents, permission, allow) =>
      allow(['clipboard-sanitized-write', 'fullscreen', 'local-fonts'].includes(permission)),
    );
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
      (_details, respond) => respond({ cancel: true }),
    );
    if (process.env.PDF_KALAM_SPLASH !== '0') openSplash();
    const open = () => {
      allowed = true;
      tabs.open([...filesIn(process.argv, process.cwd()), ...waiting]);
    };
    signin.guard(open, closeSplash);
  });
}
