'use strict';
/**
 * 估算模块：把硬件档案换算成 AI 算力评分 + 大模型适配结论
 */

const { nearestReference } = require('./detect/gpudb');
const { FALLBACK_MODELS } = require('./catalog');

const DEFAULT_CATALOG = { live: false, fromCache: false, source: '内置离线快照', fetchedAt: null, models: FALLBACK_MODELS };
const tierOf = (p) => (p <= 3 ? '超轻量' : p <= 9 ? '轻量' : p <= 16 ? '主流' : p <= 40 ? '进阶' : p <= 90 ? '大模型' : '超大');

function pad2(n) { return n < 10 ? '0' + n : '' + n; }
function fmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const Q4_GB_PER_B = 0.6; // Q4_K_M 量化下每十亿参数约 0.6GB
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const logScore = (v, min, max) => clamp((100 * (Math.log10(Math.max(v, min)) - Math.log10(min))) / (Math.log10(max) - Math.log10(min)), 0, 100);
const r1 = (x) => Math.round(x * 10) / 10;

const GRADE_TABLE = [
  { min: 78, label: 'S', title: '旗舰级', desc: '本地可流畅运行 70B 级稠密模型或百 B 级 MoE，接近小型工作站。' },
  { min: 60, label: 'A', title: '专业级', desc: '可流畅运行 30B–70B 级量化模型，胜任本地知识库、代码助手等重负载。' },
  { min: 42, label: 'B', title: '进阶主流', desc: '可流畅运行 14B–32B 级量化模型，日常生产力与本地 Agent 足够。' },
  { min: 26, label: 'C', title: '主流', desc: '可流畅运行 7B–14B 级量化模型，适合个人助手、翻译、总结等任务。' },
  { min: 12, label: 'D', title: '轻量入门', desc: '适合 3B–8B 级小模型，7B 以上速度偏慢，复杂任务建议用云端。' },
  { min: 0, label: 'E', title: '基础', desc: '只能跑 1–4B 级超轻量模型，建议使用云端或 API。' },
];

function pickAccelerator(profile) {
  const gpus = (profile.gpus || []).filter(Boolean);
  const dedicated = gpus.filter((g) => !g.igpu && g.vramGB > 0);
  if (dedicated.length) {
    dedicated.sort((a, b) => b.fp16 - a.fp16);
    const base = dedicated[0];
    const count = dedicated.length;
    if (count === 1) return { acc: base, dedicated: true };
    // 多显卡并联：显存与算力相加，带宽按单卡保守估算（张量并行下逐字延迟不会更低）
    const sum = (k) => dedicated.reduce((s, g) => s + (Number(g[k]) || 0), 0);
    const poolGB = dedicated.reduce((s, g) => s + Math.max(0.5, (g.vramGB || 0) - 0.8), 0);
    return {
      acc: {
        ...base, name: `${count} × ${base.name}`, baseName: base.name, count,
        fp16: +sum('fp16').toFixed(2), fp32: +sum('fp32').toFixed(2), vramGB: +sum('vramGB').toFixed(2), poolGB,
      },
      dedicated: true,
    };
  }
  const apple = gpus.find((g) => g.vendor === 'apple');
  if (apple) return { acc: apple, dedicated: false };
  if (gpus.length) {
    gpus.sort((a, b) => b.fp16 - a.fp16);
    return { acc: gpus[0], dedicated: false };
  }
  // 没有可用 GPU：退化为纯 CPU
  return {
    acc: { vendor: 'none', name: '无可用 GPU（纯 CPU 推理）', vramGB: 0, fp32: 0, fp16: 0, bw: 0, igpu: true, unified: true, matched: false, cpuFallback: true },
    dedicated: false,
  };
}

