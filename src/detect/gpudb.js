'use strict';
/**
 * GPU 规格数据库（离线内置，用于把显卡型号映射为算力参数）
 * 字段: [正则, 显示名, 显存GB, FP32 TFLOPS, 显存带宽 GB/s, FP16 稠密 TFLOPS(可选), 是否核显]
 * 说明:
 *  - NVIDIA GeForce / AMD Radeon 的 FP16 稠密张量/向量算力 ≈ 2 × FP32，这里对绝大多数消费卡直接按 2 倍推算；
 *  - 数据中心卡（A100/H100 等）FP16 张量算力远高于 2 倍，单独给出实测规格值；
 *  - 核显(igpu=true)没有独立显存，带宽取系统内存带宽，容量走系统内存池。
 * 数值为公开规格的近似值，用于估算而非跑分。
 */

const NVIDIA_DESKTOP = [
  [/rtx\s*5090\s*d/, 'RTX 5090 D', 32, 88.0, 1792],
  [/rtx\s*5090/, 'RTX 5090', 32, 104.8, 1792],
  [/rtx\s*5080/, 'RTX 5080', 16, 56.3, 960],
  [/rtx\s*5070\s*ti/, 'RTX 5070 Ti', 16, 43.9, 896],
  [/rtx\s*5070/, 'RTX 5070', 12, 30.9, 672],
  [/rtx\s*5060\s*ti/, 'RTX 5060 Ti', 16, 23.7, 448],
  [/rtx\s*5060/, 'RTX 5060', 8, 14.0, 448],
  [/rtx\s*4090\s*d/, 'RTX 4090 D', 24, 73.5, 1008],
  [/rtx\s*4090/, 'RTX 4090', 24, 82.6, 1008],
  [/rtx\s*4080\s*super/, 'RTX 4080 SUPER', 16, 52.2, 736],
  [/rtx\s*4080/, 'RTX 4080', 16, 48.7, 717],
  [/rtx\s*4070\s*ti\s*super/, 'RTX 4070 Ti SUPER', 16, 44.1, 672],
  [/rtx\s*4070\s*ti/, 'RTX 4070 Ti', 12, 40.1, 504],
  [/rtx\s*4070\s*super/, 'RTX 4070 SUPER', 12, 35.5, 504],
  [/rtx\s*4070/, 'RTX 4070', 12, 29.1, 504],
  [/rtx\s*4060\s*ti/, 'RTX 4060 Ti', 8, 22.1, 288],
  [/rtx\s*4060/, 'RTX 4060', 8, 15.1, 272],
  [/rtx\s*3090\s*ti/, 'RTX 3090 Ti', 24, 40.0, 1008],
  [/rtx\s*3090/, 'RTX 3090', 24, 35.6, 936],
  [/rtx\s*3080\s*ti/, 'RTX 3080 Ti', 12, 34.1, 912],
  [/rtx\s*3080/, 'RTX 3080', 10, 29.8, 760],
  [/rtx\s*3070\s*ti/, 'RTX 3070 Ti', 8, 21.7, 608],
  [/rtx\s*3070/, 'RTX 3070', 8, 20.3, 448],
  [/rtx\s*3060\s*ti/, 'RTX 3060 Ti', 8, 16.2, 448],
  [/rtx\s*3060/, 'RTX 3060', 12, 12.7, 360],
  [/rtx\s*3050/, 'RTX 3050', 8, 9.1, 224],
  [/rtx\s*2080\s*ti/, 'RTX 2080 Ti', 11, 13.4, 616],
  [/rtx\s*2080\s*super/, 'RTX 2080 SUPER', 8, 11.2, 496],
  [/rtx\s*2080/, 'RTX 2080', 8, 10.1, 448],
  [/rtx\s*2070\s*super/, 'RTX 2070 SUPER', 8, 9.1, 448],
  [/rtx\s*2070/, 'RTX 2070', 8, 7.5, 448],
  [/rtx\s*2060\s*super/, 'RTX 2060 SUPER', 8, 7.2, 448],
  [/rtx\s*2060/, 'RTX 2060', 6, 6.5, 336],
  [/gtx\s*1660\s*ti|gtx\s*1660\s*super/, 'GTX 1660 Ti / SUPER', 6, 5.4, 336],
  [/gtx\s*1660/, 'GTX 1660', 6, 5.0, 192],
  [/gtx\s*1650\s*super/, 'GTX 1650 SUPER', 4, 4.4, 192],
  [/gtx\s*1650/, 'GTX 1650', 4, 2.9, 128],
  [/gtx\s*1080\s*ti/, 'GTX 1080 Ti', 11, 11.3, 484],
  [/gtx\s*1080/, 'GTX 1080', 8, 8.9, 320],
  [/gtx\s*1070\s*ti/, 'GTX 1070 Ti', 8, 8.2, 256],
  [/gtx\s*1070/, 'GTX 1070', 8, 6.5, 256],
  [/gtx\s*1060/, 'GTX 1060', 6, 4.4, 192],
  [/gtx\s*1050\s*ti/, 'GTX 1050 Ti', 4, 2.1, 112],
  [/gtx\s*1050/, 'GTX 1050', 2, 1.9, 112],
  [/gtx\s*980\s*ti/, 'GTX 980 Ti', 6, 6.1, 336],
  [/gtx\s*970/, 'GTX 970', 4, 3.9, 224],
];

