// The windows and their tabs. Each tab is a page of its own (its own editor, undo history, and
// process), and a window shows one of them at a time. The pages draw the tabs themselves, in
// their title bar, from the list sent here ('tabs'); see app/src/tabs.js.
const { app, BaseWindow, Menu, WebContentsView, dialog, screen } = require('electron');
const path = require('node:path');
const { describe, keyOf } = require('./files.cjs');
const { t } = require('./messages.cjs');

const isPicture = (file) => /\.(png|jpe?g)$/i.test(file);

/**
 * The page draws the title bar (`.topbar`, app/src/shell/title-bar.css) and the system its three
 * buttons over it, in Kalam's grey and orange whatever the theme. The height is the bar's own
 * without its border.
 */
const TITLE_BAR = { color: '#4a4b4c', symbolColor: '#e86725', height: 45 };

class Tabs {
  /** `load(contents)` puts the app in a new page; `shown()` runs when a first window is. */
  constructor({ name, files, load, shown }) {
    Object.assign(this, { name, files, load, shown });
    this.windows = new Set();
    this.byContents = new Map(); // webContents id → tab
    this.lastWindow = null;
  }
  of(contents) {
    return this.byContents.get(contents.id);
  }

  /* ---------- Windows ---------- */
  createWindow(near) {
    const bounds = near?.getNormalBounds();
    const win = new BaseWindow({
      width: bounds?.width || 1360,
      height: bounds?.height || 880,
      ...(bounds && { x: bounds.x + 40, y: bounds.y + 40 }),
      minWidth: 480,
      minHeight: 420,
      title: this.name,
      show: false,
      titleBarStyle: 'hidden',
      titleBarOverlay: TITLE_BAR,
      backgroundColor: TITLE_BAR.color,
      icon: app.isPackaged ? undefined : path.join(__dirname, '..', 'build', 'icon.png'),
    });
    // The program starts filling the screen; a tab moved to a window of its own does not.
    const window = { win, tabs: [], active: null, closing: false, maximize: !near };
    this.windows.add(window);
    this.lastWindow = window;
    const fit = () => {
      // Until it is shown, a page lays itself out for the size the window is about to take.
      const { width, height } =
        window.maximize && !win.isVisible() ? screen.getPrimaryDisplay().workArea : win.getContentBounds();
      for (const tab of window.tabs) tab.view.setBounds({ x: 0, y: 0, width, height });
    };
    window.fit = fit;
    for (const event of ['resize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen'])
      win.on(event, fit);
    win.on('focus', () => {
      this.lastWindow = window;
      window.active?.view.webContents.focus();
    });
    win.on('close', (event) => {
      if (!window.tabs.length) return;
      event.preventDefault();
      this.closeWindow(window);
    });
    win.on('closed', () => {
      this.windows.delete(window);
      if (this.lastWindow === window) this.lastWindow = [...this.windows].at(-1) || null;
      // A view outlives its window unless it is closed.
      for (const tab of window.tabs.splice(0)) this.discard(tab);
    });
    return window;
  }
  show(window) {
    this.shown();
    if (window.win.isDestroyed()) return;
    if (window.win.isVisible()) return;
    if (window.maximize) window.win.maximize();
    window.win.show();
    window.fit();
  }
  bringForward(window) {
    if (window.win.isMinimized()) window.win.restore();
    window.win.focus();
  }