function estimate(profile, catalog) {
  const cat = (catalog && Array.isArray(catalog.models) && catalog.models.length) ? catalog : DEFAULT_CATALOG;
  const ramGB = profile.ram.totalGB || 0;
  const { acc, dedicated } = pickAccelerator(profile);
  const isAppleUnified = acc.vendor === 'apple';
  const isIpuOnly = !dedicated && !isAppleUnified; // 核显或纯 CPU

  const reserve = clamp(ramGB * 0.22, 2.5, 10);
  const usableRam = Math.max(0, ramGB - reserve);
  const unifiedPool = Math.min(ramGB * 0.72, usableRam);

  let pool;         // 加速器可直接寻址的显存/统一内存（GB）
  let bw;           // 加速器内存带宽 GB/s
  let eff;          // 带宽利用效率（用于估算生成速度）
  let fitMode;      // 'dedicated' | 'unified' | 'igpu'
  let hybridPool = 0;

  if (dedicated) {
    pool = acc.poolGB != null ? acc.poolGB : Math.max(0.5, acc.vramGB - 0.8);
    bw = acc.bw;
    eff = 0.60;
    fitMode = 'dedicated';
    hybridPool = pool + usableRam * 0.9;
  } else if (isAppleUnified) {
    pool = unifiedPool;
    bw = acc.bw || profile.ram.bandwidthGBs;
    eff = 0.70;
    fitMode = 'unified';
  } else {
    pool = unifiedPool;
    bw = profile.ram.bandwidthGBs || acc.bw || 0;
    eff = 0.35;
    fitMode = 'igpu';
  }

  const fp16 = acc.fp16 || 0;
  const fp32 = acc.fp32 || 0;
  const npuTops = (profile.npu && profile.npu.tops) || 0;
  const cpuGflops = profile.cpu.gflops || 0;
  const ramBw = profile.ram.bandwidthGBs || 0;

  // ---------- 评分 ----------
  const computeScore = logScore(fp16, 0.8, 600);
  const memScore = logScore(pool, 2, 128);
  const bwScore = logScore(bw, 20, 2000);
  const platformScore = clamp(
    (npuTops ? Math.min(55, logScore(npuTops, 5, 60) * 0.6) : 0) + Math.min(45, cpuGflops / 25),
    0, 100,
  );
  const overall = Math.round(clamp(0.36 * computeScore + 0.28 * memScore + 0.30 * bwScore + 0.06 * platformScore, 0, 100));
  const grade = GRADE_TABLE.find((g) => overall >= g.min);

  // ---------- 模型适配 ----------
  const models = cat.models.map((m) => {
    const active = m.active || null;
    const weights = m.params * Q4_GB_PER_B;
    const kv = 0.8 + Math.min(m.params, 40) * 0.012;
    const sizeGB = r1(weights + kv);
    const activeBytes = (active || m.params) * Q4_GB_PER_B + 0.25;

    let fit; let tps = null; let status; let cls;
    if (sizeGB <= pool) {
      fit = 'gpu';
      tps = (bw * eff) / activeBytes;
    } else if (hybridPool && sizeGB <= hybridPool) {
      fit = 'hybrid';
      tps = (ramBw * 0.45) / activeBytes;
    } else {
      fit = 'none';
    }

    if (fit === 'none') { status = '无法运行'; cls = 'no'; }
    else if (fit === 'hybrid') {
      if (tps >= 6) { status = '内存混合运行'; cls = 'warn'; }
      else { status = '勉强可跑'; cls = 'warn'; }
    } else if (tps >= 30) { status = '极佳'; cls = 'great'; }
    else if (tps >= 12) { status = '流畅'; cls = 'good'; }
    else if (tps >= 5) { status = '可用'; cls = 'ok'; }
    else { status = '可加载·偏慢'; cls = 'slow'; }

    return {
      name: m.name, org: m.org || '', params: m.params, activeParams: active, type: m.type || 'dense',
      tag: m.tag || tierOf(m.params), quant: 'Q4_K_M', sizeGB, fit, status, cls,
      tps: tps == null ? null : Math.round(tps),
      downloads: Number(m.downloads) || 0, likes: Number(m.likes) || 0, activeEstimated: !!m.activeEstimated,
    };
  }).sort((a, b) => b.params - a.params);

  // 流畅/极佳 的模型
  const smooth = models.filter((m) => m.cls === 'great' || m.cls === 'good');
  const runnable = models.filter((m) => m.cls !== 'no');

  // 可流畅运行的最大稠密模型
  const maxDense = smooth.filter((m) => m.type === 'dense').sort((a, b) => b.params - a.params)[0] || null;
  const maxAny = smooth[0] || null;

  // 推荐模型（去重，最多 4 个）
  const recommended = [];
  const pushRec = (m, reason) => { if (m && !recommended.some((x) => x.name === m.name)) recommended.push({ name: m.name, reason, cls: m.cls, tps: m.tps }); };
  if (maxAny) pushRec(maxAny, '综合首选');
  if (maxDense) pushRec(maxDense, '最大稠密模型');
  const bestMoe = smooth.filter((m) => m.type === 'moe').sort((a, b) => b.params - a.params)[0];
  if (bestMoe) pushRec(bestMoe, 'MoE 高性价比');
  const light = smooth.filter((m) => m.params <= 4).sort((a, b) => b.tps - a.tps)[0];
  if (light) pushRec(light, '轻量高速');
  if (recommended.length < 2) {
    // 流畅档位太少时，补一个“可尝试”的模型：优先 GPU 可完全装下但偏慢的（选更快的），其次内存混合运行中最快的
    const gpuFit = runnable.filter((m) => (m.cls === 'ok' || m.cls === 'slow') && m.fit === 'gpu').sort((a, b) => b.tps - a.tps)[0];
    const hybrid = runnable.filter((m) => m.cls === 'warn').sort((a, b) => b.tps - a.tps)[0];
    const extra = gpuFit && gpuFit.tps >= 4 ? gpuFit : (hybrid || gpuFit);
    if (extra) pushRec(extra, extra.fit === 'hybrid' ? '可尝试（内存混合）' : '可尝试');
  }
  if (!recommended.length) {
    const fallback = runnable.sort((a, b) => a.params - b.params)[0];
    if (fallback) pushRec(fallback, '仅可勉强运行');
  }

  // 对比参考显卡
  let ref = null;
  if (fp16 > 0) {
    const n = nearestReference(fp16);
    if (n) ref = { name: n.name, ratio: r1(n.ratio), text: n.ratio >= 0.95 && n.ratio < 1.05 ? `≈ ${n.name}` : n.ratio >= 1 ? `≈ ${n.ratio.toFixed(1)}× ${n.name}` : `≈ ${n.name} 的 ${n.ratio.toFixed(1)} 倍` };
  }

  // 说明 / 提示
  const notes = [];
  if (profile.simulated) {
    notes.push(`当前为搜索得到的其他设备模拟配置（${profile.simulated.name}），并非本机实际硬件，结果按该配置的理论规格估算。`);
    if (profile.simulated.note) notes.push(profile.simulated.note + '。');
  }
  const fetchedAt = cat.fetchedAt || null;
  if (cat.live) {
    notes.push(`模型清单为实时获取：${cat.source} 当前近 30 天下载量最高的 text-generation 开源模型（取前 ${models.length} 个，抓取于 ${fmtTime(fetchedAt)}）。下载量仅统计主仓库、不含 GGUF 等社区转载，热度会随社区使用变化。`);
  } else if (cat.fromCache) {
    notes.push(`本次未能联网获取最新榜单（${cat.error || '网络不可用'}），模型清单使用上次联网缓存（${cat.source}，抓取于 ${fmtTime(fetchedAt)}）。`);
  } else {
    notes.push(`本次未能联网获取最新榜单（${cat.error || '网络不可用'}）且本机没有历史缓存，模型清单退回内置离线快照，可能不包含近期新发布的模型。`);
  }
  notes.push('MoE 模型的激活参数量优先从模型名解析（如 30B-A3B），名称未标注的按参数总量的 8% 经验估计（上限 60B）。');
  if (!dedicated && !isAppleUnified && !acc.cpuFallback) notes.push('仅检测到核显：大模型推理依赖系统内存，速度约为理论带宽的 35%，建议优先使用 Q4 量化的小参数模型。');
  if (acc.cpuFallback) notes.push('未检测到可用 GPU：按纯 CPU + 内存带宽估算，速度较慢。');
  if (acc.estimated) notes.push('显卡型号未在内置规格库中，算力按显存规模保守估算，结果仅供参考。');
  if (dedicated && acc.count > 1) notes.push(`多显卡估算：按 ${acc.count} 张 ${acc.baseName} 并联（张量并行）处理，显存与算力按 ${acc.count} 倍相加，带宽仍按单卡保守估算，实际还受卡间互联与框架支持影响。`);
  if (isAppleUnified) notes.push('Apple Silicon 采用统一内存架构：显存与系统内存共享，这里按内存总量的约 72% 作为 GPU 可用上限（系统默认建议值）。');
  if (dedicated && acc.vramGB > 0 && acc.vramGB <= 4) notes.push('显存不超过 4GB：建议使用 3B–4B 级 Q4 模型，或开启 CPU 混合推理运行 7B–8B 模型。');
  if (profile.ram.totalGB < 16) notes.push('内存小于 16GB：同时运行模型与系统应用容易吃紧内存，推荐 3B–8B 级小模型。');
  notes.push('速度估算按「生成阶段受显存带宽限制」模型计算：tokens/s ≈ 带宽 × 效率 ÷ 每 token 需读取的权重体积（Q4_K_M ≈ 0.6GB/十亿参数），实际值受上下文长度、批量大小、散热与驱动影响。');

  return {
    accelerator: {
      name: acc.name, baseName: acc.baseName || acc.name, count: acc.count || 1, vendor: acc.vendor, dedicated, unified: fitMode === 'unified',
      fp32: r1(fp32), fp16: r1(fp16), bw: r1(bw), vramGB: acc.vramGB || 0, matched: acc.matched !== false,
    },
    pools: {
      gpuPoolGB: r1(pool), usableRamGB: r1(usableRam), unifiedPoolGB: r1(unifiedPool), hybridPoolGB: r1(hybridPool),
      ramTotalGB: ramGB, fitMode,
    },
    score: {
      overall, grade: grade.label, gradeTitle: grade.title, gradeDesc: grade.desc,
      subs: [
        { key: 'compute', label: 'AI 算力', value: fp16 >= 1 ? r1(fp16) : fp16, unit: 'TFLOPS (FP16)', score: Math.round(computeScore), desc: '决定提示词处理与训练/微调速度' },
        { key: 'memory', label: '模型容量', value: r1(pool), unit: 'GB 可用', score: Math.round(memScore), desc: '决定能装下多大的模型' },
        { key: 'bandwidth', label: '显存带宽', value: r1(bw), unit: 'GB/s', score: Math.round(bwScore), desc: '决定逐字生成速度' },
        { key: 'platform', label: '平台加成', value: npuTops ? npuTops : Math.round(cpuGflops), unit: npuTops ? 'TOPS (NPU)' : 'GFLOPS (CPU)', score: Math.round(platformScore), desc: 'NPU 与 CPU 的辅助算力' },
      ],
    },
    ref,
    models,
    recommended,
    catalog: {
      live: !!cat.live, fromCache: !!cat.fromCache, source: cat.source || '内置离线快照',
      sourceUrl: cat.sourceUrl || null, fetchedAt, fetchedAtText: fmtTime(fetchedAt),
      count: models.length, error: cat.error || null,
    },
    capacity: {
      maxDense: maxDense ? maxDense.name : null,
      maxDenseNote: maxDense ? `Q4 量化约 ${maxDense.sizeGB}GB，预计 ${maxDense.tps} tok/s` : null,
      maxAny: maxAny ? maxAny.name : null,
      maxAnyNote: maxAny ? `Q4 量化约 ${maxAny.sizeGB}GB，预计 ${maxAny.tps} tok/s` : null,
      runnableCount: runnable.length,
    },
    notes,
  };
}

module.exports = { estimate, DEFAULT_CATALOG };
