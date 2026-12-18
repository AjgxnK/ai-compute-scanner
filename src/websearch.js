'use strict';
/**
 * 轻量网络搜索（主进程内使用）：抓取必应中国（cn.bing.com）搜索结果页，
 * 提取标题 / 链接 / 摘要，用于给设备和硬件规格提供信息源链接。
 * 带超时、内存缓存与并发去重，避免网络慢时拖慢界面。
 */

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const cache = new Map(); // key -> { at, value }
const pageCache = new Map(); // url -> { at, text }
const inflight = new Map();
const TTL_MS = 10 * 60 * 1000;
const FAIL_TTL_MS = 30 * 1000;
const PAGE_TTL_MS = 30 * 60 * 1000;

function decodeHtml(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|&ensp;|&emsp;|&thinsp;/g, ' ')
    .replace(/&middot;/g, '·')
    .replace(/&hellip;/g, '…')
    .replace(/&laquo;|&raquo;/g, '')
    .replace(/&ldquo;|&rdquo;|&lsquo;|&rsquo;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseBingHtml(html, limit) {
  const out = [];
  const blocks = String(html || '').match(/<li class="b_algo"[\s\S]*?<\/li>/g) || [];
  for (const b of blocks) {
    const m = b.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!m) continue;
    let url = decodeHtml(m[1]);
    if (!/^https?:\/\//i.test(url)) continue;
    if (/bing\.com\/ck\/a|go\.microsoft\.com/.test(url)) continue;
    const title = decodeHtml(m[2]);
    const pm = b.match(/<p[^>]*>([\s\S]*?)<\/p>/) || b.match(/<div class="b_caption"[^>]*>([\s\S]*?)<\/div>/);
    const snippet = pm ? decodeHtml(pm[1]) : '';
    let site = '';
    try { site = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { /* ignore */ }
    if (!out.some((x) => x.url === url)) out.push({ title, url, snippet, site });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 搜索网页（必应中国），永不抛错；失败返回 []。
 * @param {string} query
 * @param {{limit?:number, timeoutMs?:number}} opts
 * @returns {Promise<Array<{title:string,url:string,snippet:string,site:string}>>}
 */
async function bingSearch(query, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const limit = opts.limit || 5;
  const timeoutMs = opts.timeoutMs || 4500;
  const key = q + '|' + limit;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.value.length ? TTL_MS : FAIL_TTL_MS)) return hit.value;
  if (inflight.has(key)) return inflight.get(key);

  const task = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const url = `https://cn.bing.com/search?q=${encodeURIComponent(q)}&setlang=zh-Hans&cc=cn&count=10`;
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: {
          'User-Agent': UA,
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': 'zh-CN,zh;q=0.9',
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const list = parseBingHtml(html, limit);
      cache.set(key, { at: Date.now(), value: list });
      return list;
    } catch (e) {
      cache.set(key, { at: Date.now(), value: [] });
      return [];
    } finally {
      clearTimeout(timer);
      inflight.delete(key);
    }
  })();
  inflight.set(key, task);
  return task;
}

/**
 * 抓取网页正文纯文本（用于规格深挖：搜索结果摘要不够时再读原页）。
 * 只取前 maxChars 个字符，带超时与缓存；失败返回 ''。
 * @param {string} url
 * @param {{timeoutMs?:number, maxChars?:number}} opts
 * @returns {Promise<string>}
 */
