'use strict';
const { execFileSync } = require('child_process');
const os = require('os');
const { lookupGpu } = require('./gpudb');
const { lookupAppleChip, estimateCpuGflops, estimateRamBandwidth } = require('./chipdb');

function run(bin, args, timeout = 15000) {
  try {
    return execFileSync(bin, args, { timeout, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch (e) {
    return '';
  }
}

function runJson(bin, args, timeout = 20000) {
  const out = run(bin, args, timeout);
  if (!out) return null;
  try { return JSON.parse(out); } catch (e) { return null; }
}

function parseGB(str) {
  // "16 GB" / "1536 MB" / "2 GB"
  const m = String(str || '').match(/([\d.]+)\s*(GB|MB|TB)/i);
  if (!m) return 0;
  const v = parseFloat(m[1]);
  const u = m[2].toUpperCase();
  if (u === 'TB') return v * 1024;
  if (u === 'MB') return v / 1024;
  return v;
}

function parseGHz(str) {
  const m = String(str || '').match(/([\d.]+)\s*GHz/i);
  return m ? parseFloat(m[1]) : 0;
}

function detectMacOS(progress = () => {}) {
  const kernel = os.release();
  const productVersion = run('/usr/bin/sw_vers', ['-productVersion'], 5000);
  const sys = productVersion || kernel;
  progress('读取系统与硬件概览…');

  // ---- sysctl ----
  const sysctlOut = run('/usr/sbin/sysctl', ['-n', 'hw.model', 'hw.ncpu', 'hw.memsize', 'machdep.cpu.brand_string']);
  const lines = sysctlOut.split('\n');
  let modelId = lines[0] || '';
  let logicalFallback = parseInt(lines[1], 10) || os.cpus().length;
  let memBytes = parseInt(lines[2], 10) || os.totalmem();
  let cpuName = (lines[3] || '').trim();

  // ---- system_profiler ----
  progress('读取处理器与显卡信息…');
  let sp = runJson('/usr/sbin/system_profiler', ['-json', 'SPHardwareDataType', 'SPDisplaysDataType'], 25000) || {};
  const hw = (sp.SPHardwareDataType && sp.SPHardwareDataType[0]) || {};

  if (hw.machine_model) modelId = hw.machine_model;
  const machineName = hw.machine_name || '';
  const isLaptop = /book/i.test(machineName) || /^MacBook/i.test(modelId);
  let physicalCores = Number(hw.number_processors) || Math.max(1, Math.floor(logicalFallback / 2));
  let baseGHz = parseGHz(hw.current_processor_speed);
  if (!cpuName && hw.cpu_type) cpuName = hw.cpu_type;
  if (!baseGHz) baseGHz = parseGHz(cpuName);

  const isApple = /apple/i.test(cpuName);

  // ---- 内存 ----
  let memType = '';
  let memSpeed = 0;
  let memChannels = 2;
  const memInfo = runJson('/usr/sbin/system_profiler', ['-json', 'SPMemoryDataType'], 15000);
  try {
    const items = (memInfo && memInfo.SPMemoryDataType && memInfo.SPMemoryDataType[0] && memInfo.SPMemoryDataType[0]._items) || [];
    if (items.length) {
      memChannels = Math.max(1, items.length);
      memType = items[0].dimm_type || '';
      memSpeed = parseInt(items[0].dimm_speed, 10) || 0;
      const sum = items.reduce((a, it) => a + parseGB(it.dimm_size), 0);
      if (sum > 0.5) memBytes = sum * 1024 * 1024 * 1024;
    }
  } catch (e) { /* ignore */ }

  const totalGB = +(memBytes / 1024 ** 3).toFixed(1);

  // ---- 显卡 ----
  const gpuListRaw = (sp.SPDisplaysDataType || []);
  const gpus = [];
  const rawGpus = [];
  let gpuCoresDetected = 0;

  if (isApple) {
    const chip = lookupAppleChip(cpuName, 0) || null;
    // 新版 macOS 的 SPDisplays 可能给出 sppci_cores
    for (const g of gpuListRaw) {
      if (g.sppci_cores) gpuCoresDetected = Math.max(gpuCoresDetected, parseInt(g.sppci_cores, 10) || 0);
    }
    const chipInfo = lookupAppleChip(cpuName, gpuCoresDetected) || chip || { key: 'Apple Silicon', bw: 100, gpuCores: 8, gpuFp32: 3, aneTops: 15, cpuGF: 600 };
    const gpuName = `Apple ${chipInfo.key} GPU（${chipInfo.gpuCores} 核）`;
    gpus.push({
      vendor: 'apple', name: gpuName, rawName: cpuName, vramGB: 0, fp32: chipInfo.gpuFp32,
      fp16: +(chipInfo.gpuFp32 * 2).toFixed(2), bw: chipInfo.bw, igpu: true, unified: true, matched: true,
    });
    rawGpus.push(gpuName);
    return {
      platform: 'darwin',
      os: { name: 'macOS', version: sys, arch: process.arch === 'arm64' ? 'arm64 (Apple Silicon)' : 'x64 (Intel)' },
      machine: { model: modelId, name: machineName || 'Mac', isLaptop, isAppleSilicon: true },
      cpu: { name: cpuName.replace(/\s+/g, ' '), physicalCores, logicalCores: logicalFallback, baseGHz, arch: 'arm64', gflops: chipInfo.cpuGF },
      ram: { totalGB, type: 'Unified LPDDR5', speedMTs: 0, bandwidthGBs: chipInfo.bw, channels: 0, unified: true },
      npu: { name: 'Apple Neural Engine（16 核）', tops: chipInfo.aneTops, vendor: 'apple' },
      gpus,
      rawGpus,
      disk: readDisk('/'),
      appleChipKey: chipInfo.key,
    };
  }

  // ---- Intel Mac ----
  for (const g of gpuListRaw) {
    const name = g.sppci_model || g._name || '';
    if (!name || /kHW_/i.test(name)) continue;
    const vram = parseGB(g.spdisplays_vram || g.spdisplays_vram_shared || '');
    const info = lookupGpu(name, vram);
    if (info) {
      info.isLaptop = isLaptop;
      gpus.push(info);
      rawGpus.push({ name, reportedVram: g.spdisplays_vram || null, matched: info.matched });
    }
  }

  const ramBw = estimateRamBandwidth(memType, memSpeed, memChannels);
  // 核显带宽 = 系统内存带宽
  for (const g of gpus) {
    if (g.igpu && !g.bw) g.bw = ramBw;
    if (g.igpu && !g.unified) { g.unified = true; }
  }

  return {
    platform: 'darwin',
    os: { name: 'macOS', version: sys, arch: process.arch === 'arm64' ? 'arm64' : 'x64 (Intel)' },
    machine: { model: modelId, name: machineName || 'Mac', isLaptop, isAppleSilicon: false },
    cpu: {
      name: cpuName.replace(/\s+/g, ' '), physicalCores, logicalCores: logicalFallback, baseGHz,
      arch: 'x64', gflops: estimateCpuGflops(cpuName, physicalCores, baseGHz),
    },
    ram: { totalGB, type: memType || '', speedMTs: memSpeed, bandwidthGBs: ramBw, channels: memChannels, unified: false },
    npu: null,
    gpus,
    rawGpus,
    disk: readDisk('/'),
  };
}

function readDisk(mount) {
  try {
    const out = execFileSync('/bin/df', ['-k', mount], { encoding: 'utf8', timeout: 5000 });
    const lines = out.trim().split('\n');
    const parts = lines[lines.length - 1].split(/\s+/);
    const totalGB = +(parseInt(parts[1], 10) / 1024 / 1024).toFixed(1);
    const freeGB = +(parseInt(parts[3], 10) / 1024 / 1024).toFixed(1);
    return { totalGB, freeGB };
  } catch (e) { return { totalGB: 0, freeGB: 0 }; }
}

module.exports = { detectMacOS };
