// デカールをゲームの模型（書き出した .glb）に焼き込む（issue 1751）。
// [依頼主 2026-12-16「ゲームに出せるのは4枚にしなよ」「複数を1枚にまとめる機能は、エディタ自体に実装すべきでしょ」
//  「機体申請時に見れるようにすればいいだけでは」：出してよいかは申請の時に、デカールを写した小さな絵で見る]
// 機体の先の GAME_DECAL_MAX 枚（置いたパーツの順）だけ。絵は 1 枚の地図（atlas）にまとめ、形も 1 つ：ゲームで 1 機 1 回の描画。
// やり方：エディタが面へ投影したデカールの形（v2-decal.js）の頂点を、模型の近い所（LOD0 の三角形）の上の点に置き直し、その三角形の頂点の骨の重みを写す
// （模型の骨に付いて動く）。形態 2 の模型（opt.form）は、形態 1 と頂点ごとに対応する（v2-weld.js）ので、同じ三角形の同じ割合の所に置く：
// 変形でも体の面について行く。外れた後の模型（purged）は、その模型の三角形へ同じように置き直し、外れた部品の上のデカールは消える。
// three.js は使うが、glb はそのまま読み書き（v2-midform.js readGlb・writeGlb）：ほかの中身は 1 バイトも変えない。
import * as THREE from 'three';
import { readGlb, writeGlb } from './v2-midform.js';

const NEAR = 0.05;     // デカールの頂点から模型の面まで、これより遠い三角形は捨てる（エディタの単位。機体の高さが約 3）[独自]
const LIFT = 0.003;    // 面から浮かす高さ（体の面とちらつかないように）[独自]
const CELL = 512, PAD = 4;   // 地図の 1 枚の升（px）と、升の縁の余白 [独自]

// ---- glb の accessor ----
const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const NORM = { 5121: 255, 5123: 65535, 5120: 127, 5122: 32767 };
function readAcc(g, ai) {
  const a = g.json.accessors?.[ai];
  if (!a || a.bufferView == null || a.sparse) return null;
  const bv = g.json.bufferViews[a.bufferView], T = COMP[a.componentType], nc = NC[a.type], size = T.BYTES_PER_ELEMENT;
  const stride = bv.byteStride || nc * size, base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const dv = new DataView(g.bin.buffer, g.bin.byteOffset, g.bin.byteLength), out = new Float32Array(a.count * nc);
  const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
  const div = a.normalized ? NORM[a.componentType] ?? 1 : 1;
  for (let i = 0; i < a.count; i++) for (let c = 0; c < nc; c++) out[i * nc + c] = dv[get](base + i * stride + c * size, true) / div;
  return { arr: out, nc, count: a.count };
}
/** LOD0 の体の形（xs_ の節で、骨の付いた物。手持ちの武器 gun・bazooka と、前に焼いたデカールは除く）→ [{ name, pos, nrm, idx, J, W, skin }] */
function bodyPrims(g) {
  const out = [], seen = new Map();
  (g.json.nodes ?? []).forEach(n => {
    if (n.mesh == null || n.skin == null || !/^xs_/.test(n.name ?? '') || /_lod\d/.test(n.name) || /^xs_(gun|bazooka|decal)/.test(n.name)) return;
    const c = seen.get(n.name) ?? 0; seen.set(n.name, c + 1);
    g.json.meshes[n.mesh].primitives.forEach((p, k) => {
      const pos = readAcc(g, p.attributes.POSITION), J = readAcc(g, p.attributes.JOINTS_0), W = readAcc(g, p.attributes.WEIGHTS_0);
      if (!pos || !J || !W || (p.mode ?? 4) !== 4) return;
      const nrm = p.attributes.NORMAL != null ? readAcc(g, p.attributes.NORMAL) : null, idx = p.indices != null ? readAcc(g, p.indices) : null;
      out.push({ key: `${n.name}#${c}#${k}`, pos: pos.arr, nrm: nrm?.arr ?? null, idx: idx?.arr ?? null, J: J.arr, W: W.arr, skin: n.skin, tris: (idx ? idx.count : pos.count) / 3 });
    });
  });
  return out;
}
const vi = (p, t, c) => (p.idx ? p.idx[t * 3 + c] : t * 3 + c);