async function fetchPageText(url, opts = {}) {
  const u = String(url || '');
  if (!/^https?:\/\//i.test(u)) return '';
  const timeoutMs = opts.timeoutMs || 3500;
  const maxChars = opts.maxChars || 24000;
  const hit = pageCache.get(u);
  if (hit && Date.now() - hit.at < PAGE_TTL_MS) return hit.text;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(u, {
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml,text/plain;q=0.8', 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = String(res.headers.get('content-type') || '');
    if (/pdf|image|video|octet-stream/i.test(type)) throw new Error('非文本页面');
    const raw = await res.text();
    let text = raw
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ');
    text = decodeHtml(text).slice(0, maxChars);
    pageCache.set(u, { at: Date.now(), text });
    return text;
  } catch (e) {
    pageCache.set(u, { at: Date.now(), text: '' });
    return '';
  } finally {
    clearTimeout(timer);
  }
}

/** 按优先级挑出值得深挖的规格页 */
function pickSpecPages(links, limit = 2) {
  const good = /techpowerup|nvidia\.(cn|com)|intel\.(cn|com)|amd\.com|apple\.com|baike\.baidu|wikipedia|notebookcheck|videocardz|tomshardware|anandtech|zol\.com\.cn|pconline|yesky|ithome|mydrivers|geekbench|cpu-monkey|nanoreview|ultrabookreview|laptopmedia|rog\.asus|lenovo\.com|dell\.com|hp\.com|msi\.com|asus\.com|mi\.com|huawei\.com|honor\.com/;
  const list = (links || []).filter((l) => l && l.url && !/bing\.com|go\.microsoft/.test(l.url));
  const scored = list.map((l, i) => ({ l, s: (good.test(l.url) || good.test(l.site || '') ? 10 : 0) + (l.snippet && l.snippet.length > 40 ? 2 : 0) - i * 0.1 }));
  scored.sort((a, b) => b.s - a.s);
  return scored.slice(0, limit).map((x) => x.l.url);
}

// ---------------- 百度（移动版）备用引擎：中文机型 / 硬件搜索更稳 ----------------
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';

function parseBaiduMobileHtml(html, limit) {
  const out = [];
  const src = String(html || '');
  const marks = [...src.matchAll(/<div[^>]*class="c-result result[^"]*"/g)].map((m) => m.index);
  for (let i = 0; i < marks.length && out.length < limit; i++) {
    const block = src.slice(marks[i], marks[i + 1] || marks[i] + 26000);
    const muM = block.match(/"mu":"(https?:\\?\/\\?\/[^"]+)"/);
    if (!muM) continue;
    let url = muM[1].replace(/\\\//g, '/');
    if (/baidu\.com|bdstatic|nourl\./i.test(url)) continue;
    const tm = block.match(/<h3[^>]*>([\s\S]*?)<\/h3>/);
    let title = tm ? decodeHtml(tm[1]) : '';
    if (!title) continue;
    // 摘要：去掉脚本样式与百度内嵌 JSON 后取正文
    let txt = block
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ');
    const sData = txt.indexOf('s-data:');
    if (sData >= 0) txt = txt.slice(0, sData);
    txt = decodeHtml(txt);
    let snippet = txt.replace(title, ' ').replace(/\s+/g, ' ').trim();
    const cut = snippet.search(/"\}\],|"not_struct"|"isSingleLine"|"hasBottom"|\{"summaryData"/);
    if (cut > 0) snippet = snippet.slice(0, cut);
    snippet = snippet.replace(/^[\s,，。:：|]+/, '').slice(0, 220);
    let site = '';
    try { site = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { /* ignore */ }
    if (!out.some((x) => x.url === url)) out.push({ title, url, snippet, site });
  }
  return out;
}

async function baiduSearch(query, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const limit = opts.limit || 5;
  const timeoutMs = opts.timeoutMs || 4200;
  const key = 'baidu|' + q + '|' + limit;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.value.length ? TTL_MS : FAIL_TTL_MS)) return hit.value;
  if (inflight.has(key)) return inflight.get(key);
  const task = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const url = `https://m.baidu.com/s?word=${encodeURIComponent(q)}`;
      const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': MOBILE_UA, 'Accept-Language': 'zh-CN,zh;q=0.9' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const list = parseBaiduMobileHtml(html, limit);
      cache.set(key, { at: Date.now(), value: list });
      return list;
    } catch (e) {
      cache.set(key, { at: Date.now(), value: [] });
      return [];
    } finally {
      clearTimeout(timer);
      inflight.delete(key);
    }
  })();
  inflight.set(key, task);
  return task;
}

// ---------------- 相关性评分与多引擎择优 ----------------
function queryTokens(q) {
  const s = String(q || '').toLowerCase();
  const tokens = new Set();
  for (const m of s.matchAll(/[a-z0-9]{2,}/g)) tokens.add(m[0]);
  for (const run of s.match(/\u4e00-\u9fa5+/g) || []) {
    if (run.length === 1) continue;
    for (let i = 0; i < run.length - 1; i++) tokens.add(run.slice(i, i + 2));
    if (run.length <= 4) tokens.add(run);
  }
  return [...tokens];
}

/** 0–1 相关性：结果标题 + 摘要覆盖了多少查询关键词 */
function relevanceScore(query, list) {
  const tokens = queryTokens(query);
  if (!tokens.length || !list || !list.length) return 0;
  const text = list.map((x) => (x.title + ' ' + x.snippet).toLowerCase().replace(/\s+/g, '')).join(' ');
  let hit = 0;
  for (const t of tokens) if (text.includes(t)) hit++;
  return hit / tokens.length;
}

function mergeLinkList(a, b, limit) {
  const out = [];
  for (const x of [...(a || []), ...(b || [])]) {
    if (!x || !x.url || out.some((y) => y.url === x.url)) continue;
    out.push(x);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 智能搜索：必应 + 百度移动版同时请求，按关键词相关性择优（另一引擎的结果作补充）。
 * 永不抛错。
 */
async function smartSearch(query, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const limit = opts.limit || 6;
  const timeoutMs = opts.timeoutMs || 4200;
  const [b, d] = await Promise.all([
    bingSearch(q, { limit, timeoutMs }),
    baiduSearch(q, { limit, timeoutMs }),
  ]);
  const sb = relevanceScore(q, b);
  const sd = relevanceScore(q, d);
  let primary = []; let secondary = [];
  if (sb >= sd && sb > 0) { primary = b; secondary = d; }
  else if (sd > 0) { primary = d; secondary = b; }
  else { primary = b.length >= d.length ? b : d; secondary = primary === b ? d : b; }
  // 主引擎相关度高时不再混入低相关结果；否则把另一引擎作为补充
  const extra = relevanceScore(q, secondary) >= Math.max(0.5, (primary === b ? sb : sd));
  return mergeLinkList(primary, extra ? secondary : [], limit);
}

module.exports = { bingSearch, baiduSearch, smartSearch, parseBingHtml, parseBaiduMobileHtml, decodeHtml, fetchPageText, pickSpecPages, relevanceScore };

