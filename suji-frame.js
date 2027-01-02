// スジボリの型の置き方（three を使わない）。型 1 つ s は、ブロックの座標（置き方 tf・ミラー・繰り返しを掛ける前。面で囲った形は面と同じ座標）で持つ：
//   p 当てた点、n 当てた向き（面の外）、u 型の上の向き、fl 裏返し（左右の写し）、rot 向き（度）、size 大きさ（縦の半分）、wide 横の伸び、line 線の太さ、
//   keep（false：大きさと一緒に太さも変わる）、type 型、cut 彫り方（box・trap・v）、through 裏まで、ink 墨の色（null 自動）、
//   cut が 'up'：彫らずに盛る（high 高さ）、pts・off・closed 連続線（type が path。suji-pen.js）、
//   g 組（同じ組の型は、ほかのブロック・反対側に置いた写し）、c 写しの印
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mul = (a, k) => a.map((x) => x * k), len = (a) => Math.hypot(...a), unit = (a) => mul(a, 1 / (len(a) || 1)), sub = (a, k, b) => a.map((x, i) => x - k * b[i]);
const r6 = (v) => Math.round(v * 1e6) / 1e6;
/** 行列 M（4×4 の並び。three の elements と同じ縦の並び）の線形の部分を v に */
const lin = (M, v) => [0, 1, 2].map((i) => M[i] * v[0] + M[i + 4] * v[1] + M[i + 8] * v[2]);
const col = (M, k) => [M[k * 4], M[k * 4 + 1], M[k * 4 + 2]];
/** 面の向き n の所での、型の上の向き：なるべく上（y）。ほぼ真上・真下を向いた面では前後 */
export function upOf(n) { const ref = Math.abs(n[1]) > 0.9 ? [0, 0, n[1] > 0 ? -1 : 1] : [0, 1, 0]; return unit(sub(ref, dot(ref, n), n)); }
const upright = (s) => { const n = unit(s.n), u = s.u ? sub(s.u, dot(s.u, n), n) : null; return { n, u: u && len(u) > 1e-6 ? unit(u) : upOf(n) }; };
/** 型 s を行列 M で移した型。大きさは形と一緒に伸び縮みし、線の太さは keep なら変わらない */
export function moveStamp(s, M) {
  const { n, u } = upright(s), r = mul(cross(u, n), s.fl ? -1 : 1), a = col(M, 0), b = col(M, 1), c = col(M, 2);
  const det = dot(a, cross(b, c)), sg = det < 0 ? -1 : 1, cof = [cross(b, c), cross(c, a), cross(a, b)];   // （面の向きは、M の逆を転置した物で移る）
  const n1 = unit([0, 1, 2].map((i) => sg * (cof[0][i] * n[0] + cof[1][i] * n[1] + cof[2][i] * n[2]))), u0 = lin(M, u), r0 = lin(M, r), sy = len(u0) || 1, sx = len(r0) || 1;
  const u1 = unit(sub(u0, dot(u0, n1), n1)), fl = !!s.fl !== det < 0;
  const at = (p) => lin(M, p).map((x, i) => r6(x + M[12 + i])), nor = (n) => unit([0, 1, 2].map((i) => sg * (cof[0][i] * n[0] + cof[1][i] * n[1] + cof[2][i] * n[2]))).map(r6);
  const pts = s.pts && { pts: s.pts.map((q) => ({ p: at(q.p), n: nor(q.n), ...(q.m ? { b: at(q.b), m: lin(M, q.m).map(r6) } : {}) })) };   // （連続線の点。suji-pen.js）
  return { ...s, ...pts, p: at(s.p), n: n1.map(r6), u: u1.map(r6), fl, size: r6(s.size * sy), wide: r6((s.wide * sx) / sy), ...(s.keep === false ? { line: r6(s.line * Math.sqrt(sx * sy)) } : {}) };
}
/**
 * moveStamp(t, M) がちょうど v になる t（I は M の逆）。傾けて伸ばしたブロックでは、v を I で移しただけだと横の大きさが少しずれ、
 * 引っぱっている間に積もって 300 コマで 2〜5 倍になっていた [依頼主 2027-01-01「枠が大きくなる事が頻発しています」]
 */
export function backStamp(v, I, M) {
  const t = moveStamp(v, I), b = moveStamp(t, M), q = (a, c) => (c > 0 ? a / c : 1);
  return { ...t, size: t.size * q(v.size, b.size), wide: t.wide * q(v.wide, b.wide), ...(v.keep === false ? { line: t.line * q(v.line, b.line) } : {}) };
}
/** ブロックの suji（{ depth, margin, flat, stamps }）をまるごと移す */
export const moveSuji = (sj, M) => (sj ? { ...sj, stamps: sj.stamps.map((s) => moveStamp(s, M)) } : sj);
/** 当てた型の向き：p・n・右 r・上 u・flip（裏返し）。向き rot を入れた物 */
export function frameOf(s) {
  const { n, u } = upright(s), r = mul(cross(u, n), s.fl ? -1 : 1), a = ((s.rot ?? 0) * Math.PI) / 180, c = Math.cos(a), k = Math.sin(a);
  return { p: s.p.slice(), n, r: r.map((x, i) => x * c + u[i] * k), u: r.map((x, i) => -x * k + u[i] * c), flip: !!s.fl };
}
/** 角の並び from → to が、まるごとの移動・回転・拡大（アフィン）ならその行列、そうでなければ null */
export function affineOf(from, to) {
  if (from.length < 4 || to.length !== from.length || to.some((p) => !p)) return null;
  // 4 点（互いに離れた物）から行列を作り、残りの点で確かめる
  const o = from[0], far = (f) => from.reduce((b, p, i) => (f(p) > f(from[b]) ? i : b), 0), d = (p) => sub(p, 1, o);
  const i1 = far((p) => len(d(p))), e1 = unit(d(from[i1])), i2 = far((p) => len(cross(d(p), e1))), n = unit(cross(d(from[i2]), e1)), i3 = far((p) => Math.abs(dot(d(p), n)));
  const A = [i1, i2, i3].map((i) => d(from[i])), B = [i1, i2, i3].map((i) => sub(to[i], 1, to[0])), D = dot(A[0], cross(A[1], A[2])); if (Math.abs(D) < 1e-12) return null;
  const inv = [cross(A[1], A[2]), cross(A[2], A[0]), cross(A[0], A[1])].map((v) => mul(v, 1 / D)), L = [0, 1, 2].map((c) => [0, 1, 2].map((r) => B[0][r] * inv[0][c] + B[1][r] * inv[1][c] + B[2][r] * inv[2][c]));
  const t = [0, 1, 2].map((r) => to[0][r] - (L[0][r] * o[0] + L[1][r] * o[1] + L[2][r] * o[2])), M = [...L[0], 0, ...L[1], 0, ...L[2], 0, ...t, 1], tol = 1e-4 + len(A[0]) * 1e-4;
  return from.every((p, i) => len(sub(lin(M, p).map((x, k) => x + t[k]), 1, to[i])) < tol) ? M : null;
}
