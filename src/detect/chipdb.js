'use strict';
/**
 * Apple Silicon 芯片规格表 + NPU(TOPS) 识别 + CPU GFLOPS 估算工具
 */

const APPLE_CHIPS = [
  { re: /apple m1 ultra/i, key: 'M1 Ultra', bw: 800, gpuCores: 64, gpuCoreDefault: 48, tfPerCore: 0.325, ane: 22, cpuGF: 2000 },
  { re: /apple m1 max/i, key: 'M1 Max', bw: 400, gpuCores: 32, gpuCoreDefault: 24, tfPerCore: 0.325, ane: 11, cpuGF: 1000 },
  { re: /apple m1 pro/i, key: 'M1 Pro', bw: 200, gpuCores: 16, gpuCoreDefault: 14, tfPerCore: 0.325, ane: 11, cpuGF: 800 },
  { re: /apple m1\b/i, key: 'M1', bw: 68.25, gpuCores: 8, gpuCoreDefault: 7, tfPerCore: 0.325, ane: 11, cpuGF: 550 },
  { re: /apple m2 ultra/i, key: 'M2 Ultra', bw: 800, gpuCores: 76, gpuCoreDefault: 60, tfPerCore: 0.36, ane: 31.6, cpuGF: 2400 },
  { re: /apple m2 max/i, key: 'M2 Max', bw: 400, gpuCores: 38, gpuCoreDefault: 30, tfPerCore: 0.36, ane: 15.8, cpuGF: 1200 },
  { re: /apple m2 pro/i, key: 'M2 Pro', bw: 200, gpuCores: 19, gpuCoreDefault: 16, tfPerCore: 0.36, ane: 15.8, cpuGF: 1000 },
  { re: /apple m2\b/i, key: 'M2', bw: 100, gpuCores: 10, gpuCoreDefault: 8, tfPerCore: 0.36, ane: 15.8, cpuGF: 650 },
  { re: /apple m3 ultra/i, key: 'M3 Ultra', bw: 800, gpuCores: 80, gpuCoreDefault: 60, tfPerCore: 0.41, ane: 36, cpuGF: 3000 },
  { re: /apple m3 max/i, key: 'M3 Max', bw: 400, bwLow: 300, gpuCores: 40, gpuCoreDefault: 30, tfPerCore: 0.41, ane: 18, cpuGF: 1500 },
  { re: /apple m3 pro/i, key: 'M3 Pro', bw: 150, gpuCores: 18, gpuCoreDefault: 14, tfPerCore: 0.41, ane: 18, cpuGF: 1300 },
  { re: /apple m3\b/i, key: 'M3', bw: 100, gpuCores: 10, gpuCoreDefault: 8, tfPerCore: 0.41, ane: 18, cpuGF: 800 },
  { re: /apple m4 max/i, key: 'M4 Max', bw: 546, bwLow: 410, gpuCores: 40, gpuCoreDefault: 32, tfPerCore: 0.43, ane: 38, cpuGF: 2000 },
  { re: /apple m4 pro/i, key: 'M4 Pro', bw: 273, gpuCores: 20, gpuCoreDefault: 16, tfPerCore: 0.43, ane: 38, cpuGF: 1700 },
  { re: /apple m4\b/i, key: 'M4', bw: 120, gpuCores: 10, gpuCoreDefault: 8, tfPerCore: 0.43, ane: 38, cpuGF: 1000 },
  { re: /apple m5 pro/i, key: 'M5 Pro', bw: 307, gpuCores: 16, gpuCoreDefault: 16, tfPerCore: 0.49, ane: 38, cpuGF: 1900 },
  { re: /apple m5 max/i, key: 'M5 Max', bw: 614, gpuCores: 40, gpuCoreDefault: 32, tfPerCore: 0.49, ane: 38, cpuGF: 2300 },
  { re: /apple m5\b/i, key: 'M5', bw: 153, gpuCores: 10, gpuCoreDefault: 8, tfPerCore: 0.49, ane: 38, cpuGF: 1100 },
];

/** 根据 CPU 品牌串匹配 Apple 芯片；不是 Apple 则返回 null */
function lookupAppleChip(cpuName, gpuCoresDetected) {
  const name = String(cpuName || '');
  for (const c of APPLE_CHIPS) {
    if (c.re.test(name)) {
      let gpuCores = c.gpuCoreDefault;
      if (Number.isFinite(gpuCoresDetected) && gpuCoresDetected > 0) gpuCores = Math.min(gpuCoresDetected, c.gpuCores);
      let bw = c.bw;
      if (c.key === 'M3 Max') bw = gpuCores >= 38 ? 400 : 300;
      if (c.key === 'M4 Max') bw = gpuCores >= 39 ? 546 : 410;
      return {
        key: c.key,
        bw,
        gpuCores,
        gpuFp32: +(gpuCores * c.tfPerCore).toFixed(2),
        aneTops: c.ane,
        cpuGF: c.cpuGF,
      };
    }
  }
  return null;
}

