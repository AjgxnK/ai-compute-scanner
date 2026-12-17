'use strict';
/* 用合成硬件档案验证估算模型在各种档位机器上的表现（node test/mock.js） */
const { estimate } = require('../src/estimate');
const { lookupGpu } = require('../src/detect/gpudb');
const { lookupAppleChip } = require('../src/detect/chipdb');

function intelProfile({ cpu, cores, ghz, ram, ramType, ramSpeed, ramBw, gpuName, vram, npu }) {
  const g = lookupGpu(gpuName, vram);
  if (g && g.igpu) g.bw = ramBw;
  return {
    platform: 'win32',
    os: { name: 'Windows', version: 'Windows 11', arch: '64 位' },
    machine: { name: 'Mock PC', model: 'Mock', isLaptop: false, isAppleSilicon: false },
    cpu: { name: cpu, physicalCores: cores, logicalCores: cores * 2, baseGHz: ghz, arch: 'x64', gflops: cores * 32 * ghz * 1.15 * 0.85 | 0 },
    ram: { totalGB: ram, type: ramType, speedMTs: ramSpeed, bandwidthGBs: ramBw, channels: 2, unified: false },
    npu: npu || null,
    gpus: [g],
    rawGpus: [], disk: { totalGB: 1024, freeGB: 500 },
  };
}

function appleProfile(chipName, ram, gpuCores) {
  const c = lookupAppleChip(chipName, gpuCores);
  return {
    platform: 'darwin',
    os: { name: 'macOS', version: '15.0', arch: 'arm64 (Apple Silicon)' },
    machine: { name: 'MacBook Pro', model: 'Mac16,5', isLaptop: true, isAppleSilicon: true },
    cpu: { name: chipName, physicalCores: 12, logicalCores: 12, baseGHz: 0, arch: 'arm64', gflops: c.cpuGF },
    ram: { totalGB: ram, type: 'Unified LPDDR5', speedMTs: 0, bandwidthGBs: c.bw, channels: 0, unified: true },
    npu: { name: 'Apple Neural Engine（16 核）', tops: c.aneTops, vendor: 'apple' },
    gpus: [{ vendor: 'apple', name: `Apple ${c.key} GPU（${c.gpuCores} 核）`, vramGB: 0, fp32: c.gpuFp32, fp16: c.gpuFp32 * 2, bw: c.bw, igpu: true, unified: true, matched: true }],
    rawGpus: [], disk: { totalGB: 512, freeGB: 200 },
  };
}

const cases = [
  ['办公本 · i5-1240P Iris Xe 16G', intelProfile({ cpu: '12th Gen Intel(R) Core(TM) i5-1240P', cores: 12, ghz: 1.7, ram: 16, ramType: 'LPDDR5', ramSpeed: 4800, ramBw: 76.8, gpuName: 'Intel(R) Iris(R) Xe Graphics', vram: 0 })],
  ['主流游戏本 · RTX 4060 Laptop 8G + 16G', intelProfile({ cpu: '13th Gen Intel(R) Core(TM) i7-13650HX', cores: 14, ghz: 2.6, ram: 16, ramType: 'DDR5', ramSpeed: 4800, ramBw: 76.8, gpuName: 'NVIDIA GeForce RTX 4060 Laptop GPU', vram: 8 })],
  ['甜品台式 · RTX 4070 SUPER + 32G', intelProfile({ cpu: 'Intel(R) Core(TM) i5-13600K', cores: 14, ghz: 3.5, ram: 32, ramType: 'DDR5', ramSpeed: 6000, ramBw: 96, gpuName: 'NVIDIA GeForce RTX 4070 SUPER', vram: 12 })],
  ['高端台式 · RTX 4090 + 64G', intelProfile({ cpu: 'Intel(R) Core(TM) i9-13900K', cores: 24, ghz: 3.0, ram: 64, ramType: 'DDR5', ramSpeed: 5600, ramBw: 89.6, gpuName: 'NVIDIA GeForce RTX 4090', vram: 24, npu: { name: 'Intel(R) AI Boost', tops: 13, vendor: 'intel' } })],
  ['顶配 · RTX 5090 + 128G', intelProfile({ cpu: 'AMD Ryzen 7 9800X3D 8-Core Processor', cores: 8, ghz: 4.7, ram: 128, ramType: 'DDR5', ramSpeed: 6000, ramBw: 96, gpuName: 'NVIDIA GeForce RTX 5090', vram: 32 })],
  ['MacBook Air M2 8G', appleProfile('Apple M2', 8, 8)],
  ['MacBook Pro M2 Pro 16G', appleProfile('Apple M2 Pro', 16, 16)],
  ['MacBook Pro M3 Max 36G', appleProfile('Apple M3 Max', 36, 30)],
  ['MacBook Pro M4 Pro 24G', appleProfile('Apple M4 Pro', 24, 20)],
  ['Mac Studio M3 Ultra 96G', appleProfile('Apple M3 Ultra', 96, 80)],
  ['老台式 · GTX 1060 6G + 16G', intelProfile({ cpu: 'Intel(R) Core(TM) i7-8700 CPU @ 3.20GHz', cores: 6, ghz: 3.2, ram: 16, ramType: 'DDR4', ramSpeed: 2666, ramBw: 42.6, gpuName: 'NVIDIA GeForce GTX 1060 6GB', vram: 6 })],
  ['未知显卡 · 16G', intelProfile({ cpu: 'Intel(R) Core(TM) i7-13700K', cores: 16, ghz: 3.4, ram: 32, ramType: 'DDR5', ramSpeed: 5600, ramBw: 89.6, gpuName: 'Some Future GPU 16GB', vram: 16 })],
];

for (const [label, p] of cases) {
  const e = estimate(p);
  const m = e.models;
  const get = (n) => m.find((x) => x.name === n);
  console.log(`\n== ${label}`);
  console.log(`   score ${e.score.overall} (${e.score.grade} ${e.score.gradeTitle}) | FP16 ${e.accelerator.fp16} TF | bw ${e.accelerator.bw} GB/s | pool ${e.pools.gpuPoolGB}G | ${e.ref ? e.ref.text : ''}`);
  console.log(`   subs: ${e.score.subs.map((s) => s.label + '=' + s.score).join(', ')}`);
  console.log(`   maxDense: ${e.capacity.maxDense} | maxAny: ${e.capacity.maxAny} | runnable ${e.capacity.runnableCount}/${m.length}`);
  console.log(`   recs: ${e.recommended.map((r) => `${r.name}(${r.reason}${r.tps != null ? ',' + r.tps + 't/s' : ''})`).join(' / ')}`);
  const pick = ['Qwen3-8B', 'Qwen3-14B', 'Qwen3-32B', 'Llama-3.3-70B', 'Qwen3-30B-A3B', 'gpt-oss-120b', 'DeepSeek-V3 / R1 (671B)'];
  console.log('   ' + pick.map((n) => { const x = get(n); return `${n.split('-')[0]}${x.params}B:${x.cls}/${x.tps ?? '-'}`; }).join('  '));
}
