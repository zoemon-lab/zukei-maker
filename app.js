// ズケイメーカー：画面の動き
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const LS = 'zukei-maker.v1', LS_SAVED = 'zukei-maker.saved';
const clone = o => JSON.parse(JSON.stringify(o));
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const DEF_OPT = { unit: 'cm', font: 'M', lw: 0.8, fill: false, dec: 1, zoom: 'fit' };

let S = loadState() || { tpl: 'tri_sss', per: {}, opt: { ...DEF_OPT } };
S.opt = { ...DEF_OPT, ...S.opt };
if (!ZK.TPL[S.tpl]) S.tpl = 'tri_sss';
let holdZ = false, lastZ = null, sel = null, selLid = null, drag = null, lastTap = { lid: null, t: 0 }, lastScene = null, idSeq = Date.now() % 100000;
const undoStack = [], redoStack = [];
let lastSnap = null;

function loadState() { try { return JSON.parse(localStorage.getItem(LS)); } catch (e) { return null; } }
function saveState() { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) { } }
function fresh(id) {
  const t = ZK.TPL[id], params = {};
  t.params.forEach(p => params[p.id] = clone(p.def));
  return { params, ov: {}, extra: { pts: [], segs: [], angs: [] }, view: t.view ? { ...t.view } : { rot: 0, flip: false }, size: t.size || 5 };
}
function cur() { if (!S.per[S.tpl]) S.per[S.tpl] = fresh(S.tpl); const c = S.per[S.tpl]; c.extra = c.extra || { pts: [], segs: [], angs: [] }; c.ov = c.ov || {}; return c; }
const tplDim = id => ZK.TPL[id].view ? 3 : 2;

// ---- 元に戻す
function snap() { return JSON.stringify({ tpl: S.tpl, c: S.per[S.tpl], opt: S.opt }); }
let snapTimer = null;
function pushUndo() {
  clearTimeout(snapTimer);
  snapTimer = setTimeout(() => { const s = snap(); if (s !== lastSnap) { if (lastSnap) undoStack.push(lastSnap); if (undoStack.length > 80) undoStack.shift(); redoStack.length = 0; lastSnap = s; updUndo(); } }, 350);
}
function applySnap(s) { const o = JSON.parse(s); S.tpl = o.tpl; S.per[o.tpl] = o.c; S.opt = o.opt; lastSnap = s; fullRender(); }
function undo() { clearTimeout(snapTimer); if (!undoStack.length) return; redoStack.push(snap()); applySnap(undoStack.pop()); updUndo(); }
function redo() { if (!redoStack.length) return; undoStack.push(snap()); applySnap(redoStack.pop()); updUndo(); }
function updUndo() { $('#bUndo').disabled = !undoStack.length; $('#bRedo').disabled = !redoStack.length; }

// ---- 図を作る
function build() {
  const t = ZK.TPL[S.tpl], st = cur();
  const proj = ZK.makeProj({ dim: tplDim(S.tpl) }, st.view);
  const p = {};
  for (const q of t.params) {
    let v = st.params[q.id];
    if (q.k === 'num' || q.k === 'int') { v = parseFloat(String(v).replace(/[０-９．−ー]/g, c => c === '．' ? '.' : c === '−' || c === 'ー' ? '-' : String.fromCharCode(c.charCodeAt(0) - 0xFEE0))); if (!isFinite(v)) throw '「' + q.label + '」に数を入れてください。'; }
    p[q.id] = v;
  }
  const g = t.build(p, proj);
  return ZK.resolve(g, st, { ...S.opt, size: +st.size || 5 });
}

function render(opts = {}) {
  let sc;
  try { sc = build(); $('#err').hidden = true; }
  catch (e) { $('#err').textContent = '⚠ ' + (e && e.message ? e.message : e); $('#err').hidden = false; if (!lastScene) return; if (e && e.stack) console.error(e); return; }
  lastScene = sc;
  drawFig();
  renderChecks(sc);
  if (opts.editor !== false) renderEditor(sc);
  if (!$('#tikzBox').hidden) $('#tikzOut').value = tikz();
  saveState();
  if (!opts.noUndo) pushUndo();
}
function drawFig() {
  const sc = lastScene; if (!sc) return;
  const fig = $('#fig');
  fig.innerHTML = ZK.toSVG(sc, { hit: true, sel, selLid });
  const nm = Object.keys(cur().lab || {}).length; const rb = $('#bLabReset'); if (rb) { rb.hidden = !nm; rb.textContent = '動かした文字をもとにもどす（' + nm + '）'; }
  const b = ZK.bbox(sc.prims), W = b.x1 - b.x0, H = b.y1 - b.y0;
  const svg = fig.querySelector('svg');
  let z = S.opt.zoom || 'fit';
  if (z === 'fit') { const wr = $('#figWrap'), aw = wr.clientWidth - 50, ah = Math.max(300, wr.clientHeight - 50); z = Math.max(0.5, Math.min(3, aw / (W * 37.795), ah / (H * 37.795))); if (holdZ && lastZ) z = Math.min(lastZ, z * 1.15); }
  lastZ = z;
  const px = 37.795 * z;
  svg.style.width = (W * px) + 'px'; svg.style.height = (H * px) + 'px';
  svg.removeAttribute('width'); svg.removeAttribute('height');
  $('#dims').textContent = `仕上がりの大きさ　横 ${W.toFixed(1)} cm × 縦 ${H.toFixed(1)} cm`;
  $('#zoomLbl').textContent = z === 1 ? '実寸' : '×' + (Math.round(z * 10) / 10);
}
function fullRender() {
  renderTplList(); renderParams(); renderLook(); render({ noUndo: true });
}

