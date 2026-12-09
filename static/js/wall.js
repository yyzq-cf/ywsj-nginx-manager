/* ============ 数据大屏 / Live Wall ============
 * 单一接口 /api/wall 轮询（2.5s），纯 SVG 渲染，无第三方依赖。
 */
(function () {
  'use strict';

  var I = window.WALL_I18N || { type: {}, labels: {} };
  var L = I.labels || {};
  var $ = function (s) { return document.querySelector(s); };
  var POLL_MS = 2500;
  var MAX_STREAM = 12;

  /* ---------- token（?token=xxx → sessionStorage，然后从地址栏抹掉） ---------- */
  var token = '';
  try {
    var qs = new URLSearchParams(location.search);
    if (qs.get('token')) {
      token = qs.get('token');
      sessionStorage.setItem('wall_token', token);
      qs.delete('token');
      var clean = location.pathname + (qs.toString() ? '?' + qs.toString() : '');
      history.replaceState(null, '', clean);
    } else {
      token = sessionStorage.getItem('wall_token') || '';
    }
  } catch (e) { /* ignore */ }

  function apiUrl() {
    return '/api/wall' + (token ? '?token=' + encodeURIComponent(token) : '');
  }

  /* ---------- 工具 ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) {
    n = Number(n) || 0;
    if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e4) return (n / 1e3).toFixed(1) + 'k';
    return String(n);
  }
  function pct(n) { return (Number(n) || 0).toFixed(1) + '%'; }
  function statusClass(s) { return 's' + String(s).charAt(0); }
  function regionText(r) { return r || L.unknown || '—'; }
  function txt(v, fallback) { return v == null || v === '' ? (fallback || '—') : v; }

  /* ---------- 时钟 ---------- */
  function tickClock() {
    var d = new Date();
    $('#w-clock').textContent = [d.getHours(), d.getMinutes(), d.getSeconds()]
      .map(function (x) { return String(x).padStart(2, '0'); }).join(':');
  }

  /* ---------- 趋势图 ---------- */
  var lastTrend = null;
  function renderTrend(trend) {
    lastTrend = trend;
    var box = $('#trend-chart');
    var W = box.clientWidth || 600, H = box.clientHeight || 160;
    if (W < 40 || H < 40) return;
    var padL = 34, padR = 8, padT = 10, padB = 20;
    var iw = W - padL - padR, ih = H - padT - padB;
    var req = trend.req || [], bad = trend.bad || [], labels = trend.labels || [];
    var maxV = Math.max(1, Math.max.apply(null, req), Math.max.apply(null, bad));
    /* 取整刻度 */
    var stepPow = Math.pow(10, Math.floor(Math.log10(maxV)));
    var maxAxis = Math.ceil(maxV / stepPow) * stepPow;

    var n = req.length;
    var x = function (i) { return padL + (n <= 1 ? iw / 2 : i * iw / (n - 1)); };
    var y = function (v) { return padT + ih - (v / maxAxis) * ih; };

    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">';
    /* 渐变定义 */
    s += '<defs>';
    s += '<linearGradient id="gArea" x1="0" y1="0" x2="0" y2="1">';
    s += '<stop offset="0%" stop-color="rgba(34,211,238,.45)"/>';
    s += '<stop offset="100%" stop-color="rgba(34,211,238,0)"/></linearGradient>';
    s += '<linearGradient id="gLine" x1="0" y1="0" x2="1" y2="0">';
    s += '<stop offset="0%" stop-color="#22d3ee"/>';
    s += '<stop offset="100%" stop-color="#a78bfa"/></linearGradient>';
    s += '</defs>';

    /* 网格 */
    for (var g = 0; g <= 4; g++) {
      var gy = padT + ih * g / 4;
      s += '<line x1="' + padL + '" y1="' + gy + '" x2="' + (W - padR) + '" y2="' + gy +
        '" stroke="currentColor" stroke-opacity=".1" stroke-dasharray="3 4"/>';
      s += '<text x="' + (padL - 6) + '" y="' + (gy + 3.5) +
        '" text-anchor="end" font-size="9" fill="currentColor" fill-opacity=".45">' +
        fmt(Math.round(maxAxis * (1 - g / 4))) + '</text>';
    }

    if (!n) {
      s += '<text x="' + (W / 2) + '" y="' + (H / 2) + '" text-anchor="middle" font-size="12" fill="currentColor" fill-opacity=".4">' + esc(L.noData) + '</text>';
      s += '</svg>';
      box.innerHTML = s;
      return;
    }

    /* 面积 */
    var area = 'M' + x(0) + ' ' + y(req[0]);
    for (var i = 1; i < n; i++) area += ' L' + x(i) + ' ' + y(req[i]);
    area += ' L' + x(n - 1) + ' ' + (padT + ih) + ' L' + x(0) + ' ' + (padT + ih) + ' Z';
    s += '<path d="' + area + '" fill="url(#gArea)"/>';

    /* 折线 */
    var line = 'M' + x(0) + ' ' + y(req[0]);
    for (var j = 1; j < n; j++) line += ' L' + x(j) + ' ' + y(req[j]);
    s += '<path d="' + line + '" fill="none" stroke="url(#gLine)" stroke-width="1.8" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>';

    /* 异常柱 */
    var bw = Math.max(1.5, iw / n * 0.55);
    for (var k = 0; k < n; k++) {
      if (!bad[k]) continue;
      var bh = Math.max(2, (bad[k] / maxAxis) * ih);
      s += '<rect x="' + (x(k) - bw / 2) + '" y="' + (padT + ih - bh) + '" width="' + bw +
        '" height="' + bh + '" rx="1" fill="#f87171" fill-opacity=".85"/>';
    }

    /* 峰值点 */
    var peakIdx = req.indexOf(Math.max.apply(null, req));
    if (peakIdx >= 0) {
      s += '<circle cx="' + x(peakIdx) + '" cy="' + y(req[peakIdx]) + '" r="3" fill="#22d3ee"/>';
    }

    /* X 轴标签（每 10 分钟） */
    for (var t = 0; t < n; t += 10) {
      s += '<text x="' + x(t) + '" y="' + (H - 5) + '" text-anchor="middle" font-size="9" fill="currentColor" fill-opacity=".4">' + esc(labels[t] || '') + '</text>';
    }

    s += '</svg>';
    box.innerHTML = s;
  }

  /* ---------- 状态码环图 ---------- */
  function renderDonut(dist) {
    var order = [
      ['2xx', '#34d399', 'OK'],
      ['3xx', '#38bdf8', 'Redirect'],
      ['4xx', '#fbbf24', 'Client'],
      ['5xx', '#f87171', 'Server']
    ];
    var total = 0;
    order.forEach(function (o) { total += (dist[o[0]] || 0); });

    var r = 52, cx = 70, cy = 70, C = 2 * Math.PI * r;
    var svg = '';
    var acc = 0;
    order.forEach(function (o) {
      var v = dist[o[0]] || 0;
      var len = total ? (v / total) * C : 0;
      if (len <= 0) return;
      svg += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + o[1] +
        '" stroke-width="15" stroke-dasharray="' + (len - 1.2) + ' ' + (C - len + 1.2) +
        '" stroke-dashoffset="' + (-acc) + '" transform="rotate(-90 ' + cx + ' ' + cy + ')" stroke-linecap="butt"/>';
      acc += len;
    });
    svg += '<text x="' + cx + '" y="' + (cy - 4) + '" text-anchor="middle" font-size="19" font-weight="700" fill="currentColor" class="donut-center">' + fmt(total) + '</text>';
    svg += '<text x="' + cx + '" y="' + (cy + 12) + '" text-anchor="middle" font-size="8.5" fill="currentColor" fill-opacity=".5">REQ</text>';
    $('#donut').innerHTML = svg;

    var lg = '';
    order.forEach(function (o) {
      var v = dist[o[0]] || 0;
      lg += '<li><span><i style="background:' + o[1] + '"></i>' + o[0] + '</span>' +
        '<span><b>' + fmt(v) + '</b><span class="pct">' + (total ? (v / total * 100).toFixed(1) : '0.0') + '%</span></span></li>';
    });
    $('#status-legend').innerHTML = lg;
  }

  /* ---------- 来源 treemap ---------- */
  function layoutCells(items, x, y, w, h, out) {
    if (!items.length) return;
    if (items.length === 1) { out.push({ item: items[0], x: x, y: y, w: w, h: h }); return; }
    var total = items.reduce(function (s, i) { return s + i.value; }, 0) || 1;
    var acc = 0, split = 1;
    for (var i = 0; i < items.length - 1; i++) {
      acc += items[i].value;
      if (acc >= total / 2) { split = i + 1; break; }
    }
    var a = items.slice(0, split), b = items.slice(split);
    var av = a.reduce(function (s, i) { return s + i.value; }, 0) / total;
    if (w >= h) {
      layoutCells(a, x, y, w * av, h, out);
      layoutCells(b, x + w * av, y, w * (1 - av), h, out);
    } else {
      layoutCells(a, x, y, w, h * av, out);
      layoutCells(b, x, y + h * av, w, h * (1 - av), out);
    }
  }

  function renderGeo(geo, kpi) {
    var box = $('#geo-map');
    var W = box.clientWidth, H = box.clientHeight;
    if (W < 20 || H < 20) return;
    var list = (geo.top || []).filter(function (g) { return g.count > 0; });
    if (geo.unknown > 0) {
      list = list.concat([{ name: L.unknown || 'Unknown', count: geo.unknown, share: null, unknown: true }]);
    }
    list.sort(function (a, b) { return b.count - a.count; });
    if (!list.length) {
      box.innerHTML = '<div class="hint" style="padding:1rem">' + esc(L.noData) + '</div>';
      return;
    }
    var total = list.reduce(function (s, g) { return s + g.count; }, 0) || 1;
    var cells = [];
    layoutCells(list.map(function (g) { return { value: g.count, g: g }; }), 0, 0, W, H, cells);

    var html = '';
    var isLight = document.body.classList.contains('light');
    cells.forEach(function (c, idx) {
      var g = c.item.g;
      var share = g.share != null ? g.share : (g.count / total * 100);
      var hue = g.unknown ? 220 : (188 + idx * 16) % 360;
      var sat = g.unknown ? 12 : (isLight ? 64 : 72);
      // 浅色主题下压深底色，保证白字对比度
      var lig = g.unknown ? 42 : (isLight ? 40 - (idx % 3) * 3 : 56 - (idx % 3) * 5);
      var big = (c.w > W * 0.28 && c.h > H * 0.35) ? ' big' : '';
      var showText = c.w > 46 && c.h > 26;
      html += '<div class="tm-cell' + big + '" style="left:' + c.x + 'px;top:' + c.y +
        'px;width:' + Math.max(0, c.w - 2) + 'px;height:' + Math.max(0, c.h - 2) +
        'px;background:hsl(' + hue + ' ' + sat + '% ' + lig + '% / .88)">' +
        (showText ? '<span>' + esc(g.name) + '</span><em>' + share.toFixed(1) + '% · ' + fmt(g.count) + '</em>' : '') +
        '</div>';
    });
    box.innerHTML = html;
    $('#geo-hint').textContent = (geo.top || []).length + ' ' + (L.regions || 'regions');
  }

  /* ---------- 排行列表 ---------- */
  function renderRank(el, rows, opt) {
    opt = opt || {};
    if (!rows || !rows.length) {
      el.innerHTML = '<li><span class="k hint">' + esc(L.noData) + '</span></li>';
      return;
    }
    var max = Math.max.apply(null, rows.map(function (r) { return r.count || 0; })) || 1;
    var html = '';
    rows.forEach(function (r, i) {
      var name = r.key;
      if (opt.mapKey) name = opt.mapKey(r) || name;
      var danger = opt.badKey && r[opt.badKey] > 0;
      var tag = '';
      if (opt.tag && r[opt.tag]) tag = '<span class="tag">' + esc(r[opt.tag]) + '</span>';
      html += '<li class="' + (danger ? 'danger' : '') + '">' +
        '<span class="bar" style="width:' + Math.max(4, (r.count / max) * 100) + '%"></span>' +
        '<span class="n">' + (i + 1) + '</span>' +
        '<span class="k" title="' + esc(r.key + (name !== r.key ? ' · ' + name : '')) + '">' + esc(name) + '</span>' + tag +
        '<span class="v">' + fmt(r.count) + '</span></li>';
    });
    el.innerHTML = html;
  }

  /* ---------- 来源渠道中文名 ---------- */
  var REF_ZH = {
    'www.bing.com': '必应', 'cn.bing.com': '必应', 'bing.com': '必应',
    'www.google.com': '谷歌', 'google.com': '谷歌', 'www.google.com.hk': '谷歌',
    'www.baidu.com': '百度', 'baidu.com': '百度', 'm.baidu.com': '百度',
    't.co': 'X (Twitter)', 'x.com': 'X (Twitter)', 'twitter.com': 'X (Twitter)',
    'www.facebook.com': 'Facebook', 'm.facebook.com': 'Facebook', 'l.facebook.com': 'Facebook',
    'github.com': 'GitHub', 'www.github.com': 'GitHub',
    'www.youtube.com': 'YouTube', 'm.youtube.com': 'YouTube', 'youtu.be': 'YouTube',
    'www.zhihu.com': '知乎', 'zhuanlan.zhihu.com': '知乎',
    'weibo.com': '微博', 'm.weibo.cn': '微博', 't.cn': '微博',
    'www.so.com': '360 搜索', 'so.com': '360 搜索',
    'www.sogou.com': '搜狗搜索', 'sogou.com': '搜狗搜索',
    'duckduckgo.com': 'DuckDuckGo', 'html.duckduckgo.com': 'DuckDuckGo',
    'yandex.ru': 'Yandex', 'yandex.com': 'Yandex', 'www.yandex.com': 'Yandex',
    'search.brave.com': 'Brave 搜索', 'www.ecosia.org': 'Ecosia',
    'www.reddit.com': 'Reddit', 'www.linkedin.com': '领英',
    'www.tiktok.com': 'TikTok', 'www.instagram.com': 'Instagram',
    'telegram.org': 'Telegram', 'web.telegram.org': 'Telegram', 't.me': 'Telegram',
    'news.ycombinator.com': 'Hacker News',
    'dh.yyzq.cf': '导航站 dh.yyzq.cf',
    'ywsj365.com': '主站 ywsj365.com', 'www.ywsj365.com': '主站 ywsj365.com',
    'duan.yyzq.cf': '短链 duan.yyzq.cf', 'dh.ywsj365.com': 'NAS 导航 dh.ywsj365.com'
  };

  function refName(key) {
    if (!key || key === '(direct)') return L.direct || '直接访问';
    var k = String(key).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    return REF_ZH[k] || key;
  }

  /* ---------- 恶意请求 ---------- */
  function renderAttack(mal, kpi) {
    $('#atk-total').textContent = fmt(mal.total);
    $('#atk-rate').textContent = pct(mal.rate);

    var types = mal.types || [];
    var tmax = Math.max.apply(null, types.map(function (t) { return t.count; }).concat([1]));
    var th = '';
    types.slice(0, 6).forEach(function (t) {
      var name = (I.type && I.type[t.key]) || t.key;
      th += '<li><div class="b-top"><span>' + esc(name) + '</span><b>' + fmt(t.count) + '</b></div>' +
        '<div class="track"><div class="fill" style="width:' + Math.max(3, t.count / tmax * 100) + '%"></div></div></li>';
    });
    $('#atk-types').innerHTML = th || '<li class="hint">' + esc(L.noData) + '</li>';

    $('#atk-ips').innerHTML = (mal.ips || []).slice(0, 6).map(function (r) {
      return '<li><span title="' + esc(r.key) + '">' + esc(r.key) + '</span><b>' + fmt(r.count) + '</b></li>';
    }).join('') || '<li class="hint">' + esc(L.noData) + '</li>';

    $('#atk-paths').innerHTML = (mal.paths || []).slice(0, 6).map(function (r) {
      return '<li><span title="' + esc(r.key) + '">' + esc(r.key) + '</span><b>' + fmt(r.count) + '</b></li>';
    }).join('') || '<li class="hint">' + esc(L.noData) + '</li>';
  }

  /* ---------- 实时请求流 ---------- */
  var lastStreamKey = '';
  function renderStream(rows) {
    rows = (rows || []).slice(0, 40);
    var key = rows.map(function (r) { return r.t + r.ip + r.path; }).join('|');
    if (key === lastStreamKey) return;
    lastStreamKey = key;
    var el = $('#stream');
    el.innerHTML = rows.map(function (r) {
      var isBad = r.status >= 400;
      var reg = r.region || r.ip;
      return '<li class="' + (isBad ? 'bad' : '') + '">' +
        '<span class="t">' + esc(r.t) + '</span>' +
        '<span class="reg" title="' + esc(r.region || '') + '">' + esc(reg) + '</span>' +
        '<span class="s ' + statusClass(r.status) + '">' + esc(r.status) + '</span>' +
        '<span class="p" title="' + esc(r.path) + '">' + esc(r.path) + '</span>' +
        '</li>';
    }).join('') || '<li><span class="hint">' + esc(L.noData) + '</span></li>';
    // 按容器可用高度裁剪，避免最后一行被切掉
    var guard = 0;
    while (el.scrollHeight > el.clientHeight + 1 && el.lastElementChild && guard++ < 60) {
      el.removeChild(el.lastElementChild);
    }
    $('#stream-hint').textContent = el.children.length ? el.children.length + ' / ' + rows.length : '';
  }

  /* ---------- 资源环 ---------- */
  function gauge(label, percent, detail) {
    var r = 17, C = 2 * Math.PI * r;
    var p = Math.max(0, Math.min(100, Number(percent) || 0));
    var color = p >= 90 ? '#f87171' : p >= 75 ? '#fbbf24' : '#34d399';
    return '<div class="gauge">' +
      '<svg viewBox="0 0 44 44">' +
      '<circle cx="22" cy="22" r="' + r + '" fill="none" stroke="currentColor" stroke-opacity=".12" stroke-width="5"/>' +
      '<circle cx="22" cy="22" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="5" stroke-linecap="round" ' +
      'stroke-dasharray="' + (C * p / 100) + ' ' + C + '"/>' +
      '</svg>' +
      '<div class="g-txt"><b style="color:' + color + '">' + p.toFixed(0) + '%</b><span>' + esc(label) + '</span></div>' +
      '</div>';
  }

  function renderRes(res) {
    var mem = res.memory || {}, disk = res.disk || {}, swap = res.swap || {};
    var cpu = typeof res.cpu === 'number' ? res.cpu : 0;
    var h = '';
    h += gauge('CPU', cpu);
    h += gauge('MEM', mem.percent || 0);
    h += gauge('DISK', disk.percent || 0);
    h += gauge(swap.enabled === false ? 'SWAP -' : 'SWAP', swap.enabled === false ? 0 : (swap.percent || 0));
    $('#res-gauges').innerHTML = h;
  }

  /* ---------- 证书 ---------- */
  function renderCerts(certs) {
    var h = (certs || []).slice(0, 8).map(function (c) {
      var d = c.days;
      var cls = d <= 7 ? 'bad' : d <= 30 ? 'warn' : 'ok';
      var label = d < 0 ? (L.certExpired || 'expired') : (L.certDays || '{n} d').replace('{n}', d);
      return '<span class="cert-chip ' + cls + '" title="' + esc(c.domain) + '"><b>' + esc(label) + '</b>' + esc(shortDomain(c.domain)) + '</span>';
    }).join('');
    $('#cert-chips').innerHTML = h || '<span class="hint">' + esc(L.noData) + '</span>';
  }
  function shortDomain(d) {
    d = d || '';
    return d.length > 22 ? d.slice(0, 20) + '…' : d;
  }

  /* ---------- 主渲染 ---------- */
  function render(d) {
    var kpi = d.kpi || {}, trend = d.trend || {}, sites = d.sites || {};
    /* 顶栏 */
    var ng = d.nginx || {};
    var dot = $('#w-nginx').querySelector('.dot');
    dot.className = 'dot ' + (ng.running ? 'on' : 'off');
    $('#w-nginx').querySelector('b').textContent = ng.running ? (L.running || 'Running') : (L.stopped || 'Stopped');

    /* KPI */
    $('#k-req').textContent = fmt(kpi.requests);
    $('#k-req-sub').textContent = kpi.span_min + ' min · ' + (sites.total || 0) + ' sites';
    $('#k-qps').textContent = (Number(kpi.qps) || 0).toFixed(2);
    $('#k-qps-sub').textContent = 'peak ' + fmt(trend.peak) + '/min';
    $('#k-bad').textContent = fmt(kpi.bad);
    $('#k-bad-sub').textContent = pct(kpi.bad_rate) + ' · 4xx/5xx/scan';
    $('#k-geo').textContent = fmt(kpi.countries);
    $('#k-geo-sub').textContent = (L.known || 'resolved') + ' ' + pct(kpi.geo_known);
    $('#k-ips').textContent = fmt(kpi.unique_ips);
    var topIp = (d.top_ips || [])[0];
    $('#k-ips-sub').textContent = topIp ? topIp.key + ' × ' + topIp.count : '—';

    renderTrend(trend);
    renderDonut(d.status_dist || {});
    renderGeo(d.geo || {}, kpi);
    renderRank($('#ref-list'), d.referers, {
      mapKey: function (r) { return refName(r.key); }
    });
    renderRank($('#ip-list'), d.top_ips, { badKey: 'bad', tag: 'region' });
    renderAttack(d.malicious || {}, kpi);
    renderStream(d.live || (d.malicious && d.malicious.events) || []);
    renderRes(d.resources || {});
    renderCerts(d.certs || []);

    $('#w-latency').textContent = (d.latency_ms || 0) + ' ms';
    var ts = new Date((d.ts || 0) * 1000);
    $('#w-updated').textContent = [ts.getHours(), ts.getMinutes(), ts.getSeconds()]
      .map(function (x) { return String(x).padStart(2, '0'); }).join(':');
    document.body.classList.remove('wall-offline');
  }

  /* ---------- 轮询 ---------- */
  var timer = null, fails = 0;
  function poll() {
    if (document.hidden) { timer = setTimeout(poll, 5000); return; }
    var ctrl = new AbortController();
    var to = setTimeout(function () { ctrl.abort(); }, 8000);
    fetch(apiUrl(), { signal: ctrl.signal, cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) {
        if (r.status === 401) { return { __auth: true }; }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        clearTimeout(to);
        if (d && d.__auth) {
          document.body.classList.add('wall-offline');
          document.body.setAttribute('data-msg', 'UNAUTHORIZED');
          timer = setTimeout(poll, 15000);
          return;
        }
        fails = 0;
        render(d);
        timer = setTimeout(poll, POLL_MS);
      })
      .catch(function () {
        clearTimeout(to);
        fails++;
        document.body.classList.add('wall-offline');
        timer = setTimeout(poll, Math.min(POLL_MS * Math.min(fails + 1, 4), 12000));
      });
  }

  /* ---------- 交互 ---------- */
  function initUI() {
    /* 主题 */
    var savedTheme = localStorage.getItem('wall_theme');
    if (savedTheme === 'light') document.body.classList.add('light');
    $('#btn-theme').addEventListener('click', function () {
      document.body.classList.toggle('light');
      localStorage.setItem('wall_theme', document.body.classList.contains('light') ? 'light' : 'dark');
      // 树图底色随主题变化，需重绘
      lastStreamKey = '';
      if (lastData) render(lastData);
    });

    /* 语言（写 cookie 后刷新，服务端重新渲染文案） */
    $('#btn-lang').addEventListener('click', function () {
      var next = I.lang === 'zh' ? 'en' : 'zh';
      fetch('/api/language', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: next })
      }).then(function () { location.reload(); }).catch(function () { location.reload(); });
    });

    /* 全屏 */
    $('#btn-fs').addEventListener('click', function () {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(function () { });
      } else {
        document.exitFullscreen().catch(function () { });
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'f' || e.key === 'F') { $('#btn-fs').click(); }
      if (e.key === 'r' || e.key === 'R') { location.reload(); }
    });

    /* 鼠标静止 3s 隐藏光标 */
    var hideTimer = null;
    function showCursor() {
      document.body.style.cursor = '';
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () { document.body.style.cursor = 'none'; }, 3000);
    }
    document.addEventListener('mousemove', showCursor);
    showCursor();

    /* 窗口缩放重绘趋势图 */
    var rt = null;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () {
        if (lastTrend) renderTrend(lastTrend);
        poll0();
      }, 250);
    });
  }

  /* 立即刷新一次（缩放后重排 treemap） */
  var lastData = null;
  function poll0() { if (lastData) render(lastData); }

  var _render = render;
  render = function (d) { lastData = d; _render(d); };

  /* ---------- 启动 ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    tickClock();
    setInterval(tickClock, 1000);
    initUI();
    poll();
  });
})();
