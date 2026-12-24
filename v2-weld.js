// 形態 1・形態 2・途中の形をそろえてまとめる（issue 1360 の 2、v2-midform.js の続き）。
// 書き出しは形ごとに同じ所の頂点をまとめる（xsengine.js の mergeVertices）ので、形態 1 と形態 2 で部品が別の所へ動くと、まとまる頂点が変わって
// 頂点の数・並びがずれる（ジョイントで 270° 回した見本で、体の形 20,542 と 20,558：tools/v2jointgametest.ts）。ゲームは数の違う形を頂点ごとに動かせず、
// 半ばで形ごと替えていた（client/src/models.ts axisMorphPrep の axisSwap）。
// そこで、形態 1・形態 2・途中の形を、まとめずに書き出し（xsengine.js buildGameModel の opt.noMerge）、ここで「どの形でも同じ所の頂点」だけを
// 1 つの対応でまとめる（mergeVertices と同じ 1e-5 の細かさ）。どの形でも頂点の並びが同じになり、数も前とほぼ同じ。素の JavaScript（node でも動く）
import { readGlb, writeGlb, primsOf } from './v2-midform.js';

const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
/** 密な accessor を、詰めた型の並びに（{ arr, nc, meta }。sparse・bufferView の無い物は null） */
export function readAcc(g, ai) {
  const a = g.json.accessors?.[ai];
  if (!a || a.sparse || a.bufferView == null || !COMP[a.componentType] || !NCOMP[a.type]) return null;
  const C = COMP[a.componentType], cs = C.BYTES_PER_ELEMENT, nc = NCOMP[a.type], bv = g.json.bufferViews[a.bufferView];
  const stride = bv.byteStride || cs * nc, base = g.bin.byteOffset + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0), arr = new C(a.count * nc);
  const dv = new DataView(g.bin.buffer);
  const get = { 5120: o => dv.getInt8(o), 5121: o => dv.getUint8(o), 5122: o => dv.getInt16(o, true), 5123: o => dv.getUint16(o, true), 5125: o => dv.getUint32(o, true), 5126: o => dv.getFloat32(o, true) }[a.componentType];
  for (let i = 0; i < a.count; i++) for (let c = 0; c < nc; c++) arr[i * nc + c] = get(base + i * stride + c * cs);
  return { arr, nc, meta: { componentType: a.componentType, type: a.type, ...(a.normalized ? { normalized: true } : {}) } };
}
/** g（readGlb の物）に、並び arr の accessor を足す（新しい bin の欠片は g.more に）。minmax：min・max も書く（POSITION） */
function pushAcc(g, arr, meta, count, minmax, target) {
  const J = g.json, more = g.more ?? (g.more = []), size = () => g.bin.length + more.reduce((s, x) => s + x.length, 0);
  const pad = (4 - (size() % 4)) % 4; if (pad) more.push(new Uint8Array(pad));
  const off = size(), u8 = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  more.push(u8.slice());
  J.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: u8.length, ...(target ? { target } : {}) });
  const acc = { bufferView: J.bufferViews.length - 1, count, ...meta };
  if (minmax) {
    const nc = NCOMP[meta.type], mn = new Array(nc).fill(Infinity), mx = new Array(nc).fill(-Infinity);
    for (let i = 0; i < count; i++) for (let c = 0; c < nc; c++) { const v = arr[i * nc + c]; if (v < mn[c]) mn[c] = v; if (v > mx[c]) mx[c] = v; }
    acc.min = mn; acc.max = mx;
  }
  J.accessors.push(acc);
  return J.accessors.length - 1;
}
/** glb（Uint8Array）の使われていない accessor・bufferView を除いて詰め直す（v2-midform.js addMidShapes の opt.lean が外した属性の分） */
/**
 * 丸い面の頂点（間引きで動かさない物）：P は頂点の位置（xyz の並び）、tri は三角形の索引。同じ位置の頂点は 1 つと見て、隣り合う 2 つの面が
 * CURVE_DEG の間の角で折れる辺の両端に 1 を付けた、頂点ごとの並び（Uint8Array）。tools/weldcurvetest.ts
 */
