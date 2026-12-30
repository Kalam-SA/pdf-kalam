// The sign-in of a company's copy of the program: whether it may open, and the window that asks for
// the account. Without `signIn` in the company's settings (see company.cjs) nothing here does anything.
const { app, BrowserWindow, ipcMain, safeStorage, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { company, problem } = require('./company.cjs');
const { AUTHORITY, Entra, settingsFrom } = require('./entra.cjs');
const { getLanguage, t } = require('./messages.cjs');

/** How long opening the program waits for Microsoft before it counts as being offline. */
const PATIENCE = 6000;
/** Tests stand in for Microsoft; a packed program never listens to this. */
const authority = (!app.isPackaged && process.env.PDF_KALAM_AUTHORITY) || AUTHORITY;

let settings = null;
let broken = problem;
if (!broken && 'signIn' in company) {
  try {
    settings = settingsFrom(company.signIn);
  } catch (error) {
    broken = error;
  }
}
const required = Boolean(settings || broken);

let entra = null;
let current = null; // The session in use.
let file = '';

/* ---------- The session, encrypted for this person in Windows ---------- */
function load() {
  try {
    const saved = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
    const own = saved.tenantId === settings.tenantId && saved.clientId === settings.clientId;
    return own && Number.isFinite(saved.verified) ? saved : null;
  } catch {
    return null; // None, or that of another person or computer.
  }
}
function save(value) {
  try {
    if (safeStorage.isEncryptionAvailable())
      fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify(value)));
  } catch {
    // The folder cannot be written: the account is asked for again next time.
  }
}
function forget() {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // Its token no longer works anyway.
  }
}
function accept(value) {
  current = value;
  save(value);
}

/** Before anything opens. Gives null when the program may open, or why it has to ask. */
async function check() {
  const saved = load();
  if (!saved) return {};
  try {
    if (!saved.refresh) return { hint: saved.username };
    accept(await entra.renew(saved, AbortSignal.timeout(PATIENCE)));
    return null;
  } catch (error) {
    if (error.code === 'offline') {
      if (!entra.allowsOffline(saved)) return { reason: 'expired', hint: saved.username };
      current = saved;
      return null;
    }
    forget();
    return { reason: error.code, hint: saved.username };
  }
}

/* ---------- The window ---------- */
const REASONS = {
  settings:
    'The company settings of this copy of the program are damaged, so it cannot be opened. Tell your IT department.',
  expired:
    'PDF Kalam has gone too long without checking your account. Connect to the internet and sign in.',
  offline: 'Microsoft cannot be reached. Check the internet connection and try again.',
  'not-assigned': 'Your account has not been given access to PDF Kalam. Ask your IT department for it.',
  refused: 'Microsoft did not confirm your account. Sign in again.',
};
/** Resolves once the person has signed in. Closing the window ends the program. */
function ask({ reason, hint = '' }) {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 400,
      height: 510,
      frame: false,
      resizable: false,
      maximizable: false,
      center: true,
      title: app.name,
      transparent: true,
      roundedCorners: false,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'signin', 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    win.once('ready-to-show', () => win.show());
    let attempt = null;
    let insist = ''; // The address Microsoft answered with another account.
    const own = (event) => event.sender === win.webContents;
    ipcMain.handle('signin-texts', (event) => {
      if (!own(event)) return null;
      return {
        language: getLanguage(),
        message: t(REASONS[reason] || 'Sign in with your work account to use PDF Kalam.'),
        broken: reason === 'settings',
        email: hint,
        label: t('Work email'),
        signIn: t('Sign in'),
        again: t('Open the browser again'),
        waiting: t(
          'Continue in your browser. If it says that you do not have access, ask your IT department or try another email.',
        ),
        close: t('Close'),
      };
    });
    /** Gives the reason it failed, or null when it was given up for another attempt. */
    ipcMain.handle('signin-start', async (event, address) => {
      if (!own(event) || reason === 'settings') return null;
      attempt?.abort();
      const mine = (attempt = new AbortController());
      const email = String(address || '').trim();
      try {
        const session = await entra.signIn({
          signal: mine.signal,
          email,
          password: Boolean(email) && email === insist,
        });
        if (mine.signal.aborted) return null;
        accept(session);
        resolve(win);
        return null;
      } catch (error) {
        if (mine.signal.aborted) return null;
        if (!win.isDestroyed()) win.focus();
        if (error.code === 'other-account') {
          insist = email;
          return t('Microsoft signed in {0}, the account open in the browser. Press again to sign in as {1}.', error.message, email);
        }
        return t(REASONS[error.code] || REASONS.refused);
      }
    });
    const quit = (event) => own(event) && win.close();
    ipcMain.on('signin-close', quit);
    win.on('closed', () => {
      attempt?.abort();
      for (const channel of ['signin-texts', 'signin-start']) ipcMain.removeHandler(channel);
      ipcMain.off('signin-close', quit);
    });
    win.loadFile(path.join(__dirname, 'signin', 'signin.html'));
    win.webContents.once('did-finish-load', () => ask.shown?.());
  });
}

/**
 * Runs `open` once the person may use the program: at once in a copy without sign-in. `shown` runs
 * when the window that asks for the account is there.
 */
async function guard(open, shown) {
  if (!required) return open();
  ask.shown = shown;
  if (broken) return void (await ask({ reason: 'settings' }));
  file = path.join(app.getPath('userData'), 'sesion.dat');
  // Only for tests: the program is for Windows, which always encrypts.
  if (process.platform === 'linux' && !app.isPackaged) safeStorage.setUsePlainTextEncryption(true);
  // A session of its own, in memory: the one of the PDFs has no network.
  const network = session.fromPartition('signin', { cache: false });
  entra = new Entra({
    settings,
    authority,
    language: getLanguage(),
    fetch: (url, options) => network.fetch(url, { ...options, credentials: 'omit', redirect: 'error' }),
    browse: (url) => shell.openExternal(url),
    finished: t('You are signed in. You can close this tab and go back to PDF Kalam.'),
    failed: t('You could not be signed in. Go back to PDF Kalam and try again.'),
  });
  const pending = await check();
  const win = pending && (await ask(pending));
  open();
  if (win && !win.isDestroyed()) win.close(); // After the first window, or the program would end.
}

/** Who is signed in, or null. */
const account = () => current && { name: current.name, username: current.username };
/** The open PDFs stay: the account is asked for the next time the program opens. */
function signOut() {
  if (!settings) return;
  current = { ...current, refresh: '' };
  forget();
}

module.exports = { account, guard, host: settings && new URL(authority).hostname, signOut };