// ---- テンプレート一覧（小さな見本つき）
const thumbCache = {};
function thumb(id) {
  if (thumbCache[id]) return thumbCache[id];
  try {
    const t = ZK.TPL[id], p = {}; t.params.forEach(q => p[q.id] = q.def);
    const view = t.view ? { ...t.view } : { rot: 0 };
    const g = t.build(p, ZK.makeProj({ dim: tplDim(id) }, view));
    const ov = {}; g.order.forEach(n => ov['P:' + n] = { hide: true }); g.segs.forEach(s => ov[s.key] = { show: false }); g.angles.forEach(a => ov[a.key] = { show: false }); (g.curves || []).forEach(c => ov[c.key] = { show: false });
    g.texts = g.texts.filter(x => /^T:[xyO]$/.test(x.key) && false);
    const sc = ZK.resolve(g, { ov, extra: {}, view }, { size: 4, font: 'S', lw: 1.4, fill: false });
    if (t.graph) sc.prims = sc.prims.filter(p => p.t !== 'text');
    thumbCache[id] = ZK.toSVG(sc).replace(/width="[^"]*cm" height="[^"]*cm"/, 'width="100%" height="100%"');
  } catch (e) { thumbCache[id] = ''; }
  return thumbCache[id];
}
function renderTplList() {
  const cats = {};
  for (const id in ZK.TPL) (cats[ZK.TPL[id].cat] = cats[ZK.TPL[id].cat] || []).push(id);
  $('#tpls').innerHTML = Object.entries(cats).map(([c, ids]) => `<div class="cat"><h3>${esc(c)}</h3><div class="tgrid">${ids.map(id =>
    `<button class="tpl${id === S.tpl ? ' on' : ''}" data-tpl="${id}" title="${esc(ZK.TPL[id].name)}"><span class="th">${thumb(id)}</span><span class="tn">${esc(ZK.TPL[id].name)}</span></button>`).join('')}</div></div>`).join('');
}
$('#tpls').addEventListener('click', e => {
  const b = e.target.closest('[data-tpl]'); if (!b) return;
  S.tpl = b.dataset.tpl; sel = null; lastScene = null;
  fullRender(); pushUndo();
  if (matchMedia('(max-width: 900px)').matches) $('#figWrap').scrollIntoView({ behavior: 'smooth' });
});

