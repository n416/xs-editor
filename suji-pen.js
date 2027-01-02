// スジボリの「連続線」（型 path）：点をつないだ線。辺を押すと、その辺に沿った線になる [依頼主 2027-01-02「図形の特定の辺を自動で連続線として掘ってくれるもの」
// 「CADの連続線コマンドのように繋げられると良い」「あとからも点位置は移動できるといい」]。
// 型 s の pts = [{ p 点, n そこの面の向き, b・m 辺から置いた点だけ：角の元の位置と、辺から 1 離した時に動く分（p = b + m × off） }]、off 辺からの距離、closed 輪。
// p・n・u・size は、ほかの型と同じ所で使う、線の真ん中と広がり（normPath が pts から決める）
import { faceRings, insetFits } from './suji-carve.js';
import { upOf } from './suji-frame.js';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a, b, k = 1) => a.map((x, i) => x + b[i] * k), len = (a) => Math.hypot(...a), unit = (a) => a.map((x) => x / (len(a) || 1)), mid = (a, b) => a.map((x, i) => (x + b[i]) / 2), dist = (a, b) => len(add(a, b, -1));
const SAME = 1e-4;
export const OFF0 = 0.02;   // 辺からの距離の初め [独自]

/** 点 p から線分 a-b までの距離 */
export function segDist3(p, a, b) { const d = add(b, a, -1), t = Math.max(0, Math.min(1, dot(add(p, a, -1), d) / (dot(d, d) || 1))); return dist(p, add(a, d, t)); }
/** 線の区間 [a, b] の並び */
export const segsOf = (s) => s.pts.slice(s.closed ? 0 : 1).map((q, i) => (s.closed ? [q, s.pts[(i + 1) % s.pts.length]] : [s.pts[i], q]));
/** 真ん中・向き・広がりを、pts から決め直す */
export function normPath(s) {
  const L = segsOf(s), c = L[Math.floor((L.length - 1) / 2)], p = mid(c[0].p, c[1].p), n = unit(add(c[0].n, c[1].n));
  return Object.assign(s, { p, n, u: upOf(n), fl: false, rot: 0, wide: 1, size: Math.max(0.02, ...s.pts.map((q) => dist(q.p, p))) });
}
/** 辺からの距離を変える（手で動かした点はそのまま） */
export function offPath(s, off) { s.off = off; for (const q of s.pts) if (q.m) q.p = add(q.b, q.m, off); return normPath(s); }

// ---- 節点を減らす・半分に分ける [依頼主 2027-01-02「連続線の節点を減らしたり、半分に分けたり」] ----
/** 点を減らせるか（線は 2 点、輪は 3 点まで） */
export const canThin = (s) => s.pts.length > (s.closed ? 3 : 2);
/** いちばん目立たない点（消しても線の形が変わりにくい点）の番号。線の両端は残す。面の折れ目にかかる点は後まわし */
export function thinnest(s) {
  const m = s.pts.length; let best = -1, bd = Infinity; if (!canThin(s)) return best;
  for (let i = s.closed ? 0 : 1; i < (s.closed ? m : m - 1); i++) { const a = s.pts[(i + m - 1) % m], q = s.pts[i], b = s.pts[(i + 1) % m], d = segDist3(q.p, a.p, b.p) + (dot(a.n, q.n) > 0.999 && dot(b.n, q.n) > 0.999 ? 0 : 10); if (d < bd - 1e-9) { bd = d; best = i; } }
  return best;
}
/** 点 i で線を切る。輪は、そこで開いた 1 本、ほかは 2 本。返す物は pts の並び（切れない所なら null）。切り口の角が欠けないよう、曲がりの分だけ先へ伸ばす */
export function cutAt(s, i) {
  const m = s.pts.length; if (i < 0 || i >= m || (!s.closed && (i < 1 || i > m - 2))) return null;
  const q = s.pts[i], a = s.pts[(i + m - 1) % m], b = s.pts[(i + 1) % m], x = unit(add(q.p, a.p, -1)), y = unit(add(b.p, q.p, -1)), c = dot(x, y), flat = dot(a.n, q.n) > 0.999 && dot(b.n, q.n) > 0.999, e = flat ? (s.line / 2) * Math.min(1.5, Math.sqrt(Math.max(0, 1 - c) / Math.max(1e-6, 1 + c))) : 0;
  const end = (d, k) => ({ ...structuredClone(q), p: add(q.p, d, e * k), ...(q.b ? { b: add(q.b, d, e * k) } : {}) });
  return s.closed ? [[end(y, -1), ...Array.from({ length: m - 1 }, (_, k) => s.pts[(i + 1 + k) % m]), end(x, 1)]] : [[...s.pts.slice(0, i), end(x, 1)], [end(y, -1), ...s.pts.slice(i + 1)]];
}