const NVIDIA_LAPTOP = [
  [/rtx\s*5090/, 'RTX 5090 Laptop', 24, 40.0, 896],
  [/rtx\s*5080/, 'RTX 5080 Laptop', 16, 29.3, 768],
  [/rtx\s*5070\s*ti/, 'RTX 5070 Ti Laptop', 12, 21.9, 640],
  [/rtx\s*5070/, 'RTX 5070 Laptop', 8, 16.3, 512],
  [/rtx\s*5060/, 'RTX 5060 Laptop', 8, 12.0, 448],
  [/rtx\s*5050/, 'RTX 5050 Laptop', 8, 9.8, 384],
  [/rtx\s*4090/, 'RTX 4090 Laptop', 16, 39.7, 576],
  [/rtx\s*4080/, 'RTX 4080 Laptop', 12, 33.8, 432],
  [/rtx\s*4070/, 'RTX 4070 Laptop', 8, 20.0, 256],
  [/rtx\s*4060/, 'RTX 4060 Laptop', 8, 14.6, 256],
  [/rtx\s*4050/, 'RTX 4050 Laptop', 6, 12.1, 192],
  [/rtx\s*3080\s*ti/, 'RTX 3080 Ti Laptop', 16, 22.3, 512],
  [/rtx\s*3080/, 'RTX 3080 Laptop', 16, 18.0, 448],
  [/rtx\s*3070\s*ti/, 'RTX 3070 Ti Laptop', 8, 16.9, 448],
  [/rtx\s*3070/, 'RTX 3070 Laptop', 8, 15.9, 448],
  [/rtx\s*3060/, 'RTX 3060 Laptop', 6, 10.9, 336],
  [/rtx\s*3050\s*ti/, 'RTX 3050 Ti Laptop', 4, 7.1, 192],
  [/rtx\s*3050/, 'RTX 3050 Laptop', 4, 5.7, 192],
  [/rtx\s*2080\s*super/, 'RTX 2080 SUPER Laptop', 8, 10.7, 448],
  [/rtx\s*2080/, 'RTX 2080 Laptop', 8, 9.6, 448],
  [/rtx\s*2070\s*super/, 'RTX 2070 SUPER Laptop', 8, 9.1, 448],
  [/rtx\s*2070/, 'RTX 2070 Laptop', 8, 7.2, 448],
  [/rtx\s*2060/, 'RTX 2060 Laptop', 6, 6.3, 336],
  [/gtx\s*1660\s*ti/, 'GTX 1660 Ti Laptop', 6, 5.4, 336],
  [/gtx\s*1650/, 'GTX 1650 Laptop', 4, 3.0, 128],
  [/gtx\s*1070/, 'GTX 1070 Laptop', 8, 6.5, 256],
  [/gtx\s*1060/, 'GTX 1060 Laptop', 6, 4.4, 192],
];

