'use strict';
/** 离线单测：必应 / 百度移动版结果页解析、多引擎相关性、整机网络解析与模拟建档 */
const assert = require('assert');
const { parseBingHtml, parseBaiduMobileHtml, relevanceScore, decodeHtml, pickSpecPages } = require('../src/websearch');
const { parseWebDevice, buildWebDeviceProfile } = require('../src/detect/devices');
const { estimate } = require('../src/estimate');

// 1) 必应解析
const bing = `<ol><li class="b_algo"><h2><a href="https://www.nvidia.cn/x">GeForce RTX 4060</a></h2><p>显存 8GB &amp; 更多</p></li></ol>`;
const b = parseBingHtml(bing, 5);
assert.strictEqual(b.length, 1);
assert.strictEqual(b[0].site, 'nvidia.cn');
assert(b[0].snippet.includes('&') && !b[0].snippet.includes('&amp;'));

// 2) 百度移动版解析（真实结构：c-result + data-log 里的 mu + <h3>）
const baiduHtml = `<div class="c-result result-op" data-log='{"mu":"https://item.lenovo.com.cn/product/123.html"}'><h3 class="c-title"><span>ThinkPad X1 Carbon 2025款 Ultra9 288V / 32G</span></h3><div>联想官方商城 <em>ThinkPad</em> X1 Carbon 32GB 1TB</div><script>var x=1;</script></div><div class="c-result" data-log='{"mu":"https://www.baidu.com/s?wd=x"}'></div>`;
const d = parseBaiduMobileHtml(baiduHtml, 5);
assert.strictEqual(d.length, 1);
assert.strictEqual(d[0].url, 'https://item.lenovo.com.cn/product/123.html');
assert.strictEqual(d[0].site, 'item.lenovo.com.cn');
assert(d[0].title.includes('ThinkPad X1 Carbon'));
assert(d[0].snippet.includes('32GB'));
assert(!d[0].snippet.includes('var x'));

// 3) 相关性打分：相关结果应明显高于“词典类”噪声结果
const noise = [{ title: '天（汉语文字）_百度百科', snippet: '天是汉语一级通用规范汉字', url: 'https://baike.baidu.com/x', site: 'baike.baidu.com' }];
const good = [{ title: '华硕天选5 Pro 2025 评测：i7-13650HX + RTX 4070', snippet: '天选5 Pro 2025 游戏本配置 16GB 内存', url: 'https://example.com/1', site: 'example.com' }];
assert(relevanceScore('天选5 Pro 2025', good) > 0.6);
assert(relevanceScore('天选5 Pro 2025', noise) < 0.3);

// 4) 规格页挑选：优先官方 / 规格站
const picked = pickSpecPages([{ url: 'https://random-blog.example/x', snippet: 'abc' }, { url: 'https://www.techpowerup.com/gpu-specs/rtx.c1', snippet: 'long snippet text here' }], 1);
assert.strictEqual(picked[0], 'https://www.techpowerup.com/gpu-specs/x'.replace('/x', '/rtx.c1'));

// 5) 整机网络解析（Windows 游戏本）
const linksWin = [
  { title: 'ROG 玩家国度枪神8 | 电竞笔记本', snippet: '支持 Intel Core i9-14900HX 和 NVIDIA GeForce RTX™ 4080 笔记本电脑 GPU，32GB 内存', url: 'https://rog.asus.com.cn/laptops/x', site: 'rog.asus.com.cn' },
  { title: 'ROG 枪神8 参数', snippet: '处理器 i9-14900HX，显卡 RTX 4080 16GB，内存 16GB/32GB DDR5', url: 'https://detail.zol.com.cn/x', site: 'detail.zol.com.cn' },
];
const item = parseWebDevice('ROG 枪神8 2025', linksWin);
assert(item && item.web, '应解析出网络整机');
assert.strictEqual(item.cpuName, 'Intel Core i9-14900HX');
assert.strictEqual(item.gpuOptions[0], 'NVIDIA GeForce RTX 4080 Laptop');
assert(item.ramOptions.includes(16) && item.ramOptions.includes(32));
assert(item.sources.length === 2);
const prof = buildWebDeviceProfile(item, { ramGB: 32, gpuName: item.defaultGpu });
assert.strictEqual(prof.cpu.physicalCores, 24);
assert.strictEqual(prof.ram.totalGB, 32);
assert(prof.gpus[0].name.includes('RTX 4080'));
assert(prof.gpus[0].vramGB === 12 || prof.gpus[0].vramGB === 16, '显存来自内置显卡库');
const est = estimate(prof);
assert(est.score.overall > 30 && est.models.length > 0);
assert(prof.simulated.note.includes('网络搜索'));

// 6) 整机网络解析（Apple A 系列，如 MacBook Neo / A18 Pro）
const linksApple = [{ title: 'MacBook Neo 技术规格 - Apple', snippet: 'Apple A18 Pro 芯片，16GB 统一内存', url: 'https://www.apple.com.cn/macbook-neo/specs', site: 'apple.com.cn' }];
const neo = parseWebDevice('MacBook Neo', linksApple);
assert(neo && neo.platform === 'darwin');
assert.strictEqual(neo.chipKey, 'A18 Pro');
assert.strictEqual(neo.chip.estimated, true);
const neoProf = buildWebDeviceProfile(neo, { ramGB: 16 });
assert(neoProf.machine.isAppleSilicon);
const neoEst = estimate(neoProf);
assert(neoEst.score.overall > 15 && neoProf.simulated.estimatedChip === true);

// 7) 信息源空 / 无硬件文本时返回 null
assert.strictEqual(parseWebDevice('某某不存在的设备', [{ title: '无关页面', snippet: '这里没有任何硬件信息', url: 'https://x.example' }]), null);

console.log(`webparse.test 通过：ROG 枪神8 网络解析 ${est.score.overall} 分（${prof.cpu.name} + ${prof.gpus[0].name}）；MacBook Neo(A18 Pro) ${neoEst.score.overall} 分`);
