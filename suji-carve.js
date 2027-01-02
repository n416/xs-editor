// スジボリの計算：三角形の形（1 ブロック）に、型を当てた溝を彫る。
// 平らな面ごとに、型の線を当てた向きから写して切り抜き、その面から depth だけ沈めた底と、まわりの壁を作る。
// 面の折れ目では、両側の面を沈めた平面の交わる所に底の角を置く（どの面でも深さが同じで、折れ目に隙間ができない）
import ClipperLib from './clipper.js';
const C = ClipperLib, S = 1e6, PT = C.PolyType, CT = C.ClipType, NZ = C.PolyFillType.pftNonZero;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
const ip = ([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) });
const op = (q) => [q.X / S, q.Y / S];
function clip(type, subj, by = []) {
  const c = new C.Clipper(); c.PreserveCollinear = true; c.StrictlySimple = true;
  c.AddPaths(subj, PT.ptSubject, true); if (by.length) c.AddPaths(by, PT.ptClip, true);
  const t = new C.PolyTree(); c.Execute(type, t, NZ, NZ); return t;
}
const pathsOf = (t) => C.Clipper.PolyTreeToPaths(t);
/** 輪の内側の点：いちばん長い辺の真ん中から、少し中へ入った所 */
function inner(p) {
  let b = 0, l = -1; p.forEach((q, i) => { const r = p[(i + 1) % p.length], d = Math.hypot(r.X - q.X, r.Y - q.Y); if (d > l) { l = d; b = i; } });
  const q = p[b], r = p[(b + 1) % p.length], k = (C.Clipper.Orientation(p) ? 3 : -3) / (l || 1); return { X: Math.round((q.X + r.X) / 2 - (r.Y - q.Y) * k), Y: Math.round((q.Y + r.Y) / 2 + (r.X - q.X) * k) };
}
/** 外の輪と、その中の穴の組。（Clipper の木は、縁に接した穴をほかの輪に付ける事があり、そこの面が溝の上にかぶさって、となりに 1 ピクセルの点の穴が開いた。自分で、穴の内側の点を含む、いちばん小さい輪に付ける） */
function exPolys(t) {
  const all = pathsOf(t), out = all.filter((p) => C.Clipper.Orientation(p)).map((outer) => ({ outer, holes: [], area: C.Clipper.Area(outer) })).sort((a, b) => a.area - b.area);
  if (out.length < all.length) for (const h of all) if (!C.Clipper.Orientation(h)) { const p = inner(h), e = out.length < 2 ? out[0] : out.find((o) => o.area > -C.Clipper.Area(h) && C.Clipper.PointInPolygon(p, o.outer) !== 0); e?.holes.push(h); }
  return out;
}
function offset(paths, d, end = C.EndType.etClosedPolygon) { const o = new C.ClipperOffset(4); o.AddPaths(paths, C.JoinType.jtMiter, end); const r = new C.Paths(); o.Execute(r, d * S); return r; }

/** 面 f の縁の輪（3D の点の並び。外は左回り、穴は右回り＝いつも左が面の中）。まっすぐな所の途中の点は抜く */
export function faceRings(f) {
  if (f.rings) return f.rings;
  const turn = (a, b, c) => { const x = b[0] - a[0], y = b[1] - a[1], u = c[0] - b[0], v = c[1] - b[1]; return Math.abs(x * v - y * u) > 2e-3 * Math.hypot(x, y) * Math.hypot(u, v); };
  return (f.rings = exPolys(clip(CT.ctUnion, f.out)).flatMap((e) => [e.outer, ...e.holes]).map((R) => {
    let q = R.map(op); q = q.filter((a, i) => { const b = q[(i + 1) % q.length]; return Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-5; }); return q.filter((b, i) => turn(q[(i + q.length - 1) % q.length], b, q[(i + 1) % q.length])).map(f.to3);
  }).filter((R) => R.length > 2));
}
/** 面 f の縁から d 離しても、中に何か残るか */
export const insetFits = (f, d) => offset(pathsOf(clip(CT.ctUnion, f.out)), -d).length > 0;

