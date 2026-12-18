'use strict';
/**
 * 硬件搜索（显卡 / 处理器）：内置规格库匹配 + 联网搜索核对 / 深挖网页补全 + 信息源链接。
 * 搜索输入示例：rtx4060、rtx pro 6000、i9 14900k、英特尔 i9 14900k、ryzen 7 9800x3d、5060、arc b580。
 */
const { lookupGpu, detectVendor } = require('./gpudb');
const { estimateCpuGflops } = require('./chipdb');
const { smartSearch, fetchPageText, pickSpecPages } = require('../websearch');

// ---------- 处理器规格表（常见型号，离线可用） ----------
// [匹配正则, 名称, 核心数, 线程数, 基础频率 GHz, 核显名或 null]
const CPU_PRESETS = [
  // Intel 14 代桌面
  [/i9[-\s]?14900kf/, 'Intel Core i9-14900KF', 24, 32, 3.2, null],
  [/i9[-\s]?14900ks?\b/, 'Intel Core i9-14900K', 24, 32, 3.2, 'UHD 770'],
  [/i7[-\s]?14700kf/, 'Intel Core i7-14700KF', 20, 28, 3.4, null],
  [/i7[-\s]?14700ks?\b/, 'Intel Core i7-14700K', 20, 28, 3.4, 'UHD 770'],
  [/i5[-\s]?14600kf/, 'Intel Core i5-14600KF', 14, 20, 3.5, null],
  [/i5[-\s]?14600ks?\b/, 'Intel Core i5-14600K', 14, 20, 3.5, 'UHD 770'],
  [/i5[-\s]?14500/, 'Intel Core i5-14500', 14, 20, 2.6, 'UHD 770'],
  [/i5[-\s]?14490f/, 'Intel Core i5-14490F', 10, 16, 2.8, null],
  [/i5[-\s]?14400f/, 'Intel Core i5-14400F', 10, 16, 2.5, null],
  [/i5[-\s]?14400/, 'Intel Core i5-14400', 10, 16, 2.5, 'UHD 730'],
  [/i3[-\s]?14100f/, 'Intel Core i3-14100F', 4, 8, 3.5, null],
  [/i3[-\s]?14100/, 'Intel Core i3-14100', 4, 8, 3.5, 'UHD 730'],
  // Intel 13 代桌面
  [/i9[-\s]?13900ks/, 'Intel Core i9-13900KS', 24, 32, 3.2, 'UHD 770'],
  [/i9[-\s]?13900kf/, 'Intel Core i9-13900KF', 24, 32, 3.0, null],
  [/i9[-\s]?13900k/, 'Intel Core i9-13900K', 24, 32, 3.0, 'UHD 770'],
  [/i7[-\s]?13790f/, 'Intel Core i7-13790F', 16, 24, 3.4, null],
  [/i7[-\s]?13700kf/, 'Intel Core i7-13700KF', 16, 24, 3.4, null],
  [/i7[-\s]?13700k/, 'Intel Core i7-13700K', 16, 24, 3.4, 'UHD 770'],
  [/i7[-\s]?13700f/, 'Intel Core i7-13700F', 16, 24, 2.1, null],
  [/i7[-\s]?13700\b/, 'Intel Core i7-13700', 16, 24, 2.1, 'UHD 770'],
  [/i5[-\s]?13600kf/, 'Intel Core i5-13600KF', 14, 20, 3.5, null],
  [/i5[-\s]?13600k/, 'Intel Core i5-13600K', 14, 20, 3.5, 'UHD 770'],
  [/i5[-\s]?13490f/, 'Intel Core i5-13490F', 10, 16, 2.5, null],
  [/i5[-\s]?13400f/, 'Intel Core i5-13400F', 10, 16, 2.5, null],
  [/i5[-\s]?13400/, 'Intel Core i5-13400', 10, 16, 2.5, 'UHD 730'],
  [/i3[-\s]?13100f/, 'Intel Core i3-13100F', 4, 8, 3.4, null],
  [/i3[-\s]?13100/, 'Intel Core i3-13100', 4, 8, 3.4, 'UHD 730'],
  // Intel 12 代桌面
  [/i9[-\s]?12900ks/, 'Intel Core i9-12900KS', 16, 24, 3.4, 'UHD 770'],
  [/i9[-\s]?12900kf/, 'Intel Core i9-12900KF', 16, 24, 3.2, null],
  [/i9[-\s]?12900k/, 'Intel Core i9-12900K', 16, 24, 3.2, 'UHD 770'],
  [/i9[-\s]?12900f/, 'Intel Core i9-12900F', 16, 24, 2.4, null],
  [/i9[-\s]?12900\b/, 'Intel Core i9-12900', 16, 24, 2.4, 'UHD 770'],
  [/i7[-\s]?12700kf/, 'Intel Core i7-12700KF', 12, 20, 3.6, null],
  [/i7[-\s]?12700k/, 'Intel Core i7-12700K', 12, 20, 3.6, 'UHD 770'],
  [/i7[-\s]?12700f/, 'Intel Core i7-12700F', 12, 20, 2.1, null],
  [/i7[-\s]?12700\b/, 'Intel Core i7-12700', 12, 20, 2.1, 'UHD 770'],
  [/i5[-\s]?12600kf/, 'Intel Core i5-12600KF', 10, 16, 3.7, null],
  [/i5[-\s]?12600k/, 'Intel Core i5-12600K', 10, 16, 3.7, 'UHD 770'],
  [/i5[-\s]?12600\b/, 'Intel Core i5-12600', 6, 12, 3.3, 'UHD 770'],
  [/i5[-\s]?12490f/, 'Intel Core i5-12490F', 6, 12, 3.0, null],
  [/i5[-\s]?12400f/, 'Intel Core i5-12400F', 6, 12, 2.5, null],
  [/i5[-\s]?12400/, 'Intel Core i5-12400', 6, 12, 2.5, 'UHD 730'],
  [/i3[-\s]?12100f/, 'Intel Core i3-12100F', 4, 8, 3.3, null],
  [/i3[-\s]?12100/, 'Intel Core i3-12100', 4, 8, 3.3, 'UHD 730'],
  // Intel 移动端 HX / H 系列
  [/i9[-\s]?14900hx/, 'Intel Core i9-14900HX', 24, 32, 2.2, 'UHD 770'],
  [/i7[-\s]?14700hx/, 'Intel Core i7-14700HX', 20, 28, 2.1, 'UHD 770'],
  [/i7[-\s]?14650hx/, 'Intel Core i7-14650HX', 16, 24, 2.2, 'UHD 770'],
  [/i5[-\s]?14500hx/, 'Intel Core i5-14500HX', 14, 20, 2.6, 'UHD 770'],
  [/i9[-\s]?13980hx/, 'Intel Core i9-13980HX', 24, 32, 2.2, 'UHD 770'],
  [/i9[-\s]?13900hx/, 'Intel Core i9-13900HX', 24, 32, 2.2, 'UHD 770'],
  [/i7[-\s]?13850hx/, 'Intel Core i7-13850HX', 20, 28, 2.1, 'UHD 770'],
  [/i7[-\s]?13700hx/, 'Intel Core i7-13700HX', 16, 24, 2.1, 'UHD 770'],
  [/i7[-\s]?13650hx/, 'Intel Core i7-13650HX', 14, 20, 2.6, 'UHD 770'],
  [/i5[-\s]?13500hx/, 'Intel Core i5-13500HX', 14, 20, 2.5, 'UHD 770'],
  [/i9[-\s]?12900hx/, 'Intel Core i9-12900HX', 16, 24, 2.3, 'UHD 770'],
  [/i7[-\s]?12800hx/, 'Intel Core i7-12800HX', 16, 24, 2.0, 'UHD 770'],
  [/i7[-\s]?12700h\b/, 'Intel Core i7-12700H', 14, 20, 2.3, 'Iris Xe (核显)'],
  [/i5[-\s]?12500h\b/, 'Intel Core i5-12500H', 12, 16, 2.5, 'Iris Xe (核显)'],
  [/i7[-\s]?13700h\b/, 'Intel Core i7-13700H', 14, 20, 2.4, 'Iris Xe (核显)'],
  [/i7[-\s]?13620h\b/, 'Intel Core i7-13620H', 10, 16, 2.4, 'UHD 770'],
  [/i5[-\s]?13500h\b/, 'Intel Core i5-13500H', 12, 16, 2.6, 'Iris Xe (核显)'],
  [/i5[-\s]?13420h\b/, 'Intel Core i5-13420H', 8, 12, 2.1, 'UHD 770'],
  [/i9[-\s]?11900k/, 'Intel Core i9-11900K', 8, 16, 3.5, 'UHD 750'],
  [/i7[-\s]?11700k/, 'Intel Core i7-11700K', 8, 16, 3.6, 'UHD 750'],
  [/i5[-\s]?11400f?/, 'Intel Core i5-11400', 6, 12, 2.6, 'UHD 730'],
  [/i5[-\s]?10400f?/, 'Intel Core i5-10400', 6, 12, 2.9, 'UHD 630'],
  // Intel Core Ultra（Arrow Lake / Meteor Lake / Lunar Lake）
  [/ultra\s*9\s*285k/, 'Intel Core Ultra 9 285K', 24, 24, 3.7, 'Intel Graphics'],
  [/ultra\s*7\s*265kf/, 'Intel Core Ultra 7 265KF', 20, 20, 3.9, null],
  [/ultra\s*7\s*265k/, 'Intel Core Ultra 7 265K', 20, 20, 3.9, 'Intel Graphics'],
  [/ultra\s*5\s*245kf/, 'Intel Core Ultra 5 245KF', 14, 14, 4.2, null],
  [/ultra\s*5\s*245k/, 'Intel Core Ultra 5 245K', 14, 14, 4.2, 'Intel Graphics'],
  [/ultra\s*9\s*288v/, 'Intel Core Ultra 9 288V', 8, 8, 3.3, 'Intel Arc 140V (核显)'],
  [/ultra\s*7\s*268v/, 'Intel Core Ultra 7 268V', 8, 8, 2.2, 'Intel Arc 140V (核显)'],
  [/ultra\s*7\s*256v/, 'Intel Core Ultra 7 256V', 8, 8, 2.2, 'Intel Arc 140V (核显)'],
  [/ultra\s*7\s*258v/, 'Intel Core Ultra 7 258V', 8, 8, 2.2, 'Intel Arc 140V (核显)'],
  [/ultra\s*5\s*226v/, 'Intel Core Ultra 5 226V', 8, 8, 2.1, 'Intel Arc 130V (核显)'],
  [/ultra\s*5\s*228v/, 'Intel Core Ultra 5 228V', 8, 8, 2.1, 'Intel Arc 130V (核显)'],
  [/ultra\s*9\s*285h/, 'Intel Core Ultra 9 285H', 16, 16, 2.9, 'Intel Graphics'],
  [/ultra\s*7\s*265h/, 'Intel Core Ultra 7 265H', 16, 16, 2.8, 'Intel Graphics'],
  [/ultra\s*5\s*225h/, 'Intel Core Ultra 5 225H', 14, 14, 1.7, 'Intel Graphics'],
  [/ultra\s*9\s*185h/, 'Intel Core Ultra 9 185H', 16, 22, 2.3, 'Intel Graphics'],
  [/ultra\s*7\s*155h/, 'Intel Core Ultra 7 155H', 16, 22, 1.4, 'Intel Graphics'],
  [/ultra\s*5\s*125h/, 'Intel Core Ultra 5 125H', 14, 18, 1.2, 'Intel Graphics'],
  // AMD Ryzen 7000 / 9000 桌面
  [/ryzen\s*9\s*9950x3d/, 'AMD Ryzen 9 9950X3D', 16, 32, 4.3, 'Radeon Graphics (核显)'],
  [/ryzen\s*9\s*9950x/, 'AMD Ryzen 9 9950X', 16, 32, 4.3, 'Radeon Graphics (核显)'],
  [/ryzen\s*9\s*9900x3d/, 'AMD Ryzen 9 9900X3D', 12, 24, 4.4, 'Radeon Graphics (核显)'],
  [/ryzen\s*9\s*9900x/, 'AMD Ryzen 9 9900X', 12, 24, 4.4, 'Radeon Graphics (核显)'],
  [/ryzen\s*7\s*9800x3d/, 'AMD Ryzen 7 9800X3D', 8, 16, 4.7, 'Radeon Graphics (核显)'],
  [/ryzen\s*7\s*9700x/, 'AMD Ryzen 7 9700X', 8, 16, 3.8, 'Radeon Graphics (核显)'],
  [/ryzen\s*5\s*9600x/, 'AMD Ryzen 5 9600X', 6, 12, 3.9, 'Radeon Graphics (核显)'],
  [/ryzen\s*9\s*7950x3d/, 'AMD Ryzen 9 7950X3D', 16, 32, 4.2, 'Radeon Graphics (核显)'],
  [/ryzen\s*9\s*7950x/, 'AMD Ryzen 9 7950X', 16, 32, 4.5, 'Radeon Graphics (核显)'],
  [/ryzen\s*9\s*7900x3d/, 'AMD Ryzen 9 7900X3D', 12, 24, 4.4, 'Radeon Graphics (核显)'],
  [/ryzen\s*9\s*7900x/, 'AMD Ryzen 9 7900X', 12, 24, 4.7, 'Radeon Graphics (核显)'],
  [/ryzen\s*9\s*7900\b/, 'AMD Ryzen 9 7900', 12, 24, 3.7, 'Radeon Graphics (核显)'],
  [/ryzen\s*7\s*7800x3d/, 'AMD Ryzen 7 7800X3D', 8, 16, 4.2, 'Radeon Graphics (核显)'],
  [/ryzen\s*7\s*7700x/, 'AMD Ryzen 7 7700X', 8, 16, 4.5, 'Radeon Graphics (核显)'],
  [/ryzen\s*7\s*7700\b/, 'AMD Ryzen 7 7700', 8, 16, 3.8, 'Radeon Graphics (核显)'],
  [/ryzen\s*5\s*7600x3d/, 'AMD Ryzen 5 7600X3D', 6, 12, 4.1, 'Radeon Graphics (核显)'],
  [/ryzen\s*5\s*7600/, 'AMD Ryzen 5 7600', 6, 12, 3.8, 'Radeon Graphics (核显)'],
  [/ryzen\s*5\s*7500f/, 'AMD Ryzen 5 7500F', 6, 12, 3.7, null],
  // AMD Ryzen 5000 / 3000 桌面
  [/ryzen\s*9\s*5950x/, 'AMD Ryzen 9 5950X', 16, 32, 3.4, null],
  [/ryzen\s*9\s*5900x/, 'AMD Ryzen 9 5900X', 12, 24, 3.7, null],
  [/ryzen\s*7\s*5800x3d/, 'AMD Ryzen 7 5800X3D', 8, 16, 3.4, null],
  [/ryzen\s*7\s*5800x/, 'AMD Ryzen 7 5800X', 8, 16, 3.8, null],
  [/ryzen\s*7\s*5700x3d/, 'AMD Ryzen 7 5700X3D', 8, 16, 3.0, null],
  [/ryzen\s*7\s*5700x/, 'AMD Ryzen 7 5700X', 8, 16, 3.4, null],
  [/ryzen\s*5\s*5600x3d/, 'AMD Ryzen 5 5600X3D', 6, 12, 3.3, null],
  [/ryzen\s*5\s*5600x?/, 'AMD Ryzen 5 5600X', 6, 12, 3.7, null],
  [/ryzen\s*5\s*5500/, 'AMD Ryzen 5 5500', 6, 12, 3.6, null],
  [/ryzen\s*5\s*3600/, 'AMD Ryzen 5 3600', 6, 12, 3.6, null],
  // AMD 移动端 / Ryzen AI
  [/ryzen\s*9\s*9955hx3d/, 'AMD Ryzen 9 9955HX3D', 16, 32, 2.5, 'Radeon Graphics (核显)'],
  [/ryzen\s*9\s*9955hx/, 'AMD Ryzen 9 9955HX', 16, 32, 2.5, 'Radeon Graphics (核显)'],
  [/ryzen\s*9\s*8945hx/, 'AMD Ryzen 9 8945HX', 16, 32, 2.5, 'Radeon Graphics (核显)'],
  [/ryzen\s*9\s*7945hx3d/, 'AMD Ryzen 9 7945HX3D', 16, 32, 2.3, 'Radeon Graphics (核显)'],
  [/ryzen\s*9\s*7945hx/, 'AMD Ryzen 9 7945HX', 16, 32, 2.5, 'Radeon Graphics (核显)'],
  [/ryzen\s*7\s*7845hx/, 'AMD Ryzen 7 7845HX', 12, 24, 3.0, 'Radeon Graphics (核显)'],
  [/ryzen\s*9\s*8945hs/, 'AMD Ryzen 9 8945HS', 8, 16, 4.0, 'Radeon 780M (核显)'],
  [/ryzen\s*7\s*8845hs/, 'AMD Ryzen 7 8845HS', 8, 16, 3.8, 'Radeon 780M (核显)'],
  [/ryzen\s*7\s*7840hs/, 'AMD Ryzen 7 7840HS', 8, 16, 3.8, 'Radeon 780M (核显)'],
  [/ryzen\s*7\s*6800h\b/, 'AMD Ryzen 7 6800H', 8, 16, 3.2, 'Radeon 680M (核显)'],
  [/ryzen\s*ai\s*9\s*hx\s*370/, 'AMD Ryzen AI 9 HX 370', 12, 24, 2.0, 'Radeon 890M (核显)'],
  [/ryzen\s*ai\s*9\s*365/, 'AMD Ryzen AI 9 365', 10, 20, 2.0, 'Radeon 880M (核显)'],
  [/ryzen\s*ai\s*7\s*350/, 'AMD Ryzen AI 7 350', 8, 16, 2.0, 'Radeon 860M (核显)'],
  [/ryzen\s*ai\s*5\s*340/, 'AMD Ryzen AI 5 340', 6, 12, 2.0, 'Radeon 840M (核显)'],
  // 线程撕裂者 / 至强
  [/threadripper\s*pro\s*7995wx/, 'AMD Ryzen Threadripper PRO 7995WX', 96, 192, 2.5, null],
  [/threadripper\s*7980x/, 'AMD Ryzen Threadripper 7980X', 64, 128, 3.2, null],
  [/threadripper\s*7970x/, 'AMD Ryzen Threadripper 7970X', 32, 64, 4.0, null],
  [/threadripper\s*7960x/, 'AMD Ryzen Threadripper 7960X', 24, 48, 4.2, null],
  [/epyc\s*9754/, 'AMD EPYC 9754', 128, 256, 2.25, null],
  [/epyc\s*9654/, 'AMD EPYC 9654', 96, 192, 2.4, null],
  [/xeon\s*w?9[-\s]?3495x/, 'Intel Xeon w9-3495X', 56, 112, 1.9, null],
  [/xeon\s*w7[-\s]?2495x/, 'Intel Xeon w7-2495X', 24, 48, 2.5, null],
];

