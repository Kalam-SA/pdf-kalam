const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('signin', {
  texts: () => ipcRenderer.invoke('signin-texts'),
  start: (email) => ipcRenderer.invoke('signin-start', email),
  close: () => ipcRenderer.send('signin-close'),
});