// ---- 頂点を模型の面へ置き直す ----
const _tri = new THREE.Triangle(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Vector3(), _bc = new THREE.Vector3();
/** 点 v（ゲームの座標）の、いちばん近い三角形 → { p（prims の番号）, t, bary: [3], d } か null。cand：調べる三角形の [p, t] の並び */
function nearestOn(prims, cand, v) {
  let best = null;
  for (let i = 0; i < cand.length; i += 2) {
    const P = prims[cand[i]], t = cand[i + 1];
    _a.fromArray(P.pos, vi(P, t, 0) * 3); _b.fromArray(P.pos, vi(P, t, 1) * 3); _c.fromArray(P.pos, vi(P, t, 2) * 3);
    _tri.set(_a, _b, _c); _tri.closestPointToPoint(v, _q);
    const d = _q.distanceToSquared(v);
    if (!best || d < best.d) { _tri.getBarycoord(_q, _bc); best = { p: cand[i], t, bary: [_bc.x, _bc.y, _bc.z], d }; }
  }
  if (best) best.d = Math.sqrt(best.d);
  return best;
}
/** 箱 box（ゲームの座標）に掛かる三角形 → [p, t, …] */
function trisIn(prims, box) {
  const out = [], tb = new THREE.Box3();
  prims.forEach((P, p) => {
    for (let t = 0; t < P.tris; t++) {
      tb.makeEmpty();
      for (let c = 0; c < 3; c++) { const o = vi(P, t, c) * 3; tb.expandByPoint(_a.set(P.pos[o], P.pos[o + 1], P.pos[o + 2])); }
      if (tb.intersectsBox(box)) out.push(p, t);
    }
  });
  return out;
}
/** 三角形の上の点と面の向き（頂点の面の向きを割合で混ぜる。無ければ三角形の向き） */
function pointOn(P, t, bary, outP, outN) {
  outP.set(0, 0, 0); outN.set(0, 0, 0);
  for (let c = 0; c < 3; c++) {
    const v = vi(P, t, c);
    outP.x += P.pos[v * 3] * bary[c]; outP.y += P.pos[v * 3 + 1] * bary[c]; outP.z += P.pos[v * 3 + 2] * bary[c];
    if (P.nrm) { outN.x += P.nrm[v * 3] * bary[c]; outN.y += P.nrm[v * 3 + 1] * bary[c]; outN.z += P.nrm[v * 3 + 2] * bary[c]; }
  }
  if (!P.nrm || outN.lengthSq() < 1e-12) {
    _a.fromArray(P.pos, vi(P, t, 0) * 3); _b.fromArray(P.pos, vi(P, t, 1) * 3); _c.fromArray(P.pos, vi(P, t, 2) * 3);
    _tri.set(_a, _b, _c).getNormal(outN);
  }
  outN.normalize();
}

/** デカールの形（エディタの座標の三角形の並び）を、ある模型の面に置き直した「どの三角形のどの割合か」の並び。
 *  decals: [{ pos: Float32Array（エディタの座標、3 頂点ずつ）, uv: Float32Array（three の向き）, nrm: Float32Array, cell: [x0, y0, x1, y1]（地図の 0〜1、上が 0） }] */
function anchor(prims, decals, floor) {
  const all = [];
  for (const d of decals) {
    const n = d.pos.length / 3, box = new THREE.Box3(), G = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { G[i * 3] = -d.pos[i * 3]; G[i * 3 + 1] = d.pos[i * 3 + 1] - floor; G[i * 3 + 2] = -d.pos[i * 3 + 2]; box.expandByPoint(_a.fromArray(G, i * 3)); }
    box.expandByScalar(NEAR);
    const cand = trisIn(prims, box), v = new THREE.Vector3();
    for (let t = 0; t < n / 3; t++) {
      const hit = [];
      for (let c = 0; c < 3; c++) { const h = nearestOn(prims, cand, v.fromArray(G, (t * 3 + c) * 3)); if (!h || h.d > NEAR) break; hit.push(h); }
      if (hit.length < 3) continue;   // （面から遠い：外れた部品の上・形の違う所）
      for (let c = 0; c < 3; c++) {
        const k = t * 3 + c, [x0, y0, x1, y1] = d.cell, u = d.uv[k * 2], w = d.uv[k * 2 + 1];
        all.push({ ...hit[c], uv: [x0 + (x1 - x0) * u, y0 + (y1 - y0) * (1 - w)] });   // （glTF の UV は上が 0：three の v を返す）
      }
    }
  }
  return all;
}
/** 置き直した点の並びを、模型 g の面の上へ（形態 2 は同じ三角形の同じ割合で）→ glb の新しい中身。点の無い時は null */
function append(g, prims, pts, png) {
  if (!pts.length) return null;
  const n = pts.length, P = new Float32Array(n * 3), N = new Float32Array(n * 3), UV = new Float32Array(n * 2), J = new Uint16Array(n * 4), W = new Float32Array(n * 4);
  const skin0 = prims[pts[0].p].skin, joints0 = g.json.skins[skin0].joints, p = new THREE.Vector3(), nr = new THREE.Vector3();
  pts.forEach((h, i) => {
    const Pm = prims[h.p];
    pointOn(Pm, h.t, h.bary, p, nr);
    p.addScaledVector(nr, LIFT);
    P.set([p.x, p.y, p.z], i * 3); N.set([nr.x, nr.y, nr.z], i * 3); UV.set(h.uv, i * 2);
    const c = h.bary.indexOf(Math.max(...h.bary)), v = vi(Pm, h.t, c), js = g.json.skins[Pm.skin].joints;   // （いちばん近い頂点の骨と重み）
    for (let k = 0; k < 4; k++) { const node = js[Pm.J[v * 4 + k]], j = joints0.indexOf(node); J[i * 4 + k] = j < 0 ? 0 : j; W[i * 4 + k] = j < 0 ? 0 : Pm.W[v * 4 + k]; }
    const s = W[i * 4] + W[i * 4 + 1] + W[i * 4 + 2] + W[i * 4 + 3]; if (s > 0) for (let k = 0; k < 4; k++) W[i * 4 + k] /= s; else W[i * 4] = 1;
  });
  const json = structuredClone(g.json), chunks = [g.bin];
  let len = g.bin.length;
  const pad4 = () => { const r = (4 - (len % 4)) % 4; if (r) { chunks.push(new Uint8Array(r)); len += r; } };
  const view = (u8, target) => { pad4(); json.bufferViews.push({ buffer: 0, byteOffset: len, byteLength: u8.byteLength, ...(target ? { target } : {}) }); chunks.push(u8); len += u8.byteLength; return json.bufferViews.length - 1; };
  const acc = (arr, type, componentType, extra = {}) => { json.accessors.push({ bufferView: view(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength), 34962), componentType, count: n, type, ...extra }); return json.accessors.length - 1; };
  const box = new THREE.Box3(); for (let i = 0; i < n; i++) box.expandByPoint(_a.fromArray(P, i * 3));
  const attributes = {
    POSITION: acc(P, 'VEC3', 5126, { min: box.min.toArray(), max: box.max.toArray() }), NORMAL: acc(N, 'VEC3', 5126), TEXCOORD_0: acc(UV, 'VEC2', 5126),
    JOINTS_0: acc(J, 'VEC4', 5123), WEIGHTS_0: acc(W, 'VEC4', 5126),
  };
  json.images ??= []; json.textures ??= []; json.samplers ??= []; json.materials ??= [];
  json.images.push({ bufferView: view(png), mimeType: 'image/png' });
  json.samplers.push({ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 });
  json.textures.push({ sampler: json.samplers.length - 1, source: json.images.length - 1 });
  json.materials.push({ name: 'decal', pbrMetallicRoughness: { baseColorTexture: { index: json.textures.length - 1 }, metallicFactor: 0.2, roughnessFactor: 0.6 }, alphaMode: 'BLEND' });
  json.meshes.push({ name: 'xs_decal', primitives: [{ attributes, material: json.materials.length - 1, mode: 4 }] });
  json.nodes.push({ name: 'xs_decal', mesh: json.meshes.length - 1, skin: skin0 });
  const me = json.nodes.length - 1, body = json.nodes.findIndex(x => /^xs_body/.test(x.name ?? '') && x.skin != null);
  const parent = json.nodes.findIndex(x => x.children?.includes(body >= 0 ? body : json.nodes.findIndex(y => y.skin != null)));
  if (parent >= 0) json.nodes[parent].children.push(me); else json.scenes[json.scene ?? 0].nodes.push(me);
  pad4();
  const bin = new Uint8Array(len); let at = 0; for (const c of chunks) { bin.set(c, at); at += c.byteLength; }
  json.buffers[0].byteLength = len;
  return writeGlb(json, bin);
}

