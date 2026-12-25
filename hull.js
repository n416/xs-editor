// 面で作る部品（kind: 'hull'）：平面の集まりで囲った凸多面体。
// 装甲の部品は「この面はこの向きに、ここまで」という平面の集まりで決まる（模型の面取りと同じ考え方）。
// 押し出し＋3 面図では作れない斜めの面（頬のすぼまり、額の前傾、卵型のクラウン）が作れ、辺の面取りは面ごとに幅を変えられる。
//
// データ：planes = [[nx, ny, nz, d, b?], ...]。n·p ≤ d の側を残す（n は外向き）。b はその面の辺の面取り幅（省略時は部品の bevel）。
// 辺の面取りは、隣り合う 2 面の面取り幅の小さい方で、bevelSegs 段（1 = 斜めに落とす、2 以上 = 丸める）。
// 依存なし（three.js を使わない）。Node でもブラウザでも動く。

const EPS = 1e-7;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** 平面：点 p を通り、外向き法線 n（正規化される）。b は面取り幅（任意） */
export function planeAt(n, p, b) { const u = norm(n); const out = [u[0], u[1], u[2], dot(u, p)]; if (b !== undefined) out.push(b); return out; }
/** 原点中心の箱（w × h × d）の 6 面 */
export function boxPlanes(w, h, d) {
  return [[1, 0, 0, w / 2], [-1, 0, 0, w / 2], [0, 1, 0, h / 2], [0, -1, 0, h / 2], [0, 0, 1, d / 2], [0, 0, -1, d / 2]];
}