export function curvedVerts(P, tri) {
  const m0 = P.length / 3, pk = new Map(), pid = new Int32Array(m0);
  for (let i = 0; i < m0; i++) { const k = Math.round(P[i * 3] * 1e5) + ',' + Math.round(P[i * 3 + 1] * 1e5) + ',' + Math.round(P[i * 3 + 2] * 1e5); let id = pk.get(k); if (id === undefined) { id = pk.size; pk.set(k, id); } pid[i] = id; }
  const curved = new Uint8Array(pk.size), edge = new Map(), [lo, hi] = CURVE_DEG.map(d => Math.cos(d * Math.PI / 180)), nt = tri.length / 3;
  for (let t = 0; t < nt; t++) {
    const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2];
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const ln = Math.hypot(nx, ny, nz); if (ln < 1e-12) continue; nx /= ln; ny /= ln; nz /= ln;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const x = pid[p], y = pid[q], k = x < y ? x * 4294967296 + y : y * 4294967296 + x, o = edge.get(k);
      if (o === undefined) { edge.set(k, [nx, ny, nz]); continue; }
      const d = o[0] * nx + o[1] * ny + o[2] * nz;
      if (d < lo && d > hi) { curved[x] = 1; curved[y] = 1; }
    }
  }
  const out = new Uint8Array(m0);
  for (let i = 0; i < m0; i++) out[i] = curved[pid[i]];
  return out;
}
// ---- 間引かない面（作った人が機体エディタ Ver2 で塗った所、v2-keep.js）[依頼主 2026-12-24「モデラーさん的に『ここはつぶしてほしくない！』って部分を簡単に設定できるようにしたい」「面を塗る方式で」] ----
// 模型の体の節（部品の表 extras.xsParts のある節）の extras.xsKeep = [最初の三角形, 数, 最初の三角形, 数, …]（三角形の番号はその節の prim の並び）。
// 間引く道具（下の weldShapes の opt.simplify、tools/glbsimp.ts）はその三角形の頂点を動かさず、間引いた後に、印の頂点だけでできた三角形で書き直す。
/** extras.xsKeep → 三角形ごとの印（nt 個、1 = 間引かない）。無ければ null */
export function keepTris(extras, nt) {
  const k = extras?.xsKeep;
  if (!Array.isArray(k) || !k.length) return null;
  const out = new Uint8Array(nt);
  for (let i = 0; i + 1 < k.length; i += 2) for (let t = Math.max(0, k[i]); t < Math.min(nt, k[i] + k[i + 1]); t++) out[t] = 1;
  return out;
}
/** 三角形ごとの印 → extras.xsKeep の並び（続く三角形をまとめる） */
export function keepRanges(flags) {
  const out = [];
  for (let t = 0; t < flags.length; t++) if (flags[t]) { if (out.length && out[out.length - 2] + out[out.length - 1] === t) out[out.length - 1]++; else out.push(t, 1); }
  return out;
}
export const repackGlb = u8 => repack(readGlb(u8));
/** 使われていない accessor・bufferView を除き、bin を詰め直した glb（まとめた後に残る、まとめる前の並びを捨てる） */
function repack(g) {
  const J = g.json, src = [g.bin, ...(g.more ?? [])], whole = new Uint8Array(src.reduce((s, x) => s + x.length, 0));
  { let o = 0; for (const x of src) { whole.set(x, o); o += x.length; } }
  const useA = new Set(), seeA = i => { if (i != null) useA.add(i); };
  for (const m of J.meshes ?? []) for (const p of m.primitives ?? []) { Object.values(p.attributes ?? {}).forEach(seeA); seeA(p.indices); for (const t of p.targets ?? []) Object.values(t).forEach(seeA); }
  for (const s of J.skins ?? []) seeA(s.inverseBindMatrices);
  for (const an of J.animations ?? []) for (const s of an.samplers ?? []) { seeA(s.input); seeA(s.output); }
  const aMap = new Map(), accs = [];
  (J.accessors ?? []).forEach((a, i) => { if (useA.has(i)) { aMap.set(i, accs.length); accs.push(a); } });
  const remap = i => (i == null ? i : aMap.get(i));
  for (const m of J.meshes ?? []) for (const p of m.primitives ?? []) {
    for (const k in p.attributes) p.attributes[k] = remap(p.attributes[k]);
    if (p.indices != null) p.indices = remap(p.indices);
    for (const t of p.targets ?? []) for (const k in t) t[k] = remap(t[k]);
  }
  for (const s of J.skins ?? []) if (s.inverseBindMatrices != null) s.inverseBindMatrices = remap(s.inverseBindMatrices);
  for (const an of J.animations ?? []) for (const s of an.samplers ?? []) { s.input = remap(s.input); s.output = remap(s.output); }
  J.accessors = accs;
  const useV = new Set();
  for (const a of accs) { if (a.bufferView != null) useV.add(a.bufferView); if (a.sparse) { useV.add(a.sparse.indices.bufferView); useV.add(a.sparse.values.bufferView); } }
  for (const im of J.images ?? []) if (im.bufferView != null) useV.add(im.bufferView);
  const vMap = new Map(), views = [], parts = [];
  let size = 0;
  (J.bufferViews ?? []).forEach((v, i) => {
    if (!useV.has(i)) return;
    const pad = (4 - (size % 4)) % 4; if (pad) { parts.push(new Uint8Array(pad)); size += pad; }
    parts.push(whole.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));
    vMap.set(i, views.length); views.push({ ...v, byteOffset: size }); size += v.byteLength;
  });
  for (const a of accs) { if (a.bufferView != null) a.bufferView = vMap.get(a.bufferView); if (a.sparse) { a.sparse.indices.bufferView = vMap.get(a.sparse.indices.bufferView); a.sparse.values.bufferView = vMap.get(a.sparse.values.bufferView); } }
  for (const im of J.images ?? []) if (im.bufferView != null) im.bufferView = vMap.get(im.bufferView);
  J.bufferViews = views;
  const bin = new Uint8Array(size); { let o = 0; for (const x of parts) { bin.set(x, o); o += x.length; } }
  if (J.buffers?.[0]) J.buffers[0].byteLength = bin.length;
  return writeGlb(J, bin);
}
/** 頂点をまとめる細かさ（xsengine.js の mergeVertices(g, 1e-5) と同じ） */
const WELD = 1e5;
/** 間引きで動かさない丸い面の、隣り合う面の折れる角（度）の幅：回転体・円柱の分割（6〜60 分割で 6°〜60°の手前）。面取りの 45°・箱の 90° は入れない［独自］ */
const CURVE_DEG = [2, 40];
/**
 * まとめずに書き出した形態 1（base）・形態 2（form）・途中の形（mids）の glb を、どの形でも同じ所の頂点だけを 1 つの対応でまとめて返す
 * （{ base, form, mids, joined（一緒にまとめた形の数）}、glb はどれも Uint8Array）。並び（索引）の無い形どうしで、頂点の数がどの glb でも同じ形だけを
 * 一緒にまとめ、数の違う形（形態 2 で出さない部品のある形など）は glb ごとに別々にまとめる（前と同じ：ゲームは半ばで替える）
 */