/** 地図：何枚かの絵（canvas・読み終えた Image）を 1 枚の PNG にまとめる → { png: Uint8Array, cells: [[x0, y0, x1, y1]…]（0〜1） } */
export async function atlasOf(srcs) {
  const cols = srcs.length > 1 ? 2 : 1, rows = srcs.length > 2 ? 2 : 1, cv = document.createElement('canvas');
  cv.width = CELL * cols; cv.height = CELL * rows;
  const g = cv.getContext('2d'), cells = [];
  srcs.forEach((s, i) => {
    const x = (i % cols) * CELL + PAD, y = Math.floor(i / cols) * CELL + PAD, w = CELL - PAD * 2;
    g.drawImage(s, x, y, w, w);   // （升いっぱいに伸ばす：UV が絵の全体を指すので、模型の上の縦横はデカールのまま）
    cells.push([x / cv.width, y / cv.height, (x + w) / cv.width, (y + w) / cv.height]);
  });
  const blob = await new Promise(ok => cv.toBlob(ok, 'image/png'));
  return { png: new Uint8Array(await blob.arrayBuffer()), cells };
}

/** 書き出した glb（base64）にデカールを焼く。decals：エディタの形（atlasOf の cells の cell を付けた物）、floor：書き出しの床の高さ（エディタの座標）。
 *  out：{ glb, purged?, form? }（base64）→ 焼いた物（無い物はそのまま）と、焼けた三角形の数 */
