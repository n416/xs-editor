// スジボリの「AI におまかせ」：パーツを何方向かから見た絵（方眼付き）と頼み方をコピーして、使う人のいつもの AI に渡す。返ってきた答え（どの絵のどこに、どの型を）を
// 貼ると、その場所の面に型を置いて彫る。型は手で置いた物と同じなので、後から引っぱって直せる。頼み方と答えの読み取りは sujiask.js
import * as THREE from 'three';
import { STENCILS } from './suji-stencils.js';
import { upOf } from './suji-frame.js';
import { AMOUNT, LINES, extentOf, readSujiAnswer, sujiAsk, VIEW_NAME } from './sujiask.js';
import { drawn, geoOf, isSub, solidGeosOf } from './partgeo.js';
import { own as ownName } from './words.js';

const V3 = (...a) => new THREE.Vector3(...a), byId = Object.fromEntries(STENCILS.map(s => [s.id, s]));
// 見る向き：to 見る人のいる側、r 絵の右、u 絵の上（パーツの座標。+z が前、+x が機体の左）
const VIEWS = { front: [VIEW_NAME.front, [0, 0, 1], [1, 0, 0], [0, 1, 0]], back: [VIEW_NAME.back, [0, 0, -1], [-1, 0, 0], [0, 1, 0]], left: [VIEW_NAME.left, [1, 0, 0], [0, 0, -1], [0, 1, 0]], right: [VIEW_NAME.right, [-1, 0, 0], [0, 0, 1], [0, 1, 0]], top: [VIEW_NAME.top, [0, 1, 0], [1, 0, 0], [0, 0, -1]] };
const SPAN = 54, CELL = 760, STEP = 2;   // 絵の端の目盛り、絵 1 枚の大きさ、面を調べる細かさ（目盛り）
let R = null;
const renderer = () => { if (!R) { R = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); R.setPixelRatio(1); } return R; };

/** パーツの大きさ・真ん中・使う絵。いちばん長い辺が目盛り 100。左右対称に近いパーツは x = 0 を真ん中にする */
export function frameOfPart(def) {
  const b = new THREE.Box3(); for (const pc of def.pieces) if (drawn(pc) && !isSub(pc)) for (const g of solidGeosOf(def, pc)) { g.computeBoundingBox(); b.union(g.boundingBox.clone().translate(V3(...(pc.pos ?? [0, 0, 0])))); }
  if (b.isEmpty()) return null;
  const s = b.getSize(V3()), c = b.getCenter(V3()), symmetric = Math.abs(c.x) < s.x * 0.04; if (symmetric) c.x = 0;
  return { c, unit: Math.max(s.x, s.y, s.z) / 100, symmetric, views: symmetric ? ['front', 'back', 'left', 'top'] : ['front', 'back', 'left', 'right', 'top'] };
}
/** 絵の (x, y) → 面を探す線（パーツの座標） */
export const lineAt = (F, view, x, y) => { const [, to, r, u] = VIEWS[view]; return { o: F.c.clone().addScaledVector(V3(...r), x * F.unit).addScaledVector(V3(...u), y * F.unit).addScaledVector(V3(...to), 110 * F.unit), d: V3(...to).negate() }; };

