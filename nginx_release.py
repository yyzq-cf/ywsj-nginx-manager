"""查询 nginx 官方版本（nginx.org 软件源）— 当前安装版本 vs 官方最新稳定版。

设计要点:
- 数据源与 Dockerfile 安装源一致（nginx.org Debian 稳定源），保证「最新版」就是能装到的版本
- 内存 + /data 磁盘双层缓存，默认 30 分钟，避免每次打开面板都访问外网
- nginx.org 不可达时回退到旧缓存（标记 stale），面板仍能显示上次结果
"""

import gzip
import json
import os
import re
import subprocess
import threading
import time
import urllib.request

CACHE_FILE = "/data/nginx_release_cache.json"
CACHE_TTL = 1800          # 30 分钟
FETCH_TIMEOUT = 8
USER_AGENT = "ywsj-nginx-manager (+https://github.com/yyzq-cf/ywsj-nginx-manager)"

REPOS = {"stable": "packages", "mainline": "packages/mainline"}

_lock = threading.Lock()
_mem = {"ts": 0.0, "data": None}
_local = {"ts": 0.0, "version": None}


def version_key(version):
    """'1.30.8' -> (1, 30, 8)，用于版本比较"""
    nums = re.findall(r"\d+", version or "")
    return tuple(int(n) for n in nums[:3]) or (0,)


def _codename():
    """容器发行版代号（trixie / bookworm），决定 nginx.org 源路径"""
    try:
        with open("/etc/os-release", encoding="utf-8") as f:
            for line in f:
                if line.startswith("VERSION_CODENAME="):
                    return line.split("=", 1)[1].strip().strip('"')
    except OSError:
        pass
    return "bookworm"


def _fetch_branch(branch, codename):
    """取某个分支在 nginx.org 源里的最新版本号"""
    url = (
        f"https://nginx.org/{REPOS[branch]}/debian/dists/{codename}"
        "/nginx/binary-amd64/Packages.gz"
    )
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=FETCH_TIMEOUT) as resp:
        raw = resp.read()
    text = gzip.decompress(raw).decode("utf-8", "ignore")

    versions = []
    for block in text.split("\n\n"):
        if not re.search(r"^Package:\s*nginx\s*$", block, re.M):
            continue
        match = re.search(r"^Version:\s*([^\s]+)", block, re.M)
        if match:
            # 1.30.8-1~trixie -> 1.30.8
            versions.append(match.group(1).split("-")[0])
    return max(versions, key=version_key) if versions else None


def _load_disk_cache():
    try:
        with open(CACHE_FILE, encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict) and data.get("stable"):
            return data
    except (OSError, ValueError):
        pass
    return None


def _save_disk_cache(data):
    try:
        tmp = CACHE_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f)
        os.replace(tmp, CACHE_FILE)
    except OSError:
        pass


def get_release_info(force=False):
    """返回官方版本信息。

    {'stable', 'mainline', 'checked_at', 'cached', 'stale', 'error'}
    """
    now = time.time()
    with _lock:
        if not force and _mem["data"] and now - _mem["ts"] < CACHE_TTL:
            info = dict(_mem["data"])
            info["cached"] = True
            return info

        disk = _load_disk_cache()
        if disk:
            age = now - float(disk.get("checked_at") or 0)
            if not force and age < CACHE_TTL:
                _mem["data"], _mem["ts"] = disk, float(disk["checked_at"])
                info = dict(disk)
                info["cached"] = True
                return info

        codename = _codename()
        error = None
        stable = mainline = None
        try:
            stable = _fetch_branch("stable", codename)
            mainline = _fetch_branch("mainline", codename)
        except Exception as exc:  # 网络/解析异常统一兜底
            error = f"{type(exc).__name__}: {exc}"

        if stable:
            data = {
                "stable": stable,
                "mainline": mainline,
                "checked_at": time.time(),
                "error": None,
            }
            _mem["data"], _mem["ts"] = data, data["checked_at"]
            _save_disk_cache(data)
            info = dict(data)
            info["cached"] = False
            return info

        fallback = disk or _mem["data"]
        if fallback:
            info = dict(fallback)
            info.update({"cached": True, "stale": True, "error": error})
            return info

        return {
            "stable": None,
            "mainline": None,
            "checked_at": None,
            "cached": False,
            "stale": True,
            "error": error or "unknown error",
        }


def get_local_version(ttl=60):
    """容器内实际安装的 nginx 版本（轻量，不跑 nginx -t）"""
    now = time.time()
    if _local["version"] and now - _local["ts"] < ttl:
        return _local["version"]
    try:
        result = subprocess.run(
            "sudo /usr/sbin/nginx -v",
            shell=True, capture_output=True, text=True, timeout=5,
        )
        match = re.search(r"nginx version: nginx/(\S+)", result.stderr + result.stdout)
        if match:
            _local.update(ts=now, version=match.group(1))
            return match.group(1)
    except Exception:
        pass
    return _local["version"]


def get_version_status(force=False):
    """给前端/API 用的完整状态"""
    info = get_release_info(force=force)
    current = get_local_version()
    latest = info.get("stable")

    update_available = None
    if current and latest:
        update_available = version_key(current) < version_key(latest)

    return {
        "success": bool(latest),
        "current": current,
        "latest": latest,
        "mainline": info.get("mainline"),
        "update_available": update_available,
        "checked_at": info.get("checked_at"),
        "cached": info.get("cached", False),
        "stale": info.get("stale", False),
        "error": info.get("error"),
    }
