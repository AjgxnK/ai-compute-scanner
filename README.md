# AI 算力探测器

读取本机硬件配置 → 评估 AI 算力 → **联网实时获取当前最热的开源大模型** → 推测能跑哪些模型、跑多快。

跨平台桌面应用（Electron 33），支持 **macOS（Apple Silicon / Intel）** 与 **Windows（x64 安装版 / 便携版）**。硬件检测全部在本机完成，不上传任何硬件信息；只有大模型榜单需要联网获取。

> 安装包（dmg / exe）与界面预览图见本仓库的 Releases 页面。

## ✨ 功能

- **硬件档案**：CPU 型号/核心数/估算 GFLOPS、内存容量/类型/频率/通道与带宽、独立显卡与核显（含显存、FP32/FP16 算力、带宽）、NPU（Apple Neural Engine、Intel AI Boost、AMD XDNA、高通 Hexagon 等）、系统盘容量
  - macOS：`sysctl` / `system_profiler` / `df`
  - Windows：PowerShell（WMI + 注册表，经 EncodedCommand 调用）+ `nvidia-smi`
- **AI 算力评分（0–100）**：AI 算力 36% + 模型容量 28% + 显存带宽 30% + 平台加成 6%，分 S / A / B / C / D / E 六档，并给出与参考显卡的 FP16 算力对比
- **大模型清单实时获取（v1.1.0+）**：见下文
- **大模型适配表**：按 Q4_K_M 量化估算每个模型能否装下、预计生成速度（tok/s）、状态分级（极佳 / 流畅 / 可用 / 可加载·偏慢 / 内存混合运行 / 无法运行），并给出「最大可流畅运行的稠密模型 / 含 MoE 模型」与若干推荐
- **导出报告**：一键生成单文件 HTML 报告（含硬件档案、评分细分、模型适配表与榜单来源时间）
- **内置规格库**：约 100 款 NVIDIA / AMD / Intel 显卡 + 18 款 Apple M 系列芯片；未收录的显卡按显存规模保守估算并在界面标注

## 📡 大模型清单实时获取

大模型几乎每周都在更新，因此清单不是写死的：

1. 每次扫描时联网请求 Hugging Face 模型榜（优先国内可直连的 `hf-mirror.com` 镜像，失败再试 `huggingface.co` 官方站），按**近 30 天下载量**取 `text-generation` 前 100 个仓库；
2. 只保留有公开权重（`safetensors.total`）、参数量在 0.3B–3000B 的文本模型，剔除嵌入/重排、多模态、语音、代码补全类仓库，以及 fp8 / AWQ / GPTQ / GGUF / MLX 等社区量化转载仓；
3. `Instruct / Chat / -v0.2 / -2507` 等后缀归一后同系列只保留下载量最高者，最多展示 36 个，再按参数量降序；
4. 参数量取自真实权重统计；MoE 模型优先从名称解析激活参数（如 `Qwen3-30B-A3B` → 3B），否则用配置里的 `num_experts_per_tok` / 架构名识别并按总量 8% 经验估计（上限 60B）；
5. 联网失败自动降级：上次联网缓存（用户数据目录 `catalog-cache.json`）→ 内置 29 模型离线快照，界面与报告中都会标明本次清单的真实来源。

## 📦 下载安装

最新安装包见本仓库的 Releases 页面：

| 文件 | 适用设备 |
| --- | --- |
| `AI算力探测器-1.1.0-macOS-AppleSilicon-arm64.dmg` | Apple Silicon Mac（M 系列） |
| `AI算力探测器-1.1.0-macOS-Intel-x64.dmg` | Intel Mac |
| `AI算力探测器-1.1.0-Windows-x64-安装版.exe` | Windows 10 / 11 64 位（可选目录、创建快捷方式） |
| `AI算力探测器-1.1.0-Windows-x64-便携版.exe` | Windows 10 / 11 64 位（免安装） |

- **macOS 首次打开**：应用未做 Apple 公证，请右键 App 图标 → 打开 → 再点「打开」；若提示已损坏，执行 `xattr -dr com.apple.quarantine "/Applications/AI 算力探测器.app"`。
- **Windows 首次打开**：未签名，SmartScreen 提示时点「更多信息 → 仍要运行」。
- 详细指标口径与局限说明见 [使用说明.md](使用说明.md)。

## 🚀 本地开发

```bash
npm install
npm start                  # 运行应用

node test/mock.js          # 12 组硬件配置的估算回归（内置离线快照）
bash test/fetch-fixture.sh # 抓取真实榜单样本到 test/fixture_hf_dl100.json
node test/catalog.test.js  # 实时榜单解析 / 过滤 / 去重 / 降级 单测（基于真实榜单样本）
```

### 目录结构

```
src/main.js            Electron 主进程（扫描 IPC、导出报告、菜单）
src/preload.js         预加载桥接
src/catalog.js         实时大模型目录：拉取榜单、清洗、去重、缓存与降级
src/estimate.js        算力评分 + 按实时目录做模型适配估算
src/detect/index.js    平台分发 + 串联实时目录获取
src/detect/macos.js    macOS 硬件探测
src/detect/windows.js  Windows 硬件探测
src/detect/gpudb.js    显卡规格库
src/detect/chipdb.js   Apple 芯片表、NPU 识别、CPU GFLOPS / 内存带宽估算
src/renderer/          界面（HTML / CSS / JS）
build/                 图标加工脚本 make_icons.py（输入 build/icon_raw.png）
test/                  自测脚本与榜单样本抓取脚本
scripts/               发布脚本（推送 GitHub、上传 Release 附件）
```

### 打包

```bash
# 图标：把 1024 像素应用图标放到 build/icon_raw.png，然后生成 icns / ico / iconset / 渲染进程图标
python3 build/make_icons.py

# macOS：请按架构依次构建（同时并行会争用同名 dmg 卷）
CSC_IDENTITY_AUTO_DISCOVERY=false \
ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" \
ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/" \
npx electron-builder --mac dmg --x64
npx electron-builder --mac dmg --arm64

# Windows（在 macOS 上交叉构建需要 wine，electron-builder 会自动下载）
npx electron-builder --win nsis portable --x64
```

> 图标等二进制素材（`build/*.icns|ico|png`、`src/renderer/assets/icon.png`）与 `package-lock.json` 未包含在首个提交中；运行 `python3 build/make_icons.py` 即可由 `build/icon_raw.png` 重新生成。

## ⚠️ 局限说明

- 所有结果均为**规格库 + 理论公式估算**，不是实测跑分；实际生成速度受上下文长度、批量、驱动与散热影响。
- MoE 激活参数量在模型名未标注时为经验估计，速度估算可能有偏差；「能否装下」的判断更可靠。
- Windows 版本在 macOS 上交叉构建，尚未在 Windows 真机运行验证。
- 榜单下载量仅统计模型主仓库（不含 GGUF 等社区转载），反映社区热度而非跑分排名。

## 📄 许可

[MIT](LICENSE)