// ---- 数値の入力
function renderParams() {
  const t = ZK.TPL[S.tpl], st = cur();
  $('#tplName').textContent = t.name;
  let h = '';
  for (const q of t.params) {
    const v = st.params[q.id];
    if (q.k === 'check') h += `<label class="chk"><input type="checkbox" data-p="${q.id}" ${v ? 'checked' : ''}> ${esc(q.label)}</label>`;
    else if (q.k === 'text') h += `<label class="fld wide"><span>${esc(q.label)}</span><input type="text" data-p="${q.id}" value="${esc(v)}"></label>`;
    else if (q.k === 'funcs') h += funcsUI(v);
    else if (q.k === 'gpts') h += gptsUI(v, st.params.funcs);
    else {
      const unit = q.unit === 'deg' ? '°' : q.unit === 'len' ? (S.opt.unit || '') : '';
      h += `<label class="fld"><span>${esc(q.label)}</span><span class="numw"><input type="number" inputmode="decimal" step="${q.k === 'int' ? 1 : 'any'}" ${q.min != null ? `min="${q.min}"` : 'min="0"'} ${q.max != null ? `max="${q.max}"` : ''} data-p="${q.id}" value="${esc(v)}"><i>${esc(unit)}</i></span></label>`;
    }
  }
  if (t.help) h += `<p class="help">${esc(t.help)}</p>`;
  $('#params').innerHTML = h;
}
function funcsUI(fs) {
  return `<div class="flist"><div class="fhead">式（y= は省略可。例 2x+1、1/2x^2、6/x）</div>${(fs || []).map((f, i) => `
  <div class="frow" data-fi="${i}">
    <div class="r1"><b>${i + 1}</b><input type="text" data-ff="expr" value="${esc(f.expr)}" placeholder="y=2x+1"><button class="x" data-fdel="${i}" title="消す">×</button></div>
    <div class="r2">変域 <input type="number" step="any" data-ff="from" value="${esc(f.from)}" placeholder="左">
      <select data-ff="lo"><option value="c"${f.lo !== 'o' ? ' selected' : ''}>●</option><option value="o"${f.lo === 'o' ? ' selected' : ''}>○</option></select>
      ≦x≦ <select data-ff="ro"><option value="c"${f.ro !== 'o' ? ' selected' : ''}>●</option><option value="o"${f.ro === 'o' ? ' selected' : ''}>○</option></select>
      <input type="number" step="any" data-ff="to" value="${esc(f.to)}" placeholder="右"></div>
    <div class="r2"><label><input type="checkbox" data-ff="label" ${f.label ? 'checked' : ''}> 式を書く</label> 書く位置 x= <input type="number" step="any" data-ff="lx" value="${esc(f.lx ?? '')}" placeholder="自動"></div>
  </div>`).join('')}
  <div class="btns"><button data-fadd>＋ 式を追加</button><button data-fint>1と2の交点に点を打つ</button></div></div>`;
}
function gptsUI(ps, fs) {
  const fopts = sel => `<option value="-"${sel == null || sel === '-' || sel === '' ? ' selected' : ''}>y を入れる</option>` + (fs || []).map((f, i) => `<option value="${i}"${String(sel) === String(i) ? ' selected' : ''}>式${i + 1} の上</option>`).join('');
  return `<div class="flist"><div class="fhead">点</div>${(ps || []).map((q, i) => `
  <div class="frow" data-gi="${i}">
    <div class="r1">名前 <input type="text" class="s" data-gf="name" value="${esc(q.name)}"> x= <input type="number" step="any" class="s" data-gf="x" value="${esc(q.x)}">
      <select data-gf="f">${fopts(q.f)}</select> <span ${q.f != null && q.f !== '-' && q.f !== '' ? 'hidden' : ''}>y= <input type="number" step="any" class="s" data-gf="y" value="${esc(q.y)}"></span><button class="x" data-gdel="${i}">×</button></div>
    <div class="r2"><label><input type="checkbox" data-gf="guide" ${q.guide ? 'checked' : ''}> 軸まで点線</label> <label><input type="checkbox" data-gf="coord" ${q.coord ? 'checked' : ''}> 座標も書く</label></div>
  </div>`).join('')}<div class="btns"><button data-gadd>＋ 点を追加</button></div></div>`;
}
$('#params').addEventListener('input', e => {
  const st = cur(), el = e.target;
  if (el.dataset.p) { st.params[el.dataset.p] = el.type === 'checkbox' ? el.checked : el.value; render(); return; }
  const fr = el.closest('[data-fi]'); if (fr && el.dataset.ff) { const f = st.params.funcs[+fr.dataset.fi]; f[el.dataset.ff] = el.type === 'checkbox' ? el.checked : el.value; render(); return; }
  const gr = el.closest('[data-gi]'); if (gr && el.dataset.gf) { const q = st.params.gpts[+gr.dataset.gi]; q[el.dataset.gf] = el.type === 'checkbox' ? el.checked : el.value; if (el.dataset.gf === 'f') renderParams(); render(); }
});
$('#params').addEventListener('click', e => {
  const st = cur(), t = e.target;
  if (t.dataset.fadd != null) { st.params.funcs.push({ expr: '', from: '', to: '', lo: 'c', ro: 'c', label: true }); renderParams(); render(); }
  else if (t.dataset.fdel != null) { st.params.funcs.splice(+t.dataset.fdel, 1); renderParams(); render(); }
  else if (t.dataset.gadd != null) { const used = new Set(st.params.gpts.map(q => q.name)); const n = [...'ABCDEFGHPQRST'].find(c => !used.has(c)) || ''; st.params.gpts.push({ name: n, x: '1', y: '', f: st.params.funcs.length ? '0' : '-', guide: true, coord: false }); renderParams(); render(); }
  else if (t.dataset.gdel != null) { st.params.gpts.splice(+t.dataset.gdel, 1); renderParams(); render(); }
  else if (t.dataset.fint != null) {
    const fs = st.params.funcs; if (fs.length < 2) { toast('式を2つ入れてください'); return; }
    try {
      const pts = ZK.intersections(fs[0].expr, fs[1].expr, +st.params.xmin, +st.params.xmax);
      if (!pts.length) { toast('この範囲では交わっていません'); return; }
      const used = new Set(st.params.gpts.map(q => q.name));
      for (const [x] of pts) { const n = [...'ABCDEFGHPQRST'].find(c => !used.has(c)) || ''; used.add(n); const y = ZK.parseExpr(fs[0].expr)(x), nice = v => ZK.fracStr(v) != null && !String(ZK.fracStr(v)).includes('/'); st.params.gpts.push({ name: n, x: String(+x.toFixed(6)), y: '', f: '0', guide: true, coord: nice(x) && nice(y) }); }
      renderParams(); render(); toast(pts.length + ' 個の交点に点を打ちました');
    } catch (err) { toast('式が読めません：' + err); }
  }
});

