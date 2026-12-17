'use strict';
/**
 * 实时大模型目录：
 *  在线时从 Hugging Face 模型榜（优先国内可直连的 hf-mirror.com 镜像）按近 30 天下载量拉取
 *  text-generation 模型，自动过滤掉嵌入/重排/多模态/量化版/未发布权重的仓库，得到当前最热的开源模型；
 *  离线时依次退回到：上次联网缓存 -> 内置离线快照。
 */

const FALLBACK_MODELS = [
  { name: 'Qwen3-0.6B', params: 0.6, type: 'dense', tag: '超轻量' },
  { name: 'Qwen3-1.7B', params: 1.7, type: 'dense', tag: '超轻量' },
  { name: 'Llama-3.2-3B', params: 3.2, type: 'dense', tag: '轻量' },
  { name: 'Qwen3-4B', params: 4.0, type: 'dense', tag: '轻量' },
  { name: 'Gemma-3-4B', params: 4.0, type: 'dense', tag: '轻量' },
  { name: 'Phi-4-mini', params: 3.8, type: 'dense', tag: '轻量' },
  { name: 'Qwen2.5-7B', params: 7.6, type: 'dense', tag: '主流' },
  { name: 'DeepSeek-R1-Distill-8B', params: 8.0, type: 'dense', tag: '主流' },
  { name: 'Llama-3.1-8B', params: 8.0, type: 'dense', tag: '主流' },
  { name: 'Qwen3-8B', params: 8.2, type: 'dense', tag: '主流' },
  { name: 'GLM-4-9B', params: 9.4, type: 'dense', tag: '主流' },
  { name: 'Gemma-3-12B', params: 12.2, type: 'dense', tag: '主流' },
  { name: 'Phi-4 (14B)', params: 14.7, type: 'dense', tag: '进阶' },
  { name: 'Qwen3-14B', params: 14.8, type: 'dense', tag: '进阶' },
  { name: 'DeepSeek-R1-Distill-14B', params: 14.8, type: 'dense', tag: '进阶' },
  { name: 'gpt-oss-20b', params: 21, active: 3.6, type: 'moe', tag: 'MoE' },
  { name: 'Mistral-Small-3.2-24B', params: 24, type: 'dense', tag: '进阶' },
  { name: 'Gemma-3-27B', params: 27.4, type: 'dense', tag: '进阶' },
  { name: 'Qwen3-30B-A3B', params: 30.5, active: 3.3, type: 'moe', tag: 'MoE' },
  { name: 'Qwen2.5-32B', params: 32.5, type: 'dense', tag: '大模型' },
  { name: 'Qwen3-32B', params: 32.8, type: 'dense', tag: '大模型' },
  { name: 'Llama-3.3-70B', params: 70.6, type: 'dense', tag: '超大' },
  { name: 'DeepSeek-R1-Distill-70B', params: 70.6, type: 'dense', tag: '超大' },
  { name: 'Qwen2.5-72B', params: 72.7, type: 'dense', tag: '超大' },
  { name: 'Llama-4-Scout (109B-A17B)', params: 109, active: 17, type: 'moe', tag: 'MoE' },
  { name: 'gpt-oss-120b', params: 117, active: 5.1, type: 'moe', tag: 'MoE' },
  { name: 'Qwen3-235B-A22B', params: 235, active: 22, type: 'moe', tag: 'MoE' },
  { name: 'DeepSeek-V3 / R1 (671B)', params: 671, active: 37, type: 'moe', tag: 'MoE' },
];

// 镜像优先（国内可直连），官方站兜底
const SOURCES = [
  { base: 'https://hf-mirror.com', label: 'Hugging Face 镜像（hf-mirror.com）' },
  { base: 'https://huggingface.co', label: 'Hugging Face 官方站' },
];

const QUERY = '/api/models?sort=downloads&direction=-1&limit=100&filter=text-generation&pipeline_tag=text-generation'
  + '&expand[]=safetensors&expand[]=tags&expand[]=config&expand[]=likes';

const MAX_MODELS = 36;

// 名称里带这些独立词元的，视为量化版 / 微调变体 / 老式小模型 / 非对话模型，直接排除
const EXCLUDE_TOKEN = /(^|[-_/. ])(fp8|fp4|int4|int8|awq|gptq|gguf|nvfp4|mlx|bnb|4bit|8bit|2bit|1bit|w4a16|exl2|gsq|abliterated|uncensored|heretic|obliterated|base|tiny|random|gpt2|distilgpt2|bloom|bloomz|opt|falcon|vl|vision|omni)(?=$|[-_/. \d])/i;
const EXCLUDE_NAME = /embed|rerank|reward|guard|whisper|tts|diffusion|ocr|moondream|llava|internvl|pixtral|idefics|starcoder|grok-1/i;
const EXCLUDE_TAGS = ['image-text-to-text', 'audio-text-to-text', 'any-to-any', 'sentence-similarity', 'feature-extraction', 'automatic-speech-recognition', 'text-to-speech', 'text-to-image'];

function roundParams(v) {
  if (v < 1) return Math.round(v * 100) / 100;
  return Math.round(v * 10) / 10;
}

