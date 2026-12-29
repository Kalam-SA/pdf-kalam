const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('signin', {
  texts: () => ipcRenderer.invoke('signin-texts'),
  start: () => ipcRenderer.invoke('signin-start'),
  close: () => ipcRenderer.send('signin-close'),
});