// ---- 見た目
function renderLook() {
  const st = cur(), o = S.opt, t = ZK.TPL[S.tpl], dim = tplDim(S.tpl), v = st.view;
  let h = '';
  if (!t.graph) h += `<label class="fld"><span>図の大きさ（長い方）</span><span class="numw"><input type="number" step="0.5" min="1" max="18" data-o="size" value="${esc(st.size)}"><i>cm</i></span></label>`;
  h += `<label class="fld"><span>長さの単位</span><select data-g="unit">${[['cm', 'cm'], ['', 'なし'], ['m', 'm'], ['mm', 'mm']].map(([a, b]) => `<option value="${a}"${o.unit === a ? ' selected' : ''}>${b}</option>`).join('')}</select></label>`;
  h += `<label class="fld"><span>文字の大きさ</span><select data-g="font">${[['S', '小'], ['M', '中'], ['L', '大'], ['XL', '特大']].map(([a, b]) => `<option value="${a}"${o.font === a ? ' selected' : ''}>${b}</option>`).join('')}</select></label>`;
  h += `<label class="fld"><span>線の太さ</span><select data-g="lw">${[[0.5, '細い'], [0.8, 'ふつう'], [1.1, '太い'], [1.5, 'もっと太い']].map(([a, b]) => `<option value="${a}"${+o.lw === a ? ' selected' : ''}>${b}</option>`).join('')}</select></label>`;
  h += `<label class="fld"><span>小数の位</span><select data-g="dec">${[[1, '小数第1位まで'], [2, '小数第2位まで']].map(([a, b]) => `<option value="${a}"${+o.dec === a ? ' selected' : ''}>${b}</option>`).join('')}</select></label>`;
  h += `<p class="help">図の中の数字や文字は<b>ドラッグで動かせます</b>。クリックしてえらぶと矢印キーで少しずつ（Shift で大きく）、ダブルクリックでもとの位置。</p><button class="sbtn" id="bLabReset" hidden></button>`;
  if (dim === 2 && !t.graph) {
    h += `<label class="chk"><input type="checkbox" data-g="fill" ${o.fill ? 'checked' : ''}> 図形にうすく色をぬる</label>`;
    h += `<label class="fld wide"><span>回す <b id="rotV">${v.rot || 0}°</b></span><input type="range" min="-180" max="180" step="5" data-v="rot" value="${v.rot || 0}"></label>`;
    h += `<label class="chk"><input type="checkbox" data-v="flip" ${v.flip ? 'checked' : ''}> 左右を裏返す</label>`;
  }
  if (dim === 3) {
    h += `<div class="seg2"><button data-mode="oblique" class="${v.mode !== 'ortho' ? 'on' : ''}">見取図（正面はそのまま）</button><button data-mode="ortho" class="${v.mode === 'ortho' ? 'on' : ''}">回して見る</button></div>`;
    h += `<label class="fld wide"><span>横に回す <b>${v.turn || 0}°</b></span><input type="range" min="-90" max="90" step="5" data-v="turn" value="${v.turn || 0}"></label>`;
    if (v.mode === 'ortho') h += `<label class="fld wide"><span>見下ろす角度 <b>${v.tilt}°</b></span><input type="range" min="0" max="60" step="1" data-v="tilt" value="${v.tilt}"></label>`;
    else h += `<label class="fld wide"><span>奥行きの向き <b>${v.alpha}°</b></span><input type="range" min="15" max="75" step="5" data-v="alpha" value="${v.alpha}"></label>
      <label class="fld wide"><span>奥行きの長さ <b>×${v.k}</b></span><input type="range" min="0.3" max="1" step="0.05" data-v="k" value="${v.k}"></label>`;
    h += `<p class="help">見えない辺は自動で点線になります。</p>`;
  }
  $('#look').innerHTML = h;
}
$('#look').addEventListener('input', e => {
  const el = e.target, st = cur();
  if (el.dataset.o) { st.size = el.value; render(); }
  else if (el.dataset.g) { S.opt[el.dataset.g] = el.type === 'checkbox' ? el.checked : (el.dataset.g === 'lw' || el.dataset.g === 'dec' ? +el.value : el.value); if (el.dataset.g === 'unit') renderParams(); render(); }
  else if (el.dataset.v) { st.view[el.dataset.v] = el.type === 'checkbox' ? el.checked : +el.value; const b = el.closest('label').querySelector('b'); if (b) b.textContent = el.dataset.v === 'k' ? '×' + el.value : el.value + '°'; render({ editor: el.type === 'checkbox' || ZK.TPL[S.tpl].view?.mode === 'ortho' ? true : true }); }
});
$('#look').addEventListener('click', e => { if (e.target.id === 'bLabReset') { if (!confirm('動かした文字を、ぜんぶ自動の位置にもどしますか？')) return; cur().lab = {}; selLid = null; render({ editor: false }); return; } const m = e.target.dataset.mode; if (!m) return; cur().view.mode = m; renderLook(); render(); });

