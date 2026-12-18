'use strict';
/** 单测：其他设备搜索（含未收录芯片预估）与配置估算 */
const assert = require('assert');
const { searchDevices, buildProfile } = require('../src/detect/devices');
const { estimate } = require('../src/estimate');

// 1) mac mini m6：库中无 M6，应生成“预估配置”并标注 estimated
const r = searchDevices('mac mini m6');
assert.strictEqual(r.results.length, 1, 'mac mini m6 应有 1 条结果');
const m6 = r.results[0];
assert.strictEqual(m6.id, 'mac-mini-m6');
assert.strictEqual(m6.estimatedChip, true, 'M6 应标记为按代际推算');
assert(m6.ramOptions.length >= 3, '应有多个内存配置可选');
assert(m6.chip.bw > 153, 'M6 带宽应高于 M5 基线 153GB/s');

// 2) 已知机型 / 大小写 / 简写 / 内存筛选
const mbp = searchDevices('MacBook Pro M4 Pro 48G');
assert.strictEqual(mbp.results.length, 1);
assert.strictEqual(mbp.results[0].chipKey, 'M4 Pro');
assert.strictEqual(mbp.results[0].defaultRam, 48);
assert(searchDevices('mbp m3 max').results.some((x) => x.chipKey === 'M3 Max'), '简写 mbp 可识别');
assert(searchDevices('mac mini').results.length === 4, 'mac mini 不带芯片时应列出各代');

// 3) 只输入芯片时列出主流家族
const onlyChip = searchDevices('m6');
assert(onlyChip.results.length >= 3 && onlyChip.results.every((x) => x.chipKey === 'M6'));

// 4) Windows 机型与显卡搜索
const legion = searchDevices('拯救者 4070');
assert.strictEqual(legion.results.length, 1);
assert.strictEqual(legion.results[0].platform, 'win32');
assert(legion.results[0].gpuOptions.some((g) => g.includes('4070')));
const rtx = searchDevices('rtx 4090');
assert(rtx.results.length >= 1 && rtx.results[0].id.includes('4090'));

// 5) 构造 Apple 配置并估算
const p = buildProfile('mac-mini-m6', { ramGB: 32, gpuCores: 10 });
assert.strictEqual(p.ram.totalGB, 32);
assert.strictEqual(p.ram.unified, true);
assert(p.gpus[0].name.includes('Apple M6 GPU'));
assert(p.simulated && p.simulated.estimatedChip === true);
const e = estimate(p);
assert(e.score.overall > 0 && e.score.grade, '应得到评分');
assert(e.models.length > 0 && e.models.some((m) => m.cls !== 'no'), '至少应有可运行模型');
assert(e.notes[0].includes('模拟配置'), '首条说明应标注模拟配置');
assert(e.notes.some((n) => n.includes('未收录 M6') || n.includes('推算')), '应包含未收录芯片说明');

// 6) 32GB 统一内存的 M6 mini 应优于 16GB 版本（模型容量分更高）
const e16 = estimate(buildProfile('mac-mini-m6', { ramGB: 16, gpuCores: 10 }));
assert(e.score.overall >= e16.score.overall, '内存更大综合分不应更低');
assert(e.pools.gpuPoolGB > e16.pools.gpuPoolGB);

// 7) Windows 机型配置构造
const w = searchDevices('外星人')[0] || searchDevices('外星人').results[0];
const wp = buildProfile(w.id, { ramGB: 32, gpuName: w.gpuOptions[1] });
assert.strictEqual(wp.gpus[0].vendor, 'nvidia');
assert(wp.gpus[0].vramGB === 12, '应使用所选 4080 的 12GB 显存');
const we = estimate(wp);
assert(we.score.overall > 40);

console.log(`devices.test 通过：M6 mini 32GB 综合分 ${e.score.overall}（${e.score.grade}），FP16 ${e.accelerator.fp16} TFLOPS，带宽 ${e.accelerator.bw} GB/s；Windows 外星人 4080 综合分 ${we.score.overall}`);
