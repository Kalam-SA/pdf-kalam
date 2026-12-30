const { contextBridge, ipcRenderer, webUtils } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('desktop', {
  /** Who signs the comments: the account at once, and the person's full name when it is known. */
  account: ipcRenderer.sendSync('account'),
  person: call('person'),
  /** The account of the company's copy of the program, or null in a copy without sign-in. */
  signedIn: call('signed-in'),
  signOut: call('sign-out'),
  language: ipcRenderer.sendSync('language'),
  setLanguage: call('set-language'),
  open: call('open'),
  read: call('read'),
  stat: call('stat'),
  write: call('write'),
  saveAs: call('save-as'),
  rename: call('rename'),
  trash: call('trash'),
  recent: call('recent'),
  forget: call('forget'),
  installedCertificates: ipcRenderer.sendSync('can-use-installed'),
  certificates: call('certificates'),
  certificateChain: call('certificate-chain'),
  certificateTrust: call('certificate-trust'),
  certificateRevocation: call('certificate-revocation'),
  checksRevocation: call('checks-revocation'),
  setChecksRevocation: call('set-checks-revocation'),
  signWithCertificate: call('sign-with-certificate'),
  installedPrinters: ipcRenderer.sendSync('can-use-printers'),
  printers: call('printers'),
  printer: call('printer'),
  printerProperties: call('printer-properties'),
  printJob: call('print-job'),
  cancelPrint: () => ipcRenderer.send('print-cancel'),
  onPrintProgress: (handler) =>
    ipcRenderer.on('print-progress', (_event, page) => handler(page)),
  print: async () => {
    const { error } = await ipcRenderer.invoke('print');
    if (error) throw new Error(error.message);
  },
  close: () => ipcRenderer.send('close-window'),
  stay: () => ipcRenderer.send('close-refused'),
  forgetAll: call('forget-all'),
  openTabs: call('open-tabs'),
  openDocument: call('open-document'),
  tabState: (info) => ipcRenderer.send('tab-state', info),
  tabSettled: (done) => ipcRenderer.send('tab-settled', done),
  /** On the start screen, or with an empty PDF. */
  newTab: (blank = false) => ipcRenderer.send('tab-new', blank),
  showTab: () => ipcRenderer.send('tab-show'),
  activateTab: (id) => ipcRenderer.send('tab-activate', id),
  closeTab: (id) => ipcRenderer.send('tab-close', id),
  tabMenu: (id) => ipcRenderer.send('tab-menu', id),
  onTabs: (handler) => ipcRenderer.on('tabs', (_event, state) => handler(state)),
  onRecent: (handler) => ipcRenderer.on('recent', (_event, items) => handler(items)),
  onGoHome: (handler) => ipcRenderer.on('go-home', () => handler()),
  onNewDocument: (handler) => ipcRenderer.on('new-document', () => handler()),
  onOpenDocument: (handler) =>
    ipcRenderer.on('open-document', (_event, document) => handler(document)),
  // Only real File objects from a drop have a path, so the page cannot name one of its own.
  droppedFiles: (files) => {
    const paths = files.map((file) => webUtils.getPathForFile(file)).filter(Boolean);
    return ipcRenderer.invoke('dropped', paths);
  },
  onOpenItems: (handler) => {
    ipcRenderer.on('open-items', (_event, items) => handler(items));
    ipcRenderer.send('ready');
  },
  onCloseRequest: (handler) => {
    ipcRenderer.on('close-request', () => handler());
    ipcRenderer.send('guards-close');
  },
});