// 专业卡 / 数据中心卡（FP16 张量算力单独给出）
const NVIDIA_PRO = [
  [/rtx\s*pro\s*6000/, 'RTX PRO 6000 Blackwell', 96, 125.5, 1792],
  [/rtx\s*pro\s*5000/, 'RTX PRO 5000 Blackwell', 48, 91.6, 1344],
  [/rtx\s*pro\s*4500/, 'RTX PRO 4500 Blackwell', 32, 51.0, 896],
  [/rtx\s*pro\s*4000/, 'RTX PRO 4000 Blackwell', 24, 34.2, 672],
  [/b300/, 'Blackwell B300', 288, 110.0, 8000, 3500],
  [/b200/, 'Blackwell B200', 180, 80.0, 8000, 2250],
  [/h200/, 'H200', 141, 67.0, 4800, 989],
  [/h100\s*pcie|h100\s*nvl/, 'H100 PCIe/NVL', 80, 51.0, 2000, 756],
  [/h100/, 'H100 SXM', 80, 67.0, 3350, 989],
  [/gh200/, 'GH200', 141, 67.0, 4800, 989],
  [/h800/, 'H800', 80, 67.0, 3350, 989],
  [/a100.*80|80.*a100/, 'A100 80GB', 80, 19.5, 2039, 312],
  [/a100/, 'A100 40GB', 40, 19.5, 1555, 312],
  [/a800.*80|80.*a800/, 'A800 80GB', 80, 19.5, 2039, 312],
  [/a800/, 'A800 40GB', 40, 19.5, 1555, 312],
  [/rtx\s*6000\s*ada|rtx\s*6000\b/, 'RTX 6000 Ada', 48, 91.1, 960],
  [/rtx\s*5000\s*ada/, 'RTX 5000 Ada', 32, 65.3, 576],
  [/rtx\s*4500\s*ada/, 'RTX 4500 Ada', 24, 39.6, 432],
  [/rtx\s*4000\s*ada/, 'RTX 4000 Ada', 20, 26.7, 360],
  [/rtx\s*a6000|a6000/, 'RTX A6000', 48, 38.7, 768],
  [/rtx\s*a5000|a5000/, 'RTX A5000', 24, 27.8, 768],
  [/rtx\s*a4500|a4500/, 'RTX A4500', 20, 23.7, 640],
  [/rtx\s*a4000|a4000/, 'RTX A4000', 16, 19.2, 448],
  [/rtx\s*a2000|a2000/, 'RTX A2000', 6, 8.0, 288],
  [/l40s/, 'L40S', 48, 91.6, 864, 362],
  [/l40\b/, 'L40', 48, 90.5, 864, 181],
  [/l20\b/, 'L20', 48, 59.8, 864, 119.5],
  [/l4\b/, 'L4', 24, 30.3, 300, 121],
  [/a10g/, 'A10G', 24, 31.5, 600, 125],
  [/a10\b/, 'A10', 24, 31.2, 600, 125],
  [/a40\b/, 'A40', 48, 37.4, 696, 149.7],
  [/a30\b/, 'A30', 24, 10.3, 933, 165],
  [/tesla\s*t4|\bt4\b/, 'Tesla T4', 16, 8.1, 320, 65],
  [/v100.*32|32.*v100/, 'V100 32GB', 32, 15.7, 900, 125],
  [/v100/, 'V100 16GB', 16, 15.7, 900, 125],
  [/p100/, 'P100', 16, 9.3, 732, 18.7],
  [/rtx\s*8000/, 'RTX 8000', 48, 16.3, 672, 130.5],
  [/rtx\s*6000/, 'RTX 6000', 24, 16.3, 672, 130.5],
  [/rtx\s*2080\s*ti.*(quadro|rtx)|quadro\s*rtx\s*8000/, 'Quadro RTX 8000', 48, 16.3, 672, 130.5],
];

