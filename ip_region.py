"""IP 地区查询模块 — 使用 ip2region 离线库 (无外部API调用)"""
import os
import threading
from geo_zh import tr_country, tr_region

# lazy singleton
_searcher = None
_lock = threading.Lock()
_DB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ip2region')


def _get_searcher():
    """懒加载 ip2region searcher (线程安全单例)"""
    global _searcher
    if _searcher is not None:
        return _searcher
    with _lock:
        if _searcher is not None:
            return _searcher
        try:
            from ip2region.searcher import new_with_file_only
            from ip2region.util import IPv4
            db_path = os.path.join(_DB_DIR, 'ip2region_v4.xdb')
            if not os.path.exists(db_path):
                return None
            _searcher = new_with_file_only(IPv4, db_path)
        except Exception as e:
            print(f"[ip_region] init failed: {e}")
            _searcher = None
    return _searcher


def ip_region(ip):
    """查询 IP 地区, 返回简短字符串 (如 '中国 北京' / '美国 加利福尼亚')"""
    if not ip:
        return ''
    # IPv6 直接跳过 (v4 库不支持)
    if ':' in ip:
        return ''
    try:
        searcher = _get_searcher()
        if searcher is None:
            return ''
        region = searcher.search(ip)
        if not region:
            return ''
        parts = [p.strip() for p in region.split('|')]
        # parts: [国家, 省, 市, ISP, 代码]
        country = parts[0] if len(parts) > 0 else ''
        if country in ('0', 'Reserved', ''):
            return '内网/保留地址'
        # 统一输出中文：国家/省州/城市查表翻译，运营商略去（多为英文品牌名）
        return tr_region(parts, keep_isp=False) or '其他地区'
    except Exception:
        return ''


# 简单缓存 (最多 512 条, 防止重复查询)
_cache = {}
_country_cache = {}
_CACHE_MAX = 512


def ip_region_cached(ip):
    if not ip or ':' in ip:
        return ''
    if ip in _cache:
        return _cache[ip]
    r = ip_region(ip)
    if len(_cache) < _CACHE_MAX:
        _cache[ip] = r
    return r


def ip_country(ip):
    """只返回国家字段（兼容 'United States' 这类带空格的国名）"""
    if not ip or ':' in ip:
        return ''
    if ip in _country_cache:
        return _country_cache[ip]
    country = ''
    try:
        searcher = _get_searcher()
        if searcher is not None:
            region = searcher.search(ip) or ''
            parts = [p.strip() for p in region.split('|')]
            c = parts[0] if parts else ''
            if c not in ('0', 'Reserved', ''):
                country = c
    except Exception:  # noqa: BLE001
        country = ''
    country = tr_country(country) or '其他'
    if len(_country_cache) < _CACHE_MAX:
        _country_cache[ip] = country
    return country