/** 点 p（面の上、向き n）が乗っている面 */
function faceAt(shape, p, n) { let best = null, bd = 1e-3; for (const f of shape.faces) { if (dot(f.n, n) < 0.999) continue; const d = Math.abs(dot(f.n, p) - f.d); if (d < bd) { bd = d; best = f; } } return best; }
/** 面の縁の角を、辺から off 離した点の輪の並び。小さい面では、向かいの線とぶつからないよう近づける */
function cornersOf(f, off) {
  let k = 1; while (k > 0.05 && off > 0 && !insetFits(f, off * k * 1.3)) k /= 2;
  return faceRings(f).map((R) => R.map((b, i) => {
    const a = cross(f.n, unit(add(b, R[(i + R.length - 1) % R.length], -1))), c = cross(f.n, unit(add(R[(i + 1) % R.length], b, -1))), q = Math.max(0.25, 1 + dot(a, c)), m = add(a, c).map((x) => (x / q) * k);
    return { p: add(b, m, off), n: f.n, b, m };
  }));
}
/** 押した所の面で、いちばん近い辺・角。near(a, b) は画面での距離（b があれば線分）。{ edge: [点, 点] | null, corner: 点 | null } */
export function pickOn(shape, p, n, off, near, reach) {
  const f = faceAt(shape, p, n), out = { edge: null, corner: null }; if (!f) return out; let be = reach, bc = reach * 0.7;
  for (const R of cornersOf(f, off)) R.forEach((a, i) => { const b = R[(i + 1) % R.length], e = Math.min(near(a.b, b.b), near(a.p, b.p)), c = near(a.p); if (e < be) { be = e; out.edge = [a, b]; } if (c < bc) { bc = c; out.corner = a; } });
  return out;
}
/** 線 have に、押した物 got（辺なら 2 点、点なら 1 点）をつなぐ。辺は近い方の端から。まだ 1 本の時は、have の始まりの側へもつなげる。{ pts, closed } */
export function link(have, got) {
  if (!have.length) return { pts: got, closed: false };
  let pts = have, add2 = got;
  if (got.length === 2) {
    const d = (a, b) => dist(a.p, b.p), ends = [[have, got], [have, got.slice().reverse()], ...(have.length === 2 ? [[have.slice().reverse(), got], [have.slice().reverse(), got.slice().reverse()]] : [])];
    if (have.length === 2 && ends.slice(0, 2).some(([h, g]) => d(h[0], g[0]) < SAME && d(h[1], g[1]) < SAME)) return { pts: have, closed: false };   // （同じ辺をもう一度）
    [pts, add2] = ends.reduce((b, c) => (d(c[0].at(-1), c[1][0]) < d(b[0].at(-1), b[1][0]) - SAME ? c : b));
  }
  const out = pts.slice(); let closed = false;
  for (const q of add2) { if (dist(out.at(-1).p, q.p) < SAME) continue; if (out.length > 2 && dist(out[0].p, q.p) < SAME) { closed = true; break; } out.push(q); }
  return { pts: out, closed };
}

/** となり合う 2 枚の面をまたぐ区間は、折れ目の上に点を入れて、面ごとの区間に分ける（角がきれいにつながる）。to・from：その点から後・前の区間の向き */
function creased(shape, pts, closed) {
  const out = []; pts.forEach((a, i) => {
    out.push(a); const b = pts[i + 1] ?? (closed ? pts[0] : null); if (!b || dot(a.n, b.n) > 0.9999) return;
    const f = faceAt(shape, a.p, a.n), g = faceAt(shape, b.p, b.n); if (!f || !g || f === g) return;
    const k = cross(unit(add(f.n, g.n)), add(b.p, a.p, -1)), e = dot(k, a.p), D = dot(f.n, cross(g.n, k)); if (Math.abs(D) < 1e-9) return;
    const x = [0, 1, 2].map((j) => (f.d * cross(g.n, k)[j] + g.d * cross(k, f.n)[j] + e * cross(f.n, g.n)[j]) / D), on = (h) => faceRings(h).some((R) => R.some((p, j) => segDist3(x, p, R[(j + 1) % R.length]) < 1e-4));
    if (on(f) && on(g) && dist(x, a.p) > 1e-3 && dist(x, b.p) > 1e-3) out.push({ p: x, n: f.n, from: f.n, to: g.n });
  });
  return out;
}