/**
 * 根据 CPU 名称 + 核心数 + 主频估算 x86 CPU 的 FP32 算力 (GFLOPS)。
 * 假设每核每周期 2×FMA(256bit AVX2) = 32 FLOP/cycle，再乘 0.8 的持续效率系数与 1.15 的睿频系数。
 */
function estimateCpuGflops(cpuName, cores, baseGHz) {
  const name = String(cpuName || '');
  let f = baseGHz;
  if (!(f > 0.5)) {
    const m = name.match(/@\s*([\d.]+)\s*ghz/i);
    f = m ? parseFloat(m[1]) : 2.5;
  }
  let flopPerCycle = 32;
  let ia = /intel/i.test(name);
  if (ia) {
    // 2020 年后的 Intel 桌面/移动端普遍有 AVX-512(部分被屏蔽)，这里仍按 AVX2 保守估算
    if (/core\s*ultra|i[3579]-1[1-4]\d{2,3}|i[3579]-12\d{2,3}/i.test(name)) flopPerCycle = 32;
  }
  const c = Math.max(1, cores || 4);
  return Math.round(c * flopPerCycle * f * 1.15 * 0.85);
}

/**
 * 识别 NPU 并给出近似 TOPS。
 * @param {string[]} names 设备名列表（如 "Intel(R) AI Boost" / "NPU Compute Accelerator Device" / "Hexagon" ...）
 * @param {string} cpuName
 */
function detectNpu(names, cpuName) {
  const list = (names || []).filter(Boolean);
  const cpu = String(cpuName || '');
  for (const n of list) {
    const s = n.toLowerCase();
    if (/intel.*(ai boost|npu)/.test(s) || /ai boost/.test(s)) {
      const tops = /core\s*ultra.*(200|lunar)/i.test(cpu) || /lunar/i.test(s) ? 48 : (/core\s*ultra/i.test(cpu) ? 13 : 11);
      return { name: n, tops, vendor: 'intel' };
    }
    if (/amd.*(xdna|ryzen ai|ipu)|xdna/.test(s)) {
      const tops = /ryzen ai (max|300)|ai\s*300/i.test(cpu) ? 50 : 16;
      return { name: n, tops, vendor: 'amd' };
    }
    if (/qualcomm.*(hexagon|npu)|hexagon/.test(s)) return { name: n, tops: 45, vendor: 'qualcomm' };
    if (/ascend|davinci|huawei/i.test(s)) return { name: n, tops: 0, vendor: 'huawei' };
  }
  return null;
}

/** 根据内存类型/频率/通道数估算带宽 GB/s */
function estimateRamBandwidth(type, speedMTs, channels) {
  const t = String(type || '').toUpperCase();
  const ch = Math.max(1, channels || 2);
  let sp = Number(speedMTs) || 0;
  if (!(sp > 100)) {
    if (/LPDDR5X/.test(t)) sp = 8533;
    else if (/LPDDR5/.test(t)) sp = 6400;
    else if (/LPDDR4/.test(t)) sp = 4266;
    else if (/DDR5/.test(t)) sp = 5600;
    else if (/DDR4/.test(t)) sp = 3200;
    else if (/DDR3/.test(t)) sp = 1600;
    else sp = 3200;
  }
  // 带宽 = 通道数 × 等效频率(MT/s) × 8B
  return +((ch * sp * 8) / 1000).toFixed(1);
}

/**
 * 对规格表中尚未收录的 Apple 芯片（如 M6、M6 Pro）按代际规律推算规格。
 * 以 M5 各档位为基线，每代（d 代）：带宽 ×1.27^d、每 GPU 核心算力 ×1.10^d、ANE ×1.15^d、CPU ×1.12^d。
 * 返回结果带 estimated: true，调用方应提示“未收录·估算”。
 */
