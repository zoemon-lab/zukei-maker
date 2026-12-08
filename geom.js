// ズケイメーカー：図形の計算・投影・描画（SVG / TikZ）
// 図はすべて数値から計算して置く。図に書く長さ・角度は実際の形から測って確かめる。
'use strict';
const ZK = (() => {
const PT = 72 / 2.54;               // 1cm = 28.35pt
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};
const dist = (a, b) => V.len(V.sub(a, b));
function angle3(a, v, b) {
  const u = V.sub(a, v), w = V.sub(b, v);
  const c = V.dot(u, w) / ((V.len(u) * V.len(w)) || 1);
  return deg(Math.acos(Math.max(-1, Math.min(1, c))));
}
const near = (x, y, e = 1e-6) => Math.abs(x - y) < e * Math.max(1, Math.abs(x), Math.abs(y));

// ===== 数の書き方 =====
function fmtNum(v, dec = 1) {
  if (!isFinite(v)) return '?';
  if (near(v, Math.round(v), 1e-7)) return String(Math.round(v));
  const s = v.toFixed(dec);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}
function surd(n) { // 整数 n の √ を a√b に
  n = Math.round(n);
  for (let i = Math.floor(Math.sqrt(n)); i >= 1; i--) if (n % (i * i) === 0) {
    const b = n / (i * i);
    return b === 1 ? String(i) : (i === 1 ? '' : i) + '√' + b;
  }
  return '√' + n;
}
function fmtLen(v, o = {}) {
  if (near(v, Math.round(v), 1e-7)) return String(Math.round(v));
  if (o.sqrt !== false) {
    const s = v * v;
    if (near(s, Math.round(s), 1e-7) && Math.round(s) < 100000) return surd(s);
    // a/b√c のような分数は小数にする
  }
  return fmtNum(v, o.dec ?? 1);
}
function fracStr(x, maxDen = 12) { // x を分数文字列に（無理なら null）
  for (let d = 1; d <= maxDen; d++) { const n = x * d; if (near(n, Math.round(n), 1e-7)) return d === 1 ? String(Math.round(n)) : Math.round(n) + '/' + d; }
  return null;
}
function fmtPi(coef, dec = 1) { // coef×π
  const f = fracStr(coef);
  if (f === '1') return 'π';
  if (f) return f + 'π';
  return fmtNum(coef * Math.PI, dec);
}
const fmtAng = (v, dec = 1) => fmtNum(v, dec) + '°';

// 表示用の文字から数値を読む（確認用）
function parseLabel(s) {
  if (s == null) return null;
  let t = String(s).replace(/\s/g, '').replace(/[，,]/g, '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[．]/g, '.').replace(/[−ー－]/g, '-').replace(/度$/, '°');
  let isAng = false;
  if (/°$/.test(t)) { isAng = true; t = t.slice(0, -1); }
  t = t.replace(/(cm|mm|km|m)(²|³|2|3)?$/, '');
  let m;
  if ((m = t.match(/^(\d+(?:\.\d+)?)$/))) return { v: +m[1], isAng };
  if ((m = t.match(/^(\d+(?:\.\d+)?)?√(\d+(?:\.\d+)?)$/))) return { v: (m[1] ? +m[1] : 1) * Math.sqrt(+m[2]), isAng };
  if ((m = t.match(/^(\d+)\/(\d+)$/))) return { v: m[1] / m[2], isAng };
  if ((m = t.match(/^(\d+(?:\.\d+)?)?(?:\/(\d+))?π$/))) return { v: (m[1] ? +m[1] : 1) / (m[2] ? +m[2] : 1) * Math.PI, isAng };
  return null;
}

// ===== 図のもと =====
function G(dim) { return { dim, P: {}, pm: {}, order: [], segs: [], faces: [], fills: [], angles: [], curves: [], texts: [], checks: [], circle: null }; }
function addP(g, n, p, meta) {
  g.P[n] = p.length === 2 ? [p[0], p[1], 0] : p.slice();
  if (!g.order.includes(n)) g.order.push(n);
  g.pm[n] = Object.assign({ hide: false, dot: false }, meta || {});
}
function addS(g, a, b, o) { const s = Object.assign({ a, b, key: 'S:' + a + '-' + b, show: false, style: 'auto' }, o || {}); g.segs.push(s); return s; }
function addA(g, a, v, b, o) { const x = Object.assign({ a, v, b, key: 'A:' + a + '-' + v + '-' + b, show: false, mark: 'none' }, o || {}); g.angles.push(x); return x; }
// 多角形（辺と角をまとめて）
function polyG(g, names, show = [], ang = {}) {
  const n = names.length;
  for (let i = 0; i < n; i++) addS(g, names[i], names[(i + 1) % n], { show: !!show[i] });
  for (let i = 0; i < n; i++) {
    const v = names[i], a = names[(i + n - 1) % n], b = names[(i + 1) % n];
    const o = ang[v];
    addA(g, a, v, b, { mark: o ? 'auto' : 'none', show: o === true || o === 'show' });
  }
  g.fills.push(names.slice());
}
function circlePts(c, r, t0, t1, n, plane = 'xy') {
  const pts = [];
  if (plane === 'xy') pts.arc = { c: c.slice(), r, t0, t1 };
  for (let i = 0; i <= n; i++) {
    const t = rad(t0 + (t1 - t0) * i / n);
    pts.push(plane === 'xy' ? [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t), c[2]] : [c[0] + r * Math.cos(t), c[1], c[2] + r * Math.sin(t)]);
  }
  return pts;
}
const LET = 'ABCDEFGHIJKLMNPQRSTUVWXYZ';

// 三角形（BC=a, CA=b, AB=c）
function triFromSides(a, b, c) {
  if (!(a > 0 && b > 0 && c > 0)) throw '長さは 0 より大きい数にしてください。';
  if (a + b <= c + 1e-12 || b + c <= a + 1e-12 || c + a <= b + 1e-12) throw '三角形ができません（どの2辺の和も、残りの1辺より長くなるように）。';
  const x = (c * c - b * b + a * a) / (2 * a), y = Math.sqrt(Math.max(0, c * c - x * x));
  return { A: [x, y, 0], B: [0, 0, 0], C: [a, 0, 0] };
}
function triG(T, show, ang) {
  const g = G(2);
  addP(g, 'A', T.A); addP(g, 'B', T.B); addP(g, 'C', T.C);
  addS(g, 'B', 'C', { show: !!show.a }); addS(g, 'C', 'A', { show: !!show.b }); addS(g, 'A', 'B', { show: !!show.c });
  g.fills.push(['A', 'B', 'C']);
  for (const [a, v, b] of [['B', 'A', 'C'], ['C', 'B', 'A'], ['A', 'C', 'B']]) {
    const o = ang[v]; addA(g, a, v, b, { mark: o ? 'auto' : 'none', show: o === true });
  }
  return g;
}
const need = (c, msg) => { if (!c) throw msg; };
const pos = (...xs) => need(xs.every(x => x > 0), '長さは 0 より大きい数にしてください。');

// ===== テンプレート =====
const L = { k: 'num', unit: 'len' };
const D = { k: 'num', unit: 'deg' };
const TPL = {};
function T(id, o) { TPL[id] = Object.assign({ id }, o); }

// ---- 三角形
T('tri_sss', { cat: '三角形', name: '三角形（3辺）', icon: '△', size: 5,
  params: [{ id: 'a', label: 'BC', def: 6, ...L }, { id: 'b', label: 'CA', def: 5, ...L }, { id: 'c', label: 'AB', def: 4, ...L }],
  build: p => triG(triFromSides(p.a, p.b, p.c), { a: 1, b: 1, c: 1 }, {}) });
T('tri_sas', { cat: '三角形', name: '三角形（2辺とその間の角）', icon: '△', size: 5,
  params: [{ id: 'c', label: 'AB', def: 4, ...L }, { id: 'b', label: 'AC', def: 6, ...L }, { id: 'A', label: '∠A', def: 50, ...D }],
  build: p => { pos(p.b, p.c); need(p.A > 0 && p.A < 180, '角は 0° より大きく 180° より小さく。');
    const a = Math.sqrt(p.b * p.b + p.c * p.c - 2 * p.b * p.c * Math.cos(rad(p.A)));
    const g = triG(triFromSides(a, p.b, p.c), { b: 1, c: 1 }, { A: true }); return g; } });
T('tri_asa', { cat: '三角形', name: '三角形（1辺とその両端の角）', icon: '△', size: 5,
  params: [{ id: 'a', label: 'BC', def: 6, ...L }, { id: 'B', label: '∠B', def: 50, ...D }, { id: 'C', label: '∠C', def: 60, ...D }],
  build: p => { pos(p.a); need(p.B > 0 && p.C > 0 && p.B + p.C < 180, '∠B＋∠C は 180° より小さく。');
    const A = 180 - p.B - p.C, b = p.a * Math.sin(rad(p.B)) / Math.sin(rad(A)), c = p.a * Math.sin(rad(p.C)) / Math.sin(rad(A));
    return triG(triFromSides(p.a, b, c), { a: 1 }, { B: true, C: true }); } });
T('tri_right', { cat: '三角形', name: '直角三角形', icon: '◺', size: 5,
  params: [{ id: 'a', label: 'BC（底辺）', def: 4, ...L }, { id: 'b', label: 'CA（高さ）', def: 3, ...L }, { id: 'hyp', label: '斜辺 AB も書く', k: 'check', def: false }],
  build: p => { pos(p.a, p.b); const g = G(2);
    addP(g, 'A', [p.a, p.b]); addP(g, 'B', [0, 0]); addP(g, 'C', [p.a, 0]);
    addS(g, 'B', 'C', { show: true }); addS(g, 'C', 'A', { show: true }); addS(g, 'A', 'B', { show: !!p.hyp });
    g.fills.push(['A', 'B', 'C']);
    addA(g, 'C', 'B', 'A'); addA(g, 'B', 'C', 'A', { mark: 'auto' }); addA(g, 'B', 'A', 'C');
    g.checks.push(['斜辺 AB', fmtLen(Math.hypot(p.a, p.b)) + '（三平方の定理）']);
    return g; } });
T('tri_iso', { cat: '三角形', name: '二等辺三角形', icon: '△', size: 5,
  params: [{ id: 'a', label: '底辺 BC', def: 4, ...L }, { id: 'b', label: '等しい辺 AB＝AC', def: 5, ...L }, { id: 'h', label: '高さ AH をかく', k: 'check', def: false }],
  build: p => { const g = triG(triFromSides(p.a, p.b, p.b), { a: 1, b: 1, c: 1 }, {});
    g.segs[1].tick = 1; g.segs[2].tick = 1;
    if (p.h) { addP(g, 'H', [p.a / 2, 0]); addS(g, 'A', 'H', { style: 'dashed' }); addA(g, 'A', 'H', 'C', { mark: 'auto' }); }
    return g; } });
T('tri_eq', { cat: '三角形', name: '正三角形', icon: '△', size: 4.5,
  params: [{ id: 'a', label: '1辺', def: 4, ...L }],
  build: p => { pos(p.a); const g = triG(triFromSides(p.a, p.a, p.a), { a: 1 }, {}); g.segs.forEach(s => s.tick = 1); return g; } });

// ---- 四角形・多角形
T('rect', { cat: '四角形・多角形', name: '長方形・正方形', icon: '▭', size: 5,
  params: [{ id: 'w', label: '横 BC', def: 6, ...L }, { id: 'h', label: '縦 AB', def: 4, ...L }, { id: 'diag', label: '対角線 AC をかく', k: 'check', def: false }],
  build: p => { pos(p.w, p.h); const g = G(2);
    addP(g, 'A', [0, p.h]); addP(g, 'B', [0, 0]); addP(g, 'C', [p.w, 0]); addP(g, 'D', [p.w, p.h]);
    polyG(g, ['A', 'B', 'C', 'D'], [1, 1, 0, 0], { B: 'mark' });
    if (p.diag) addS(g, 'A', 'C');
    return g; } });
T('para', { cat: '四角形・多角形', name: '平行四辺形', icon: '▱', size: 5,
  params: [{ id: 'a', label: '底辺 BC', def: 6, ...L }, { id: 'b', label: 'AB', def: 4, ...L }, { id: 'B', label: '∠B', def: 60, ...D },
    { id: 'h', label: '高さ AH をかく', k: 'check', def: false }],
  build: p => { pos(p.a, p.b); need(p.B > 0 && p.B < 180, '角は 0° より大きく 180° より小さく。'); const g = G(2);
    const A = [p.b * Math.cos(rad(p.B)), p.b * Math.sin(rad(p.B))];
    addP(g, 'A', A); addP(g, 'B', [0, 0]); addP(g, 'C', [p.a, 0]); addP(g, 'D', [A[0] + p.a, A[1]]);
    polyG(g, ['A', 'B', 'C', 'D'], [1, 1, 0, 0], { B: true });
    g.segs[1].mark = 'par1'; g.segs[3].mark = 'par1'; g.segs[0].mark = 'par2'; g.segs[2].mark = 'par2';
    if (p.h) { addP(g, 'H', [A[0], 0]); addS(g, 'A', 'H', { style: 'dashed', side: 'in' }); addA(g, 'A', 'H', 'C', { mark: 'auto' }); }
    return g; } });
T('trap', { cat: '四角形・多角形', name: '台形', icon: '⏢', size: 5,
  params: [{ id: 'a', label: '上底 AD', def: 3, ...L }, { id: 'b', label: '下底 BC', def: 7, ...L }, { id: 'h', label: '高さ', def: 4, ...L },
    { id: 's', label: 'A の横の位置（B から）', def: 1.5, k: 'num', unit: 'len', min: -50 }, { id: 'hl', label: '高さの線をかく', k: 'check', def: true }],
  build: p => { pos(p.a, p.b, p.h); const g = G(2);
    addP(g, 'A', [p.s, p.h]); addP(g, 'B', [0, 0]); addP(g, 'C', [p.b, 0]); addP(g, 'D', [p.s + p.a, p.h]);
    polyG(g, ['A', 'B', 'C', 'D'], [0, 1, 0, 1], {});
    g.segs[3].mark = 'par1'; g.segs[1].mark = 'par1';
    if (p.hl) { addP(g, 'H', [p.s, 0]); addS(g, 'A', 'H', { style: 'dashed', show: true, side: 'in' }); addA(g, 'A', 'H', 'C', { mark: 'auto' }); }
    return g; } });
T('rhombus', { cat: '四角形・多角形', name: 'ひし形', icon: '◇', size: 5,
  params: [{ id: 'p', label: '対角線 AC', def: 6, ...L }, { id: 'q', label: '対角線 BD', def: 4, ...L }, { id: 'dg', label: '対角線をかく', k: 'check', def: true }],
  build: p => { pos(p.p, p.q); const g = G(2);
    addP(g, 'A', [-p.p / 2, 0]); addP(g, 'B', [0, -p.q / 2]); addP(g, 'C', [p.p / 2, 0]); addP(g, 'D', [0, p.q / 2]);
    polyG(g, ['A', 'B', 'C', 'D'], [0, 0, 0, 0], {}); g.segs.forEach(s => s.tick = 1);
    if (p.dg) { addP(g, 'O', [0, 0]); addS(g, 'A', 'C', { show: true, at: 0.25, side: 'left' }); addS(g, 'B', 'D', { show: true, at: 0.25, side: 'left' }); addA(g, 'C', 'O', 'D', { mark: 'auto' }); }
    return g; } });
T('ngon', { cat: '四角形・多角形', name: '正多角形', icon: '⬠', size: 4.5,
  params: [{ id: 'n', label: '何角形', def: 6, k: 'int', min: 3, max: 20 }, { id: 'a', label: '1辺', def: 3, ...L }, { id: 'c', label: '中心 O と半径をかく', k: 'check', def: false }],
  build: p => { const n = Math.round(p.n); need(n >= 3 && n <= 20, '3〜20 角形まで。'); pos(p.a); const g = G(2);
    const R = p.a / (2 * Math.sin(Math.PI / n)), names = [];
    for (let i = 0; i < n; i++) { const t = -90 - 180 / n + 360 * i / n; names.push(LET[i]); addP(g, LET[i], [R * Math.cos(rad(t)), R * Math.sin(rad(t))]); }
    polyG(g, names, [1], {}); g.segs.forEach(s => s.tick = 1);
    if (p.c) { addP(g, 'O', [0, 0], { dot: true }); addS(g, 'O', 'A', { style: 'dashed' }); addS(g, 'O', 'B', { style: 'dashed' }); addA(g, 'A', 'O', 'B', { mark: 'auto' }); }
    g.checks.push(['1つの内角', fmtAng(180 * (n - 2) / n)], ['内角の和', fmtAng(180 * (n - 2))]);
    return g; } });
T('free', { cat: '四角形・多角形', name: '座標で自由な図形', icon: '✎', size: 5,
  params: [{ id: 'pts', label: '点（名前(x,y)）', k: 'text', def: 'A(0,4) B(-1,0) C(5,0) D(4,3)' },
    { id: 'closed', label: '順に結んで閉じる', k: 'check', def: true }, { id: 'grid', label: '方眼をかく', k: 'check', def: false }],
  build: p => { const g = G(2); const re = /([A-Za-z][A-Za-z0-9']*)\s*[(（]\s*(-?[\d.]+)\s*[,，、]\s*(-?[\d.]+)\s*[)）]/g; let m; const names = [];
    while ((m = re.exec(p.pts))) { names.push(m[1]); addP(g, m[1], [+m[2], +m[3]]); }
    need(names.length >= 2, '点を2つ以上、A(0,0) B(4,0) のように書いてください。');
    if (p.closed && names.length >= 3) polyG(g, names, [], {});
    else for (let i = 0; i + 1 < names.length; i++) addS(g, names[i], names[i + 1]);
    if (p.grid) gridCurves(g, names.map(n => g.P[n]));
    return g; } });
function gridCurves(g, pts) {
  const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
  const x0 = Math.floor(Math.min(...xs)) - 1, x1 = Math.ceil(Math.max(...xs)) + 1, y0 = Math.floor(Math.min(...ys)) - 1, y1 = Math.ceil(Math.max(...ys)) + 1;
  for (let x = x0; x <= x1; x++) g.curves.push({ key: 'grid', pts: [[x, y0, 0], [x, y1, 0]], style: 'grid' });
  for (let y = y0; y <= y1; y++) g.curves.push({ key: 'grid', pts: [[x0, y, 0], [x1, y, 0]], style: 'grid' });
}

// ---- 円
T('sector', { cat: '円・おうぎ形', name: '円・おうぎ形', icon: '◔', size: 4.5,
  params: [{ id: 'r', label: '半径', def: 4, ...L }, { id: 'th', label: '中心角（360で円）', def: 120, ...D }, { id: 'rot', label: '向き（回す角）', def: 30, k: 'num', unit: 'deg', min: -360 }],
  build: p => { pos(p.r); need(p.th > 0 && p.th <= 360, '中心角は 0° より大きく 360° まで。'); const g = G(2);
    addP(g, 'O', [0, 0], { dot: true }); g.circle = { c: 'O', r: p.r };
    const A = [p.r * Math.cos(rad(p.rot)), p.r * Math.sin(rad(p.rot))];
    addP(g, 'A', A);
    if (p.th >= 360) {
      g.pm.A.hide = true; addS(g, 'O', 'A', { show: true, style: 'solid' });
      const pts = circlePts([0, 0, 0], p.r, 0, 360, 240);
      g.curves.push({ key: 'C:arc', name: '円周', pts, style: 'solid', center: [0, 0, 0], label: { val: 2 * p.r * Math.PI, text: fmtPi(2 * p.r), show: false } });
      g.fills.push({ pts });
      g.checks.push(['円周', fmtPi(2 * p.r)], ['面積', fmtPi(p.r * p.r) + '（cm²）']);
    } else {
      const B = [p.r * Math.cos(rad(p.rot + p.th)), p.r * Math.sin(rad(p.rot + p.th))];
      addP(g, 'B', B);
      addS(g, 'O', 'A', { show: true }); addS(g, 'O', 'B');
      const pts = circlePts([0, 0, 0], p.r, p.rot, p.rot + p.th, Math.max(24, Math.ceil(p.th)));
      const al = 2 * p.r * p.th / 360;
      g.curves.push({ key: 'C:arc', name: '弧 AB', pts, style: 'solid', center: [0, 0, 0], label: { val: al * Math.PI, text: fmtPi(al), show: false } });
      g.fills.push({ pts: [[0, 0, 0], ...pts] });
      addA(g, 'A', 'O', 'B', { mark: 'auto', show: true, ccw: true });
      g.checks.push(['弧の長さ', fmtPi(al)], ['面積', fmtPi(p.r * p.r * p.th / 360) + '（cm²）']);
    }
    return g; } });
T('circle_pts', { cat: '円・おうぎ形', name: '円と円周上の点（円周角）', icon: '◯', size: 5,
  params: [{ id: 'r', label: '半径', def: 3, ...L },
    { id: 'pts', label: '円周上の点（名前:角度）', k: 'text', def: 'A:205, B:-25, P:110, Q:60' },
    { id: 'lines', label: '結ぶ線（例 AB, PA）', k: 'text', def: 'AB, PA, PB, QA, QB' },
    { id: 'o', label: '中心 O をかく', k: 'check', def: true }],
  help: '角度は中心から右向きを 0° として反時計回り。角の印は下の「角の印を追加」から。',
  build: p => { pos(p.r); const g = G(2); g.circle = { c: 'O', r: p.r };
    addP(g, 'O', [0, 0], { dot: !!p.o, hide: !p.o });
    const re = /([A-Za-z][A-Za-z0-9']*)\s*[:：]\s*(-?[\d.]+)/g; let m;
    while ((m = re.exec(p.pts))) addP(g, m[1], [p.r * Math.cos(rad(+m[2])), p.r * Math.sin(rad(+m[2]))]);
    g.curves.push({ key: 'C:circle', name: '円', pts: circlePts([0, 0, 0], p.r, 0, 360, 240), style: 'solid' });
    for (const tok of String(p.lines).split(/[\s,，、]+/).filter(Boolean)) {
      const pair = tok.includes('-') ? tok.split('-') : splitPair(tok, g);
      if (pair && g.P[pair[0]] && g.P[pair[1]]) addS(g, pair[0], pair[1]);
    }
    return g; } });
function splitPair(tok, g) { // "AB" や "A'B" を2つの点名に
  for (let i = 1; i < tok.length; i++) { const a = tok.slice(0, i), b = tok.slice(i); if (g.P[a] && g.P[b]) return [a, b]; }
  return null;
}

// ---- 展開図
T('net_cyl', { cat: '展開図', name: '円柱の展開図', icon: '▭', size: 6,
  params: [{ id: 'r', label: '底面の半径', def: 2, ...L }, { id: 'h', label: '高さ', def: 5, ...L }],
  build: p => { pos(p.r, p.h); const g = G(2); const W = 2 * Math.PI * p.r, x0 = W * 0.3;
    addP(g, 'A', [0, p.h], { hide: true }); addP(g, 'B', [0, 0], { hide: true }); addP(g, 'C', [W, 0], { hide: true }); addP(g, 'D', [W, p.h], { hide: true });
    polyG(g, ['A', 'B', 'C', 'D'], [0, 0, 1, 0], {});
    g.segs[1].show = true; g.segs[1].text = fmtPi(2 * p.r); g.segs[2].show = true;
    for (const [n, cy] of [['O', p.h + p.r], ["O'", -p.r]]) {
      addP(g, n, [x0, cy], { dot: true, hide: n === "O'" });
      const pts = circlePts([x0, cy, 0], p.r, 0, 360, 200);
      g.curves.push({ key: 'C:' + n, name: n === 'O' ? '上の円' : '下の円', pts, style: 'solid' }); g.fills.push({ pts });
    }
    addP(g, 'R', [x0 + p.r, p.h + p.r], { hide: true }); addS(g, 'O', 'R', { show: true, style: 'solid' });
    g.checks.push(['側面の横の長さ＝底面の円周', fmtPi(2 * p.r)], ['表面積', fmtPi(2 * p.r * p.r + 2 * p.r * p.h) + '（cm²）']);
    return g; } });
T('net_cone', { cat: '展開図', name: '円錐の展開図', icon: '◔', size: 5.5,
  params: [{ id: 'l', label: '母線の長さ', def: 6, ...L }, { id: 'r', label: '底面の半径', def: 2, ...L }],
  build: p => { pos(p.l, p.r); need(p.r < p.l, '底面の半径は母線より短くしてください。'); const g = G(2);
    const th = 360 * p.r / p.l, a0 = 270 - th / 2, a1 = 270 + th / 2;
    addP(g, 'A', [0, 0]);
    addP(g, 'P', [p.l * Math.cos(rad(a0)), p.l * Math.sin(rad(a0))], { hide: true }); addP(g, 'Q', [p.l * Math.cos(rad(a1)), p.l * Math.sin(rad(a1))], { hide: true });
    addS(g, 'A', 'P', { show: true }); addS(g, 'A', 'Q');
    const arc = circlePts([0, 0, 0], p.l, a0, a1, Math.max(36, Math.ceil(th)));
    g.curves.push({ key: 'C:arc', name: '弧', pts: arc, style: 'solid', center: [0, 0, 0], label: { val: 2 * Math.PI * p.r, text: fmtPi(2 * p.r), show: false } });
    g.fills.push({ pts: [[0, 0, 0], ...arc] });
    addA(g, 'P', 'A', 'Q', { mark: 'auto', show: false, ccw: true });
    const cy = -p.l - p.r; addP(g, 'O', [0, cy], { dot: true });
    const cp = circlePts([0, cy, 0], p.r, 0, 360, 200);
    g.curves.push({ key: 'C:base', name: '底面の円', pts: cp, style: 'solid' }); g.fills.push({ pts: cp });
    addP(g, 'R', [p.r, cy], { hide: true }); addS(g, 'O', 'R', { show: true, style: 'solid' });
    g.checks.push(['おうぎ形の中心角＝360°×半径÷母線', fmtAng(th, 2)], ['弧の長さ＝底面の円周', fmtPi(2 * p.r)], ['側面積', fmtPi(p.l * p.r) + '（cm²）']);
    return g; } });
T('net_box', { cat: '展開図', name: '直方体の展開図', icon: '✚', size: 6,
  params: [{ id: 'a', label: '横', def: 4, ...L }, { id: 'b', label: '奥行き', def: 2, ...L }, { id: 'c', label: '高さ', def: 3, ...L },
    { id: 'fold', label: '折り目を点線にする', k: 'check', def: false }],
  build: p => { pos(p.a, p.b, p.c); const g = G(2); const { a, b, c } = p;
    const rects = [[0, 0, a, c], [a, 0, a + b, c], [a + b, 0, 2 * a + b, c], [2 * a + b, 0, 2 * a + 2 * b, c], [0, c, a, c + b], [0, -b, a, 0]];
    const key = q => q[0].toFixed(6) + ',' + q[1].toFixed(6), nm = {}; let k = 0;
    const P = q => { const s = key(q); if (!nm[s]) { nm[s] = 'N' + (++k); addP(g, nm[s], q, { hide: true }); } return nm[s]; };
    const E = new Map();
    for (const [x0, y0, x1, y1] of rects) {
      const c4 = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(P);
      g.fills.push(c4);
      for (let i = 0; i < 4; i++) { const e = [c4[i], c4[(i + 1) % 4]], s = e.slice().sort().join('|'); E.set(s, (E.get(s) || { e, n: 0 })); E.get(s).n++; }
    }
    for (const { e, n } of E.values()) addS(g, e[0], e[1], { style: n > 1 && p.fold ? 'dashed' : 'solid' });
    const lab = (q1, q2) => g.segs.find(s => (key(g.P[s.a]) === key(q1) && key(g.P[s.b]) === key(q2)) || (key(g.P[s.a]) === key(q2) && key(g.P[s.b]) === key(q1)));
    const s1 = lab([0, c + b], [a, c + b]); if (s1) s1.show = true;
    const s2 = lab([0, c], [0, c + b]); if (s2) s2.show = true;
    const s3 = lab([0, 0], [0, c]); if (s3) s3.show = true;
    g.checks.push(['表面積', fmtNum(2 * (a * b + b * c + c * a)) + '（cm²）'], ['体積', fmtNum(a * b * c) + '（cm³）']);
    return g; } });

// ---- 立体（y が上、z が奥）
const VIEW_FLAT = { mode: 'oblique', alpha: 35, k: 0.55, turn: 0, tilt: 20 };
const VIEW_ROUND = { mode: 'ortho', alpha: 35, k: 0.55, turn: 0, tilt: 18 };
function solidG() { const g = G(3); g.solid = true; return g; }
function boxG(a, b, c) {
  const g = solidG();
  const P = { A: [0, c, b], B: [0, c, 0], C: [a, c, 0], D: [a, c, b], E: [0, 0, b], F: [0, 0, 0], G: [a, 0, 0], H: [a, 0, b] };
  for (const n in P) addP(g, n, P[n]);
  g.faces = [['A', 'B', 'C', 'D'], ['E', 'F', 'G', 'H'], ['B', 'C', 'G', 'F'], ['A', 'D', 'H', 'E'], ['A', 'B', 'F', 'E'], ['D', 'C', 'G', 'H']];
  for (const [x, y] of ['AB', 'BC', 'CD', 'DA', 'EF', 'FG', 'GH', 'HE', 'AE', 'BF', 'CG', 'DH']) addS(g, x, y);
  return g;
}
T('box', { cat: '立体', name: '直方体', icon: '⬛', size: 5, view: VIEW_FLAT,
  params: [{ id: 'a', label: '横', def: 5, ...L }, { id: 'b', label: '奥行き', def: 3, ...L }, { id: 'c', label: '高さ', def: 4, ...L }],
  build: p => { pos(p.a, p.b, p.c); const g = boxG(p.a, p.b, p.c);
    for (const s of g.segs) if (['F-G', 'G-H', 'D-H'].includes(s.a + '-' + s.b)) s.show = true;
    g.checks.push(['対角線 AG', fmtLen(Math.hypot(p.a, p.b, p.c))], ['体積', fmtNum(p.a * p.b * p.c) + '（cm³）'], ['表面積', fmtNum(2 * (p.a * p.b + p.b * p.c + p.c * p.a)) + '（cm²）']);
    return g; } });
T('cube', { cat: '立体', name: '立方体', icon: '⬛', size: 4.5, view: VIEW_FLAT,
  params: [{ id: 'a', label: '1辺', def: 4, ...L }],
  build: p => { pos(p.a); const g = boxG(p.a, p.a, p.a);
    for (const s of g.segs) if (s.a + '-' + s.b === 'F-G') s.show = true;
    g.checks.push(['対角線 AG', fmtLen(Math.sqrt(3) * p.a)], ['体積', fmtNum(p.a ** 3) + '（cm³）']);
    return g; } });
function prismG(base, h, top = 'ABC', bot = 'DEF') { // base: [[x,z]...]
  const g = solidG(), n = base.length;
  base.forEach((q, i) => { addP(g, top[i], [q[0], h, q[1]]); addP(g, bot[i], [q[0], 0, q[1]]); });
  const T_ = [...top].slice(0, n), B_ = [...bot].slice(0, n);
  g.faces.push(T_, B_.slice().reverse());
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; g.faces.push([T_[i], T_[j], B_[j], B_[i]]); }
  for (let i = 0; i < n; i++) addS(g, T_[i], T_[(i + 1) % n]);
  for (let i = 0; i < n; i++) addS(g, B_[i], B_[(i + 1) % n]);
  for (let i = 0; i < n; i++) addS(g, T_[i], B_[i]);
  return g;
}
function rightmostVertical(g, proj, T_, B_) {
  T_ = [...T_]; B_ = [...B_];
  let best = 0, bx = -Infinity;
  T_.forEach((n, i) => { const x = proj.p(g.P[n])[0]; if (x > bx + 1e-9) { bx = x; best = i; } });
  return g.segs.find(s => s.a === T_[best] && s.b === B_[best]);
}
T('prism3', { cat: '立体', name: '三角柱', icon: '▲', size: 5, view: VIEW_FLAT,
  params: [{ id: 'a', label: '底面 BC', def: 5, ...L }, { id: 'b', label: '底面 CA', def: 4, ...L }, { id: 'c', label: '底面 AB', def: 3, ...L }, { id: 'h', label: '高さ', def: 4, ...L }],
  build: (p, proj) => { pos(p.h); const t = triFromSides(p.a, p.b, p.c);
    const g = prismG([[t.A[0], t.A[1]], [0, 0], [p.a, 0]], p.h);
    for (const s of g.segs) if (['E-F', 'A-B', 'C-A'].includes(s.a + '-' + s.b)) s.show = true;
    const v = rightmostVertical(g, proj, 'ABC', 'DEF'); if (v) v.show = true;
    return g; } });
T('prism3r', { cat: '立体', name: '三角柱（底面が直角三角形）', icon: '▲', size: 5, view: VIEW_FLAT,
  params: [{ id: 'a', label: '底面 BC', def: 4, ...L }, { id: 'b', label: '底面 BA', def: 3, ...L }, { id: 'h', label: '高さ', def: 5, ...L }],
  build: (p, proj) => { pos(p.a, p.b, p.h);
    const g = prismG([[0, p.b], [0, 0], [p.a, 0]], p.h);
    for (const s of g.segs) if (['E-F', 'A-B'].includes(s.a + '-' + s.b)) s.show = true;
    const v = rightmostVertical(g, proj, 'ABC', 'DEF'); if (v) v.show = true;
    addA(g, 'A', 'B', 'C', { mark: 'auto' });
    g.checks.push(['体積', fmtNum(p.a * p.b / 2 * p.h) + '（cm³）'], ['斜辺 AC', fmtLen(Math.hypot(p.a, p.b))]);
    return g; } });
function ngonBase(n, a) { const R = a / (2 * Math.sin(Math.PI / n)); return Array.from({ length: n }, (_, i) => { const t = rad(-90 - 180 / n + 360 * i / n); return [R * Math.cos(t), R * Math.sin(t)]; }); }
T('prismN', { cat: '立体', name: '正多角柱', icon: '⬢', size: 5, view: VIEW_FLAT,
  params: [{ id: 'n', label: '底面が正何角形', def: 6, k: 'int', min: 3, max: 10 }, { id: 'a', label: '底面の1辺', def: 2, ...L }, { id: 'h', label: '高さ', def: 5, ...L }],
  build: (p, proj) => { const n = Math.round(p.n); need(n >= 3 && n <= 10, '3〜10 角柱まで。'); pos(p.a, p.h);
    const top = LET.slice(0, n), bot = LET.slice(n, 2 * n);
    const g = prismG(ngonBase(n, p.a), p.h, top, bot);
    const s0 = g.segs.find(s => s.a === bot[0] && s.b === bot[1]); if (s0) s0.show = true;
    const v = rightmostVertical(g, proj, top, bot); if (v) v.show = true;
    return g; } });
T('pyramid', { cat: '立体', name: '正角錐（正四角錐など）', icon: '▲', size: 5, view: VIEW_FLAT,
  params: [{ id: 'n', label: '底面が正何角形', def: 4, k: 'int', min: 3, max: 10 }, { id: 'a', label: '底面の1辺', def: 4, ...L }, { id: 'h', label: '高さ OH', def: 5, ...L },
    { id: 'hl', label: '高さの線 OH をかく', k: 'check', def: true }],
  build: p => { const n = Math.round(p.n); need(n >= 3 && n <= 10, '3〜10 角錐まで。'); pos(p.a, p.h); const g = solidG();
    const base = ngonBase(n, p.a), B_ = [...LET.slice(0, n)];
    addP(g, 'O', [0, p.h, 0]);
    base.forEach((q, i) => addP(g, B_[i], [q[0], 0, q[1]]));
    g.faces.push(B_.slice().reverse());
    for (let i = 0; i < n; i++) g.faces.push(['O', B_[i], B_[(i + 1) % n]]);
    for (let i = 0; i < n; i++) addS(g, B_[i], B_[(i + 1) % n], { show: i === 0 });
    for (let i = 0; i < n; i++) addS(g, 'O', B_[i]);
    if (p.hl) { addP(g, 'H', [0, 0, 0]); addS(g, 'O', 'H', { show: true }); addA(g, 'O', 'H', B_[1], { mark: 'auto' }); }
    const R = p.a / (2 * Math.sin(Math.PI / n));
    g.checks.push(['側辺 OA', fmtLen(Math.hypot(R, p.h))], ['体積', fmtNum(n * p.a * p.a / (4 * Math.tan(Math.PI / n)) * p.h / 3, 2) + '（cm³）']);
    return g; } });
T('tetra_corner', { cat: '立体', name: '三角錐（直方体の角を切った形）', icon: '◢', size: 4.5, view: VIEW_FLAT,
  params: [{ id: 'a', label: 'OA', def: 4, ...L }, { id: 'b', label: 'OB', def: 3, ...L }, { id: 'c', label: 'OC', def: 3, ...L }],
  help: 'OA, OB, OC がたがいに垂直な三角錐 OABC。',
  build: p => { pos(p.a, p.b, p.c); const g = solidG();
    addP(g, 'O', [0, 0, 0]); addP(g, 'A', [p.a, 0, 0]); addP(g, 'B', [0, 0, -p.b]); addP(g, 'C', [0, p.c, 0]);
    g.faces = [['O', 'B', 'A'], ['O', 'C', 'B'], ['O', 'A', 'C'], ['A', 'B', 'C']];
    addS(g, 'O', 'A', { show: true }); addS(g, 'O', 'B', { show: true }); addS(g, 'O', 'C', { show: true });
    addS(g, 'A', 'B'); addS(g, 'B', 'C'); addS(g, 'C', 'A');
    g.checks.push(['体積', fmtNum(p.a * p.b * p.c / 6, 2) + '（cm³）'], ['AB', fmtLen(Math.hypot(p.a, p.b))], ['BC', fmtLen(Math.hypot(p.b, p.c))], ['CA', fmtLen(Math.hypot(p.c, p.a))]);
    return g; } });
// 曲面の立体：縁の各点に「となりの面の法線」をつけ、どれかが手前を向けば実線
function sideTangents(proj, f) { // f(t)=0 の解（2つ）を、画面で右・左の順に
  const sols = [];
  const N = 720; let prev = f(0);
  for (let i = 1; i <= N; i++) { const t = 2 * Math.PI * i / N, v = f(t); if (prev === 0 || prev * v < 0) { let lo = 2 * Math.PI * (i - 1) / N, hi = t; for (let k = 0; k < 50; k++) { const m = (lo + hi) / 2; if (f(lo) * f(m) <= 0) hi = m; else lo = m; } sols.push((lo + hi) / 2); } prev = v; }
  return sols;
}
T('cylinder', { cat: '立体', name: '円柱', icon: '⬮', size: 4.5, view: VIEW_ROUND,
  params: [{ id: 'r', label: '底面の半径', def: 2, ...L }, { id: 'h', label: '高さ', def: 5, ...L }],
  build: (p, proj) => { pos(p.r, p.h); const g = solidG(); g.round = true; const d = proj.d, { r, h } = p;
    const ts = sideTangents(proj, t => Math.cos(t) * d[0] + Math.sin(t) * d[2]);
    const at = (t, y) => [r * Math.cos(t), y, r * Math.sin(t)];
    ts.sort((u, v) => proj.p(at(v, 0))[0] - proj.p(at(u, 0))[0]);
    const [tr, tl] = ts;
    addP(g, 'O', [0, h, 0], { dot: true }); addP(g, "O'", [0, 0, 0], { dot: true, hide: true });
    addP(g, 'P', at(tr, h), { hide: true }); addP(g, 'Q', at(tr, 0), { hide: true });
    addP(g, 'P2', at(tl, h), { hide: true }); addP(g, 'Q2', at(tl, 0), { hide: true });
    addS(g, 'O', 'P', { show: true, style: 'solid' }); addS(g, 'P', 'Q', { show: true, style: 'solid' }); addS(g, 'P2', 'Q2', { style: 'solid' });
    for (const [key, name, y, ny] of [['C:top', '上の円', h, 1], ['C:bot', '下の円', 0, -1]]) {
      const pts = [], normals = [];
      for (let i = 0; i <= 180; i++) { const t = rad(2 * i); pts.push(at(t, y)); normals.push([[0, ny, 0], [Math.cos(t), 0, Math.sin(t)]]); }
      g.curves.push({ key, name, pts, normals, style: 'auto' });
    }
    g.checks.push(['体積', fmtPi(r * r * h) + '（cm³）'], ['表面積', fmtPi(2 * r * r + 2 * r * h) + '（cm²）']);
    return g; } });
T('cone', { cat: '立体', name: '円錐', icon: '▲', size: 4.5, view: VIEW_ROUND,
  params: [{ id: 'r', label: '底面の半径', def: 3, ...L }, { id: 'h', label: '高さ', def: 4, ...L }, { id: 'hl', label: '高さの線をかく', k: 'check', def: true }],
  build: (p, proj) => { pos(p.r, p.h); const g = solidG(); g.round = true; const d = proj.d, { r, h } = p;
    const at = t => [r * Math.cos(t), 0, r * Math.sin(t)];
    const ts = sideTangents(proj, t => h * (Math.cos(t) * d[0] + Math.sin(t) * d[2]) + r * d[1]);
    addP(g, 'A', [0, h, 0]); addP(g, 'O', [0, 0, 0], { dot: true });
    let tr = 0;
    if (ts.length >= 2) {
      ts.sort((u, v) => proj.p(at(v))[0] - proj.p(at(u))[0]); tr = ts[0];
      addP(g, 'B', at(ts[0])); addP(g, 'B2', at(ts[1]), { hide: true });
      addS(g, 'A', 'B', { style: 'solid' }); addS(g, 'A', 'B2', { style: 'solid' });
    } else addP(g, 'B', at(0));
    g.pm.B.hide = true;
    if (p.hl) { addS(g, 'A', 'O', { show: true, style: 'dashed' }); addA(g, 'A', 'O', 'B', { mark: 'auto' }); }
    addS(g, 'O', 'B', { show: true, style: 'dashed', side: 'in' });
    const pts = [], normals = [];
    for (let i = 0; i <= 180; i++) { const t = rad(2 * i); pts.push(at(t)); normals.push([[0, -1, 0], V.norm([h * Math.cos(t), r, h * Math.sin(t)])]); }
    g.curves.push({ key: 'C:base', name: '底面の円', pts, normals, style: 'auto' });
    g.checks.push(['母線 AB', fmtLen(Math.hypot(r, h))], ['体積', fmtPi(r * r * h / 3) + '（cm³）'], ['展開図の中心角', fmtAng(360 * r / Math.hypot(r, h), 2)]);
    return g; } });
T('sphere', { cat: '立体', name: '球', icon: '●', size: 4, view: VIEW_ROUND,
  params: [{ id: 'r', label: '半径', def: 3, ...L }],
  build: (p, proj) => { pos(p.r); const g = solidG(); g.round = true; const { r } = p, d = V.norm(proj.d);
    addP(g, 'O', [0, 0, 0], { dot: true });
    let u = V.norm(V.cross(d, [0, 1, 0])); if (V.len(V.cross(d, [0, 1, 0])) < 1e-6) u = [1, 0, 0];
    if (proj.p(u)[0] < 0) u = V.mul(u, -1);
    const w = V.norm(V.cross(d, u));
    const sil = []; for (let i = 0; i <= 180; i++) { const t = rad(2 * i); sil.push(V.add(V.mul(u, r * Math.cos(t)), V.mul(w, r * Math.sin(t)))); }
    g.curves.push({ key: 'C:out', name: '輪郭', pts: sil, style: 'solid' });
    const eq = [], nm = []; for (let i = 0; i <= 180; i++) { const t = rad(2 * i); eq.push([r * Math.cos(t), 0, r * Math.sin(t)]); nm.push([[Math.cos(t), 0, Math.sin(t)]]); }
    g.curves.push({ key: 'C:eq', name: '赤道の円', pts: eq, normals: nm, style: 'auto' });
    addP(g, 'P', V.mul(u, r), { hide: true }); addS(g, 'O', 'P', { show: true, style: 'solid' });
    g.checks.push(['体積', fmtPi(4 * r ** 3 / 3) + '（cm³）'], ['表面積', fmtPi(4 * r * r) + '（cm²）']);
    return g; } });

// ---- 関数のグラフ
T('graph', { cat: '関数のグラフ', name: '関数のグラフ', icon: '📈', graph: true,
  params: [{ id: 'xmin', label: 'x の左はし', def: -5, k: 'num', min: -100 }, { id: 'xmax', label: 'x の右はし', def: 5, k: 'num', min: -100 },
    { id: 'ymin', label: 'y の下はし', def: -5, k: 'num', min: -100 }, { id: 'ymax', label: 'y の上はし', def: 5, k: 'num', min: -100 },
    { id: 'unit', label: '1目もりの長さ（mm）', def: 5, k: 'num', min: 1 }, { id: 'step', label: '数字をつける間かく', def: 1, k: 'num', min: 0.1 },
    { id: 'grid', label: '方眼をかく', k: 'check', def: true }, { id: 'nums', label: '目もりの数字を書く', k: 'check', def: true },
    { id: 'funcs', label: '式', k: 'funcs', def: [{ expr: 'y=2x+1', from: '', to: '', lo: 'c', ro: 'c', label: true }, { expr: 'y=-1/2x^2', from: '', to: '', lo: 'c', ro: 'c', label: true }] },
    { id: 'gpts', label: '点', k: 'gpts', def: [] }],
  build: p => graphG(p) });

// 式の読みとり（2x+1, 1/2x^2, 6/x, -(x-1)^2 など）
function parseExpr(src) {
  let s = String(src).replace(/\s/g, '').replace(/^y=/i, '').replace(/[−ー－]/g, '-').replace(/×/g, '*').replace(/÷/g, '/')
    .replace(/²/g, '^2').replace(/³/g, '^3').replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[．]/g, '.').replace(/ｘ/g, 'x');
  if (!s) throw '式が空です';
  let i = 0;
  const peek = () => s[i];
  function num() { const m = s.slice(i).match(/^\d+(\.\d+)?|^\.\d+/); if (!m) return null; i += m[0].length; return +m[0]; }
  function primary() {
    const c = peek();
    if (c === '(') { i++; const e = expr(); if (peek() !== ')') throw 'かっこが閉じていません'; i++; return e; }
    if (c === 'x' || c === 'X') { i++; return x => x; }
    if (/[\d.]/.test(c || '')) { const v = num(); return () => v; }
    if (s.startsWith('sqrt', i) || c === '√') { i += c === '√' ? 1 : 4; const a = power(); return x => Math.sqrt(a(x)); }
    if (s.startsWith('pi', i) || c === 'π') { i += c === 'π' ? 1 : 2; return () => Math.PI; }
    throw '読めない文字があります：' + (c || '（終わり）');
  }
  function power() { const b = primary(); if (peek() === '^') { i++; const neg = peek() === '-' ? (i++, true) : false; const e = power(); return x => Math.pow(b(x), neg ? -e(x) : e(x)); } return b; }
  function unary() { if (peek() === '-') { i++; const u = unary(); return x => -u(x); } if (peek() === '+') { i++; return unary(); } return power(); }
  function term() {
    let a = unary();
    for (;;) {
      const c = peek();
      if (c === '*' || c === '/') { i++; const b = unary(), A = a; a = c === '*' ? x => A(x) * b(x) : x => A(x) / b(x); }
      else if (c && /[\dx(.√π]|s|p/.test(c) && !(c === 's' && !s.startsWith('sqrt', i)) && !(c === 'p' && !s.startsWith('pi', i))) { const b = power(), A = a; a = x => A(x) * b(x); }
      else return a;
    }
  }
  function expr() { let a = term(); for (;;) { const c = peek(); if (c === '+' || c === '-') { i++; const b = term(), A = a; a = c === '+' ? x => A(x) + b(x) : x => A(x) - b(x); } else return a; } }
  const f = expr();
  if (i < s.length) throw '読めない文字があります：' + s[i];
  return f;
}
const exprLabel = e => { const s = String(e).trim().replace(/\s/g, ''); return /^y=/i.test(s) ? s : 'y=' + s; };
function graphG(p) {
  const g = G(2); g.graph = true; g.fixedK = p.unit / 10;
  const { xmin, xmax, ymin, ymax } = p;
  need(xmax > xmin && ymax > ymin, '左はし＜右はし、下はし＜上はし にしてください。');
  need((xmax - xmin) / 1 <= 400 && (ymax - ymin) <= 400, '範囲が広すぎます。');
  const ext = 0.45 / g.fixedK; // 軸の矢印ののびしろ（0.45cm）
  const ox = Math.min(Math.max(0, xmin), xmax), oy = Math.min(Math.max(0, ymin), ymax);
  if (p.grid) {
    for (let x = Math.ceil(xmin); x <= xmax + 1e-9; x++) g.curves.push({ key: 'grid', pts: [[x, ymin, 0], [x, ymax, 0]], style: 'grid' });
    for (let y = Math.ceil(ymin); y <= ymax + 1e-9; y++) g.curves.push({ key: 'grid', pts: [[xmin, y, 0], [xmax, y, 0]], style: 'grid' });
  }
  g.curves.push({ key: 'axis', pts: [[xmin - (p.grid ? 0 : ext * 0.3), oy, 0], [xmax + ext, oy, 0]], style: 'axis' });
  g.curves.push({ key: 'axis', pts: [[ox, ymin - (p.grid ? 0 : ext * 0.3), 0], [ox, ymax + ext, 0]], style: 'axis' });
  g.texts.push({ at: [xmax + ext, oy, 0], s: 'x', dir: [0.3, -1], key: 'T:x' }, { at: [ox, ymax + ext, 0], s: 'y', dir: [-1, 0.2], key: 'T:y' });
  if (ox === 0 && oy === 0) g.texts.push({ at: [0, 0, 0], s: 'O', dir: [-1, -1], key: 'T:O' });
  if (p.nums) {
    const st = p.step > 0 ? p.step : 1;
    for (let x = Math.ceil(xmin / st) * st; x <= xmax + 1e-9; x += st) if (Math.abs(x) > 1e-9) g.texts.push({ at: [x, oy, 0], s: fmtNum(x, 2).replace('-', '−'), dir: [0, -1], key: 'T:n', small: true, tick: 'x' });
    for (let y = Math.ceil(ymin / st) * st; y <= ymax + 1e-9; y += st) if (Math.abs(y) > 1e-9) g.texts.push({ at: [ox, y, 0], s: fmtNum(y, 2).replace('-', '−'), dir: [-1, 0], key: 'T:n', small: true, tick: 'y' });
  }
  const pend = [];
  (p.funcs || []).forEach((F, fi) => {
    if (!F.expr || !String(F.expr).trim()) return;
    let f; try { f = parseExpr(F.expr); } catch (e) { g.checks.push(['式' + (fi + 1), '⚠ ' + e]); return; }
    const a = F.from !== '' && F.from != null && isFinite(+F.from) ? Math.max(xmin, +F.from) : xmin;
    const b = F.to !== '' && F.to != null && isFinite(+F.to) ? Math.min(xmax, +F.to) : xmax;
    if (!(b > a)) return;
    const N = 600, runs = []; let cur = [];
    const inY = y => isFinite(y) && y >= ymin - 1e-9 && y <= ymax + 1e-9;
    let px = null, py = null;
    for (let i = 0; i <= N; i++) {
      const x = a + (b - a) * i / N, y = f(x);
      if (inY(y)) {
        if (!cur.length && px !== null && isFinite(py)) { const yb = py > ymax ? ymax : ymin, t = (yb - py) / (y - py); if (t >= 0 && t <= 1) cur.push([px + (x - px) * t, yb, 0]); }
        cur.push([x, y, 0]);
      } else {
        if (cur.length && isFinite(y) && Math.abs(y - py) < (ymax - ymin) * 5) { const yb = y > ymax ? ymax : ymin, t = (yb - py) / (y - py); cur.push([px + (x - px) * t, yb, 0]); }
        if (cur.length > 1) runs.push(cur); cur = [];
      }
      px = x; py = y;
    }
    if (cur.length > 1) runs.push(cur);
    runs.forEach(r => g.curves.push({ key: 'F:' + fi, name: exprLabel(F.expr), pts: r, style: 'fn' }));
    for (const [x, o, use] of [[a, F.lo, F.from !== '' && F.from != null], [b, F.ro, F.to !== '' && F.to != null]]) {
      if (!use) continue; const y = f(x); if (!inY(y)) continue;
      g.dots = g.dots || []; g.dots.push({ at: [x, y, 0], open: o === 'o' });
    }
    if (F.label && runs.length) pend.push({ f, F, fi, runs });
  });
  const allPts = pend.flatMap(q => q.runs.flat());
  for (const { f, F, fi, runs } of pend) {
        let at = null;
        if (F.lx !== '' && F.lx != null && isFinite(+F.lx)) { const y = f(+F.lx); if (inY(y)) at = [+F.lx, y, 0]; }
        const lab = exprLabel(F.expr), bx = textBox(lab, 9), bw = bx.w / g.fixedK / 2, bh = bx.h / g.fixedK / 2;
        const nrm = x => { const h = 1e-4 * (xmax - xmin), sl = (f(x + h) - f(x - h)) / (2 * h); return n2([-sl, 1]); };
        let best = -Infinity, dir = [0, 1];
        const cands = at ? [at] : runs.flatMap(r => r.filter((_, i) => i % 6 === 0 && i > r.length * 0.2));
        for (const q of cands) for (const sg of [1, -1]) {
          const n = nrm(q[0]).map(v => v * sg), off = (0.08 / g.fixedK) + (Math.abs(n[0]) * bw + Math.abs(n[1]) * bh);
          const cx = q[0] + n[0] * off, cy = q[1] + n[1] * off;
          // 箱と軸・枠・ほかの曲線とのすきま（単位）
          const gx = Math.abs(cx - ox) - bw, gy = Math.abs(cy - oy) - bh;
          const ge = Math.min(xmax - (cx + bw), (cx - bw) - xmin, ymax - (cy + bh), (cy - bh) - ymin);
          let sc_ = Math.min(gx, gy, ge * 2);
          if (allPts.some(r => Math.abs(r[0] - cx) < bw + 0.05 / g.fixedK && Math.abs(r[1] - cy) < bh + 0.05 / g.fixedK)) sc_ -= 100;
          if (at) sc_ = (n[0] * (q[0] - ox) + n[1] * (q[1] - oy));
          if (sc_ > best) { best = sc_; dir = n; if (!at) var at2 = q; }
        }
        if (!at) at = at2;
        g.texts.push({ at, s: exprLabel(F.expr), dir, key: 'F:' + fi });
  }
  (p.gpts || []).forEach((q, qi) => {
    let x = +q.x, y;
    if (q.f !== '' && q.f != null && q.f !== '-') { try { y = parseExpr(p.funcs[+q.f].expr)(x); } catch (e) { return; } } else y = +q.y;
    if (!isFinite(x) || !isFinite(y)) return;
    if (x < xmin - 1e-9 || x > xmax + 1e-9 || y < ymin - 1e-9 || y > ymax + 1e-9) { g.checks.push(['点 ' + (q.name || ''), '(' + fmtNum(x, 2) + ', ' + fmtNum(y, 2) + ') はグラフの範囲の外なので、かいていません']); return; }
    const n = q.name || ''; const nm = 'G' + qi;
    addP(g, nm, [x, y], { dot: true, hide: !n, label: n + (q.coord ? '(' + fmtNum(x, 2) + ', ' + fmtNum(y, 2) + ')' : '') });
    if (q.guide) {
      if (Math.abs(y - oy) > 1e-9) { addP(g, nm + 'x', [x, oy], { hide: true }); addS(g, nm, nm + 'x', { style: 'guide' }); }
      if (Math.abs(x - ox) > 1e-9) { addP(g, nm + 'y', [ox, y], { hide: true }); addS(g, nm, nm + 'y', { style: 'guide' }); }
    }
  });
  return g;
}
function intersections(fa, fb, xmin, xmax) {
  const f = parseExpr(fa), h = parseExpr(fb), out = [], N = 2000;
  const d = x => f(x) - h(x); let px = xmin, pv = d(px);
  for (let i = 1; i <= N; i++) {
    const x = xmin + (xmax - xmin) * i / N, v = d(x);
    if (isFinite(pv) && isFinite(v) && (pv === 0 || pv * v < 0) && Math.abs(f(x) - f(px)) < 1e3) {
      let lo = px, hi = x; for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (d(lo) * d(m) <= 0) hi = m; else lo = m; }
      const r = Math.abs(lo) < 1e-9 ? 0 : lo; if (!out.some(o => Math.abs(o - r) < 1e-6)) out.push(r);
    }
    px = x; pv = v;
  }
  return out.map(x => { const xr = near(x, Math.round(x * 1e6) / 1e6) ? Math.round(x * 1e6) / 1e6 : x; return [xr, f(xr)]; });
}

// ===== 投影 =====
function makeProj(g, view) {
  if (g.dim === 2) {
    const r = rad(view.rot || 0), m = view.flip ? -1 : 1;
    const e1 = [m * Math.cos(r), -Math.sin(r), 0], e2 = [m * Math.sin(r), Math.cos(r), 0];
    return { e1, e2, d: [0, 0, 1], p: q => [V.dot(e1, q), V.dot(e2, q)] };
  }
  const ps = rad(view.turn || 0), cy = Math.cos(ps), sy = Math.sin(ps);
  const Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]];
  let e1, e2;
  if (view.mode === 'ortho') {
    const b = rad(view.tilt ?? 20), cb = Math.cos(b), sb = Math.sin(b);
    const Rx = [[1, 0, 0], [0, cb, sb], [0, -sb, cb]];
    const R = Rx.map(row => [0, 1, 2].map(j => row[0] * Ry[0][j] + row[1] * Ry[1][j] + row[2] * Ry[2][j]));
    e1 = R[0]; e2 = R[1];
  } else {
    const a = rad(view.alpha ?? 35), k = view.k ?? 0.55;
    const O = [[1, 0, k * Math.cos(a)], [0, 1, k * Math.sin(a)]];
    [e1, e2] = O.map(row => [0, 1, 2].map(j => row[0] * Ry[0][j] + row[1] * Ry[1][j] + row[2] * Ry[2][j]));
  }
  const d = V.cross(e1, e2);
  return { e1, e2, d, p: q => [V.dot(e1, q), V.dot(e2, q)] };
}

// ===== 文字の大きさの見積もり（cm） =====
function textBox(s, pt) {
  let w = 0;
  for (const ch of String(s).replace(/\^(\d)/g, '$1')) w += /[　-鿿＀-￯]/.test(ch) ? 1 : /[ilj'.,:()|]/.test(ch) ? 0.32 : /[mwMW]/.test(ch) ? 0.8 : /[√π°]/.test(ch) ? 0.62 : 0.55;
  const cm = pt / PT;
  return { w: w * cm, h: cm * 0.95 };
}
const ext = (box, d) => Math.abs(d[0]) * box.w / 2 + Math.abs(d[1]) * box.h / 2;
const n2 = a => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; };
const DIRS = { u: [0, 1], d: [0, -1], l: [-1, 0], r: [1, 0], ur: [0.7071, 0.7071], ul: [-0.7071, 0.7071], dr: [0.7071, -0.7071], dl: [-0.7071, -0.7071] };

// ===== 組み立て：図のもと＋上書き＋追加 → 描く部品 =====
function resolve(g, st, opt) {
  LAB = st.lab || {};
  const ov = st.ov || {}, ex = st.extra || { pts: [], segs: [], angs: [] };
  const view = st.view || {};
  const proj = makeProj(g, view);
  const errs = [];
  // 追加の点
  for (const e of ex.pts || []) {
    try {
      const P = g.P, nm = e.name;
      if (!nm) continue;
      let q;
      if (e.kind === 'div') { need(P[e.a] && P[e.b], '点がありません'); const m = +e.m, n = +e.n; need(m >= 0 && n >= 0 && m + n > 0, '比が正しくありません'); q = V.lerp(P[e.a], P[e.b], m / (m + n)); }
      else if (e.kind === 'foot') { need(P[e.p] && P[e.a] && P[e.b], '点がありません'); const ab = V.sub(P[e.b], P[e.a]); q = V.add(P[e.a], V.mul(ab, V.dot(V.sub(P[e.p], P[e.a]), ab) / V.dot(ab, ab))); }
      else if (e.kind === 'inter') {
        need(P[e.a] && P[e.b] && P[e.c] && P[e.d], '点がありません');
        const p1 = P[e.a], u = V.sub(P[e.b], p1), p2 = P[e.c], w = V.sub(P[e.d], p2), r = V.sub(p1, p2);
        const a = V.dot(u, u), b = V.dot(u, w), c = V.dot(w, w), d = V.dot(u, r), f = V.dot(w, r), den = a * c - b * b;
        need(Math.abs(den) > 1e-12, '2つの直線が平行です');
        const s = (b * f - c * d) / den, t = (a * f - b * d) / den;
        const q1 = V.add(p1, V.mul(u, s)), q2 = V.add(p2, V.mul(w, t));
        need(dist(q1, q2) < 1e-6 * (1 + V.len(u) + V.len(w)), '2つの直線が交わりません'); q = q1;
      }
      else if (e.kind === 'circ') { need(g.circle, '円がありません'); const c = P[g.circle.c]; q = [c[0] + g.circle.r * Math.cos(rad(+e.t)), c[1] + g.circle.r * Math.sin(rad(+e.t)), 0]; }
      else if (e.kind === 'center') { need(P[e.a] && P[e.b] && P[e.c], '点がありません'); q = V.mul(V.add(V.add(P[e.a], P[e.b]), P[e.c]), 1 / 3); }
      else { q = [+e.x || 0, +e.y || 0, g.dim === 3 ? (+e.z || 0) : 0]; }
      addP(g, nm, q, { dot: !!e.dot, extra: e.id });
    } catch (err) { errs.push('点 ' + e.name + '：' + err); }
  }
  for (const e of ex.segs || []) if (g.P[e.a] && g.P[e.b] && e.a !== e.b) addS(g, e.a, e.b, { key: 'X:' + e.id, extra: e.id, show: false });
  for (const e of ex.angs || []) if (g.P[e.a] && g.P[e.v] && g.P[e.b]) addA(g, e.a, e.v, e.b, { key: 'X:' + e.id, extra: e.id, mark: 'auto', show: true });

  // 面の向き（立体）
  const faceInfo = [];
  if (g.dim === 3 && g.faces.length) {
    const all = g.order.filter(n => !g.pm[n].extra).map(n => g.P[n]);
    const cen = V.mul(all.reduce((s, q) => V.add(s, q), [0, 0, 0]), 1 / all.length);
    for (const f of g.faces) {
      const q = f.map(n => g.P[n]);
      let nrm = V.norm(V.cross(V.sub(q[1], q[0]), V.sub(q[2], q[0])));
      if (V.dot(nrm, V.sub(q[0], cen)) < 0) nrm = V.mul(nrm, -1);
      faceInfo.push({ f, q, nrm, vis: V.dot(nrm, proj.d) < -1e-9 });
    }
  }
  const size0 = (() => { const q = Object.values(g.P); let m = 0; for (const a of q) for (const b of q) m = Math.max(m, dist(a, b)); return m || 1; })();
  const onFace = (p, F) => {
    if (Math.abs(V.dot(F.nrm, V.sub(p, F.q[0]))) > 1e-7 * size0) return false;
    const n = F.q.length, e = 1e-7 * size0 * size0; let pos = 0, neg = 0;
    for (let i = 0; i < n; i++) { const a = F.q[i], b = F.q[(i + 1) % n]; const v = V.dot(V.cross(V.sub(b, a), V.sub(p, a)), F.nrm); if (v > e) pos++; else if (v < -e) neg++; }
    return !(pos && neg);
  };
  const autoStyle = (a, b) => {
    if (g.dim !== 3 || !faceInfo.length) return 'solid';
    const fs = faceInfo.filter(F => onFace(g.P[a], F) && onFace(g.P[b], F));
    if (fs.some(F => F.vis)) return 'solid';
    return 'dashed';
  };

  // 画面座標（単位のまま）→ 倍率
  const S = {}; for (const n of g.order) S[n] = proj.p(g.P[n]);
  const curves = g.curves.map(c => ({ ...c, arc: c.pts.arc, sp: c.pts.map(proj.p) }));
  // 平面の円弧を TikZ の arc / circle にするための情報（画面の角度に直す）
  const vflip = g.dim === 2 && !!view.flip, vrot = g.dim === 2 ? (view.rot || 0) : 0;
  const scrAng = t => vflip ? 180 - t + vrot : t + vrot;
  let k;
  if (g.fixedK) k = g.fixedK;
  else {
    const xs = [], ys = [];
    for (const n of g.order) { if (g.pm[n].extra) continue; xs.push(S[n][0]); ys.push(S[n][1]); }
    for (const c of curves) if (c.style !== 'grid') for (const q of c.sp) { xs.push(q[0]); ys.push(q[1]); }
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    k = (opt.size || 5) / (Math.max(w, h) || 1);
  }
  const C = n => [S[n][0] * k, S[n][1] * k];
  const cp = q => { const s = proj.p(q); return [s[0] * k, s[1] * k]; };
  const fontPt = { S: 8, M: 9, L: 10.5, XL: 12 }[opt.font || 'M'] || 9;
  const lw = +opt.lw || 0.8;
  const prims = [];
  const name = n => (ov['P:' + n] && ov['P:' + n].name != null && ov['P:' + n].name !== '') ? ov['P:' + n].name : (g.pm[n].label ?? n);

  // 全体の中心（ラベルを外へ出す向き）
  const mainNames = g.order.filter(n => !g.pm[n].extra && !(g.graph));
  const cen2 = mainNames.length ? mainNames.reduce((s, n) => [s[0] + C(n)[0] / mainNames.length, s[1] + C(n)[1] / mainNames.length], [0, 0]) : [0, 0];

  // 塗り
  if (opt.fill && g.dim === 2) for (const f of g.fills) {
    const pts = Array.isArray(f) ? f.map(C) : f.pts.map(cp);
    prims.push({ t: 'path', pts, closed: true, fill: true, stroke: false, key: 'fill' });
  }
  // 曲線
  const info = { points: [], segs: [], angles: [], curves: [], k, proj, errs };
  const seenCurve = new Set();
  for (const c of curves) {
    const o = ov[c.key] || {};
    const style = o.style && o.style !== 'auto' ? o.style : c.style;
    if (c.key && !seenCurve.has(c.key) && !['grid', 'axis'].includes(c.style)) { seenCurve.add(c.key); info.curves.push({ key: c.key, name: c.name || c.key, label: c.label, autoStyle: c.style, hasNormals: !!c.normals }); }
    if (style === 'none') continue;
    const sp = c.sp.map(q => [q[0] * k, q[1] * k]);
    if (style === 'grid') { prims.push({ t: 'path', pts: sp, w: 0.3, color: 'grid', key: 'grid' }); continue; }
    if (style === 'axis') { prims.push({ t: 'path', pts: sp, w: Math.min(lw, 0.6), arrow: true, key: 'axis' }); continue; }
    const w = style === 'fn' ? lw * 1.1 : lw;
    if (style === 'auto' && c.normals) {
      let run = [], vis = null;
      for (let i = 0; i < c.pts.length; i++) {
        const v = c.normals[i].some(n => V.dot(n, proj.d) < -1e-9);
        if (vis !== null && v !== vis) { run.push(sp[i]); prims.push({ t: 'path', pts: run, w, dash: !vis, key: c.key }); run = []; }
        vis = v; run.push(sp[i]);
      }
      if (run.length > 1) prims.push({ t: 'path', pts: run, w, dash: !vis, key: c.key });
    } else {
      const pr = { t: 'path', pts: sp, w, dash: style === 'dashed', key: c.key };
      if (c.arc && g.dim === 2) pr.arc = { c: cp(c.arc.c), r: c.arc.r * k, a0: scrAng(c.arc.t0), a1: scrAng(c.arc.t1) };
      prims.push(pr);
    }
  }
  // 線分
  const segInfo = [];
  for (const s of g.segs) {
    const o = ov[s.key] || {};
    const auto = s.style === 'auto' ? autoStyle(s.a, s.b) : s.style;
    const style = o.style && o.style !== 'auto' ? o.style : auto;
    const len = dist(g.P[s.a], g.P[s.b]);
    const defText = s.text != null ? s.text : fmtLen(len, { dec: opt.dec ?? 1 }) ;
    const unit = opt.unit || '';
    const defFull = s.text != null ? s.text + (unit ? unit : '') : defText + (unit ? unit : '');
    const show = o.show != null ? o.show : s.show;
    const text = o.text != null && o.text !== '' ? o.text : defFull;
    segInfo.push({ s, style, show, text, len });
    if (!['guide'].includes(s.style)) info.segs.push({ key: s.key, a: s.a, b: s.b, na: name(s.a), nb: name(s.b), len, autoStyle: auto, style, show, defText: defFull, text, extra: s.extra, tick: o.tick ?? s.tick ?? 0, mark: o.mark ?? s.mark ?? '', flip: !!o.flip });
    if (style === 'none') continue;
    const A = C(s.a), B = C(s.b);
    if (style === 'guide') { prims.push({ t: 'path', pts: [A, B], w: 0.5, dash: true, key: s.key }); continue; }
    prims.push({ t: 'path', pts: [A, B], w: style === 'thin' ? lw * 0.6 : lw, dash: style === 'dashed', key: s.key });
    // 等しい印・平行の印
    const tick = o.tick ?? s.tick ?? 0, mark = o.mark ?? s.mark ?? '';
    const u = n2([B[0] - A[0], B[1] - A[1]]), nv = [-u[1], u[0]], M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    for (let i = 0; i < tick; i++) {
      const off = (i - (tick - 1) / 2) * 0.07, c0 = [M[0] + u[0] * off, M[1] + u[1] * off];
      prims.push({ t: 'path', pts: [[c0[0] - nv[0] * 0.1, c0[1] - nv[1] * 0.1], [c0[0] + nv[0] * 0.1, c0[1] + nv[1] * 0.1]], w: lw * 0.8, key: s.key });
    }
    const np = mark === 'par1' ? 1 : mark === 'par2' ? 2 : 0;
    // 平行の印は、どの辺でも同じ向き（右向き、たてなら上向き）にそろえる
    const pu = (u[0] > 1e-9 || (Math.abs(u[0]) <= 1e-9 && u[1] > 0)) ? u : [-u[0], -u[1]];
    for (let i = 0; i < np; i++) {
      const u = pu, off = (i - (np - 1) / 2) * 0.1 + 0.04, tip = [M[0] + u[0] * off, M[1] + u[1] * off];
      prims.push({ t: 'path', pts: [[tip[0] - u[0] * 0.09 + nv[0] * 0.07, tip[1] - u[1] * 0.09 + nv[1] * 0.07], tip, [tip[0] - u[0] * 0.09 - nv[0] * 0.07, tip[1] - u[1] * 0.09 - nv[1] * 0.07]], w: lw * 0.8, key: s.key });
    }
  }
  // 角
  const angInfo = [];
  for (const a of g.angles) {
    const o = ov[a.key] || {};
    let val = angle3(g.P[a.a], g.P[a.v], g.P[a.b]);
    const big = !!o.big;
    let ccwSweep = null;
    if (g.dim === 2) { // 平面：ua から反時計回りにはかる（負なら時計回り）
      const pa = V.sub(g.P[a.a], g.P[a.v]), pb = V.sub(g.P[a.b], g.P[a.v]);
      let sw = (deg(Math.atan2(pb[1], pb[0]) - Math.atan2(pa[1], pa[0])) % 360 + 360) % 360;
      if (!a.ccw && sw > 180) sw -= 360;
      if (big) sw = sw > 0 ? sw - 360 : sw + 360;
      ccwSweep = sw; val = Math.abs(sw);
    }
    const rawMark = o.mark || a.mark || 'none';
    let mark = rawMark;
    const isRight = Math.abs(val - 90) < 1e-6;
    if (mark === 'auto') mark = isRight ? 'right' : 'arc';
    const show = o.show != null ? o.show : a.show;
    const defText = fmtAng(val, opt.dec ?? 1);
    const text = o.text != null && o.text !== '' ? o.text : defText;
    info.angles.push({ key: a.key, a: a.a, v: a.v, b: a.b, label: name(a.a) + name(a.v) + name(a.b), val, mark, rawMark, show, defText, text, extra: a.extra, big });
    angInfo.push({ a, val, mark, show, text, ccwSweep });
    if (mark === 'none' && !show) continue;
    const Vt = g.P[a.v], ua = V.sub(g.P[a.a], Vt), ub = V.sub(g.P[a.b], Vt);
    const la = Math.hypot(...cp(V.add(Vt, ua)).map((x, i) => x - C(a.v)[i])), lb = Math.hypot(...cp(V.add(Vt, ub)).map((x, i) => x - C(a.v)[i]));
    const rcm = Math.max(0.16, Math.min(0.42, 0.35 * Math.min(la, lb))) * (o.size || 1);
    const rw = rcm / k; // 単位での半径（投影でちぢむ向きもあるので目安）
    const e1 = V.norm(ua);
    let e2 = V.sub(ub, V.mul(e1, V.dot(ub, e1)));
    if (V.len(e2) < 1e-12) e2 = V.norm(V.cross(e1, [0, 0, 1])); else e2 = V.norm(e2);
    let t0 = 0, sweep = rad(val);
    if (ccwSweep !== null) { // 2D: ua から反時計回り（xy 平面）
      const base = Math.atan2(ua[1], ua[0]); const sw = rad(ccwSweep);
      const pt = (r, t) => [Vt[0] + r * Math.cos(base + t), Vt[1] + r * Math.sin(base + t), 0];
      if (mark === 'arc' || mark === 'arc2' || mark === 'arc3') {
        const nn = mark === 'arc3' ? 3 : mark === 'arc2' ? 2 : 1;
        for (let j = 0; j < nn; j++) { const r = rw * (1 + j * 0.2); const pts = []; for (let i = 0; i <= 48; i++) pts.push(cp(pt(r, sw * i / 48)));
          const b0 = deg(base); prims.push({ t: 'path', pts, w: lw * 0.75, key: a.key, arc: { c: C(a.v), r: r * k, a0: scrAng(b0), a1: scrAng(b0 + ccwSweep) } }); }
      } else if (mark === 'right') {
        const s = 0.22 / k; const pts = [cp(pt(s, 0)), cp(V.add(pt(s, 0), V.sub(pt(s, sw), Vt))), cp(pt(s, sw))]; prims.push({ t: 'path', pts, w: lw * 0.75, key: a.key });
      }
      if (show) { const bis = cp(pt(rw, sw / 2)); const vd = n2([bis[0] - C(a.v)[0], bis[1] - C(a.v)[1]]); pushLabel(prims, C(a.v), vd, rcm + 0.07, text, fontPt, a.key); }
      continue;
    }
    const P3 = (r, t) => V.add(Vt, V.add(V.mul(e1, r * Math.cos(t)), V.mul(e2, r * Math.sin(t))));
    if (mark === 'arc' || mark === 'arc2' || mark === 'arc3') {
      const nn = mark === 'arc3' ? 3 : mark === 'arc2' ? 2 : 1;
      for (let j = 0; j < nn; j++) { const r = rw * (1 + j * 0.2); const pts = []; for (let i = 0; i <= 48; i++) pts.push(cp(P3(r, t0 + sweep * i / 48))); prims.push({ t: 'path', pts, w: lw * 0.75, key: a.key }); }
    } else if (mark === 'right') {
      const s = 0.22 / k;
      const p1 = V.add(Vt, V.mul(e1, s)), p3 = V.add(Vt, V.mul(V.norm(ub), s)), p2 = V.add(p1, V.mul(V.norm(ub), s));
      prims.push({ t: 'path', pts: [cp(p1), cp(p2), cp(p3)], w: lw * 0.75, key: a.key });
    }
    if (show) {
      const bis = cp(P3(rw, sweep / 2)); let vd = [bis[0] - C(a.v)[0], bis[1] - C(a.v)[1]];
      vd = n2(vd);
      const dd = mark === 'right' ? Math.hypot(...[0, 1].map(i => cp(V.add(V.add(Vt, V.mul(e1, 0.22 / k)), V.mul(V.norm(ub), 0.22 / k)))[i] - C(a.v)[i])) : rcm;
      pushLabel(prims, C(a.v), vd, dd + 0.07, text, fontPt, a.key);
    }
  }
  // 長さのラベル
  for (const si of segInfo) {
    if (!si.show || si.style === 'guide') continue;
    const o = ov[si.s.key] || {};
    const A = C(si.s.a), B = C(si.s.b), t = si.s.at ?? 0.5, M = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
    const u = n2([B[0] - A[0], B[1] - A[1]]);
    let nv = [-u[1], u[0]];
    const side = si.s.side || 'out';
    if (side === 'right') nv = [u[1], -u[0]];
    else if (side !== 'left') {
      const out = [M[0] - cen2[0], M[1] - cen2[1]];
      if (Math.hypot(...out) < 1e-6 * (1 + Math.hypot(...M))) { if (nv[1] < 0 || (nv[1] === 0 && nv[0] < 0)) nv = [-nv[0], -nv[1]]; }
      else if ((nv[0] * out[0] + nv[1] * out[1] < 0) === (side === 'out')) nv = [-nv[0], -nv[1]];
    }
    if (o.flip) nv = [-nv[0], -nv[1]];
    const tk = (o.tick ?? si.s.tick ?? 0) || (o.mark ?? si.s.mark) ? 0.08 : 0;
    pushLabel(prims, M, nv, 0.08 + tk, si.text, fontPt, si.s.key);
  }
  // 曲線のラベル（弧の長さなど）
  for (const c of curves) {
    if (!c.label) continue;
    const o = ov[c.key] || {};
    const show = o.show != null ? o.show : c.label.show;
    const unit = opt.unit || '';
    const text = o.text != null && o.text !== '' ? o.text : c.label.text + unit;
    const ic = info.curves.find(x => x.key === c.key); if (ic) Object.assign(ic, { show, text, defText: c.label.text + unit, val: c.label.val });
    if (!show) continue;
    const mid = c.sp[Math.floor(c.sp.length / 2)], M = [mid[0] * k, mid[1] * k];
    const cc = c.center ? cp(c.center) : cen2;
    let d = n2([M[0] - cc[0], M[1] - cc[1]]); if (o.flip) d = [-d[0], -d[1]];
    pushLabel(prims, M, d, 0.1, text, fontPt, c.key);
  }
  // 点
  const nb = {}; for (const si of segInfo) if (si.style !== 'none' && si.style !== 'guide') { (nb[si.s.a] = nb[si.s.a] || []).push(si.s.b); (nb[si.s.b] = nb[si.s.b] || []).push(si.s.a); }
  for (const n of g.order) {
    const o = ov['P:' + n] || {}, pm = g.pm[n];
    const hide = o.hide != null ? o.hide : pm.hide;
    const dot = o.dot != null ? o.dot : pm.dot;
    if (!(g.graph && !pm.label && pm.hide)) info.points.push({ n, name: name(n), hide, dot, pos: o.pos || 'auto', extra: pm.extra, xyz: g.P[n] });
    const P = C(n);
    if (dot) prims.push({ t: 'dot', x: P[0], y: P[1], r: 0.045, key: 'P:' + n });
    if (hide) continue;
    let d;
    if (o.pos && DIRS[o.pos]) d = DIRS[o.pos];
    else {
      let s = [0, 0];
      for (const m of nb[n] || []) { const q = n2([C(m)[0] - P[0], C(m)[1] - P[1]]); s = [s[0] + q[0], s[1] + q[1]]; }
      // 曲線の上の点は、円の中心から外へ
      if (Math.hypot(...s) < 0.35) {
        if (g.circle && Math.abs(dist(g.P[n], g.P[g.circle.c]) - g.circle.r) < 1e-6 * g.circle.r) { const cc = C(g.circle.c); s = [cc[0] - P[0], cc[1] - P[1]]; }
        else if (g.graph) s = [-1, -1];
        else s = [cen2[0] - P[0], cen2[1] - P[1]];
        if (Math.hypot(...s) < 1e-9) s = [1, 1];
      }
      d = n2([-s[0], -s[1]]);
      if ((nb[n] || []).length === 2 && !g.graph) { // 2本の線のあいだが狭いときは反対側の真ん中へ
        const [m1, m2] = nb[n]; const q1 = n2([C(m1)[0] - P[0], C(m1)[1] - P[1]]), q2 = n2([C(m2)[0] - P[0], C(m2)[1] - P[1]]);
        const cr = q1[0] * q2[1] - q1[1] * q2[0], dt = q1[0] * q2[0] + q1[1] * q2[1];
        if (Math.abs(cr) < 0.05 && dt < 0) { d = n2([-q1[1], q1[0]]); const t = [cen2[0] - P[0], cen2[1] - P[1]]; if (d[0] * t[0] + d[1] * t[1] > 0) d = [-d[0], -d[1]]; }
      }
    }
    pushLabel(prims, P, d, dot ? 0.1 : 0.07, name(n), fontPt, 'P:' + n, true);
  }
  // 自由な文字
  for (const [ti, t] of g.texts.entries()) {
    const P = cp(t.at);
    if (t.tick) { // 目もりの小さな線
      const L_ = 0.06; prims.push({ t: 'path', pts: t.tick === 'x' ? [[P[0], P[1] - L_], [P[0], P[1] + L_]] : [[P[0] - L_, P[1]], [P[0] + L_, P[1]]], w: 0.5, key: 'axis' });
    }
    pushLabel(prims, P, n2(t.dir || [0, 1]), t.tick ? 0.1 : 0.08, t.s, t.small ? fontPt * 0.8 : fontPt, t.key || 'text', /^[A-Za-z]$/.test(t.s), t.key === 'T:n' ? 'T:n#' + t.s + '#' + t.tick : (t.key || 'text') + (t.key && /^F:/.test(t.key) ? '' : '#' + ti));
  }
  for (const d of g.dots || []) { const P = cp(d.at); prims.push({ t: 'dot', x: P[0], y: P[1], r: 0.055, open: d.open, key: 'dot' }); }

  // 確かめ
  const checks = [];
  for (const si of segInfo) {
    if (!si.show || si.style === 'guide' || si.style === 'none') continue;
    checks.push(checkOne('辺 ' + name(si.s.a) + name(si.s.b), si.text, si.len, false, opt));
  }
  for (const ai of angInfo) { if (!ai.show) continue; checks.push(checkOne('∠' + name(ai.a.a) + name(ai.a.v) + name(ai.a.b), ai.text, ai.val, true, opt)); }
  for (const c of info.curves) if (c.show && c.val != null) checks.push(checkOne(c.name, c.text, c.val, false, opt));
  for (const ai of angInfo) if (ai.mark === 'right' && Math.abs(ai.val - 90) > 1e-6) checks.push({ ok: false, name: '∠' + name(ai.a.a) + name(ai.a.v) + name(ai.a.b), msg: '直角の印がありますが、実際は ' + fmtAng(ai.val, 2) + ' です' });
  return { prims, info, checks, notes: g.checks, errs, k, fontPt };
}
function checkOne(nm, text, actual, isAng, opt) {
  const p = parseLabel(text);
  const act = isAng ? fmtAng(actual, 2) : fmtLen(actual, { dec: 2 });
  if (!p) return { ok: null, name: nm, msg: '「' + text + '」は文字なので確かめていません（実際は ' + act + '）' };
  const ok = Math.abs(p.v - actual) <= Math.max(0.006 * Math.abs(actual), isAng ? 0.06 : 0.006);
  return { ok, name: nm, msg: ok ? '「' + text + '」＝ 実際 ' + act : '「' + text + '」と書いていますが、図の実際は ' + act + ' です' };
}
// 文字の位置：自動の位置＋ユーザーがずらした分（cm）。lid は文字ごとの名前
let LAB = {};
function pushLabel(prims, P, d, gap, s, pt, key, isName, lid) {
  const box = textBox(s, pt), r = gap + ext(box, d);
  lid = lid || key;
  const off = LAB[lid] || [0, 0];
  prims.push({ t: 'text', x: P[0] + d[0] * r + off[0], y: P[1] + d[1] * r + off[1], s: String(s), pt, key, lid, moved: !!(off[0] || off[1]), name: !!isName, box });
}

// ===== 外わく =====
function bbox(prims, pad = 0.12) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const p of prims) {
    if (p.t === 'path') for (const q of p.pts) add(q[0], q[1]);
    else if (p.t === 'dot') { add(p.x - p.r, p.y - p.r); add(p.x + p.r, p.y + p.r); }
    else if (p.t === 'text') { add(p.x - p.box.w / 2, p.y - p.box.h / 2); add(p.x + p.box.w / 2, p.y + p.box.h / 2); }
  }
  if (!isFinite(x0)) return { x0: 0, y0: 0, x1: 1, y1: 1 };
  return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
}

