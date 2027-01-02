// スジボリ：ブロックの表面に、型（suji-stencils.js）を当てて溝を彫る [依頼主 2027-01-01「スジボリをする機能を追加したい」「組み込みを始めて」]。
// ブロックの pc.suji = { depth 深さ, margin 縁の余白, flat 墨を流さない, stamps: [型...] }（型の中身は suji-frame.js）。
// 形は partgeo.js finalOf が作る：「引く」で削った後の、写し 1 個ずつの形に彫る（画面とゲーム用の書き出しが同じ物）。
// 彫った形は三角形の並び。溝の中の面は、墨の色ごとの別の形にして geo.userData.ink = [{ color: '#…' | null 自動, geo }] に持つ
import * as THREE from 'three';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import { facesOf, carve, punchOf, volumeOf, ownersOf, regionOf } from './suji-carve.js';
import { frameOf, moveStamp } from './suji-frame.js';
import { STENCILS } from './suji-stencils.js';
import { pathParts } from './suji-pen.js';

export const SUJI0 = { depth: 0.006, margin: 0.012 }, HIGH0 = 0.01;   // [独自]（HIGH0：盛る高さ）
const byId = Object.fromEntries(STENCILS.map((s) => [s.id, s]));
export const hasSuji = (pc) => !!pc.suji?.stamps?.length;
let evaluator = null;
const csg = () => (evaluator ??= Object.assign(new Evaluator(), { attributes: ['position', 'normal'], useGroups: false }));
const tri = (o, h) => { const v = (q) => q.map(([x, y]) => new THREE.Vector2(x, y)), all = [...o, ...h.flat()]; return THREE.ShapeUtils.triangulateShape(v(o), h.map(v)).map((t) => t.map((i) => all[i])); };
const geo = ({ pos, nor }) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3)); return g; };
const brush = (g) => { const b = new Brush(g); b.updateMatrixWorld(); return b; };
function minus(base, cuts) {
  let b = brush(geo(base));
  for (const c of cuts) { const next = csg().evaluate(b, brush(c), SUBTRACTION); b.geometry.dispose(); c.dispose(); b = brush(next.geometry); }
  const g = b.geometry.index ? b.geometry.toNonIndexed() : b.geometry; return { pos: g.attributes.position.array, nor: g.attributes.normal.array };
}
const ray = new THREE.Raycaster(), V = (a) => new THREE.Vector3(...a);
/** 裏まで抜く柱 */
function punches(probe, shape, jobs, margin) {
  const out = [];
  for (const j of jobs) {
    const F = j.frame, n = V(F.n);
    // 柱の長さ：押した所から入って、最初に裏へ抜けた所の先まで（その奥に同じブロックの別の塊があれば、手前で止める）
    ray.set(V(F.p).addScaledVector(n, 0.02), n.clone().negate());
    const ds = ray.intersectObject(probe, false).map((h) => h.distance - 0.02).filter((d, i, a) => !i || d - a[i - 1] > 1e-4), back = ds.length > 2 ? (ds[1] + ds[2]) / 2 : 3;
    const m = new THREE.Matrix4().makeBasis(V(F.r), V(F.u), n).setPosition(...F.p);
    for (const q of punchOf(shape, j, margin)) {
      let g = new THREE.ExtrudeGeometry(new THREE.Shape(q.map(([x, y]) => new THREE.Vector2(x, y))), { depth: back + 0.3, bevelEnabled: false }); g.deleteAttribute('uv'); g.clearGroups(); g.translate(0, 0, -back); g = g.index ? g.toNonIndexed() : g; g.applyMatrix4(m);
      if (F.flip) for (const a of [g.attributes.position.array, g.attributes.normal.array]) for (let i = 0; i < a.length; i += 9) for (let k = 0; k < 3; k++) [a[i + 3 + k], a[i + 6 + k]] = [a[i + 6 + k], a[i + 3 + k]];
      out.push(g);
    }
  }
  return out;
}
/** jobs：[{ frame, region, through, slope }] → { surf, groove }（元の面・溝の面） */
function engrave(base, probe, shape, jobs, opt) {
  const holes = jobs.filter((j) => j.through), cuts = jobs.filter((j) => !j.through), ps = holes.length ? punches(probe, shape, holes, opt.margin) : [];
  // 斜めの彫りと抜きは立体の引き算で。垂直だけなら、面を切り抜いて沈める（三角形が少なく速い）
  if (!ps.length && !cuts.some((j) => j.slope)) { const r = carve(shape, cuts, { ...opt, tri }); if (r) return r; }
  const solid = ps.length ? minus(base, ps) : base;
  const vs = cuts.map((j, i) => volumeOf(shape, j, j.slope, { ...opt, depth: opt.depth * (1 + i * 0.004), tri }, !j.slope)).filter((v) => v?.pos.length);   // （深さを少しずつ変える：交わる溝の底が同じ平面に重ならない）
  const r = vs.length ? minus(solid, vs.map(geo)) : solid, surf = { pos: [], nor: [] }, groove = { pos: [], nor: [] };
  for (let i = 0; i < r.pos.length; i += 9) {
    const a = new THREE.Vector3().fromArray(r.pos, i), b = new THREE.Vector3().fromArray(r.pos, i + 3), c = new THREE.Vector3().fromArray(r.pos, i + 6), n = b.clone().sub(a).cross(c.clone().sub(a)), l = n.length(); if (l < 1e-13) continue;
    n.divideScalar(l); const at = a.add(b).add(c).divideScalar(3), N = new THREE.Vector3(r.nor[i], r.nor[i + 1], r.nor[i + 2]), own = (v) => shape.faces.some((f) => f.n[0] * v.x + f.n[1] * v.y + f.n[2] * v.z > 0.999 && Math.abs(f.n[0] * at.x + f.n[1] * at.y + f.n[2] * at.z - f.d) < 3e-5), t = own(l > 1e-9 ? n : N) ? surf : groove;
    for (let q = 0; q < 9; q++) { t.pos.push(r.pos[i + q]); t.nor.push(r.nor[i + q]); }
  }
  return { surf, groove };
}
/**
 * 三角形の並び（面・墨の色ごとの溝）のつなぎ目をふさぐ。彫った所では、片側だけに頂点のある辺（T 字）や 1e-6 ほどの頂点のずれが残り、そこから奥が
 * 1 ピクセルの点になって見えていた。ほぼ同じ所の頂点を 1 つにそろえ、相手のいない辺の上に頂点があれば、そこで三角形を分ける
 */