/** 凸多面体を平面で切る。faces: [{ n, pts: [[x,y,z],...] }]。n·p ≤ d を残す */
/** 続けて同じ位置の点を 1 つにする（面の稜線をちょうど通る切り口で、点が重なって潰れた面ができるのを防ぐ） */
function dedupe(pts) {
  const out = [];
  for (const p of pts) { const q = out[out.length - 1]; if (!q || Math.abs(p[0] - q[0]) > 1e-7 || Math.abs(p[1] - q[1]) > 1e-7 || Math.abs(p[2] - q[2]) > 1e-7) out.push(p); }
  if (out.length > 1) { const a = out[0], b = out[out.length - 1]; if (Math.abs(a[0] - b[0]) <= 1e-7 && Math.abs(a[1] - b[1]) <= 1e-7 && Math.abs(a[2] - b[2]) <= 1e-7) out.pop(); }
  return out;
}
function clip(faces, n, d) {
  const out = [], capPts = [];
  for (const f of faces) {
    const P = f.pts, m = P.length, kept = [];
    let anyIn = false, anyOut = false;
    const s = P.map(p => dot(n, p) - d);
    for (let i = 0; i < m; i++) { if (s[i] <= EPS) anyIn = true; if (s[i] > EPS) anyOut = true; }
    if (!anyOut) { out.push(f); continue; }
    if (!anyIn) continue;
    for (let i = 0; i < m; i++) {
      const a = P[i], b = P[(i + 1) % m], sa = s[i], sb = s[(i + 1) % m];
      if (sa <= EPS) kept.push(a);
      if ((sa <= EPS) !== (sb <= EPS)) {
        const t = sa / (sa - sb);
        const q = add(a, mul(sub(b, a), t));
        kept.push(q); capPts.push(q);
      }
    }
    const kd = dedupe(kept); if (kd.length >= 3) out.push(f.box ? { n: f.n, pts: kd, b: f.b, box: true } : { n: f.n, pts: kd, b: f.b });
  }
  if (capPts.length >= 3) {
    // 切り口の面：重複を除き、面の中で角度順に並べる
    const c = capPts.reduce((a, p) => add(a, p), [0, 0, 0]).map(v => v / capPts.length);
    const u = norm(cross(n, Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), v = cross(n, u);
    const uniq = [];
    for (const p of capPts) if (!uniq.some(q => len(sub(p, q)) < 1e-6)) uniq.push(p);
    uniq.sort((p, q) => Math.atan2(dot(sub(p, c), v), dot(sub(p, c), u)) - Math.atan2(dot(sub(q, c), v), dot(sub(q, c), u)));
    if (uniq.length >= 3) out.push({ n: n.slice(), pts: uniq, cap: true });
  }
  return out;
}

/**
 * 平面の一覧から凸多面体を作る。戻り値は { faces: [{ n, pts }], positions: Float32Array（三角形の頂点）, normals }。
 * bevel: 既定の面取り幅、bevelSegs: 面取りの段数、reach: 最初に切り出す箱の半径（部品の大きさより大きければよい）
 */
export function buildHull(planes, { bevel = 0, bevelSegs = 1, reach = 4, marks = null } = {}) {
  const own = [];   // the planes given, in order, with their bevel width
  for (const pl of planes) {
    const l = len(pl.slice(0, 3)) || 1, n = [pl[0] / l, pl[1] / l, pl[2] / l], dd = pl[3] / l;
    own.push({ n, d: dd, b: pl.length > 4 ? pl[4] : bevel });
  }
  const cut = R => {
    let fs = [
      { n: [1, 0, 0], pts: [[R, -R, -R], [R, R, -R], [R, R, R], [R, -R, R]] }, { n: [-1, 0, 0], pts: [[-R, -R, R], [-R, R, R], [-R, R, -R], [-R, -R, -R]] },
      { n: [0, 1, 0], pts: [[-R, R, -R], [-R, R, R], [R, R, R], [R, R, -R]] }, { n: [0, -1, 0], pts: [[-R, -R, R], [-R, -R, -R], [R, -R, -R], [R, -R, R]] },
      { n: [0, 0, 1], pts: [[-R, -R, R], [R, -R, R], [R, R, R], [-R, R, R]] }, { n: [0, 0, -1], pts: [[R, -R, -R], [-R, -R, -R], [-R, R, -R], [R, R, -R]] },
    ].map(f => ({ ...f, box: true }));
    for (const p of own) fs = clip(fs, p.n, p.d);
    return fs;
  };
  // 箱の壁が形に残る（どの面にも重ならない箱の面がある）のは、面が形を閉じていないか、形が箱より遠くまで伸びているか。
  // 斜めに強く伸ばした細長い形は先が箱（面の距離の 8 倍）を突き抜け、先端が箱で切られて偽の角が出ていた（パーツエディタで八角柱の角が 16 → 18。
  // tools/hullgrowtest.mjs）：箱を 16 倍ずつ 2 回まで広げ、壁が消えれば（閉じた形）そちらを使う。消えなければ閉じていない面の集まりなので、今までどおり最初の箱で
  const walls = fs => fs.some(f => f.box && !own.some(p => dot(p.n, f.n) > 0.9999 && Math.abs(p.d - dot(p.n, f.pts[0])) < 1e-6));
  let faces = cut(reach);
  if (walls(faces)) for (const k of [16, 256]) { const g = cut(reach * k); if (!walls(g)) { faces = g; break; } }
  faces = faces.map(f => { if (!f.box) return f; const { box, ...rest } = f; return rest; });
  // the box's faces that no plane replaced count as sharp planes (bevel none) — a box(w, h, d) is given as planes anyway
  faces = faces.map(f => { const o = own.find(p => dot(p.n, f.n) > 0.9999 && Math.abs(p.d - dot(p.n, f.pts[0])) < 1e-6); return { ...f, b: o ? o.b : 0 }; });
  // 面取り：隣り合う 2 面の辺ごとに、間の向きの平面で角を落とす
  if (bevel > 0 || own.some(p => p.b > 0)) {
    const edgeKey = (a, b) => { const ka = a.map(v => Math.round(v * 1e5)).join(','), kb = b.map(v => Math.round(v * 1e5)).join(','); return ka < kb ? ka + '|' + kb : kb + '|' + ka; };
    const edges = new Map();
    faces.forEach((f, fi) => { const m = f.pts.length; for (let i = 0; i < m; i++) { const k = edgeKey(f.pts[i], f.pts[(i + 1) % m]); const e = edges.get(k); if (e) e.push(fi); else edges.set(k, [fi]); } });
    const cuts = [];
    for (const [k, fs] of edges) {
      if (fs.length !== 2) continue;
      const A = faces[fs[0]], B = faces[fs[1]];
      const bw = Math.min(A.b ?? 0, B.b ?? 0);
      if (bw <= 0) continue;
      const cosT = dot(A.n, B.n);
      if (cosT > Math.cos(18 * Math.PI / 180)) continue;   // nearly flat: no edge to bevel
      const [pa, pb] = k.split('|').map(s => s.split(',').map(v => v / 1e5));
      const e = norm(sub(pb, pa));
      // in-face directions away from the edge
      const tA = (() => { const t = norm(cross(A.n, e)); const c = A.pts.reduce((s, p) => add(s, p), [0, 0, 0]).map(v => v / A.pts.length); return dot(t, sub(c, pa)) > 0 ? t : mul(t, -1); })();
      const tB = (() => { const t = norm(cross(B.n, e)); const c = B.pts.reduce((s, p) => add(s, p), [0, 0, 0]).map(v => v / B.pts.length); return dot(t, sub(c, pa)) > 0 ? t : mul(t, -1); })();
      const segs = Math.max(1, bevelSegs | 0);
      // the cut planes go from A's side to B's: at segment k, the normal is between nA and nB; the plane passes through the
      // arc of a rounded edge of radius r, where r makes the chamfer's legs bw long
      const theta = Math.acos(Math.max(-1, Math.min(1, cosT)));   // angle between the normals = turn of the edge
      const r = bw / Math.tan(theta / 2);                           // radius of the rounded edge whose tangent points are bw from the edge
      const centre = add(pa, add(mul(tA, bw), mul(A.n, -r)));      // where the rounding circle is centred (inside)
      const nAt = t => norm(add(mul(A.n, Math.sin((1 - t) * theta)), mul(B.n, Math.sin(t * theta))));
      for (let s = 1; s <= segs; s++) {
        // one flat facet per segment: the chord between two points of the arc (its normal is the arc's middle normal)
        const nn = nAt((s - 0.5) / segs), q = add(centre, mul(nAt((s - 1) / segs), r));
        cuts.push([nn[0], nn[1], nn[2], dot(nn, q)]);
      }
    }
    for (const c of cuts) faces = clip(faces, [c[0], c[1], c[2]], c[3]);
  }
  // 滑らかな陰の印（marks：{ smoothF, smoothE }）がある時は、印の面・辺だけ法線をならす（角・面の数は変えない。issue 1750）
  if (marks && (marks.smoothF?.length || marks.smoothE?.length)) return { faces, ...smoothShade(faces, marks) };
  // 三角形へ（面ごとに平らな法線）
  const pos = [], nor = [];
  for (const f of faces) {
    const P = f.pts;
    // a robust normal from the polygon itself (the plane's normal may drift after many clips)
    let n = [0, 0, 0];
    for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; n = add(n, cross(a, b)); }
    n = len(n) > 1e-12 ? norm(n) : f.n;
    for (let i = 1; i < P.length - 1; i++) { pos.push(...P[0], ...P[i], ...P[i + 1]); nor.push(...n, ...n, ...n); }
  }
  return { faces, positions: new Float32Array(pos), normals: new Float32Array(nor) };
}