const GPU_CHOICES = [
  '集成显卡',
  'RTX 4060', 'RTX 4070', 'RTX 4080', 'RTX 4090',
  'RTX 5070 Ti', 'RTX 5080', 'RTX 5090',
  'RTX 3090', 'RTX 3060',
  'RTX PRO 4000 Blackwell', 'RTX PRO 4500 Blackwell', 'RTX PRO 5000 Blackwell', 'RTX PRO 6000 Blackwell',
  'RX 7900 XTX', 'Arc B580',
];
const DEFAULT_CPU = { name: 'Intel Core i7-13700K', cores: 16, threads: 24, baseGHz: 3.4 };
const RAM_OPTIONS = [16, 32, 64, 128, 256, 512, 1024];
const MAX_GPU_COUNT = 8;

function cleanQuery(q) {
  return String(q || '').trim().replace(/[英特尔英伟达超微]/g, ' ').replace(/\s+/g, ' ');
}

function detectKind(q) {
  const s = cleanQuery(q).toLowerCase();
  if (!s) return null;
  if (/(i[3579][\s-]?\d{3,5}|core\s*ultra|ultra\s*[579]\s*\d{3}|(?<![a-z])r[3579][\s-]?\d{4}|ryzen|threadripper|epyc|xeon|酷睿|锐龙|处理器|\bcpu\b|snapdragon|骁龙)/.test(s)) return 'cpu';
  if (/(rtx|gtx|rx\s*\d|radeon|geforce|nvidia|quadro|tesla|titan|arc\s*[ab]?\d|\bgpu\b|显卡|\b(h100|h200|h800|a100|a800|b200|b300|gh200|v100|p100|l40s?|l4|t4|a10g?|a30|a40|mi\d{3}[a-z]*)\b)/.test(s)) return 'gpu';
  if (/^\d{3,4}\s*(ti|super|xt|xtx|gre|d)?$/.test(s)) return 'gpu';
  return null;
}