const area3 = (t) => Math.abs((t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[2][0] - t[0][0]) * (t[1][1] - t[0][1])) / 2;
/** 穴のある多角形を三角形に分ける。穴が縁に触れる形では tri（earcut）が形をはみ出す・落とす事があるので、面積が合わなければ半分に切ってやり直す */
function fill(tri, e, left = 9) {
  const want = Math.abs(C.Clipper.Area(e.outer)) / S / S - e.holes.reduce((t, h) => t + Math.abs(C.Clipper.Area(h)) / S / S, 0);
  if (want < 1e-11) return [];
  const ts = tri(e.outer.map(op), e.holes.map((q) => q.map(op)));
  if (!left || Math.abs(ts.reduce((t, q) => t + area3(q), 0) - want) < 1e-8 + want * 1e-5) return ts;
  const xs = e.outer.map((q) => q.X), ys = e.outer.map((q) => q.Y), x0 = Math.min(...xs) - 9, x1 = Math.max(...xs) + 9, y0 = Math.min(...ys) - 9, y1 = Math.max(...ys) + 9, wide = x1 - x0 > y1 - y0, m = Math.round(wide ? (x0 + x1) / 2 : (y0 + y1) / 2);
  const rect = (a, b, c, d) => [{ X: a, Y: b }, { X: c, Y: b }, { X: c, Y: d }, { X: a, Y: d }], dir = (q, up) => (C.Clipper.Orientation(q) === up ? q : q.slice().reverse()), all = [dir(e.outer, true), ...e.holes.map((h) => dir(h, false))];
  return (wide ? [rect(x0, y0, m, y1), rect(m, y0, x1, y1)] : [rect(x0, y0, x1, m), rect(x0, m, x1, y1)]).flatMap((r) => exPolys(clip(CT.ctIntersection, all, [r])).flatMap((q) => fill(tri, q, left - 1)));
}

/** 型を、大きさ・伸び・太さを入れた 2D の形に（長さはパーツの長さ） */
export function regionOf(sten, st) {
  const at = ([x, y]) => ip([x * st.size * st.wide, y * st.size]), out = [];
  for (const l of sten.lines ?? []) out.push(...offset([l.pts.map(at)], Math.min(st.line * (l.k ?? 1), (l.max ?? 9) * st.size) / 2, l.closed ? C.EndType.etClosedLine : C.EndType.etOpenButt));
  for (const f of sten.fills ?? []) { const q = f.map(at); if (!C.Clipper.Orientation(q)) q.reverse(); out.push(q); }
  return pathsOf(clip(CT.ctUnion, out));
}