// ---- 滑らかな陰（issue 1750、temu さん 2026-12-11「指定した辺もしくは面を形を変えずに(辺や面を増やさずに)滑らかにできるように」）----
// 角と面を動かせる形（凸）の、選んだ面・辺だけ法線をならす（スムーズシェーディング）。角・面・三角形の数は変えない。
// 印はブロックに持つ：smoothF = [[nx, ny, nz], ...]（滑らかにする面の外向き）、smoothE = [[[面 A の向き], [面 B の向き]], ...]（滑らかにする辺：となり合う 2 枚の面の向き）。
// 面の向きで持つのは、角・面を直すたびに平面の並びが作り直されて番号が変わるため（直した後は smoothFollow で付いてこさせる）。
// つなぐ決まり：辺は、印が付いているか、両側の面がどちらも滑らかな面なら滑らか。角ごとに、滑らかな辺でつながった面の向きを、角の開きで重みを付けて足す
// （箱の 6 面を全部滑らかにすると、角は 3 面の真ん中を向く）。印の無いブロックは今までどおり面ごとに平ら

const MARK_COS = 0.95;   // 印の向きと面の向きがこれより近ければ、その面（約 18° まで）
/** ブロックに滑らかな陰の印があるか */
export function hasSmoothMarks(pc) { return !!(pc && (pc.smoothF?.length || pc.smoothE?.length)); }
/** 向きの並び ns（単位）のうち、印の向き m にいちばん近い物の番号（MARK_COS より遠ければ −1） */
function nearestDir(ns, m) {
  const ml = len(m) || 1; let bi = -1, bd = MARK_COS;
  ns.forEach((n, i) => { const d = dot(n, m) / ml; if (d > bd) { bd = d; bi = i; } });
  return bi;
}
function polyNormal(P, fallback) {
  let n = [0, 0, 0];
  for (let i = 0; i < P.length; i++) n = add(n, cross(P[i], P[(i + 1) % P.length]));
  return len(n) > 1e-12 ? norm(n) : fallback;
}
/** 面の並び（buildHull の faces）を三角形にし、印の面・辺だけ法線をならす。{ positions, normals } */
export function smoothShade(faces, { smoothF = [], smoothE = [] } = {}) {
  const fn = faces.map(f => polyNormal(f.pts, f.n));
  const sf = new Set(); for (const m of smoothF) { const i = nearestDir(fn, m); if (i >= 0) sf.add(i); }
  const se = new Set();
  for (const [a, b] of smoothE) { const i = nearestDir(fn, a), j = nearestDir(fn, b); if (i >= 0 && j >= 0 && i !== j) se.add(Math.min(i, j) + ':' + Math.max(i, j)); }
  const vk = p => p.map(v => Math.round(v * 1e5)).join(',');
  // 角ごとに、そこに集まる面の角（面の番号 f、角の番号 i、となりの角 2 つの鍵）
  const at = new Map();
  faces.forEach((f, fi) => { const P = f.pts, m = P.length; for (let i = 0; i < m; i++) { const k = vk(P[i]); const e = { f: fi, i, nb: [vk(P[(i + m - 1) % m]), vk(P[(i + 1) % m])] }; (at.get(k) ?? at.set(k, []).get(k)).push(e); } });
  const smoothEdge = (f, g) => (sf.has(f) && sf.has(g)) || se.has(Math.min(f, g) + ':' + Math.max(f, g));
  const cornerN = faces.map(f => f.pts.map(() => null));
  for (const list of at.values()) {
    const par = list.map((_, i) => i), root = i => (par[i] === i ? i : (par[i] = root(par[i])));
    for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
      const A = list[x], B = list[y];
      if (A.f !== B.f && A.nb.some(k => B.nb.includes(k)) && smoothEdge(A.f, B.f)) par[root(x)] = root(y);
    }
    const sum = new Map();
    list.forEach((e, x) => {
      const P = faces[e.f].pts, m = P.length, p = P[e.i], u = norm(sub(P[(e.i + m - 1) % m], p)), v = norm(sub(P[(e.i + 1) % m], p));
      const w = Math.acos(Math.max(-1, Math.min(1, dot(u, v))));   // 角の開き
      const r = root(x); sum.set(r, add(sum.get(r) ?? [0, 0, 0], mul(fn[e.f], w)));
    });
    list.forEach((e, x) => { const s = sum.get(root(x)); cornerN[e.f][e.i] = len(s) > 1e-12 ? norm(s) : fn[e.f]; });
  }
  const pos = [], nor = [];
  faces.forEach((f, fi) => { const P = f.pts, N = cornerN[fi]; for (let i = 1; i < P.length - 1; i++) { pos.push(...P[0], ...P[i], ...P[i + 1]); nor.push(...N[0], ...N[i], ...N[i + 1]); } });
  return { positions: new Float32Array(pos), normals: new Float32Array(nor) };
}
/** 平面の並び → 単位の向き */
const unitDirs = planes => planes.map(p => norm([p[0], p[1], p[2]]));
/** 印の向き m が指す平面の番号（形を作る時と同じ決まり。無ければ −1） */
export function markPlane(planes, m) { return nearestDir(unitDirs(planes), m); }
/** 印の面の、角の番号の集まり（pts：今の角の並び）。形を直す前に取っておき、直した後に smoothFollow へ渡す。印が無ければ null */
export function smoothSets(pc, pts) {
  if (!hasSmoothMarks(pc)) return null;
  const ns = unitDirs(pc.planes), on = k => { const q = pc.planes[k], l = len(q) || 1; return pts.map((_, i) => i).filter(i => Math.abs(dot(pts[i], q) / l - q[3] / l) < 1e-3); };
  const face = m => { const k = nearestDir(ns, m); return k >= 0 ? { on: on(k), n: ns[k] } : null; };
  return { F: (pc.smoothF ?? []).map(face).filter(Boolean), E: (pc.smoothE ?? []).map(([a, b]) => [face(a), face(b)]).filter(([a, b]) => a && b) };
}
/** 形を直した後、印を直した後の面の向きに付け替える。pts は直す前の角と同じ番号で、直した後の位置（消えた角は、どの面にも乗らないだけ）。
 *  角が 3 つ以上乗る面を探す（無ければ、その印は落とす） */