export function weldShapes(baseU8, formU8, midU8s = [], opt = {}) {   // （opt.simplify：{ simp（meshoptimizer の MeshoptSimplifier）, ratio, err, min }：大きい形を間引く）
  const gs = [baseU8, formU8, ...midU8s].map(readGlb), ps = gs.map(primsOf);
  const weld = (list, solo = false) => {   // list: [{ g, e（primsOf の値） }]。まとめる鍵：最初の glb の属性の全部と、ほかの glb の位置・面の向き
    const prims = list.map(({ g, e }) => g.json.meshes[e.mesh].primitives[e.prim]);
    if (prims.some(p => p.indices != null)) { if (globalThis.__weldDbg) console.log('[count] weld 索引あり ' + prims.map(p => p.indices != null).join(',')); return false; }
    const atts = list.map(({ g }, t) => Object.fromEntries(Object.entries(prims[t].attributes).map(([k, ai]) => [k, readAcc(g, ai)])));
    if (atts.some(a => !a.POSITION || Object.values(a).some(x => !x))) { if (globalThis.__weldDbg) console.log('[count] weld 属性 ' + atts.map(a => Object.keys(a).filter(k => !a[k]).join('+')).join(',')); return false; }
    const n = atts[0].POSITION.arr.length / 3, keyA = [...Object.values(atts[0]), ...atts.slice(1).flatMap(a => [a.POSITION, a.NORMAL].filter(Boolean))];
    // （部品の表：ノードの extras.xsParts = [名前, 骨, 最初の三角形, 三角形の数, 印]（xsengine.js）。間引くと三角形の数と並びが変わり、表が別の部品の三角形を
    //   指していた：可変機の頭の部品が脚・腕の頂点を指し、ロビーの絵が全身で小さく写った［6e56c314f、ハブ 2026-12-07］。間引く時は部品をまたいで頂点を
    //   まとめず（辺を縮めても 1 つの部品の中に留まる）、間引いた後の三角形を部品の順に並べ直して表の範囲を書き直す）
    const S0 = solo ? null : opt.simplify, nodesOf = list.map(({ g, e }) => (g.json.meshes[e.mesh].primitives.length === 1 ? (g.json.nodes ?? []).filter(x => x.mesh === e.mesh && Array.isArray(x.extras?.xsParts)) : []));
    const table = S0 ? nodesOf[0][0]?.extras.xsParts : null, triPart = table ? new Int32Array(n / 3).fill(-1) : null;
    if (table) table.forEach((p, k) => { for (let t = p[2]; t < p[2] + p[3] && t < n / 3; t++) triPart[t] = k; });
    const map = new Uint32Array(n), firsts = [], seen = new Map();
    for (let v = 0; v < n; v++) {
      let key = triPart ? triPart[Math.floor(v / 3)] + '|' : '';
      for (const a of keyA) for (let c = 0; c < a.nc; c++) key += Math.round(a.arr[v * a.nc + c] * WELD) + ',';
      let id = seen.get(key);
      if (id === undefined) { id = firsts.length; firsts.push(v); seen.set(key, id); }
      map[v] = id;
    }
    // （間引き opt.simplify：どの形でも同じ並びの三角形を 1 つの索引で間引き、使わなくなった頂点をどの形からも同じに抜く。変形の途中も頂点ごとに合う）
    let keep = firsts, tri = map;
    const S = solo ? null : opt.simplify, pos0 = atts[0].POSITION;
    if (S && firsts.length >= (S.min ?? 4000) && pos0.arr instanceof Float32Array && atts.every(a => a.POSITION.arr instanceof Float32Array)) {
      // （崩さない物：ほかの形の位置（重み 1）・面の向き NORMAL・色 COLOR_0。角や色の境目も間引く時（flags Permissive）に、平らな板のむら・目の色の筋がつぶれないように）
      const unit = a => { const d = a.meta.normalized ? ({ 5121: 255, 5123: 65535, 5120: 127, 5122: 32767 }[a.meta.componentType] ?? 1) : 1; return (v, c) => a.arr[v * a.nc + c] / d; };
      const cols = [...atts.slice(1, 9).map(a => [unit(a.POSITION), 3, S.weight ?? 1]), ...(atts[0].NORMAL ? [[unit(atts[0].NORMAL), 3, S.wNormal ?? 0.5]] : []), ...(atts[0].COLOR_0 ? [[unit(atts[0].COLOR_0), 3, S.wColor ?? 1]] : [])];
      const m0 = firsts.length, P = new Float32Array(m0 * 3), K = cols.reduce((s, c) => s + c[1], 0), A = new Float32Array(m0 * K), W = cols.flatMap(c => new Array(c[1]).fill(c[2]));
      firsts.forEach((v, i) => { for (let c = 0; c < 3; c++) P[i * 3 + c] = pos0.arr[v * 3 + c]; let o = i * K; for (const [get, nc] of cols) for (let c = 0; c < nc; c++) A[o++] = get(v, c); });
      // （顔は間引かない：頭の骨（名前が head）に重みのある頂点を動かさない。目の細い筋がつぶれた：ドゥンケルデュレ）
      let lock = null;
      { const g0 = list[0].g, node = (g0.json.nodes ?? []).find(x => x.mesh === list[0].e.mesh), sk = node?.skin != null ? g0.json.skins?.[node.skin] : null;
        const heads = new Set((sk?.joints ?? []).map((j, i) => (/^head/.test(g0.json.nodes[j]?.name ?? '') ? i : -1)).filter(i => i >= 0)), J = atts[0].JOINTS_0, Wt = atts[0].WEIGHTS_0;
        if (heads.size && J && Wt) { const w = unit(Wt); lock = new Uint8Array(m0); firsts.forEach((v, i) => { for (let c = 0; c < 4; c++) if (heads.has(J.arr[v * 4 + c]) && w(v, c) > 0) { lock[i] = 1; break; } }); } }
      // （丸い面は間引かない：隣り合う面が CURVE_DEG の間の角で折れる辺（回転体・円柱・球の周り）の頂点を動かさない。間引くと丸い輪の分割が減って
      //   角ばった輪・つぶれた輪になった：ドゥンケルデュレの前腕の輪・胸のカメラ［作者 WonD さん 2026-12-06「胸カメラや腕の謎機構の円形部位が悉くくちゃくちゃ」;
      //   依頼主 2026-12-07「大問題でしょ」「エアラリーもそう」］。崩れの幅（err）を下げても輪の分割は減った。平らな板・箱の角（0°・90°・面取りの 45°）は今までどおり間引く。
      //   opt.simplify.keepCurved === false で前の間引き）
      if (S.keepCurved !== false) { const c = curvedVerts(P, map); lock ??= new Uint8Array(m0); for (let i = 0; i < m0; i++) if (c[i]) lock[i] = 1; }
      // （作った人が塗った「間引かない面」（extras.xsKeep、v2-keep.js）の頂点も動かさない。keepV：間引いた後に印を書き直す）
      const kt = keepTris(nodesOf[0][0]?.extras, n / 3), keepV = kt ? new Uint8Array(m0) : null;
      if (kt) { lock ??= new Uint8Array(m0); for (let t = 0; t < n / 3; t++) if (kt[t]) for (let c = 0; c < 3; c++) { const v = map[t * 3 + c]; lock[v] = 1; keepV[v] = 1; } }
      const want = Math.floor(n * (S.ratio ?? 0.5) / 3) * 3;
      let [ix] = K
        ? S.simp.simplifyWithAttributes(Uint32Array.from(map), P, 3, A, K, W, lock, want, S.err ?? 0.002, S.flags ?? [])
        : S.simp.simplify(Uint32Array.from(map), P, 3, want, S.err ?? 0.002, S.flags ?? []);
      if (table) {   // （三角形を部品の順に。部品は firsts（まとめた頂点の最初の元の頂点）の三角形から：部品をまたいでまとめていないので 1 つに決まる）
        const nt = ix.length / 3, pt = new Int32Array(nt), cnt = new Array(table.length + 1).fill(0);
        for (let i = 0; i < nt; i++) { const k = triPart[Math.floor(firsts[ix[i * 3]] / 3)]; pt[i] = k < 0 ? table.length : k; cnt[pt[i]]++; }
        const at = []; { let s = 0; for (const c of cnt) { at.push(s); s += c; } }
        const out = new Uint32Array(ix.length), put = at.slice();
        for (let i = 0; i < nt; i++) { const o = put[pt[i]]++ * 3; out[o] = ix[i * 3]; out[o + 1] = ix[i * 3 + 1]; out[o + 2] = ix[i * 3 + 2]; }
        ix = out;
        for (const nodes of nodesOf) for (const nd of nodes) nd.extras.xsParts.forEach((p, k) => { if (k < table.length) { p[2] = at[k]; p[3] = cnt[k]; } });
      }
      if (keepV) {   // （間引かない面の印を、間引いた後の三角形で書き直す：3 つの角がみな印の頂点の三角形）
        const nt = ix.length / 3, f = new Uint8Array(nt);
        for (let i = 0; i < nt; i++) f[i] = keepV[ix[i * 3]] & keepV[ix[i * 3 + 1]] & keepV[ix[i * 3 + 2]];
        const r = keepRanges(f);
        for (const nodes of nodesOf) for (const nd of nodes) nd.extras.xsKeep = r;
      }
      const re = new Map(), k2 = [];
      tri = new Uint32Array(ix.length);
      ix.forEach((v, i) => { let j = re.get(v); if (j === undefined) { j = k2.length; re.set(v, j); k2.push(firsts[v]); } tri[i] = j; });
      keep = k2;
      if (globalThis.__weldDbg) console.log('[count] 間引き ' + n / 3 + ' → ' + ix.length / 3 + ' 三角形、頂点 ' + m0 + ' → ' + k2.length);
    }
    const m = keep.length, idx = m > 65535 ? Uint32Array.from(tri) : Uint16Array.from(tri);
    list.forEach(({ g }, t) => {
      const p = prims[t];
      for (const [k, a] of Object.entries(atts[t])) {
        const out = new a.arr.constructor(m * a.nc);
        keep.forEach((v, i) => { for (let c = 0; c < a.nc; c++) out[i * a.nc + c] = a.arr[v * a.nc + c]; });
        p.attributes[k] = pushAcc(g, out, a.meta, m, k === 'POSITION', 34962);
      }
      p.indices = pushAcc(g, idx, { componentType: idx instanceof Uint16Array ? 5123 : 5125, type: 'SCALAR' }, idx.length, false, 34963);
    });
    return true;
  };
  const done = new Set();
  let joined = 0;
  for (const [key, e0] of ps[0]) {
    const es = ps.map(p => p.get(key));
    if (globalThis.__weldDbg) console.log('[count] weld ' + key + ' ' + es.map(e => (e?.pos ? e.pos.length / 3 : 'なし')).join(' '));
    if (!e0.pos || !es.every(e => e?.pos && e.pos.length === e0.pos.length)) continue;
    if (weld(gs.map((g, t) => ({ g, e: es[t] })))) joined++;
    es.forEach((_, t) => done.add(`${t}:${key}`));
  }
  ps.forEach((p, t) => { for (const [key, e] of p) if (!done.has(`${t}:${key}`) && e.pos) weld([{ g: gs[t], e }], true); });
  const out = gs.map(repack);
  return { base: out[0], form: out[1], mids: out.slice(2), joined };
}
