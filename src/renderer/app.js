(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const state = { result: null, scanning: false, localResult: null, applying: false };
  const dev = { tab: 'device', results: [], selected: null, query: '', busy: false, linkSeq: 0 };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function num(v) {
    const n = Number(v);
    if (!isFinite(n)) return '—';
    if (Math.abs(n) >= 100) return String(Math.round(n));
    if (Math.abs(n) >= 10) return String(Math.round(n * 10) / 10);
    return String(Math.round(n * 100) / 100);
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function timeStr(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function fmtCount(n) {
    n = Number(n) || 0;
    if (n >= 1e8) return (n / 1e8).toFixed(1) + ' 亿';
    if (n >= 1e4) return (n / 1e4).toFixed(1) + ' 万';
    if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
    return n ? String(n) : '—';
  }

  // ---------------- 视图切换 ----------------
  function showView(name) {
    $('viewScan').classList.toggle('hidden', name !== 'scan');
    $('viewResult').classList.toggle('hidden', name !== 'result');
    $('viewError').classList.toggle('hidden', name !== 'error');
  }

  // ---------------- 扫描 ----------------
  let simTimer = null;
  let realMsgAt = 0;

  async function runScan() {
    if (state.scanning) return;
    state.scanning = true;
    state.result = null;
    $('btnExport').disabled = true;
    showView('scan');
    window.scrollTo(0, 0);

    const steps = ['初始化检测环境…', '读取系统信息…', '识别处理器…', '读取显卡与显存…', '读取内存与存储…', '联网获取最新大模型榜单…', '计算 AI 算力评分…', '匹配大模型适配…'];
    realMsgAt = 0;
    let pct = 5; let si = 0;
    const bar = $('scanBar'); bar.style.width = pct + '%';
    $('scanStep').textContent = steps[0];
    clearInterval(simTimer);
    simTimer = setInterval(() => {
      pct = Math.min(92, pct + 1.5 + Math.random() * 5);
      bar.style.width = pct + '%';
      if (si < steps.length - 1 && Math.random() > 0.35) {
        si++;
        if (Date.now() - realMsgAt > 1500) $('scanStep').textContent = steps[si];
      }
    }, 320);

    let res;
    try { res = await window.api.scan(); } catch (e) { res = { ok: false, error: String(e) }; }
    clearInterval(simTimer);
    state.scanning = false;

    if (!res || !res.ok) {
      $('errMsg').textContent = (res && res.error) || '未知错误';
      showView('error');
      return;
    }
    bar.style.width = '100%';
    state.result = res.data;
    state.localResult = res.data;
    render(res.data);
    $('btnExport').disabled = false;
    showView('result');
    window.scrollTo(0, 0);
    if (window.api.rendered) window.api.rendered();
  }

  // ---------------- 渲染 ----------------
  function animateNum(el, target, dur) {
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const eased = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(target * eased);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function render(d) {
    const p = d.profile; const est = d.estimate;
    renderHero(d);
    renderHardware(d);
    renderSubs(est);
    renderConclusion(est);
    renderModels(est);
    $('notesList').innerHTML = est.notes.map((n) => `<li>${esc(n)}</li>`).join('');
    $('platformBadge').textContent = d.simulated
      ? `${p.os.name === 'Windows' ? 'Windows' : 'macOS'} · 模拟配置`
      : `${p.os.name === 'Windows' ? 'Windows' : 'macOS'} · ${p.os.arch}`;

    // 模拟配置横幅
    const banner = $('simBanner');
    if (d.simulated) {
      const s = d.simulated;
      const parts = [s.name];
      if (s.ramGB) parts.push(`${s.ramGB}GB ${p.ram.unified ? '统一内存' : '内存'}`);
      if (s.gpuCores) parts.push(`${s.gpuCores} 核 GPU`);
      if (s.gpuName) parts.push((s.gpuCount > 1 ? `${s.gpuCount} × ` : '') + s.gpuName.replace('NVIDIA GeForce ', ''));
      $('simText').textContent = `${parts.join(' · ')} —— 以下为模拟配置的估算结果，非本机硬件`;
      banner.classList.remove('hidden');
      const srcBox = $('simSources');
      const srcs = (s.sources || []).slice(0, 5);
      if (srcs.length) {
        srcBox.innerHTML = '<span class="src-title">信息源：</span>' + srcs.map((l) => `<button type="button" class="src-link" data-url="${esc(l.url)}" title="${esc(l.title || l.url)}"><span class="src-domain">${esc(l.site || '')}</span><span class="src-name">${esc(l.title || l.url)}</span></button>`).join('');
        bindExternalLinks(srcBox);
        srcBox.classList.remove('hidden');
      } else {
        srcBox.classList.add('hidden'); srcBox.innerHTML = '';
      }
    } else {
      banner.classList.add('hidden');
      const sb = $('simSources'); if (sb) { sb.classList.add('hidden'); sb.innerHTML = ''; }
    }
    const hint = document.querySelector('.hw-card .hint');
    const isSim = !!d.simulated;
    if (hint) hint.textContent = isSim ? '模拟配置 · 非本机读取' : `实时读取自本机 · ${timeStr(new Date())}`;

    const cat = est.catalog || {};
    const mHint = $('modelsHint');
    if (mHint) {
      let txt; let cls = 'hint';
      if (cat.live) { txt = `实时榜单 · ${cat.source} · 更新于 ${timeStr(new Date(cat.fetchedAt || Date.now()))} · 共 ${cat.count} 个模型`; cls += ' live'; }
      else if (cat.fromCache) { txt = `本次未能联网，使用离线缓存（${cat.source} · 抓取于 ${cat.fetchedAtText || timeStr(new Date(cat.fetchedAt || Date.now()))}）`; cls += ' cache'; }
      else { txt = '本次未能联网且无缓存，使用内置离线快照'; cls += ' cache'; }
      mHint.textContent = txt;
      mHint.className = cls;
    }
  }

  function renderHero(d) {
    const est = d.estimate; const acc = est.accelerator; const pools = est.pools; const p = d.profile;

    // 仪表盘
    const C = 2 * Math.PI * 62;
    const arc = $('gaugeArc');
    arc.style.strokeDashoffset = C;
    requestAnimationFrame(() => { arc.style.strokeDashoffset = C * (1 - est.score.overall / 100); });
    animateNum($('scoreNum'), est.score.overall, 900);

    $('gradeBadge').textContent = est.score.grade;
    const gcls = { S: '', A: '', B: 'g1', C: 'g1', D: 'g3', E: 'g4' }[est.score.grade] || '';
    $('gradeBadge').className = 'grade-badge ' + gcls;
    $('gradeTitle').textContent = est.score.gradeTitle;
    $('gradeDesc').textContent = est.score.gradeDesc;
    $('refLine').textContent = est.ref ? `FP16 稠密算力 ${est.ref.text.replace(/^≈\s*/, '≈ ')}` : '';

    // KPI
    const npu = p.npu;
    const kpis = [
      { label: 'FP16 稠密算力', value: num(acc.fp16), unit: 'TFLOPS', sub: `FP32 ${num(acc.fp32)} TFLOPS` },
      { label: '显存 / 内存带宽', value: num(acc.bw), unit: 'GB/s', sub: acc.dedicated ? (acc.count > 1 ? `${acc.count} 张显卡并联 · 按单卡带宽` : '决定逐字生成速度') : '共享系统内存带宽' },
      { label: pools.fitMode === 'dedicated' ? '模型可用显存' : '模型可用内存', value: num(pools.gpuPoolGB), unit: 'GB', sub: acc.dedicated ? `物理显存共 ${num(acc.vramGB)} GB` : `总量 ${num(p.ram.totalGB)} GB 的统一池` },
      npu
        ? { label: 'NPU 算力', value: num(npu.tops), unit: 'TOPS', sub: esc(npu.name) }
        : { label: 'CPU 辅助算力', value: num(p.cpu.gflops), unit: 'GFLOPS', sub: `${p.cpu.physicalCores} 核 · ${num(p.cpu.baseGHz)} GHz` },
    ];
    $('kpiCard').innerHTML = kpis.map((k) => `
      <div class="kpi">
        <span class="kpi-label">${k.label}</span>
        <span class="kpi-val">${k.value}<em>${k.unit}</em></span>
        <span class="kpi-sub">${k.sub}</span>
      </div>`).join('');
  }

  function renderHardware(d) {
    const p = d.profile; const est = d.estimate; const acc = est.accelerator; const pools = est.pools; const ram = p.ram;

    const ramSub = [];
    if (ram.type) ramSub.push(ram.type + (ram.speedMTs ? `-${ram.speedMTs}` : ''));
    if (ram.channels) ramSub.push(ram.channels === 1 ? '单通道' : ram.channels === 2 ? '双通道' : ram.channels === 4 ? '四通道' : ram.channels === 8 ? '八通道' : `${ram.channels} 通道`);
    ramSub.push(`带宽 ≈ ${num(ram.bandwidthGBs)} GB/s`);

    const accSub = `FP32 ${num(acc.fp32)} TFLOPS · FP16 ${num(acc.fp16)} TFLOPS · 带宽 ${num(acc.bw)} GB/s`;

    let poolValue; let poolSub;
    if (pools.fitMode === 'dedicated') {
      poolValue = `${num(acc.vramGB)} GB 显存${acc.count > 1 ? `（${acc.count} 张）` : ''}`;
      poolSub = `推理可用 ≈ ${num(pools.gpuPoolGB)} GB · 内存另有 ${num(pools.usableRamGB)} GB 可混合`;
    } else if (pools.fitMode === 'unified') {
      poolValue = `${num(pools.gpuPoolGB)} GB 统一内存`;
      poolSub = `内存共 ${num(p.ram.totalGB)} GB，GPU 可寻址约 72%`;
    } else {
      poolValue = `${num(pools.gpuPoolGB)} GB 共享内存`;
      poolSub = `内存共 ${num(p.ram.totalGB)} GB，核显/SysRAM 寻址`;
    }

    // 其他显卡：按型号归并（多卡并联时显示数量）
    const accBase = acc.baseName || acc.name;
    const groupMap = new Map();
    for (const g of (p.gpus || [])) {
      const key = g.name;
      groupMap.set(key, (groupMap.get(key) || 0) + 1);
    }
    const others = [];
    for (const [name, n] of groupMap) {
      if (name === accBase || name === acc.name) continue;
      others.push((name.includes('核显') || name.includes('集成于')) ? name : `${name}${n > 1 ? ` × ${n}` : ''}${/*igpu*/ ''}`);
    }
    const otherValue = others.length ? others.join('、') : '无其他显卡';
    const otherSub = others.length
      ? '多显卡环境下以所选型号并联参与计算（显存与算力相加）'
      : (acc.count > 1 ? `共 ${acc.count} 张 ${accBase} 同型号并联，显存与算力 ×${acc.count}` : '单一显卡');

    const disk = p.disk || {};
    const diskValue = disk.totalGB ? `${num(disk.totalGB)} GB` : '—';
    const diskSub = disk.freeGB ? `可用 ${num(disk.freeGB)} GB` : (disk.model || '系统盘');

    const items = [
      { label: '操作系统', value: `${p.os.name} ${p.os.version}`, sub: p.os.arch },
      { label: '设备型号', value: p.machine.name || '—', sub: [p.machine.model, p.machine.isLaptop ? '笔记本' : '台式/一体机'].filter(Boolean).join(' · ') },
      { label: '处理器', value: p.cpu.name, sub: `${p.cpu.physicalCores} 核 ${p.cpu.logicalCores} 线程 · ${p.cpu.baseGHz > 0.1 ? `基准 ${num(p.cpu.baseGHz)} GHz · ` : ''}≈ ${p.cpu.gflops} GFLOPS（${/apple/i.test(p.cpu.name) ? '规格估算' : 'AVX2 估算'}）`, span: 2 },
      { label: '内存', value: `${num(ram.totalGB)} GB`, sub: ramSub.join(' · ') },
      { label: '主加速器（GPU）', value: acc.name + (acc.matched === false ? '（未收录·估算）' : ''), sub: accSub, span: 2 },
      { label: '模型可用池', value: poolValue, sub: poolSub },
      { label: p.npu ? 'NPU（神经网络单元）' : 'NPU', value: p.npu ? p.npu.name : '未检测到', sub: p.npu ? `≈ ${num(p.npu.tops)} TOPS` : '由 CPU / GPU 承担 AI 计算' },
      { label: '其他显卡', value: otherValue, sub: otherSub, span: 2 },
      { label: '存储（系统盘）', value: diskValue, sub: diskSub },
    ];

    $('hwGrid').innerHTML = items.map((it) => `
      <div class="hw-item${it.span === 2 ? ' wide' : ''}${it.span === 4 ? ' span4' : ''}">
        <div class="hw-label">${it.label}</div>
        <div class="hw-value">${esc(it.value)}</div>
        ${it.sub ? `<div class="hw-sub">${esc(it.sub)}</div>` : ''}
      </div>`).join('');
  }

  function renderSubs(est) {
    $('subsList').innerHTML = est.score.subs.map((s) => `
      <div class="sub">
        <div class="sub-head">
          <span class="sub-name">${s.label}</span>
          <span class="sub-val">${num(s.value)}<em>${esc(s.unit)}</em></span>
        </div>
        <div class="sub-bar"><div class="sub-fill" data-w="${s.score}"></div></div>
        <div class="sub-desc">${esc(s.desc)} · 得分 ${s.score}/100</div>
      </div>`).join('');
    requestAnimationFrame(() => {
      document.querySelectorAll('.sub-fill').forEach((el) => { el.style.width = Math.max(2, Number(el.dataset.w)) + '%'; });
    });
  }

  function renderConclusion(est) {
    const cap = est.capacity;
    $('capacityBox').innerHTML = `
      <div class="cap-item">
        <label>最大可流畅运行的稠密模型</label>
        <b>${cap.maxDense ? esc(cap.maxDense) : '暂无'}</b>
        <span>${cap.maxDenseNote ? esc(cap.maxDenseNote) : '建议降低量化等级或使用云端模型'}</span>
      </div>
      <div class="cap-item">
        <label>最大可流畅运行的模型（含 MoE）</label>
        <b>${cap.maxAny ? esc(cap.maxAny) : '暂无'}</b>
        <span>${cap.maxAnyNote ? esc(cap.maxAnyNote) : '建议降低量化等级或使用云端模型'}</span>
      </div>`;

    $('recList').innerHTML = est.recommended.length
      ? est.recommended.map((r) => `
        <div class="rec">
          <span class="rec-reason">${esc(r.reason)}</span>
          <span class="rec-name">${esc(r.name)}</span>
          <span class="rec-tps">${r.tps != null ? `≈ ${r.tps} tok/s` : '—'}</span>
        </div>`).join('')
      : '<div class="rec"><span class="rec-name" style="color:var(--muted)">当前硬件难以流畅运行本地大模型，建议使用云端 API</span></div>';
  }

  function renderModels(est) {
    $('modelsBody').innerHTML = est.models.map((m) => {
      const params = `${m.params}B` + (m.activeParams ? ` <span style="color:var(--dim);font-weight:400">/ 激活 ${m.activeParams}B</span>` : '');
      let tpsHtml;
      if (m.tps == null) tpsHtml = '<span class="m-tps dim">—</span>';
      else if (m.fit === 'hybrid') tpsHtml = `<span class="m-tps">≈ ${m.tps} tok/s <span style="color:var(--dim)">（内存）</span></span>`;
      else tpsHtml = `<span class="m-tps">≈ ${m.tps} tok/s</span>`;
      const org = m.org ? `<div class="m-org">${esc(m.org)}</div>` : '';
      const heat = m.downloads ? fmtCount(m.downloads) : '—';
      return `
        <tr class="${m.cls === 'no' ? 'row-no' : ''}">
          <td class="m-name">${esc(m.name)}${org}</td>
          <td><span class="chip ${m.type}">${m.type === 'moe' ? 'MoE' : '稠密'}</span></td>
          <td>${params}</td>
          <td class="m-size">${num(m.sizeGB)} GB</td>
          <td class="m-heat">${heat}</td>
          <td><span class="badge ${m.cls}">${esc(m.status)}</span></td>
          <td>${tpsHtml}</td>
        </tr>`;
    }).join('');
  }

  // ---------------- 导出 HTML 报告 ----------------
  function buildReport(d) {
    const p = d.profile; const est = d.estimate; const acc = est.accelerator; const pools = est.pools;
    const now = timeStr(new Date());
    const hw = [
      ['操作系统', `${p.os.name} ${p.os.version}（${p.os.arch}）`],
      ['设备型号', `${p.machine.name || '—'} · ${p.machine.model || ''}`],
      ['处理器', `${p.cpu.name} · ${p.cpu.physicalCores} 核 ${p.cpu.logicalCores} 线程 · ≈ ${p.cpu.gflops} GFLOPS`],
      ['内存', `${num(p.ram.totalGB)} GB ${p.ram.type || ''} ${p.ram.speedMTs ? p.ram.speedMTs + ' MT/s' : ''} · 带宽 ≈ ${num(p.ram.bandwidthGBs)} GB/s`],
      ['主加速器', `${acc.name} · FP32 ${num(acc.fp32)} / FP16 ${num(acc.fp16)} TFLOPS · 带宽 ${num(acc.bw)} GB/s${acc.count > 1 ? `（${acc.count} 张并联，显存与算力相加，带宽按单卡）` : ''}`],
      ['模型可用池', `${num(pools.gpuPoolGB)} GB`],
      ['NPU', p.npu ? `${p.npu.name} · ${num(p.npu.tops)} TOPS` : '未检测到'],
      ['其他显卡', (() => { const m = {}; for (const g of (p.gpus || [])) { if (g.name === (acc.baseName || acc.name)) continue; m[g.name] = (m[g.name] || 0) + 1; } const arr = Object.entries(m).map(([n, c]) => (c > 1 ? `${n} × ${c}` : n)); return arr.join('、') || (acc.count > 1 ? `无（主加速器为 ${acc.count} 张 ${acc.baseName} 并联）` : '无'); })()],
      ['存储', p.disk && p.disk.totalGB ? `${num(p.disk.totalGB)} GB（可用 ${num(p.disk.freeGB || 0)} GB）` : '—'],
    ];
    const subs = est.score.subs.map((s) => `<div class="row"><span>${esc(s.label)}</span><b>${num(s.value)} ${esc(s.unit)} · 得分 ${s.score}</b></div>`).join('');
    const recs = est.recommended.map((r) => `<li><b>${esc(r.name)}</b>（${esc(r.reason)}，${r.tps != null ? '≈' + r.tps + ' tok/s' : '—'}）</li>`).join('') || '<li>暂无推荐</li>';
    const cat = est.catalog || {};
    const catLine = cat.live
      ? `实时榜单：${cat.source} · 按近 30 天下载量取前 ${cat.count} 个开源文本大模型 · 更新于 ${cat.fetchedAtText}`
      : cat.fromCache
        ? `离线缓存：${cat.source} · 抓取于 ${cat.fetchedAtText}（本次未能联网）`
        : '内置离线快照（本次未能联网且无历史缓存）';
    const rows = est.models.map((m) => `<tr class="${m.cls === 'no' ? 'no' : ''}"><td>${esc(m.name)}${m.org ? ` <span style="color:#98a3b8;font-size:12px">${esc(m.org)}</span>` : ''}</td><td>${m.type === 'moe' ? 'MoE' : '稠密'}</td><td>${m.params}B</td><td>${num(m.sizeGB)} GB</td><td>${m.downloads ? fmtCount(m.downloads) : '—'}</td><td>${esc(m.status)}</td><td>${m.tps == null ? '—' : '≈ ' + m.tps + ' tok/s'}</td></tr>`).join('');
    const notes = est.notes.map((n) => `<li>${esc(n)}</li>`).join('');

    const simSrcs = (d.simulated && d.simulated.sources) || [];
    const simSrcHtml = simSrcs.length ? `<br>规格信息源：${simSrcs.map((s) => `<a href="${esc(s.url)}">${esc(s.title || s.site || s.url)}</a>`).join(' · ')}` : '';
    const metaExtra = d.simulated ? ` · 模拟配置：${esc(d.simulated.name)}（非本机硬件）` : '';
    return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8"><title>AI 算力检测报告 - ${esc(p.machine.name || '')}</title>
<style>
body{font-family:-apple-system,"PingFang SC","Microsoft YaHei","Segoe UI",sans-serif;background:#f5f7fb;color:#1c2438;margin:0;padding:36px 16px;line-height:1.6}
.wrap{max-width:900px;margin:0 auto;background:#fff;border-radius:16px;padding:36px 40px;box-shadow:0 8px 30px rgba(20,40,80,.08)}
h1{font-size:24px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 10px;padding-left:10px;border-left:4px solid #2bb8a8}
.meta{color:#7a869f;font-size:13px;margin-bottom:18px}
.score{display:flex;align-items:center;gap:20px;background:linear-gradient(120deg,#eefbf8,#eef0ff);border-radius:12px;padding:18px 22px}
.score .big{font-size:46px;font-weight:800;color:#0e9f8e;line-height:1}.score .grade{font-size:15px;font-weight:700;color:#3b4a6b}
.score p{margin:4px 0 0;color:#4a5875;font-size:13.5px}
table{width:100%;border-collapse:collapse;font-size:13.5px}td,th{padding:8px 10px;border-bottom:1px solid #e8edf6;text-align:left}
th{color:#7a869f;font-weight:600;font-size:12.5px;background:#f8fafd}
.kv td:first-child{width:120px;color:#7a869f}
.row{display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px dashed #e3e9f3;font-size:13.5px}
tr.no td{color:#a6b0c5}
ul{margin:6px 0;padding-left:20px;font-size:13px;color:#4a5875}
.foot{margin-top:26px;color:#98a3b8;font-size:12px;text-align:center}
</style></head><body><div class="wrap">
<h1>AI 算力检测报告</h1><div class="meta">生成时间：${now} · 设备：${esc(p.machine.name || '')} ${esc(p.machine.model || '')}${metaExtra}<br>大模型清单：${esc(catLine)}${simSrcHtml}</div>
<div class="score"><div class="big">${est.score.overall}</div><div><div class="grade">${esc(est.score.grade)} 级 · ${esc(est.score.gradeTitle)}</div><p>${esc(est.score.gradeDesc)}</p>${est.ref ? `<p>FP16 稠密算力 ${esc(est.ref.text)}</p>` : ''}</div></div>
<h2>硬件档案</h2><table class="kv">${hw.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>
<h2>算力细分</h2>${subs}
<h2>大模型适配结论</h2>
<p>最大可流畅运行的稠密模型：<b>${esc(est.capacity.maxDense || '暂无')}</b>${est.capacity.maxDenseNote ? '（' + esc(est.capacity.maxDenseNote) + '）' : ''}<br>
最大可流畅运行的模型（含 MoE）：<b>${esc(est.capacity.maxAny || '暂无')}</b>${est.capacity.maxAnyNote ? '（' + esc(est.capacity.maxAnyNote) + '）' : ''}</p>
<p><b>推荐本地模型：</b></p><ul>${recs}</ul>
<h2>大模型运行适配表（Q4_K_M 量化）</h2>
<table><thead><tr><th>模型</th><th>类型</th><th>参数量</th><th>Q4 体积</th><th>近 30 天下载</th><th>适配状态</th><th>预计生成速度</th></tr></thead><tbody>${rows}</tbody></table>
<h2>估算口径与提示</h2><ul>${notes}</ul>
<div class="foot">由 AI 算力探测器 v${esc(d.appVersion || '1.4.0')} 生成 · 结果基于规格库与理论公式估算，仅供参考</div>
</div></body></html>`;
  }

  // ---------------- 搜索其他设备 / 硬件 ----------------
  const EXAMPLES = {
    device: ['mac mini m6', 'MacBook Pro M4 Pro 48G', '拯救者 4070', '天选5 Pro 2025', 'MacBook Neo'],
    hardware: ['rtx4060', 'rtx pro 6000', 'i9 14900k', '5060', 'ryzen 7 9800x3d', 'h100'],
  };
  const PLACEHOLDERS = {
    device: '例如：mac mini m6、MacBook Pro M4、天选5 Pro、MacBook Neo（未收录会自动联网解析）',
    hardware: '例如：rtx4060、rtx pro 6000、i9 14900k、5060、h100',
  };

  function bindExternalLinks(root) {
    root.querySelectorAll('[data-url]').forEach((el) => {
      el.addEventListener('click', (e) => { e.preventDefault(); window.api.openExternal(el.dataset.url); });
    });
  }

  function openDeviceModal(prefill) {
    $('deviceModal').classList.remove('hidden');
    const input = $('devQuery');
    if (typeof prefill === 'string' && prefill) input.value = prefill;
    setDevTab(dev.tab || 'device');
    setTimeout(() => { input.focus(); input.select(); }, 30);
  }
  function closeDeviceModal() { $('deviceModal').classList.add('hidden'); }

  function setDevEmpty(html) {
    const box = $('devEmpty');
    if (!html) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    box.innerHTML = html;
    box.classList.remove('hidden');
  }

  function clearDevSources() { const b = $('devSources'); b.classList.add('hidden'); b.innerHTML = ''; }
  function renderDevSources(links, opts) {
    const box = $('devSources');
    const o = opts || {};
    const title = o.title || '网络信息源';
    const note = links && links.length ? (o.note || '必应搜索 · 实时获取') : '本次未能联网获取（已使用内置规格库）';
    const list = (links || []).map((l) => `
      <button type="button" class="ds-item" data-url="${esc(l.url)}">
        <div class="ds-title">${esc(l.title || l.url)}</div>
        <div class="ds-meta"><span class="ds-site">${esc(l.site || '')}</span>${esc(l.snippet || '')}</div>
      </button>`).join('');
    box.innerHTML = `<div class="ds-head"><b>${esc(title)}</b><span>${esc(note)}</span></div>${list ? `<div class="ds-list">${list}</div>` : ''}`;
    box.classList.remove('hidden');
    bindExternalLinks(box);
  }

  function setDevTab(tab) {
    dev.tab = tab === 'hardware' ? 'hardware' : 'device';
    document.querySelectorAll('.dev-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === dev.tab));
    $('devQuery').placeholder = PLACEHOLDERS[dev.tab];
    $('devExamples').innerHTML = '<span>试试：</span>' + EXAMPLES[dev.tab].map((q) => `<button type="button" class="chip-btn" data-q="${esc(q)}">${esc(q)}</button>`).join('');
    $('devExamples').querySelectorAll('.chip-btn').forEach((b) => b.addEventListener('click', () => { $('devQuery').value = b.dataset.q; doSearch(); }));
    // 切换分类时清空上一次结果
    dev.results = []; dev.selected = null; dev.linkSeq++;
    $('devResults').innerHTML = '';
    $('devConfig').classList.add('hidden');
    clearDevSources();
    setDevEmpty('');
  }

  function shortGpuName(n) { return String(n || '').replace(/^NVIDIA\s+GeForce\s+/i, '').replace(/\s+Laptop GPU$/i, ' Laptop'); }

  function devItemMeta(r) {
    if (dev.tab === 'hardware') {
      if (r.kind === 'gpu') {
        return `${r.estimated ? '估算规格' : '规格'}：显存 ${r.vramGB} GB · 带宽 ${r.bw} GB/s · FP32 ${r.fp32} · FP16 ${r.fp16} TFLOPS · 参考主机 i7-13700K`;
      }
      return `${r.cores} 核 ${r.threads} 线程 · 基础 ${r.baseGHz} GHz · ≈ ${r.gflops} GFLOPS · 核显 ${r.igpuName || '无'}`;
    }
    if (r.platform === 'darwin') {
      const c = r.chip || {};
      return `${r.category} · ${c.bw} GB/s 带宽 · FP16 ${num(c.gpuFp32 * 2)} TFLOPS · 内存 ${r.ramOptions.join('/')} GB · GPU ${r.gpuCoreOptions.join('/')} 核`;
    }
    return `${r.category} · ${r.cpuName} · 内存 ${r.ramOptions.join('/')} GB · 显卡 ${r.gpuOptions.map(shortGpuName).join(' / ')}`;
  }

  function devItemBadge(r) {
    if (dev.tab === 'hardware') {
      if (!r.webChecked) return { text: r.matched ? '内置规格 · 离线' : '估算 · 离线', est: true };
      return r.matched ? { text: '内置规格 + 网络核对', est: false } : { text: '网络搜索解析', est: true };
    }
    return { text: r.badge, est: !!(r.estimatedChip || r.projected) };
  }

  function renderDevResults() {
    const box = $('devResults');
    if (!dev.results.length) { box.innerHTML = ''; $('devConfig').classList.add('hidden'); return; }
    box.innerHTML = dev.results.map((r, i) => {
      const bd = devItemBadge(r);
      return `
      <button type="button" class="dev-item${dev.selected === i ? ' active' : ''}" data-i="${i}">
        <span class="dev-item-main">
          <div class="dev-item-name">${esc(r.name)}</div>
          <div class="dev-item-meta">${esc(devItemMeta(r))}</div>
        </span>
        <span class="dev-item-badge${bd.est ? ' est' : ''}">${esc(bd.text)}</span>
      </button>`;
    }).join('');
    box.querySelectorAll('.dev-item').forEach((el) => {
      el.addEventListener('click', () => selectDevResult(Number(el.dataset.i)));
    });
    selectDevResult(Math.min(dev.selected == null ? 0 : dev.selected, dev.results.length - 1));
  }

  function fillSelect(sel, options, selected, labelFn) {
    sel.innerHTML = options.map((o) => `<option value="${esc(o)}"${String(o) === String(selected) ? ' selected' : ''}>${esc(labelFn ? labelFn(o) : o)}</option>`).join('');
  }

  function updateHwCountVisibility() {
    const r = dev.results[dev.selected];
    const wrap = $('devCountWrap');
    if (!wrap) return;
    if (dev.tab !== 'hardware' || !r) { wrap.classList.add('hidden'); return; }
    if (r.kind === 'gpu') {
      $('devCountLabel').textContent = '显卡数量';
      wrap.classList.remove('hidden');
    } else {
      const g = $('devExtra').value;
      $('devCountLabel').textContent = '显卡数量';
      wrap.classList.toggle('hidden', !g || g === '集成显卡');
    }
  }

  function selectDevResult(i) {
    const r = dev.results[i];
    if (!r) { $('devConfig').classList.add('hidden'); return; }
    dev.selected = i;
    document.querySelectorAll('.dev-item').forEach((el, k) => el.classList.toggle('active', k === i));
    const extraWrap = $('devExtraWrap');
    const countWrap = $('devCountWrap');
    if (dev.tab === 'hardware') {
      const ramOpts = r.ramOptions || [16, 32, 64, 128, 256, 512, 1024];
      fillSelect($('devRam'), ramOpts, ramOpts.includes(32) ? 32 : ramOpts[0], (v) => (v >= 1024 ? `${v} GB（1 TB）` : `${v} GB`));
      if (r.kind === 'cpu' && r.gpuChoices && r.gpuChoices.length) {
        $('devExtraLabel').textContent = '搭配显卡';
        fillSelect($('devExtra'), r.gpuChoices, r.gpuChoices[1] || r.gpuChoices[0]);
        extraWrap.classList.remove('hidden');
      } else {
        extraWrap.classList.add('hidden');
      }
      fillSelect($('devGpuCount'), r.gpuCountOptions || [1, 2, 3, 4, 6, 8], 1, (v) => (v > 1 ? `${v} 张（多卡并联）` : '1 张'));
      updateHwCountVisibility();
      if (r.sources && r.sources.length) renderDevSources(r.sources, { title: '网络信息源（规格核对）', note: '多引擎搜索 · 实时获取' });
    } else {
      const isApple = r.platform === 'darwin';
      fillSelect($('devRam'), r.ramOptions, r.defaultRam, (v) => {
        const idx = r.ramOptions.indexOf(v);
        const d = r.ramDescOptions && r.ramDescOptions[idx];
        return d ? `${v} GB（${d.replace(/^\d+GB\s*/, '')}）` : `${v} GB`;
      });
      countWrap.classList.add('hidden');
      $('devExtraLabel').textContent = isApple ? 'GPU 核心数' : '显卡型号';
      if (isApple) fillSelect($('devExtra'), r.gpuCoreOptions, r.defaultGpuCores, (v) => `${v} 核`);
      else fillSelect($('devExtra'), r.gpuOptions, r.defaultGpu, shortGpuName);
      extraWrap.classList.remove('hidden');
      loadSourcesFor(r);
    }
    $('devConfig').classList.remove('hidden');
    $('devApply').disabled = false;
    $('devApply').textContent = '用此配置匹配大模型';
  }

  async function loadSourcesFor(r) {
    const seq = ++dev.linkSeq;
    const cleanName = String(r.name || '').replace(/（[^）]*）/g, '');
    if (r.sources && r.sources.length) { renderDevSources(r.sources, { title: `信息源 · ${cleanName}`, note: '多引擎搜索 · 实时获取' }); return; }
    renderDevSources([], { title: `信息源 · ${cleanName}`, note: '正在联网获取信息源…' });
    let res;
    try { res = await window.api.deviceSources(cleanName); } catch (e) { res = { ok: false, links: [] }; }
    if (seq !== dev.linkSeq) return;
    r.sources = (res && res.links) || [];
    renderDevSources(r.sources, { title: `信息源 · ${cleanName}`, note: '多引擎搜索 · 实时获取' });
  }

  async function doSearch(query) {
    const q = String(query == null ? $('devQuery').value : query).trim();
    if (!q || dev.busy) return;
    if (dev.tab === 'hardware') return doHardwareSearch(q);
    return doDeviceSearch(q);
  }

  async function doDeviceSearch(q) {
    dev.busy = true; dev.query = q; dev.results = []; dev.selected = null; dev.linkSeq++;
    $('devSearchBtn').disabled = true; $('devSearchBtn').textContent = '搜索中…';
    $('devResults').innerHTML = '';
    $('devConfig').classList.add('hidden');
    clearDevSources();
    setDevEmpty('<span style="color:var(--muted)">正在搜索整机库…</span>');
    let res;
    try { res = await window.api.searchDevices(q); } catch (e) { res = { ok: false, error: String(e) }; }
    dev.busy = false;
    $('devSearchBtn').disabled = false; $('devSearchBtn').textContent = '搜索';
    if (!res || !res.ok) { setDevEmpty(`<span style="color:var(--red)">搜索失败：${esc((res && res.error) || '未知错误')}</span>`); return; }
    dev.results = res.data.results || [];
    if (!dev.results.length) {
      // 内置整机库未收录：联网实时解析该机型的配置
      dev.busy = true;
      $('devSearchBtn').disabled = true; $('devSearchBtn').textContent = '联网解析…';
      setDevEmpty(`内置整机库没有收录 “${esc(q)}”，正在联网解析配置（处理器 / 显卡 / 内存）…`);
      let webRes;
      try { webRes = await window.api.searchDevicesWeb(q); } catch (e) { webRes = { ok: false }; }
      dev.busy = false;
      $('devSearchBtn').disabled = false; $('devSearchBtn').textContent = '搜索';
      const wd = (webRes && webRes.ok && webRes.data) || {};
      dev.results = wd.results || [];
      if (dev.results.length) {
        setDevEmpty('');
        renderDevResults();
        return;
      }
      setDevEmpty(`联网搜索也没有解析出 “${esc(q)}” 的处理器 / 显卡信息。可以换更完整的型号名（如加品牌或年份），查看下方信息源，或切换到「硬件搜索」只查其中的显卡 / 处理器。`);
      if (wd.links && wd.links.length) renderDevSources(wd.links, { title: `网络信息源 · ${q}`, note: '多引擎搜索 · 实时获取' });
      return;
    }
    setDevEmpty('');
    renderDevResults();
  }

  async function doHardwareSearch(q) {
    dev.busy = true; dev.query = q; dev.results = []; dev.selected = null; dev.linkSeq++;
    $('devSearchBtn').disabled = true; $('devSearchBtn').textContent = '搜索中…';
    $('devResults').innerHTML = '';
    $('devConfig').classList.add('hidden');
    clearDevSources();
    setDevEmpty('<span style="color:var(--muted)">正在联网搜索规格与信息源（必应 + 百度）…</span>');
    let res;
    try { res = await window.api.searchHardware(q); } catch (e) { res = { ok: false, error: String(e) }; }
    dev.busy = false;
    $('devSearchBtn').disabled = false; $('devSearchBtn').textContent = '搜索';
    if (!res || !res.ok) { setDevEmpty(`<span style="color:var(--red)">搜索失败：${esc((res && res.error) || '未知错误')}</span>`); return; }
    const data = res.data || {};
    dev.results = data.results || [];
    if (!dev.results.length) {
      setDevEmpty(`没有识别出 “${esc(q)}” 是显卡还是处理器。试试 <b>rtx4060</b>、<b>rtx pro 6000</b>、<b>i9 14900k</b> 这样的写法。`);
      if (data.links && data.links.length) renderDevSources(data.links, { title: `网络信息源 · ${q}`, note: '多引擎搜索 · 实时获取' });
      return;
    }
    setDevEmpty('');
    renderDevResults();
  }

  async function applyDeviceConfig() {
    const r = dev.results[dev.selected];
    if (!r || state.applying) return;
    state.applying = true;
    const btn = $('devApply');
    btn.disabled = true; btn.textContent = '正在估算…';
    let res;
    if (dev.tab === 'hardware') {
      const variant = { ramGB: Number($('devRam').value) };
      const showCount = !$('devCountWrap').classList.contains('hidden');
      if (r.kind === 'cpu' && !$('devExtraWrap').classList.contains('hidden')) {
        variant.gpuName = $('devExtra').value;
        if (variant.gpuName !== '集成显卡' && showCount) variant.gpuCount = Number($('devGpuCount').value) || 1;
      } else if (r.kind === 'gpu' && showCount) {
        variant.gpuCount = Number($('devGpuCount').value) || 1;
      }
      try { res = await window.api.estimateHardware({ item: r, variant }); } catch (e) { res = { ok: false, error: String(e) }; }
    } else {
      const variant = { ramGB: Number($('devRam').value), storageGB: r.platform === 'darwin' ? 512 : 1024 };
      if (r.platform === 'darwin') variant.gpuCores = Number($('devExtra').value);
      else variant.gpuName = $('devExtra').value;
      const payload = { deviceId: r.id, variant, sources: r.sources || [] };
      if (r.web) payload.item = r; // 网络解析出的机型：由主进程按解析配置建档
      try { res = await window.api.estimateDevice(payload); } catch (e) { res = { ok: false, error: String(e) }; }
    }
    state.applying = false;
    btn.disabled = false; btn.textContent = '用此配置匹配大模型';
    if (!res || !res.ok) {
      setDevEmpty(`<span style="color:var(--red)">估算失败：${esc((res && res.error) || '未知错误')}</span>`);
      return;
    }
    closeDeviceModal();
    state.result = res.data;
    render(res.data);
    $('btnExport').disabled = false;
    showView('result');
    window.scrollTo(0, 0);
    if (window.api.rendered) window.api.rendered(true);
  }

  function backToLocal() {
    if (!state.localResult) { runScan(); return; }
    state.result = state.localResult;
    render(state.localResult);
    showView('result');
    window.scrollTo(0, 0);
  }

  // ---------------- 事件绑定 ----------------
  window.addEventListener('DOMContentLoaded', () => {
    $('btnDevice').addEventListener('click', () => openDeviceModal());
    $('devClose').addEventListener('click', closeDeviceModal);
    $('deviceModal').addEventListener('mousedown', (e) => { if (e.target === $('deviceModal')) closeDeviceModal(); });
    document.querySelectorAll('.dev-tab').forEach((b) => b.addEventListener('click', () => { $('devQuery').value = ''; setDevTab(b.dataset.tab); setTimeout(() => $('devQuery').focus(), 10); }));
    $('devSearchBtn').addEventListener('click', () => doSearch());
    $('devQuery').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
    $('devExtra').addEventListener('change', updateHwCountVisibility);
    $('devApply').addEventListener('click', applyDeviceConfig);
    $('btnBackLocal').addEventListener('click', backToLocal);
    $('btnRescan').addEventListener('click', runScan);
    $('btnRetry').addEventListener('click', runScan);
    $('btnExport').addEventListener('click', async () => {
      if (!state.result) return;
      const html = buildReport(state.result);
      const name = `AI算力报告-${(state.result.profile.machine.name || 'PC').replace(/\s+/g, '')}.html`;
      const r = await window.api.exportReport(html, name);
      const btn = $('btnExport');
      if (r && r.saved) {
        const old = btn.textContent;
        btn.textContent = '已导出 ✓';
        setTimeout(() => { btn.textContent = old; }, 2200);
      }
    });
    if (window.api && window.api.onProgress) {
      window.api.onProgress((msg) => { realMsgAt = Date.now(); $('scanStep').textContent = msg; });
    }
    // 供自动化测试导出报告
    window.__getReport = () => (state.result ? buildReport(state.result) : '');
    runScan();
    if (window.api && window.api.testQuery) {
      openDeviceModal();
      if (window.api.testTab === 'hardware') setDevTab('hardware');
      $('devQuery').value = window.api.testQuery;
      doSearch().then(() => {
        if (window.api.testApply && dev.results.length) {
          const [ram, extra, count] = String(window.api.testApply).split('|');
          if (ram) $('devRam').value = ram;
          if (extra && !$('devExtraWrap').classList.contains('hidden')) { $('devExtra').value = extra; updateHwCountVisibility(); }
          if (count && !$('devCountWrap').classList.contains('hidden')) $('devGpuCount').value = count;
          applyDeviceConfig();
        }
      });
    }
  });
})();
