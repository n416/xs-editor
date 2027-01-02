// パーツエディタの「スジボリ」[依頼主 2027-01-01「スジボリをする機能を追加したい」「組み込みを始めて」]：型を選んで面を押すと、そこに溝を彫る。
// 型は引っぱって動かせて、大きさ・横の伸び・向き・線の太さ・彫り方・裏まで抜く・墨の色を変えられる。彫る計算は suji.js、型の中身は suji-frame.js。
// 右の欄がスジボリ用に替わる。1 つの型 s は、彫るブロックの pc.suji.stamps に入る。「左右にも」「重なるブロック全部に」の写しは、同じ組 g の型（c の印）で、
// 元の型を変えるたびに作り直す。画面の数字はパーツの座標での物（ブロックを伸ばしてあっても、見えている大きさ）
import * as THREE from 'three';
import { STENCILS } from './suji-stencils.js';
import { frameOf, moveStamp, backStamp, upOf } from './suji-frame.js';
import { HIGH0, SUJI0, facesIn, hasSuji } from './suji.js';
import { OFF0, canThin, cutAt, link, thinnest, normPath, offPath, pickOn, segDist3, segsOf } from './suji-pen.js';
import { drawn, isSub, kindOf, solidGeosOf, sujiMat } from './partgeo.js';
import { own as ownName } from './words.js';
import { sujiAi } from './v2-sujiai.js';

