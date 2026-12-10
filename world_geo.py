"""世界地图定位 — 离线 IP → 经纬度（ip2region + Natural Earth 坐标表）

不依赖任何在线接口：国家/省份/城市坐标来自 geo_coords.json（由
tools/gen_world_geo.py 生成并随镜像打包）。只有「本机公网 IP」的探测
会在首次启动时请求一次 ipify（结果缓存到 DATA_DIR，7 天有效），失败
则使用环境变量或保守默认值，绝不阻塞大屏渲染。

locate(ip) 返回:
    {'name': 中文显示名, 'name_en': 英文显示名, 'iso': 'CN', 'lat': .., 'lon': ..,
     'level': 'province' | 'city' | 'country'}
无法定位（内网 / 保留地址 / 未知）返回 None。
"""
import json
import os
import socket
import threading
import time
import urllib.request

from ip_region import ip_parts

_BASE = os.path.dirname(os.path.abspath(__file__))
_COORDS_FILE = os.path.join(_BASE, 'geo_coords.json')
_DATA_DIR = os.environ.get('DATA_DIR') or '/data'
_SERVER_CACHE = os.path.join(_DATA_DIR, 'server_geo.json')

_lock = threading.Lock()
_data = None
_loc_cache = {}
_LOC_MAX = 20000
_server_memo = None
_server_memo_ts = 0.0

_SUFFIX = ('维吾尔自治区', '壮族自治区', '回族自治区', '特别行政区', '自治区', '省', '市')

# 省级英文名（英文界面 / 英文地图标签用）
PROV_EN = {
    '北京': 'Beijing', '天津': 'Tianjin', '河北': 'Hebei', '山西': 'Shanxi',
    '内蒙古': 'Inner Mongolia', '辽宁': 'Liaoning', '吉林': 'Jilin', '黑龙江': 'Heilongjiang',
    '上海': 'Shanghai', '江苏': 'Jiangsu', '浙江': 'Zhejiang', '安徽': 'Anhui',
    '福建': 'Fujian', '江西': 'Jiangxi', '山东': 'Shandong', '河南': 'Henan',
    '湖北': 'Hubei', '湖南': 'Hunan', '广东': 'Guangdong', '广西': 'Guangxi',
    '海南': 'Hainan', '重庆': 'Chongqing', '四川': 'Sichuan', '贵州': 'Guizhou',
    '云南': 'Yunnan', '西藏': 'Tibet', '陕西': 'Shaanxi', '甘肃': 'Gansu',
    '青海': 'Qinghai', '宁夏': 'Ningxia', '新疆': 'Xinjiang', '台湾': 'Taiwan',
    '香港': 'Hong Kong', '澳门': 'Macau',
}


def _norm_prov(name):
    name = (name or '').strip()
    for suf in _SUFFIX:
        if name.endswith(suf) and len(name) > len(suf):
            return name[: -len(suf)]
    return name


def _load():
    global _data
    if _data is not None:
        return _data
    try:
        with open(_COORDS_FILE, 'r', encoding='utf-8') as f:
            raw = json.load(f)
    except Exception:  # noqa: BLE001
        raw = {'countries': {}, 'provinces_cn': {}, 'cities': {}}
    _data = {
        'countries': raw.get('countries') or {},
        'provinces': raw.get('provinces_cn') or {},
        'cities': raw.get('cities') or {},
    }
    return _data


def locate(ip):
    """IP → 经纬度（带缓存）。中国走省级，其余走城市 / 国家中心点。"""
    if ip in _loc_cache:
        return _loc_cache[ip] or None
    out = None
    try:
        out = _locate_uncached(ip)
    except Exception:  # noqa: BLE001
        out = None
    if len(_loc_cache) < _LOC_MAX:
        _loc_cache[ip] = out
    return out