// ---------- 从网页文本中提取规格 ----------
function parseWebGpu(text) {
  const t = String(text || '').replace(/\u00a0/g, ' ');
  const pick = (re, min, max) => {
    for (const m of t.matchAll(re)) {
      const v = parseFloat(String(m[1]).replace(/,/g, ''));
      if (Number.isFinite(v) && v >= min && v <= max) return v;
    }
    return null;
  };
  return {
    vramGB: pick(/(?:显存容量|显存大小|显存类型|显存|Memory\s*(?:Size|Capacity|Type))[^\d]{0,12}(\d{1,3})\s*GB/gi, 1, 256)
      ?? pick(/(\d{1,3})\s*GB\s*(?:GDDR\d[AWXZ]?|HBM\d?[Ee]?)/gi, 1, 256)
      ?? pick(/(?:^|[^\d])(\d{1,3})\s*GB\s*(?:显存|VRAM)/gi, 1, 256),
    bw: pick(/(?:显存带宽|内存带宽|带宽|Bandwidth)[^\d]{0,12}([\d.,]+)\s*GB\s*\/?\s*s/gi, 10, 20000),
    fp32: pick(/(?:FP32|单精度(?:浮点)?(?:算力|性能)?)[^\d]{0,12}([\d.]+)\s*(?:T?FLOPS|TF|Tflops)/gi, 0.5, 900),
    fp16: pick(/(?:FP16|半精度(?:浮点)?(?:算力|性能)?)[^\d]{0,12}([\d.]+)\s*(?:T?FLOPS|TF|Tflops)/gi, 0.5, 4000),
    cuda: pick(/(?:CUDA\s*(?:核心|Core)[^\d]{0,6}|CUDA\s*Cores?[^\d]{0,4})(\d{3,5})/gi, 128, 32768),
  };
}

