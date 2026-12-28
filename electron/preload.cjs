const { contextBridge, ipcRenderer, webUtils } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('desktop', {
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
  signWithCertificate: call('sign-with-certificate'),
  print: async () => {
    const { error } = await ipcRenderer.invoke('print');
    if (error) throw new Error(error.message);
  },
  close: () => ipcRenderer.send('close-window'),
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
