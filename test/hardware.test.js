'use strict';
/** 单测：硬件搜索（显卡/处理器）、网页摘要解析、信息源与估算衔接（离线，不依赖网络） */
const assert = require('assert');
const { searchHardware, buildHardwareProfile, detectKind, parseWebGpu, parseWebCpu, RAM_OPTIONS } = require('../src/detect/hardware');
const { parseBingHtml, decodeHtml } = require('../src/websearch');
const { estimate } = require('../src/estimate');

// 1) 分类识别
assert.strictEqual(detectKind('rtx4060'), 'gpu');
assert.strictEqual(detectKind('rtx pro 6000'), 'gpu');
assert.strictEqual(detectKind('英特尔 i9 14900k'), 'cpu');
assert.strictEqual(detectKind('i9 14900k'), 'cpu');
assert.strictEqual(detectKind('ryzen 7 9800x3d'), 'cpu');

// 2) 必应结果页解析
const sample = `<ol><li class="b_algo"><h2><a href="https://www.nvidia.cn/x">GeForce RTX 4060 显卡</a></h2><p>显存 8GB，带宽 272 GB/s &amp; 更多</p></li>
<li class="b_algo"><h2><a href="https://www.techpowerup.com/gpu-specs/geforce-rtx-4060.c4107">RTX 4060 Specs</a></h2><p>The GeForce RTX 4060&ensp;·&ensp;8 GB GDDR6</p></li></ol>`;
const parsed = parseBingHtml(sample, 5);
assert.strictEqual(parsed.length, 2);
assert.strictEqual(parsed[0].site, 'nvidia.cn');
assert(parsed[0].snippet.includes('&') && !parsed[0].snippet.includes('&amp;'));
assert(!parsed[1].snippet.includes('&ensp;'));
assert.strictEqual(decodeHtml('a&ensp;b&nbsp;c'), 'a b c');

// 3) 网页摘要规格提取
const g = parseWebGpu('显存容量 16GB GDDR7，显存带宽 896 GB/s，FP32 算力 43.9 TFLOPS');
assert.strictEqual(g.vramGB, 16);
assert.strictEqual(g.bw, 896);
assert.strictEqual(g.fp32, 43.9);
const c = parseWebCpu('20 核 28 线程，基础频率 3.4 GHz，睿频 5.6 GHz');
assert.strictEqual(c.cores, 20);
assert.strictEqual(c.threads, 28);
assert.strictEqual(c.baseGHz, 3.4);