const AMD = [
  // 笔记本 / 移动版（M 后缀）必须排在桌面型号之前，否则 "RX 7600M XT" 会被 "RX 7600" 抢先匹配
  [/rx\s*7900m/, 'RX 7900M', 16, 43.5, 576],
  [/rx\s*7600m\s*xt/, 'RX 7600M XT', 8, 21.4, 288],
  [/rx\s*7600m\b/, 'RX 7600M', 8, 16.0, 256],
  [/rx\s*6850m\s*xt/, 'RX 6850M XT', 12, 13.7, 432],
  [/rx\s*6800m/, 'RX 6800M', 12, 11.4, 384],
  [/rx\s*6700m/, 'RX 6700M', 10, 10.0, 320],
  [/rx\s*6600m/, 'RX 6600M', 8, 7.6, 224],
  [/rx\s*6500m/, 'RX 6500M', 4, 4.7, 144],
  [/rx\s*9070\s*xt/, 'RX 9070 XT', 16, 48.7, 640],
  [/rx\s*9070/, 'RX 9070', 16, 36.1, 640],
  [/rx\s*9060\s*xt/, 'RX 9060 XT', 16, 25.6, 320],
  [/rx\s*7900\s*xtx/, 'RX 7900 XTX', 24, 61.4, 960],
  [/rx\s*7900\s*xt/, 'RX 7900 XT', 20, 51.6, 800],
  [/rx\s*7900\s*gre/, 'RX 7900 GRE', 16, 46.0, 576],
  [/rx\s*7800\s*xt/, 'RX 7800 XT', 16, 37.3, 624],
  [/rx\s*7700\s*xt/, 'RX 7700 XT', 12, 35.2, 432],
  [/rx\s*7600/, 'RX 7600', 8, 17.3, 288],
  [/rx\s*6950\s*xt/, 'RX 6950 XT', 16, 23.8, 576],
  [/rx\s*6900\s*xt/, 'RX 6900 XT', 16, 23.0, 512],
  [/rx\s*6800\s*xt/, 'RX 6800 XT', 16, 20.7, 512],
  [/rx\s*6800/, 'RX 6800', 16, 16.2, 512],
  [/rx\s*6750\s*xt/, 'RX 6750 XT', 12, 13.3, 432],
  [/rx\s*6700\s*xt/, 'RX 6700 XT', 12, 13.2, 384],
  [/rx\s*6650\s*xt/, 'RX 6650 XT', 8, 10.6, 280],
  [/rx\s*6600/, 'RX 6600', 8, 8.9, 224],
  [/rx\s*5700\s*xt/, 'RX 5700 XT', 8, 9.8, 448],
  [/rx\s*5700/, 'RX 5700', 8, 7.9, 448],
  [/rx\s*580/, 'RX 580', 8, 6.2, 256],
  [/rx\s*480/, 'RX 480', 8, 5.8, 256],
  // Mac 上的 AMD 独显
  [/radeon\s*pro\s*5700\s*xt/, 'Radeon Pro 5700 XT', 16, 9.75, 448],
  [/radeon\s*pro\s*5700/, 'Radeon Pro 5700', 8, 6.2, 448],
  [/radeon\s*pro\s*5600\s*m/, 'Radeon Pro 5600M', 8, 5.3, 394],
  [/radeon\s*pro\s*5500\s*m/, 'Radeon Pro 5500M', 4, 4.0, 192],
  [/radeon\s*pro\s*5300\s*m/, 'Radeon Pro 5300M', 4, 2.6, 192],
  [/radeon\s*pro\s*560\b/, 'Radeon Pro 560', 4, 1.9, 81.6],
  [/radeon\s*pro\s*555\b/, 'Radeon Pro 555', 2, 1.31, 81.6],
  [/radeon\s*pro\s*550\b/, 'Radeon Pro 550', 4, 1.2, 81.6],
  [/radeon\s*pro\s*460\b/, 'Radeon Pro 460', 4, 1.86, 81.6],
  [/radeon\s*pro\s*455\b/, 'Radeon Pro 455', 2, 1.3, 81.6],
  [/radeon\s*pro\s*450\b/, 'Radeon Pro 450', 2, 1.0, 81.6],
  [/radeon\s*pro\s*vega\s*64/, 'Radeon Pro Vega 64', 16, 12.7, 484],
  [/radeon\s*pro\s*vega\s*56/, 'Radeon Pro Vega 56', 8, 11.1, 402],
  [/radeon\s*pro\s*vega\s*20/, 'Radeon Pro Vega 20', 4, 3.3, 205],
  [/radeon\s*pro\s*vega\s*16/, 'Radeon Pro Vega 16', 4, 2.6, 205],
  [/radeon\s*pro\s*w6800/, 'Radeon Pro W6800', 32, 17.8, 512],
  [/radeon\s*pro\s*w6800x/, 'Radeon Pro W6800X', 32, 17.8, 512],
  [/radeon\s*pro\s*w6900x/, 'Radeon Pro W6900X', 32, 22.2, 512],
  [/radeon\s*pro\s*w7900x/, 'Radeon Pro W7900', 48, 61.0, 864],
  // 核显 (igpu)
  [/radeon\s*890m/, 'Radeon 890M (核显)', 0, 12.0, 0, null, true],
  [/radeon\s*880m/, 'Radeon 880M (核显)', 0, 9.0, 0, null, true],
  [/radeon\s*780m/, 'Radeon 780M (核显)', 0, 8.4, 0, null, true],
  [/radeon\s*760m/, 'Radeon 760M (核显)', 0, 6.4, 0, null, true],
  [/radeon\s*680m/, 'Radeon 680M (核显)', 0, 3.4, 0, null, true],
  [/radeon\s*660m/, 'Radeon 660M (核显)', 0, 1.5, 0, null, true],
  [/radeon\s*(vega\s*8|vega\s*graphics)/, 'Radeon Vega 8 (核显)', 0, 1.6, 0, null, true],
  [/radeon\s*graphics/, 'Radeon Graphics (核显)', 0, 1.5, 0, null, true],
];