export function bakeDecals(out, decals, png, floor, b64bytes, bytesB64) {
  if (!decals.length || !out.glb) return { ...out, decalTris: 0 };
  const base = readGlb(b64bytes(out.glb)), bp = bodyPrims(base), pts = anchor(bp, decals, floor);
  const res = { ...out, decalTris: pts.length / 3 };
  const g0 = append(base, bp, pts, png);
  if (!g0) return res;
  res.glb = bytesB64(g0);
  if (out.form) {   // （形態 2：同じ名前の形の同じ三角形。頂点の数が合わない形の上の点は形態 1 の所のまま）
    const fg = readGlb(b64bytes(out.form)), fp = bodyPrims(fg), byKey = new Map(fp.map((P, i) => [P.key, i]));
    const fpts = pts.map(h => { const k = byKey.get(bp[h.p].key), F = fp[k]; return F && F.tris === bp[h.p].tris ? { ...h, p: k } : null; });
    if (fpts.every(Boolean)) { const f = append(fg, fp, fpts, png); if (f) res.form = bytesB64(f); }
  }
  if (out.purged) {   // （外れた後：その模型の面へ置き直す。外れた部品の上のデカールは消える）
    const pg = readGlb(b64bytes(out.purged)), pp = bodyPrims(pg), p = append(pg, pp, anchor(pp, decals, floor), png);
    if (p) res.purged = bytesB64(p);
  }
  return res;
}