(async () => {
  // 4) 断网环境下仍能用内置规格库给出结果
  const origFetch = global.fetch;
  global.fetch = async () => { throw new Error('offline'); };
  const gpuRes = await searchHardware('rtx4060');
  assert.strictEqual(gpuRes.kind, 'gpu');
  const gpu = gpuRes.results[0];
  assert.strictEqual(gpu.name, 'NVIDIA RTX 4060');
  assert.strictEqual(gpu.vramGB, 8);
  assert.strictEqual(gpu.bw, 272);
  assert.strictEqual(gpu.matched, true);
  assert.strictEqual(gpu.webChecked, false);
  assert.strictEqual(gpu.sources.length, 0);

  const pro = (await searchHardware('rtx pro 6000')).results[0];
  assert.strictEqual(pro.name, 'NVIDIA RTX PRO 6000 Blackwell');
  assert.strictEqual(pro.vramGB, 96);
  assert.strictEqual(pro.bw, 1792);

  const cpuRes = await searchHardware('英特尔 i9 14900k');
  assert.strictEqual(cpuRes.kind, 'cpu');
  const cpu = cpuRes.results[0];
  assert.strictEqual(cpu.name, 'Intel Core i9-14900K');
  assert.strictEqual(cpu.cores, 24);
  assert.strictEqual(cpu.threads, 32);
  assert(cpu.gflops > 1500, 'CPU GFLOPS 估算合理');
  global.fetch = origFetch;

  // 5) 生成档案并估算（CPU + 独显）
  const p = buildHardwareProfile(cpu, { ramGB: 32, gpuName: 'RTX 4070' });
  assert.strictEqual(p.cpu.name, 'Intel Core i9-14900K');
  assert.strictEqual(p.ram.totalGB, 32);
  const g4070 = p.gpus[0];
  assert(g4070.name.includes('RTX 4070') && g4070.vramGB === 12);
  const e = estimate(p);
  assert(e.score.overall > 30 && e.models.length > 0);
  assert(e.notes[0].includes('模拟配置'), '说明应标注模拟配置');

  // 6) 仅集成显卡的处理器档案
  const igp = buildHardwareProfile(cpu, { ramGB: 16, gpuName: '集成显卡' });
  assert(igp.gpus[0] && igp.gpus[0].igpu === true, '应使用处理器核显');
  assert(estimate(igp).score.overall > 0);

  // 7) GPU 项档案
  const gp = buildHardwareProfile(pro, { ramGB: 64 });
  assert(gp.gpus[0].vramGB === 96 && gp.gpus[0].bw === 1792);
  const ge = estimate(gp);
  assert(ge.score.overall >= 70, 'RTX PRO 6000 应达到高分段');

  // 8) 更大内存档位（最高 1TB）与通道数
  assert(RAM_OPTIONS.includes(256) && RAM_OPTIONS.includes(512) && RAM_OPTIONS.includes(1024));
  const big = buildHardwareProfile(cpu, { ramGB: 1024, gpuName: '集成显卡' });
  assert.strictEqual(big.ram.totalGB, 1024);
  assert.strictEqual(big.ram.channels, 8);
  assert.strictEqual(big.ram.bandwidthGBs, 358.4);

  // 9) 多显卡并联：显存与算力相加，带宽按单卡
  const g4090 = (await searchHardware('rtx 4090')).results[0];
  const multi = buildHardwareProfile(g4090, { ramGB: 256, gpuCount: 4 });
  assert.strictEqual(multi.gpus.length, 4);
  const me = estimate(multi);
  assert.strictEqual(me.accelerator.count, 4);
  assert(me.accelerator.name.startsWith('4 × '), '加速器名称应体现 4 张并联');
  assert(Math.abs(me.accelerator.vramGB - 4 * g4090.vramGB) < 0.01);
  assert(Math.abs(me.accelerator.fp16 - 4 * g4090.fp16) < 0.1);
  assert.strictEqual(me.accelerator.bw, g4090.bw);
  assert(me.score.overall > estimate(buildHardwareProfile(g4090, { ramGB: 32 })).score.overall + 15, '多卡综合分应显著提升');
  assert(me.notes.some((n) => n.includes('多显卡估算')));

  // 10) 处理器 + 多张独立显卡
  const cg = buildHardwareProfile(cpu, { ramGB: 512, gpuName: 'RTX PRO 6000 Blackwell', gpuCount: 8 });
  assert.strictEqual(cg.gpus.length, 8);
  const ce = estimate(cg);
  assert.strictEqual(ce.accelerator.count, 8);
  assert.strictEqual(cg.ram.channels, 8);
  // 集成显卡时 gpuCount 不生效
  const ig = buildHardwareProfile(cpu, { ramGB: 32, gpuName: '集成显卡', gpuCount: 4 });
  assert.strictEqual(ig.gpus.length, 1);

  // 11) 新增简写与型号：r7 9800x3d 等
  const r7 = (await searchHardware('r7 9800x3d')).results[0];
  assert.strictEqual(r7.name, 'AMD Ryzen 7 9800X3D');
  assert.strictEqual(r7.matched, true);

  console.log(`hardware.test 通过：RTX 4060 参考主机 ${estimate(buildHardwareProfile(gpu, { ramGB: 32 })).score.overall} 分；i9-14900K+RTX 4070 ${e.score.overall} 分；RTX PRO 6000 ${ge.score.overall} 分；4×RTX 4090/256GB ${me.score.overall} 分；8×RTX PRO 6000/1TB ${ce.score.overall} 分`);
})().catch((err) => { console.error(err); process.exit(1); });
