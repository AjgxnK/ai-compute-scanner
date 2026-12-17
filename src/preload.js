'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  scan: () => ipcRenderer.invoke('scan'),
  onProgress: (cb) => ipcRenderer.on('scan:progress', (_e, msg) => cb(msg)),
  exportReport: (html, defaultName) => ipcRenderer.invoke('export-report', { html, defaultName }),
  rendered: () => ipcRenderer.send('render:done'),
});