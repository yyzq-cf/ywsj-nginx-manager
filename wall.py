"""数据大屏聚合模块 — 访问来源 / 恶意请求 / 资源 / 证书

单一入口 snapshot()：2 秒缓存，供 /api/wall 轮询。
只读 access.log 尾部 3MB，避免大日志把接口拖慢。
恶意请求按「状态码 >=400」+「路径特征规则」双通道识别，
类型代码在前端 i18n 翻译（probe/sqli/wp/dbadmin/...）。
"""
import os
import re
import time
import threading
from collections import Counter, deque
from datetime import datetime, timedelta

import monitor
import ssl_manager
import world_geo
from ip_region import ip_country, ip_region_cached
from nginx_manager import NGINX_LOG_DIR, get_nginx_status, list_confs

CACHE_TTL = 2.0
CERT_TTL = 60.0
SITE_TTL = 30.0
TAIL_BYTES = 3 * 1024 * 1024
TREND_MIN = 60
MAX_EVENTS = 40

_LINE = re.compile(
    r'^(?P<ip>\S+) - (?P<user>\S+) \[(?P<ts>[^\]]+)\] "(?P<req>[^"]*)" '
    r'(?P<status>\d{3}) (?P<bytes>\d+|-) "(?P<ref>[^"]*)" "(?P<ua>[^"]*)"'
)

# 扫描器 / 自动化工具 UA（仅在异常请求里统计，正常 curl 访问不误报）
_SCANNER_UA = re.compile(
    r'(sqlmap|nikto|nmap|masscan|zgrab|nuclei|acunetix|nessus|openvas|'
    r'dirbuster|gobuster|wfuzz|ffuf|hydra|wpscan|python-requests|'
    r'go-http-client|okhttp|libwww|semrush|mj12bot)', re.I
)

# 恶意特征规则：(类型代码, 正则) — 命中第一个即归类
_PROBE_RULES = [
    ('sensitive', re.compile(r'(^|/)\.(env|git|svn|hg|aws|ssh|bash_history|ds_store|idea)', re.I)),
    ('wp', re.compile(r'wp-(login|admin|content|includes|json|xmlrpc)|/xmlrpc\.php', re.I)),
    ('dbadmin', re.compile(r'phpmyadmin|/pma/|adminer|myadmin|/dbadmin', re.I)),
    ('framework', re.compile(r'actuator|/vendor/phpunit|/console|/solr/|/druid/|/nacos/|/eureka/|/swagger|/jolokia', re.I)),
    ('sqli', re.compile(r'(union\s+select|select\s+.+\s+from|information_schema|sleep\(\d|benchmark\()|or\s+1\s*=\s*1', re.I)),
    ('traversal', re.compile(r'(\.\./|%2e%2e|/etc/passwd|win\.ini|boot\.ini)', re.I)),
    ('xss', re.compile(r'(<script|%3cscript|javascript:|onerror\s*=)', re.I)),
    ('rce', re.compile(r'(shell\.php|cmd=|exec=|eval\(|base64_decode)', re.I)),
    ('script', re.compile(r'\.(php|asp|aspx|jsp|cgi|action)(\?|$)', re.I)),
    ('scan', re.compile(r'(/server-status|/nginx_status|/hnap1|/login\.action|/\.well-known/security\.txt)', re.I)),
]

_cache = {'ts': 0.0, 'data': None}
_cert_cache = {'ts': 0.0, 'data': []}
_site_cache = {'ts': 0.0, 'data': {}}
_lock = threading.Lock()


def _tail(path, nbytes=TAIL_BYTES):
    """读文件尾部，丢弃不完整首行"""
    try:
        with open(path, 'rb') as f:
            f.seek(0, 2)
            size = f.tell()
            if size == 0:
                return ''
            start = max(0, size - nbytes)
            f.seek(start)
            data = f.read()
        if start > 0:
            nl = data.find(b'\n')
            if nl != -1:
                data = data[nl + 1:]
        return data.decode('utf-8', errors='ignore')
    except Exception:
        return ''


def _parse_ts(raw):
    try:
        return datetime.strptime(raw, '%d/%b/%Y:%H:%M:%S %z').timestamp()
    except Exception:
        return None


def _ref_host(ref):
    if not ref or ref == '-':
        return '(direct)'
    m = re.match(r'^[a-z]+://([^/:]+)', ref, re.I)
    return m.group(1).lower() if m else '(direct)'


def _classify(path):
    for code, rx in _PROBE_RULES:
        if rx.search(path):
            return code
    return None


