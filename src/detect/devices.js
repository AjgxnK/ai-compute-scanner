'use strict';
/**
 * 其他设备规格库：支持按名称搜索（如 "mac mini m6"、"MacBook Pro M4 Pro 48G"、"拯救者 4070"），
 * 选用其参考配置后生成与 detect 相同结构的硬件档案，交给 estimate 做算力与模型适配估算。
 * Apple 芯片规格来自 chipdb；未收录的芯片（如 M6）按代际规律推算并标注 estimated。
 */
const { resolveAppleChip, estimateAppleChip, estimateCpuGflops, estimateRamBandwidth, detectNpu } = require('./chipdb');
const { lookupGpu } = require('./gpudb');
const { detectCpuFromText } = require('./hardware');
const { smartSearch, fetchPageText, pickSpecPages } = require('../websearch');

// ---------------- Apple Silicon ----------------
const CHIP_GPU_OPTS = {
  'M1': [7, 8], 'M1 Pro': [14, 16], 'M1 Max': [24, 32], 'M1 Ultra': [48, 64],
  'M2': [8, 10], 'M2 Pro': [16, 19], 'M2 Max': [30, 38], 'M2 Ultra': [60, 76],
  'M3': [8, 10], 'M3 Pro': [14, 18], 'M3 Max': [30, 40], 'M3 Ultra': [60, 80],
  'M4': [8, 10], 'M4 Pro': [16, 20], 'M4 Max': [32, 40],
  'M5': [8, 10], 'M5 Pro': [16], 'M5 Max': [32, 40],
};
const CHIP_RAM_OPTS = {
  'M1': [8, 16], 'M1 Pro': [16, 32], 'M1 Max': [32, 64], 'M1 Ultra': [64, 128],
  'M2': [8, 16, 24], 'M2 Pro': [16, 32], 'M2 Max': [32, 64, 96], 'M2 Ultra': [64, 128, 192],
  'M3': [8, 16, 24], 'M3 Pro': [18, 36], 'M3 Max': [36, 48, 64, 128], 'M3 Ultra': [96, 256, 512],
  'M4': [16, 24, 32], 'M4 Pro': [24, 48, 64], 'M4 Max': [36, 48, 64, 128],
  'M5': [16, 24, 32], 'M5 Pro': [24, 48, 64], 'M5 Max': [36, 64, 128],
};
const CHIP_YEAR = { M1: 2020, M2: 2022, M3: 2023, M4: 2024, M5: 2025 };
const TIER_RAM_DEFAULT = {
  '': [16, 24, 32, 48],
  Pro: [24, 48, 64],
  Max: [36, 64, 128],
  Ultra: [96, 256, 512],
};

const APPLE_FAMILIES = [
  { id: 'mac-mini', name: 'Mac mini', category: '台式主机', isLaptop: false, aliases: ['mac mini', 'macmini', '迷你主机', '迷你'], chips: ['M1', 'M2', 'M4', 'M4 Pro'] },
  { id: 'macbook-air', name: 'MacBook Air', category: '轻薄本', isLaptop: true, aliases: ['macbook air', 'mba'], chips: ['M1', 'M2', 'M3', 'M4'] },
  { id: 'macbook-pro', name: 'MacBook Pro', category: '专业本', isLaptop: true, aliases: ['macbook pro', 'mbp'], chips: ['M1 Pro', 'M1 Max', 'M2 Pro', 'M2 Max', 'M3', 'M3 Pro', 'M3 Max', 'M4', 'M4 Pro', 'M4 Max', 'M5'] },
  { id: 'imac', name: 'iMac', category: '一体机', isLaptop: false, aliases: ['imac', '一体机'], chips: ['M1', 'M3', 'M4'] },
  { id: 'mac-studio', name: 'Mac Studio', category: '台式工作站', isLaptop: false, aliases: ['mac studio', 'studio'], chips: ['M1 Max', 'M1 Ultra', 'M2 Max', 'M2 Ultra', 'M3 Ultra', 'M4 Max'] },
  { id: 'mac-pro', name: 'Mac Pro', category: '台式工作站', isLaptop: false, aliases: ['mac pro', 'macpro'], chips: ['M2 Ultra'] },
];