/** AI に渡す絵と、絵ごとの広い面 → { canvas, views } */
export function sujiSheet(def, F) {
  const gl = renderer(), scene = new THREE.Scene(), pcs = def.pieces.filter(pc => drawn(pc) && !isSub(pc)), dump = [], solid = [];
  pcs.forEach((pc, i) => {
    // （形態で動くブロックは、型を置く時と同じ、動かす前の形で）
    (pc.formAt ? solidGeosOf(def, pc) : [geoOf(def, pc)]).forEach((g, gi) => {
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(0.6, 0.05, 0.62 + (i * 7 % 5) * 0.045), roughness: 0.75, flatShading: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
      m.position.set(...(pc.pos ?? [0, 0, 0])); m.userData.i = i; scene.add(m); solid.push(m); dump.push(m.material);
      // （辺の線は、彫る前の形から：彫った形は面が細かく分かれていて、余計な線が出る）
      if (!gi) for (const q of solidGeosOf(def, pc)) { const e = new THREE.LineSegments(new THREE.EdgesGeometry(q, 25), new THREE.LineBasicMaterial({ color: 0x3a4250 })); e.position.copy(m.position); scene.add(e); dump.push(e.geometry, e.material); }
      for (const k of g.userData.ink ?? []) { const q = new THREE.Mesh(k.geo, new THREE.MeshBasicMaterial({ color: k.color ?? '#20242c' })); q.position.copy(m.position); scene.add(q); dump.push(q.material); }
    });
  });
  const sun = new THREE.DirectionalLight(0xffffff, 2.2), sky = new THREE.HemisphereLight(0xffffff, 0x667080, 1.5); scene.add(sun, sun.target, sky);
  const cols = F.views.length > 4 ? 3 : 2, rows = Math.ceil(F.views.length / cols), W = CELL * cols, pal = Math.ceil(W / 16), line = pal + 30, cv = document.createElement('canvas'); cv.width = W; cv.height = CELL * rows + line * Math.ceil(STENCILS.length / 16) + 4;
  const x = cv.getContext('2d'); x.fillStyle = '#eef1f5'; x.fillRect(0, 0, cv.width, cv.height);
  const cam = new THREE.OrthographicCamera(-SPAN * F.unit, SPAN * F.unit, SPAN * F.unit, -SPAN * F.unit, 0.001, 400 * F.unit), px = v => (v + SPAN) / (2 * SPAN) * CELL, views = [];
  F.views.forEach((id, n) => {
    const [name, to, r, u] = VIEWS[id], X = (n % cols) * CELL, Y = Math.floor(n / cols) * CELL;
    cam.up.set(...u); cam.position.copy(F.c).addScaledVector(V3(...to), 200 * F.unit); cam.lookAt(F.c);
    sun.target.position.copy(F.c); sun.position.copy(cam.position).addScaledVector(V3(...u), 150 * F.unit).addScaledVector(V3(...r), -120 * F.unit);
    scene.background = new THREE.Color(0xeef1f5); gl.setSize(CELL, CELL, false); gl.render(scene, cam); x.drawImage(gl.domElement, X, Y);
    // 方眼
    x.save(); x.translate(X, Y); x.font = 'bold 15px sans-serif'; x.textAlign = 'center';
    for (let v = -50; v <= 50; v += 10) { const p = px(v), big = v === 0; x.strokeStyle = big ? 'rgba(210,40,40,.75)' : 'rgba(20,90,200,.3)'; x.lineWidth = big ? 1.6 : 1; x.beginPath(); x.moveTo(p, 0); x.lineTo(p, CELL); x.moveTo(0, p); x.lineTo(CELL, p); x.stroke(); x.fillStyle = '#0b3d91'; x.fillText(String(v), p, CELL - 5); x.fillText(String(-v), 16, p - 3); }
    x.textAlign = 'left'; x.font = 'bold 24px sans-serif'; x.fillStyle = '#101216'; x.fillText(`${id}（${name}）`, 40, 28); x.strokeStyle = '#101216'; x.lineWidth = 2; x.strokeRect(1, 1, CELL - 2, CELL - 2); x.restore();
    views.push({ id, name, areas: areasOf(gl, scene, cam, solid, pcs).filter(a => !F.symmetric || id === 'left' || a.x1 > 4).slice(0, 10) });
  });
  for (const d of dump) d.dispose();
  // 型の見本
  STENCILS.forEach((s, i) => {
    const X = i % 16 * pal, Y = CELL * rows + Math.floor(i / 16) * line, at = ([a, b]) => [X + pal / 2 + a * pal * 0.4, Y + pal / 2 - b * pal * 0.4]; x.strokeStyle = x.fillStyle = '#101216';
    for (const l of s.lines ?? []) { x.lineWidth = 3 * (l.k ?? 1); x.beginPath(); l.pts.forEach((p, k) => x[k ? 'lineTo' : 'moveTo'](...at(p))); if (l.closed) x.closePath(); x.stroke(); }
    for (const f of s.fills ?? []) { x.beginPath(); f.forEach((p, k) => x[k ? 'lineTo' : 'moveTo'](...at(p))); x.fill(); }
    x.font = 'bold 20px sans-serif'; x.textAlign = 'center'; x.fillText(s.id, X + pal / 2, Y + pal + 18);
  });
  return { canvas: cv, views };
}
/** 今の向きで見えている、広くて平らな所（ブロックの番号と面の向きを色で描いて読む） */
function areasOf(gl, scene, cam, solid, pcs) {
  const N = Math.floor(100 / STEP) + 1, S = Math.round(2 * SPAN / STEP) * 4, was = solid.map(m => m.material), other = scene.children.filter(c => !solid.includes(c)), shown = other.map(c => c.visible), bg = scene.background, buf = [0, 1].map(() => new Uint8Array(S * S * 4)), c = gl.getContext();
  const flat = new THREE.MeshNormalMaterial({ flatShading: true }), ids = solid.map(m => new THREE.ShaderMaterial({ uniforms: { c: { value: new THREE.Vector3((m.userData.i + 1 & 255) / 255, (m.userData.i + 1 >> 8) / 255, 0) } }, vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform vec3 c;void main(){gl_FragColor=vec4(c,1.);}' }));
  other.forEach(o => { o.visible = false; }); scene.background = new THREE.Color(0); gl.setSize(S, S, false);
  for (const k of [0, 1]) { solid.forEach((m, i) => { m.material = k ? flat : ids[i]; }); gl.render(scene, cam); c.readPixels(0, 0, S, S, c.RGBA, c.UNSIGNED_BYTE, buf[k]); }
  solid.forEach((m, i) => { m.material = was[i]; }); other.forEach((o, i) => { o.visible = shown[i]; }); scene.background = bg; flat.dispose(); ids.forEach(m => m.dispose());
  const cell = [], at = (i, j) => (i < 0 || j < 0 || i >= N || j >= N ? null : cell[j * N + i]), u = i => -50 + i * STEP;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = k => Math.min(S - 1, Math.round((u(k) + SPAN) / (2 * SPAN) * S)), p = (q(j) * S + q(i)) * 4, id = buf[0][p] + buf[0][p + 1] * 256; cell.push(id ? { id: id - 1, n: [0, 1, 2].map(k => buf[1][p + k] / 127.5 - 1) } : null); }
  const seen = new Set(), out = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = at(i, j); if (!a || seen.has(a) || a.n[2] < 0.35) continue;
    const list = [], todo = [[i, j]]; seen.add(a);
    while (todo.length) { const [p, q] = todo.pop(); list.push([p, q]); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const b = at(p + dx, q + dy); if (b && !seen.has(b) && b.id === a.id && b.n.reduce((t, v, k) => t + v * a.n[k], 0) > 0.95) { seen.add(b); todo.push([p + dx, q + dy]); } } }
    if (list.length < 12) continue;
    const X = list.map(p => p[0]), Y = list.map(p => p[1]), mx = X.reduce((t, v) => t + v, 0) / X.length, my = Y.reduce((t, v) => t + v, 0) / Y.length, mid = list.reduce((m, p) => (Math.hypot(p[0] - mx, p[1] - my) < Math.hypot(m[0] - mx, m[1] - my) ? p : m));
    out.push({ size: list.length, x0: u(Math.min(...X)), x1: u(Math.max(...X)), y0: u(Math.min(...Y)), y1: u(Math.max(...Y)), cx: u(mid[0]), cy: u(mid[1]), name: ownName(pcs[a.id].name ?? 'ブロック'), slant: a.n[2] < 0.75 });
  }
  return out.sort((a, b) => b.size - a.size);
}

