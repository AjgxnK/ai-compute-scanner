#!/usr/bin/env bash
# 一键把本仓库推送到你的 GitHub 账号，并在有 GITHUB_TOKEN 时顺带建 Release、上传安装包。
#
# 用法（在能访问 github.com 的网络环境下执行）：
#   bash scripts/publish-to-github.sh <GitHub用户名> [仓库名]
#
# 例：
#   bash scripts/publish-to-github.sh zhangsan
#   GITHUB_TOKEN=ghp_xxx bash scripts/publish-to-github.sh zhangsan ai-compute-scanner
#
# 说明：
#   - 仓库名默认 ai-compute-scanner；本地仓库已随附 main 分支提交，脚本只负责添加远端并推送
#   - 如果设置了 GITHUB_TOKEN：会先通过 API 自动创建公开仓库（若不存在），推送后再创建 v1.1.0 Release
#     并上传 4 个安装包 + 预览图 + 使用说明（附件取仓库上一级目录里的文件）
#   - 没有 GITHUB_TOKEN 时只做 git push；推送前请先在 GitHub 网页上手动新建同名空仓库
#   - 不想用 HTTPS 密码，可改用 SSH：REMOTE=git@github.com:<用户名>/<仓库名>.git bash scripts/publish-to-github.sh <用户名>
set -euo pipefail

USER_NAME="${1:-}"
REPO_NAME="${2:-ai-compute-scanner}"
if [ -z "$USER_NAME" ]; then
  echo "用法: bash scripts/publish-to-github.sh <GitHub用户名> [仓库名]" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [ ! -d .git ]; then
  git init -b main
  git add -A
  git commit -m "chore: initial commit"
fi

REMOTE="${REMOTE:-https://github.com/${USER_NAME}/${REPO_NAME}.git}"
if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "$REMOTE"
else
  git remote add origin "$REMOTE"
fi

if [ -n "${GITHUB_TOKEN:-}" ]; then
  echo "==> 校验令牌并确保仓库存在（${USER_NAME}/${REPO_NAME}）"
  python3 scripts/publish-release.py --repo "${USER_NAME}/${REPO_NAME}" --ensure-only
fi

echo "==> 推送 main 分支到 ${REMOTE}"
git push -u origin main

echo "==> 代码已推送：https://github.com/${USER_NAME}/${REPO_NAME}"

if [ -n "${GITHUB_TOKEN:-}" ]; then
  echo "==> 创建 Release 并上传安装包"
  python3 scripts/publish-release.py --repo "${USER_NAME}/${REPO_NAME}"
else
  cat <<EOF
未检测到 GITHUB_TOKEN，安装包尚未上传到 Releases。两种方式二选一：
  1) 设置令牌后重跑本脚本（会自动建 Release 并上传 4 个安装包）：
       GITHUB_TOKEN=ghp_xxx bash scripts/publish-to-github.sh ${USER_NAME} ${REPO_NAME}
  2) 打开 https://github.com/${USER_NAME}/${REPO_NAME}/releases/new ，Tag 填 v1.1.0，手动拖入仓库上一级目录的 4 个安装包
EOF
fi