// ---------------- Windows 参考机型（主流独显游戏本） ----------------
const WIN_DEVICES = [
  {
    id: 'legion-y9000p-2024', name: '联想 拯救者 Y9000P 2024', category: '游戏本', isLaptop: true,
    aliases: ['拯救者', 'y9000p', 'legion', '联想'],
    cpuName: 'Intel(R) Core(TM) i9-14900HX', cores: 24, ghz: 2.2,
    ram: [{ gb: 16, type: 'DDR5', speed: 5600 }, { gb: 32, type: 'DDR5', speed: 5600 }],
    gpus: [{ name: 'NVIDIA GeForce RTX 4060 Laptop GPU', vramGB: 8 }, { name: 'NVIDIA GeForce RTX 4070 Laptop GPU', vramGB: 8 }],
  },
  {
    id: 'rog-moba-2024', name: '华硕 ROG 魔霸新锐 2024', category: '游戏本', isLaptop: true,
    aliases: ['rog', '魔霸', '华硕', '玩家国度'],
    cpuName: 'Intel(R) Core(TM) i9-14900HX', cores: 24, ghz: 2.2,
    ram: [{ gb: 16, type: 'DDR5', speed: 5600 }, { gb: 32, type: 'DDR5', speed: 5600 }],
    gpus: [{ name: 'NVIDIA GeForce RTX 4060 Laptop GPU', vramGB: 8 }, { name: 'NVIDIA GeForce RTX 4070 Laptop GPU', vramGB: 8 }],
  },
  {
    id: 'alienware-m16-2024', name: '戴尔 外星人 m16 R2 2024', category: '游戏本', isLaptop: true,
    aliases: ['外星人', 'alienware', 'm16', '戴尔', 'dell'],
    cpuName: 'Intel(R) Core(TM) Ultra 7 155H', cores: 16, ghz: 1.4,
    npu: { name: 'Intel(R) AI Boost', tops: 11, vendor: 'intel' },
    ram: [{ gb: 32, type: 'DDR5', speed: 5600 }, { gb: 64, type: 'DDR5', speed: 5600 }],
    gpus: [{ name: 'NVIDIA GeForce RTX 4070 Laptop GPU', vramGB: 8 }, { name: 'NVIDIA GeForce RTX 4080 Laptop GPU', vramGB: 12 }],
  },
  {
    id: 'omen-10-2024', name: '惠普 暗影精灵 10 2024', category: '游戏本', isLaptop: true,
    aliases: ['暗影精灵', 'omen', '惠普', 'hp'],
    cpuName: 'Intel(R) Core(TM) i7-14650HX', cores: 16, ghz: 2.2,
    ram: [{ gb: 16, type: 'DDR5', speed: 5600 }, { gb: 32, type: 'DDR5', speed: 5600 }],
    gpus: [{ name: 'NVIDIA GeForce RTX 4060 Laptop GPU', vramGB: 8 }, { name: 'NVIDIA GeForce RTX 4070 Laptop GPU', vramGB: 8 }],
  },
  {
    id: 'diy-4090-2023', name: '组装台式机（RTX 4090，2023）', category: '台式主机', isLaptop: false,
    aliases: ['台式机', '台式', '组装机', 'diy', '主机', '4090'],
    cpuName: 'Intel(R) Core(TM) i9-13900K', cores: 24, ghz: 3.0,
    ram: [{ gb: 32, type: 'DDR5', speed: 5600 }, { gb: 64, type: 'DDR5', speed: 5600 }],
    gpus: [{ name: 'NVIDIA GeForce RTX 4090', vramGB: 24 }],
  },
  {
    id: 'diy-5090-2025', name: '组装台式机（RTX 5090，2025）', category: '台式主机', isLaptop: false,
    aliases: ['台式机', '台式', '组装机', 'diy', '主机', '5090'],
    cpuName: 'AMD Ryzen 7 9800X3D 8-Core Processor', cores: 8, ghz: 4.7,
    ram: [{ gb: 32, type: 'DDR5', speed: 6000 }, { gb: 64, type: 'DDR5', speed: 6000 }, { gb: 128, type: 'DDR5', speed: 6000 }],
    gpus: [{ name: 'NVIDIA GeForce RTX 5090', vramGB: 32 }],
  },
];

// ---------------- 搜索解析 ----------------
function compact(s) {
  return String(s || '').toLowerCase()
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[\s\-_·./\\()（）【】\[\]「」]+/g, '');
}

function parseChipQuery(low) {
  const m = low.match(/m(\d{1,2})\s*(ultra|max|pro)?/);
  if (!m) return null;
  const gen = parseInt(m[1], 10);
  if (!(gen >= 1 && gen <= 30)) return null;
  const tier = m[2] ? m[2][0].toUpperCase() + m[2].slice(1) : '';
  return { gen, tier, key: `M${gen}${tier ? ' ' + tier : ''}` };
}