def _certs():
    now = time.time()
    with _lock:
        if now - _cert_cache['ts'] < CERT_TTL:
            return _cert_cache['data']
    out = []
    try:
        for c in ssl_manager.list_certs():
            exp = c.get('expire_timestamp')
            if not exp:
                continue
            out.append({
                'domain': c.get('domain', ''),
                'days': int((exp - now) // 86400),
                'date': c.get('expire_date', ''),
            })
        out.sort(key=lambda x: x['days'])
    except Exception:
        pass
    with _lock:
        _cert_cache['data'] = out
        _cert_cache['ts'] = time.time()
    return out


def _sites():
    now = time.time()
    with _lock:
        if now - _site_cache['ts'] < SITE_TTL:
            return _site_cache['data']
    info = {'total': 0, 'proxy': 0, 'redirect': 0, 'stream': 0}
    try:
        confs = list_confs()
        info['total'] = len(confs)
        info['proxy'] = len([c for c in confs if not c['is_stream'] and 'proxy_pass' in c['content']])
        info['redirect'] = len([c for c in confs if 'return 301' in c['content'] or 'return 302' in c['content']])
        info['stream'] = len([c for c in confs if c['is_stream']])
    except Exception:
        pass
    with _lock:
        _site_cache['data'] = info
        _site_cache['ts'] = time.time()
    return info


def snapshot():
    now = time.time()
    with _lock:
        if _cache['data'] and now - _cache['ts'] < CACHE_TTL:
            return _cache['data']

    started = time.time()
    log_path = os.path.join(NGINX_LOG_DIR, 'access.log')
    text = _tail(log_path)

    status = Counter()
    per_min = Counter()
    per_min_bad = Counter()
    per_sec = Counter()
    ips = Counter()
    bad_ips = Counter()
    countries = Counter()
    regions = Counter()
    urls = Counter()
    bad_urls = Counter()
    refs = Counter()
    types = Counter()
    probe_paths = Counter()
    bad_uas = Counter()
    events = deque(maxlen=MAX_EVENTS)
    live = deque(maxlen=MAX_EVENTS)
    geo_counts = Counter()
    geo_bad = Counter()
    geo_recent = Counter()
    geo_meta = {}
    flows = deque(maxlen=60)
    mapped_total = 0

    total = 0
    bad_total = 0
    first_ts = None
    last_ts = None

    now_ts = time.time()
    for line in text.split('\n'):
        if not line:
            continue
        m = _LINE.match(line)
        if not m:
            continue
        ts = _parse_ts(m.group('ts'))
        if ts is None:
            continue
        total += 1
        if first_ts is None:
            first_ts = ts
        last_ts = ts

        ip = m.group('ip')
        st = m.group('status')
        si = int(st)
        status[st] += 1
        req = m.group('req')
        parts = req.split(' ')
        method = parts[0] if parts else ''
        path = parts[1] if len(parts) > 1 else req

        minute = int(ts // 60)
        per_min[minute] += 1
        ips[ip] += 1
        region = ip_region_cached(ip)
        if region:
            regions[region] += 1
        country = ip_country(ip)
        if country:
            countries[country] += 1
        loc = world_geo.locate(ip)
        urls[path] += 1

        live.append({
            't': datetime.fromtimestamp(ts).strftime('%H:%M:%S'),
            'ip': ip,
            'region': region,
            'path': path[:64],
            'status': si,
        })

        if ts >= now_ts - 300:
            per_sec[int(ts)] += 1

        probe = _classify(path)
        is_bad = si >= 400 or probe is not None

        # ---- 世界地图定位聚合 ----
        if loc:
            gkey = world_geo.key(loc)
            geo_meta[gkey] = loc
            geo_counts[gkey] += 1
            mapped_total += 1
            if ts >= now_ts - 180:
                geo_recent[gkey] += 1
            if is_bad:
                geo_bad[gkey] += 1
            flows.append({
                't': int(ts),
                'ip': ip,
                'lat': loc['lat'],
                'lon': loc['lon'],
                'bad': 1 if is_bad else 0,
            })

        if not is_bad:
            if m.group('ref'):
                refs[_ref_host(m.group('ref'))] += 1
            continue

        bad_total += 1
        bad_ips[ip] += 1
        per_min_bad[minute] += 1
        bad_urls[path] += 1
        ua = m.group('ua') or ''
        ua_short = ua[:40]
        if _SCANNER_UA.search(ua):
            bad_uas[ua_short] += 1

        tcode = probe or ('http5xx' if si >= 500 else 'http4xx')
        types[tcode] += 1
        if probe:
            probe_paths[path] += 1

        events.append({
            't': datetime.fromtimestamp(ts).strftime('%H:%M:%S'),
            'ip': ip,
            'region': region,
            'method': method,
            'path': path[:64],
            'status': si,
            'type': tcode,
            'ua': ua_short,
        })

    # ---- 趋势：最近 60 分钟，按分钟聚合 ----
    cur_min = int(now_ts // 60)
    labels, trend_req, trend_bad = [], [], []
    for i in range(TREND_MIN - 1, -1, -1):
        mk = cur_min - i
        labels.append(datetime.fromtimestamp(mk * 60).strftime('%H:%M'))
        trend_req.append(per_min.get(mk, 0))
        trend_bad.append(per_min_bad.get(mk, 0))

    qps = round(sum(v for k, v in per_sec.items() if k >= now_ts - 60) / 60.0, 2)
    span_min = max(1, int(((last_ts or now_ts) - (first_ts or now_ts)) // 60) + 1)

    def top(counter, n, extra=None):
        items = []
        for key, cnt in counter.most_common(n):
            row = {'key': key, 'count': cnt}
            if extra:
                row.update(extra(key, cnt))
            items.append(row)
        return items

    geo_top = []
    for country, cnt in countries.most_common(8):
        geo_top.append({
            'name': country,
            'count': cnt,
            'share': round(cnt / total * 100, 1) if total else 0,
        })

    region_total = sum(regions.values())
    # ---- 世界地图点位（按坐标聚合，最多 60 个） ----
    geo_points = []
    for gkey, cnt in geo_counts.most_common(60):
        meta = geo_meta.get(gkey) or {}
        geo_points.append({
            'name': meta.get('name') or '',
            'name_en': meta.get('name_en') or meta.get('name') or '',
            'iso': meta.get('iso') or '',
            'lat': round(meta.get('lat') or 0, 2),
            'lon': round(meta.get('lon') or 0, 2),
            'count': cnt,
            'bad': geo_bad.get(gkey, 0),
            'recent': geo_recent.get(gkey, 0),
            'share': round(cnt / total * 100, 1) if total else 0,
        })

    return {
        'ts': int(now_ts),
        'latency_ms': int((time.time() - started) * 1000),
        'nginx': get_nginx_status(),
        'sites': _sites(),
        'kpi': {
            'requests': total,
            'qps': qps,
            'span_min': span_min,
            'bad': bad_total,
            'bad_rate': round(bad_total / total * 100, 2) if total else 0,
            'countries': len(countries),
            'unique_ips': len(ips),
            'geo_known': round(region_total / total * 100, 1) if total else 0,
        },
        'trend': {
            'labels': labels,
            'req': trend_req,
            'bad': trend_bad,
            'peak': max(trend_req) if trend_req else 0,
        },
        'status_dist': {
            '2xx': sum(v for k, v in status.items() if str(k).startswith('2')),
            '3xx': sum(v for k, v in status.items() if str(k).startswith('3')),
            '4xx': sum(v for k, v in status.items() if str(k).startswith('4')),
            '5xx': sum(v for k, v in status.items() if str(k).startswith('5')),
        },
        'geo': {
            'top': geo_top,
            'known_pct': round(region_total / total * 100, 1) if total else 0,
            'unknown': total - region_total,
            'points': geo_points,
            'mapped': mapped_total,
            'window': 180,
            'server': world_geo.server_location(),
        },
        'flows': list(flows),
        'top_ips': [
            {**row, 'region': ip_region_cached(row['key']),
             'bad': bad_ips.get(row['key'], 0)}
            for row in top(ips, 10)
        ],
        'top_urls': [
            {**row, 'bad': bad_urls.get(row['key'], 0)}
            for row in top(urls, 8)
        ],
        'referers': top(refs, 6),
        'malicious': {
            'total': bad_total,
            'rate': round(bad_total / total * 100, 2) if total else 0,
            'types': [{'key': k, 'count': v} for k, v in types.most_common(8)],
            'ips': [
                {**row, 'region': ip_region_cached(row['key'])}
                for row in top(bad_ips, 8)
            ],
            'paths': top(probe_paths, 6),
            'uas': top(bad_uas, 5),
            'events': list(events)[::-1][:MAX_EVENTS],
        },
        'live': list(live)[::-1][:MAX_EVENTS],
        'resources': monitor.get_monitor_data(),
        'certs': _certs(),
    }


# 启动后台预热（加载坐标表 / 探测本机位置，不阻塞首个请求）
world_geo.warmup()