const num = (v, d) => (Number.isFinite(+v) && v !== null && v !== '' ? +v : d), r1 = v => Math.round(v * 10) / 10;
/** 答えの 1 つ → 置く型。k：{ cast, normalAt }（v2-suji.js）。面に当たらなければ null */
export function stampFrom(a, F, k) {
  const t = byId[String(a.type ?? '').trim()], view = VIEWS[a.view] ? a.view : null; if (!t || !view || !Number.isFinite(+a.x) || !Number.isFinite(+a.y)) return null;
  const e = extentOf(t), ew = e.hi[0] - e.lo[0], eh = e.hi[1] - e.lo[1], w = Math.min(90, Math.max(2, Math.abs(num(a.w, 14)))), h = Math.min(90, Math.max(1, Math.abs(num(a.h, w * (eh || 0.1) / ew))));
  const size = Math.min(0.6, Math.max(0.01, eh < 0.05 ? w * F.unit / ew / 4 : h * F.unit / eh)), wide = Math.min(8, Math.max(0.3, w * F.unit / ew / size)), rot = ((num(a.rot, 0) + 180) % 360 + 360) % 360 - 180, c = Math.cos(rot * Math.PI / 180), s = Math.sin(rot * Math.PI / 180);
  // （x・y は、描かれる溝の真ん中。型の原点はそこからずれている物がある）
  const ox = (e.lo[0] + e.hi[0]) / 2 * size * wide / F.unit, oy = (e.lo[1] + e.hi[1]) / 2 * size / F.unit, l = lineAt(F, view, +a.x - (ox * c - oy * s), +a.y - (ox * s + oy * c)), at = k.cast(l.o, l.d) ?? (() => { const m = lineAt(F, view, +a.x, +a.y); return k.cast(m.o, m.d); })();
  if (!at) return null;
  const n = k.normalAt(at, size), up = V3(...VIEWS[view][3]), u = up.clone().addScaledVector(n, -up.dot(n));
  const ink = /^#[0-9a-f]{6}$/i.test(a.ink ?? '') ? a.ink.toLowerCase() : null, mir = F.symmetric && a.mirror !== false;
  return { at, v: { type: t.id, p: at.p.toArray(), n: n.toArray(), u: u.length() > 0.2 ? u.normalize().toArray() : upOf(n.toArray()), fl: false, size, wide, rot, line: LINES[a.line] ?? LINES['普通'], keep: true, cut: ['trap', 'v'].includes(a.cut) ? a.cut : 'box', through: a.through === true, ink, mir, all: true, ai: { view, x: r1(+a.x), y: r1(+a.y), type: t.id, w: r1(w), h: r1(h), rot, ...(LINES[a.line] ? { line: a.line } : {}), ...(ink ? { ink } : {}), ...(F.symmetric && !mir ? { mirror: false } : {}) } } };
}