const INTEL = [
  [/arc\s*b580/, 'Arc B580', 12, 21.3, 456],
  [/arc\s*b570/, 'Arc B570', 10, 18.0, 380],
  [/arc\s*a770/, 'Arc A770', 16, 19.7, 560],
  [/arc\s*a750/, 'Arc A750', 8, 17.2, 512],
  [/arc\s*a580/, 'Arc A580', 8, 13.7, 512],
  [/arc\s*a380/, 'Arc A380', 6, 3.4, 186],
  [/arc\s*a310/, 'Arc A310', 4, 2.4, 124],
  [/arc\s*a370m/, 'Arc A370M', 4, 3.0, 112],
  [/arc\s*a350m/, 'Arc A350M', 4, 1.5, 112],
  [/arc\s*140v/, 'Arc 140V (核显)', 0, 4.0, 0, null, true],
  [/arc\s*130v/, 'Arc 130V (核显)', 0, 3.5, 0, null, true],
  [/iris\s*xe/, 'Iris Xe (核显)', 0, 1.8, 0, null, true],
  [/iris\s*plus/, 'Iris Plus (核显)', 0, 0.8, 0, null, true],
  [/iris\s*pro/, 'Iris Pro (核显)', 0, 0.85, 0, null, true],
  [/uhd\s*graphics\s*770/, 'UHD 770 (核显)', 0, 0.55, 0, null, true],
  [/uhd\s*graphics\s*730/, 'UHD 730 (核显)', 0, 0.4, 0, null, true],
  [/uhd\s*graphics\s*630/, 'UHD 630 (核显)', 0, 0.44, 0, null, true],
  [/uhd\s*graphics\s*620/, 'UHD 620 (核显)', 0, 0.4, 0, null, true],
  [/hd\s*graphics\s*630/, 'HD 630 (核显)', 0, 0.44, 0, null, true],
  [/hd\s*graphics\s*620/, 'HD 620 (核显)', 0, 0.4, 0, null, true],
  [/hd\s*graphics\s*530/, 'HD 530 (核显)', 0, 0.4, 0, null, true],
  [/hd\s*graphics\s*520/, 'HD 520 (核显)', 0, 0.4, 0, null, true],
  [/hd\s*graphics\s*4600/, 'HD 4600 (核显)', 0, 0.4, 0, null, true],
  [/hd\s*graphics\s*4000/, 'HD 4000 (核显)', 0, 0.2, 0, null, true],
  [/intel.*(graphics|gpu)/, 'Intel Graphics (核显)', 0, 1.0, 0, null, true],
];

const ALL = [
  ...NVIDIA_PRO,
  ...NVIDIA_DESKTOP,
  ...NVIDIA_LAPTOP,
  ...AMD,
  ...INTEL,
];

function detectVendor(name) {
  const s = String(name || '').toLowerCase();
  if (/apple/.test(s)) return 'apple';
  if (/nvidia|geforce|rtx|gtx|quadro|tesla|titan/.test(s)) return 'nvidia';
  if (/amd|radeon|firepro|advanced micro/.test(s)) return 'amd';
  if (/intel|iris|uhd graphics|hd graphics|arc\b/.test(s)) return 'intel';
  if (/qualcomm|adreno/.test(s)) return 'qualcomm';
  if (/microsoft basic|microsoft hyper-v|virtual|vmware|paravirtual|citrix/.test(s)) return 'virtual';
  return 'unknown';
}

/**
 * 查询显卡规格。返回 null 表示该名称是虚拟显卡/不可用。
 * @param {string} rawName
 * @param {number} detectedVramGB 系统上报的显存（可能不准，可传 0）
 */