/** 三角形の並び（9 個の数で 1 つ）を、平らな面ごとに分ける */
export function facesOf(pos, nor) {
  const faces = [];
  for (let i = 0; i < pos.length; i += 9) {
    const a = [pos[i], pos[i + 1], pos[i + 2]], b = [pos[i + 3], pos[i + 4], pos[i + 5]], c = [pos[i + 6], pos[i + 7], pos[i + 8]], x = cross(add(b, a, -1), add(c, a, -1));
    if (Math.hypot(...x) < 1e-11) continue;
    const n = unit(x), d = dot(n, a);
    let f = faces.find((g) => dot(g.n, n) > 0.9999 && [a, b, c].every((p) => Math.abs(dot(g.n, p) - g.d) < 4e-6));   // （3 点とも同じ平面の上にある物だけ：ゆるく曲がった面を 1 枚とみなすと、彫らないとなりとの間が開いた）
    if (!f) { const u = unit(cross(Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], n)); f = { n, d, u, v: cross(n, u), tris: [] }; faces.push(f); }
    f.tris.push(i);
  }
  for (const f of faces) {
    f.to2 = (p) => [dot(p, f.u), dot(p, f.v)];
    // （面の上の点 → 3D。元の頂点は元の位置そのもの：升目の丸めでずれると、彫らないとなりの面との間に細い隙間が出て、1 ピクセルの点に見えた）
    f.own = new Map(); for (const i of f.tris) for (const k of [0, 3, 6]) { const p = [pos[i + k], pos[i + k + 1], pos[i + k + 2]], q = ip([dot(p, f.u), dot(p, f.v)]); f.own.set(`${q.X},${q.Y}`, p); }
    f.to3 = ([x, y]) => f.own.get(`${Math.round(x * S)},${Math.round(y * S)}`) ?? add(add(f.n.map((k) => k * f.d), f.u, x), f.v, y);
    // 面の上の点の、陰の向き（なめらかな陰の面だけ。元の三角形の頂点の向きを、点の所で混ぜる）
    const soft = nor && f.tris.some((i) => [0, 3, 6].some((k) => dot([nor[i + k], nor[i + k + 1], nor[i + k + 2]], f.n) < 0.9999));
    const T = soft ? f.tris.map((i) => [0, 3, 6].map((k) => ({ q: [dot([pos[i + k], pos[i + k + 1], pos[i + k + 2]], f.u), dot([pos[i + k], pos[i + k + 1], pos[i + k + 2]], f.v)], n: [nor[i + k], nor[i + k + 1], nor[i + k + 2]] }))) : null;
    f.norAt = !T ? () => f.n : ([x, y]) => {
      let best = null, bw = -Infinity;
      for (const [a, b, c] of T) { const D = (b.q[0] - a.q[0]) * (c.q[1] - a.q[1]) - (c.q[0] - a.q[0]) * (b.q[1] - a.q[1]); if (Math.abs(D) < 1e-14) continue;
        const v = ((x - a.q[0]) * (c.q[1] - a.q[1]) - (c.q[0] - a.q[0]) * (y - a.q[1])) / D, w = ((b.q[0] - a.q[0]) * (y - a.q[1]) - (x - a.q[0]) * (b.q[1] - a.q[1])) / D, m = Math.min(1 - v - w, v, w); if (m > bw) { bw = m; best = [a, b, c, v, w]; } if (m >= 0) break; }
      if (!best) return f.n; const [a, b, c, v, w] = best; return unit(add(add(a.n.map((k) => k * (1 - v - w)), b.n, v), c.n, w));
    };
    f.out = pathsOf(clip(CT.ctUnion, f.tris.map((i) => [0, 3, 6].map((k) => ip(f.to2([pos[i + k], pos[i + k + 1], pos[i + k + 2]]))))));
  }
  return { faces, pos, nor };
}
const segDist = (p, a, b) => { const vx = b[0] - a[0], vy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / (vx * vx + vy * vy || 1))); return Math.hypot(p[0] - a[0] - vx * t, p[1] - a[1] - vy * t); };
const NEAR = 2e-5, onRim = (segs, p, e = 6e-6) => segs.some(([a, b]) => segDist(p, a, b) < e);
const COS = 0.3;   // 当てた向きからこれより寝た面（約 72 度）は彫らない

const fix = (path) => (C.Clipper.Orientation(path) ? path : path.slice().reverse());
const flatOn = (F) => (p) => { const q = add(p, F.p, -1); return [dot(q, F.r), dot(q, F.u)]; };
/**
 * 型の形を、当てた向きから見た外形の内側（縁から margin 離した中）に収める。
 * 急で彫らない面（COS より寝た面）も形の続きなので、縁とは数えない。縁とみなしていた時は、その面との境のへこんだ角から余白を取って、
 * 近くの溝の角を斜めに欠いていた [依頼主 2027-01-02「なんで角が欠けるのか」]。彫る面との境からは、少しだけ（余白の 1/4、3 mm まで）離す
 */
