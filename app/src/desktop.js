/**
 * PDF Kalam: the desktop side of the app. The editor was written against Puter's cloud SDK;
 * this provides the few SDK calls it makes on top of the local disk instead, through the bridge
 * in electron/preload.cjs. There is no account and no network.
 */
import { call } from './bridge.js';
import { language } from './i18n/index.js';

const { desktop } = globalThis;
document.documentElement.lang = language;
// The window has no title bar of its own: the page draws it (shell/title-bar.css).
document.documentElement.classList.toggle('desktop', Boolean(desktop));

/** The code the editor already passes over quietly: the person closed a dialog, nothing failed. */
function cancelled() {
  const error = new Error('Save cancelled.');
  error.code = 'sign-in-cancelled';
  return error;
}

/** Writes a new file where the person chooses. Rejects quietly when they cancel. */
export async function exportFile(data, name) {
  const bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data;
  const item = await call(desktop.saveAs(name, bytes, false));
  if (!item) throw cancelled();
  return item;
}

if (desktop) {
  const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
  const account = { username: 'Local workspace' };
  globalThis.puter = {
    env: 'app',
    auth: { isSignedIn: () => true, getUser: async () => account, signIn: async () => account },
    fs: {
      readdir: () => call(desktop.recent()),
      read: async (path) => new Blob([await call(desktop.read(path))]),
      stat: async (target) => {
        // Files on disk are known by their path alone, so a moved one cannot be followed.
        if (typeof target !== 'string')
          throw Object.assign(new Error('Not found.'), { code: 'ENOENT' });
        return call(desktop.stat(target));
      },
      // A file with no place yet (the editor asks for a new name rather than an overwrite)
      // goes through the save dialog.
      write: async (path, blob, { overwrite } = {}) => {
        const bytes = await bytesOf(blob);
        if (overwrite) return call(desktop.write(path, bytes));
        const item = await call(desktop.saveAs(path.split('/').pop(), bytes, true));
        if (!item) throw cancelled();
        return item;
      },
      delete: (path) => call(desktop.trash(path)),
      rename: (path, name) => call(desktop.rename(path, name)),
    },
    ui: {
      showOpenFilePicker: () => call(desktop.open()),
      showSaveFilePicker: async (blob, name) =>
        call(desktop.saveAs(name, await bytesOf(blob), true)),
      setWindowTitle: () => {}, // The window follows document.title.
      onItemsOpened: (handler) => desktop.onOpenItems(handler),
      onWindowClose: (handler) => desktop.onCloseRequest(handler),
    },
    exit: () => desktop.close(),
  };
}