function canonicalKey(name) {
  let s = String(name || '').toLowerCase();
  s = s.replace(/(^|[-_ ])(instruct|chat|it)(?=$|[-_ ])/g, '');
  s = s.replace(/(^|[-_ ])v\d+(\.\d+)*(?=$|[-_ ])/g, '');
  s = s.replace(/[-_](\d{4}|\d{6,8})(?=$|[-_ ])/g, '');
  return s.replace(/[-_ ]+/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * 纯函数：把 HF /api/models 返回的数组转成应用内部模型清单（便于单测）
 */
function buildCatalog(raw) {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map();

  for (const m of raw) {
    if (!m || !m.id) continue;
    const total = m.safetensors && Number(m.safetensors.total);
    if (!(total > 0)) continue;                       // 无权重参数信息（多为纯 GGUF 转载仓）
    const params = total / 1e9;
    if (params < 0.3 || params > 3000) continue;      // 过滤玩具模型与超大实验模型

    const [org, short] = String(m.id).split('/');
    if (!short) continue;
    const tags = Array.isArray(m.tags) ? m.tags : [];
    const tagSet = new Set(tags.map((t) => String(t).toLowerCase()));
    if (EXCLUDE_TAGS.some((t) => tagSet.has(t))) continue;
    if (tagSet.has('gguf')) continue;
    if (EXCLUDE_TOKEN.test(short) || EXCLUDE_NAME.test(short)) continue;

    const cfg = m.config || {};
    const arch = Array.isArray(cfg.architectures) ? cfg.architectures.join(' ') : String(cfg.architectures || cfg.model_type || '');

    const modelType = String(cfg.model_type || '');

    // MoE 识别：配置里有专家字段（num_experts_per_tok / num_experts）/ 架构或 model_type 名带 moe / 名称里带 A3B 这类激活参数量
    let active = null;
    const am = short.match(/(\d+(?:\.\d+)?)\s*B\s*[-_ ]?\s*A(\d+(?:\.\d+)?)\s*B/i);
    if (am) active = parseFloat(am[2]);
    const looksMoe = cfg.num_experts_per_tok != null || cfg.num_experts != null ||
      /moe/i.test(arch) || /moe/i.test(modelType) || active != null || tagSet.has('moe');
    if (looksMoe && active == null) active = Math.min(60, Math.max(0.5, roundParams(params * 0.08)));
    const type = (looksMoe && active != null && active < params * 0.6) ? 'moe' : 'dense';

    const item = {
      name: short,
      org: org || '',
      params: roundParams(params),
      active: type === 'moe' ? active : null,
      type,
      downloads: Number(m.downloads) || 0,
      likes: Number(m.likes) || 0,
      tag: type === 'moe' ? 'MoE' : '稠密',
      activeEstimated: type === 'moe' && !am,
    };

    const key = canonicalKey(short);
    const prev = byKey.get(key);
    if (!prev || item.downloads > prev.downloads) byKey.set(key, item);
  }

  return Array.from(byKey.values())
    .sort((a, b) => b.downloads - a.downloads)
    .slice(0, MAX_MODELS)
    .sort((a, b) => b.params - a.params);
}

async function fetchJson(url, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'ai-compute-scanner/1.1' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function readCache(file) {
  if (!file) return null;
  try {
    const c = JSON.parse(require('fs').readFileSync(file, 'utf8'));
    if (c && Array.isArray(c.models) && c.models.length >= 6) return c;
  } catch (e) { /* ignore */ }
  return null;
}

function writeCache(file, data) {
  if (!file) return;
  try {
    const fs = require('fs');
    const path = require('path');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data));
  } catch (e) { /* ignore */ }
}

/**
 * 获取模型目录（永不抛错）
 * @param {{onProgress?:(msg:string)=>void, cacheFile?:string}} opts
 * @returns {Promise<{live:boolean, fromCache:boolean, source:string, fetchedAt:number, models:Array, error?:string}>}
 */
async function fetchCatalog(opts = {}) {
  const { onProgress = () => {}, cacheFile = null } = opts;
  let lastErr = null;
  for (const src of SOURCES) {
    try {
      onProgress(`联网获取最新大模型榜单（${src.label}）…`);
      const raw = await fetchJson(src.base + QUERY, 9000);
      const models = buildCatalog(raw);
      if (models.length >= 6) {
        const data = { live: true, fromCache: false, source: src.label, sourceUrl: src.base, fetchedAt: Date.now(), models };
        writeCache(cacheFile, { source: src.label, fetchedAt: data.fetchedAt, models });
        return data;
      }
      lastErr = new Error('返回数据中没有可用的文本大模型');
    } catch (e) {
      lastErr = e;
    }
  }

  // 联网失败：先用上次成功抓取的缓存，再退回内置快照
  const cache = readCache(cacheFile);
  if (cache) {
    return {
      live: false, fromCache: true, source: cache.source || '上次联网缓存', fetchedAt: cache.fetchedAt || Date.now(),
      models: cache.models, error: String((lastErr && lastErr.message) || lastErr || '网络不可用'),
    };
  }
  return {
    live: false, fromCache: false, source: '内置离线快照', fetchedAt: Date.now(),
    models: FALLBACK_MODELS, error: String((lastErr && lastErr.message) || lastErr || '网络不可用'),
  };
}

module.exports = { fetchCatalog, buildCatalog, canonicalKey, FALLBACK_MODELS, MAX_MODELS };
