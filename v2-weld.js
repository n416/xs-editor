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
function readAcc(g, ai) {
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
/**
 * まとめずに書き出した形態 1（base）・形態 2（form）・途中の形（mids）の glb を、どの形でも同じ所の頂点だけを 1 つの対応でまとめて返す
 * （{ base, form, mids, joined（一緒にまとめた形の数）}、glb はどれも Uint8Array）。並び（索引）の無い形どうしで、頂点の数がどの glb でも同じ形だけを
 * 一緒にまとめ、数の違う形（形態 2 で出さない部品のある形など）は glb ごとに別々にまとめる（前と同じ：ゲームは半ばで替える）
 */
export function weldShapes(baseU8, formU8, midU8s = []) {
  const gs = [baseU8, formU8, ...midU8s].map(readGlb), ps = gs.map(primsOf);
  const weld = list => {   // list: [{ g, e（primsOf の値） }]。まとめる鍵：最初の glb の属性の全部と、ほかの glb の位置・面の向き
    const prims = list.map(({ g, e }) => g.json.meshes[e.mesh].primitives[e.prim]);
    if (prims.some(p => p.indices != null)) return false;
    const atts = list.map(({ g }, t) => Object.fromEntries(Object.entries(prims[t].attributes).map(([k, ai]) => [k, readAcc(g, ai)])));
    if (atts.some(a => !a.POSITION || Object.values(a).some(x => !x))) return false;
    const n = atts[0].POSITION.arr.length / 3, keyA = [...Object.values(atts[0]), ...atts.slice(1).flatMap(a => [a.POSITION, a.NORMAL].filter(Boolean))];
    const map = new Uint32Array(n), firsts = [], seen = new Map();
    for (let v = 0; v < n; v++) {
      let key = '';
      for (const a of keyA) for (let c = 0; c < a.nc; c++) key += Math.round(a.arr[v * a.nc + c] * WELD) + ',';
      let id = seen.get(key);
      if (id === undefined) { id = firsts.length; firsts.push(v); seen.set(key, id); }
      map[v] = id;
    }
    const m = firsts.length, idx = m > 65535 ? map : Uint16Array.from(map);
    list.forEach(({ g }, t) => {
      const p = prims[t];
      for (const [k, a] of Object.entries(atts[t])) {
        const out = new a.arr.constructor(m * a.nc);
        firsts.forEach((v, i) => { for (let c = 0; c < a.nc; c++) out[i * a.nc + c] = a.arr[v * a.nc + c]; });
        p.attributes[k] = pushAcc(g, out, a.meta, m, k === 'POSITION', 34962);
      }
      p.indices = pushAcc(g, idx, { componentType: idx instanceof Uint16Array ? 5123 : 5125, type: 'SCALAR' }, n, false, 34963);
    });
    return true;
  };
  const done = new Set();
  let joined = 0;
  for (const [key, e0] of ps[0]) {
    const es = ps.map(p => p.get(key));
    if (!e0.pos || !es.every(e => e?.pos && e.pos.length === e0.pos.length)) continue;
    if (weld(gs.map((g, t) => ({ g, e: es[t] })))) joined++;
    es.forEach((_, t) => done.add(`${t}:${key}`));
  }
  ps.forEach((p, t) => { for (const [key, e] of p) if (!done.has(`${t}:${key}`) && e.pos) weld([{ g: gs[t], e }]); });
  const out = gs.map(repack);
  return { base: out[0], form: out[1], mids: out.slice(2), joined };
}