export function smoothFollow(pc, sets, pts) {
  if (!sets) return;
  const ns = unitDirs(pc.planes), r6 = v => Math.round(v * 1e6) / 1e6;
  const find = g => {
    let bi = -1, bn = Math.min(3, g.on.length) - 1, bd = -2;
    pc.planes.forEach((q, k) => {
      const l = len(q) || 1, c = g.on.filter(i => pts[i] && Math.abs(dot(pts[i], q) / l - q[3] / l) < 1e-3).length, d = dot(ns[k], g.n);
      if (c > bn || (c === bn && bi >= 0 && d > bd)) { bn = c; bi = k; bd = d; }
    });
    return bi >= 0 ? ns[bi].map(r6) : null;
  };
  const F = sets.F.map(find).filter(Boolean), E = sets.E.map(([a, b]) => [find(a), find(b)]).filter(([a, b]) => a && b && dot(a, b) < 0.9999);
  if (F.length) pc.smoothF = F; else delete pc.smoothF;
  if (E.length) pc.smoothE = E; else delete pc.smoothE;
}

/** 点の集まり → 凸包の三角形 [{ v: [i, j, k], n: 外向き, d, area }]。体積が無ければ null。
 *  4 点から始めて、いちばん遠い点を 1 つずつ足す（見える三角形を外し、その縁と新しい点で張り直す）。三角形は多くても 点の数 × 2 − 4 個（issue 2123） */