// ===== SVG =====
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const SERIF = "'Times New Roman','STIX Two Text','Hiragino Mincho ProN',serif";
const SANS = "'Hiragino Sans','BIZ UDPGothic','Meiryo',sans-serif";
function svgRuns(s, isName) {
  s = String(s).replace(/\^(\d)/g, (_, d) => SUP[d]).replace(/\^\{?(-?\d+)\}?/g, (_, d) => [...d].map(c => SUP[c] || c).join(''));
  const um = s.match(/^(.*?\S)(\s*)(cm|mm|km|m)([²³]?)$/);
  let main = s, unit = '';
  if (um && !/[a-zA-Z]$/.test(um[1]) || (um && /[a-zA-Z]$/.test(um[1]) && um[2])) { main = um[1]; unit = um[2] + um[3] + um[4]; }
  const out = [];
  const push = (t, it, fam) => { if (!t) return; const l = out[out.length - 1]; if (l && l.it === it && l.fam === fam) l.t += t; else out.push({ t, it, fam }); };
  for (const ch of main) {
    if (/[A-Za-z]/.test(ch)) push(ch, true, SERIF);
    else if (/[　-鿿＀-￯]/.test(ch)) push(ch, false, SANS);
    else push(ch === '-' ? '−' : ch, false, SERIF);
  }
  if (unit) push(unit, false, SERIF);
  return out.map(r => `<tspan font-family="${esc(r.fam)}"${r.it ? ' font-style="italic"' : ''}>${esc(r.t)}</tspan>`).join('');
}
function toSVG(scene, o = {}) {
  const b = bbox(scene.prims), W = (b.x1 - b.x0), H = (b.y1 - b.y0);
  const X = x => ((x - b.x0) * PT).toFixed(2), Y = y => ((b.y1 - y) * PT).toFixed(2);
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(3)}cm" height="${H.toFixed(3)}cm" viewBox="0 0 ${(W * PT).toFixed(2)} ${(H * PT).toFixed(2)}">`);
  if (o.bg) out.push(`<rect width="100%" height="100%" fill="#fff"/>`);
  const sel = o.sel;
  for (const p of scene.prims) {
    const hl = sel && p.key === sel;
    const col = hl ? '#e0621b' : '#000';
    if (p.t === 'path') {
      const d = p.pts.map((q, i) => (i ? 'L' : 'M') + X(q[0]) + ' ' + Y(q[1])).join('') + (p.closed ? 'Z' : '');
      if (p.fill) { out.push(`<path d="${d}" fill="#e0e0e0" stroke="none"/>`); continue; }
      const c = p.color === 'grid' ? '#9a9a9a' : col;
      out.push(`<path d="${d}" fill="none" stroke="${c}" stroke-width="${p.w}" stroke-linecap="round" stroke-linejoin="round"${p.dash ? ' stroke-dasharray="3 3"' : ''}${o.hit && p.key ? ` data-k="${esc(p.key)}"` : ''}/>`);
      if (p.arrow) { // latex 風の矢じり
        const a = p.pts[p.pts.length - 2], z = p.pts[p.pts.length - 1], u = n2([z[0] - a[0], z[1] - a[1]]), nv = [-u[1], u[0]], L_ = 0.16, w = 0.055;
        const q1 = [z[0] - u[0] * L_ + nv[0] * w, z[1] - u[1] * L_ + nv[1] * w], q2 = [z[0] - u[0] * L_ - nv[0] * w, z[1] - u[1] * L_ - nv[1] * w];
        out.push(`<path d="M${X(z[0])} ${Y(z[1])}L${X(q1[0])} ${Y(q1[1])}Q${X(z[0] - u[0] * L_ * 0.7)} ${Y(z[1] - u[1] * L_ * 0.7)} ${X(q2[0])} ${Y(q2[1])}Z" fill="${col}"/>`);
      }
      if (o.hit && p.key && !['grid', 'axis', 'fill'].includes(p.key)) out.push(`<path d="${d}" fill="none" stroke="transparent" stroke-width="9" class="hit" data-k="${esc(p.key)}"/>`);
    } else if (p.t === 'dot') {
      out.push(`<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${(p.r * PT).toFixed(2)}" fill="${p.open ? '#fff' : col}" stroke="${col}" stroke-width="0.6"/>`);
    } else if (p.t === 'text') {
      out.push(`<text x="${X(p.x)}" y="${Y(p.y)}" font-size="${p.pt}" text-anchor="middle" dominant-baseline="central" fill="${col}"${o.hit && p.key ? ` class="hit lab${o.selLid === p.lid ? ' lsel' : ''}" data-k="${esc(p.key)}" data-lid="${esc(p.lid)}"` : ''}>${svgRuns(p.s, p.name)}</text>`);
    }
  }
  out.push('</svg>');
  return out.join('\n');
}