const INKS = [[null, 'おまかせ（パーツの色を暗く）'], ['#101216', '黒'], ['#4a4f58', '灰色'], ['#4b2f1e', '茶色'], ['#9c1f1f', '赤'], ['#1d3f8f', '青'], ['#d8a21c', '黄'], ['#e8edf4', '白']];
const cm = v => (v * 600).toFixed(1) + ' cm', pct = v => Math.round(v * 100) + '%';
const WIDE = 8;   // 横の伸びの上限（長い直線のため）[独自]
/** 型の半分の大きさ（真ん中から、いちばん遠い所まで）。直線は縦 0 */
const HALF = Object.fromEntries(STENCILS.map(s => { const p = [...(s.lines ?? []).flatMap(l => l.pts), ...(s.fills ?? []).flat()]; return [s.id, [0, 1].map(k => Math.max(...p.map(q => Math.abs(q[k]))))]; }));
const ONE = [['size', '大きさ', 0.02, 0.6, 0.005, v => (v * 12).toFixed(1) + ' m'], ['wide', '横の伸び', 0.3, WIDE, 0.05, pct], ['rot', '向き', -180, 180, 5, v => Math.round(v) + '°'], ['line', '線の太さ', 0.002, 0.03, 0.001, cm]];
const PEN = [['off', '辺からの距離', 0, 0.15, 0.002, cm], ONE[3]], UP = ['high', '高さ', 0.002, 0.06, 0.001, cm];   // 連続線の欄・盛る高さ
const TIP = '選んだ型は Ctrl+C でコピー、Ctrl+V ですぐ隣に貼れる';
const isPath = s => s?.type === 'path', onesOf = v => [...(isPath(v) ? PEN.filter(x => x[0] !== 'off' || v.pts.some(q => q.m)) : ONE), ...(v.cut === 'up' ? [UP] : [])];
const ALL = [['depth', '深さ', 0.002, 0.025, 0.001, cm], ['margin', '縁の余白', 0.002, 0.06, 0.002, cm]];
const KINDS = [...new Set(STENCILS.map(s => s.kind))], nameOf = { path: '連続線', ...Object.fromEntries(STENCILS.map(s => [s.id, s.name])) }, MX = new THREE.Matrix4().makeScale(-1, 1, 1).elements;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const svg = s => { const pt = q => q.map(([x, y]) => `${(x * 46 + 50).toFixed(1)},${(50 - y * 46).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${(s.lines ?? []).map(l => `<${l.closed ? 'polygon' : 'polyline'} points="${pt(l.pts)}" fill="none" stroke="currentColor" stroke-width="${4 * (l.k ?? 1)}"/>`).join('')}${(s.fills ?? []).map(f => `<polygon points="${pt(f)}" fill="currentColor"/>`).join('')}</svg>`; };
const CSS = `.sjck { display: flex; gap: 8px; align-items: center; margin: 6px 0; } .sjpal { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 3px; max-height: 50vh; overflow-y: auto; } .sjpal h3 { grid-column: 1 / -1; margin: 4px 0 0; font-size: 12px; font-weight: normal; opacity: .7; } .sjpal button { padding: 2px 1px 3px; font-size: 10px; line-height: 1.2; } .sjpal svg { display: block; width: 100%; height: 32px; margin-bottom: 1px; }
.sjpal button.on, .sjlist button.on { background: #2b4a6f; border-color: #6aa6e6; } .sjlist button { display: flex; width: 100%; justify-content: space-between; gap: 8px; margin: 3px 0; text-align: left; } .sjlist i { font-style: normal; opacity: .65; font-size: 12px; }
.sjpen { width: 100%; margin: 2px 0 6px; padding: 8px; } .sjpen.on { background: #2b4a6f; border-color: #6aa6e6; } .sjr { display: grid; grid-template-columns: 62px 1fr 52px; gap: 8px; align-items: center; margin: 6px 0; } .sjr input { width: 100%; } .sjr output { text-align: right; font-size: 12px; font-variant-numeric: tabular-nums; opacity: .8; }
.sjink { display: grid; grid-template-columns: repeat(8, 1fr); gap: 4px; } .sjink button { height: 26px; padding: 0; font-size: 10px; } .sjink button.on, #sjAny.on { outline: 2px solid #6aa6e6; outline-offset: 1px; } #sjAny { width: 44px; height: 26px; padding: 1px; }
#saPic { display: block; width: 100%; border-radius: 4px; margin: 4px 0; } #saWish, #saText { width: 100%; resize: vertical; } .sjmsg { padding: 7px 9px; border-radius: 5px; margin: 6px 0; font-size: 13px; line-height: 1.5; } .sjmsg.ok { background: #1f4a35; } .sjmsg.ng { background: #5a2a2a; }`;

/** h（v2-partedit.js が渡す）：{ st() 今の状態, E 画面の入れ物, holder パーツの座標の入れ物, canvas, camera, orbit, note, meshes() 押せるメッシュ, live(), commit(), refresh() } */
export function sujiEditor(h) {
  const ray = new THREE.Raycaster(), probe = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), $ = s => h.E.right.querySelector(s);
  const markMat = new THREE.LineBasicMaterial({ color: 0xffb347, depthTest: false, transparent: true });
  // 枠のハンドル：四隅（拡大縮小）・辺の真ん中（横だけ・縦だけ）・上の丸（回す）。画面での大きさはいつも同じ
  const HAND = [[-1, -1], [1, -1], [1, 1], [-1, 1], [1, 0], [-1, 0], [0, 1], [0, -1]], knobMap = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.beginPath(); x.arc(16, 16, 15, 0, 7); x.fill(); return new THREE.CanvasTexture(c); })();
  const handMat = new THREE.PointsMaterial({ color: 0xffb347, size: 11, sizeAttenuation: false, depthTest: false, transparent: true }), knobMat = new THREE.PointsMaterial({ color: 0x6ad0ff, size: 15, sizeAttenuation: false, depthTest: false, transparent: true, map: knobMap, alphaTest: 0.5 });
  let rolled = 0, penSoon = 0, drag = null, mark = null, lastInk = null, lastOpt = null, soon = 0, ghostAt = null;
  const sj = () => h.st()?.sj ?? null, pieces = () => h.st().def.pieces, inv = M => new THREE.Matrix4().fromArray(M).invert().elements;
  const can = pc => drawn(pc) && !isSub(pc) && kindOf(pc) !== 'mesh' && !pc.blockout;
  /** ブロックの型の座標 → パーツの座標（写し k） */
  const mat = (pc, k = 0) => new THREE.Matrix4().makeTranslation(...(pc.pos ?? [0, 0, 0])).multiply(sujiMat(pc, k)).elements;
  /** パーツの座標の型 v を、ブロックの座標に（戻すとちょうど v） */
  const toBlock = (v, pc, k = 0) => { const M = mat(pc, k); return backStamp(v, inv(M), M); };
  /** 選んだ型を、どの写しの座標で見るか（連続線は、押した側で描く） */
  const vk = s => (isPath(s) ? sj().k ?? 0 : 0), viewOf = c => moveStamp(c.s, mat(c.pc, vk(c.s)));
  const cur = () => { const q = sj(), pc = q && pieces()[q.pi], s = pc?.suji?.stamps?.[q.si]; return s ? { pc, s } : null; };
  const all = () => pieces().flatMap((pc, pi) => (pc.suji?.stamps ?? []).map((s, si) => ({ pc, s, pi, si }))).filter(x => !x.s.c);
  const glob = () => { const q = sj(); return q.g ??= { ...SUJI0, flat: false, ...(({ depth, margin, flat }) => ({ ...(depth ? { depth } : {}), ...(margin ? { margin } : {}), flat: !!flat }))(pieces().find(hasSuji)?.suji ?? {}) }; };
  const bagOf = pc => (pc.suji ??= { ...glob(), stamps: [] });
  const tidy = () => { for (const pc of pieces()) if (pc.suji && !pc.suji.stamps.length) delete pc.suji; };
  const choose = s => { const q = sj(); q.pi = q.si = q.pt = -1; pieces().forEach((pc, i) => { const k = pc.suji?.stamps.indexOf(s) ?? -1; if (k >= 0) { q.pi = i; q.si = k; } }); };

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
  function hitAt(e, slack = 0) {
    if (slack) { for (const [x, y] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) { const t = hitAt({ clientX: e.clientX + x * slack, clientY: e.clientY + y * slack }); if (t) return t; } return null; }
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
    if (s.mir && isPath(s)) { const w = moveStamp(v, MX), n = new THREE.Vector3(...w.n), q = cast(new THREE.Vector3(...w.p).addScaledVector(n, 0.03), n.clone().negate(), pc), to = q && Math.abs(q.d - 0.03) < 0.02 ? [q] : under(w, false); for (const t of to) put(t, w, 'm'); }
    else if (s.mir) { const w = moveStamp(v, MX); for (const to of under(w, s.all)) put(to, w, 'm'); }
    tidy();
  }
  const change = f => { const c = cur(); if (!c) return; const v = viewOf(c), pt = sj().pt; f(v, c.s); delete v.ai; delete c.s.ai;   // （手で直した型は手の物：次に AI に頼んでも消えない）
    Object.assign(c.s, toBlock(v, c.pc, vk(c.s))); sync(c.pc, c.s); choose(c.s); sj().pt = pt; show(); };
  /** 型 v（パーツの座標）をブロック to に置く（あった型 s は、そこへ移す） */
  function drop(v, to, s = null) {
    const t = toBlock(v, to.pc, to.k); if (s) { delete t.ai; delete s.ai; for (const q of pieces()) if (q.suji) q.suji.stamps = q.suji.stamps.filter(x => x !== s); Object.assign(s, t); } else s = t;
    bagOf(to.pc).stamps.push(s); sync(to.pc, s); choose(s); return s;
  }
  function fresh(type) {
    const b = new THREE.Box3(); for (const pc of pieces()) if (can(pc)) for (const g of solidGeosOf(h.st().def, pc)) { if (!g.boundingBox) g.computeBoundingBox(); b.union(g.boundingBox); }
    const r = b.getSize(new THREE.Vector3()).toArray().sort((a, c) => c - a), o = lastOpt ?? {};
    return { type, p: [0, 0, 0], n: [0, 0, 1], size: Math.max(0.02, Math.round(Math.min(0.6, r[1] * 0.3) * 200) / 200), wide: 1, rot: 0, line: o.line ?? 0.007, keep: o.keep ?? true, cut: o.cut ?? 'box', through: false, ink: o.cut === 'up' ? null : lastInk, ...(o.high ? { high: o.high } : {}), mir: o.mir ?? true, all: o.all ?? true };
  }
  /** 変えた形を見せる（1 コマに 1 回） */
  const show = () => { soon ||= requestAnimationFrame(() => { soon = 0; if (sj()) { h.live(); drawMark(); } }); };
  const rubMark = () => { if (!mark) return; mark.parent?.remove(mark); mark.traverse(o => o.geometry?.dispose()); mark = null; };
  /** 選んだ型の枠の座標：v 型（パーツの座標）、half 型の半分の大きさ、pad 型から枠までの余白（画面でいつも 12 px）、at(x, y) 枠の -1〜1 の点、knob 回す丸、flat 縦の無い型（直線） */
  function boxNow() {
    const c = cur(); if (!c || isPath(c.s)) return null; const v = moveStamp(c.s, mat(c.pc)), F = frameOf(v), [hx, hy] = HALF[v.type] ?? [1, 1], half = [hx * v.size * v.wide, hy * v.size];
    const far = h.camera.position.distanceTo(new THREE.Vector3(...F.p).applyMatrix4(h.holder.matrixWorld)), px = h.camera.isPerspectiveCamera ? 2 * far * Math.tan(h.camera.fov * Math.PI / 360) / (h.camera.zoom * h.canvas.clientHeight) : 0.001, pad = 12 * px / h.holder.getWorldScale(new THREE.Vector3()).x;
    const to = (x, y) => new THREE.Vector3(...F.p).addScaledVector(new THREE.Vector3(...F.r), x).addScaledVector(new THREE.Vector3(...F.u), y).addScaledVector(new THREE.Vector3(...F.n), 0.01), w = half[0] + pad, t = half[1] + pad;
    return { v, F, half, pad, px: pad / 12, flat: hy < 0.05, w, t, at: (x, y) => to(x * w, y * t), knob: to(0, t + pad * 2.2) };
  }
  // ---- 連続線 ----
  const penDot = new THREE.PointsMaterial({ color: 0xffb347, size: 10, sizeAttenuation: false, depthTest: false, transparent: true }), penMid = new THREE.PointsMaterial({ color: 0xffb347, size: 6, sizeAttenuation: false, depthTest: false, transparent: true, opacity: 0.75 }), penHot = new THREE.LineBasicMaterial({ color: 0x6ad0ff, depthTest: false, transparent: true });
  const V3 = (p, n, up = 0.004) => new THREE.Vector3(...p).addScaledVector(new THREE.Vector3(...n), up), pathNow = () => { const c = cur(); return c && isPath(c.s) ? viewOf(c) : null; };
  const lineOf = (pts, m) => { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), m); l.renderOrder = 10; l.userData.own = true; return l; }, dotsOf = (pts, m) => { const d = new THREE.Points(new THREE.BufferGeometry().setFromPoints(pts), m); d.renderOrder = 11; d.userData.own = true; return d; };
  /** パーツの座標の点 → 画面の点 */
  const onScreen = p => { const r = h.canvas.getBoundingClientRect(), w = new THREE.Vector3(...p).applyMatrix4(h.holder.matrixWorld).project(h.camera); return [r.left + (w.x + 1) / 2 * r.width, r.top + (1 - w.y) / 2 * r.height]; };
  function pxTo(e, a, b) { const [x, y] = onScreen(a); if (!b) return Math.hypot(x - e.clientX, y - e.clientY); const [u, v] = onScreen(b), dx = u - x, dy = v - y, t = Math.max(0, Math.min(1, ((e.clientX - x) * dx + (e.clientY - y) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x + dx * t - e.clientX, y + dy * t - e.clientY); }
  /** 押した所 at で拾う物（パーツの座標）：辺の線（2 点）か、角・面の上の点（1 点）。one：点だけ */
  function pickAt(e, at, off, one) {
    const at0 = at.pc.pos ?? [0, 0, 0], sub = p => p.map((x, i) => x - at0[i]), out = p => p.map((x, i) => x + at0[i]), g = solidGeosOf(h.st().def, at.pc)[at.k], p = at.p.toArray(), n = at.n.toArray();
    const got = pickOn(facesIn(g), sub(p), n, off, (a, b) => pxTo(e, out(a), b && out(b)), e.pointerType === 'touch' ? 28 : 16), give = q => ({ ...q, p: out(q.p), b: out(q.b) });
    if (!one && got.edge) return got.edge.map(give); return [got.corner ? give(got.corner) : { p, n }];
  }
  /** 画面のその所にある、選んだ線の点：0〜 点、100〜 区間の真ん中（引くと点が増える）、-1 無し */
  function ptAt(e) { const v = pathNow(); if (!v || sj().ai || sj().armed) return -1; let best = -1, bd = e.pointerType === 'touch' ? 24 : 11; v.pts.forEach((q, i) => { const d = pxTo(e, q.p); if (d < bd) { bd = d; best = i; } }); if (best < 0 && !sj().pen) segsOf(v).forEach(([a, b], i) => { const d = pxTo(e, a.p.map((x, k) => (x + b.p[k]) / 2)); if (d < bd) { bd = d; best = 100 + i; } }); return best; }
  const penOff = () => pathNow()?.off ?? lastOpt?.off ?? OFF0;
  /** 線を描いている間に押した */
  function penDown(e) {
    const q = sj(), now = q.pen.live ? pathNow() : null;
    if (now && now.pts.length > 2 && pxTo(e, now.pts[0].p) < 11) { change(w => { w.closed = true; normPath(w); }); q.pen.live = false; done(); return; }   // 始まりの点を押す：輪にして終える
    const at = hitAt(e, 6); if (!at) return;
    const same = now && cur().pc === at.pc && vk(cur().s) === at.k, wait = q.pen.wait?.pc === at.pc && q.pen.wait.k === at.k ? [q.pen.wait.pt] : [], got = link(same ? now.pts : wait, pickAt(e, at, penOff(), e.shiftKey));
    if (got.pts.length < 2) { q.pen = { live: false, wait: { pc: at.pc, k: at.k, pt: got.pts[0] } }; q.pi = q.si = q.pt = -1; drawMark(); panel(); return; }
    if (same) change(w => { w.pts = got.pts; if (got.closed) w.closed = true; normPath(w); });
    else { const v = normPath({ ...fresh('path'), all: false, off: penOff(), pts: got.pts }), s = toBlock(v, at.pc, at.k); q.k = at.k; bagOf(at.pc).stamps.push(s); sync(at.pc, s); choose(s); }
    q.pen = { live: !got.closed, wait: null }; done();
  }
  /** 押す前の見本：拾う辺・点と、つながり方 */
  let ghost = null; const rubGhost = () => { if (!ghost) return; ghost.parent?.remove(ghost); ghost.traverse(o => o.geometry?.dispose()); ghost = null; };
  function drawGhost(e) {
    rubGhost(); const q = sj(); if (!q?.pen) return; const at = hitAt(e, 6); if (!at) return;
    const got = pickAt(e, at, penOff(), e.shiftKey), now = q.pen.live ? pathNow() : null, same = now && cur().pc === at.pc && vk(cur().s) === at.k, have = same ? now.pts : q.pen.wait?.pc === at.pc && q.pen.wait.k === at.k ? [q.pen.wait.pt] : [], l = link(have, got);
    ghost = new THREE.Group(); if (have.length && l.pts.length > 1) ghost.add(lineOf([...l.pts, ...(l.closed ? [l.pts[0]] : [])].map(t => V3(t.p, t.n)), markMat));
    ghost.add(got.length > 1 ? lineOf(got.map(t => V3(t.p, t.n)), penHot) : dotsOf([V3(got[0].p, got[0].n)], knobMat)); h.holder.add(ghost);
  }
  /** 点 i を、画面のその所へ */
  function movePt(e, i) { const c = cur(), at = hitAt(e); if (!at || at.pc !== c.pc || at.k !== vk(c.s)) return; const [t] = pickAt(e, at, c.s.off ?? OFF0, true); change(w => { w.pts[i] = t; normPath(w); }); }
  // ---- コピーと貼り付け [依頼主 2027-01-02「コピピできるように」「ペーストしたらすぐ隣に並ぶように」] ----
  let clip = null; const GAP = 0.01;   // となりとの間 [独自]
  const copy = () => { const c = cur(); if (!c) return false; clip = { s: c.s, v: structuredClone(viewOf(c)), def: h.st().def, k: vk(c.s) }; for (const k of ['g', 'c', 'ai']) delete clip.v[k]; panel(); return true; };
  /** 型 v を、向き d へ動かして、面の上に載せ直した物。載らなければ null。{ v, to 載せるブロック } */
  function moved(v, d, only, loose) {
    const n = new THREE.Vector3(...v.n), back = n.clone().negate(), on = (p, pc) => { const q = cast(new THREE.Vector3(...p).add(new THREE.Vector3(...d)).addScaledVector(n, 0.1), back, pc); return q && q.n.dot(n) > 0.3 && Math.abs(q.d - 0.1) < 0.06 + v.size * 0.3 ? q : null; };
    if (isPath(v)) { const pts = v.pts.map(t => on(t.p, only)); if (pts.some(q => !q || q.k !== pts[0]?.k)) return null; return { v: normPath({ ...v, pts: pts.map(q => ({ p: q.p.toArray(), n: q.n.toArray() })) }), to: pts[0] }; }
    const to = on(v.p); if (!to) return null; const F = frameOf(v), [x, y] = HALF[v.type] ?? [1, 1];
    if (!loose) for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) if (!on(v.p.map((t, i) => t + F.r[i] * a * x * v.size * v.wide + F.u[i] * b * y * v.size))) return null;
    return { v: { ...v, p: to.p.toArray(), n: to.n.dot(n) > 0.9999 ? v.n : normalAt(to, v.size).toArray() }, to };   // （向き u はそのまま：並べた時にそろう）
  }
  /** すぐ隣の空いた所へ貼る：右へ順に、面が終わったら左、下、上。隣に入る所が無ければ、少しずらして重ねる */
  function paste() {
    if (!clip) return false; const src = clip.def === h.st().def && pieces().find(pc => pc.suji?.stamps.includes(clip.s)), at = src ? moveStamp(clip.s, mat(src, clip.k)) : clip.v;
    const v = { ...structuredClone(clip.v), p: at.p, n: at.n, u: at.u, fl: at.fl, ...(isPath(at) ? { pts: structuredClone(at.pts) } : {}) }, F = frameOf(v);
    const span = a => { const k = isPath(v) ? v.pts.map(t => t.p.reduce((s, x, i) => s + (x - v.p[i]) * a[i], 0)) : null, [x, y] = HALF[v.type] ?? [1, 1]; return (k ? Math.max(...k) - Math.min(...k) : 2 * (a === F.r ? x * v.size * v.wide : y * v.size)) + v.line + GAP; }, wr = span(F.r), wu = span(F.u), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
    const others = pieces().flatMap(pc => (pc.suji?.stamps ?? []).filter(s => s.type === v.type).flatMap(s => solidGeosOf(h.st().def, pc).map((_, k) => moveStamp(s, mat(pc, k)).p))), free = p => !others.some(o => { const d = o.map((x, i) => x - p[i]); return Math.abs(dot(d, F.r)) < wr * 0.6 && Math.abs(dot(d, F.u)) < wu * 0.6 && Math.abs(dot(d, F.n)) < 0.1; });
    // （ほかのパーツでコピーした型：画面の真ん中に見えている面へ）
    if (clip.def !== h.st().def && !isPath(v)) { const r = h.canvas.getBoundingClientRect(), to = hitAt({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }, 60); if (to) { const w = placed(v, to), s = drop(w, to); clip = { ...clip, s, v: w, def: h.st().def, k: 0 }; sj().armed = null; penOff2(); done(); return true; } }
    const only = isPath(v) ? src || (clip.def === h.st().def ? null : undefined) : null, go = (a, l, loose) => { const t = moved(v, a.map(x => x * l), only, loose); return t && (loose || free(t.v.p)) ? t : null; }; let got = null;
    for (const [a, w] of [[F.r, wr], [F.r, -wr], [F.u, -wu], [F.u, wu]]) for (let i = 1; i <= 20 && !got; i++) { got = go(a, w * i); if (!got && !moved(v, a.map(x => x * w * i), only)) break; }
    for (const f of [0.5, 0.25, 0.1]) for (const [a, w] of [[F.r, wr], [F.r, -wr], [F.u, -wu], [F.u, wu]]) got ??= go(a, w * f, true);
    const q = sj(); q.armed = null; penOff2(); if (!got) { q.msg = true; panel(); return true; }
    if (isPath(v)) { const s = toBlock(got.v, got.to.pc, got.to.k); q.k = got.to.k; bagOf(got.to.pc).stamps.push(s); sync(got.to.pc, s); choose(s); } else drop(got.v, got.to);
    done(); return true;
  }
  const rubPt = () => { const q = sj(), i = q.pt, v = pathNow(); if (!v || i < 0 || v.pts.length < 3) return false; change(w => { w.pts.splice(i, 1); if (w.pts.length < 3) w.closed = false; normPath(w); }); q.pt = -1; done(); return true; };
  /** 区間 i の真ん中に点を足して、半分に分ける。面をまたぐ区間は、面の上へ載せる */
  const halve = (w, i) => { const [a, b] = segsOf(w)[i], p = a.p.map((x, k) => (x + b.p[k]) / 2), n = new THREE.Vector3(...a.n).add(new THREE.Vector3(...b.n)).normalize(), q = new THREE.Vector3(...a.n).dot(new THREE.Vector3(...b.n)) < 0.999 && cast(new THREE.Vector3(...p).addScaledVector(n, 0.3), n.clone().negate(), cur().pc), ok = q && q.k === vk(cur().s); w.pts.splice(i + 1, 0, { p: ok ? q.p.toArray() : p, n: ok ? q.n.toArray() : a.n }); };
  /** いちばん目立たない点を 1 つ消す */
  const thin = () => { const v = pathNow(), i = v ? thinnest(v) : -1; if (i < 0) return; change(w => { w.pts.splice(i, 1); normPath(w); }); sj().pt = -1; done(); };
  /** 選んだ点で線を切る：輪は開いた線に、線は 2 本に（後ろの方を選ぶ） */
  function cutLine() {
    const q = sj(), c = cur(), v = pathNow(), L = v && cutAt(v, q.pt); if (!L) return; penOff2(); const pc = c.pc, k = vk(c.s), rest = L[1] && { ...structuredClone(v), pts: L[1] };
    change(w => { w.pts = L[0]; w.closed = false; normPath(w); });
    if (rest) { for (const x of ['g', 'c', 'ai', 'closed']) delete rest[x]; const s = toBlock(normPath(rest), pc, k); bagOf(pc).stamps.push(s); sync(pc, s); choose(s); q.k = k; }
    q.pt = -1; done();
  }
  const handsOf = b => (b.flat ? HAND.slice(0, 6) : HAND);
  function drawMark() {
    rubMark(); const path = pathNow(), pen = sj()?.pen;
    if (!sj()?.ai && (path || pen?.wait)) {
      mark = new THREE.Group(); mark.userData.own = true; h.holder.add(mark); if (!path) { mark.add(dotsOf([V3(pen.wait.pt.p, pen.wait.pt.n)], penDot)); return; }
      const P = path.pts.map(t => V3(t.p, t.n)), sel = sj().pt; mark.add(lineOf(path.closed ? [...P, P[0]] : P, markMat), dotsOf(P, penDot)); if (sel >= 0 && P[sel]) mark.add(dotsOf([P[sel]], knobMat));
      if (!pen) mark.add(dotsOf(segsOf(path).map(([a, b]) => V3(a.p.map((x, k) => (x + b.p[k]) / 2), a.n)), penMid)); return;
    }
    const b = boxNow(); if (!b || sj().ai) return;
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
  const values = () => { const c = cur(), v = c && viewOf(c); if (v) for (const [k, , , , , f] of onesOf(v)) { const el = $(`[data-one="${k}"]`); if (el) { el.value = v[k]; el.parentElement.querySelector('output').textContent = f(v[k]); } } };
  /** 当たった所 at の下にある型（いくつもあれば小さい方）。写しを押したら元の型と、どの写しか */
  function stampAt(at) {
    let best = null, size = Infinity; const p = new THREE.Vector3(...at.p.toArray()).applyMatrix4(new THREE.Matrix4().fromArray(mat(at.pc, at.k)).invert()).toArray();
    for (const s of at.pc.suji?.stamps ?? []) { if (isPath(s)) { if (s.size < size * 2 && segsOf(s).some(([a, b]) => segDist3(p, a.p, b.p) < s.line / 2 + 0.012)) { size = Math.min(size, 0.02); best = s; } continue; } const F = frameOf(s), q = p.map((x, i) => x - F.p[i]), d = a => Math.abs(a[0] * q[0] + a[1] * q[1] + a[2] * q[2]); if (d(F.r) < s.size * s.wide + 0.01 && d(F.u) < s.size + 0.01 && d(F.n) < s.size + 0.05 && s.size * s.wide < size) { size = s.size * s.wide; best = s; } }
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
    if (q.pen) { drag = { pen: true, x: e.clientX, y: e.clientY, shiftKey: e.shiftKey, id: e.pointerId }; return; }   // （離した時に置く：引いた時は、見る向きを回すだけ）
    const i = ptAt(e); if (i >= 0) { drag = { s: cur().s, pt: i, id: e.pointerId, x: e.clientX, y: e.clientY }; stop(e); return; }
    const k = handAt(e);
    if (k === 9) { grab(e, cur().s, false, true); return; }
    if (k >= 0) { const b = boxNow(), q0 = onPlate(e, b.v); if (q0) { drag = { s: cur().s, hand: k, v0: b.v, half: b.half, q0, id: e.pointerId, x: e.clientX, y: e.clientY }; stop(e); return; } }
    const at = hitAt(e); if (!at) return;
    if (q.armed) { const s = drop(placed(fresh(q.armed), at), at); q.armed = null; drag = { s, id: e.pointerId, off: new THREE.Vector2(), fresh: true, moved: true }; stop(e); show(); panel(); return; }
    const got = stampAt(at); if (!got?.s) { drag = { none: true, x: e.clientX, y: e.clientY, id: e.pointerId }; return; }
    q.ai = false; choose(got.s); if (isPath(got.s)) { q.k = got.c ? 0 : at.k; drag = { line: true, id: e.pointerId }; stop(e); drawMark(); panel(); return; }
    const c = cur(), v = moveStamp(c.s, mat(c.pc)), p = new THREE.Vector3(...v.p), flip = got.c === 'm' || (at.p.x * v.p[0] < 0 && p.distanceTo(at.p) > v.size * (v.wide + 1)); if (flip) p.x *= -1;
    grab(e, got.s, flip); drawMark(); panel();
  }, true);
  h.canvas.addEventListener('pointermove', e => {
    if (sj()?.pen) { ghostAt = e; if (!e.buttons) penSoon ||= requestAnimationFrame(() => { penSoon = 0; if (ghostAt) drawGhost(ghostAt); }); h.canvas.style.cursor = 'crosshair'; return; }
    if (sj() && !drag && !e.buttons && ptAt(e) >= 0) { h.canvas.style.cursor = 'pointer'; return; }
    if (sj() && !drag && !e.buttons) { const k = handAt(e); h.canvas.style.cursor = k < 0 ? '' : k === 8 ? 'grab' : k === 9 ? 'move' : 'pointer'; }
    if (!sj() || !drag || drag.none || drag.line || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
    drag.moved = true; ghostAt = e; drag.wait ||= requestAnimationFrame(() => { if (!drag) return; drag.wait = 0; follow(); });
  }, true);
  function follow() {
    if (drag.pt >= 0) { const e = ghostAt; ghostAt = null; if (!e) return; if (drag.pt >= 100) { const i = drag.pt - 100; change(w => halve(w, i)); drag.pt = i + 1; } sj().pt = drag.pt; movePt(e, drag.pt); return; }
    if (drag.hand >= 0) { const e = ghostAt, q = e && onPlate(e, drag.v0); ghostAt = null; if (q) { const to = pulled(drag.hand, drag.v0, drag.half, drag.q0, q); change(w => Object.assign(w, to)); values(); } return; }
    const at = ghostAt && hitAt({ clientX: ghostAt.clientX + drag.off.x, clientY: ghostAt.clientY + drag.off.y }); ghostAt = null; if (!at) return;
    const c = cur(); if (!c) return;
    let v = placed(moveStamp(c.s, mat(c.pc)), at);
    if (drag.flip) { const w = moveStamp(v, MX), to = under(w, false)[0]; if (!to) return; v = { ...w, u: upOf(w.n), fl: false }; drop(v, to, c.s); } else drop(v, at, c.s);
    show();
  }
  let tap = null;
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; if (d.wait) { cancelAnimationFrame(d.wait); d.wait = 0; if (sj()) follow(); } drag = null; h.orbit.enabled = true; if (!sj()) return;
    if (d.pen) { if (sj().pen && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) { rubGhost(); penDown(e); } return; }
    if (d.pt >= 100 && !d.moved) { change(w => { halve(w, d.pt - 100); normPath(w); }); sj().pt = d.pt - 99; tap = null; done(); return; }   // 真ん中の小さい点を押す：そこで半分に分ける
    if (d.pt >= 0 && !d.moved) { const now = performance.now(), twice = tap && tap.i === d.pt && tap.s === d.s && now - tap.t < 400; tap = twice ? null : { i: d.pt, s: d.s, t: now }; sj().pt = d.pt; if (twice && rubPt()) return; drawMark(); } else tap = null;   // 点をダブルクリック：消す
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
    const c = cur(), list = all(), v = c && viewOf(c), path = isPath(v), up = v?.cut === 'up', pen = q.pen, g = glob(), auto = v && (v.ink ?? null) === null;
    const roll = $('.sjpal')?.scrollTop ?? rolled;
    h.E.right.innerHTML = `<h2>スジボリ</h2>
      <div class="pebar"><button id="sjAi" title="AI が、どこに何を彫るかを考える">AI におまかせ</button></div>
      <button id="sjPen" class="sjpen ${pen ? 'on' : ''}">連続線（辺を押してつなぐ）</button>
      <div class="hint">${pen ? '面の縁の近くを押すと、その辺に沿った線になる。続けて押すとつながる。面の真ん中や、Shift を押しながらなら、好きな所に点を置ける。始まりの点を押すと輪になる。Enter で線を終え、Esc でやめる' : path ? '点を引っぱると動く。ダブルクリックで消える。線の真ん中の小さい点を押すと、そこで半分に分かれて点が増える' : q.armed ? '彫りたい面を押すと、そこに置きます（Esc でやめる）' : '型を選んで、彫りたい面を押す。枠の中を引っぱると動く。枠の四隅で拡大縮小、辺で伸ばす、上の丸で回す'}</div>
      <div class="sjpal">${KINDS.map(k => `<h3>${k}</h3>${STENCILS.filter(s => s.kind === k).map(s => `<button data-t="${s.id}" class="${q.armed === s.id ? 'on' : ''}">${svg(s)}${s.name}</button>`).join('')}`).join('')}</div>
      <h2>置いた型</h2>${list.length || clip ? `<div class="hint">${q.msg ? 'ここには貼れる所がありません。コピーした型の近くの面を広くするか、別の型で試してください' : TIP}</div>` : ''}${clip ? '<div class="pebar"><button id="sjPaste">貼り付け</button></div>' : ''}<div class="sjlist">${list.length ? list.map((x, i) => `<button data-i="${i}" class="${c?.s === x.s ? 'on' : ''}"><span>${nameOf[x.s.type] ?? '？'}</span><i>${esc(ownName(x.pc.name ?? ''))}</i></button>`).join('') : '<div class="hint">まだありません</div>'}</div>
      ${v ? `<h2>選んだ型</h2>${sliders(onesOf(v), { high: HIGH0, ...v }, 'one')}
        ${path ? '' : chk('sjKeep', v.keep !== false, '大きさを変えても線の太さは同じ')}${path ? `<div class="pebar">${pen?.live ? '<button id="sjPenEnd">この線を終える</button>' : v.closed ? '' : '<button id="sjPenOn">続きを描く</button>'}<button id="sjPt" ${q.pt >= 0 && v.pts.length > 2 ? '' : 'disabled'}>選んだ点を消す</button></div><div class="pebar"><button id="sjThin" title="消しても形が変わりにくい点から、1 つずつ消す" ${canThin(v) ? '' : 'disabled'}>点を 1 つ減らす</button><button id="sjCutAt" title="点を選んでから押す。輪は開いた線に、線は 2 本になる" ${cutAt(v, q.pt) ? '' : 'disabled'}>選んだ点で線を切る</button></div>` : ''}
        <div class="row"><label>彫り方</label><select id="sjCut" ${v.through ? 'disabled' : ''}>${[['box', '垂直'], ['trap', '多角形（台形）'], ['v', '多角形（V 字）'], ['up', '盛る（膨らませる）']].map(([k, t]) => `<option value="${k}" ${(v.cut ?? 'box') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        ${up ? '' : chk('sjThrough', v.through, '裏まで抜く（穴にする）')}${chk('sjMir', c.s.mir, up ? '左右にも盛る' : '左右にも彫る')}${path ? '' : chk('sjAll', c.s.all, up ? '重なるブロック全部に盛る' : '重なるブロック全部に彫る')}
        <h2>${up ? '盛った所の色' : '墨の色'}</h2><div class="sjink">${INKS.map(([k, n], i) => `<button data-ink="${i}" title="${n}" aria-label="${n}" class="${(v.ink ?? null) === k ? 'on' : ''}" ${k ? `style="background:${k}"` : ''}>${k ? '' : '自動'}</button>`).join('')}</div>
        <div class="row"><label>好きな色</label><input type="color" id="sjAny" class="${!auto && !INKS.some(k => k[0] === v.ink) ? 'on' : ''}" value="${v.ink ?? '#101216'}"><button id="sjInkAll" class="small">全部の型をこの色に</button></div>
        <div class="pebar"><button id="sjCopy">コピー</button><button id="sjDup" title="すぐ隣に、同じ物をもう 1 つ">複製</button><button id="sjDel" title="選んだ型を消す（Delete）">消す</button></div>` : ''}
      <h2>全体</h2>${sliders(ALL, g, 'glob')}${chk('sjInk', !g.flat, '溝に墨を流す（スミ入れ）')}
      <div class="pebar"><button id="sjEnd" class="acc">スジボリを終える</button></div>`;
    q.msg = false; if (clip) $('#sjPaste').onclick = paste;
    { const el = $('.sjpal'); el.scrollTop = rolled = roll; el.onscroll = () => { rolled = el.scrollTop; }; }
    const R = h.E.right;
    for (const el of R.querySelectorAll('[data-t]')) el.onclick = () => { q.armed = q.armed === el.dataset.t ? null : el.dataset.t; penOff2(); drawMark(); panel(); };
    for (const el of R.querySelectorAll('[data-i]')) el.onclick = () => { choose(list[+el.dataset.i].s); q.armed = null; q.k = 0; penOff2(); drawMark(); panel(); };
    const text = (el, L, k) => { el.parentElement.querySelector('output').textContent = L.find(x => x[0] === k)[5](+el.value); };
    for (const el of R.querySelectorAll('[data-one]')) {
      const k = el.dataset.one;
      el.oninput = () => { text(el, onesOf(v), k); change((w, s) => { if (k === 'off') { offPath(w, +el.value); return; } if (k === 'size' && s.keep === false) w.line = Math.min(0.06, Math.max(0.001, w.line * +el.value / w.size)); w[k] = +el.value; }); if (k === 'size') { const l = $('[data-one="line"]'), now = cur() && moveStamp(cur().s, mat(cur().pc)); if (l && now) { l.value = now.line; text(l, ONE, 'line'); } } if (k === 'line' || k === 'off' || k === 'high') lastOpt = { ...optOf(), [k]: +el.value }; };
      el.onchange = () => done();
    }
    for (const el of R.querySelectorAll('[data-glob]')) { el.oninput = () => { text(el, ALL, el.dataset.glob); g[el.dataset.glob] = +el.value; spread(); show(); }; el.onchange = () => done(); }
    $('#sjInk').onchange = e => { g.flat = !e.target.checked; spread(); done(); };
    $('#sjPen').onclick = () => { if (q.pen) penOff2(); else { q.pen = { live: false, wait: null }; q.armed = null; q.pi = q.si = q.pt = -1; } drawMark(); panel(); };
    $('#sjAi').onclick = () => { q.ai = true; penOff2(); q.armed = null; q.pi = q.si = -1; drawMark(); AI.open(); };
    $('#sjEnd').onclick = () => close();
    if (!v) return;
    const set = (id, k) => { $(id).onchange = e => { change(w => { w[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; }); lastOpt = optOf(); done(); }; };
    if (path) { if (pen?.live) $('#sjPenEnd').onclick = penStop; else if (!v.closed) $('#sjPenOn').onclick = () => { q.pen = { live: true, wait: null }; q.pt = -1; drawMark(); panel(); }; $('#sjPt').onclick = rubPt; $('#sjThin').onclick = thin; $('#sjCutAt').onclick = cutLine; } else { set('#sjKeep', 'keep'); set('#sjAll', 'all'); }
    set('#sjMir', 'mir'); if (!up) set('#sjThrough', 'through');
    // （盛る：色はパーツの色から始める。彫るに戻したら、前の墨の色に戻す）
    $('#sjCut').onchange = e => { const to = e.target.value; change(w => { if ((to === 'up') !== (w.cut === 'up')) w.ink = to === 'up' ? null : lastInk; w.cut = to; if (to === 'up') { w.high ??= HIGH0; w.through = false; } }); lastOpt = optOf(); done(); };
    const ink = (k, end) => { if (cur().s.cut !== 'up') lastInk = k; change(w => { w.ink = k; }); if (g.flat) { g.flat = false; spread(); } if (end) done(); };
    for (const el of R.querySelectorAll('[data-ink]')) el.onclick = () => ink(INKS[+el.dataset.ink][0], true);
    $('#sjAny').oninput = e => ink(e.target.value, false); $('#sjAny').onchange = e => ink(e.target.value, true);
    $('#sjInkAll').onclick = () => { const k = cur().s.ink ?? null; for (const pc of pieces()) for (const s of pc.suji?.stamps ?? []) if ((s.cut === 'up') === up) s.ink = k; done(); };
    $('#sjDel').onclick = remove;
    $('#sjCopy').onclick = copy; $('#sjDup').onclick = () => { copy(); paste(); };
  }
  const penOff2 = () => { sj().pen = null; rubGhost(); h.canvas.style.cursor = ''; };   // 線を描くのをやめる
  const penStop = () => { sj().pen = { live: false, wait: null }; sj().pi = sj().si = sj().pt = -1; drawMark(); panel(); };   // この線は終わり。次の線を描ける
  const optOf = () => { const s = cur()?.s; return s ? { ...lastOpt, line: moveStamp(s, mat(cur().pc)).line, keep: s.keep, cut: s.cut, mir: s.mir, ...(s.high ? { high: s.high } : {}), ...(isPath(s) ? { off: s.off } : { all: s.all }) } : lastOpt; };
  const spread = () => { const { depth, margin, flat } = glob(); for (const pc of pieces()) if (pc.suji) Object.assign(pc.suji, { depth, margin, flat }); };
  function done() { h.live(); drawMark(); h.commit(); panel(); }
  function remove() {
    const c = cur(); if (!c) return;
    for (const pc of pieces()) if (pc.suji) pc.suji.stamps = pc.suji.stamps.filter(x => x !== c.s && (!c.s.g || x.g !== c.s.g));
    tidy(); sj().pi = sj().si = sj().pt = -1; if (sj().pen) sj().pen = { live: false, wait: null }; done();
  }
  const AI = sujiAi({ h, cast, normalAt, back: () => { sj().ai = false; panel(); },
    aiStamps: () => all().filter(x => x.s.ai).map(x => x.s.ai),
    /** AI の答えの型を置く。前に AI が置いた物と入れ替え、元に戻すは 1 回で */
    put(list) {
      for (const pc of pieces()) if (pc.suji) pc.suji.stamps = pc.suji.stamps.filter(x => !x.ai); tidy();
      for (const { v, at } of list) drop(v, at); sj().pi = sj().si = -1; h.live(); drawMark(); h.commit();
    } });
  function open() { const s = h.st(); s.sj = { armed: null, pi: -1, si: -1, pt: -1, k: 0, pen: null }; const pc = pieces()[s.sel]; if (pc && hasSuji(pc)) { s.sj.pi = s.sel; s.sj.si = Math.max(0, pc.suji.stamps.findIndex(x => !x.c)); } h.refresh(); }
  function close() { h.st().sj = null; drag = null; h.orbit.enabled = true; rubMark(); rubGhost(); h.canvas.style.cursor = ''; h.refresh(); }
  return { open, close, panel, drawMark, ai: AI,
    /** Ctrl と一緒のキー：c コピー、v 貼り付け、d すぐ隣に複製 */
    clipKey: k => !sj().ai && (k === 'c' ? copy() : k === 'v' ? paste() : copy() && paste()),
    /** 元に戻した後：選んだ型・深さの控えを、戻した物に合わせる */
    restored() { const q = sj(); if (!q) return; q.g = null; q.pt = -1; if (q.pen) q.pen.wait = null; if (!cur() || cur().s.c) q.pi = q.si = -1; if (q.ai) AI.refresh(); },
    /** キー：Esc は 置くのをやめる → 選ぶのをやめる → 終える。Delete は型を消す（ブロックは消さない） */
    key(k) { const q = sj(); if (k === 'delete') { if (q.pen || !rubPt()) remove(); return true; } if (k === 'enter') { if (q.pen) penStop(); return !!q.pen; } if (k !== 'escape') return ['w', 'e', 'r', 'x', '1', '2', '3', '4'].includes(k); if (q.ai) q.ai = false; else if (q.pen) penOff2(); else if (q.armed) q.armed = null; else if (q.si >= 0) q.pi = q.si = -1; else { close(); return true; } drawMark(); panel(); return true; } };
}