function parseRamQuery(low) {
  const m = low.match(/(?:^|[^\d])(\d{1,3})\s*g(?:b)?(?![a-z])/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return n >= 4 && n <= 1024 ? n : null;
}

function yearOfChip(chipKey) {
  const gen = parseInt(String(chipKey).replace(/^M/i, ''), 10);
  if (CHIP_YEAR['M' + gen]) return CHIP_YEAR['M' + gen];
  return 2025 + Math.max(0, gen - 5);
}

function appleChipEntry(chipKey) {
  const spec = resolveAppleChip('Apple ' + chipKey, 0);
  if (!spec) return null;
  const gpuOpts = CHIP_GPU_OPTS[spec.key] || [spec.gpuCores];
  const ramOpts = CHIP_RAM_OPTS[spec.key] || TIER_RAM_DEFAULT[spec.key.replace(/^M\d+\s*/, '')] || TIER_RAM_DEFAULT[''];
  return {
    chipKey: spec.key,
    chipSpec: spec,
    gpuOpts: [...new Set(gpuOpts)].sort((a, b) => a - b),
    ramOpts: [...new Set(ramOpts)].sort((a, b) => a - b),
    expected: !!spec.estimated,
  };
}

function makeAppleResult(family, chipKey, { projected = false } = {}) {
  const entry = appleChipEntry(chipKey);
  if (!entry) return null;
  const est = entry.expected || projected;
  const year = yearOfChip(chipKey);
  const displayName = est
    ? `${family.name}（${chipKey} · 预估配置）`
    : `${family.name}（${chipKey}，${year}）`;
  return {
    id: `${family.id}-${compact(chipKey)}`,
    platform: 'darwin',
    name: displayName,
    family: family.name,
    chipKey: entry.chipKey,
    category: family.category,
    isLaptop: family.isLaptop,
    year,
    estimatedChip: !!entry.chipSpec.estimated,
    projected: !!projected,
    badge: est ? '未收录 · 按代际推算' : `${year} 款`,
    note: entry.chipSpec.note || '',
    // 供 UI 选配置
    chip: {
      key: entry.chipSpec.key, bw: entry.chipSpec.bw, gpuCores: entry.chipSpec.gpuCores,
      gpuFp32: entry.chipSpec.gpuFp32, aneTops: entry.chipSpec.aneTops, cpuGF: entry.chipSpec.cpuGF,
      cpuCores: entry.chipSpec.cpuCores || 10, estimated: !!entry.chipSpec.estimated,
    },
    ramOptions: entry.ramOpts,
    gpuCoreOptions: entry.gpuOpts,
    defaultRam: entry.ramOpts[0],
    defaultGpuCores: entry.gpuOpts[0],
  };
}

function winResultInfo(d) {
  const gpuOpts = d.gpus.map((g) => g.name);
  const ramOpts = d.ram.map((r) => r.gb);
  return {
    id: 'win:' + d.id,
    platform: 'win32',
    name: d.name,
    family: d.name,
    category: d.category,
    isLaptop: d.isLaptop,
    year: 2024,
    estimatedChip: false,
    projected: false,
    badge: '参考配置',
    note: '参考机型规格为常见出厂配置，实际以购买配置为准',
    cpuName: d.cpuName,
    ramDescOptions: d.ram.map((r) => `${r.gb}GB ${r.type}-${r.speed}`),
    gpuOptions: gpuOpts,
    ramOptions: ramOpts,
    defaultRam: ramOpts[0],
    defaultGpu: gpuOpts[0],
    gpus: d.gpus,
  };
}

/**
 * 搜索设备
 * @param {string} query 例如 "mac mini m6"、"mbp m4 pro 48g"、"拯救者 4070"
 * @returns {{query:string, results:object[], suggestions:string[]}}
 */
function searchDevices(query) {
  const raw = String(query || '').trim();
  const low = raw.toLowerCase();
  const q = compact(raw);
  const chipQ = parseChipQuery(low);
  const ramQ = parseRamQuery(low);
  const results = [];

  // ---- Apple 家族匹配 ----
  const matchedFamilies = [];
  for (const f of APPLE_FAMILIES) {
    if (f.aliases.some((a) => { const n = compact(a); return n && q.includes(n); })) matchedFamilies.push(f);
  }
  // 仅输入了芯片（如 "m6"、"m4 pro"）时，列出所有提供该芯片的家族（未收录代际则列出主流家族）
  if (!matchedFamilies.length && chipQ) {
    for (const f of APPLE_FAMILIES) {
      if (f.chips.includes(chipQ.key)) matchedFamilies.push(f);
    }
    if (!matchedFamilies.length) {
      const pool = ['macbook-pro', 'mac-mini', 'mac-studio', 'macbook-air', 'imac'];
      for (const f of APPLE_FAMILIES) if (pool.includes(f.id)) matchedFamilies.push(f);
    }
  }

  for (const f of matchedFamilies) {
    let chipKeys;
    if (chipQ) {
      if (f.chips.includes(chipQ.key)) chipKeys = [chipQ.key];
      else {
        // 该家族未收录此芯片：按代际推算生成一个“预估配置”
        const est = estimateAppleChip('Apple ' + chipQ.key);
        if (est) chipKeys = [chipQ.key];
        else chipKeys = [];
      }
    } else {
      // 未指定芯片：展示该家族全部已知芯片（新→旧，最多 6 个）
      chipKeys = [...f.chips].sort((a, b) => yearOfChip(b) - yearOfChip(a) || b.localeCompare(a)).slice(0, 6);
    }
    for (const k of chipKeys) {
      const projected = !!chipQ && !f.chips.includes(chipQ.key);
      const r = makeAppleResult(f, k, { projected });
      if (r) results.push(r);
    }
  }

  // ---- Windows 机型匹配 ----
  for (const d of WIN_DEVICES) {
    const hitName = compact(d.name).includes(q) || compact(d.id).includes(q) || d.aliases.some((a) => { const n = compact(a); return n && q.includes(n); });
    // 若查询里带 GPU 关键字（如 4070），也需命中该机型提供的显卡
    const gpuHit = /\b(4\d{3}|3\d{3}|50\d{2})\b/.test(low) ? d.gpus.some((g) => compact(g.name).includes(compact(raw.match(/\b(4\d{3}|3\d{3}|50\d{2})\b/)[0]))) : true;
    if (hitName && gpuHit) results.push(winResultInfo(d));
  }

  // GPU 单独搜索（如 "rtx 4070"）：给出带该显卡的 Windows 机型
  if (!results.length && /(rtx|gtx|rx|显卡|gpu)/.test(low)) {
    const num = (low.match(/(\d{4})/) || [])[1];
    for (const d of WIN_DEVICES) {
      if (!num || d.gpus.some((g) => g.name.includes(num))) results.push(winResultInfo(d));
    }
  }

  // 对 Apple 结果应用内存筛选：若指定了内存且不在选项内，则作为自定义项补充
  if (ramQ) {
    for (const r of results) {
      if (r.platform !== 'darwin') continue;
      if (!r.ramOptions.includes(ramQ)) r.ramOptions = [...r.ramOptions, ramQ].sort((a, b) => a - b);
      r.defaultRam = ramQ;
    }
  }

  return {
    query: raw,
    results,
    suggestions: results.length ? [] : ['mac mini m6', 'MacBook Pro M4 Pro 48G', 'Mac Studio M3 Ultra', '拯救者 4070'],
  };
}

// ---------------- 构造硬件档案 ----------------
function buildAppleProfile(deviceId, opts = {}) {
  // deviceId 形如 "mac-mini-m6" / "macbookpro-m4pro"
  const r = decodeAppleId(deviceId);
  if (!r) throw new Error(`未找到设备：${deviceId}`);
  return buildAppleProfileFor(deviceId, { ...r, ...(opts || {}) });
}

function buildAppleProfileFor(deviceId, { familyName, isLaptop, chipKey, ramGB, gpuCores, storageGB, webName } = {}) {
  const r = { familyName, isLaptop, chipKey: chipKey || decodeAppleId(deviceId)?.chipKey };
  if (!r.familyName || !r.chipKey) throw new Error(`未找到设备：${deviceId}`);
  const chip = resolveAppleChip('Apple ' + r.chipKey, 0);
  if (!chip) throw new Error(`无法识别芯片：${r.chipKey}`);
  const ram = Number(ramGB) || (CHIP_RAM_OPTS[chip.key] || [16])[0];
  const coresOpts = CHIP_GPU_OPTS[chip.key] || [chip.gpuCores];
  let cores = Number(gpuCores) || coresOpts[0];
  cores = Math.max(1, Math.min(cores, Math.max(...coresOpts, chip.gpuCores)));
  const tfPerCore = chip.tfPerCore || (chip.gpuFp32 / Math.max(1, chip.gpuCores));
  const gpuFp32 = +(cores * tfPerCore).toFixed(2);
  const cpuCores = chip.cpuCores || 10;
  const diskGB = Number(storageGB) || 512;
  const estChip = !!chip.estimated;

  return {
    platform: 'darwin',
    simulated: {
      deviceId, name: webName || (r.familyName + `（${chip.key}${estChip ? ' · 预估' : ''}）`),
      chipKey: chip.key, estimatedChip: estChip, ramGB: ram, gpuCores: cores,
      note: chip.note || '',
    },
    os: { name: 'macOS', version: '（模拟配置）', arch: 'arm64 (Apple Silicon)' },
    machine: { model: '', name: r.familyName, isLaptop: r.isLaptop, isAppleSilicon: true },
    cpu: { name: `Apple ${chip.key}`, physicalCores: cpuCores, logicalCores: cpuCores, baseGHz: 0, arch: 'arm64', gflops: chip.cpuGF },
    ram: { totalGB: ram, type: 'Unified LPDDR5', speedMTs: 0, bandwidthGBs: chip.bw, channels: 0, unified: true },
    npu: { name: 'Apple Neural Engine（16 核）', tops: chip.aneTops, vendor: 'apple' },
    gpus: [{
      vendor: 'apple', name: `Apple ${chip.key} GPU（${cores} 核）`, rawName: `Apple ${chip.key}`,
      vramGB: 0, fp32: gpuFp32, fp16: +(gpuFp32 * 2).toFixed(2), bw: chip.bw,
      igpu: true, unified: true, matched: !estChip, estimated: estChip,
    }],
    rawGpus: [`Apple ${chip.key} GPU（${cores} 核）`],
    disk: { totalGB: diskGB, freeGB: Math.round(diskGB * 0.5) },
    appleChipKey: chip.key,
  };
}

function decodeAppleId(deviceId) {
  // 由 id 反查家族与芯片，候选包括已知与预估芯片（M1–M30）
  const id = String(deviceId || '');
  for (const f of APPLE_FAMILIES) {
    if (!id.startsWith(f.id + '-')) continue;
    const rest = id.slice(f.id.length + 1);
    const m = rest.match(/^m(\d{1,2})(pro|max|ultra)?$/);
    if (!m) continue;
    const tier = m[2] ? m[2][0].toUpperCase() + m[2].slice(1) : '';
    return { family: f, familyName: f.name, isLaptop: f.isLaptop, chipKey: `M${parseInt(m[1], 10)}${tier ? ' ' + tier : ''}` };
  }
  return null;
}

function buildWindowsProfile(deviceId, { ramGB, gpuName, storageGB } = {}) {
  const d = WIN_DEVICES.find((x) => x.id === deviceId);
  if (!d) throw new Error(`未找到设备：${deviceId}`);
  const ramOpt = d.ram.find((r) => r.gb === Number(ramGB)) || d.ram[0];
  const gpuOpt = d.gpus.find((g) => g.name === gpuName) || d.gpus[0];
  const ramBw = estimateRamBandwidth(ramOpt.type, ramOpt.speed, 2);
  const gpu = lookupGpu(gpuOpt.name, gpuOpt.vramGB) || {
    vendor: /nvidia/i.test(gpuOpt.name) ? 'nvidia' : 'unknown', name: gpuOpt.name, vramGB: gpuOpt.vramGB,
    fp32: 20, fp16: 40, bw: 500, igpu: false, matched: false, estimated: true,
  };
  gpu.vramGB = gpuOpt.vramGB;
  gpu.name = gpuOpt.name;
  gpu.isLaptop = d.isLaptop;
  const npu = d.npu || detectNpu([], d.cpuName);
  const diskGB = Number(storageGB) || 1024;
  return {
    platform: 'win32',
    simulated: {
      deviceId, name: d.name + `（${gpuOpt.name.replace('NVIDIA GeForce ', '')}）`,
      chipKey: null, estimatedChip: !!gpu.estimated, ramGB: ramOpt.gb,
      gpuName: gpuOpt.name, note: '参考机型规格为常见出厂配置，实际以购买配置为准',
    },
    os: { name: 'Windows', version: 'Windows 11（模拟配置）', arch: '64 位' },
    machine: { model: '', name: d.name, isLaptop: d.isLaptop, isAppleSilicon: false },
    cpu: {
      name: d.cpuName, physicalCores: d.cores, logicalCores: d.cores * 2, baseGHz: d.ghz,
      arch: 'x64', gflops: estimateCpuGflops(d.cpuName, d.cores, d.ghz),
    },
    ram: { totalGB: ramOpt.gb, type: ramOpt.type, speedMTs: ramOpt.speed, bandwidthGBs: ramBw, channels: 2, unified: false },
    npu: npu || null,
    gpus: [gpu],
    rawGpus: [gpuOpt.name],
    disk: { totalGB: diskGB, freeGB: Math.round(diskGB * 0.5) },
  };
}

function buildProfile(deviceId, variant = {}) {
  if (String(deviceId || '').startsWith('win:')) return buildWindowsProfile(deviceId.slice(4), variant);
  return buildAppleProfile(deviceId, variant);
}


// ---------------- 网络整机解析（内置库未收录时实时联网） ----------------
function prettyDeviceName(q) {
  let s = String(q || '').trim().replace(/\s+/g, ' ');
  const rep = [
    [/macbook/gi, 'MacBook'], [/\bimac\b/gi, 'iMac'], [/\bmac\s*mini\b/gi, 'Mac mini'], [/\bmac\s*studio\b/gi, 'Mac Studio'],
    [/\bmac\s*pro\b/gi, 'Mac Pro'], [/thinkpad/gi, 'ThinkPad'], [/thinkbook/gi, 'ThinkBook'], [/\brog\b/gi, 'ROG'],
    [/\bpro\b/gi, 'Pro'], [/\bmax\b/gi, 'Max'], [/\bultra\b/gi, 'Ultra'], [/\bair\b/gi, 'Air'], [/\bsuper\b/gi, 'Super'],
    [/\brtx\b/gi, 'RTX'], [/\bgtx\b/gi, 'GTX'], [/\bplus\b/gi, 'Plus'],
  ];
  for (const [re, to] of rep) s = s.replace(re, to);
  // 剩余首字母小写的拉丁词大写（如 小新 pro → Pro；y9000p → Y9000p）
  s = s.replace(/(^|[\s\-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  return s;
}

function parseWebDevice(query, links) {
  const q = String(query || '').trim();
  const text = (links || []).map((l) => `${l.title || ''} ${l.snippet || ''}`).join(' ');
  const qlow = q.toLowerCase();
  const lowAll = (q + ' ' + text).toLowerCase();
  const isApple = /\bmac|apple|imac/.test(qlow) || /apple\s+m\d/.test(lowAll);
  const pretty = prettyDeviceName(q);

  if (isApple) {
    const qm = qlow.match(/\bm\s*(\d{1,2})\s*(pro|max|ultra)?\b/);
    const tm = text.match(/Apple\s*M\s*(\d{1,2})\s*(Pro|Max|Ultra)?\b/i);
    const am = text.match(/Apple\s*A\s*(\d{1,2})\s*(Pro|Max)?\b/i) || qlow.match(/\ba\s*(1\d)\s*(pro|max)?\b/);
    let chipKey = null;
    if (qm) chipKey = `M${parseInt(qm[1], 10)}${qm[2] ? ' ' + qm[2][0].toUpperCase() + qm[2].slice(1) : ''}`;
    else if (am) chipKey = `A${parseInt(am[1], 10)}${am[2] ? ' ' + am[2][0].toUpperCase() + am[2].slice(1) : ''}`;
    else if (tm) chipKey = `M${parseInt(tm[1], 10)}${tm[2] ? ' ' + tm[2][0].toUpperCase() + tm[2].slice(1) : ''}`;
    if (!chipKey) return null;
    const known = APPLE_FAMILIES.find((f) => f.aliases.some((a) => compact(a).includes(compact(q)) || compact(q).includes(compact(a))));
    const family = known || {
      id: slugify(q),
      name: pretty.replace(/\s*M\d{1,2}.*$/i, '').trim() || 'Mac',
      category: /book|air|pro/i.test(qlow) && /macbook/.test(qlow) ? '笔记本' : (/mini/.test(qlow) ? '迷你主机' : 'Mac 电脑'),
      isLaptop: /macbook|book/.test(qlow),
    };
    const projected = !(family.chips || []).includes(chipKey);
    const r = makeAppleResult(family, chipKey, { projected: true });
    if (!r) return null;
    r.id = 'web:apple:' + slugify(q) + '-' + compact(chipKey);
    r.name = `${pretty}（${r.chipKey} · 网络解析）`;
    r.badge = projected || r.estimatedChip ? '网络解析 · 按代际推算' : '网络解析 · 仅供参考';
    r.projected = true;
    r.estimatedChip = true;
    r.web = true;
    r.note = '该机型不在内置机型库中，芯片规格按代际规律推算，机型配置来自网络搜索结果，仅供参考';
    r.sources = links || [];
    return r;
  }

  // 通用 Windows / 其他品牌整机
  const cpu = detectCpuFromText(text) || detectCpuFromText(q);
  const gpuRe = /(?:NVIDIA\s+)?(?:GeForce\s+)?(?:RTX|GTX)[™®\s]*\d{3,4}\s*(?:Ti|SUPER|Laptop GPU|Laptop)?|(?:AMD\s+)?Radeon\s+RX[™®\s]*\d{3,4}\s*(?:XTX|XT|GRE|M)?|(?<![A-Za-z])RX\s*\d{3,4}\s*(?:XTX|XT|GRE)?|Arc\s+[AB]\d{3}/gi;
  let gpuRaw = null;
  const gm = text.match(gpuRe) || q.match(gpuRe);
  if (gm) {
    gpuRaw = gm[0].trim();
    // 同一页面可能列了多种显卡配置：取搜索结果里出现次数最多的型号
    const counts = {};
    for (const x of text.match(gpuRe) || []) { const k = x.replace(/[™®]/g, '').trim().replace(/\s+/g, ' '); counts[k] = (counts[k] || 0) + 1; }
    const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (best) gpuRaw = best[0];
  }
  const cat = (() => {
    if (/游戏本/.test(lowAll)) return '游戏本';
    if (/轻薄本|超极本|商务本|轻薄/.test(lowAll)) return '轻薄本';
    if (/迷你主机|mini\s*pc|\bnuc\b/.test(lowAll)) return '迷你主机';
    if (/一体机|all-in-one/.test(lowAll)) return '一体机';
    if (/笔记本|laptop|notebook/.test(lowAll)) return '笔记本';
    if (/台式|主机|工作站/.test(lowAll)) return '台式主机';
    return '整机';
  })();
  const isLaptop = /游戏本|轻薄本|笔记本/.test(cat);

  // 显卡规格：优先内置显卡库，未收录时看网页摘要里的显存
  let gpuName = null;
  if (gpuRaw) {
    let raw = gpuRaw.replace(/[™®]/g, '').replace(/\s+/g, ' ').trim();
    if (isLaptop && !/laptop|mobile/i.test(raw) && /rtx|gtx/i.test(raw)) raw += ' Laptop GPU';
    const g = lookupGpu(raw, 0);
    if (g) {
      const pfx = g.vendor === 'nvidia' ? 'NVIDIA GeForce ' : g.vendor === 'amd' ? 'AMD Radeon ' : g.vendor === 'intel' ? 'Intel ' : '';
      gpuName = /^papp/.test(pfx) ? raw : pfx + g.name;
    } else {
      gpuName = raw.replace(/\b\w/g, (c) => c.toUpperCase());
    }
  }

  // 内存容量选项：从网页中出现的 "xx GB" 容量归纳（8–256GB，排除显存/存储常见值干扰）
  const ramSet = new Set();
  const ramRe = /(?:内存|RAM|运存)[^\d]{0,10}(\d{2,3})\s*GB|(\d{2,3})\s*GB\s*(?:DDR\d|内存|RAM|LPDDR\d)/gi;
  for (const m of text.matchAll(ramRe)) {
    const n = parseInt(m[1] || m[2], 10);
    if ([8, 12, 16, 24, 32, 48, 64, 96, 128, 256].includes(n)) ramSet.add(n);
  }
  const qmRam = qlow.match(/(?:^|[^\d])(\d{2,3})\s*g(?:b)?(?![a-z])/);
  if (qmRam && [8, 12, 16, 24, 32, 48, 64, 96, 128, 256].includes(parseInt(qmRam[1], 10))) ramSet.add(parseInt(qmRam[1], 10));
  let ramOptions = [...ramSet].sort((a, b) => a - b);
  if (!ramOptions.length) ramOptions = isLaptop ? [16, 32, 64] : [16, 32, 64, 128];
  if (ramOptions.length === 1) ramOptions = [...new Set([...ramOptions, ramOptions[0] * 2].filter((v) => v <= 256))].sort((a, b) => a - b);
  const defaultRam = ramOptions.includes(32) ? 32 : (ramOptions.includes(16) ? 16 : ramOptions[0]);

  if (!cpu && !gpuName) return null; // 网页里没解析出任何可用硬件信息

  const gpuSpec = gpuName ? lookupGpu(gpuName, 0) : null;
  let gpuOptions = gpuName ? [gpuName] : [];
  const igpuName = cpu && cpu.igpuName ? normalizeIgpuName(cpu.igpuName) : null;
  if (!gpuOptions.length) gpuOptions = igpuName ? ['集成显卡', igpuName] : ['集成显卡'];
  else if (igpuName) gpuOptions = [...gpuOptions, igpuName];
  return {
    id: 'web:win:' + slugify(q),
    platform: 'win32',
    name: `${pretty}（网络解析配置）`,
    family: pretty,
    category: cat,
    isLaptop,
    year: 0,
    estimatedChip: true,
    projected: false,
    web: true,
    badge: '网络解析 · 仅供参考',
    note: '该机型不在内置机型库中，以下配置由网络搜索结果的标题 / 摘要（及规格页正文）自动解析，具体版本与地区配置可能有差异',
    cpuName: cpu ? cpu.name : 'Intel Core i7-13700K（未解析到处理器，按默认假设）',
    cpuCores: cpu ? cpu.cores : 16,
    cpuThreads: cpu ? cpu.threads : 24,
    ghz: cpu ? cpu.baseGHz : 3.4,
    cpuParsed: !!cpu,
    ramOptions,
    ramDescOptions: ramOptions.map((gb) => `${gb}GB DDR5`),
    gpuOptions: gpuOptions.length ? gpuOptions : ['集成显卡'],
    defaultRam,
    defaultGpu: (gpuOptions[0] && gpuOptions[0] !== '集成显卡') ? gpuOptions[0] : (igpuName || '集成显卡'),
    gpuVram: gpuSpec && gpuSpec.matched ? gpuSpec.vramGB : 0,
    hasDiscreteGpu: !!gpuName,
    sources: links || [],
  };
}

function normalizeIgpuName(name) {
  const n = String(name || '').trim();
  if (/^UHD\s*\d{3}$/i.test(n)) return n.replace(/^UHD/i, 'UHD Graphics');
  if (/^Iris/i.test(n) && !/\(核显\)/.test(n)) return n + ' (核显)';
  if (/^Intel Graphics/i.test(n) && !/\(核显\)/.test(n)) return n + ' (核显)';
  return n;
}

function slugify(s) { return String(s || '').trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-').replace(/^-|-$/g, '') || 'device'; }

/** 优先使用标题 / 摘要里真正提到该型号（如 "天选5"、"Y9000P"、"MacBook Neo"）的条目，避免被同名系列的其他代带偏 */
function focusLinks(q, links) {
  const raw = String(q || '').toLowerCase();
  const toks = new Set();
  for (const m of raw.matchAll(/[\u4e00-\u9fa5]+\d+/g)) toks.add(m[0]);
  for (const m of raw.matchAll(/\b[a-z]+\d+[a-z0-9]*\b/g)) toks.add(m[0]);
  for (const m of raw.matchAll(/\b[a-z]{4,}\b/g)) toks.add(m[0]);
  if (!toks.size) return links;
  const hit = links.filter((l) => {
    const t = `${l.title || ''} ${l.snippet || ''}`.toLowerCase().replace(/\s+/g, '');
    return [...toks].some((k) => t.includes(k));
  });
  return hit.length ? hit : links;
}

/**
 * 联网解析整机配置（内置库未收录时使用；永不抛错）
 * @param {string} query 例如 "天选5 Pro 2025"、"MacBook Neo"
 */
async function searchDevicesWeb(query) {
  const q = String(query || '').trim();
  if (!q) return { query: q, results: [], links: [] };
  const batches = await Promise.all([
    smartSearch(q, { limit: 6, timeoutMs: 4500 }),
    smartSearch(`${q} 参数`, { limit: 5, timeoutMs: 4500 }),
  ]);
  const links = [];
  for (const x of [...batches[0], ...batches[1]]) {
    if (!x || !x.url || links.some((y) => y.url === x.url)) continue;
    links.push(x);
    if (links.length >= 6) break;
  }
  let linkedSources = null;
  let focused = focusLinks(q, links);
  let item = focused.length ? parseWebDevice(q, focused) : null;
  // 没解析出来时，换更精炼的查询词（去掉年份 / 参数等后缀）再试一次
  if (!item) {
    const tries = [];
    const noYear = q.replace(/\s*(20\d\d)\s*$/, '').trim();
    if (noYear && noYear !== q) tries.push(noYear);
    const noTail = q.replace(/\s*(参数|配置|规格|价格|怎么样)\s*$/g, '').trim();
    if (noTail && noTail !== q && !tries.includes(noTail)) tries.push(noTail);
    for (const tq of tries) {
      const res = await smartSearch(tq, { limit: 6, timeoutMs: 4200 });
      const f = focusLinks(tq, res);
      const it = f.length ? parseWebDevice(tq, f) : null;
      if (it) {
        it.name = `${prettyDeviceName(q)}（网络解析配置）`;
        it.family = prettyDeviceName(q);
        it.id = 'web:win:' + slugify(q);
        links.length = 0;
        for (const l of res) { if (l && l.url && !links.some((y) => y.url === l.url)) links.push(l); }
        linkedSources = links.slice(0, 6);
        item = it; focused = f;
        break;
      }
    }
  }
  // 摘要信息不足（缺处理器，或游戏本没解析出独立显卡）时，抓一页规格页正文深挖
  if (links.length && (!item || !item.cpuParsed || (!item.hasDiscreteGpu && item.platform !== 'darwin'))) {
    const url = pickSpecPages(focused, 1)[0];
    if (url) {
      const page = await fetchPageText(url, { timeoutMs: 3200, maxChars: 20000 });
      if (page) {
        const item2 = parseWebDevice(q, [...focused, { title: '', snippet: page.slice(0, 12000), url, site: '' }]);
        if (item2 && (!item || (!item.cpuParsed && item2.cpuParsed))) item = item2;
      }
    }
  }
  const finalLinks = links.slice(0, 6);
  if (item && Array.isArray(linkedSources) && linkedSources.length) item.sources = finalLinks;
  return { query: q, results: item ? [item] : [], links: finalLinks };
}

function buildWebDeviceProfile(item, variant = {}) {
  if (!item) throw new Error('无效的整机信息');
  if (item.platform === 'darwin' && item.chip && item.chip.key) {
    const fam = APPLE_FAMILIES.find((f) => compact(item.name).startsWith(compact(f.name))) || { name: item.family || 'Mac', isLaptop: !!item.isLaptop };
    return buildAppleProfileFor(item.id, {
      familyName: fam.name, isLaptop: !!item.isLaptop, chipKey: item.chip.key,
      ramGB: variant.ramGB, gpuCores: variant.gpuCores, storageGB: variant.storageGB,
      webName: item.name.replace(/（[^）]*）/g, ''),
    });
  }
  const ramOptions = item.ramOptions && item.ramOptions.length ? item.ramOptions : [16, 32, 64];
  const ramGB = Number(variant.ramGB) || item.defaultRam || ramOptions[0];
  const ramBw = estimateRamBandwidth('DDR5', 5600, 2);
  const rawGpuName = variant.gpuName || item.defaultGpu || (item.gpuOptions && item.gpuOptions[0]) || '集成显卡';
  const gpuName = rawGpuName !== '集成显卡' ? normalizeIgpuName(rawGpuName) : rawGpuName;
  const storageGB = Number(variant.storageGB) || 1024;
  const cores = Math.max(2, Number(item.cpuCores) || 16);
  const threads = Math.max(cores, Number(item.cpuThreads) || (cores <= 8 ? cores * 2 : Math.round(cores * 1.5)));
  const ghz = Number(item.ghz) || 3.4;
  let gpus = [];
  if (gpuName && gpuName !== '集成显卡') {
    const g = lookupGpu(gpuName, item.gpuVram || 0) || {
      vendor: /nvidia/i.test(gpuName) ? 'nvidia' : 'unknown', name: gpuName, vramGB: item.gpuVram || 8,
      fp32: 15, fp16: 30, bw: 300, igpu: false, matched: false, estimated: true,
    };
    g.vramGB = item.gpuVram || g.vramGB;
    g.name = gpuName;
    g.isLaptop = !!item.isLaptop;
    g.matched = g.matched !== false && !g.estimated;
    gpus = [g];
  }
  return {
    platform: 'win32',
    simulated: {
      deviceId: item.id, name: `${item.name.replace(/（[^）]*）/g, '')}（${gpuName && gpuName !== '集成显卡' ? gpuName.replace(/^NVIDIA\s+(GeForce\s+)?/i, '') : '核显'}）`,
      chipKey: null, estimatedChip: true, ramGB, gpuName: gpuName && gpuName !== '集成显卡' ? gpuName : '',
      note: item.note || '配置来自网络搜索结果解析，仅供参考',
      sources: item.sources || [],
    },
    os: { name: 'Windows', version: 'Windows 11（模拟配置）', arch: '64 位' },
    machine: { model: '', name: item.family || item.name, isLaptop: !!item.isLaptop, isAppleSilicon: false },
    cpu: { name: item.cpuName, physicalCores: cores, logicalCores: threads, baseGHz: ghz, arch: 'x64', gflops: estimateCpuGflops(item.cpuName, cores, ghz) },
    ram: { totalGB: ramGB, type: 'DDR5', speedMTs: 5600, bandwidthGBs: ramBw, channels: 2, unified: false },
    npu: detectNpu([], item.cpuName),
    gpus,
    rawGpus: gpus.map((g) => g.name),
    disk: { totalGB: storageGB, freeGB: Math.round(storageGB * 0.5) },
  };
}

module.exports = { searchDevices, searchDevicesWeb, parseWebDevice, buildProfile, buildWebDeviceProfile, APPLE_FAMILIES, WIN_DEVICES };