// ===== TikZ =====
function texify(s, isName) {
  s = String(s).trim();
  if (!s) return '';
  if (isName) return '$' + s.replace(/([A-Za-z])(\d+)$/, '$1_{$2}') + '$';
  let unit = '';
  const um = s.match(/^(.*?)(\s*)(cm|mm|km|m)([²³23]?)$/);
  if (um && um[1] && (/[\d°πa-zA-Z)√]$/.test(um[1])) && !(um[2] === '' && /[a-zA-Z]$/.test(um[1]))) {
    s = um[1]; unit = '\\,' + um[3] + (um[4] === '²' || um[4] === '2' ? '$^2$' : um[4] === '³' || um[4] === '3' ? '$^3$' : '');
  }
  if (/[　-鿿＀-￯]/.test(s)) return s.replace(/[\\{}$&#%_^~]/g, m => '\\' + m) + unit;
  let t = s.replace(/−|ー|－/g, '-');
  t = t.replace(/(\d+)\/(\d+)/g, '\\frac{$1}{$2}');
  t = t.replace(/√\s*(\(([^)]*)\)|\d+(?:\.\d+)?|[a-zA-Z])/g, (_, a, inner) => '\\sqrt{' + (inner ?? a) + '}');
  t = t.replace(/π/g, '\\pi ').replace(/°/g, '^\\circ').replace(/([²³])/g, m => m === '²' ? '^2' : '^3');
  t = t.replace(/\^(-?\d{2,})/g, '^{$1}').replace(/\*/g, '\\times ');
  t = t.replace(/\\pi (?=[^a-zA-Z]|$)/g, '\\pi');
  return '$' + t + '$' + unit;
}
function toTikZ(scene, o = {}) {
  const f = x => { const v = Math.round(x * 1000) / 1000; return (Object.is(v, -0) ? 0 : v).toString(); };
  const pt = q => `(${f(q[0])},${f(q[1])})`;
  const L = [];
  const sizeCmd = { 8: '\\footnotesize', 9: '\\small', 10.5: '\\normalsize', 12: '\\large' }[scene.fontPt] || '\\small';
  L.push(`% ズケイメーカーで作成${o.title ? '：' + o.title : ''}（図の中の長さ・角度は実際の形から計算）`);
  L.push(`\\begin{tikzpicture}[line cap=round,line join=round,every node/.style={font=${sizeCmd},inner sep=1pt}]`);
  for (const p of scene.prims) {
    if (p.t === 'path') {
      let path = p.pts.map(pt).join('--') + (p.closed ? '--cycle' : '');
      if (p.arc && !p.fill) {
        const A = p.arc;
        if (Math.abs(Math.abs(A.a1 - A.a0) - 360) < 1e-6) path = `${pt(A.c)} circle[radius=${f(A.r)}]`;
        else path = `${pt([A.c[0] + A.r * Math.cos(A.a0 * Math.PI / 180), A.c[1] + A.r * Math.sin(A.a0 * Math.PI / 180)])} arc[start angle=${f(A.a0)},end angle=${f(A.a1)},radius=${f(A.r)}]`;
      }
      if (p.fill) { L.push(`\\fill[black!12] ${path};`); continue; }
      const st = [`line width=${p.w}pt`];
      if (p.dash) st.push('dashed');
      if (p.color === 'grid') st.push('gray!70');
      if (p.arrow) st.push('-latex');
      L.push(`\\draw[${st.join(',')}] ${path};`);
    } else if (p.t === 'dot') {
      L.push(p.open ? `\\filldraw[fill=white,line width=0.6pt] ${pt([p.x, p.y])} circle[radius=${f(p.r)}];` : `\\fill ${pt([p.x, p.y])} circle[radius=${f(p.r)}];`);
    } else if (p.t === 'text') {
      const fs = p.pt < scene.fontPt - 0.1 ? (scene.fontPt <= 9 ? '[font=\\scriptsize]' : '[font=\\footnotesize]') : '';
      L.push(`\\node${fs} at ${pt([p.x, p.y])} {${texify(p.s.replace(/−/g, '-'), p.name)}};`);
    }
  }
  L.push('\\end{tikzpicture}');
  const body = L.join('\n');
  if (!o.standalone) return body;
  return `% LuaLaTeX でコンパイル（lualatex ファイル名.tex）\n\\documentclass[tikz,border=2mm]{standalone}\n\\usepackage{luatexja}\n\\begin{document}\n${body}\n\\end{document}\n`;
}

return { fracStr, TPL, resolve, toSVG, toTikZ, bbox, makeProj, parseExpr, intersections, fmtLen, fmtNum, fmtPi, parseLabel, texify, PT, LET };
})();
if (typeof module !== 'undefined') module.exports = ZK;
