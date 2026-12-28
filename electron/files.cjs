/** Local file access for the editor: only files the person chose, dropped, or opened before. */
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { t } = require('./messages.cjs');

/** The editor splits paths on "/", which Windows accepts everywhere as well. */
const forUi = (file) => (process.platform === 'win32' ? file.replace(/\\/g, '/') : file);
const keyOf = (file) => {
  const full = path.resolve(file);
  return process.platform === 'win32' ? full.toLowerCase() : full;
};

const REASONS = {
  ENOENT: 'The file is no longer there.',
  EACCES: 'You do not have permission to use this file, or it is read-only.',
  EPERM: 'The file is read-only, or another program has it open.',
  EBUSY: 'Another program has the file open. Close it there and try again.',
  EROFS: 'This location is read-only.',
  ENOSPC: 'The disk is full.',
};
function describe(error) {
  const code = error.code === 'ENOSPC' ? 'storage_limit_reached' : error.code;
  return { code, message: REASONS[error.code] ? t(REASONS[error.code]) : error.message };
}
const fail = (message, code) => Object.assign(new Error(message), { code });

class Files {
  constructor(recentFile) {
    this.allowed = new Set();
    this.recentFile = recentFile;
    this.recentPaths = null;
    this.saving = Promise.resolve();
    this.onRecent = () => {}; // The list changed.
  }
  allow(file) {
    this.allowed.add(keyOf(file));
  }
  check(file) {
    if (typeof file !== 'string' || !this.allowed.has(keyOf(file)))
      throw fail(t('Open this file first.'), 'EACCES');
    return path.resolve(file);
  }
  async item(file) {
    const info = await fs.stat(file);
    return {
      path: forUi(file),
      name: path.basename(file),
      size: info.size,
      modified: Math.floor(info.mtimeMs),
      is_dir: info.isDirectory(),
    };
  }
  /** Items for paths handed over by the person (a dialog, a drop, the command line). */
  async grant(files) {
    const items = [];
    for (const file of files) {
      const item = await this.item(file);
      if (!item.is_dir) this.allow(file);
      items.push(item);
    }
    return items;
  }
  async read(file) {
    const full = this.check(file);
    const bytes = await fs.readFile(full);
    await this.remember(full);
    return bytes;
  }
  stat(file) {
    return this.item(this.check(file));
  }
  /**
   * Written beside the original and then swapped in, so a crash or a full disk halfway leaves
   * the original whole. A folder that takes no new files gets a plain write.
   */
  async write(file, bytes) {
    const full = this.check(file);
    // Following a link keeps the link, and writes the file it leads to.
    const target = await fs.realpath(full).catch(() => full);
    const temporary = path.join(
      path.dirname(target),
      `~${randomBytes(6).toString('hex')}.pdfkalam.tmp`,
    );
    // Renaming over a read-only file would replace it on some systems.
    await fs.access(target, fs.constants.W_OK).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    let staged = true;
    try {
      await fs.writeFile(temporary, bytes, { flag: 'wx', flush: true });
    } catch (error) {
      await fs.rm(temporary, { force: true }).catch(() => {});
      if (!['EACCES', 'EPERM'].includes(error.code)) throw error;
      staged = false;
    }
    if (staged) {
      try {
        await fs.rename(temporary, target);
      } catch (error) {
        await fs.rm(temporary, { force: true }).catch(() => {});
        throw error;
      }
    } else await fs.writeFile(target, bytes);
    return this.item(full);
  }
  async rename(file, name) {
    const full = this.check(file);
    if (typeof name !== 'string' || !name || path.basename(name) !== name || /[\\/:]/.test(name))
      throw fail(t('This name could not be used.'), 'EINVAL');
    const next = path.join(path.dirname(full), name);
    // A change of case alone names the same file on Windows.
    if (keyOf(next) !== keyOf(full)) {
      const taken = await fs.stat(next).then(
        () => true,
        () => false,
      );
      if (taken) throw fail(t('{0} already exists in this folder.', name), 'EEXIST');
    }
    await fs.rename(full, next);
    this.allow(next);
    await this.updateRecent((list) => list.map((one) => (keyOf(one) === keyOf(full) ? next : one)));
    return this.item(next);
  }

  /* ---------- Recent files ---------- */
  async loadRecent() {
    if (!this.recentPaths) {
      let list = [];
      try {
        list = JSON.parse(await fs.readFile(this.recentFile, 'utf8'));
      } catch {
        /* None yet, or unreadable: start again. */
      }
      this.recentPaths ||= Array.isArray(list) ? list.filter((one) => typeof one === 'string') : [];
    }
    return this.recentPaths;
  }
  async updateRecent(change) {
    this.recentPaths = change(await this.loadRecent()).slice(0, 30);
    const text = JSON.stringify(this.recentPaths, null, 1);
    this.saving = this.saving.then(() => fs.writeFile(this.recentFile, text)).catch(() => {});
    this.onRecent();
    return this.saving;
  }
  remember(file) {
    if (!/\.pdf$/i.test(file)) return undefined;
    return this.updateRecent((list) => [file, ...list.filter((one) => keyOf(one) !== keyOf(file))]);
  }
  forget(file) {
    return this.updateRecent((list) => list.filter((one) => keyOf(one) !== keyOf(file)));
  }
  forgetAll() {
    return this.updateRecent(() => []);
  }
  /** The recent files that are still there. */
  async recent() {
    const found = await Promise.all(
      (await this.loadRecent()).map((file) => this.item(file).then((item) => [file, item], () => null)),
    );
    return found.filter(Boolean).map(([file, item]) => {
      this.allow(file);
      return item;
    });
  }
}

module.exports = { Files, describe, forUi, keyOf };