function lookupGpu(rawName, detectedVramGB) {
  const raw = String(rawName || '').trim();
  if (!raw) return null;
  const vendor = detectVendor(raw);
  if (vendor === 'virtual' || vendor === 'qualcomm') return null;

  const lower = raw.toLowerCase().replace(/\(r\)|\(tm\)|\(c\)/g, ' ').replace(/\s+/g, ' ');
  const isLaptop = /laptop|mobile|max-q|notebook/.test(lower);

  let hit = null;
  const norm = lower.replace(/-/g, ' ').replace(/\s+/g, ' ');
  const order = isLaptop ? [...NVIDIA_LAPTOP, ...NVIDIA_PRO, ...NVIDIA_DESKTOP, ...AMD, ...INTEL] : ALL;
  for (const entry of order) {
    const [re, name, vram, fp32, bw, fp16, igpu] = entry;
    if (re.test(norm)) { hit = { name, vram, fp32, bw, fp16: fp16 ?? fp32 * 2, igpu: !!igpu }; break; }
  }

  if (hit) {
    let vram = hit.vram;
    // 系统上报的显存优先（覆盖 4060 Ti 16G 等变体），但核显/异常值除外
    if (!hit.igpu && Number.isFinite(detectedVramGB) && detectedVramGB >= 1 && Math.abs(detectedVramGB - vram) >= 1) {
      vram = detectedVramGB;
    }
    let bw = hit.bw;
    if (hit.igpu) bw = 0; // 由上层用系统内存带宽填充
    return {
      vendor, name: hit.name, rawName: raw, vramGB: vram, fp32: hit.fp32, fp16: hit.fp16,
      bw, igpu: hit.igpu, matched: true, isLaptop,
    };
  }

  // 未收录型号：按厂商/显存做保守估算，并打上 estimated 标记
  let fp32;
  let bw;
  let vram = Number.isFinite(detectedVramGB) ? detectedVramGB : 0;
  if (vendor === 'nvidia') {
    vram = vram || (isLaptop ? 6 : 8);
    fp32 = Math.min(12, Math.max(1.5, vram * 1.2));
    bw = Math.max(80, vram * 32);
  } else if (vendor === 'amd') {
    vram = vram || 8;
    fp32 = Math.min(12, Math.max(1.0, vram * 1.1));
    bw = Math.max(64, vram * 28);
  } else if (vendor === 'unknown' && vram >= 2) {
    // 未知厂商但上报了独立显存的显卡：按显存规模做保守估算
    fp32 = Math.min(10, Math.max(1, vram * 0.7));
    bw = Math.max(64, vram * 22);
  } else {
    // intel / 无显存信息：按核显保守处理
    return {
      vendor, name: raw, rawName: raw, vramGB: 0, fp32: 1.0, fp16: 2.0, bw: 0,
      igpu: true, matched: false, estimated: true, isLaptop,
    };
  }
  return {
    vendor, name: raw, rawName: raw, vramGB: vram, fp32, fp16: fp32 * 2, bw,
    igpu: false, matched: false, estimated: true, isLaptop,
  };
}

/** 用于“相当于…”对比的参考显卡（FP16 稠密 TFLOPS） */
const REFERENCE_GPUS = [
  ['GTX 1050 Ti', 4.2], ['GTX 1650', 5.8], ['GTX 1060', 8.7], ['GTX 1660 SUPER', 10.8],
  ['RTX 3050', 18.2], ['RTX 3060', 25.4], ['RTX 4060 Laptop', 29.2], ['RTX 4060', 30.2],
  ['RTX 3070', 40.7], ['RTX 4060 Ti', 44.2], ['RTX 4070', 58.2], ['RTX 3080', 59.5],
  ['RTX 4070 Ti', 80.2], ['RTX 4080', 97.4], ['RTX 4090', 165.2], ['RTX 5090', 209.5],
  ['A100 80GB', 312], ['H100 SXM', 989],
];

function nearestReference(fp16) {
  if (!(fp16 > 0)) return null;
  let best = null;
  let bestD = Infinity;
  for (const [name, val] of REFERENCE_GPUS) {
    const d = Math.abs(Math.log(fp16 / val));
    if (d < bestD) { bestD = d; best = { name, fp16: val, ratio: fp16 / val }; }
  }
  return best;
}

module.exports = { lookupGpu, detectVendor, nearestReference, REFERENCE_GPUS };