// ---- 点・線・角の編集
const POS = [['auto', '自動'], ['u', '上'], ['d', '下'], ['l', '左'], ['r', '右'], ['ul', '左上'], ['ur', '右上'], ['dl', '左下'], ['dr', '右下']];
const STY = [['auto', '自動'], ['solid', '実線'], ['dashed', '点線'], ['thin', '細線'], ['none', 'かかない']];
const TICK = [['0', 'なし'], ['1', '｜'], ['2', '｜｜'], ['3', '｜｜｜'], ['par1', '＞（平行）'], ['par2', '≫（平行）']];
const MARK = [['none', 'なし'], ['auto', 'あり（直角は□）'], ['arc', '弧'], ['arc2', '二重の弧'], ['arc3', '三重の弧'], ['right', '直角□']];
const opts = (list, v) => list.map(([a, b]) => `<option value="${a}"${String(v) === String(a) ? ' selected' : ''}>${b}</option>`).join('');
function renderEditor(sc) {
  const I = sc.info, dim = tplDim(S.tpl), t = ZK.TPL[S.tpl];
  const unit = S.opt.unit || '';
  let h = '';
  const pts = I.points.filter(p => !(t.graph && /^G\d+[xy]$/.test(p.n)));
  if (pts.length) {
    h += `<h4>点 <small>名前を変える・かくす・●をつける</small></h4><div class="rows">`;
    for (const p of pts) {
      h += `<div class="row${sel === 'P:' + p.n ? ' sel' : ''}" data-k="P:${esc(p.n)}"><span class="nm">${esc(p.n)}</span>
        <input type="text" class="s" data-f="name" value="${esc(p.name === p.n ? '' : p.name)}" placeholder="${esc(p.name)}" title="図に書く名前">
        <select data-f="pos" title="名前の位置">${opts(POS, p.pos)}</select>
        <label title="点（●）を打つ"><input type="checkbox" data-f="dot" ${p.dot ? 'checked' : ''}>●</label>
        <label title="名前をかくす"><input type="checkbox" data-f="hide" ${p.hide ? 'checked' : ''}>かくす</label>
        ${p.extra ? `<button class="x" data-del="pts:${p.extra}" title="消す">×</button>` : ''}</div>`;
    }
    h += `</div>`;
  }
  if (I.segs.length) {
    h += `<h4>線 <small>長さを書く・線の種類・等しい印</small></h4><div class="rows">`;
    for (const s of I.segs) {
      const real = ZK.fmtLen(s.len, { dec: 2 }) + unit;
      h += `<div class="row${sel === s.key ? ' sel' : ''}" data-k="${esc(s.key)}"><span class="nm">${esc(s.na + s.nb)}</span>
        <label title="長さを図に書く"><input type="checkbox" data-f="show" ${s.show ? 'checked' : ''}>書く</label>
        <input type="text" class="m" data-f="text" value="${esc(s.text === s.defText ? '' : s.text)}" placeholder="${esc(s.defText)}" title="図に書く文字（x cm なども可）">
        <select data-f="style" title="線の種類">${opts(STY.map(([a, b]) => a === 'auto' ? [a, '自動（' + ({ solid: '実線', dashed: '点線' }[s.autoStyle] || s.autoStyle) + '）'] : [a, b]), (S.per[S.tpl].ov[s.key] || {}).style || 'auto')}</select>
        <select data-f="tick" title="等しい印・平行の印">${opts(TICK, s.mark || s.tick || 0)}</select>
        <label title="文字を反対側に"><input type="checkbox" data-f="flip" ${s.flip ? 'checked' : ''}>反対側</label>
        <span class="real" title="図の実際の長さ">実際 ${esc(real)}</span>
        ${s.extra ? `<button class="x" data-del="segs:${s.extra}" title="消す">×</button>` : ''}</div>`;
    }
    h += `</div>`;
  }
  if (I.angles.length) {
    h += `<h4>角 <small>印・角度を書く</small></h4><div class="rows">`;
    for (const a of I.angles) {
      h += `<div class="row${sel === a.key ? ' sel' : ''}" data-k="${esc(a.key)}"><span class="nm">∠${esc(a.label)}</span>
        <select data-f="mark" title="角の印">${opts(MARK, a.rawMark)}</select>
        <label title="角度を図に書く"><input type="checkbox" data-f="show" ${a.show ? 'checked' : ''}>書く</label>
        <input type="text" class="m" data-f="text" value="${esc(a.text === a.defText ? '' : a.text)}" placeholder="${esc(a.defText)}">
        ${dim === 2 ? `<label title="大きい方（180°より大きい側）の角"><input type="checkbox" data-f="big" ${a.big ? 'checked' : ''}>大きい方</label>` : ''}
        <span class="real">実際 ${esc(ZK.fmtNum(a.val, 2))}°</span>
        ${a.extra ? `<button class="x" data-del="angs:${a.extra}" title="消す">×</button>` : ''}</div>`;
    }
    h += `</div>`;
  }
  const cs = I.curves.filter(c => c.label || c.hasNormals || /^C:/.test(c.key));
  if (cs.length) {
    h += `<h4>曲線</h4><div class="rows">`;
    for (const c of cs) {
      h += `<div class="row${sel === c.key ? ' sel' : ''}" data-k="${esc(c.key)}"><span class="nm w">${esc(c.name)}</span>
        ${c.label ? `<label title="長さを書く"><input type="checkbox" data-f="show" ${c.show ? 'checked' : ''}>長さを書く</label><input type="text" class="m" data-f="text" value="${esc(c.text === c.defText ? '' : c.text)}" placeholder="${esc(c.defText)}">` : ''}
        <select data-f="style">${opts([['auto', '自動'], ['solid', '実線'], ['dashed', '点線'], ['none', 'かかない']], (S.per[S.tpl].ov[c.key] || {}).style || 'auto')}</select></div>`;
    }
    h += `</div>`;
  }
  $('#editor').innerHTML = h;
  renderAdd(sc);
}
$('#editor').addEventListener('input', e => {
  const el = e.target, row = el.closest('[data-k]'); if (!row || !el.dataset.f) return;
  const k = row.dataset.k, f = el.dataset.f, ov = cur().ov;
  const o = ov[k] = ov[k] || {};
  let v = el.type === 'checkbox' ? el.checked : el.value;
  if (f === 'tick') { if (/^par/.test(v)) { o.mark = v; o.tick = 0; } else { o.tick = +v; o.mark = ''; } }
  else if ((f === 'text' || f === 'name') && v === '') delete o[f];
  else o[f] = v;
  const structural = f === 'name' || f === 'big' || f === 'mark' || f === 'style';
  render({ editor: structural && el.tagName === 'SELECT' || f === 'big' });
});
$('#editor').addEventListener('click', e => {
  const d = e.target.dataset.del;
  if (d) { const [kind, id] = d.split(':'); const ex = cur().extra; ex[kind] = ex[kind].filter(x => String(x.id) !== id); if (kind === 'pts') { const nm = null; } render(); return; }
  const row = e.target.closest('.row[data-k]');
  if (row && e.target === row || (row && e.target.classList.contains('nm'))) { selectKey(row.dataset.k, false); }
});
function selectKey(k, scroll) {
  sel = sel === k ? null : k;
  $$('#editor .row').forEach(r => r.classList.toggle('sel', r.dataset.k === sel));
  drawFig();
  if (scroll && sel) {
    const r = $$('#editor .row').find(r => r.dataset.k === sel);
    if (r) { r.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); const inp = r.querySelector('input[type=checkbox][data-f=show]'); r.classList.add('flash'); setTimeout(() => r.classList.remove('flash'), 900); }
  }
}
// ---- 文字（数字・名前）をドラッグで動かす
const isFree = k => !/^(grid|axis|fill|text|dot|T:|F:)/.test(k);
function moveLab(lid, dx, dy) { const st = cur(); st.lab = st.lab || {}; const o = st.lab[lid] || [0, 0]; const v = [Math.round((o[0] + dx) * 1000) / 1000, Math.round((o[1] + dy) * 1000) / 1000]; if (Math.abs(v[0]) < 1e-3 && Math.abs(v[1]) < 1e-3) delete st.lab[lid]; else st.lab[lid] = v; }
$('#fig').addEventListener('pointerdown', e => {
  const t = e.target.closest('text[data-lid]'); if (!t || e.button > 0) return;
  e.preventDefault();
  const svg = $('#fig svg'), r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
  const b = ZK.bbox(lastScene.prims);
  drag = { lid: t.dataset.lid, key: t.dataset.k, el: t, x0: e.clientX, y0: e.clientY, ppc: r.width / (b.x1 - b.x0), ptpx: vb.width / r.width, moved: false };
  t.setPointerCapture(e.pointerId);
});
$('#fig').addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.moved && Math.hypot(dx, dy) < 3) return;
  drag.moved = true;
  drag.el.setAttribute('transform', `translate(${dx * drag.ptpx} ${dy * drag.ptpx})`);
  drag.el.classList.add('lsel');
});
$('#fig').addEventListener('pointerup', e => {
  if (!drag) return;
  const d = drag; drag = null;
  selLid = d.lid;
  const now = Date.now();
  if (!d.moved && lastTap.lid === d.lid && now - lastTap.t < 400) { // ダブルクリック（ダブルタップ）でもとの位置
    lastTap = { lid: null, t: 0 }; const st = cur();
    if (st.lab && st.lab[d.lid]) { delete st.lab[d.lid]; render({ editor: false }); toast('文字をもとの位置にもどしました'); }
    return;
  }
  lastTap = { lid: d.moved ? null : d.lid, t: now };
  if (d.moved) moveLab(d.lid, (e.clientX - d.x0) / d.ppc, -(e.clientY - d.y0) / d.ppc);
  if (isFree(d.key)) { sel = d.key; openPanel('pEdit'); $$('#editor .row').forEach(r => r.classList.toggle('sel', r.dataset.k === sel)); const row = $$('#editor .row').find(r => r.dataset.k === sel); if (row && !d.moved) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  holdZ = true; if (d.moved) render({ editor: false }); else drawFig(); holdZ = false;
  if (d.moved) toast('文字を動かしました（矢印キーで細かく、ダブルクリックでもとの位置）');
});
$('#fig').addEventListener('pointercancel', () => { drag = null; drawFig(); });
document.addEventListener('keydown', e => {
  if (!selLid || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
  if (e.key === 'Escape') { selLid = null; drawFig(); return; }
  if (!m) return;
  e.preventDefault();
  const st = e.shiftKey ? 0.2 : 0.05; moveLab(selLid, m[0] * st, m[1] * st); holdZ = true; render({ editor: false }); holdZ = false;
});

$('#fig').addEventListener('click', e => {
  if (e.target.closest('text[data-lid]')) return; // 文字は pointerup であつかう
  selLid = null;
  const el = e.target.closest('[data-k]');
  if (!el) { if (sel) { sel = null; $$('#editor .row').forEach(r => r.classList.remove('sel')); drawFig(); } return; }
  const k = el.dataset.k;
  if (/^(grid|axis|fill|text|dot|T:|F:)/.test(k)) return;
  openPanel('pEdit'); selectKey(k, true);
});

// ---- 点・線・角を追加
function renderAdd(sc) {
  const dim = tplDim(S.tpl), names = sc.info.points.map(p => p.n).filter(n => !/^G\d+[xy]?$/.test(n));
  const nsel = (f, v) => `<select data-a="${f}">${names.map(n => `<option value="${esc(n)}"${n === v ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
  const k = $('#addKind') ? $('#addKind').value : 'div';
  const hasCircle = /circle_pts|sector/.test(S.tpl);
  const kinds = [['div', '2点の間（m:n に分ける点）'], ['foot', '垂線の足'], ['inter', '2直線の交点'], ['center', '三角形の重心']];
  if (dim === 2) kinds.push(['xy', '座標で']); else kinds.push(['xy', '座標で（x, y, z）']);
  if (hasCircle) kinds.push(['circ', '円周上（角度で）']);
  const kk = kinds.some(x => x[0] === k) ? k : 'div';
  const n0 = names[0], n1 = names[1] || names[0], n2 = names[2] || names[0], n3 = names[3] || names[0];
  let f = '';
  if (kk === 'div') f = `${nsel('a', n0)} と ${nsel('b', n1)} を <input type="number" class="s" data-a="m" value="1" min="0"> : <input type="number" class="s" data-a="n" value="1" min="0"> に分ける点`;
  if (kk === 'foot') f = `${nsel('p', n0)} から 直線 ${nsel('a', n1)}${nsel('b', n2)} へ下ろした垂線の足`;
  if (kk === 'inter') f = `直線 ${nsel('a', n0)}${nsel('b', n1)} と 直線 ${nsel('c', n2)}${nsel('d', n3)} の交点`;
  if (kk === 'center') f = `△ ${nsel('a', n0)}${nsel('b', n1)}${nsel('c', n2)} の重心`;
  if (kk === 'xy') f = `x <input type="number" step="any" class="s" data-a="x" value="0"> y <input type="number" step="any" class="s" data-a="y" value="0">${dim === 3 ? ` z（奥）<input type="number" step="any" class="s" data-a="z" value="0">` : ''}`;
  if (kk === 'circ') f = `中心から右を 0° として <input type="number" step="any" class="s" data-a="t" value="90">°`;
  $('#addPt').innerHTML = `<div class="addrow"><select id="addKind">${opts(kinds, kk)}</select></div><div class="addrow">${f}</div>
    <div class="addrow">名前 <input type="text" class="s" data-a="name" value="${esc(nextName(names))}"> <label><input type="checkbox" data-a="dot"> ●を打つ</label> <button class="pri" id="bAddPt">点を追加</button></div>`;
  $('#addSeg').innerHTML = `<div class="addrow">${nsel('sa', n0)} と ${nsel('sb', n1)} を結ぶ <select data-a="sst">${opts([['auto', '線の種類は自動'], ['solid', '実線'], ['dashed', '点線']], 'auto')}</select> <button class="pri" id="bAddSeg">線を追加</button></div>`;
  $('#addAng').innerHTML = `<div class="addrow">∠ ${nsel('aa', n0)}${nsel('av', n1)}${nsel('ab', n2)} <button class="pri" id="bAddAng">角の印を追加</button></div>`;
}
function nextName(names) {
  const used = new Set([...names, ...Object.values(cur().ov).map(o => o.name).filter(Boolean)]);
  return [...'PQRSTUVWXYZDEFGHIJKLMN'].find(c => !used.has(c)) || 'P' + names.length;
}
$('#addBox').addEventListener('change', e => { if (e.target.id === 'addKind') renderAdd(lastScene); });
$('#addBox').addEventListener('click', e => {
  const id = e.target.id; if (!id) return;
  const get = (box, f) => { const el = $(box).querySelector(`[data-a="${f}"]`); return el ? (el.type === 'checkbox' ? el.checked : el.value) : undefined; };
  const st = cur(), ex = st.extra;
  if (id === 'bAddPt') {
    const kind = $('#addKind').value, name = (get('#addPt', 'name') || '').trim();
    if (!name) { toast('名前を入れてください'); return; }
    if (lastScene.info.points.some(p => p.n === name)) { toast('「' + name + '」はもうあります'); return; }
    const e2 = { id: ++idSeq, kind, name, dot: get('#addPt', 'dot') };
    for (const f of ['a', 'b', 'c', 'd', 'p', 'm', 'n', 'x', 'y', 'z', 't']) { const v = get('#addPt', f); if (v !== undefined) e2[f] = v; }
    ex.pts.push(e2);
    if (kind === 'foot') { const sid = ++idSeq; ex.segs.push({ id: sid, a: e2.p, b: name }); st.ov['X:' + sid] = { style: 'dashed' }; const aid = ++idSeq; ex.angs.push({ id: aid, a: e2.p, v: name, b: e2.a === name ? e2.b : e2.a }); st.ov['X:' + aid] = { show: false }; }
    render(); toast('点 ' + name + ' を追加しました');
  } else if (id === 'bAddSeg') {
    const a = get('#addSeg', 'sa'), b = get('#addSeg', 'sb'); if (a === b) { toast('ちがう2点をえらんでください'); return; }
    const sid = ++idSeq; ex.segs.push({ id: sid, a, b }); const sst = get('#addSeg', 'sst'); if (sst !== 'auto') st.ov['X:' + sid] = { style: sst };
    render(); toast('線 ' + a + b + ' を追加しました');
  } else if (id === 'bAddAng') {
    const a = get('#addAng', 'aa'), v = get('#addAng', 'av'), b = get('#addAng', 'ab');
    if (a === v || b === v || a === b) { toast('3つのちがう点をえらんでください'); return; }
    ex.angs.push({ id: ++idSeq, a, v, b }); render(); toast('∠' + a + v + b + ' を追加しました');
  }
});

// ---- 確かめ
function renderChecks(sc) {
  let h = '';
  const bad = sc.checks.filter(c => c.ok === false).length;
  $('#chkBadge').textContent = bad ? '⚠ ' + bad : '✓';
  $('#chkBadge').className = 'badge ' + (bad ? 'ng' : 'ok');
  if (sc.errs.length) h += sc.errs.map(e => `<div class="ck ng">⚠ ${esc(e)}</div>`).join('');
  if (sc.checks.length) h += sc.checks.map(c => `<div class="ck ${c.ok === true ? 'ok' : c.ok === false ? 'ng' : 'na'}"><b>${c.ok === true ? '✓' : c.ok === false ? '⚠' : '・'} ${esc(c.name)}</b> ${esc(c.msg)}</div>`).join('');
  else h += `<p class="help">図に書いた長さ・角度はありません。</p>`;
  if (sc.notes && sc.notes.length) h += `<h4>計算メモ（答えの確認に）</h4>` + sc.notes.map(([a, b]) => `<div class="ck na"><b>${esc(a)}</b> ${esc(b)}</div>`).join('');
  $('#checks').innerHTML = h;
}

// ---- パネルの開け閉め
function openPanel(id) { const d = document.getElementById(id); if (d && !d.open) d.open = true; }

// ---- 書き出し
const fname = ext => { const d = new Date(); return `${ZK.TPL[S.tpl].name.replace(/[（）()・\s]/g, '')}_${d.getMonth() + 1}${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}.${ext}`; };
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
async function pngBlob(dpi = 300) {
  const svg = ZK.toSVG(lastScene, { bg: true });
  const b = ZK.bbox(lastScene.prims), W = Math.round((b.x1 - b.x0) / 2.54 * dpi), H = Math.round((b.y1 - b.y0) / 2.54 * dpi);
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace(/width="[^"]*cm" height="[^"]*cm"/, `width="${W}" height="${H}"`));
  await img.decode();
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.drawImage(img, 0, 0, W, H);
  return await new Promise(r => c.toBlob(r, 'image/png'));
}
function tikz() { const st = cur(), t = ZK.TPL[S.tpl]; return ZK.toTikZ(lastScene, { standalone: $('#tkStand').checked, title: t.name }); }
$('#bPng').onclick = async () => { if (!lastScene) return; download(await pngBlob(300), fname('png')); toast('PNG（300dpi）を保存しました'); };
$('#bCopyImg').onclick = async () => {
  if (!lastScene) return;
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob(300) })]); toast('画像をコピーしました。Word・Googleドキュメントなどに貼りつけられます'); }
  catch (e) { toast('この環境では画像のコピーができません。「PNGで保存」を使ってください'); }
};
$('#bSvg').onclick = () => { if (!lastScene) return; download(new Blob([ZK.toSVG(lastScene)], { type: 'image/svg+xml' }), fname('svg')); toast('SVG を保存しました'); };
$('#bTikz').onclick = () => { const b = $('#tikzBox'); b.hidden = !b.hidden; if (!b.hidden) { $('#tikzOut').value = tikz(); b.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } };
$('#tkStand').onchange = () => { $('#tikzOut').value = tikz(); };
$('#bTikzCopy').onclick = async () => { try { await navigator.clipboard.writeText(tikz()); toast('TikZ のコードをコピーしました'); } catch (e) { $('#tikzOut').select(); document.execCommand('copy'); toast('コピーしました'); } };
$('#bTikzSave').onclick = () => download(new Blob([tikz()], { type: 'text/plain' }), fname('tex'));