export function hullTris(pts, eps = 1e-11) {
  const N = pts.length;
  const far = f => { let bi = -1, bd = 0; for (let i = 0; i < N; i++) { const d = f(pts[i]); if (d > bd) { bd = d; bi = i; } } return [bi, bd]; };
  let a = 0; for (let i = 1; i < N; i++) if (pts[i][0] < pts[a][0]) a = i;
  const [b, db] = far(p => len(sub(p, pts[a]))); if (db < 1e-9) return null;
  const ab = sub(pts[b], pts[a]), [c, dc] = far(p => len(cross(ab, sub(p, pts[a]))) / db); if (dc < 1e-9) return null;
  const n0 = norm(cross(ab, sub(pts[c], pts[a]))), [d, dd] = far(p => Math.abs(dot(n0, sub(p, pts[a])))); if (dd < 1e-7) return null;
  const make = (i, j, k) => { const m = cross(sub(pts[j], pts[i]), sub(pts[k], pts[i])), area = len(m), n = norm(m); return { v: [i, j, k], n, d: Math.max(dot(n, pts[i]), dot(n, pts[j]), dot(n, pts[k])), area }; };
  const tris = new Set(), side = new Map();   // side：辺（向き付き）→ その辺を持つ三角形
  const key = (f, e) => f.v[e] * N + f.v[(e + 1) % 3];
  const put = f => { tris.add(f); for (let e = 0; e < 3; e++) side.set(key(f, e), f); };
  const mid = [a, b, c, d].reduce((s, i) => add(s, mul(pts[i], 0.25)), [0, 0, 0]);
  for (const [i, j, k] of [[a, b, c], [a, b, d], [a, c, d], [b, c, d]]) { const f = make(i, j, k); put(dot(f.n, mid) > f.d ? make(i, k, j) : f); }
  const left = new Set(pts.keys()); for (const i of [a, b, c, d]) left.delete(i);
  while (left.size) {
    let bi = -1, bd = eps, bf = null;
    for (const i of left) {
      let m = -1, mf = null;
      for (const f of tris) { const s = dot(f.n, pts[i]) - f.d; if (s > m) { m = s; mf = f; } }
      if (m <= eps) left.delete(i); else if (m > bd) { bd = m; bi = i; bf = mf; }   // （中に入った点は、この先も中）
    }
    if (bi < 0) break;
    left.delete(bi);
    const seen = new Set([bf]), todo = [bf], rim = [];
    while (todo.length) {
      const f = todo.pop();
      for (let e = 0; e < 3; e++) { const g = side.get(f.v[(e + 1) % 3] * N + f.v[e]); if (g && !seen.has(g) && (dot(g.n, pts[bi]) - g.d > eps * 0.01 || g.area < 1e-16)) { seen.add(g); todo.push(g); } }
    }
    for (const f of seen) for (let e = 0; e < 3; e++) { const x = f.v[e], y = f.v[(e + 1) % 3]; if (!seen.has(side.get(y * N + x))) rim.push([x, y]); }
    for (const f of seen) { tris.delete(f); for (let e = 0; e < 3; e++) side.delete(key(f, e)); }
    for (const [x, y] of rim) put(make(x, y, bi));
  }
  return [...tris];
}
/** 点の集まり pts とその凸包の三角形 tris（hullTris）→ それを囲む平面の並び [[nx, ny, nz, d], ...]。広い三角形から順に平面にし、角が 3 つとも T 以内に乗る三角形は
 *  その平面にまとめる。d はどの点も外に出ない所まで。面は多くても 点の数 × 2 − 4 枚。並びは乗る点の番号の小さい順（点を動かしても、面と角の番号が変わりにくい） */