function seal(soups) {
  const E = 2e-5, grid = new Map(), P = [], key = (x, y, z) => x * 73856093 + y * 19349663 + z * 83492791;
  const id = (x, y, z) => {
    const g = [x, y, z].map((v) => v / E - 0.5), f = g.map(Math.floor);
    for (let i = 0; i < 8; i++) for (const j of grid.get(key(f[0] + (i & 1), f[1] + ((i >> 1) & 1), f[2] + (i >> 2))) ?? []) { const q = P[j]; if (Math.abs(q[0] - x) < E / 2 && Math.abs(q[1] - y) < E / 2 && Math.abs(q[2] - z) < E / 2) return j; }
    const k = key(Math.floor(x / E), Math.floor(y / E), Math.floor(z / E)); P.push([x, y, z]); (grid.get(k) ?? grid.set(k, []).get(k)).push(P.length - 1); return P.length - 1;
  };
  const T = [];
  soups.forEach((s, o) => { for (let i = 0; i < s.pos.length; i += 9) { const v = [0, 3, 6].map((k) => id(s.pos[i + k], s.pos[i + k + 1], s.pos[i + k + 2])); if (v[0] !== v[1] && v[1] !== v[2] && v[2] !== v[0]) T.push({ o, v, n: [0, 3, 6].map((k) => [s.nor[i + k], s.nor[i + k + 1], s.nor[i + k + 2]]) }); } });
  for (let round = 0; round < 3; round++) {
    const edges = new Map(), EK = (a, b) => a * 4194304 + b;
    for (const t of T) for (let k = 0; k < 3; k++) { const e = EK(t.v[k], t.v[(k + 1) % 3]); edges.set(e, (edges.get(e) ?? 0) + 1); }
    const open = (a, b) => (edges.get(EK(a, b)) ?? 0) > (edges.get(EK(b, a)) ?? 0), lone = (a, b) => open(a, b) || open(b, a), ends = new Set(), list = [];
    for (const t of T) for (let k = 0; k < 3; k++) { const a = t.v[k], b = t.v[(k + 1) % 3]; if (lone(a, b)) { ends.add(a); ends.add(b); if (!t.hot) { t.hot = true; list.push(t); } } }
    if (!list.length || ends.size > 6000) break;
    // 頂点を x の順に並べて、辺の範囲の物だけ見る
    const V = [...ends].sort((a, b) => P[a][0] - P[b][0]), from = (x) => { let lo = 0, hi = V.length; while (lo < hi) { const m = (lo + hi) >> 1; if (P[V[m]][0] < x) lo = m + 1; else hi = m; } return lo; };
    const onEdge = (a, b) => {
      const A = P[a], B = P[b], d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], L = Math.hypot(...d), x1 = Math.max(A[0], B[0]) + E, got = []; if (L < E) return got;
      for (let i = from(Math.min(A[0], B[0]) - E); i < V.length && P[V[i]][0] <= x1; i++) { const c = V[i]; if (c === a || c === b) continue; const q = P[c], w = [q[0] - A[0], q[1] - A[1], q[2] - A[2]], t = (w[0] * d[0] + w[1] * d[1] + w[2] * d[2]) / (L * L); if (t <= 0 || t >= 1) continue; if (Math.hypot(w[0] - d[0] * t, w[1] - d[1] * t, w[2] - d[2] * t) < E * 0.75) got.push([t, c]); }
      return got.sort((x, y) => x[0] - y[0]);
    };
    let n = 0; const add = [], drop = new Set();
    for (const t of list) {
      let todo = [t], k0 = 0; delete t.hot;
      for (let k = 0; k < 3; k++) {   // 元の三角形の辺を 1 本ずつ
        const a = t.v[k], b = t.v[(k + 1) % 3]; if (!lone(a, b)) continue; const on = onEdge(a, b).filter(([, c]) => !t.v.includes(c)); if (!on.length) continue;
        todo = todo.flatMap((q) => { const i = [0, 1, 2].find((m) => q.v[m] === a && q.v[(m + 1) % 3] === b); if (i == null) return [q]; const j = (i + 1) % 3, l = (i + 2) % 3, N = (f) => q.n[i].map((x, m) => x + (q.n[j][m] - x) * f), ring = [[a, q.n[i]], ...on.map(([f, c]) => [c, N(f)]), [b, q.n[j]]]; return ring.slice(1).map(([c, nc], m) => ({ o: q.o, v: [ring[m][0], c, q.v[l]], n: [ring[m][1], nc, q.n[l]] })); });
        k0++;
      }
      if (k0) { n++; drop.add(t); add.push(...todo); }
    }
    if (!n) break;
    let w = 0; for (const t of T) if (!drop.has(t)) T[w++] = t; T.length = w; for (const t of add) T.push(t);
  }
  const out = soups.map(() => ({ pos: [], nor: [] })); for (const t of T) t.v.forEach((v, k) => { out[t.o].pos.push(...P[v]); out[t.o].nor.push(...t.n[k]); });
  return out;
}
/** 斜めの壁の幅：台形は線の幅の 1/4 ずつ（底が半分残る）、V 字は半分近く。型の中のいちばん細い線（穴は半径）で決める */
function slopeOf(s) {
  if (s.through || !s.cut || s.cut === 'box' || s.cut === 'up') return 0;
  const t = byId[s.type] ?? { lines: [{}] }, ws = (t.lines ?? []).map((l) => Math.min(s.line * (l.k ?? 1), (l.max ?? 9) * s.size)), rs = (t.fills ?? []).map((f) => (Math.max(...f.map((q) => q[1])) - Math.min(...f.map((q) => q[1]))) * s.size * Math.min(1, s.wide));
  return (Math.min(...ws, ...rs) / 2) * (s.cut === 'v' ? 0.96 : 0.5);
}
/** 彫る前の形から：面の組と、当たりを見る物（形ごとに 1 回だけ作る） */
const BASE = new WeakMap();
function baseOf(g) {
  let b = BASE.get(g); if (b) return b;
  const q = g.index ? g.toNonIndexed() : g; if (!q.attributes.normal) q.computeVertexNormals();
  const base = { pos: q.attributes.position.array, nor: q.attributes.normal.array }, probe = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  let min = Infinity, max = -Infinity; for (const v of base.pos) { if (v < min) min = v; if (v > max) max = v; }
  b = { base, probe, shape: null, reach: max - min }; BASE.set(g, b); return b;
}
/** 型 s（写しの座標）を、向き n にそって表面へ寄せた点。形を直して面が動いても、面の上に彫る。当たる面が無ければそのまま */
function seat(b, s) {
  const n = V(s.n).normalize(), L = b.reach + 1; ray.set(V(s.p).addScaledVector(n, L), n.clone().negate());
  let best = null, bd = Infinity;
  for (const h of ray.intersectObject(b.probe, false)) { const d = Math.abs(h.distance - L); if (h.face.normal.dot(n) > 0.3 && d < bd) { bd = d; best = h; } }
  return best && bd < b.reach * 0.6 ? best.point.toArray() : s.p;
}
/** 形 g の平らな面の並び（facesOf。彫る前の形で、形ごとに 1 回だけ） */
export const facesIn = (g) => { const b = baseOf(g); return (b.shape ??= facesOf(b.base.pos, b.base.nor)); };
/** 型 s（写しの座標）→ 彫る・盛る仕事。連続線は、当てる向きの替わる所で分かれて何個かになる */
function jobsOf(b, s) {
  const up = s.cut === 'up', how = { through: !!s.through && !up, slope: slopeOf(s), ink: s.ink ?? null, high: up ? s.high ?? HIGH0 : 0 };
  if (s.type !== 'path') { s.p = seat(b, s); return [{ frame: frameOf(s), region: regionOf(byId[s.type], s), ...how }]; }
  // （線は置いた所そのものに彫る：縁の余白で消さない）
  return pathParts(b.shape, s, (q) => seat(b, q), how.slope ? s.line / 2 : 0).map((t) => ({ frame: t.frame, region: regionOf(t, { size: 1, wide: 1, line: s.line }), margin: 0.0005, ...how }));
}
/** 盛り上げた形：面の上にかぶせる（上の面と、まわりの壁）。元の面は下に残す */
function raised(b, jobs, opt) {
  const depth = -jobs[0].high, r = carve(b.shape, jobs, { ...opt, depth, tri }); if (r) return [r.groove];
  return jobs.map((j) => carve(b.shape, [j], { ...opt, depth, tri, straight: true })?.groove).filter(Boolean);   // （とがった折れ目で裏返る時は、1 つずつまっすぐ上へ）
}
/** 写し 1 個の形 g に、ブロック pc の型を彫った形。M：ブロックの座標 → この写しの座標（partgeo.js sujiMat） */
export function engraved(g, pc, M) {
  const b = baseOf(g), sj = { ...SUJI0, ...pc.suji }; facesIn(g);
  const every = sj.stamps.filter((s) => byId[s.type] || (s.type === 'path' && s.pts?.length > 1)).flatMap((s) => jobsOf(b, moveStamp(s, M.elements))), jobs = every.filter((j) => !j.high);
  const r = jobs.length ? engrave(b.base, b.probe, b.shape, jobs, sj) : { surf: b.base, groove: { pos: [], nor: [] } };
  const o = sj.flat || !jobs.length ? null : ownersOf(r.groove, jobs, (j) => j.ink ?? '', tri), by = new Map();
  o?.who.forEach((w, i) => { const c = jobs[w].ink, t = by.get(c) ?? by.set(c, { pos: [], nor: [] }).get(c); for (let k = i * 9; k < i * 9 + 9; k++) { t.pos.push(o.groove.pos[k]); t.nor.push(o.groove.nor[k]); } });
  const [surf, ...inks] = seal([r.surf, ...(o ? by.values() : sj.flat ? [r.groove] : [])]), colors = [...by.keys()];
  // 盛った所：高さと色の同じ物をまとめて。色を選んでいなければパーツの色のまま
  const ups = new Map(); for (const j of every) if (j.high) { const k = `${j.high}|${j.ink ?? ''}`; (ups.get(k) ?? ups.set(k, []).get(k)).push(j); }
  for (const list of ups.values()) for (const t of raised(b, list, { ...sj, root: jobs.length ? sj.depth : 0 })) {
    let to = surf; if (!sj.flat && list[0].ink) { let i = colors.indexOf(list[0].ink); if (i < 0) { i = colors.push(list[0].ink) - 1; inks[i] = { pos: [], nor: [] }; } to = inks[i]; }
    for (const k of ['pos', 'nor']) for (const x of t[k]) to[k].push(x);
  }
  if (sj.flat) return geo({ pos: [...surf.pos, ...inks.flatMap((t) => t.pos)], nor: [...surf.nor, ...inks.flatMap((t) => t.nor)] });
  const out = geo(surf);
  if (inks.length) out.userData.ink = inks.map((t, i) => ({ color: colors[i], geo: geo(t) }));
  return out;
}
/** 墨「自動」の色：パーツの色を暗くした色 */
export const inkAuto = (hex) => '#' + new THREE.Color(hex).multiplyScalar(0.22).getHexString();
