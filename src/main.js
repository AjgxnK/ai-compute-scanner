'use strict';
const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');

let win = null;
let lastResult = null;
let lastCatalog = null;

function createWindow() {
  const opts = {
    width: 1260,
    height: 880,
    minWidth: 1000,
    minHeight: 680,
    show: false,
    backgroundColor: '#0a0f1e',
    title: 'AI 算力探测器',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  };
  if (process.platform === 'win32') opts.icon = path.join(__dirname, 'renderer', 'assets', 'icon.png');
  win = new BrowserWindow(opts);
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => { win = null; });
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ label: app.name, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
        ...(isMac ? [] : [{ role: 'quit', label: '退出' }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.handle('scan', async () => {
  try {
    const { detectAll } = require('./detect');
    const res = await detectAll((msg) => {
      if (win && !win.isDestroyed()) win.webContents.send('scan:progress', msg);
    }, { cacheFile: path.join(app.getPath('userData'), 'catalog-cache.json') });
    lastCatalog = res.catalogData || null;
    delete res.catalogData;
    lastResult = res;
    return { ok: true, data: res };
  } catch (err) {
    return { ok: false, error: String((err && err.stack) || err) };
  }
});

ipcMain.handle('device:search', async (_e, query) => {
  try {
    const { searchDevices } = require('./detect/devices');
    return { ok: true, data: searchDevices(query) };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
});

ipcMain.handle('device:search-web', async (_e, query) => {
  try {
    const { searchDevicesWeb } = require('./detect/devices');
    return { ok: true, data: await searchDevicesWeb(query) };
  } catch (err) {
    return { ok: true, data: { query, results: [], links: [] } };
  }
});

ipcMain.handle('device:estimate', async (_e, payload) => {
  try {
    const { buildProfile, buildWebDeviceProfile } = require('./detect/devices');
    const profile = payload && payload.item && payload.item.web
      ? buildWebDeviceProfile(payload.item, (payload && payload.variant) || {})
      : buildProfile(payload && payload.deviceId, (payload && payload.variant) || {});
    if (payload && Array.isArray(payload.sources) && profile.simulated) profile.simulated.sources = payload.sources.slice(0, 6);
    return await estimateProfile(profile);
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
});

// 整机结果的网络信息源（选中机型时按需加载，不阻塞搜索本身）
ipcMain.handle('device:sources', async (_e, name) => {
  try {
    const { smartSearch } = require('./websearch');
    const links = await smartSearch(`${String(name || '').replace(/（[^）]*）/g, '')} 规格 参数`, { limit: 5, timeoutMs: 4200 });
    return { ok: true, links };
  } catch (err) {
    return { ok: true, links: [] };
  }
});

ipcMain.handle('hardware:search', async (_e, query) => {
  try {
    const { searchHardware } = require('./detect/hardware');
    return { ok: true, data: await searchHardware(query) };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
});

ipcMain.handle('hardware:estimate', async (_e, payload) => {
  try {
    const { buildHardwareProfile } = require('./detect/hardware');
    const profile = buildHardwareProfile(payload && payload.item, (payload && payload.variant) || {});
    return await estimateProfile(profile);
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
});

ipcMain.handle('open-external', async (_e, url) => {
  try {
    if (/^https?:\/\//i.test(String(url || ''))) await shell.openExternal(url);
    return true;
  } catch (e) { return false; }
});

async function estimateProfile(profile) {
  const { estimate } = require('./estimate');
  const { fetchCatalog } = require('./catalog');
  const pkg = require('../package.json');
  let catalog = lastCatalog;
  if (!catalog) {
    catalog = await fetchCatalog({ cacheFile: path.join(app.getPath('userData'), 'catalog-cache.json') });
    lastCatalog = catalog;
  }
  const est = estimate(profile, catalog);
  return {
    ok: true,
    data: {
      profile,
      estimate: est,
      catalog: est.catalog,
      simulated: profile.simulated,
      generatedAt: new Date().toISOString(),
      appVersion: pkg.version,
    },
  };
}

ipcMain.handle('export-report', async (_e, { html, defaultName }) => {
  try {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: '导出检测报告',
      defaultPath: defaultName || 'AI算力报告.html',
      filters: [{ name: 'HTML 报告', extensions: ['html'] }],
    });
    if (canceled || !filePath) return { saved: false };
    fs.writeFileSync(filePath, html, 'utf8');
    return { saved: true, path: filePath };
  } catch (err) {
    return { saved: false, error: String(err) };
  }
});

// 供自动化截图/自测使用：渲染完成后若设置了 AISC_CAPTURE 环境变量则截图并退出
ipcMain.on('render:done', async (_e, simulated) => {
  if (!process.env.AISC_CAPTURE || !win || win.isDestroyed()) return;
  // 自动化测试：若设置了 AISC_UI_APPLY，则忽略本机结果渲染，只截取模拟设备估算结果
  if (process.env.AISC_UI_TEST && process.env.AISC_UI_APPLY && !simulated) return;
  setTimeout(async () => {
    try {
      if (win.isDestroyed()) return;
      if (process.env.AISC_REPORT) {
        const html = await win.webContents.executeJavaScript('window.__getReport ? window.__getReport() : ""');
        if (html) fs.writeFileSync(process.env.AISC_REPORT, html, 'utf8');
      }
      if (process.env.AISC_CAPTURE_FULL) {
        // 用 DevTools 协议截取整页（不受屏幕高度限制）
        win.webContents.debugger.attach('1.3');
        const metrics = await win.webContents.debugger.sendCommand('Page.getLayoutMetrics');
        const size = metrics.cssContentSize || metrics.contentSize;
        const shot = await win.webContents.debugger.sendCommand('Page.captureScreenshot', {
          format: 'png', captureBeyondViewport: true,
          clip: { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 },
        });
        fs.writeFileSync(process.env.AISC_CAPTURE, Buffer.from(shot.data, 'base64'));
        win.webContents.debugger.detach();
      } else {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.AISC_CAPTURE, img.toPNG());
      }
    } catch (e) { /* ignore */ }
    app.quit();
  }, 1400);
});

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { lastResult = null; });