  /* ---------- Tabs ---------- */
  /**
   * `task` is what the page opens once it is ready: { paths }, { document: { name, bytes,
   * unsaved } }, or { blank: true } for an empty PDF; without one it stays on the start screen.
   */
  createTab(window, task = null, { activate = true } = {}) {
    const view = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
      },
    });
    view.setBackgroundColor('#f6f3ef');
    const contents = view.webContents;
    const tab = {
      id: contents.id,
      view,
      window,
      task,
      ready: false,
      guarded: false,
      cleared: false,
      waiting: true, // to be shown: a new tab takes over once it has something to show
      info: { name: this.nameOf(task), path: task?.paths?.[0] || null, unsaved: false, blank: Boolean(task?.blank), home: !task },
    };
    this.byContents.set(tab.id, tab);
    window.tabs.push(tab);
    // It loads behind the tab on screen, not hidden: a hidden page has no size, and the editor
    // would lay itself out for a tiny window.
    window.win.contentView.addChildView(view, 0);
    window.fit();
    tab.takesOver = activate;
    tab.late = setTimeout(() => this.reveal(tab), window.active ? 4000 : 20000);
    this.listen(tab);
    this.load(contents);
    this.changed(window);
    return tab;
  }
  nameOf(task) {
    if (!task) return this.name;
    if (task.document) return task.document.name;
    return task.paths ? path.basename(task.paths[0]) : t('Untitled.pdf');
  }
  listen(tab) {
    const contents = tab.view.webContents;
    contents.on('page-title-updated', () => this.retitle(tab.window));
    contents.on('before-input-event', (event, input) => {
      if (this.shortcut(tab, input)) event.preventDefault();
    });
    contents.on('enter-html-full-screen', () => tab.window.win.setFullScreen(true));
    contents.on('leave-html-full-screen', () => tab.window.win.setFullScreen(false));
    contents.on('unresponsive', async () => {
      if (tab.asking) return;
      tab.asking = true;
      this.activate(tab);
      const { response } = await dialog.showMessageBox(tab.window.win, {
        type: 'warning',
        message: t('PDF Kalam is not responding.'),
        detail: tab.info.name,
        buttons: [t('Wait'), t('Close without saving')],
        cancelId: 0,
      });
      tab.asking = false;
      if (response === 1) this.remove(tab);
    });
    contents.on('render-process-gone', (_event, { reason }) => {
      if (reason === 'clean-exit' || !this.byContents.has(tab.id)) return;
      dialog.showErrorBox(this.name, `${tab.info.name}: ${t('This tab stopped working and will be closed.')}`);
      this.remove(tab);
    });
  }
  /** Whether the keys were the tabs'. Ctrl+Alt is how some keyboards type symbols. */
  shortcut(tab, { type, key, control, alt, shift, meta }) {
    if (type !== 'keyDown' || !control || alt || meta) return false;
    const { window } = tab;
    const step = (by) => {
      const { tabs } = window;
      this.activate(tabs[(tabs.indexOf(tab) + by + tabs.length) % tabs.length]);
    };
    const act = {
      t: () => !shift && this.createTab(window),
      w: () => !shift && this.requestClose(tab),
      f4: () => !shift && this.requestClose(tab),
      tab: () => step(shift ? -1 : 1),
      pagedown: () => step(1),
      pageup: () => step(-1),
    }[key.toLowerCase()];
    if (!act) return false;
    return act() !== false;
  }
  activate(tab) {
    const { window } = tab;
    if (!window.tabs.includes(tab)) return;
    tab.waiting = false;
    clearTimeout(tab.late);
    // The new one is shown before the old one goes, so the window never blinks.
    const before = window.active;
    window.active = tab;
    tab.view.setVisible(true);
    if (before && before !== tab) before.view.setVisible(false);
    this.show(window);
    if (window.win.isFocused()) tab.view.webContents.focus();
    this.retitle(window);
    this.changed(window);
  }
  reveal(tab) {
    if (!tab.waiting) return;
    tab.waiting = false;
    clearTimeout(tab.late);
    if (tab.takesOver || !tab.window.active) this.activate(tab);
    else tab.view.setVisible(false);
  }
  retitle({ win, active }) {
    if (active && !win.isDestroyed()) win.setTitle(active.view.webContents.getTitle() || this.name);
  }
  /** Tells every page of the window how its tabs are now. */
  changed(window) {
    const tabs = window.tabs.map(({ id, info }) => ({ id, name: info.name, path: info.path, unsaved: info.unsaved, home: info.home }));
    for (const tab of window.tabs)
      if (tab.ready) tab.view.webContents.send('tabs', { tabs, self: tab.id });
  }
  /** What a page says of itself. */
  update(tab, { name, path: file, unsaved, blank, home }) {
    const info = {
      name: String(name),
      path: typeof file === 'string' ? file : null,
      unsaved: Boolean(unsaved),
      blank: Boolean(blank),
      home: Boolean(home),
    };
    // Until its file is open a page has the start screen, or what it had before: neither counts.
    if (tab.task || (tab.opening && (info.blank || info.home))) return void (tab.meanwhile = info);
    tab.opening = false;
    tab.info = info;
    this.reveal(tab);
    this.changed(tab.window);
  }
  /** The page is done opening its file, or needs an answer (a password) to go on. */
  settled(tab, done) {
    if (done && tab.opening) {
      tab.opening = false;
      if (tab.meanwhile) this.update(tab, tab.meanwhile);
    }
    this.reveal(tab);
  }
  ready(tab) {
    tab.ready = true;
    this.changed(tab.window);
    this.handOver(tab);
  }
  async handOver(tab) {
    if (!tab.ready) return;
    const { task } = tab;
    tab.task = null;
    if (!task) return this.reveal(tab);
    tab.opening = true;
    tab.meanwhile = null;
    try {
      const contents = tab.view.webContents;
      if (task.blank) contents.send('new-document');
      else if (task.document) contents.send('open-document', task.document);
      else contents.send('open-items', await this.files.grant(task.paths));
    } catch (error) {
      tab.opening = false;
      tab.info = { ...tab.info, name: this.name, path: null, blank: false, home: true };
      this.reveal(tab);
      this.changed(tab.window);
      dialog.showErrorBox(this.name, `${path.basename(task.paths[0])}: ${describe(error).message}`);
    }
  }
  give(tab, task) {
    tab.task = task;
    tab.info = { ...tab.info, name: this.nameOf(task), path: task.paths?.[0] || null, blank: false, home: false };
    this.handOver(tab);
    this.changed(tab.window);
  }

  /* ---------- Opening ---------- */
  /**
   * Each PDF in a tab of its own, and pictures together in one, since they become one PDF. A
   * PDF already open is shown rather than opened twice, and a tab with nothing in it is used.
   */
  open(paths, window = this.lastWindow || this.createWindow()) {
    const pictures = paths.filter(isPicture);
    const groups = paths.filter((file) => !isPicture(file)).map((file) => [file]);
    if (pictures.length) groups.push(pictures);
    let first = null;
    for (const group of groups) {
      let tab = group.length === 1 && !isPicture(group[0]) && this.showing(group[0]);
      if (tab) {
        if (!first) this.activate(tab);
        window = first ? window : tab.window;
      } else {
        tab = window.active || window.tabs[0];
        if (tab && (tab.info.blank || tab.info.home) && !tab.info.unsaved) {
          this.give(tab, { paths: group });
          if (tab.window.active) this.activate(tab);
        } else tab = this.createTab(window, { paths: group }, { activate: !first });
      }
      first ||= tab;
    }
    if (!groups.length && !window.tabs.length) this.createTab(window);
    return window;
  }
  showing(file) {
    const key = keyOf(file);
    return [...this.byContents.values()].find(({ info }) => info.path && keyOf(info.path) === key);
  }
  /** The program was started again: its files, or a new tab, in the window used last. */
  launch(paths) {
    const window = this.lastWindow || this.createWindow();
    let shown = window;
    if (paths.length) shown = this.open(paths, window);
    else if (!window.active?.info.home) this.createTab(window);
    if (shown.active) this.bringForward(shown);
  }

  /* ---------- Closing ---------- */
  /** Closes a tab, once its page has asked about unsaved changes. */
  requestClose(tab) {
    const { window } = tab;
    // The last tab goes back to the list of PDFs first, and closes the window from there.
    if (window.tabs.length === 1 && !tab.info.home && tab.ready)
      return void tab.view.webContents.send('go-home');
    if (window.tabs.length === 1) return void window.win.close();
    this.ask(tab);
  }
  ask(tab) {
    if (!tab.guarded || tab.view.webContents.isCrashed()) return this.allow(tab);
    tab.view.webContents.send('close-request');
  }
  /** The page of `tab` has nothing to lose, or its person has said so. */
  allow(tab) {
    const { window } = tab;
    if (!window.closing) return this.remove(tab);
    tab.cleared = true;
    this.closeWindow(window);
  }
  /** The person kept a tab open, so the window stays, with every tab it has. */
  refuse(tab) {
    tab.window.closing = false;
    for (const other of tab.window.tabs) other.cleared = false;
  }
  /** Asks each tab in turn; no tab closes until all of them may. */
  closeWindow(window) {
    window.closing = true;
    const next = window.tabs.find((tab) => !tab.cleared);
    if (next) return this.ask(next);
    window.win.destroy();
  }
  remove(tab) {
    const { window } = tab;
    const at = window.tabs.indexOf(tab);
    if (at < 0) return;
    window.tabs.splice(at, 1);
    if (!window.tabs.length) {
      this.discard(tab);
      return window.win.destroy();
    }
    if (window.active === tab) {
      window.active = null;
      this.activate(window.tabs[Math.min(at, window.tabs.length - 1)]);
    } else this.changed(window);
    window.win.contentView.removeChildView(tab.view);
    this.discard(tab);
    if (window.closing) this.closeWindow(window);
  }
  discard(tab) {
    clearTimeout(tab.late);
    this.byContents.delete(tab.id);
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close();
  }

  /* ---------- A tab's menu ---------- */
  menu(tab) {
    const { window } = tab;
    const several = window.tabs.length > 1;
    Menu.buildFromTemplate([
      { label: t('New tab'), accelerator: 'Ctrl+T', registerAccelerator: false, click: () => this.createTab(window) },
      { label: t('Move to a new window'), enabled: several, click: () => this.detach(tab) },
      { type: 'separator' },
      { label: t('Close tab'), accelerator: 'Ctrl+W', registerAccelerator: false, click: () => this.requestClose(tab) },
      {
        label: t('Close the other tabs'),
        enabled: several,
        click: () => {
          for (const other of window.tabs.filter((one) => one !== tab)) this.ask(other);
        },
      },
    ]).popup({ window: window.win });
  }
  /** To see two PDFs side by side. The page moves as it is, with its unsaved changes. */
  detach(tab) {
    const from = tab.window;
    if (from.tabs.length < 2) return;
    const at = from.tabs.indexOf(tab);
    from.tabs.splice(at, 1);
    from.win.contentView.removeChildView(tab.view);
    if (from.active === tab) {
      from.active = null;
      this.activate(from.tabs[Math.min(at, from.tabs.length - 1)]);
    } else this.changed(from);
    const window = this.createWindow(from.win);
    tab.window = window;
    window.tabs.push(tab);
    window.win.contentView.addChildView(tab.view);
    window.fit();
    this.activate(tab);
    window.win.focus();
  }

  /** The language changed: pages with nothing to lose load again, each with its file. */
  reload(except) {
    for (const tab of this.byContents.values()) {
      const { path: file, unsaved, blank, home } = tab.info;
      if (unsaved && tab !== except) continue;
      if (!file && !blank && !home && tab !== except) continue; // It exists nowhere else.
      tab.ready = false;
      tab.guarded = false;
      tab.task = file ? { paths: [file] } : blank ? { blank: true } : null;
      if (tab !== except) tab.view.webContents.reload(); // That one does so itself.
    }
  }
  broadcast(channel, value) {
    for (const tab of this.byContents.values())
      if (tab.ready && !tab.view.webContents.isDestroyed()) tab.view.webContents.send(channel, value);
  }
}
module.exports = { Tabs };
