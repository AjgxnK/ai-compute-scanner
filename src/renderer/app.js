(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const state = { result: null, scanning: false };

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
    $('platformBadge').textContent = `${p.os.name === 'Windows' ? 'Windows' : 'macOS'} · ${p.os.arch}`;
    const hint = document.querySelector('.hw-card .hint');
    if (hint) hint.textContent = `实时读取自本机 · ${timeStr(new Date())}`;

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
      { label: '显存 / 内存带宽', value: num(acc.bw), unit: 'GB/s', sub: acc.dedicated ? '决定逐字生成速度' : '共享系统内存带宽' },
      { label: pools.fitMode === 'dedicated' ? '模型可用显存' : '模型可用内存', value: num(pools.gpuPoolGB), unit: 'GB', sub: acc.dedicated ? `物理显存 ${num(acc.vramGB)} GB` : `总量 ${num(p.ram.totalGB)} GB 的统一池` },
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
    if (ram.channels) ramSub.push(ram.channels === 1 ? '单通道' : '双通道');
    ramSub.push(`带宽 ≈ ${num(ram.bandwidthGBs)} GB/s`);

    const accSub = `FP32 ${num(acc.fp32)} TFLOPS · FP16 ${num(acc.fp16)} TFLOPS · 带宽 ${num(acc.bw)} GB/s`;

    let poolValue; let poolSub;
    if (pools.fitMode === 'dedicated') {
      poolValue = `${num(acc.vramGB)} GB 显存`;
      poolSub = `推理可用 ≈ ${num(pools.gpuPoolGB)} GB · 内存另有 ${num(pools.usableRamGB)} GB 可混合`;
    } else if (pools.fitMode === 'unified') {
      poolValue = `${num(pools.gpuPoolGB)} GB 统一内存`;
      poolSub = `内存共 ${num(p.ram.totalGB)} GB，GPU 可寻址约 72%`;
    } else {
      poolValue = `${num(pools.gpuPoolGB)} GB 共享内存`;
      poolSub = `内存共 ${num(p.ram.totalGB)} GB，核显/SysRAM 寻址`;
    }

    const others = (p.gpus || []).filter((g) => g.name !== acc.name).map((g) => g.name.includes('核显') ? g.name : `${g.name}${g.igpu ? '（核显）' : ''}`);
    const otherValue = others.length ? others.join('、') : '无其他显卡';
    const otherSub = others.length ? '多显卡环境下仅以算力最强的一块作为主加速器参与计算' : '单一显卡';

    const disk = p.disk || {};
    const diskValue = disk.totalGB ? `${num(disk.totalGB)} GB` : '—';
    const diskSub = disk.freeGB ? `可用 ${num(disk.freeGB)} GB` : (disk.model || '系统盘');

    const items = [
      { label: '操作系统', value: `${p.os.name} ${p.os.version}`, sub: p.os.arch },
      { label: '设备型号', value: p.machine.name || '—', sub: [p.machine.model, p.machine.isLaptop ? '笔记本' : '台式/一体机'].filter(Boolean).join(' · ') },
      { label: '处理器', value: p.cpu.name, sub: `${p.cpu.physicalCores} 核 ${p.cpu.logicalCores} 线程 · 基准 ${num(p.cpu.baseGHz)} GHz · ≈ ${p.cpu.gflops} GFLOPS（AVX2 估算）`, span: 2 },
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
      ['主加速器', `${acc.name} · FP32 ${num(acc.fp32)} / FP16 ${num(acc.fp16)} TFLOPS · 带宽 ${num(acc.bw)} GB/s`],
      ['模型可用池', `${num(pools.gpuPoolGB)} GB`],
      ['NPU', p.npu ? `${p.npu.name} · ${num(p.npu.tops)} TOPS` : '未检测到'],
      ['其他显卡', (p.gpus || []).filter((g) => g.name !== acc.name).map((g) => g.name).join('、') || '无'],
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
<h1>AI 算力检测报告</h1><div class="meta">生成时间：${now} · 设备：${esc(p.machine.name || '')} ${esc(p.machine.model || '')}<br>大模型清单：${esc(catLine)}</div>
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
<div class="foot">由 AI 算力探测器 v${esc(d.appVersion || '1.1.0')} 生成 · 结果基于规格库与理论公式估算，仅供参考</div>
</div></body></html>`;
  }

  // ---------------- 事件绑定 ----------------
  window.addEventListener('DOMContentLoaded', () => {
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
  });
})();