export function hullPlanes(pts, tris, T = 1e-6) {
  tris = [...tris].sort((x, y) => y.area - x.area);
  const out = [], done = new Set();
  for (const f of tris) {
    if (done.has(f) || f.area < 1e-14) continue;
    const s = pts.map(p => dot(f.n, p)), d = s.reduce((a, v) => Math.max(a, v), -Infinity);
    for (const g of tris) if (g.v.every(i => d - s[i] < T)) done.add(g);
    const on = []; for (let i = 0; i < s.length; i++) if (d - s[i] < T) on.push(i);
    out.push({ on, q: [f.n[0], f.n[1], f.n[2], d] });
  }
  return out.sort((a, b) => a.on[0] - b.on[0] || a.on[1] - b.on[1] || a.on[2] - b.on[2]).map(o => o.q);
}

/** 平面の一覧の範囲（大きさの目安）：各平面の距離の最大 */
export function hullReach(planes) { let r = 0.05; for (const p of planes) r = Math.max(r, Math.abs(p[3]) / (Math.hypot(p[0], p[1], p[2]) || 1)); return r * 8 + 0.1; }   // 面の距離の 8 倍まで（先の尖った部品は面の距離よりずっと遠くまで届く）

/** ミラー：x = 0 で反転した平面の一覧 */
export function mirrorPlanes(planes) { return planes.map(p => [-p[0], p[1], p[2], p[3], ...(p.length > 4 ? [p[4]] : [])]); }

/** 平面の一覧を平行移動（点 t だけ動かす）／回転（rotY: Y 軸まわり、ラジアン）した一覧 */
export function movePlanes(planes, t) { return planes.map(p => [p[0], p[1], p[2], p[3] + p[0] * t[0] + p[1] * t[1] + p[2] * t[2], ...(p.length > 4 ? [p[4]] : [])]); }
export function rotPlanesX(planes, a) { const c = Math.cos(a), s = Math.sin(a); return planes.map(p => [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c, p[3], ...(p.length > 4 ? [p[4]] : [])]); }
export function rotPlanesY(planes, a) { const c = Math.cos(a), s = Math.sin(a); return planes.map(p => [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c, p[3], ...(p.length > 4 ? [p[4]] : [])]); }
export function rotPlanesZ(planes, a) { const c = Math.cos(a), s = Math.sin(a); return planes.map(p => [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2], p[3], ...(p.length > 4 ? [p[4]] : [])]); }