const APPLE_TIER_BASE = {
  '': { bw: 153, gpuCores: 10, tfPerCore: 0.49, ane: 38, cpuGF: 1100, cpuCores: 10 },
  Pro: { bw: 307, gpuCores: 20, tfPerCore: 0.49, ane: 38, cpuGF: 1900, cpuCores: 12 },
  Max: { bw: 614, gpuCores: 40, tfPerCore: 0.49, ane: 38, cpuGF: 2300, cpuCores: 16 },
  Ultra: { bw: 1228, gpuCores: 80, tfPerCore: 0.49, ane: 38, cpuGF: 4600, cpuCores: 32 },
};

function estimateAppleChip(cpuName) {
  // A 系列（如 A18 Pro，出现在入门 Mac / iPad 上）：不在 M 系列规格表内，按手机级统一内存芯片保守估算
  const a = String(cpuName || '').match(/apple\s+a(\d{1,2})\s*(pro|max)?/i);
  if (a) {
    const gen = parseInt(a[1], 10);
    const rawA = a[2] ? a[2].toLowerCase() : '';
    const tierA = rawA ? rawA[0].toUpperCase() + rawA.slice(1) : '';
    const keyA = `A${gen}${tierA ? ' ' + tierA : ''}`;
    const baseA = tierA ? { bw: 68, gpuCores: 6, tfPerCore: 0.36, ane: 35, cpuGF: 420, cpuCores: 6 } : { bw: 52, gpuCores: 5, tfPerCore: 0.30, ane: 25, cpuGF: 300, cpuCores: 6 };
    const step = Math.max(0, gen - 18);
    const bwA = +(baseA.bw * Math.pow(1.08, step)).toFixed(1);
    const tfA = +(baseA.tfPerCore * Math.pow(1.06, step)).toFixed(3);
    return {
      key: keyA, bw: bwA, gpuCores: baseA.gpuCores, gpuFp32: +(baseA.gpuCores * tfA).toFixed(2),
      aneTops: +(baseA.ane * Math.pow(1.06, step)).toFixed(1), cpuGF: Math.round(baseA.cpuGF * Math.pow(1.06, step)),
      cpuCores: baseA.cpuCores, tfPerCore: tfA, estimated: true,
      note: `规格表未收录 ${keyA}（A 系列芯片），按手机 / 平板的统一内存架构保守估算，带宽与 GPU 算力可能与实际有差异，仅供估算参考`,
    };
  }
  const m = String(cpuName || '').match(/apple\s+m(\d+)\s*(ultra|max|pro)?/i);
  if (!m) return null;
  const gen = parseInt(m[1], 10);
  if (!(gen >= 1 && gen <= 30)) return null;
  const raw = m[2] ? m[2].toLowerCase() : '';
  const tier = raw ? raw[0].toUpperCase() + raw.slice(1) : '';
  const base = APPLE_TIER_BASE[tier];
  if (!base) return null;
  // 已知最高代际（M5），之后按代际增长推算；低于或等于已知代但档位缺失（如 M5 Ultra 未收录）时同样按基线推算
  const d = Math.max(0, gen - 5);
  const bw = +(base.bw * Math.pow(1.27, d)).toFixed(1);
  const tfPerCore = +(base.tfPerCore * Math.pow(1.10, d)).toFixed(3);
  const gpuCores = base.gpuCores;
  const aneTops = +(base.ane * Math.pow(1.15, d)).toFixed(1);
  const cpuGF = Math.round(base.cpuGF * Math.pow(1.12, d));
  const key = `M${gen}${tier ? ' ' + tier : ''}`;
  return {
    key, bw, gpuCores, gpuFp32: +(gpuCores * tfPerCore).toFixed(2), aneTops, cpuGF,
    cpuCores: base.cpuCores, tfPerCore, estimated: true,
    note: `规格表未收录 ${key}，以上代（M5 系列）为基线、按代际规律推算，仅供估算参考`,
  };
}

/** 先查规格表，未命中再按代际推算；均失败返回 null */
function resolveAppleChip(cpuName, gpuCoresDetected) {
  const known = lookupAppleChip(cpuName, gpuCoresDetected);
  if (known) return { ...known, tfPerCore: known.gpuFp32 / Math.max(1, known.gpuCores), estimated: false };
  const est = estimateAppleChip(cpuName);
  if (est && Number.isFinite(gpuCoresDetected) && gpuCoresDetected > 0) {
    est.gpuCores = Math.min(gpuCoresDetected, est.gpuCores * 2);
    est.gpuFp32 = +(est.gpuCores * est.tfPerCore).toFixed(2);
  }
  return est;
}

module.exports = { lookupAppleChip, resolveAppleChip, estimateAppleChip, APPLE_TIER_BASE, estimateCpuGflops, detectNpu, estimateRamBandwidth };