function parseWebCpu(text) {
  const t = String(text || '').replace(/\u00a0/g, ' ');
  const firstInt = (res, min, max) => {
    for (const re of res) {
      const m = t.match(re);
      if (!m) continue;
      const v = parseInt(m[1], 10);
      if (v >= min && v <= max) return v;
    }
    return null;
  };
  const cores = firstInt([
    /(?:总核心数|核心总数|核心数量|处理器核心数|CPU\s*核心数|核心数)[^\d]{0,8}(\d{1,3})/i,
    /(\d{1,3})\s*核(?:心)?(?:\s*\d{1,3}\s*线程?)?/i,
    /(\d{1,3})\s*cores?(?![a-z])/i,
  ], 2, 192);
  const threads = firstInt([
    /(?:总线程数|线程总数|线程数量|处理器线程数|线程数)[^\d]{0,8}(\d{1,3})/i,
    /(\d{1,3})\s*线程/i,
    /(\d{1,3})\s*threads?(?![a-z])/i,
  ], 2, 384);
  const ghzAll = [...t.matchAll(/([\d.]+)\s*GHz/gi)].map((m) => parseFloat(m[1])).filter((v) => v >= 0.5 && v <= 8);
  let baseGHz = null;
  const bm = t.match(/(?:性能核基础频率|基础频率|基础时钟|基频|基准频率|主频|基础主频|Base(?:\s*Clock)?(?:\s*Frequency)?)[^\d]{0,10}([\d.]+)\s*GHz/i);
  if (bm) baseGHz = parseFloat(bm[1]);
  else if (ghzAll.length) baseGHz = Math.min(...ghzAll);
  if (!(baseGHz >= 0.5 && baseGHz <= 8)) baseGHz = null;
  let igpu = null;
  const im = t.match(/(?:集成显卡|核显|内置显卡|GPU)[^\w]{0,4}(Intel\s+UHD\s+Graphics\s*\d{3}|Intel\s+Iris\s+Xe|Intel\s+Graphics|Radeon\s+(?:Graphics|8\d0M))/i);
  if (im) igpu = im[1];
  return { cores, threads, baseGHz, igpu };
}

