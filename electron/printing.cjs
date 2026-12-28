// The printers installed in Windows, through printer/PDF_KALAM-impresion.cs, which talks to the
// driver of each one and draws the pages. The PDF goes to it straight from memory.
const { app } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { t } = require('./messages.cjs');

const REASONS = {
  denied: 'Windows does not allow you to use this printer.',
  'not-found': 'This printer is no longer installed. Choose another one.',
  offline: 'The server of this printer does not answer. Check the network connection.',
  pdf: 'This PDF could not be prepared for the printer.',
};
const fail = (code, message) => Object.assign(new Error(message), { code });

/** The printing program, as a command. Tests on other systems name their own. */
function program() {
  if (!app.isPackaged && process.env.PDF_KALAM_PRINTER) return JSON.parse(process.env.PDF_KALAM_PRINTER);
  if (process.platform !== 'win32') return null;
  const folder = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', 'build', 'printer');
  return [path.join(folder, 'PDF_KALAM-impresion.exe')];
}

/**
 * Sends a request and resolves to the last answer. `patience` in milliseconds; without it, the
 * program takes as long as the person does (a settings sheet, a "save as") or the job needs.
 */
function run(action, request, { bytes, patience, onProgress, onStart } = {}) {
  const [command, ...before] = program();
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...before, action], { windowsHide: false, timeout: patience });
    let text = '',
      last = null;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      const lines = (text + chunk).split('\n');
      text = lines.pop();
      for (const line of lines)
        try {
          last = JSON.parse(line);
          if (last.page) onProgress?.(last.page);
        } catch {
          // Some drivers write lines of their own.
        }
    });
    child.stdin.on('error', () => {}); // It may answer without reading.
    child.on('error', (error) =>
      reject(
        fail(
          'missing',
          error.code === 'ENOENT'
            ? t('The printing program (PDF_KALAM-impresion.exe) is missing. Close every PDF Kalam window and open it again. If this keeps happening, check whether the antivirus has removed it.')
            : t('The printing program could not be started ({0}).', error.code || error.message),
        ),
      ),
    );
    child.on('close', (exit, signal) => {
      if (last && !last.error && !last.page) return resolve(last);
      if (last?.error?.code === 'cancelled') return resolve({ cancelled: true });
      if (signal) return reject(fail('failed', t('The printer took too long to answer. Try again.')));
      const { code = 'failed', message = String(exit) } = last?.error ?? {};
      reject(
        fail(
          code,
          REASONS[code] ? t(REASONS[code]) : t('The printer could not be used ({0}).', message.trim()),
        ),
      );
    });
    child.stdin.write(`${JSON.stringify(request)}\n`);
    // Printing keeps the input open: a "c" on it cancels the job.
    if (bytes) child.stdin.write(bytes);
    else child.stdin.end();
    onStart?.(child);
  });
}

/* What a page asks for is copied value by value, so it can ask for nothing else. */
const refuse = () => {
  throw new Error('Refused.');
};
const text = (value, most) =>
  typeof value === 'string' && value.length <= most && !/[\0\n]/.test(value) ? value : refuse();
const whole = (value, least, most) =>
  Number.isInteger(value) && value >= least && value <= most ? value : refuse();
const length = (value) => (Number.isFinite(value) && Math.abs(value) < 1e8 ? value : refuse());
const lengths = (list, count) =>
  Array.isArray(list) && list.length === count ? list.map(length) : refuse();
const optional = (value, check) => (value == null ? undefined : check(value));
const choices = (from) => ({
  paper: optional(from.paper, (v) => whole(v, 0, 65535)),
  landscape: optional(from.landscape, Boolean),
  bin: optional(from.bin, (v) => whole(v, 0, 65535)),
  copies: optional(from.copies, (v) => whole(v, 1, 9999)),
  collate: optional(from.collate, Boolean),
  duplex: optional(from.duplex, (v) => whole(v, 1, 3)),
  color: optional(from.color, Boolean),
});
const target = (printer, devmode) => ({
  printer: text(printer, 1024),
  devmode: optional(devmode, (v) => (/^[A-Za-z0-9+/=]+$/.test(text(v, 400000)) ? v : refuse())),
});

/** The job each tab is printing. */
const jobs = new Map();
module.exports = {
  available: () => Boolean(program()),
  list: () => run('list', {}, { patience: 30000 }),
  describe: (printer, devmode) => run('describe', target(printer, devmode), { patience: 60000 }),
  properties: (win, printer, devmode, current) => {
    const handle = win.getNativeWindowHandle();
    return run('properties', {
      ...target(printer, devmode),
      ...choices(current),
      window: String(handle.length === 8 ? handle.readBigUInt64LE() : handle.readUInt32LE()),
    });
  },
  print: async (tab, job, bytes) => {
    if (!(bytes instanceof Uint8Array) || jobs.has(tab)) refuse();
    if (!Array.isArray(job.pages) || !job.pages.length || job.pages.length > 100000) refuse();
    const request = {
      ...target(job.printer, job.devmode),
      ...choices(job),
      title: text(job.title, 1024),
      gray: Boolean(job.gray),
      picture: Boolean(job.picture),
      dpi: whole(job.dpi, 72, 1200),
      length: bytes.length,
      pages: job.pages.map((page) => ({
        ...choices({ paper: page.paper, landscape: page.landscape, bin: page.bin }),
        index: whole(page.index, 0, 1e6),
        blank: Boolean(page.blank),
        picture: Boolean(page.picture),
        sheet: lengths(page.sheet, 2),
        place: lengths(page.place, 4),
      })),
    };
    const contents = tab.view.webContents;
    jobs.set(tab, null);
    try {
      return await run('print', request, {
        bytes: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length),
        onStart: (child) => jobs.set(tab, child),
        onProgress: (page) => {
          if (!contents.isDestroyed()) contents.send('print-progress', page);
        },
      });
    } finally {
      jobs.delete(tab);
    }
  },
  cancel: (tab) => jobs.get(tab)?.stdin.write('c'),
};
