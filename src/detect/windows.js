'use strict';
const { execFileSync } = require('child_process');
const { lookupGpu } = require('./gpudb');
const { detectNpu, estimateCpuGflops, estimateRamBandwidth } = require('./chipdb');

const PS_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$r = @{}
$r.os  = Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, BuildNumber, OSArchitecture
$r.cs  = Get-CimInstance Win32_ComputerSystem | Select-Object Manufacturer, Model, TotalPhysicalMemory
$r.cpu = Get-CimInstance Win32_Processor | Sort-Object NumberOfCores -Descending | Select-Object -First 1 Name, NumberOfCores, NumberOfLogicalProcessors, MaxClockSpeed
$r.mem = @(Get-CimInstance Win32_PhysicalMemory | Select-Object Capacity, Speed, ConfiguredClockSpeed, SMBIOSMemoryType, MemoryType)
$r.gpu = @(Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM, DriverVersion)
$r.disk = @(Get-CimInstance Win32_DiskDrive | Select-Object Model, Size, MediaType)
$r.chassis = @(Get-CimInstance Win32_SystemEnclosure | Select-Object -First 1 -ExpandProperty ChassisTypes)
$g = @()
Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}' -ErrorAction SilentlyContinue | ForEach-Object {
  $p = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
  if ($p.DriverDesc) {
    $vram = $null
    $q = $p.'HardwareInformation.qwMemorySize'
    if ($null -ne $q) { try { $vram = [int64]$q } catch {} }
    if (-not $vram) {
      $m = $p.'HardwareInformation.MemorySize'
      if ($null -ne $m) { try { if ($m -is [byte[]]) { $vram = [BitConverter]::ToUInt32($m, 0) } else { $vram = [int64]$m } } catch {} }
    }
    $g += [pscustomobject]@{ desc = $p.DriverDesc; vram = $vram }
  }
}
$r.reg = $g
$r.pnp = @(Get-CimInstance Win32_PnPEntity | Where-Object { $_.Name -match 'NPU|AI Boost|Neural|XDNA|Hexagon|Ryzen AI' } | Select-Object -First 5 -ExpandProperty Name)
$r | ConvertTo-Json -Depth 5 -Compress
`;

function runPowerShell() {
  const encoded = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64');
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
    timeout: 30000, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
  });
  const s = out.trim();
  const start = s.indexOf('{');
  return JSON.parse(s.slice(start));
}

function runNvidiaSmi() {
  const paths = [
    'nvidia-smi',
    'C:\\Windows\\System32\\nvidia-smi.exe',
    'C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe',
  ];
  for (const p of paths) {
    try {
      const out = execFileSync(p, ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits'], {
        timeout: 8000, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (!out) continue;
      const list = out.split(/\r?\n/).map((line) => {
        const [name, memMB, driver] = line.split(',').map((x) => x.trim());
        return { name, vramGB: +(parseFloat(memMB) / 1024).toFixed(1), driver };
      }).filter((g) => g.name);
      if (list.length) return list;
    } catch (e) { /* try next */ }
  }
  return [];
}

const SMBIOS_MEM = { 34: 'DDR5', 35: 'LPDDR5', 30: 'LPDDR4', 26: 'DDR4', 24: 'DDR3', 21: 'DDR2', 20: 'DDR', 19: 'DDR' };

function detectWindows(progress = () => {}) {
  progress('调用 PowerShell 读取 WMI 硬件信息…');
  const r = runPowerShell();
  progress('读取显卡显存与驱动信息…');
  const nv = runNvidiaSmi();

  const cpuRaw = r.cpu || {};
  const cpuName = String(cpuRaw.Name || 'Unknown CPU').replace(/\s+/g, ' ').trim();
  const physicalCores = Number(cpuRaw.NumberOfCores) || 4;
  const logicalCores = Number(cpuRaw.NumberOfLogicalProcessors) || physicalCores;
  const baseGHz = (+cpuRaw.MaxClockSpeed || 2500) / 1000;

  // ---- 内存 ----
  const memArr = Array.isArray(r.mem) ? r.mem : (r.mem ? [r.mem] : []);
  let memBytes = 0;
  let memType = '';
  let memSpeed = 0;
  for (const m of memArr) {
    memBytes += Number(m.Capacity) || 0;
    const t = SMBIOS_MEM[Number(m.SMBIOSMemoryType)] || SMBIOS_MEM[Number(m.MemoryType)] || '';
    if (t) memType = t;
    const sp = Number(m.ConfiguredClockSpeed) || Number(m.Speed) || 0;
    if (sp > memSpeed) memSpeed = sp;
  }
  if (!memBytes) memBytes = Number(r.cs && r.cs.TotalPhysicalMemory) || 0;
  const totalGB = +(memBytes / 1024 ** 3).toFixed(1);
  let channels = 2;
  if (memArr.length === 1 && !/LPDDR/.test(memType)) channels = 1;
  const ramBw = estimateRamBandwidth(memType, memSpeed, channels);

  // ---- 显卡 ----
  const regList = Array.isArray(r.reg) ? r.reg : (r.reg ? [r.reg] : []);
  const wmiGpus = Array.isArray(r.gpu) ? r.gpu : (r.gpu ? [r.gpu] : []);
  function regVram(name) {
    const low = String(name || '').toLowerCase();
    for (const g of regList) {
      const d = String(g.desc || '').toLowerCase();
      if (!d) continue;
      if (d === low || low.includes(d) || d.includes(low)) {
        if (g.vram && g.vram > 0) return +(Number(g.vram) / 1024 ** 3).toFixed(1);
      }
    }
    return 0;
  }
  function nvMatch(name) {
    const low = String(name || '').toLowerCase();
    for (const g of nv) {
      const d = String(g.name || '').toLowerCase();
      if (d === low || low.includes(d.replace('nvidia ', '')) || d.includes(low.replace(/nvidia /, ''))) return g;
    }
    return null;
  }

  const gpus = [];
  const rawGpus = [];
  for (const g of wmiGpus) {
    const name = String(g.Name || '').trim();
    if (!name) continue;
    const nvm = nvMatch(name);
    let vram = regVram(name);
    if (nvm) vram = nvm.vramGB;
    if (!vram) {
      const ar = Number(g.AdapterRAM) || 0;
      if (ar > 0 && ar < 3.9e9) vram = +(ar / 1024 ** 3).toFixed(1);
    }
    const info = lookupGpu(name, vram);
    if (!info) continue;
    if (info.igpu) info.bw = ramBw;
    info.vramReported = vram || 0;
    gpus.push(info);
    rawGpus.push({ name, reportedVram: vram || null, matched: info.matched });
  }
  // nvidia-smi 里有但 WMI 没列出的
  for (const g of nv) {
    if (!gpus.some((x) => x.vendor === 'nvidia')) {
      const info = lookupGpu(g.name, g.vramGB);
      if (info) { info.vramReported = g.vramGB; gpus.push(info); rawGpus.push({ name: g.name, reportedVram: g.vramGB, matched: info.matched }); }
    }
  }

  // ---- NPU ----
  const pnpNames = Array.isArray(r.pnp) ? r.pnp : (r.pnp ? [r.pnp] : []);
  const npu = detectNpu(pnpNames, cpuName);
  if (npu && npu.vendor === 'huawei') npu.tops = 0;

  // ---- 磁盘 ----
  const disks = Array.isArray(r.disk) ? r.disk : (r.disk ? [r.disk] : []);
  let disk = { totalGB: 0, freeGB: 0 };
  let bestSize = 0;
  for (const d of disks) {
    const size = Number(d.Size) || 0;
    if (size > bestSize) { bestSize = size; disk = { totalGB: +(size / 1024 ** 3).toFixed(0), freeGB: 0, model: d.Model || '' }; }
  }

  const osInfo = r.os || {};
  const cs = r.cs || {};
  const chassis = Array.isArray(r.chassis) ? r.chassis.map(Number) : [Number(r.chassis)];
  const isLaptop = chassis.some((c) => [8, 9, 10, 11, 14].includes(c)) || /laptop|notebook|book/i.test(String(cs.Model || ''));

  return {
    platform: 'win32',
    os: {
      name: 'Windows',
      version: `${String(osInfo.Caption || 'Windows').trim()} · Build ${osInfo.BuildNumber || ''}`,
      arch: osInfo.OSArchitecture || '64 位',
    },
    machine: {
      model: [cs.Manufacturer, cs.Model].filter(Boolean).join(' ').trim() || 'PC',
      name: cs.Model || 'PC', isLaptop, isAppleSilicon: false,
    },
    cpu: {
      name: cpuName, physicalCores, logicalCores, baseGHz,
      arch: 'x64', gflops: estimateCpuGflops(cpuName, physicalCores, baseGHz),
    },
    ram: { totalGB, type: memType, speedMTs: memSpeed, bandwidthGBs: ramBw, channels, unified: false },
    npu,
    gpus,
    rawGpus,
    disk,
  };
}

module.exports = { detectWindows };