/**
 * 彫る時：線を、当てる向きが同じ区間ごとの形に分ける。区間の向きは、両端の面と、真ん中で触れている面（ちょうど辺の上なら両側）の平均。
 * seat(点) は面の上へ寄せる関数。返す物は [{ frame, lines: [{ pts, closed }], fills }]（大きさは入った物。regionOf へ size 1 で渡す）。ext：斜めに彫る時、つなぎ目の先へ伸ばす長さ
 */
export function pathParts(shape, s, seat, ext = 0) {
  const pts = creased(shape, s.pts.map((q) => ({ n: unit(q.n), p: seat(q) })), !!s.closed), m = pts.length, N = s.closed ? m : m - 1, rings = new Map(), ringOf = (f) => rings.get(f) ?? rings.set(f, faceRings(f)).get(f), tol = Math.max(5e-4, s.line * 0.55);
  const inside = (f, q) => { const [x, y] = f.to2(q); let w = false; for (const R of ringOf(f)) { const P = R.map(f.to2); P.forEach((a, i) => { const b = P[(i + 1) % P.length]; if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) w = !w; }); } return w; };
  const on = (q) => shape.faces.filter((f) => Math.abs(dot(f.n, q) - f.d) < tol && (inside(f, q) || ringOf(f).some((R) => R.some((a, i) => segDist3(q, a, R[(i + 1) % R.length]) < tol)))).map((f) => f.n);
  const dir = Array.from({ length: N }, (_, i) => { const a = pts[i], b = pts[(i + 1) % m], ns = []; if (a.to) return a.to; if (b.from) return b.from; for (const n of [a.n, b.n, ...on(mid(a.p, b.p))]) if (dot(n, a.n) > -0.5 && !ns.some((x) => dot(x, n) > 0.999)) ns.push(n); return unit(ns.reduce((t, n) => add(t, n))); });
  const same = (i, j) => dot(dir[i], dir[j]) > 0.9999, all = dir.every((_, i) => same(0, i));
  let from = 0; if (s.closed && !all) from = dir.findIndex((_, i) => !same(i, (i + N - 1) % N));
  const groups = []; for (let k = 0; k < N; k++) { const i = (from + k) % N, g = groups.at(-1); if (g && same(g[0], i)) g.push(i); else groups.push([i]); }
  return groups.map((g) => {
    const n = dir[g[0]], u = upOf(n), r = cross(u, n), o = pts[g[0]].p, to = (q) => { const w = add(q, o, -1); return [dot(w, r), dot(w, u)]; }, closed = !!s.closed && all;
    const line = (closed ? pts : [...g.map((i) => pts[i]), pts[(g.at(-1) + 1) % m]]).map((q) => to(q.p)), fills = [];
    if (!closed) for (const [k, j, free] of [[0, 1, !s.closed && g[0] === 0], [line.length - 1, line.length - 2, !s.closed && g.at(-1) === N - 1]]) if (!free) {   // 向きの替わるつなぎ目：丸でふさぐ
      const c = line[k], d = [c[0] - line[j][0], c[1] - line[j][1]], l = Math.hypot(...d) || 1; if (ext) line[k] = [c[0] + (d[0] / l) * ext, c[1] + (d[1] / l) * ext];
      else fills.push(Array.from({ length: 12 }, (_, i) => [c[0] + (s.line / 2) * Math.cos((i / 6) * Math.PI), c[1] + (s.line / 2) * Math.sin((i / 6) * Math.PI)]));
    }
    return { frame: { p: o, n, r, u, flip: false }, lines: [{ pts: line, closed }], fills };
  });
}