const SVC = { chatgpt: ['ChatGPT', 'https://chatgpt.com/'], claude: ['Claude', 'https://claude.ai/new'], gemini: ['Gemini', 'https://gemini.google.com/app'] };
/** 右の欄の「AI におまかせ」。k：{ h, cast, normalAt, put(list) 置く → 置けた数, aiStamps() 今ある AI の型, back() 型の欄に戻る } */
export function sujiAi(k) {
  let wish = '', amount = 'mid', text = '', msg = null, sheet = null;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), blob = () => new Promise(r => sheet.canvas.toBlob(r, 'image/png'));
  const make = () => { const st = k.h.st(), F = frameOfPart(st.def); sheet = F && { F, ...sujiSheet(st.def, F) }; };
  const ask = () => sujiAsk({ name: ownName(k.h.st().def.name ?? ''), cat: k.h.st().def.cat ?? '', views: sheet.views, symmetric: sheet.F.symmetric, wish: wish.trim(), amount, now: k.aiStamps() });
  async function copyPic(el) {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob() })]); el.textContent = '✓ 絵をコピーしました'; } catch { msg = ['ng', '絵をコピーできませんでした。「絵を保存」で保存して、AI に添えてください']; panel(); }
  }
  async function copyAsk(el) {
    const t = ask(); let ok = true;
    try { await navigator.clipboard.writeText(t); } catch { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); ok = document.execCommand('copy'); a.remove(); }
    if (ok) el.textContent = '✓ 頼み方をコピーしました'; else { msg = ['ng', '頼み方をコピーできませんでした。ブラウザーの設定を確かめてください']; panel(); }
  }
  function apply() {
    let list; try { list = readSujiAnswer(text); } catch (e) { msg = ['ng', e.message]; panel(); return; }
    const F = frameOfPart(k.h.st().def), got = list.slice(0, 60).map(a => stampFrom(a, F, k)), ok = got.filter(Boolean).filter((g, i, a) => !a.slice(0, i).some(b => b.v.type === g.v.type && Math.hypot(Math.abs(b.v.p[0]) - Math.abs(g.v.p[0]), b.v.p[1] - g.v.p[1], b.v.p[2] - g.v.p[2]) < F.unit * 1.5 && (F.symmetric || b.v.p[0] * g.v.p[0] > 0)));   // （左右の両方を書いてきた時は、片方だけ使う）
    if (!ok.length) { msg = ['ng', '置ける型がありませんでした。同じ絵と頼み方で、もう一度 AI に頼んでください']; panel(); return; }
    k.put(ok); const miss = got.filter(g => !g).length; text = ''; make();
    msg = ['ok', miss ? `${ok.length} 個の型を彫りました（${miss} 個は、面に当たらず置けませんでした）` : `${ok.length} 個の型を彫りました`]; panel();
  }
  function panel() {
    const box = k.h.E.right, $ = s => box.querySelector(s);
    box.innerHTML = `<h2>AI におまかせ</h2><div class="hint">いつもの AI に絵と頼み方を渡すと、どこに何を彫るかを考えてくれます。答えを貼ると、その通りに彫ります</div>
      ${msg ? `<div class="sjmsg ${msg[0]}">${esc(msg[1])}</div>` : ''}
      <h2>1. 希望</h2><textarea id="saWish" rows="2" placeholder="例：胸の左右に放熱口。線は少なくすっきり（空でもよい）">${esc(wish)}</textarea>
      <div class="row"><label>量</label>${Object.entries(AMOUNT).map(([id, [n]]) => `<button data-am="${id}" class="small ${amount === id ? 'on' : ''}">${n}</button>`).join('')}</div>
      <h2>2. AI に渡す</h2>${sheet ? '<img id="saPic" alt="AI に渡す絵">' : '<div class="hint">彫れるブロックがありません</div>'}
      <div class="pebar"><button id="saCopyPic" class="acc">絵をコピー</button><button id="saSave">絵を保存</button></div>
      <div class="pebar"><button id="saCopyAsk" class="acc">頼み方をコピー</button></div>
      <div class="hint">AI の画面に、絵と頼み方を 1 つずつ貼って送る</div><div class="pebar">${Object.values(SVC).map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener"><button class="small">${n}</button></a>`).join('')}</div>
      <h2>3. 答えを貼る</h2><textarea id="saText" rows="5" placeholder="AI の答えをまるごと貼る">${esc(text)}</textarea>
      <div class="pebar"><button id="saGo" class="acc">この答えで彫る</button></div>
      <div class="hint">もう一度彫ると、前に AI が置いた型と入れ替わります（手で置いた型は残ります）</div>
      <div class="pebar"><button id="saBack">型を手で直す</button></div>`;
    if (sheet) $('#saPic').src = sheet.canvas.toDataURL('image/png');
    for (const id of ['#saCopyPic', '#saSave', '#saCopyAsk', '#saGo']) $(id).disabled = !sheet;
    $('#saWish').oninput = e => { wish = e.target.value; $('#saCopyAsk').textContent = '頼み方をコピー'; };
    for (const el of box.querySelectorAll('[data-am]')) el.onclick = () => { amount = el.dataset.am; panel(); };
    $('#saCopyPic').onclick = e => void copyPic(e.target); $('#saCopyAsk').onclick = e => void copyAsk(e.target);
    $('#saSave').onclick = async () => { const a = document.createElement('a'); a.href = URL.createObjectURL(await blob()); a.download = 'suji.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
    $('#saText').oninput = e => { text = e.target.value; }; $('#saText').onpaste = () => setTimeout(() => { text = $('#saText').value; apply(); });
    $('#saGo').onclick = () => { text = $('#saText').value; apply(); }; $('#saBack').onclick = () => k.back();
  }
  return { open() { msg = null; make(); panel(); }, refresh() { make(); panel(); }, panel, debug: () => ({ sheet, ask: ask() }) };
}