def _locate_uncached(ip):
    p = ip_parts(ip)
    if not p:
        return None
    iso = (p.get('iso') or '').upper()
    if not iso or iso in ('0', 'ZZ'):
        return None
    data = _load()
    city_key = '%s|%s' % (iso, (p.get('city') or '').strip().lower())

    if iso == 'CN':
        prov = _norm_prov(p.get('province'))
        if prov in ('0', '中国0', '未知', '无'):
            prov = ''
        c = data['provinces'].get(prov)
        if c:
            return {'name': prov, 'name_en': PROV_EN.get(prov, prov), 'iso': iso,
                    'lat': c[0], 'lon': c[1], 'level': 'province'}
        city = data['cities'].get(city_key)
        if city:
            return {'name': city.get('zh') or p.get('city'), 'name_en': p.get('city') or prov,
                    'iso': iso, 'lat': city['lat'], 'lon': city['lon'], 'level': 'city'}
        # 回落到中国中心点
        return {'name': prov or '中国', 'name_en': prov or 'China', 'iso': iso,
                'lat': 34.5, 'lon': 108.9, 'level': 'country'}

    city = data['cities'].get(city_key)
    if city:
        return {'name': city.get('zh') or p.get('city'), 'name_en': p.get('city'),
                'iso': iso, 'lat': city['lat'], 'lon': city['lon'], 'level': 'city'}

    cc = data['countries'].get(iso)
    if cc:
        return {'name': cc.get('zh') or p.get('country'), 'name_en': cc.get('name') or p.get('country'),
                'iso': iso, 'lat': cc['lat'], 'lon': cc['lon'], 'level': 'country'}
    return None


def key(loc):
    """聚合键：同一坐标合并（避免同名不同点）。"""
    return '%.3f,%.3f' % (loc['lat'], loc['lon'])


def _egress_ip():
    """探测本机公网出口 IP（UDP connect 不发包，仅取路由源地址）。"""
    ip = ''
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(1.0)
        s.connect(('1.1.1.1', 80))
        ip = s.getsockname()[0]
        s.close()
    except Exception:  # noqa: BLE001
        ip = ''
    if ip and not ip.startswith(('10.', '127.', '169.254.', '192.168.')) and not ip.startswith('172.'):
        return ip
    return ''


def _public_ip():
    for url in ('https://api.ipify.org', 'https://ifconfig.me/ip', 'https://ipinfo.io/ip'):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'curl/8'})
            with urllib.request.urlopen(req, timeout=4) as r:
                ip = r.read(64).decode('utf-8', 'ignore').strip()
            if ip and ip.count('.') == 3:
                return ip
        except Exception:  # noqa: BLE001
            continue
    return ''


def server_location():
    """本机所在位置：环境变量 > 缓存（7 天）> 自动探测。"""
    global _server_memo, _server_memo_ts
    if _server_memo is not None and time.time() - _server_memo_ts < 600:
        return _server_memo
    loc = _server_location_uncached()
    _server_memo = loc
    _server_memo_ts = time.time()
    return loc


def _server_location_uncached():
    lat = os.environ.get('WALL_SERVER_LAT')
    lon = os.environ.get('WALL_SERVER_LON')
    if lat and lon:
        try:
            return {'name': os.environ.get('WALL_SERVER_NAME') or '', 'name_en': '',
                    'iso': '', 'lat': float(lat), 'lon': float(lon), 'level': 'manual'}
        except ValueError:
            pass

    cached = None
    try:
        with open(_SERVER_CACHE, 'r', encoding='utf-8') as f:
            cached = json.load(f)
        if time.time() - float(cached.get('ts') or 0) < 7 * 86400 and cached.get('loc'):
            return cached['loc']
    except Exception:  # noqa: BLE001
        cached = None

    loc = None
    ip = _egress_ip() or _public_ip()
    if ip:
        loc = locate(ip)
    if not loc:
        loc = (cached or {}).get('loc')
    if loc:
        try:
            os.makedirs(_DATA_DIR, exist_ok=True)
            tmp = _SERVER_CACHE + '.tmp'
            with open(tmp, 'w', encoding='utf-8') as f:
                json.dump({'ts': time.time(), 'ip': ip, 'loc': loc}, f, ensure_ascii=False)
            os.replace(tmp, _SERVER_CACHE)
        except Exception:  # noqa: BLE001
            pass
    return loc


def warmup():
    """后台预热：加载坐标表 + 解析缓存里的热门 IP 无关，仅探测本机位置。"""
    def _run():
        with _lock:
            _load()
            try:
                server_location()
            except Exception:  # noqa: BLE001
                pass
    t = threading.Thread(target=_run, daemon=True)
    t.start()
    return t
