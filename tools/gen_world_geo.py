#!/usr/bin/env python3
"""生成大屏世界地图静态数据（离线、无第三方依赖）

输入: ne_110m_admin_0_countries.geojson (Natural Earth 110m)
输出:
  static/js/world-map-data.js   点阵世界地图（前端 canvas 绘制）
  geo_coords.json               国家 / 中国省 / 城市 经纬度表（后端定位用）

用法: python3 tools/gen_world_geo.py /tmp/ne110.geojson
"""
import json
import os
import sys

LAT_TOP = 78.0
LAT_BOTTOM = -55.0
STEP = 1.25          # 点阵网格间隔（度）
OUT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# 中国省级行政区中心点（名称与 ip2region 的省份字段对齐，去掉“省/市/自治区”后缀）
PROVINCE_CN = {
    '北京': (39.90, 116.40), '天津': (39.13, 117.20), '河北': (38.04, 114.51),
    '山西': (37.60, 112.30), '内蒙古': (43.90, 111.75), '辽宁': (41.80, 123.43),
    '吉林': (43.90, 125.32), '黑龙江': (47.86, 127.76), '上海': (31.23, 121.47),
    '江苏': (33.00, 119.90), '浙江': (29.20, 120.15), '安徽': (31.82, 117.23),
    '福建': (26.08, 119.30), '江西': (27.62, 115.90), '山东': (36.40, 118.15),
    '河南': (33.90, 113.60), '湖北': (30.97, 114.30), '湖南': (28.20, 112.95),
    '广东': (23.40, 113.50), '广西': (22.80, 108.30), '海南': (19.20, 109.80),
    '重庆': (29.56, 106.55), '四川': (30.65, 104.07), '贵州': (26.80, 106.90),
    '云南': (25.05, 102.70), '西藏': (29.65, 91.10), '陕西': (34.30, 108.90),
    '甘肃': (36.06, 103.80), '青海': (35.60, 96.00), '宁夏': (37.30, 106.20),
    '新疆': (41.10, 85.20), '台湾': (23.70, 121.00), '香港': (22.32, 114.17),
    '澳门': (22.20, 113.54),
}

# 常见城市（云厂商 / 攻击来源热点）：key = "ISO|city 小写"
CITY_COORDS = [
    ('KR', 'seoul', '首尔', 37.5665, 126.9780),
    ('JP', 'tokyo', '东京', 35.6895, 139.6917),
    ('JP', 'osaka', '大阪', 34.6937, 135.5023),
    ('SG', 'singapore', '新加坡', 1.3521, 103.8198),
    ('HK', 'hong kong', '香港', 22.3193, 114.1694),
    ('TW', 'taipei', '台北', 25.0330, 121.5654),
    ('DE', 'frankfurt am main', '法兰克福', 50.1109, 8.6821),
    ('DE', 'berlin', '柏林', 52.5200, 13.4050),
    ('NL', 'amsterdam', '阿姆斯特丹', 52.3676, 4.9041),
    ('GB', 'london', '伦敦', 51.5072, -0.1276),
    ('FR', 'paris', '巴黎', 48.8566, 2.3522),
    ('RU', 'moscow', '莫斯科', 55.7558, 37.6173),
    ('AU', 'sydney', '悉尼', -33.8688, 151.2093),
    ('IN', 'mumbai', '孟买', 19.0760, 72.8777),
    ('AE', 'dubai', '迪拜', 25.2048, 55.2708),
    ('BR', 'sao paulo', '圣保罗', -23.5505, -46.6333),
    ('US', 'new york', '纽约', 40.7128, -74.0060),
    ('US', 'los angeles', '洛杉矶', 34.0522, -118.2437),
    ('US', 'san francisco', '旧金山', 37.7749, -122.4194),
    ('US', 'chicago', '芝加哥', 41.8781, -87.6298),
    ('US', 'ashburn', '阿什本', 39.0438, -77.4874),
    ('US', 'seattle', '西雅图', 47.6062, -122.3321),
    ('US', 'dallas', '达拉斯', 32.7767, -96.7970),
    ('US', 'miami', '迈阿密', 25.7617, -80.1918),
    ('US', 'atlanta', '亚特兰大', 33.7490, -84.3880),
    ('US', 'phoenix', '凤凰城', 33.4484, -112.0740),
    ('US', 'denver', '丹佛', 39.7392, -104.9903),
    ('CA', 'toronto', '多伦多', 43.6532, -79.3832),
    ('CA', 'vancouver', '温哥华', 49.2827, -123.1207),
    ('TH', 'bangkok', '曼谷', 13.7563, 100.5018),
    ('MY', 'kuala lumpur', '吉隆坡', 3.1390, 101.6869),
    ('ID', 'jakarta', '雅加达', -6.2088, 106.8456),
    ('VN', 'hanoi', '河内', 21.0278, 105.8342),
    ('PH', 'manila', '马尼拉', 14.5995, 120.9842),
    ('IL', 'tel aviv', '特拉维夫', 32.0853, 34.7818),
    ('TR', 'istanbul', '伊斯坦布尔', 41.0082, 28.9784),
    ('PL', 'warsaw', '华沙', 52.2297, 21.0122),
    ('CH', 'zurich', '苏黎世', 47.3769, 8.5417),
    ('VN', 'ho chi minh city', '胡志明市', 10.8231, 106.6297),
    ('IN', 'bengaluru', '班加罗尔', 12.9716, 77.5946),
]


