#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
发布到 GitHub 的辅助脚本（只依赖 Python 3 标准库）：
  1. 如果目标仓库不存在，用 GitHub REST API 新建（公开）；
  2. 创建（或复用）v1.1.0 Release 并上传安装包、预览图、使用说明作为 Release 附件。

用法：
  export GITHUB_TOKEN=ghp_xxx            # classic token，勾选 repo 权限即可；或 fine-grained: Administration + Contents 读写
  python3 scripts/publish-release.py --repo <你的用户名>/<仓库名>
  python3 scripts/publish-release.py --repo <用户名>/<仓库名> --assets-dir ..
  python3 scripts/publish-release.py --repo <用户名>/<仓库名> --ensure-only   # 只建空仓库，不上传附件

提示：本机 api.github.com / uploads.github.com 可直连；github.com 网页与 git 协议不通，
      所以源码推送请用 scripts/publish-to-github.sh（在能访问 github.com 的环境里执行），或网络放通后再推。
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.github.com"
UPLOADS = "https://uploads.github.com"
VERSION = "1.1.0"
TAG = f"v{VERSION}"


def api(token, method, url, data=None, content_type="application/json", raw=None):
    body = None
    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "ai-compute-scanner-release-script",
    }
    if raw is not None:
        body = raw
        headers["Content-Type"] = content_type
    elif data is not None:
        body = json.dumps(data).encode("utf-8")
        headers["Content-Type"] = content_type
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            text = resp.read().decode("utf-8", "replace")
            return resp.status, (json.loads(text) if text.strip() else None)
    except urllib.error.HTTPError as e:
        text = e.read().decode("utf-8", "replace")
        try:
            payload = json.loads(text)
        except Exception:
            payload = {"message": text}
        return e.code, payload


def ensure_repo(token, full_name, private=False):
    owner, name = full_name.split("/", 1)
    status, me = api(token, "GET", f"{API}/user")
    if status != 200:
        sys.exit(f"无法校验令牌（HTTP {status}）：{me}")
    login = me.get("login")
    if login.lower() != owner.lower():
        print(f"提示：令牌属于 {login}，但你指定了 {owner}；若仓库不在个人名下，请确认令牌有对应组织权限。")

    status, repo = api(token, "GET", f"{API}/repos/{full_name}")
    if status == 200:
        print(f"仓库已存在：{repo.get('html_url')}（visibility={repo.get('visibility')}）")
        return repo
    if status != 404:
        sys.exit(f"查询仓库失败（HTTP {status}）：{repo}")

    if owner.lower() != login.lower():
        sys.exit(f"仓库 {full_name} 不存在，且不属于令牌用户 {login}，无法自动创建。请先在 GitHub 上创建它。")

    status, repo = api(token, "POST", f"{API}/user/repos", data={
        "name": name,
        "description": "读取本机硬件配置，评估 AI 算力，实时获取热门开源大模型并推测可运行模型（Electron，macOS + Windows）",
        "homepage": "",
        "private": private,
        "has_issues": True,
        "has_projects": False,
        "has_wiki": False,
        "auto_init": False,
    })
    if status != 201:
        sys.exit(f"创建仓库失败（HTTP {status}）：{repo}")
    print(f"已创建{'私有' if private else '公开'}仓库：{repo.get('html_url')}")
    return repo


