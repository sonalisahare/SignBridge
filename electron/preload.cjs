const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('signbridgeDesktop', {
  isDesktop: true,
  platform: process.platform,
  version: '2.0.5',
  request: (method, params = {}) => ipcRenderer.invoke('python:request', method, params),
  diagnostics: () => ipcRenderer.invoke('python:diagnostics'),
});