// ---- 拡大
const zNow = () => S.opt.zoom === 'fit' ? 2 : (+S.opt.zoom || 2);
$('#zIn').onclick = () => { S.opt.zoom = Math.min(4, zNow() + 0.5); drawFig(); saveState(); };
$('#zOut').onclick = () => { S.opt.zoom = Math.max(0.5, zNow() - 0.5); drawFig(); saveState(); };
$('#zFit').onclick = () => { S.opt.zoom = 'fit'; drawFig(); saveState(); };
addEventListener('resize', () => { if (S.opt.zoom === 'fit') drawFig(); });
$('#zReal').onclick = () => { S.opt.zoom = 1; drawFig(); saveState(); };

// ---- 保存・共有
function savedList() { try { return JSON.parse(localStorage.getItem(LS_SAVED)) || []; } catch (e) { return []; } }
$('#bSave').onclick = () => {
  const name = prompt('名前をつけて保存（例：2年 平行四辺形 小テスト）', ZK.TPL[S.tpl].name); if (!name) return;
  const L_ = savedList(); L_.unshift({ name, at: Date.now(), tpl: S.tpl, c: clone(cur()), opt: clone(S.opt) });
  localStorage.setItem(LS_SAVED, JSON.stringify(L_.slice(0, 200))); toast('「' + name + '」を保存しました');
};
$('#bOpen').onclick = () => { renderSaved(); $('#dlgOpen').showModal(); };
function renderSaved() {
  const L_ = savedList();
  $('#savedList').innerHTML = L_.length ? L_.map((s, i) => `<div class="sv"><button class="op" data-open="${i}"><b>${esc(s.name)}</b><small>${esc(ZK.TPL[s.tpl]?.name || '')}・${new Date(s.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small></button><button class="x" data-sdel="${i}" title="消す">×</button></div>`).join('') : '<p class="help">まだ保存した図はありません。</p>';
}
$('#savedList').addEventListener('click', e => {
  const L_ = savedList();
  if (e.target.closest('[data-open]')) { const s = L_[+e.target.closest('[data-open]').dataset.open]; S.tpl = s.tpl; S.per[s.tpl] = clone(s.c); S.opt = { ...DEF_OPT, ...s.opt }; sel = null; lastScene = null; fullRender(); pushUndo(); $('#dlgOpen').close(); toast('「' + s.name + '」を開きました'); }
  else if (e.target.dataset.sdel != null) { const i = +e.target.dataset.sdel; if (!confirm('「' + L_[i].name + '」を消しますか？')) return; L_.splice(i, 1); localStorage.setItem(LS_SAVED, JSON.stringify(L_)); renderSaved(); }
});
const b64e = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64d = s => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
$('#bShare').onclick = async () => {
  const url = location.href.split('#')[0] + '#d=' + b64e(JSON.stringify({ tpl: S.tpl, c: cur(), opt: S.opt }));
  try { await navigator.clipboard.writeText(url); toast('この図のリンクをコピーしました。開くと同じ図が出ます（データはリンクの中だけ）'); }
  catch (e) { prompt('このリンクをコピーしてください', url); }
};
function loadHash() {
  const m = location.hash.match(/#d=([\w-]+)/); if (!m) return;
  try { const o = JSON.parse(b64d(m[1])); if (ZK.TPL[o.tpl]) { S.tpl = o.tpl; S.per[o.tpl] = o.c; S.opt = { ...DEF_OPT, ...o.opt }; } } catch (e) { console.warn(e); }
  history.replaceState(null, '', location.pathname + location.search);
}
$('#bReset').onclick = () => { if (!confirm('この図の入力・編集をはじめの状態にもどしますか？')) return; S.per[S.tpl] = fresh(S.tpl); sel = null; fullRender(); pushUndo(); };
$('#bUndo').onclick = undo; $('#bRedo').onclick = redo;
$('#bHelp').onclick = () => $('#dlgHelp').showModal();
$$('dialog .close').forEach(b => b.onclick = () => b.closest('dialog').close());
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
});

let toastT = null;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }

// ---- はじめ
loadHash();
fullRender();
lastSnap = snap(); updUndo();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
