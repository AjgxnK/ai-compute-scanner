'use strict';
/** 离线单测：用真实保存的 HF 榜单样本验证 buildCatalog 与 fetchCatalog 的降级逻辑 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildCatalog, canonicalKey, FALLBACK_MODELS, MAX_MODELS } = require('../src/catalog');
const { estimate } = require('../src/estimate');

const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture_hf_dl100.json'), 'utf8'));
const models = buildCatalog(raw);

assert(models.length >= 15 && models.length <= MAX_MODELS, `模型数 ${models.length} 应在 15..${MAX_MODELS}`);
assert(models.every((m) => m.params >= 0.3 && m.params <= 3000), '参数量范围过滤');
assert(models.every((m) => m.name && m.org && m.downloads > 0), '字段完整');
assert(models.every((m) => m.type !== 'moe' || (m.active > 0 && m.active < m.params)), 'MoE 激活参数量有效');
assert(!models.some((m) => /embed|rerank|gguf|fp8|awq|gptq/i.test(m.name)), '黑名单过滤');

const byName = (n) => models.find((m) => m.name === n);
const qwen = byName('Qwen3-30B-A3B');
assert(qwen && qwen.type === 'moe' && qwen.active === 3 && qwen.activeEstimated === false, '名称解析 MoE 激活参数');
const oss20 = byName('gpt-oss-20b');
assert(oss20 && oss20.type === 'moe' && oss20.activeEstimated === true, '配置字段识别 MoE');
const r1 = byName('DeepSeek-R1');
assert(r1 && r1.type === 'moe', 'DeepSeek-R1 识别为 MoE');

// 去重：同系列 instruct/chat/版本号只保留下载量最高者
const keys = models.map((m) => canonicalKey(m.name));
assert.strictEqual(new Set(keys).size, keys.length, '去重后 key 唯一');
assert.strictEqual(canonicalKey('Qwen3-8B-Instruct'), canonicalKey('Qwen3-8B'));
assert.strictEqual(canonicalKey('Qwen3-8B-Instruct'), canonicalKey('Qwen3-8B-Instruct-2507'));

// 按下载量取前 N 后再按参数量降序
for (let i = 1; i < models.length; i++) assert(models[i - 1].params >= models[i].params, '参数量降序');

// 与估算模块衔接
const catalog = { live: true, fromCache: false, source: 'Hugging Face 镜像（hf-mirror.com）', fetchedAt: Date.now(), models };
const profile = { ram: { totalGB: 32, bandwidthGBs: 100 }, cpu: { gflops: 300 }, gpus: [{ vendor: 'nvidia', name: 'RTX 4090', vramGB: 24, fp32: 82.6, fp16: 165, bw: 1008, igpu: false }], npu: null };
const est = estimate(profile, catalog);
assert(est.models.length === models.length && est.catalog.live === true && est.catalog.count === models.length);
assert(est.notes[0].includes('实时获取'), '首条说明为实时来源');
const ossRow = est.models.find((m) => m.name === 'gpt-20b' || m.name === 'gpt-oss-20b');
assert(ossRow && ossRow.tps > 0, '实时模型有速度估算');

// 不传 catalog 时退回内置离线快照
const est2 = estimate(profile);
assert.strictEqual(est2.models.length, FALLBACK_MODELS.length);
assert.strictEqual(est2.catalog.live, false);

// fetchCatalog 在无网络/无缓存时返回内置快照而非抛错
(async () => {
  const tmp = path.join(os.tmpdir(), `aisc-cat-${Date.now()}.json`);
  const { fetchCatalog } = require('../src/catalog');
  const origFetch = global.fetch;
  global.fetch = async () => { throw new Error('offline'); };
  const r = await fetchCatalog({ cacheFile: tmp });
  assert.strictEqual(r.live, false);
  assert.strictEqual(r.fromCache, false);
  assert.strictEqual(r.models.length, FALLBACK_MODELS.length);
  assert(r.error.includes('offline'));
  global.fetch = origFetch;
  console.log(`catalog.test 通过：${models.length} 个实时模型，MoE ${models.filter((m) => m.type === 'moe').length} 个；RTX 4090 推荐 ${est.recommended.map((x) => x.name).join(' / ')}`);
})();