// ---------- 规格解析（本地优先） ----------
function slug(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

function resolveGpuLocal(query) {
  const q = cleanQuery(query);
  let norm = q.toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  // 去除结尾的显存/后缀标注，如 "rtx 4060 8g"、"4060ti 16gb"
  norm = norm.replace(/\s*\d{1,2}\s*g(?:b)?$/, '').trim();
  // 给纯数字显卡型号补前缀，便于匹配规格库（如 "4060" → "rtx 4060"）
  let lookupName = norm;
  if (/^\d{3,4}\s*(ti|super|xt|xtx|gre)?$/.test(norm)) {
    lookupName = /xt|xtx|gre/.test(norm) ? 'rx ' + norm : 'rtx ' + norm;
  }
  const g = lookupGpu(lookupName, 0);
  if (!g || g.vendor === 'virtual') return null;

  const isGpuWord = /rtx|gtx|rx\s*\d|radeon|arc\b|geforce|quadro|tesla|titan|pro\s*\d{4}|h100|h200|a100|a800|b200|b300|gh200|v100|p100|l40|l4\b|t4\b|a10|a30|a40|mi\d{3}/i.test(lookupName);
  let display = g.name;
  if (!g.matched) {
    display = q.replace(/\b(gpu|显卡)\b/gi, '').trim().toUpperCase() || q;
  } else {
    const vendorPrefix = g.vendor === 'nvidia' ? 'NVIDIA ' : g.vendor === 'amd' ? 'AMD ' : g.vendor === 'intel' ? 'Intel ' : '';
    display = vendorPrefix + g.name;
  }
  return {
    id: 'gpu:' + slug(g.matched ? g.name : q),
    kind: 'gpu',
    name: display,
    query: q,
    vendor: g.vendor,
    vramGB: g.vramGB,
    fp32: g.fp32,
    fp16: g.fp16,
    bw: g.bw,
    igpu: !!g.igpu,
    matched: !!g.matched && !!isGpuWord,
    estimated: !g.matched,
    from: g.matched ? '内置显卡规格库' : '内置库未收录（待网络解析）',
    ramOptions: RAM_OPTIONS,
    gpuCountOptions: Array.from({ length: MAX_GPU_COUNT }, (_, i) => i + 1),
    sources: [],
  };
}

function matchCpuPreset(low) {
  for (const p of CPU_PRESETS) { if (p[0].test(low)) return p; }
  return null;
}

function normalizeCpuName(low) {
  const iM = low.match(/i([3579])[\s-]?(\d{4,5}[a-z]{0,2})/);
  const uM = low.match(/(?:core\s*)?ultra\s*([579])\s*(\d{3}[a-z]{0,2})/);
  const rM = low.match(/(?:ryzen|(?<![a-z])r)\s*([3579])\s*[- ]?(\d{4}[a-z0-9]*)/);
  if (iM) return `Intel Core i${iM[1]}-${iM[2].toUpperCase()}`;
  if (uM) return `Intel Core Ultra ${uM[1]} ${uM[2].toUpperCase()}`;
  if (rM) return `AMD Ryzen ${rM[1]} ${rM[2].toUpperCase()}`;
  return null;
}

function resolveCpuLocal(query) {
  const q = cleanQuery(query);
  const low = q.toLowerCase().replace(/\s+/g, ' ');
  const normName = normalizeCpuName(low);
  const hit = matchCpuPreset(low) || (normName ? matchCpuPreset(normName.toLowerCase()) : null);
  let name; let cores; let threads; let baseGHz; let igpuName; let matched = false;
  if (hit) {
    [, name, cores, threads, baseGHz, igpuName] = hit;
    matched = true;
  } else {
    name = normName || q.replace(/\b(cpu|处理器)\b/gi, '').trim() || q;
    const t = name.toLowerCase();
    const igpuDefault = /kf|f$|xeon|threadripper|epyc/.test(t) ? null
      : /ryzen/.test(t) ? 'Radeon Graphics (核显)'
        : /intel|core/.test(t) ? (/(ultra|\bi[3579]-\d{4,5}|i[3579]\s*\d{4,5})/.test(t) ? 'UHD 770' : null) : null;
    let d = { cores: 8, threads: 16, baseGHz: 3.5 };
    if (/i9|ultra\s*9/.test(t)) d = { cores: 24, threads: 32, baseGHz: 3.2 };
    else if (/i7|ultra\s*7/.test(t)) d = { cores: 16, threads: 24, baseGHz: 3.4 };
    else if (/i5|ultra\s*5/.test(t)) d = { cores: 10, threads: 16, baseGHz: 3.5 };
    else if (/i3/.test(t)) d = { cores: 4, threads: 8, baseGHz: 3.6 };
    else if (/ryzen\s*9/.test(t)) d = { cores: 16, threads: 32, baseGHz: 4.2 };
    else if (/ryzen\s*7/.test(t)) d = { cores: 8, threads: 16, baseGHz: 4.2 };
    else if (/ryzen\s*5/.test(t)) d = { cores: 6, threads: 12, baseGHz: 4.2 };
    ({ cores, threads, baseGHz } = d);
    igpuName = igpuDefault;
  }
  return {
    id: 'cpu:' + slug(name),
    kind: 'cpu',
    name,
    query: q,
    cores,
    threads,
    baseGHz,
    gflops: estimateCpuGflops(name, cores, baseGHz),
    igpuName: igpuName || null,
    matched,
    estimated: !matched,
    from: matched ? '内置处理器规格库' : '内置库未收录（待网络解析）',
    ramOptions: RAM_OPTIONS,
    gpuCountOptions: Array.from({ length: MAX_GPU_COUNT }, (_, i) => i + 1),
    gpuChoices: GPU_CHOICES,
    sources: [],
  };
}

function mergeSources(a, b, limit = 6) {
  const out = [];
  for (const x of [...(a || []), ...(b || [])]) {
    if (!x || !x.url || out.some((y) => y.url === x.url)) continue;
    out.push(x);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 从任意文本识别处理器（供硬件搜索与整机网络解析复用）
 * @returns {object|null}
 */
function detectCpuFromText(text) {
  const t = String(text || '');
  const low = t.toLowerCase();
  // 先按规格表挑最长的具体型号
  const candidates = [];
  for (const p of CPU_PRESETS) {
    const m = low.match(p[0]);
    if (m) candidates.push({ p, idx: low.indexOf(m[0]) });
  }
  if (candidates.length) {
    candidates.sort((a, b) => (b.p[1].length - a.p[1].length) || (a.idx - b.idx));
    const [, name, cores, threads, baseGHz, igpuName] = candidates[0].p;
    return { name, cores, threads, baseGHz, igpuName: igpuName || null, matched: true };
  }
  const nm = normalizeCpuName(low);
  if (!nm) return null;
  const r = resolveCpuLocal(nm);
  return { name: r.name, cores: r.cores, threads: r.threads, baseGHz: r.baseGHz, igpuName: r.igpuName, matched: false };
}

/**
 * 联网搜索并解析硬件（永不抛错）。
 * 内置库未收录时，会再抓取排在前面的规格页正文进行深挖解析。
 * @param {string} query
 */
async function searchHardware(query) {
  const q = String(query || '').trim();
  const kind = detectKind(q);
  if (!q) return { query: q, kind: null, results: [], links: [] };
  const item = kind === 'cpu' ? resolveCpuLocal(q) : resolveGpuLocal(q);
  const queries = kind === 'cpu'
    ? [`${q} 参数`, `${q} 规格`]
    : [`${q} 规格`, `${q} 参数`];
  const batches = await Promise.all(queries.map((w) => smartSearch(w, { limit: 5, timeoutMs: 4200 })));
  const links = mergeSources(batches[0], batches[1], 6);
  let webText = links.map((l) => `${l.title} ${l.snippet}`).join(' ');

  if (item) {
    let w = links.length ? (kind === 'cpu' ? parseWebCpu(webText) : parseWebGpu(webText)) : {};
    const missing = () => kind === 'cpu'
      ? (!w.cores || !w.threads)
      : (!w.vramGB || !w.bw || !(w.fp32 || w.fp16));
    // 内置库未收录且摘要信息不全：抓取前两张规格页正文再解析
    if (item.estimated && links.length && missing()) {
      const urls = pickSpecPages(links, 2);
      const pages = await Promise.all(urls.map((u) => fetchPageText(u, { timeoutMs: 3200, maxChars: 20000 })));
      const pageText = pages.filter(Boolean).join(' ');
      if (pageText) {
        webText += ' ' + pageText;
        const w2 = kind === 'cpu' ? parseWebCpu(pageText) : parseWebGpu(pageText);
        w = {
          ...w,
          ...Object.fromEntries(Object.entries(w2).filter(([, v]) => v != null)),
        };
        item.deepChecked = true;
      }
    }

    if (links.length) {
      if (kind === 'cpu') {
        if (item.estimated) {
          if (w.cores && w.cores >= 2) item.cores = w.cores;
          if (w.threads && w.threads >= 2) item.threads = w.threads;
          if (w.baseGHz) item.baseGHz = w.baseGHz;
          if (!item.igpuName && w.igpu) item.igpuName = w.igpu;
        }
        item.gflops = estimateCpuGflops(item.name, item.cores, item.baseGHz);
        item.from = item.matched ? '内置处理器规格库 + 网络信息源核对' : `网络搜索解析（${item.deepChecked ? '规格页正文' : '网页摘要'}）`;
      } else {
        if (item.estimated) {
          let got = false;
          if (w.vramGB) { item.vramGB = w.vramGB; got = true; }
          if (w.bw) { item.bw = w.bw; got = true; }
          if (w.fp32) { item.fp32 = w.fp32; item.fp16 = w.fp16 || +(w.fp32 * 2).toFixed(2); got = true; }
          else if (w.fp16) { item.fp16 = w.fp16; item.fp32 = w.fp32 || +(w.fp16 / 2).toFixed(2); got = true; }
          if (got) item.from = `网络搜索解析（${item.deepChecked ? '规格页正文' : '网页摘要'}）`;
          else item.from = '内置库未收录且网页未解析出规格，按显存规模保守估算';
        } else {
          const diffs = [];
          if (w.vramGB && w.vramGB !== item.vramGB) diffs.push(`网页提到 ${w.vramGB}GB`);
          if (w.bw && Math.abs(w.bw - item.bw) / item.bw > 0.25) diffs.push(`网页提到带宽 ${w.bw}GB/s`);
          item.from = diffs.length
            ? `内置显卡规格库（${diffs.join('，')}，以规格库为准）`
            : '内置显卡规格库 + 网络信息源核对';
        }
      }
      item.webChecked = true;
    } else {
      item.webChecked = false;
      item.from = item.matched ? '内置规格库（未能联网获取信息源）' : '内置库未收录且未能联网，规格为保守估算';
    }
    item.sources = links;
  }
  return { query: q, kind, results: item ? [item] : [], links };
}

// ---------- 由硬件生成估算档案 ----------
function lookupAnyGpu(name0) {
  let name = String(name0 || '').trim();
  if (/^UHD\s*\d{3}$/i.test(name)) name = name.replace(/^UHD/i, 'UHD Graphics');
  if (/^Iris/i.test(name) && !/\(核显\)/.test(name)) name += ' (核显)';
  if (/^Intel Graphics/i.test(name) && !/\(核显\)/.test(name)) name += ' (核显)';
  const g = lookupGpu(name, 0);
  if (!g) return null;
  return {
    vendor: g.vendor, name: g.name, rawName: name, vramGB: g.vramGB,
    fp32: g.fp32, fp16: g.fp16, bw: g.bw, igpu: !!g.igpu, unified: !!g.igpu,
    matched: g.matched !== false, estimated: !!g.estimated || g.matched === false,
  };
}

function clampCount(n) {
  const v = Math.round(Number(n) || 1);
  return Math.max(1, Math.min(MAX_GPU_COUNT, v));
}

function buildHardwareProfile(item, variant = {}) {
  if (!item || !item.kind) throw new Error('无效的硬件信息');
  const ramGB = Math.max(4, Math.min(2048, Number(variant.ramGB) || 32));
  const channels = ramGB >= 512 ? 8 : ramGB >= 256 ? 4 : 2;
  const ramBw = +(44.8 * channels).toFixed(1); // DDR5-5600 单通道 44.8 GB/s
  const storage = Number(variant.storageGB) || 1024;
  const base = {
    platform: 'win32',
    os: { name: 'Windows', version: 'Windows 11（模拟配置）', arch: '64 位' },
    machine: { model: '', name: item.name, isLaptop: false, isAppleSilicon: false },
    ram: { totalGB: ramGB, type: 'DDR5', speedMTs: 5600, bandwidthGBs: ramBw, channels, unified: false },
    npu: null,
    rawGpus: [],
    disk: { totalGB: storage, freeGB: Math.round(storage * 0.5) },
  };
  const ramNote = `内存按 DDR5-5600 ${channels} 通道（≈${ramBw} GB/s）假设`;
  if (item.kind === 'gpu') {
    const count = clampCount(variant.gpuCount);
    const cpu = { name: DEFAULT_CPU.name, physicalCores: DEFAULT_CPU.cores, logicalCores: DEFAULT_CPU.threads, baseGHz: DEFAULT_CPU.baseGHz, arch: 'x64', gflops: estimateCpuGflops(DEFAULT_CPU.name, DEFAULT_CPU.cores, DEFAULT_CPU.baseGHz) };
    const gpuSpec = lookupGpu(String(item.name).replace(/^(NVIDIA|AMD|Intel)\s+/i, ''), 0) || {};
    const g = {
      vendor: item.vendor || (gpuSpec.vendor || detectVendor(item.name)), name: item.name, rawName: item.query,
      vramGB: item.vramGB || 0, fp32: item.fp32 || 0, fp16: item.fp16 || (item.fp32 ? item.fp32 * 2 : 0),
      bw: item.bw || 0, igpu: false, unified: false, matched: !!item.matched, estimated: !!item.estimated,
    };
    base.cpu = cpu;
    base.gpus = Array.from({ length: count }, () => ({ ...g }));
    base.rawGpus = base.gpus.map((x) => x.name);
    const multiNote = count > 1 ? `；显卡按 ${count} 张同型号并联（显存与算力 ×${count}，带宽按单卡保守估算）` : '';
    base.simulated = {
      deviceId: item.id, name: `${item.name}${count > 1 ? ` × ${count}` : ''} 参考主机`, chipKey: null, estimatedChip: !!item.estimated,
      ramGB, gpuName: item.name, gpuCount: count,
      note: `CPU 按 Intel Core i7-13700K、${ramNote}${multiNote}`,
      sources: item.sources || [],
    };
    return base;
  }
  // CPU 项
  const cpu = {
    name: item.name, physicalCores: item.cores, logicalCores: item.threads, baseGHz: item.baseGHz,
    arch: 'x64', gflops: item.gflops || estimateCpuGflops(item.name, item.cores, item.baseGHz),
  };
  const gpuName = variant.gpuName || '集成显卡';
  const gpus = [];
  let gpuCount = 1;
  if (gpuName && gpuName !== '集成显卡') {
    gpuCount = clampCount(variant.gpuCount);
    const g = lookupAnyGpu(gpuName);
    if (g) for (let i = 0; i < gpuCount; i++) gpus.push({ ...g });
  } else if (item.igpuName) {
    gpuCount = 1;
    const g = lookupAnyGpu(item.igpuName);
    if (g) { g.name = `${g.name}（集成于 ${item.name}）`; gpus.push(g); }
  }
  for (const g of gpus) { if (g.igpu) g.bw = ramBw; }
  base.cpu = cpu;
  base.gpus = gpus;
  base.rawGpus = gpus.map((g) => g.name);
  const discrete = gpuName && gpuName !== '集成显卡';
  const gpuLabel = discrete ? ` + ${gpuCount > 1 ? `${gpuCount} × ` : ''}${gpuName}` : (item.igpuName ? '（核显）' : '（无显卡）');
  const multiNote = discrete && gpuCount > 1 ? `；显卡按 ${gpuCount} 张同型号并联（显存与算力 ×${gpuCount}，带宽按单卡保守估算）` : '';
  base.simulated = {
    deviceId: item.id, name: `${item.name}${gpuLabel}`, chipKey: null, estimatedChip: !!item.estimated,
    ramGB, gpuName: discrete ? gpuName : (item.igpuName || ''), gpuCount: discrete ? gpuCount : 0,
    note: `${ramNote}${multiNote}`,
    sources: item.sources || [],
  };
  return base;
}

module.exports = {
  searchHardware, buildHardwareProfile, detectKind, parseWebGpu, parseWebCpu,
  detectCpuFromText, resolveCpuLocal, normalizeCpuName, CPU_PRESETS, GPU_CHOICES, RAM_OPTIONS, MAX_GPU_COUNT,
};
