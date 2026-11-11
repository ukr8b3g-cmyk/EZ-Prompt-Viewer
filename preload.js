const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('viewerClipboard', {
  writeText: text => ipcRenderer.invoke('viewer:write-clipboard-text', text),
});
