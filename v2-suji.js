// パーツエディタの「スジボリ」[依頼主 2027-01-01「スジボリをする機能を追加したい」「組み込みを始めて」]：型を選んで面を押すと、そこに溝を彫る。
// 型は引っぱって動かせて、大きさ・横の伸び・向き・線の太さ・彫り方・裏まで抜く・墨の色を変えられる。彫る計算は suji.js、型の中身は suji-frame.js。
// 右の欄がスジボリ用に替わる。1 つの型 s は、彫るブロックの pc.suji.stamps に入る。「左右にも」「重なるブロック全部に」の写しは、同じ組 g の型（c の印）で、
// 元の型を変えるたびに作り直す。画面の数字はパーツの座標での物（ブロックを伸ばしてあっても、見えている大きさ）
import * as THREE from 'three';
import { STENCILS } from './suji-stencils.js';
import { frameOf, moveStamp, backStamp, upOf } from './suji-frame.js';
import { SUJI0, hasSuji } from './suji.js';
import { drawn, isSub, kindOf, solidGeosOf, sujiMat } from './partgeo.js';
import { own as ownName } from './words.js';
import { sujiAi } from './v2-sujiai.js';

const INKS = [[null, 'おまかせ（パーツの色を暗く）'], ['#101216', '黒'], ['#4a4f58', '灰色'], ['#4b2f1e', '茶色'], ['#9c1f1f', '赤'], ['#1d3f8f', '青'], ['#d8a21c', '黄'], ['#e8edf4', '白']];
const cm = v => (v * 600).toFixed(1) + ' cm', pct = v => Math.round(v * 100) + '%';
const WIDE = 8;   // 横の伸びの上限（長い直線のため）[独自]
/** 型の半分の大きさ（真ん中から、いちばん遠い所まで）。直線は縦 0 */
const HALF = Object.fromEntries(STENCILS.map(s => { const p = [...(s.lines ?? []).flatMap(l => l.pts), ...(s.fills ?? []).flat()]; return [s.id, [0, 1].map(k => Math.max(...p.map(q => Math.abs(q[k]))))]; }));
const ONE = [['size', '大きさ', 0.02, 0.6, 0.005, v => (v * 12).toFixed(1) + ' m'], ['wide', '横の伸び', 0.3, WIDE, 0.05, pct], ['rot', '向き', -180, 180, 5, v => Math.round(v) + '°'], ['line', '線の太さ', 0.002, 0.03, 0.001, cm]];
const ALL = [['depth', '深さ', 0.002, 0.025, 0.001, cm], ['margin', '縁の余白', 0.002, 0.06, 0.002, cm]];
const KINDS = [...new Set(STENCILS.map(s => s.kind))], nameOf = Object.fromEntries(STENCILS.map(s => [s.id, s.name])), MX = new THREE.Matrix4().makeScale(-1, 1, 1).elements;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const svg = s => { const pt = q => q.map(([x, y]) => `${(x * 46 + 50).toFixed(1)},${(50 - y * 46).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${(s.lines ?? []).map(l => `<${l.closed ? 'polygon' : 'polyline'} points="${pt(l.pts)}" fill="none" stroke="currentColor" stroke-width="${4 * (l.k ?? 1)}"/>`).join('')}${(s.fills ?? []).map(f => `<polygon points="${pt(f)}" fill="currentColor"/>`).join('')}</svg>`; };
const CSS = `.sjck { display: flex; gap: 8px; align-items: center; margin: 6px 0; } .sjpal { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 3px; max-height: 50vh; overflow-y: auto; } .sjpal h3 { grid-column: 1 / -1; margin: 4px 0 0; font-size: 12px; font-weight: normal; opacity: .7; } .sjpal button { padding: 2px 1px 3px; font-size: 10px; line-height: 1.2; } .sjpal svg { display: block; width: 100%; height: 32px; margin-bottom: 1px; }
.sjpal button.on, .sjlist button.on { background: #2b4a6f; border-color: #6aa6e6; } .sjlist button { display: flex; width: 100%; justify-content: space-between; gap: 8px; margin: 3px 0; text-align: left; } .sjlist i { font-style: normal; opacity: .65; font-size: 12px; }
.sjr { display: grid; grid-template-columns: 62px 1fr 52px; gap: 8px; align-items: center; margin: 6px 0; } .sjr input { width: 100%; } .sjr output { text-align: right; font-size: 12px; font-variant-numeric: tabular-nums; opacity: .8; }
.sjink { display: grid; grid-template-columns: repeat(8, 1fr); gap: 4px; } .sjink button { height: 26px; padding: 0; font-size: 10px; } .sjink button.on, #sjAny.on { outline: 2px solid #6aa6e6; outline-offset: 1px; } #sjAny { width: 44px; height: 26px; padding: 1px; }
#saPic { display: block; width: 100%; border-radius: 4px; margin: 4px 0; } #saWish, #saText { width: 100%; resize: vertical; } .sjmsg { padding: 7px 9px; border-radius: 5px; margin: 6px 0; font-size: 13px; line-height: 1.5; } .sjmsg.ok { background: #1f4a35; } .sjmsg.ng { background: #5a2a2a; }`;

/** h（v2-partedit.js が渡す）：{ st() 今の状態, E 画面の入れ物, holder パーツの座標の入れ物, canvas, camera, orbit, note, meshes() 押せるメッシュ, live(), commit(), refresh() } */
export function sujiEditor(h) {
  const ray = new THREE.Raycaster(), probe = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), $ = s => h.E.right.querySelector(s);
  const markMat = new THREE.LineBasicMaterial({ color: 0xffb347, depthTest: false, transparent: true });
  // 枠のハンドル：四隅（拡大縮小）・辺の真ん中（横だけ・縦だけ）・上の丸（回す）。画面での大きさはいつも同じ
  const HAND = [[-1, -1], [1, -1], [1, 1], [-1, 1], [1, 0], [-1, 0], [0, 1], [0, -1]], knobMap = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.beginPath(); x.arc(16, 16, 15, 0, 7); x.fill(); return new THREE.CanvasTexture(c); })();
  const handMat = new THREE.PointsMaterial({ color: 0xffb347, size: 11, sizeAttenuation: false, depthTest: false, transparent: true }), knobMat = new THREE.PointsMaterial({ color: 0x6ad0ff, size: 15, sizeAttenuation: false, depthTest: false, transparent: true, map: knobMap, alphaTest: 0.5 });
  let rolled = 0, drag = null, mark = null, lastInk = null, lastOpt = null, soon = 0, ghostAt = null;
  const sj = () => h.st()?.sj ?? null, pieces = () => h.st().def.pieces, inv = M => new THREE.Matrix4().fromArray(M).invert().elements;
  const can = pc => drawn(pc) && !isSub(pc) && kindOf(pc) !== 'mesh' && !pc.blockout;
  /** ブロックの型の座標 → パーツの座標（写し k） */
  const mat = (pc, k = 0) => new THREE.Matrix4().makeTranslation(...(pc.pos ?? [0, 0, 0])).multiply(sujiMat(pc, k)).elements;
  /** パーツの座標の型 v を、ブロックの座標に（戻すとちょうど v） */
  const toBlock = (v, pc, k = 0) => { const M = mat(pc, k); return backStamp(v, inv(M), M); };
  const cur = () => { const q = sj(), pc = q && pieces()[q.pi], s = pc?.suji?.stamps?.[q.si]; return s ? { pc, s } : null; };
  const all = () => pieces().flatMap((pc, pi) => (pc.suji?.stamps ?? []).map((s, si) => ({ pc, s, pi, si }))).filter(x => !x.s.c);
  const glob = () => { const q = sj(); return q.g ??= { ...SUJI0, flat: false, ...(({ depth, margin, flat }) => ({ ...(depth ? { depth } : {}), ...(margin ? { margin } : {}), flat: !!flat }))(pieces().find(hasSuji)?.suji ?? {}) }; };
  const bagOf = pc => (pc.suji ??= { ...glob(), stamps: [] });
  const tidy = () => { for (const pc of pieces()) if (pc.suji && !pc.suji.stamps.length) delete pc.suji; };
  const choose = s => { const q = sj(); q.pi = q.si = -1; pieces().forEach((pc, i) => { const k = pc.suji?.stamps.indexOf(s) ?? -1; if (k >= 0) { q.pi = i; q.si = k; } }); };

  // ---- 当たりを見る ----
  /** パーツの座標の線 o → d が、彫る前の形に最初に当たる所：{ pc, k, p, n }（パーツの座標） */
  function cast(o, d, only = null, all = null) {
    let best = null;
    for (const pc of only ? [only] : pieces()) {
      if (!can(pc)) continue;
      const at = new THREE.Vector3(...(pc.pos ?? [0, 0, 0]));
      solidGeosOf(h.st().def, pc).forEach((g, k) => {
        probe.geometry = g; ray.set(o.clone().sub(at), d); const q = ray.intersectObject(probe, false)[0];
        if (!q) return; const f = { pc, k, d: q.distance, p: q.point.add(at), n: q.face.normal.clone().multiplyScalar(q.face.normal.dot(d) > 0 ? -1 : 1) }; all?.push(f); if (!best || f.d < best.d) best = f;
      });
    }
    return best;
  }
  /** 画面で押した所。形態・蝶番で動いているブロックもあるので、見えているメッシュで当てて、その形の座標で彫る前の形を探す */
  function hitAt(e) {
    const r = h.canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), h.camera);
    const line = ray.ray.clone(), hit = ray.intersectObjects(h.meshes(), false)[0]; if (!hit) return null;
    const o = hit.object.userData.pc ? hit.object : hit.object.parent, pc = o.userData.pc; if (!can(pc)) return null;
    const local = line.applyMatrix4(o.matrixWorld.clone().invert()), at = new THREE.Vector3(...(pc.pos ?? [0, 0, 0]));
    return cast(local.origin.add(at), local.direction.normalize(), pc);
  }
  /** 当てる向き：押した所のまわり（型の大きさの範囲）の面の向きを均す。折れ目をまたいでも向きが急に変わらない */
  function normalAt(hit, size) {
    const n = hit.n, sum = n.clone().multiplyScalar(2), a = new THREE.Vector3(Math.abs(n.y) > 0.9 ? 1 : 0, Math.abs(n.y) > 0.9 ? 0 : 1, 0).cross(n).normalize(), b = n.clone().cross(a), back = n.clone().negate();
    for (let i = 0; i < 8; i++) { const f = i * Math.PI / 4, q = cast(hit.p.clone().addScaledVector(a, Math.cos(f) * size * 0.6).addScaledVector(b, Math.sin(f) * size * 0.6).addScaledVector(n, 0.15), back, hit.pc); if (q && q.n.dot(n) > 0.4) sum.add(q.n); }
    return sum.normalize();
  }

  // ---- 型を置く・変える ----
  /** パーツの座標の型 v を、当たった所 at へ */
  function placed(v, at) {
    const p = at.p.toArray(), n = normalAt(at, v.size).toArray();
    if (Math.abs(p[0]) < 0.006) { p[0] = 0; if (Math.abs(n[0]) < 0.05) n[0] = 0; }   // （真ん中の近くは、ちょうど真ん中に吸い付く）
    return { ...v, p, n, u: upOf(n), fl: false };
  }
  /** 型の範囲で、いちばん手前に見えているブロック（写し）の並び */
  function under(v, wide) {
    const F = frameOf(v), n = new THREE.Vector3(...F.n), back = n.clone().negate(), out = [], N = wide ? 2 : 0, X = wide ? Math.min(8, Math.max(2, Math.round(v.wide * 1.5))) : 0;
    for (let i = -X; i <= X; i++) for (let j = -N; j <= N; j++) {
      const o = new THREE.Vector3(...F.p).addScaledVector(new THREE.Vector3(...F.r), i / (X * 1.1 || 1) * v.size * v.wide).addScaledVector(new THREE.Vector3(...F.u), j / 2.2 * v.size).addScaledVector(n, v.size + 0.05), hits = [], q = cast(o, back, null, wide ? hits : null);
      // （すぐ下に重なっている板にも彫る：溝の底より浅い所にあると、そこで溝が埋まって見えた）
      for (const f of wide ? hits : q ? [q] : []) if (f.d < q.d + glob().depth * 1.5 && f.d < v.size * 2 + 0.1 && f.n.dot(n) > 0.3 && !out.some(x => x.pc === f.pc && x.k === f.k)) out.push(f);
    }
    return out;
  }
  /** 元の型 s（ブロック pc）の写し（左右・重なるブロック）を作り直す */
  function sync(pc, s) {
    if (s.g) for (const q of pieces()) if (q.suji) q.suji.stamps = q.suji.stamps.filter(x => x === s || x.g !== s.g);
    if (!s.all && !s.mir) { delete s.g; tidy(); return; }
    s.g ??= `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    const v = moveStamp(s, mat(pc)), near = (a, b) => Math.hypot(...a.p.map((x, i) => x - b.p[i])) < 1e-3;
    const put = (to, view, c) => { const t = { ...toBlock(view, to.pc, to.k), c }; if (!(to.pc.suji?.stamps ?? []).some(x => x.g === s.g && near(x, t))) bagOf(to.pc).stamps.push(t); };
    if (s.all) for (const to of under(v, true)) put(to, v, 'a');
    if (s.mir) { const w = moveStamp(v, MX); for (const to of under(w, s.all)) put(to, w, 'm'); }
    tidy();
  }
  const change = f => { const c = cur(); if (!c) return; const v = moveStamp(c.s, mat(c.pc)); f(v, c.s); delete v.ai; delete c.s.ai;   // （手で直した型は手の物：次に AI に頼んでも消えない）
    Object.assign(c.s, toBlock(v, c.pc)); sync(c.pc, c.s); choose(c.s); show(); };
  /** 型 v（パーツの座標）をブロック to に置く（あった型 s は、そこへ移す） */
  function drop(v, to, s = null) {
    const t = toBlock(v, to.pc, to.k); if (s) { delete t.ai; delete s.ai; for (const q of pieces()) if (q.suji) q.suji.stamps = q.suji.stamps.filter(x => x !== s); Object.assign(s, t); } else s = t;
    bagOf(to.pc).stamps.push(s); sync(to.pc, s); choose(s); return s;
  }
  function fresh(type) {
    const b = new THREE.Box3(); for (const pc of pieces()) if (can(pc)) for (const g of solidGeosOf(h.st().def, pc)) { if (!g.boundingBox) g.computeBoundingBox(); b.union(g.boundingBox); }
    const r = b.getSize(new THREE.Vector3()).toArray().sort((a, c) => c - a), o = lastOpt ?? {};
    return { type, p: [0, 0, 0], n: [0, 0, 1], size: Math.max(0.02, Math.round(Math.min(0.6, r[1] * 0.3) * 200) / 200), wide: 1, rot: 0, line: o.line ?? 0.007, keep: o.keep ?? true, cut: o.cut ?? 'box', through: false, ink: lastInk, mir: o.mir ?? true, all: o.all ?? true };
  }
  /** 変えた形を見せる（1 コマに 1 回） */
  const show = () => { soon ||= requestAnimationFrame(() => { soon = 0; if (sj()) { h.live(); drawMark(); } }); };
  const rubMark = () => { if (!mark) return; mark.parent?.remove(mark); mark.traverse(o => o.geometry?.dispose()); mark = null; };
  /** 選んだ型の枠の座標：v 型（パーツの座標）、half 型の半分の大きさ、pad 型から枠までの余白（画面でいつも 12 px）、at(x, y) 枠の -1〜1 の点、knob 回す丸、flat 縦の無い型（直線） */
  function boxNow() {
    const c = cur(); if (!c) return null; const v = moveStamp(c.s, mat(c.pc)), F = frameOf(v), [hx, hy] = HALF[v.type] ?? [1, 1], half = [hx * v.size * v.wide, hy * v.size];
    const far = h.camera.position.distanceTo(new THREE.Vector3(...F.p).applyMatrix4(h.holder.matrixWorld)), px = h.camera.isPerspectiveCamera ? 2 * far * Math.tan(h.camera.fov * Math.PI / 360) / (h.camera.zoom * h.canvas.clientHeight) : 0.001, pad = 12 * px / h.holder.getWorldScale(new THREE.Vector3()).x;
    const to = (x, y) => new THREE.Vector3(...F.p).addScaledVector(new THREE.Vector3(...F.r), x).addScaledVector(new THREE.Vector3(...F.u), y).addScaledVector(new THREE.Vector3(...F.n), 0.01), w = half[0] + pad, t = half[1] + pad;
    return { v, F, half, pad, px: pad / 12, flat: hy < 0.05, w, t, at: (x, y) => to(x * w, y * t), knob: to(0, t + pad * 2.2) };
  }
  const handsOf = b => (b.flat ? HAND.slice(0, 6) : HAND);
  function drawMark() {
    rubMark(); const b = boxNow(); if (!b || sj().ai) return;
    const line = (L, pts) => { const l = new L(new THREE.BufferGeometry().setFromPoints(pts), markMat); l.renderOrder = 10; return l; }, dots = (pts, m) => { const d = new THREE.Points(new THREE.BufferGeometry().setFromPoints(pts), m); d.renderOrder = 11; return d; };
    mark = new THREE.Group(); mark.add(line(THREE.LineLoop, HAND.slice(0, 4).map(q => b.at(...q))), line(THREE.Line, [b.at(0, 1), b.knob]), dots(handsOf(b).map(q => b.at(...q)), handMat), dots([b.knob], knobMat));
    mark.traverse(o => { o.userData.own = true; }); h.holder.add(mark);
  }
  h.orbit.addEventListener('change', () => { if (mark && !drag) drawMark(); });   // （寄る・引くと、枠の余白も画面に合わせ直す）
  /** 型の向き rot に合わせた 横・縦 */
  const turned = (v, [x, y]) => { const a = (v.rot ?? 0) * Math.PI / 180; return [x * Math.cos(a) + y * Math.sin(a), y * Math.cos(a) - x * Math.sin(a)]; };
  /** 選んだ型の枠の、画面のその所にある物：0〜7 HAND のハンドル、8 回す丸、9 枠の中（動かす）、-1 無し。枠の線より 4 px 中は、もう「動かす」 */
  function handAt(e) {
    const b = !sj()?.armed && !sj()?.ai && boxNow(); if (!b) return -1;
    const eye = h.holder.worldToLocal(h.camera.position.clone()).sub(new THREE.Vector3(...b.F.p)); if (eye.dot(new THREE.Vector3(...b.F.n)) <= 0) return -1;
    const at = onPlate(e, b.v), q = at && turned(b.v, at), touch = e.pointerType === 'touch', inner = 4 * b.px; if (q && Math.abs(q[0]) < b.w - inner && Math.abs(q[1]) < b.t - inner) return 9;
    const r = h.canvas.getBoundingClientRect(); let best = -1, bd = touch ? 26 : 14;
    [...HAND.map((q, i) => (b.flat && i > 5 ? null : b.at(...q))), b.knob].forEach((p, i) => { if (!p) return; const w = p.applyMatrix4(h.holder.matrixWorld).project(h.camera), d = Math.hypot(r.left + (w.x + 1) / 2 * r.width - e.clientX, r.top + (1 - w.y) / 2 * r.height - e.clientY); if (w.z < 1 && d < bd) { bd = d; best = i; } });
    return best;
  }
  /** 画面のその所の、型の板の上での位置（向き rot を掛ける前の、型の真ん中からの 横・縦） */
  function onPlate(e, v) {
    const r = h.canvas.getBoundingClientRect(), F = frameOf({ ...v, rot: 0 }), n = new THREE.Vector3(...F.n), p = new THREE.Vector3(...F.p);
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), h.camera);
    const l = ray.ray.clone().applyMatrix4(h.holder.matrixWorld.clone().invert()), q = l.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, p), new THREE.Vector3()); if (!q) return null;
    q.sub(p); return [q.dot(new THREE.Vector3(...F.r)), q.dot(new THREE.Vector3(...F.u))];
  }
  /** ハンドル k を引いた時の型：つかんだ時の型 v0・位置 q0 から（何度も掛け重ねない）。half：その時の型の半分の大きさ */
  function pulled(k, v0, half, q0, q) {
    const lim = (x, a, b) => Math.min(b, Math.max(a, x));
    if (k === 8) { const d = (Math.atan2(q[1], q[0]) - Math.atan2(q0[1], q0[0])) * 180 / Math.PI; return { rot: ((Math.round(((v0.rot ?? 0) + d) / 5) * 5 + 180) % 360 + 360) % 360 - 180 }; }
    const a = HAND[k].map((x, i) => x * half[i]), m0 = turned(v0, q0), m1 = turned(v0, q), b = a.map((x, i) => x + m1[i] - m0[i]), ratio = i => Math.max(0.01, b[i] / a[i]);
    if (k >= 6) { const size = lim(v0.size * ratio(1), 0.01, 0.6); return { size, wide: lim(v0.wide * v0.size / size, 0.3, WIDE) }; }
    if (k >= 4) return { wide: lim(v0.wide * ratio(0), 0.3, WIDE) };
    const size = lim(v0.size * Math.max(0.01, (a[0] * b[0] + a[1] * b[1]) / (a[0] * a[0] + a[1] * a[1])), 0.01, 0.6); return { size, ...(v0.keep === false ? { line: lim(v0.line * size / v0.size, 0.001, 0.06) } : {}) };
  }
  const values = () => { const c = cur(), v = c && moveStamp(c.s, mat(c.pc)); if (v) for (const [k, , , , , f] of ONE) { const el = $(`[data-one="${k}"]`); if (el) { el.value = v[k]; el.parentElement.querySelector('output').textContent = f(v[k]); } } };
  /** 当たった所 at の下にある型（いくつもあれば小さい方）。写しを押したら元の型と、どの写しか */
  function stampAt(at) {
    let best = null, size = Infinity; const p = new THREE.Vector3(...at.p.toArray()).applyMatrix4(new THREE.Matrix4().fromArray(mat(at.pc, at.k)).invert()).toArray();
    for (const s of at.pc.suji?.stamps ?? []) { const F = frameOf(s), q = p.map((x, i) => x - F.p[i]), d = a => Math.abs(a[0] * q[0] + a[1] * q[1] + a[2] * q[2]); if (d(F.r) < s.size * s.wide + 0.01 && d(F.u) < s.size + 0.01 && d(F.n) < s.size + 0.05 && s.size * s.wide < size) { size = s.size * s.wide; best = s; } }
    if (!best) return null;
    return best.c ? { s: all().find(x => x.s.g === best.g)?.s, c: best.c } : { s: best };
  }

  // ---- マウス・指 ----
  const stop = e => { h.orbit.enabled = false; h.canvas.setPointerCapture(e.pointerId); };
  /** 型 s をつかんで動かし始める（押した所と型の真ん中の、画面の上のずれを保つ）。inside：選んである型の枠の中を押した */
  function grab(e, s, flip, inside) {
    const v = moveStamp(s, mat(cur().pc)), p = new THREE.Vector3(...v.p); if (flip) p.x *= -1;
    const w = p.applyMatrix4(h.holder.matrixWorld).project(h.camera), r = h.canvas.getBoundingClientRect();
    drag = { s, flip, inside, id: e.pointerId, x: e.clientX, y: e.clientY, off: new THREE.Vector2(r.left + (w.x + 1) / 2 * r.width - e.clientX, r.top + (1 - w.y) / 2 * r.height - e.clientY) }; stop(e);
  }
  h.canvas.addEventListener('pointerdown', e => {
    const q = sj(); if (!q || e.button !== 0) return;
    const k = handAt(e);
    if (k === 9) { grab(e, cur().s, false, true); return; }
    if (k >= 0) { const b = boxNow(), q0 = onPlate(e, b.v); if (q0) { drag = { s: cur().s, hand: k, v0: b.v, half: b.half, q0, id: e.pointerId, x: e.clientX, y: e.clientY }; stop(e); return; } }
    const at = hitAt(e); if (!at) return;
    if (q.armed) { const s = drop(placed(fresh(q.armed), at), at); q.armed = null; drag = { s, id: e.pointerId, off: new THREE.Vector2(), fresh: true, moved: true }; stop(e); show(); panel(); return; }
    const got = stampAt(at); if (!got?.s) { drag = { none: true, x: e.clientX, y: e.clientY, id: e.pointerId }; return; }
    q.ai = false; choose(got.s); const c = cur(), v = moveStamp(c.s, mat(c.pc)), p = new THREE.Vector3(...v.p), flip = got.c === 'm' || (at.p.x * v.p[0] < 0 && p.distanceTo(at.p) > v.size * (v.wide + 1)); if (flip) p.x *= -1;
    grab(e, got.s, flip); drawMark(); panel();
  }, true);
  h.canvas.addEventListener('pointermove', e => {
    if (sj() && !drag && !e.buttons) { const k = handAt(e); h.canvas.style.cursor = k < 0 ? '' : k === 8 ? 'grab' : k === 9 ? 'move' : 'pointer'; }
    if (!sj() || !drag || drag.none || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
    drag.moved = true; ghostAt = e; drag.wait ||= requestAnimationFrame(() => { if (!drag) return; drag.wait = 0; follow(); });
  }, true);
  function follow() {
    if (drag.hand >= 0) { const e = ghostAt, q = e && onPlate(e, drag.v0); ghostAt = null; if (q) { const to = pulled(drag.hand, drag.v0, drag.half, drag.q0, q); change(w => Object.assign(w, to)); values(); } return; }
    const at = ghostAt && hitAt({ clientX: ghostAt.clientX + drag.off.x, clientY: ghostAt.clientY + drag.off.y }); ghostAt = null; if (!at) return;
    const c = cur(); if (!c) return;
    let v = placed(moveStamp(c.s, mat(c.pc)), at);
    if (drag.flip) { const w = moveStamp(v, MX), to = under(w, false)[0]; if (!to) return; v = { ...w, u: upOf(w.n), fl: false }; drop(v, to, c.s); } else drop(v, at, c.s);
    show();
  }
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; if (d.wait) { cancelAnimationFrame(d.wait); d.wait = 0; if (sj()) follow(); } drag = null; h.orbit.enabled = true; if (!sj()) return;
    if (d.none) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4 && sj().si >= 0) { sj().pi = sj().si = -1; drawMark(); panel(); } return; }
    if (d.inside && !d.moved) { const at = hitAt(e), got = at && stampAt(at); if (got?.s && got.s !== d.s) choose(got.s); drawMark(); }   // （動かさずに離したら、その下にある小さい型を選ぶ）
    if (d.moved) { h.live(); drawMark(); h.commit(); } panel();
  };
  h.canvas.addEventListener('pointerup', end, true); h.canvas.addEventListener('pointercancel', end, true);

  // ---- 右の欄 ----
  const sliders = (list, o, tag) => list.map(([k, l, a, b, s, f]) => `<label class="sjr"><span>${l}</span><input type="range" data-${tag}="${k}" min="${a}" max="${b}" step="${s}" value="${o[k]}"><output>${f(o[k])}</output></label>`).join('');
  const chk = (id, on, text, tip = '') => `<label class="sjck" title="${tip}"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}>${text}</label>`;
  function panel() {
    const q = sj(); if (!q) return;
    if (!document.getElementById('sjCss')) document.head.insertAdjacentHTML('beforeend', `<style id="sjCss">${CSS}</style>`);
    if (q.ai) { AI.panel(); return; }
    const c = cur(), list = all(), v = c && moveStamp(c.s, mat(c.pc)), g = glob(), auto = v && (v.ink ?? null) === null;
    const roll = $('.sjpal')?.scrollTop ?? rolled;
    h.E.right.innerHTML = `<h2>スジボリ</h2>
      <div class="pebar"><button id="sjAi" title="AI が、どこに何を彫るかを考える">AI におまかせ</button></div>
      <div class="hint">${q.armed ? '彫りたい面を押すと、そこに置きます（Esc でやめる）' : '型を選んで、彫りたい面を押す。枠の中を引っぱると動く。枠の四隅で拡大縮小、辺で伸ばす、上の丸で回す'}</div>
      <div class="sjpal">${KINDS.map(k => `<h3>${k}</h3>${STENCILS.filter(s => s.kind === k).map(s => `<button data-t="${s.id}" class="${q.armed === s.id ? 'on' : ''}">${svg(s)}${s.name}</button>`).join('')}`).join('')}</div>
      <h2>置いた型</h2><div class="sjlist">${list.length ? list.map((x, i) => `<button data-i="${i}" class="${c?.s === x.s ? 'on' : ''}"><span>${nameOf[x.s.type] ?? '？'}</span><i>${esc(ownName(x.pc.name ?? ''))}</i></button>`).join('') : '<div class="hint">まだありません</div>'}</div>
      ${v ? `<h2>選んだ型</h2>${sliders(ONE, v, 'one')}
        ${chk('sjKeep', v.keep !== false, '大きさを変えても線の太さは同じ')}
        <div class="row"><label>彫り方</label><select id="sjCut" ${v.through ? 'disabled' : ''}>${[['box', '垂直'], ['trap', '多角形（台形）'], ['v', '多角形（V 字）']].map(([k, t]) => `<option value="${k}" ${(v.cut ?? 'box') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        ${chk('sjThrough', v.through, '裏まで抜く（穴にする）')}${chk('sjMir', c.s.mir, '左右にも彫る')}${chk('sjAll', c.s.all, '重なるブロック全部に彫る')}
        <h2>墨の色</h2><div class="sjink">${INKS.map(([k, n], i) => `<button data-ink="${i}" title="${n}" aria-label="${n}" class="${(v.ink ?? null) === k ? 'on' : ''}" ${k ? `style="background:${k}"` : ''}>${k ? '' : '自動'}</button>`).join('')}</div>
        <div class="row"><label>好きな色</label><input type="color" id="sjAny" class="${!auto && !INKS.some(k => k[0] === v.ink) ? 'on' : ''}" value="${v.ink ?? '#101216'}"><button id="sjInkAll" class="small">全部の型をこの色に</button></div>
        <div class="pebar"><button id="sjDup">複製</button><button id="sjDel" title="選んだ型を消す（Delete）">消す</button></div>` : ''}
      <h2>全体</h2>${sliders(ALL, g, 'glob')}${chk('sjInk', !g.flat, '溝に墨を流す（スミ入れ）')}
      <div class="pebar"><button id="sjEnd" class="acc">スジボリを終える</button></div>`;
    { const el = $('.sjpal'); el.scrollTop = rolled = roll; el.onscroll = () => { rolled = el.scrollTop; }; }
    const R = h.E.right;
    for (const el of R.querySelectorAll('[data-t]')) el.onclick = () => { q.armed = q.armed === el.dataset.t ? null : el.dataset.t; panel(); };
    for (const el of R.querySelectorAll('[data-i]')) el.onclick = () => { choose(list[+el.dataset.i].s); q.armed = null; drawMark(); panel(); };
    const text = (el, L, k) => { el.parentElement.querySelector('output').textContent = L.find(x => x[0] === k)[5](+el.value); };
    for (const el of R.querySelectorAll('[data-one]')) {
      const k = el.dataset.one;
      el.oninput = () => { text(el, ONE, k); change((w, s) => { if (k === 'size' && s.keep === false) w.line = Math.min(0.06, Math.max(0.001, w.line * +el.value / w.size)); w[k] = +el.value; }); if (k === 'size') { const l = $('[data-one="line"]'), now = cur() && moveStamp(cur().s, mat(cur().pc)); if (l && now) { l.value = now.line; text(l, ONE, 'line'); } } if (k === 'line') lastOpt = { ...optOf(), line: +el.value }; };
      el.onchange = () => done();
    }
    for (const el of R.querySelectorAll('[data-glob]')) { el.oninput = () => { text(el, ALL, el.dataset.glob); g[el.dataset.glob] = +el.value; spread(); show(); }; el.onchange = () => done(); }
    $('#sjInk').onchange = e => { g.flat = !e.target.checked; spread(); done(); };
    $('#sjAi').onclick = () => { q.ai = true; q.armed = null; q.pi = q.si = -1; drawMark(); AI.open(); };
    $('#sjEnd').onclick = () => close();
    if (!v) return;
    const set = (id, k) => { $(id).onchange = e => { change(w => { w[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; }); lastOpt = optOf(); done(); }; };
    set('#sjKeep', 'keep'); set('#sjCut', 'cut'); set('#sjThrough', 'through'); set('#sjMir', 'mir'); set('#sjAll', 'all');
    const ink = (k, end) => { lastInk = k; change(w => { w.ink = k; }); if (g.flat) { g.flat = false; spread(); } if (end) done(); };
    for (const el of R.querySelectorAll('[data-ink]')) el.onclick = () => ink(INKS[+el.dataset.ink][0], true);
    $('#sjAny').oninput = e => ink(e.target.value, false); $('#sjAny').onchange = e => ink(e.target.value, true);
    $('#sjInkAll').onclick = () => { const k = cur().s.ink ?? null; for (const pc of pieces()) for (const s of pc.suji?.stamps ?? []) s.ink = k; done(); };
    $('#sjDel').onclick = remove;
    $('#sjDup').onclick = () => { const w = moveStamp(cur().s, mat(cur().pc)), F = frameOf({ ...w, rot: 0 }); delete w.g; delete w.ai; const to = under({ ...w, p: w.p.map((x, i) => x - F.u[i] * w.size * 0.8) }, false)[0] ?? { pc: cur().pc, k: 0, p: new THREE.Vector3(...w.p), n: new THREE.Vector3(...w.n) }; drop(placed(w, to), to); done(); };
  }
  const optOf = () => { const s = cur()?.s; return s ? { line: moveStamp(s, mat(cur().pc)).line, keep: s.keep, cut: s.cut, mir: s.mir, all: s.all } : lastOpt; };
  const spread = () => { const { depth, margin, flat } = glob(); for (const pc of pieces()) if (pc.suji) Object.assign(pc.suji, { depth, margin, flat }); };
  function done() { h.live(); drawMark(); h.commit(); panel(); }
  function remove() {
    const c = cur(); if (!c) return;
    for (const pc of pieces()) if (pc.suji) pc.suji.stamps = pc.suji.stamps.filter(x => x !== c.s && (!c.s.g || x.g !== c.s.g));
    tidy(); sj().pi = sj().si = -1; done();
  }
  const AI = sujiAi({ h, cast, normalAt, back: () => { sj().ai = false; panel(); },
    aiStamps: () => all().filter(x => x.s.ai).map(x => x.s.ai),
    /** AI の答えの型を置く。前に AI が置いた物と入れ替え、元に戻すは 1 回で */
    put(list) {
      for (const pc of pieces()) if (pc.suji) pc.suji.stamps = pc.suji.stamps.filter(x => !x.ai); tidy();
      for (const { v, at } of list) drop(v, at); sj().pi = sj().si = -1; h.live(); drawMark(); h.commit();
    } });
  function open() { const s = h.st(); s.sj = { armed: null, pi: -1, si: -1 }; const pc = pieces()[s.sel]; if (pc && hasSuji(pc)) { s.sj.pi = s.sel; s.sj.si = Math.max(0, pc.suji.stamps.findIndex(x => !x.c)); } h.refresh(); }
  function close() { h.st().sj = null; drag = null; h.orbit.enabled = true; rubMark(); h.canvas.style.cursor = ''; h.refresh(); }
  return { open, close, panel, drawMark, ai: AI,
    /** 元に戻した後：選んだ型・深さの控えを、戻した物に合わせる */
    restored() { const q = sj(); if (!q) return; q.g = null; if (!cur() || cur().s.c) q.pi = q.si = -1; if (q.ai) AI.refresh(); },
    /** キー：Esc は 置くのをやめる → 選ぶのをやめる → 終える。Delete は型を消す（ブロックは消さない） */
    key(k) { const q = sj(); if (k === 'delete') { remove(); return true; } if (k !== 'escape') return ['w', 'e', 'r', 'x', '1', '2', '3', '4'].includes(k); if (q.ai) q.ai = false; else if (q.armed) q.armed = null; else if (q.si >= 0) q.pi = q.si = -1; else { close(); return true; } drawMark(); panel(); return true; } };
}
