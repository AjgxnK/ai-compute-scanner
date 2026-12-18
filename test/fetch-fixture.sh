#!/usr/bin/env bash
# 抓取一份真实的 Hugging Face 榜单样本（前 100 条 text-generation 模型）到 test/fixture_hf_dl100.json，供 catalog.test.js 离线单测使用
set -euo pipefail
D="$(cd "$(dirname "$0")" && pwd)"
URL='https://hf-mirror.com/api/models?sort=downloads&direction=-1&limit=100&filter=text-generation&pipeline_tag=text-generation&expand[]=safetensors&expand[]=tags&expand[]=config&expand[]=likes'
curl -fsSL --max-time 30 "$URL" -o "$D/fixture_hf_dl100.json"
echo "已保存 $(wc -c < "$D/fixture_hf_dl100.json" | tr -d ' ') 字节 -> test/fixture_hf_dl100.json"
