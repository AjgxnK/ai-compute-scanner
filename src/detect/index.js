'use strict';
const { estimate } = require('../estimate');
const { fetchCatalog } = require('../catalog');
const pkg = require('../../package.json');

/**
 * 执行完整检测：读取硬件 -> 联网获取最新大模型榜单 -> 评估 AI 算力与模型适配
 * @param {(msg:string)=>void} progress
 * @param {{cacheFile?:string}} opts
 */
async function detectAll(progress = () => {}, opts = {}) {
  const platform = process.platform;
  let profile;
  if (platform === 'darwin') {
    progress('读取 macOS 硬件信息…');
    profile = require('./macos').detectMacOS(progress);
  } else if (platform === 'win32') {
    progress('读取 Windows 硬件信息…');
    profile = require('./windows').detectWindows(progress);
  } else {
    throw new Error(`当前系统 ${platform} 暂不支持`);
  }

  const catalog = await fetchCatalog({ onProgress: progress, cacheFile: opts.cacheFile || null });
  progress('评估 AI 算力与模型适配…');
  const est = estimate(profile, catalog);
  return {
    profile,
    estimate: est,
    catalog: est.catalog,
    catalogData: catalog,
    generatedAt: new Date().toISOString(),
    appVersion: pkg.version,
  };
}

module.exports = { detectAll };