def get_or_create_release(token, full_name):
    status, rel = api(token, "GET", f"{API}/repos/{full_name}/releases/tags/{TAG}")
    if status == 200:
        print(f"Release {TAG} 已存在：{rel.get('html_url')}")
        return rel
    body = (
        "## AI 算力探测器 v1.1.0\n\n"
        "- 大模型清单改为**实时获取**：每次扫描联网读取 Hugging Face 榜单（优先 hf-mirror.com 镜像），按近 30 天下载量取开源文本大模型并自动清洗去重\n"
        "- 参数量取自仓库权重（safetensors.total），MoE 自动识别并估算激活参数\n"
        "- 适配表新增模型所属组织与「近 30 天下载」列，界面显示榜单来源与更新时间\n"
        "- 离线自动降级：上次缓存 → 内置 29 模型快照，报告中注明来源\n\n"
        "### 安装包\n"
        "| 文件 | 设备 |\n|---|---|\n"
        "| AI算力探测器-1.1.0-macOS-AppleSilicon-arm64.dmg | Apple Silicon Mac |\n"
        "| AI算力探测器-1.1.0-macOS-Intel-x64.dmg | Intel Mac |\n"
        "| AI算力探测器-1.1.0-Windows-x64-安装版.exe | Windows 10/11 x64（安装） |\n"
        "| AI算力探测器-1.1.0-Windows-x64-便携版.exe | Windows 10/11 x64（免安装） |\n\n"
        "详细的指标口径与首次打开方式见仓库内《使用说明.md》。"
    )
    status, rel = api(token, "POST", f"{API}/repos/{full_name}/releases", data={
        "tag_name": TAG,
        "target_commitish": "main",
        "name": f"AI 算力探测器 v{VERSION}",
        "body": body,
        "draft": False,
        "prerelease": False,
    })
    if status != 201:
        sys.exit(f"创建 Release 失败（HTTP {status}）：{rel}")
    print(f"已创建 Release {TAG}：{rel.get('html_url')}")
    return rel


def upload_asset(token, release, path, name):
    existing = {a.get("name"): a for a in (release.get("assets") or [])}
    if name in existing:
        print(f"  已存在，跳过：{name}")
        return existing[name]
    size = os.path.getsize(path)
    upload_url = release["upload_url"].split("{", 1)[0] + "?" + urllib.parse.urlencode({"name": name})
    with open(path, "rb") as f:
        raw = f.read()
    status, res = api(token, "POST", upload_url, raw=raw, content_type="application/octet-stream")
    if status != 201:
        print(f"  上传失败（HTTP {status}）：{name} -> {res}")
        return None
    print(f"  上传完成：{name}（{size / 1024 / 1024:.1f} MB）")
    return res


def main():
    ap = argparse.ArgumentParser(description="创建 GitHub 仓库并上传 v1.1.0 Release 附件")
    ap.add_argument("--repo", required=True, help="owner/name，例如 yourname/ai-compute-scanner")
    ap.add_argument("--assets-dir", default=os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")),
                    help="安装包所在目录（默认是仓库上一级目录）")
    ap.add_argument("--private", action="store_true", help="新建仓库时设为私有（默认公开）")
    ap.add_argument("--ensure-only", action="store_true", help="只创建空仓库并校验令牌，不上传附件")
    args = ap.parse_args()

    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if not token:
        sys.exit("请先设置环境变量 GITHUB_TOKEN（GitHub → Settings → Developer settings → Personal access tokens）")
    if "/" not in args.repo:
        sys.exit("--repo 需要 owner/name 格式，例如 yourname/ai-compute-scanner")

    repo = ensure_repo(token, args.repo, private=args.private)
    if args.ensure_only:
        print("仅创建仓库模式：完成。")
        return

    assets = [
        ("AI算力探测器-1.1.0-macOS-AppleSilicon-arm64.dmg", "AI算力探测器-1.1.0-macOS-AppleSilicon-arm64.dmg"),
        ("AI算力探测器-1.1.0-macOS-Intel-x64.dmg", "AI算力探测器-1.1.0-macOS-Intel-x64.dmg"),
        ("AI算力探测器-1.1.0-Windows-x64-安装版.exe", "AI算力探测器-1.1.0-Windows-x64-安装版.exe"),
        ("AI算力探测器-1.1.0-Windows-x64-便携版.exe", "AI算力探测器-1.1.0-Windows-x64-便携版.exe"),
        (os.path.join("ai-compute-scanner", "docs", "preview.png"), "预览图.png"),
        (os.path.join("ai-compute-scanner", "使用说明.md"), "使用说明.md"),
    ]
    missing = []
    for rel_path, _ in assets:
        full = os.path.join(args.assets_dir, rel_path)
        if not os.path.isfile(full):
            missing.append(full)
    if missing:
        sys.exit("找不到以下附件，请用 --assets-dir 指定安装包所在目录：\n  " + "\n  ".join(missing))

    release = get_or_create_release(token, args.repo)
    ok = 0
    for rel_path, name in assets:
        full = os.path.join(args.assets_dir, rel_path)
        if upload_asset(token, release, full, name):
            ok += 1
    print(f"\n完成：{ok}/{len(assets)} 个附件已上传。Release 页面：{release.get('html_url')}")


if __name__ == "__main__":
    main()