function within(faces, F, region, margin) {
  const flat = flatOn(F), shade = (fs) => fs.flatMap((f) => exPolys(clip(CT.ctUnion, f.out)).flatMap((e) => [fix(e.outer.map((q) => ip(flat(f.to3(op(q)))))), ...e.holes.map((h) => fix(h.map((q) => ip(flat(f.to3(op(q)))))).reverse())]));
  // 影どうしの境の丸めの隙間（1e-6）を、少し太らせてつないでから縁の分だけ縮める
  // 余白を取ると何も残らない細い帯の板は、余白を小さくして彫る（重なった細い板だけ彫れず、そこで溝が途切れて見えた）
  const inset = (fs, d) => { const whole = offset(pathsOf(clip(CT.ctUnion, shade(fs))), 2e-5); let room = []; for (const m of [d, d / 2, d / 4]) { room = offset(whole, -m - 2e-5); if (room.length) break; } return room; };
  const seen = faces.filter((f) => dot(f.n, F.n) > COS), front = faces.filter((f) => dot(f.n, F.n) > 0.02), reg = pathsOf(clip(CT.ctIntersection, region, inset(front, margin)));
  return front.length === seen.length ? reg : pathsOf(clip(CT.ctIntersection, reg, inset(seen, Math.min(margin / 4, 0.003))));
}
/** 裏まで抜く形（型の 2D の輪の並び）。囲んだ中の板が切り離されて浮かないよう、輪の内側は全部抜く */
export function punchOf(shape, { frame: F, region, margin: own }, margin) {
  const reg = within(shape.faces, F, region, own ?? margin);
  return exPolys(clip(CT.ctUnion, exPolys(clip(CT.ctUnion, reg)).map((e) => fix(e.outer)))).map((e) => e.outer.map(op));
}
/**
 * shape（facesOf）に stamps（{ frame, region }）を彫る。{ surf, groove }：それぞれ { pos, nor }。
 * この作り方では彫れない形なら null（呼ぶ側が立体の引き算で彫る）。depth 深さ、margin 形の縁から溝を離す幅。tri(outer, holes) は穴のある多角形を三角形に分ける関数（three の ShapeUtils）
 */
