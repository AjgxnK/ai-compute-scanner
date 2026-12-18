'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  scan: () => ipcRenderer.invoke('scan'),
  onProgress: (cb) => ipcRenderer.on('scan:progress', (_e, msg) => cb(msg)),
  exportReport: (html, defaultName) => ipcRenderer.invoke('export-report', { html, defaultName }),
  searchDevices: (query) => ipcRenderer.invoke('device:search', query),
  searchDevicesWeb: (query) => ipcRenderer.invoke('device:search-web', query),
  estimateDevice: (payload) => ipcRenderer.invoke('device:estimate', payload),
  deviceSources: (name) => ipcRenderer.invoke('device:sources', name),
  searchHardware: (query) => ipcRenderer.invoke('hardware:search', query),
  estimateHardware: (payload) => ipcRenderer.invoke('hardware:estimate', payload),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  testQuery: process.env.AISC_UI_TEST || '',
  testApply: process.env.AISC_UI_APPLY || '',
  testTab: process.env.AISC_UI_TAB || '',
  rendered: (simulated) => ipcRenderer.send('render:done', !!simulated),
});