def rings_of(geom):
    """返回多边形外环列表（带 bbox）"""
    gtype = geom['type']
    polys = geom['coordinates'] if gtype == 'MultiPolygon' else [geom['coordinates']]
    out = []
    for poly in polys:
        for idx, ring in enumerate(poly):
            if idx > 0:  # 只取外环，忽略内湖
                continue
            xs = [p[0] for p in ring]
            ys = [p[1] for p in ring]
            out.append((ring, (min(xs), min(ys), max(xs), max(ys))))
    return out


def in_ring(lon, lat, ring):
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (lon < (xj - xi) * (lat - yi) / (yj - yi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else '/tmp/ne110.geojson'
    geo = json.load(open(src, encoding='utf-8'))

    countries, rings = {}, []
    for f in geo['features']:
        p = f['properties']
        iso = (p.get('ISO_A2') or '').upper()
        if not iso or iso in ('-99', 'AQ'):
            continue
        name = p.get('NAME') or p.get('NAME_LONG') or ''
        name_zh = p.get('NAME_ZH') or ''
        lx, ly = p.get('LABEL_X'), p.get('LABEL_Y')
        if lx is None or ly is None:
            continue
        countries[iso] = {
            'name': name, 'zh': name_zh,
            'lat': round(float(ly), 3), 'lon': round(float(lx), 3),
        }
        rings.extend(rings_of(f['geometry']))

    # 按 bbox 分桶加速点阵采样
    dots = []
    lat = LAT_TOP
    while lat >= LAT_BOTTOM:
        lon = -180.0
        while lon <= 180.0:
            hit = False
            for ring, (x0, y0, x1, y1) in rings:
                if lon < x0 or lon > x1 or lat < y0 or lat > y1:
                    continue
                if in_ring(lon, lat, ring):
                    hit = True
                    break
            if hit:
                u = (lon + 180.0) / 360.0
                v = (LAT_TOP - lat) / (LAT_TOP - LAT_BOTTOM)
                dots.append([int(round(u * 1000)), int(round(v * 1000))])
            lon += STEP
        lat -= STEP

    os.makedirs(os.path.join(OUT_DIR, 'static', 'js'), exist_ok=True)
    js_path = os.path.join(OUT_DIR, 'static', 'js', 'world-map-data.js')
    with open(js_path, 'w', encoding='utf-8') as fh:
        fh.write('/* 自动生成 — tools/gen_world_geo.py（Natural Earth 110m）请勿手改 */\n')
        fh.write('window.WORLD_MAP = ')
        json.dump({'latTop': LAT_TOP, 'latBottom': LAT_BOTTOM, 'dots': dots},
                  fh, separators=(',', ':'))
        fh.write(';\n')

    coords = {
        'countries': countries,
        'provinces_cn': {k: list(v) for k, v in PROVINCE_CN.items()},
        'cities': {f'{iso}|{city}': {'zh': zh, 'lat': lat_, 'lon': lon_}
                   for iso, city, zh, lat_, lon_ in CITY_COORDS},
    }
    with open(os.path.join(OUT_DIR, 'geo_coords.json'), 'w', encoding='utf-8') as fh:
        json.dump(coords, fh, ensure_ascii=False, separators=(',', ':'))

    print(f'dots={len(dots)} countries={len(countries)} '
          f'js={os.path.getsize(js_path)//1024}KB coords={os.path.getsize(os.path.join(OUT_DIR, "geo_coords.json"))//1024}KB')


if __name__ == '__main__':
    main()