export function carve(shape, stamps, { depth, margin, tri, straight = false, root = 0 }) {
  const { faces, pos, nor } = shape, cut = new Map(), up = depth < 0, sink = straight ? stamps[0].frame.n : null;   // （depth が負：沈める代わりに盛り上げる。straight：型 1 つを、当てた向きにまっすぐ）
  for (const { frame: F, region, margin: own } of stamps) {
    const seen = faces.filter((f) => dot(f.n, F.n) > COS);
    if (!seen.length) continue;
    const reg = within(faces, F, region, own ?? margin);
    if (!reg.length) continue;
    for (const f of seen) {
      const k = dot(f.n, F.n);
      let m = reg.map((path) => path.map((q) => { const [x, y] = op(q), P = add(add(F.p, F.r, x), F.u, y); return ip(f.to2(add(P, F.n, -(dot(f.n, P) - f.d) / k))); }));
      if (F.flip) m = m.map((q) => q.slice().reverse());   // （返した写しは回る向きが逆）
      (cut.get(f) ?? cut.set(f, []).get(f)).push(...m);
    }
  }
  const surf = { pos: [], nor: [] }, groove = { pos: [], nor: [] };
  const put = (o, a, b, c, n) => { const x = cross(add(b, a, -1), add(c, a, -1)), l = Math.hypot(...x); if (l < 1e-13) return; if (dot(x, n) < 0) [b, c] = [c, b]; o.pos.push(...a, ...b, ...c); o.nor.push(...n, ...n, ...n); };
  const putSoft = (f, t) => { let [a, b, c] = t; const P = t.map(f.to3), x = cross(add(P[1], P[0], -1), add(P[2], P[0], -1)); if (Math.hypot(...x) < 1e-13) return; if (dot(x, f.n) < 0) { [b, c] = [c, b]; [P[1], P[2]] = [P[2], P[1]]; } surf.pos.push(...P.flat()); surf.nor.push(...f.norAt(a), ...f.norAt(b), ...f.norAt(c)); };
  // 彫られる面：溝の形 reg を面の中に収める
  const hit = new Map();
  for (const [f, paths] of cut) {
    const reg = exPolys(clip(CT.ctIntersection, pathsOf(clip(CT.ctUnion, paths)), f.out));
    if (reg.length) hit.set(f, { reg, rims: reg.flatMap((e) => [e.outer, ...e.holes].flatMap((p) => p.map((q, i) => [op(q), op(p[(i + 1) % p.length])]))), segs: f.out.flatMap((p) => p.map((q, i) => [op(q), op(p[(i + 1) % p.length])])) });
  }
  // 溝の底の点：その点に集まる彫られる面を、どれも depth だけ沈めた平面の交わる所
  // （折れ目の点は、どの面から見ても同じ点にする：面ごとに計算すると、曲がった形で 0.1 mm ほど食い違い、底に隙間が開いた）
  const memo = [], bottom = (P, f) => {
    if (sink) return add(P, sink, -depth);
    if (!onRim(hit.get(f).segs, f.to2(P), NEAR)) return add(P, f.n, -depth);
    const was = memo.find((m) => Math.abs(m.P[0] - P[0]) < NEAR && Math.abs(m.P[1] - P[1]) < NEAR && Math.abs(m.P[2] - P[2]) < NEAR); if (was) return was.B;
    const ns = []; for (const [g, h] of hit) if ((g === f || (Math.abs(dot(g.n, P) - g.d) < NEAR && onRim(h.segs, g.to2(P), NEAR))) && !ns.some((n) => dot(n, g.n) > 0.999999)) ns.push(g.n);
    let v = ns[0];
    if (ns.length === 2) v = add(ns[0], ns[1]).map((x) => x / Math.max(1 + dot(ns[0], ns[1]), 0.3));
    else if (ns.length > 2) { const [a, b, c] = ns, D = dot(a, cross(b, c)); v = add(add(cross(b, c), cross(c, a)), cross(a, b)).map((x) => x / D); if (ns.length > 3 || Math.abs(D) < 1e-3 || Math.hypot(...v) > 2.5) { v = unit(ns.reduce((t, n) => add(t, n))); v = v.map((x) => x / Math.max(0.5, Math.min(...ns.map((n) => dot(n, v))))); } }
    const B = add(P, v, -depth); memo.push({ P, B }); return B;
  };
  for (const f of faces) {
    const h = hit.get(f);
    if (!h) { for (const i of f.tris) for (let k = 0; k < 9; k++) { surf.pos.push(pos[i + k]); surf.nor.push(nor ? nor[i + k] : f.n[k % 3]); } continue; }
    const R = h.reg.flatMap((e) => [e.outer, ...e.holes]);
    for (const e of exPolys(clip(CT.ctDifference, f.out, R))) for (const t of fill(tri, e)) putSoft(f, t);
    for (const e of h.reg) {
      const low = (path) => path.map((q) => { const P = f.to3(op(q)); return { P, B: bottom(P, f) }; }), O = low(e.outer), H = e.holes.map(low);
      const at = new Map(), flat = (r) => r.map((q) => { const p = ip(f.to2(q.B)); at.set(`${p.X},${p.Y}`, q.B); return p; }), B = (p) => at.get(`${Math.round(p[0] * S)},${Math.round(p[1] * S)}`) ?? add(add(f.n.map((k) => k * (f.d - (sink ? depth * dot(sink, f.n) : depth))), f.u, p[0]), f.v, p[1]);
      const rings = [O, ...H].map(flat), sum = (r) => Math.abs(r.reduce((t, q) => t + C.Clipper.Area(q), 0)) / S / S;
      // （とがった折れ目のすぐ脇では、沈めた底の輪郭が裏返って自分と交わる：この作り方では穴が開くので、立体の引き算に任せる）
      if (Math.abs(sum(C.Clipper.SimplifyPolygons(rings, C.PolyFillType.pftEvenOdd)) - sum(rings)) > 1e-8) return null;
      for (const [a, b, c] of fill(tri, { outer: rings[0], holes: rings.slice(1) })) put(groove, B(a), B(b), B(c), f.n);
      for (const ring of [O, ...H]) {
        const ccw = C.Clipper.Orientation(ring.map((q) => ip(f.to2(q.P)))), inside = ring === O ? ccw : !ccw;
        ring.forEach((a, i) => {
          const b = ring[(i + 1) % ring.length], mid = add(a.P, b.P).map((x) => x / 2), m2 = f.to2(mid);
          if (onRim(h.segs, m2)) for (const [g, k] of hit) if (g !== f && Math.abs(dot(g.n, mid) - g.d) < 1e-5 && onRim(k.segs, g.to2(mid)) && onRim(k.rims, g.to2(mid))) return;   // 折れ目：隣の面の溝へ続く
          const side = cross(f.n, unit(add(b.P, a.P, -1))).map((x) => (inside !== up ? x : -x));   // 溝の中へ向く（盛った時は外へ）
          const A = root ? add(a.P, f.n, -root) : a.P, Z = root ? add(b.P, f.n, -root) : b.P;   // （root：盛った物の壁を、下を通る溝の底まで伸ばす）
          put(groove, A, Z, b.B, side); put(groove, A, b.B, a.B, side);
        });
      }
    }
  }
  return { surf, groove };
}

