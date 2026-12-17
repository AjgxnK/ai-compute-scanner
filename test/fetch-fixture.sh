#!/usr/bin/env bash
# 抓取一份真实的 Hugging Face 榜单样本，保存为 test/fixture_hf_dl100.json，供离线单测使用
set -euo pipefail
cd "$(dirname "$0")/.."
URL='https://hf-mirror.com/api/models?sort=downloads&direction=-1&limit=100&filter=text-generation&pipeline_tag=text-generation&expand[]=safetensors&expand[]=tags&expand[]=config&expand[]=likes'
tmp=$(mktemp)
if curl -fsSL --max-time 30 "$URL" -o "$tmp"; then
  mv "$tmp" test/fixture_hf_dl100.json
else
  rm -f "$tmp"
  echo '下载失败，请检查网络（可尝试官方站 huggingface.co）' >&2
  exit 1
fi
node -e "const a=JSON.parse(require('fs').readFileSync('test/fixture_hf_dl100.json','utf8'));console.log('已保存', Array.isArray(a)?a.length:a.length||0, '条记录')"
