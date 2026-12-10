/* 大屏世界地图 — 点阵底图 + 实时流量弧线 + 本机位置
 * 纯 canvas 实现，无第三方依赖；底图数据来自 world-map-data.js（离线静态）。
 * API: WallMap.init(canvasEl, labels) / WallMap.update(geo, flows)
 */
(function () {
  'use strict';

  var M = window.WORLD_MAP || { latTop: 78, latBottom: -55, dots: [] };
  var LAT_TOP = M.latTop, LAT_BOT = M.latBottom, LAT_SPAN = LAT_TOP - LAT_BOT;

  var THEME = {
    dark: {
      dot: 'rgba(104,178,236,.46)', dotHi: 'rgba(160,220,255,.62)', grid: 'rgba(90,180,255,.07)',
      flow: '56,189,248', bad: '248,113,113', srv: '250,204,21',
      text: '#e8f2ff', dim: 'rgba(158,186,214,.78)', halo: 'rgba(5,11,20,.72)', chip: 'rgba(10,20,34,.72)'
    },
    light: {
      dot: 'rgba(38,86,170,.20)', dotHi: 'rgba(28,70,150,.30)', grid: 'rgba(30,90,180,.07)',
      flow: '12,110,200', bad: '214,48,48', srv: '168,108,0',
      text: '#0c1c2e', dim: 'rgba(28,58,88,.66)', halo: 'rgba(255,255,255,.82)', chip: 'rgba(255,255,255,.78)'
    }
  };

  var F = { s: 1, ox: 0, oy: 0 };   /* 等比投影：经纬度按同一像素比例缩放，居中，避免非等比拉伸 */

  var S = {
    cv: null, ctx: null, w: 0, h: 0, dpr: 1,
    staticCv: null, px: [],
    points: [], server: null, city: '', maxRecent: 1, maxCount: 1, sumRecent: 0,
    spawns: [], ripples: [], primed: false, seen: {}, seenN: 0,
    hover: null, labels: {}, raf: 0, t0: 0
  };

  function now() { return performance.now(); }
  function th() { return document.body.classList.contains('light') ? THEME.light : THEME.dark; }
  function rgba(c, a) { return 'rgba(' + c + ',' + a + ')'; }

  /* ---------------- 投影 ---------------- */
  function computeFit() {
    F.s = Math.min(S.w / 360, S.h / LAT_SPAN);
    F.ox = (S.w - 360 * F.s) / 2;
    F.oy = (S.h - LAT_SPAN * F.s) / 2;
  }

  function proj(lat, lon) {
    return [(lon + 180) * F.s + F.ox, (LAT_TOP - lat) * F.s + F.oy];
  }

  /* ---------------- 尺寸 / 静态底图 ---------------- */
  function resize() {
    var box = S.cv.parentNode;
    var w = Math.max(20, box.clientWidth), h = Math.max(20, box.clientHeight);
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    S.w = w; S.h = h; S.dpr = dpr;
    S.cv.width = Math.round(w * dpr);
    S.cv.height = Math.round(h * dpr);
    S.cv.style.width = w + 'px';
    S.cv.style.height = h + 'px';
    S.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    computeFit();
    buildStatic();
  }

  function buildStatic() {
    var c = th();
    var cv = document.createElement('canvas');
    cv.width = Math.round(S.w * S.dpr);
    cv.height = Math.round(S.h * S.dpr);
    var g = cv.getContext('2d');
    g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);

    /* 经纬网 */
    g.strokeStyle = c.grid;
    g.lineWidth = 1;
    var lon, lat;
    for (lon = -180; lon <= 180; lon += 30) {
      var x = (lon + 180) / 360 * S.w;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, S.h); g.stroke();
    }
    for (lat = LAT_BOT; lat <= LAT_TOP; lat += 20) {
      var y = (LAT_TOP - lat) / LAT_SPAN * S.h;
      g.beginPath(); g.moveTo(0, y); g.lineTo(S.w, y); g.stroke();
    }

    /* 点阵陆地 */
    var dots = M.dots || [];
    var r = Math.max(0.55, Math.min(1.15, F.s * 0.30));
    g.fillStyle = c.dot;
    var i, u, v;
    for (i = 0; i < dots.length; i++) {
      u = dots[i][0] / 1000; v = dots[i][1] / 1000;
      g.fillRect(F.ox + u * 360 * F.s - r, F.oy + v * LAT_SPAN * F.s - r, r * 2, r * 2);
    }
    /* 高光：赤道附近略亮，制造纵深 */
    g.fillStyle = c.dotHi;
    for (i = 0; i < dots.length; i++) {
      u = dots[i][0] / 1000; v = dots[i][1] / 1000;
      if (v > 0.28 && v < 0.42 && (i % 3 === 0)) {
        g.fillRect(F.ox + u * 360 * F.s - r, F.oy + v * LAT_SPAN * F.s - r, r * 1.6, r * 1.6);
      }
    }
    S.staticCv = cv;
  }

  /* ---------------- 数据 ---------------- */
  function update(geo, flows) {
    geo = geo || {};
    var pts = geo.points || [];
    S.server = geo.server || null;
    S.city = S.server ? (S.labels.en ? (S.server.name_en || S.server.name)
      : (S.server.name || S.server.name_en)) : '';

    /* 像素聚合：屏幕上挨太近的点合并成一个气泡，避免区域堆叠成一坨 */
    var i, j, p, m, tgt, xy, mm, merged = [];
    var srvXY = (S.server && S.server.lat != null && S.w > 0) ? proj(S.server.lat, S.server.lon) : null;
    S.srvCount = 0;
    function nm(q) { return q.name || q.name_en || (q.iso ? String(q.iso).toUpperCase() : '其他'); }
    if (S.w > 0) {
      for (i = 0; i < pts.length; i++) {
        p = pts[i];
        if (p.lat == null || p.lon == null) continue;
        xy = proj(p.lat, p.lon);
        /* 与本机重合的点交给“本机”标记自己显示，避免同一处出现两个气泡两个标签 */
        if (srvXY && Math.hypot(xy[0] - srvXY[0], xy[1] - srvXY[1]) < 17) {
          S.srvCount += (p.count || 0);
          continue;
        }
        tgt = null;
        for (j = 0; j < merged.length; j++) {
          m = merged[j];
          mm = proj(m.lat, m.lon);
          if (Math.hypot(mm[0] - xy[0], mm[1] - xy[1]) < 26) { tgt = m; break; }
        }
        if (tgt) {
          tgt.count += (p.count || 0);
          tgt.recent = (tgt.recent || 0) + (p.recent || 0);
          tgt.bad = (tgt.bad || 0) + (p.bad || 0);
          tgt.kids += 1;
        } else {
          merged.push({ name: nm(p), name_en: p.name_en || p.name, iso: p.iso, lat: p.lat, lon: p.lon,
                        count: p.count || 0, recent: p.recent || 0, bad: p.bad || 0, kids: 1 });
        }
      }
    } else {
      for (i = 0; i < pts.length; i++) {
        p = pts[i];
        merged.push({ name: nm(p), name_en: p.name_en || p.name, iso: p.iso, lat: p.lat, lon: p.lon,
                      count: p.count || 0, recent: p.recent || 0, bad: p.bad || 0, kids: 1 });
      }
    }
    S.points = merged;

    var maxC = 1, maxR = 1, sumR = 0;
    for (i = 0; i < merged.length; i++) {
      p = merged[i];
      if (p.count > maxC) maxC = p.count;
      if ((p.recent || 0) > maxR) maxR = p.recent;
      sumR += (p.recent || 0);
    }
    S.maxCount = maxC;
    S.maxRecent = sumR > 0 ? maxR : maxC;
    S.sumRecent = sumR;

    if (!S.primed) {
      /* 首批数据不喷粒子，避免一次性刷屏 */
      S.primed = true;
      markSeen(flows);
      return;
    }
    var since = (geo.ts || 0) - 30;
    var n = 0;
    for (i = (flows || []).length - 1; i >= 0 && n < 6; i--) {
      var f = flows[i];
      if (!f || f.lat == null || f.lon == null) continue;
      if (since && f.t < since) continue;
      var k = f.t + '|' + f.ip;
      if (S.seen[k]) continue;
      S.seen[k] = 1; S.seenN++;
      spawn(f);
      n++;
    }
    if (S.seenN > 4000) { S.seen = {}; S.seenN = 0; markSeen(flows); }
  }

  function markSeen(flows) {
    for (var i = 0; i < (flows || []).length; i++) {
      var f = flows[i];
      if (!f) continue;
      var k = f.t + '|' + f.ip;
      if (!S.seen[k]) { S.seen[k] = 1; S.seenN++; }
    }
  }

  function spawn(f) {
    if (!S.server) return;
    var o = proj(f.lat, f.lon), d = proj(S.server.lat, S.server.lon);
    S.spawns.push({
      x0: o[0], y0: o[1], x1: d[0], y1: d[1],
      bad: !!f.bad, t: now(), dur: 1500 + Math.random() * 700
    });
    if (S.spawns.length > 40) S.spawns.shift();
  }

  /* ---------------- 贝塞尔弧 ---------------- */
  function ctrl(x0, y0, x1, y1) {
    var mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    var dx = x1 - x0, dy = y1 - y0;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var off = Math.min(Math.max(24, len * 0.22), 170);
    var nx = -dy / len, ny = dx / len;
    if (ny > 0) { nx = -nx; ny = -ny; }   /* 弧线向上拱起 */
    return [mx + nx * off, my + ny * off];
  }

  function bez(p0, p1, p2, t) {
    var mt = 1 - t;
    return [mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0],
            mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1]];
  }

  function strokeArc(ctx, p0, c, p2, color, alpha, width) {
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.quadraticCurveTo(c[0], c[1], p2[0], p2[1]);
    ctx.strokeStyle = rgba(color, alpha);
    ctx.lineWidth = width || 1;
    ctx.stroke();
  }

  /* 沿弧移动的“彗尾” */
  function comet(ctx, p0, c, p2, color, head, tail) {
    var segs = 9, i, a, b;
    for (i = 0; i < segs; i++) {
      a = head - (tail * (i / segs));
      b = head - (tail * ((i + 1) / segs));
      if (a < 0 || b < 0) continue;
      if (a > 1) { a = 1; }
      if (b > 1) { b = 1; }
      if (a <= b) continue;
      var qa = bez(p0, c, p2, a), qb = bez(p0, c, p2, b);
      ctx.beginPath();
      ctx.moveTo(qa[0], qa[1]);
      ctx.lineTo(qb[0], qb[1]);
      ctx.strokeStyle = rgba(color, 0.10 + 0.72 * Math.pow(i / segs, 1.4));
      ctx.lineWidth = 1.1 + 1.5 * (i / segs);
      ctx.stroke();
    }
  }

  /* ---------------- 绘制 ---------------- */
  function frame(t) {
    var ctx = S.ctx, c = th();
    if (!S.w) { S.raf = requestAnimationFrame(frame); return; }
    ctx.clearRect(0, 0, S.w, S.h);
    if (S.staticCv) ctx.drawImage(S.staticCv, 0, 0, S.w, S.h);

    var time = t - S.t0;
    var srv = S.server ? proj(S.server.lat, S.server.lon) : null;

    /* 点位像素坐标 + 半径 */
    var pts = S.points, list = [], i, p;
    var useRecent = S.sumRecent > 0;
    for (i = 0; i < pts.length; i++) {
      p = pts[i];
      var xy = proj(p.lat, p.lon);
      if (xy[1] < -20 || xy[1] > S.h + 20) continue;
      var w = useRecent ? (p.recent || 0) : (p.count || 0);
      var base = useRecent ? S.maxRecent : S.maxCount;
      var ratio = Math.max(0.06, w / (base || 1));
      var r = 2.2 + 10.5 * Math.sqrt(ratio);
      var badRate = p.count ? (p.bad || 0) / p.count : 0;
      list.push({ p: p, x: xy[0], y: xy[1], r: r, color: badRate > 0.55 ? c.bad : c.flow, badRate: badRate });
    }
    S.px = list;

    /* 气泡互斥：把重叠的气泡轻微推开，密集区不糊成一团（只改视觉坐标，数据不变） */
    if (list.length > 1) {
      var it, a, b2, dx2, dy2, dd2, need, ux, uy, push, A, B;
      for (it = 0; it < 6; it++) {
        for (a = 0; a < list.length; a++) {
          for (b2 = a + 1; b2 < list.length; b2++) {
            A = list[a]; B = list[b2];
            dx2 = B.x - A.x; dy2 = B.y - A.y;
            dd2 = Math.sqrt(dx2 * dx2 + dy2 * dy2) || 0.01;
            need = A.r + B.r + 3;
            if (dd2 < need) {
              push = (need - dd2) / 2;
              ux = dx2 / dd2; uy = dy2 / dd2;
              A.x -= ux * push; A.y -= uy * push;
              B.x += ux * push; B.y += uy * push;
            }
          }
        }
        /* 也不要压住本机标记 */
        if (srv) {
          for (a = 0; a < list.length; a++) {
            A = list[a];
            dx2 = A.x - srv[0]; dy2 = A.y - srv[1];
            dd2 = Math.sqrt(dx2 * dx2 + dy2 * dy2) || 0.01;
            need = A.r + 13;
            if (dd2 < need) {
              A.x += dx2 / dd2 * (need - dd2);
              A.y += dy2 / dd2 * (need - dd2);
            }
          }
        }
      }
      for (a = 0; a < list.length; a++) {
        A = list[a];
        A.x = Math.max(A.r, Math.min(S.w - A.r, A.x));
        A.y = Math.max(A.r, Math.min(S.h - A.r, A.y));
      }
    }

    /* 1. 静态弧线（TOP 点位 → 本机） */
    if (srv) {
      var arcN = Math.min(list.length, 7);
      for (i = 0; i < arcN; i++) {
        var o = list[i];
        var cp = ctrl(o.x, o.y, srv[0], srv[1]);
        strokeArc(ctx, [o.x, o.y], cp, srv, o.color, 0.13, 1);
        var ph = ((time / 2600) + i * 0.31) % 1;
        comet(ctx, [o.x, o.y], cp, srv, o.color, ph, 0.22);
      }
    }

    /* 2. 实时事件粒子（按真实请求时间放射） */
    for (i = S.spawns.length - 1; i >= 0; i--) {
      var sp = S.spawns[i];
      var prog = (now() - sp.t) / sp.dur;
      if (prog >= 1) {
        S.ripples.push({ x: sp.x1, y: sp.y1, t: now(), bad: sp.bad });
        S.spawns.splice(i, 1);
        continue;
      }
      var cp2 = ctrl(sp.x0, sp.y0, sp.x1, sp.y1);
      comet(ctx, [sp.x0, sp.y0], cp2, [sp.x1, sp.y1], sp.bad ? c.bad : c.flow, prog, 0.16);
      var q = bez([sp.x0, sp.y0], cp2, [sp.x1, sp.y1], prog);
      ctx.beginPath();
      ctx.arc(q[0], q[1], 2.1, 0, Math.PI * 2);
      ctx.fillStyle = rgba(sp.bad ? c.bad : c.flow, 0.95);
      ctx.fill();
    }

    /* 3. 到达涟漪 */
    for (i = S.ripples.length - 1; i >= 0; i--) {
      var rp = S.ripples[i];
      var pp = (now() - rp.t) / 900;
      if (pp >= 1) { S.ripples.splice(i, 1); continue; }
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, 6 + 26 * pp, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(rp.bad ? c.bad : c.srv, 0.5 * (1 - pp));
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    /* 4. 流量点 */
    for (i = 0; i < list.length; i++) {
      var o2 = list[i];
      var glow = ctx.createRadialGradient(o2.x, o2.y, 0, o2.x, o2.y, o2.r * 3.2);
      glow.addColorStop(0, rgba(o2.color, 0.55));
      glow.addColorStop(0.45, rgba(o2.color, 0.22));
      glow.addColorStop(1, rgba(o2.color, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(o2.x, o2.y, o2.r * 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(o2.x, o2.y, o2.r, 0, Math.PI * 2);
      ctx.fillStyle = rgba(o2.color, 0.92);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(o2.x - o2.r * 0.25, o2.y - o2.r * 0.25, Math.max(0.7, o2.r * 0.34), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.fill();

      /* 脉冲：只有近期有流量的点位跳动，避免整屏闪烁 */
      if ((o2.p.recent || 0) > 0 || i < 3) {
        var phase = ((time / 2000) + i * 0.19) % 1;
        ctx.beginPath();
        ctx.arc(o2.x, o2.y, o2.r + 3 + 13 * phase, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(o2.color, 0.45 * (1 - phase));
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    /* 5. 本机位置 */
    S.srvBox = null;
    if (srv) drawServer(ctx, srv, c, time);

    /* 6. 标签（置顶，带碰撞避让） */
    drawLabels(ctx, list, c);

    /* 7. 悬浮提示 */
    hoverTest();

    S.raf = requestAnimationFrame(frame);
  }

  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawServer(ctx, srv, c, time) {
    var x = srv[0], y = srv[1];
    /* 呼吸光环 */
    for (var i = 0; i < 3; i++) {
      var ph = ((time / 2600) + i / 3) % 1;
      ctx.beginPath();
      ctx.arc(x, y, 7 + 30 * ph, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(c.srv, 0.42 * (1 - ph));
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    /* 光晕 */
    var g = ctx.createRadialGradient(x, y, 0, x, y, 26);
    g.addColorStop(0, rgba(c.srv, 0.42));
    g.addColorStop(1, rgba(c.srv, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, 26, 0, Math.PI * 2); ctx.fill();

    /* 十字准星 */
    ctx.strokeStyle = rgba(c.srv, 0.85);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x - 9, y); ctx.lineTo(x - 4.4, y);
    ctx.moveTo(x + 4.4, y); ctx.lineTo(x + 9, y);
    ctx.moveTo(x, y - 9); ctx.lineTo(x, y - 4.4);
    ctx.moveTo(x, y + 4.4); ctx.lineTo(x, y + 9);
    ctx.stroke();

    /* 核心点 */
    ctx.beginPath(); ctx.arc(x, y, 4.4, 0, Math.PI * 2);
    ctx.fillStyle = rgba(c.srv, 1); ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, 1.7, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,.95)'; ctx.fill();

    /* 标签：避开气泡群，必要时拉引线 */
    var label = S.labels.server || '本机';
    var city = S.city || '';
    var near = null, nd = 1e9, k;
    var cnt = S.srvCount > 0 ? (' ' + fmt(S.srvCount)) : '';
    var text = label + (city ? ' · ' + city : '') + cnt;
    ctx.font = '700 11px system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    var tw = ctx.measureText(text).width;
    var bw = tw + 18, bh = 17;
    var cand = [[x - bw / 2, y - 34], [x + 13, y - bh - 10], [x - bw - 13, y - bh - 10],
                [x + 13, y + 12], [x - bw - 13, y + 12], [x - bw / 2, y + 20]];
    var box = null;
    for (k = 0; k < cand.length && !box; k++) {
      var bx0 = Math.max(4, Math.min(S.w - bw - 4, cand[k][0]));
      var by0 = Math.max(4, Math.min(S.h - bh - 4, cand[k][1]));
      var hit = false, j;
      for (j = 0; j < S.px.length; j++) {
        var q = S.px[j];
        if (bx0 < q.x + q.r + 5 && bx0 + bw + 5 > q.x - q.r &&
            by0 < q.y + q.r + 5 && by0 + bh + 5 > q.y - q.r) { hit = true; break; }
      }
      if (!hit) box = [bx0, by0];
    }
    if (!box) box = [Math.max(4, Math.min(S.w - bw - 4, x - bw / 2)), Math.max(4, y - 34)];
    S.srvBox = { x: box[0], y: box[1], w: bw, h: bh };
    var bx = box[0], by = box[1];
    /* 引线 */
    var ax = Math.max(bx + 4, Math.min(bx + bw - 4, x));
    if (by > y) {
      ctx.strokeStyle = rgba(c.srv, 0.55); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(clamp2(ax, bx + 6, bx + bw - 6), by);
      ctx.lineTo(x, y + 6); ctx.stroke();
    } else {
      ctx.strokeStyle = rgba(c.srv, 0.55); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(clamp2(ax, bx + 6, bx + bw - 6), by + bh);
      ctx.lineTo(x, y - 6); ctx.stroke();
    }
    rrect(ctx, bx, by, bw, bh, 4);
    ctx.fillStyle = c.chip; ctx.fill();
    ctx.strokeStyle = rgba(c.srv, 0.85); ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = rgba(c.srv, 1);
    ctx.beginPath(); ctx.arc(bx + 7, by + bh / 2, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c.text;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + 12, by + bh / 2 + 0.5);
  }

  function clamp2(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function fmt(n) {
    n = Number(n) || 0;
    if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
    if (n >= 1000) return Math.round(n / 100) / 10 + 'k';
    return String(n);
  }

  function drawLabels(ctx, list, c) {
    if (!list.length) return;
    var sorted = list.slice().sort(function (a, b) {
      return (b.p.count || 0) - (a.p.count || 0);
    }).slice(0, 7);
    var placed = [], i;
    // 先把所有气泡占位放进碰撞表，标签不能压住其它气泡
    for (i = 0; i < list.length; i++) {
      var mo = list[i];
      placed.push({ x: mo.x - mo.r - 2, y: mo.y - mo.r - 2, w: mo.r * 2 + 4, h: mo.r * 2 + 4 });
    }
    var sx = null, sy = null;
    if (S.server) {
      var sxy = proj(S.server.lat, S.server.lon);
      sx = sxy[0]; sy = sxy[1];
      placed.push({ x: sx - 6, y: sy - 6, w: 12, h: 12 });
    }
    if (S.srvBox) placed.push({ x: S.srvBox.x - 3, y: S.srvBox.y - 3, w: S.srvBox.w + 6, h: S.srvBox.h + 6 });
    ctx.font = '600 10px system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textBaseline = 'middle';
    for (i = 0; i < sorted.length; i++) {
      var o = sorted[i];
      if (sx !== null && Math.hypot(o.x - sx, o.y - sy) < 15) continue;
      var name = (S.labels.en && o.p.name_en) ? o.p.name_en : o.p.name;
      if (!name) continue;
      var txt = name + (o.p.kids > 1 ? ' +' + (o.p.kids - 1) : '') + '  ' +
                fmt(S.sumRecent > 0 ? (o.p.recent || 0) : o.p.count);
      var tw = ctx.measureText(txt).width;
      var bw = tw + 16, bh = 16;
      var cand = [[o.x + o.r + 5, o.y - bh / 2], [o.x - o.r - 5 - bw, o.y - bh / 2],
                  [o.x - bw / 2, o.y - o.r - bh - 4], [o.x - bw / 2, o.y + o.r + 4],
                  [o.x + o.r + 8, o.y - o.r - bh - 3], [o.x - o.r - 8 - bw, o.y - o.r - bh - 3],
                  [o.x + o.r + 8, o.y + o.r + 3], [o.x - o.r - 8 - bw, o.y + o.r + 3]];
      var box = null, k;
      for (k = 0; k < cand.length; k++) {
        var bx = Math.max(2, Math.min(S.w - bw - 2, cand[k][0]));
        var by = Math.max(2, Math.min(S.h - bh - 2, cand[k][1]));
        var hit = false, j;
        for (j = 0; j < placed.length; j++) {
          var q = placed[j];
          if (bx < q.x + q.w + 4 && bx + bw + 4 > q.x && by < q.y + q.h + 4 && by + bh + 4 > q.y) { hit = true; break; }
        }
        if (!hit) { box = [bx, by]; break; }
      }
      if (!box) continue;
      placed.push({ x: box[0], y: box[1], w: bw, h: bh });
      /* 标签离气泡较远时拉一条引线，避免"标签归属不明" */
      if (Math.abs(box[0] + bw / 2 - o.x) > bw / 2 + o.r + 6 || Math.abs(box[1] + bh / 2 - o.y) > o.r + bh) {
        ctx.strokeStyle = rgba(o.color, 0.32); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(box[0] + bw / 2, box[1] + bh / 2); ctx.stroke();
      }
      rrect(ctx, box[0], box[1], bw, bh, 3);
      ctx.fillStyle = c.chip; ctx.fill();
      ctx.fillStyle = rgba(o.color, 0.9);
      ctx.beginPath(); ctx.arc(box[0] + 6.5, box[1] + bh / 2, 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = c.text;
      ctx.fillText(txt, box[0] + 11, box[1] + bh / 2 + 0.5);
    }
  }

  /* ---------------- 悬浮提示 ---------------- */
  function hoverTest() {
    var best = null, bd = 1e9;
    for (var i = 0; i < S.px.length; i++) {
      var o = S.px[i];
      var d = Math.hypot(o.x - S.mx, o.y - S.my);
      var lim = Math.max(12, o.r + 5);
      if (d < lim && d < bd) { bd = d; best = o; }
    }
    var tip = S.tip;
    if (!tip) return;
    if (!best) { tip.classList.remove('on'); S.hoverKey = ''; return; }
    var key = best.p.name + best.p.lat;
    if (key !== S.hoverKey) {
      S.hoverKey = key;
      tip.innerHTML = '<b>' + esc(best.p.name) + '</b>' +
        '<span>' + fmt(best.p.count) + ' ' + (S.labels.req || 'req') + ' · ' + (best.p.share || 0) + '%</span>' +
        '<span>' + (S.labels.bad || 'bad') + ' ' + fmt(best.p.bad || 0) + '</span>';
    }
    var tw = tip.offsetWidth, thh = tip.offsetHeight;
    var x = Math.max(4, Math.min(S.w - tw - 4, best.x + 12));
    var y = Math.max(4, Math.min(S.h - thh - 4, best.y - thh - 10));
    tip.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    tip.classList.add('on');
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }

  /* ---------------- 对外 ---------------- */
  function init(cv, labels) {
    S.cv = cv;
    S.ctx = cv.getContext('2d');
    S.labels = labels || {};
    S.tip = document.getElementById('map-tip');
    S.mx = S.my = -1e4;
    resize();
    if (window.ResizeObserver) {
      new ResizeObserver(function () { resize(); }).observe(cv.parentNode);
    } else {
      window.addEventListener('resize', resize);
    }
    cv.addEventListener('mousemove', function (e) {
      var r = cv.getBoundingClientRect();
      S.mx = e.clientX - r.left; S.my = e.clientY - r.top;
    });
    cv.addEventListener('mouseleave', function () { S.mx = S.my = -1e4; });
    new MutationObserver(function () { buildStatic(); })
      .observe(document.body, { attributes: true, attributeFilter: ['class'] });
    S.t0 = now();
    S.raf = requestAnimationFrame(frame);
  }

  window.WallMap = { init: init, update: update, resize: resize };
})();