/**
 * 1 つの型で削り取る立体（閉じた三角形、面は外向き）。slope：壁が斜めに落ちる幅（0 = 垂直。線の半分近くにすると V 字）。
 * 深さは、型の縁からの距離で決める（縁で 0、slope 入った所で depth）。面の折れ目の両側で同じ値になるので、斜めの壁も折れ目でつながる
 */
export function volumeOf(shape, job, slope, opt, straight = false) {
  const { frame: F, region } = job, { depth, tri } = opt, margin = job.margin ?? opt.margin;
  const seen = shape.faces.filter((f) => dot(f.n, F.n) > COS), reg = within(shape.faces, F, region, margin), out = { pos: [], nor: [] };
  if (!reg.length) return null;
  const flat = flatOn(F), UP = 0.002, segs = [], cells = [];
  for (const path of reg) {
    const q = path.map(op), m = q.length, left = q.map((a, i) => { const b = q[(i + 1) % m], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
    const inset = q.map((a, i) => { const p = left[(i + m - 1) % m], n = left[i], k = slope / Math.max(1 + p[0] * n[0] + p[1] * n[1], 0.25); return [a[0] + (p[0] + n[0]) * k, a[1] + (p[1] + n[1]) * k]; });
    q.forEach((a, i) => { const j = (i + 1) % m; segs.push([a, q[j]]); cells.push([a, q[j], inset[j], inset[i]].map(ip)); });
  }
  const deep = (x) => (slope ? Math.min(1, Math.min(...segs.map(([a, b]) => segDist(x, a, b))) / slope) * depth : depth);
  // 型の形を、斜めの壁 1 枚ずつと、残りの底に分ける
  const parts = [];
  if (!slope) parts.push(reg);
  else {
    let rest = reg;
    for (const c of cells) { const got = pathsOf(clip(CT.ctIntersection, rest, pathsOf(clip(CT.ctUnion, [fix(c)])))); if (!got.length) continue; parts.push(got); rest = pathsOf(clip(CT.ctDifference, rest, got)); if (!rest.length) break; }
    if (rest.length) parts.push(rest);
  }
  const onto = (f, paths) => { const k = dot(f.n, F.n), m = paths.map((path) => path.map((q) => { const [x, y] = op(q), P = add(add(F.p, F.r, x), F.u, y); return ip(f.to2(add(P, F.n, -(dot(f.n, P) - f.d) / k))); })); return F.flip ? m.map((q) => q.slice().reverse()) : m; };
  const hit = new Map();
  for (const f of seen) { const r = exPolys(clip(CT.ctIntersection, onto(f, reg), f.out)); if (r.length) hit.set(f, { r, rims: r.flatMap((e) => [e.outer, ...e.holes].flatMap((p) => p.map((q, i) => [op(q), op(p[(i + 1) % p.length])]))), segs: f.out.flatMap((p) => p.map((q, i) => [op(q), op(p[(i + 1) % p.length])])) }); }
  const memo = [];
  const down = (P, f) => {   // 面を 1 だけ沈めた時に、点 P が動く分
    if (!onRim(hit.get(f).segs, f.to2(P), NEAR)) return f.n.map((x) => -x);
    const was = memo.find((m) => Math.abs(m.P[0] - P[0]) < NEAR && Math.abs(m.P[1] - P[1]) < NEAR && Math.abs(m.P[2] - P[2]) < NEAR); if (was) return was.v;
    const ns = []; for (const [g, h] of hit) if ((g === f || (Math.abs(dot(g.n, P) - g.d) < NEAR && onRim(h.segs, g.to2(P), NEAR))) && !ns.some((n) => dot(n, g.n) > 0.999999)) ns.push(g.n);
    let v = unit(ns.reduce((t, n) => add(t, n))); v = v.map((x) => x / Math.max(0.5, Math.min(...ns.map((n) => dot(n, v)))));
    v = v.map((x) => -x); memo.push({ P, v }); return v;
  };
  // （向きは、沈める前の面の上の並びで決める：折れ目の脇の細い所で沈めた三角形が裏返っても、形は閉じたまま）
  const put = (a, b, c) => { const x = cross(add(b, a, -1), add(c, a, -1)); if (Math.hypot(...x) < 1e-14) return; const u = unit(x); out.pos.push(...a, ...b, ...c); out.nor.push(...u, ...u, ...u); };
  for (const [f, h] of hit) {
    const low = (P) => add(P, straight ? F.n.map((x) => -x) : down(P, f), deep(flat(P))), top = (P) => add(P, down(P, f), -UP);
    const polys = parts.flatMap((part) => exPolys(clip(CT.ctIntersection, onto(f, part), f.out)));
    // 隣り合う壁・底の境に、両側とも同じ頂点を入れる（深さは頂点で決まるので、片側だけに頂点があると隙間になる）
    const all = slope ? polys.flatMap((e) => [e.outer, ...e.holes].flat()) : [], seam = (ring) => ring.flatMap((a, i) => {
      const b = ring[(i + 1) % ring.length], dx = b.X - a.X, dy = b.Y - a.Y, L = dx * dx + dy * dy, on = [];
      for (const q of all) { const t = ((q.X - a.X) * dx + (q.Y - a.Y) * dy) / L; if (t > 0 && t < 1 && Math.hypot(q.X - a.X - t * dx, q.Y - a.Y - t * dy) < 4 && Math.hypot(q.X - a.X, q.Y - a.Y) > 4 && Math.hypot(q.X - b.X, q.Y - b.Y) > 4 && !on.some((o) => Math.hypot(o.q.X - q.X, o.q.Y - q.Y) < 4)) on.push({ t, q }); }
      return [a, ...on.sort((x, y) => x.t - y.t).map((o) => o.q)];
    });
    for (const e of polys.map((e) => ({ outer: seam(e.outer), holes: e.holes.map(seam) }))) {
      for (const t of fill(tri, e)) { const left = (t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) > (t[2][0] - t[0][0]) * (t[1][1] - t[0][1]), [a, b, c] = (left ? t : [t[0], t[2], t[1]]).map((p) => f.to3(p)); const turn = (x, y, z) => dot(cross(add(y, x, -1), add(z, x, -1)), f.n), A = low(a), B = low(b), D = low(c);
        // （とがった折れ目のすぐ脇で、沈めた底が裏返る：面の向きでなく、当てた向きにまっすぐ沈めて作り直す）
        if (!straight && turn(a, b, c) > 1e-10 && turn(A, B, D) < 0) return volumeOf(shape, job, slope, opt, true);
        put(top(a), top(b), top(c)); put(A, D, B); }
      // まわりの壁：溝の縁にある辺だけ（斜めの壁どうしの境は除く）
      for (const ring of [e.outer, ...e.holes]) {
        const Q = ring.map((q) => f.to3(op(q))), ccw = C.Clipper.Orientation(ring);
        Q.forEach((a, i) => {
          const b = Q[(i + 1) % Q.length], mid = add(a, b).map((x) => x / 2), m2 = f.to2(mid);
          if (!onRim(h.rims, m2)) return;
          if (onRim(h.segs, m2)) for (const [g, k] of hit) if (g !== f && Math.abs(dot(g.n, mid) - g.d) < 1e-5 && onRim(k.rims, g.to2(mid))) return;   // 折れ目：隣の面の溝へ続く（段の縁のように、隣が彫られない所には壁を作る）
          const [p, q] = (ring === e.outer) === ccw ? [a, b] : [b, a];   // 溝を左に見る向き
          put(top(p), low(q), top(q)); put(top(p), low(p), low(q));
        });
      }
    }
  }
  return out;
}

/**
 * 溝の三角形を、どの型の溝かで分ける（墨の色を型ごとに変えるため）。jobs の番号の並び who（三角形ごと）を返し、groove は境で切り分けた物になる。
 * 重なった所は後から置いた型の物。key(j) が同じ型どうしは分けない
 */
export function ownersOf(groove, jobs, key, tri) {
  if (new Set(jobs.map(key)).size < 2) return { groove, who: new Array(groove.pos.length / 9).fill(0) };
  const J = jobs.map((j, i) => { const rims = j.region.flatMap((p) => p.map((q, k) => [op(q), op(p[(k + 1) % p.length])])); return { i, k: key(j), F: j.frame, flat: flatOn(j.frame), region: j.region, rims, box: [0, 1].flatMap((a) => [Math.min(...rims.map((r) => r[0][a])), Math.max(...rims.map((r) => r[0][a]))]) }; });
  const inside = (q, j) => { let w = false; for (const [a, b] of j.rims) if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) w = !w; return w; };
  const far = (p, j) => { const q = j.flat(p), d = inside(q, j) ? 0 : Math.min(...j.rims.map(([a, b]) => segDist(q, a, b))); return d + Math.abs(dot(add(p, j.F.p, -1), j.F.n)) * 0.02; };
  const near = (p, list) => { let best = list[0], bd = Infinity; for (const j of list) { const d = far(p, j); if (d <= bd + 1e-6) { bd = Math.min(d, bd); best = j; } } return best.i; };
  const out = { pos: [], nor: [] }, who = [], put = (T, n, w) => { const x = cross(add(T[1], T[0], -1), add(T[2], T[0], -1)); if (Math.hypot(...x) < 1e-13) return; if (dot(x, n) < 0) T = [T[0], T[2], T[1]]; out.pos.push(...T.flat()); out.nor.push(...n, ...n, ...n); who.push(w); };
  for (let i = 0; i < groove.pos.length; i += 9) {
    const T = [0, 3, 6].map((k) => [0, 1, 2].map((m) => groove.pos[i + k + m])), n = [0, 1, 2].map((m) => groove.nor[i + m]), mid = T[0].map((v, m) => (v + T[1][m] + T[2][m]) / 3);
    // この三角形に掛かっている型（同じ側を向いていて、範囲が重なる物）
    const on = J.filter((j) => { const q = T.map(j.flat); return [0, 1].every((a) => Math.max(...q.map((p) => p[a])) > j.box[a * 2] - 0.002 && Math.min(...q.map((p) => p[a])) < j.box[a * 2 + 1] + 0.002); });
    const floor = on.filter((j) => dot(n, j.F.n) > COS && Math.abs(dot(add(mid, j.F.p, -1), j.F.n)) < 0.3);
    if (new Set(on.map((j) => j.k)).size < 2 || floor.length < 2) { put(T, n, near(mid, on.length ? on : J)); continue; }
    let left = null; const u = unit(add(T[1], T[0], -1)), G = unit(cross(u, add(T[2], T[0], -1))), v = cross(G, u), f2 = (p) => { const q = add(p, T[0], -1); return [dot(q, u), dot(q, v)]; };   // （平面は三角形そのものの物：n は元の面の向きで、折れ目の底では少し違う。n の平面に載せると頂点がずれて隙間が開いた）
    const own = new Map(T.map((p) => { const q = ip(f2(p)); return [`${q.X},${q.Y}`, p]; })), f3 = ([x, y]) => own.get(`${Math.round(x * S)},${Math.round(y * S)}`) ?? add(add(T[0], u, x), v, y);
    left = [fix(T.map((p) => ip(f2(p))))];
    for (const j of floor.slice().reverse()) {
      const k = dot(G, j.F.n), by = j.region.map((path) => path.map((q) => { const [x, y] = op(q), P = add(add(j.F.p, j.F.r, x), j.F.u, y); return ip(f2(add(P, j.F.n, -dot(G, add(P, T[0], -1)) / k))); })).map((p) => (j.F.flip !== k < 0 ? p.slice().reverse() : p));
      for (const e of exPolys(clip(CT.ctIntersection, left, by))) for (const t of fill(tri, e)) put(t.map(f3), n, j.i);
      left = pathsOf(clip(CT.ctDifference, left, by)); if (!left.length) break;
    }
    if (left.length) for (const e of exPolys(clip(CT.ctUnion, left))) for (const t of fill(tri, e)) { const P = t.map(f3); put(P, n, near(P[0].map((x, m) => (x + P[1][m] + P[2][m]) / 3), on)); }
  }
  return { groove: out, who };
}
