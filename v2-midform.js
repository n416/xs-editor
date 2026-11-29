// ゲームへ書き出す形態 2 の模型に「途中の形」を入れる（issue 1360 の 2、テスター ポッチャさん 2026-11-29 #色々なツールへの要望：
// 「逆向きに回すにしても、形態の間の動きは短い方へ回ってしまう。大回りもできるように」「編集の画面だけでなく、書き出した機体のゲームの中の変形でも同じに」）。
// ゲームは形態 1 と形態 2 の形の間を頂点ごとにまっすぐ動かす（client/src/models.ts axisMorph）ので、ジョイントで回るパーツは途中で軸の点の回りの円の上を通らず
// （回る板は途中で縮み、270° は短い方へ）、エディタの途中（v2-joints.js の「形態の途中」）と違っていた。
// そこで、エディタの途中の形を進み k_i（ease した後。ゲームの axisMorph の k と同じ）でいくつか焼き（v2.js midDocAt）、形態 2 の模型（<id>_form2.glb）の
// 形ごとに、glTF の morph target として入れる。中身は「その途中の形 − 形態 1 と形態 2 の間をまっすぐ k_i 進んだ所」（位置・面の向き）で、
// まっすぐ動く部品は 0 なので、0 でない頂点だけを sparse の accessor に書く（ファイルはほとんど増えない）。進みの並びは形の extras.xsMidK。
// ゲームはこれを形態 1 → 途中 1 → … → 形態 2 の区切りに直し、区切りごとにまっすぐ動かす（models.ts axisMorphPrep・axisMorphOf）。
// 途中の形を持たない模型（今までの模型、ジョイントで回らない機体）は今までどおり。three.js も ゲームの外の道具も使わない、素の JavaScript（node でも動く）

/** glb（Uint8Array）→ { json, bin（Uint8Array） } */
export function readGlb(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('glb ではありません');
  let at = 12, json = null, bin = new Uint8Array(0);
  while (at + 8 <= u8.byteLength) {
    const len = dv.getUint32(at, true), type = dv.getUint32(at + 4, true), body = u8.subarray(at + 8, at + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === 0x004e4942) bin = body;
    at += 8 + len;
  }
  if (!json) throw new Error('glb に JSON がありません');
  return { json, bin };
}
/** { json, bin } → glb（Uint8Array） */
export function writeGlb(json, bin) {
  const j = new TextEncoder().encode(JSON.stringify(json)), jl = (j.length + 3) & ~3, bl = (bin.length + 3) & ~3;
  const out = new Uint8Array(12 + 8 + jl + (bl ? 8 + bl : 0)), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(j, 20); out.fill(0x20, 20 + j.length, 20 + jl);
  if (bl) { const b = 20 + jl; dv.setUint32(b, bl, true); dv.setUint32(b + 4, 0x004e4942, true); out.set(bin, b + 8); }
  return out;
}
/** 密な float の VEC3 の accessor を Float32Array に（sparse・bufferView の無い物・float でない物は null） */
export function readVec3(g, ai) {
  const a = g.json.accessors?.[ai];
  if (!a || a.type !== 'VEC3' || a.componentType !== 5126 || a.sparse || a.bufferView == null) return null;
  const bv = g.json.bufferViews[a.bufferView], stride = bv.byteStride || 12, base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const dv = new DataView(g.bin.buffer, g.bin.byteOffset, g.bin.byteLength), out = new Float32Array(a.count * 3);
  for (let i = 0; i < a.count; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = dv.getFloat32(base + i * stride + c * 4, true);
  return out;
}
/** 模型の形ごと（節の名前 ＋ 同じ名前の何番目か ＋ 形の中の何番目の組か）→ { mesh（番号）, prim（番号）, pos, nrm（Float32Array）} */
export function primsOf(g) {
  const out = new Map(), seen = new Map(), done = new Set();
  for (const n of g.json.nodes ?? []) {
    if (n.mesh == null) continue;
    const nm = n.name ?? '', i = seen.get(nm) ?? 0; seen.set(nm, i + 1);
    if (done.has(n.mesh)) continue;   // （同じ形を使う 2 つ目の節：形は 1 つ）
    done.add(n.mesh);
    (g.json.meshes[n.mesh].primitives ?? []).forEach((p, pi) => {
      out.set(`${nm}#${i}#${pi}`, { mesh: n.mesh, prim: pi, pos: readVec3(g, p.attributes?.POSITION), nrm: p.attributes?.NORMAL != null ? readVec3(g, p.attributes.NORMAL) : null });
    });
  }
  return out;
}
/** 途中の形の差を「まっすぐの所からのずれ」と見なさない小ささ（模型の座標。XS の模型は 1 = 1 m ほど：0.05 mm）[独自] */
const EPS = 5e-5;
/**
 * 形態 2 の glb（form）に、途中の形（mids[i]：進み ks[i] の形、form と同じ骨・同じ並び）を、形態 1 の glb（base）からの「まっすぐの所からのずれ」として入れる。
 * 頂点の数が base・form・途中の全部で同じ形だけ（違う形はゲームが半ばで形ごと替える：models.ts axisSwap）。ずれのある形が 1 つも無ければ form をそのまま返す。
 * 返すのは { glb（Uint8Array）, prims（入れた形の数）, verts（ずれのある頂点の数の合計）, maxDev（ずれの最大） }
 */
export function addMidShapes(baseU8, formU8, midU8s, ks) {
  const g = readGlb(formU8), b = primsOf(readGlb(baseU8)), mids = midU8s.map(u => primsOf(readGlb(u))), f = primsOf(g);
  const adds = new Map();   // 形の番号 → [{ prim, idx: Uint32Array, dp: Float32Array[], dn: Float32Array[]|null }]
  let verts = 0, maxDev = 0;
  for (const [key, p2] of f) {
    const p1 = b.get(key), pm = mids.map(m => m.get(key));
    if (!p2.pos || !p1?.pos || p1.pos.length !== p2.pos.length || pm.some(m => !m?.pos || m.pos.length !== p2.pos.length)) continue;
    const n = p2.pos.length / 3, withN = !!(p2.nrm && p1.nrm && pm.every(m => m.nrm)), dp = ks.map(() => new Float32Array(n * 3)), dn = withN ? ks.map(() => new Float32Array(n * 3)) : null, on = new Uint8Array(n);
    ks.forEach((k, i) => {
      const M = pm[i].pos;
      for (let v = 0; v < n * 3; v++) {
        const d = M[v] - (p1.pos[v] + (p2.pos[v] - p1.pos[v]) * k);
        dp[i][v] = d;
        if (Math.abs(d) > EPS) on[(v / 3) | 0] = 1;
        if (Math.abs(d) > maxDev) maxDev = Math.abs(d);
      }
      if (dn) { const N = pm[i].nrm; for (let v = 0; v < n * 3; v++) dn[i][v] = N[v] - (p1.nrm[v] + (p2.nrm[v] - p1.nrm[v]) * k); }
    });
    const idx = []; for (let v = 0; v < n; v++) if (on[v]) idx.push(v);
    if (!idx.length) continue;
    verts += idx.length;
    const list = adds.get(p2.mesh) ?? []; list.push({ prim: p2.prim, idx: Uint32Array.from(idx), dp, dn }); adds.set(p2.mesh, list);
  }
  if (!adds.size) return { glb: formU8, prims: 0, verts: 0, maxDev };
  const J = g.json, parts = [g.bin], buf = () => parts.reduce((s, x) => s + x.length, 0);
  const put = (u8) => { const pad = (4 - (buf() % 4)) % 4; if (pad) parts.push(new Uint8Array(pad)); const off = buf(); parts.push(u8); J.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: u8.length }); return J.bufferViews.length - 1; };
  const zero = () => { J.accessors.push({ componentType: 5126, count: 0, type: 'VEC3', min: [0, 0, 0], max: [0, 0, 0] }); return J.accessors.length - 1; };
  let prims = 0;
  for (const [mi, list] of adds) {
    const mesh = J.meshes[mi];
    // （glTF は 1 つの形の組がみな同じ数の target を持つ決まり：ずれの無い組は 0 の target）
    mesh.primitives.forEach((p, pi) => {
      const a = list.find(x => x.prim === pi), cnt = J.accessors[p.attributes.POSITION].count;
      p.targets = ks.map((_, i) => {
        const t = {};
        for (const [name, arrs] of [['POSITION', a?.dp], ['NORMAL', a?.dn]]) {
          if (name === 'NORMAL' && p.attributes.NORMAL == null) continue;
          if (!a || !arrs) { const z = zero(); J.accessors[z].count = cnt; t[name] = z; continue; }
          const vals = new Float32Array(a.idx.length * 3), mn = [0, 0, 0], mx = [0, 0, 0];
          a.idx.forEach((v, j) => { for (let c = 0; c < 3; c++) { const x = arrs[i][v * 3 + c]; vals[j * 3 + c] = x; if (x < mn[c]) mn[c] = x; if (x > mx[c]) mx[c] = x; } });
          const iv = put(new Uint8Array(a.idx.buffer, a.idx.byteOffset, a.idx.byteLength)), vv = put(new Uint8Array(vals.buffer));
          J.accessors.push({ componentType: 5126, count: cnt, type: 'VEC3', min: mn, max: mx, sparse: { count: a.idx.length, indices: { bufferView: iv, componentType: 5125 }, values: { bufferView: vv } } });
          t[name] = J.accessors.length - 1;
        }
        return t;
      });
      p.extras = { ...(p.extras ?? {}), xsMidK: ks.map(k => Math.round(k * 1e6) / 1e6) };
      prims++;
    });
    mesh.weights = ks.map(() => 0);
  }
  const bin = new Uint8Array(buf()); let o = 0; for (const x of parts) { bin.set(x, o); o += x.length; }
  J.buffers[0].byteLength = bin.length;
  return { glb: writeGlb(J, bin), prims, verts, maxDev };
}
/** 途中の形の数を決める回りの角度（度）：ジョイントの回る量のいちばん大きい物を、この角度ごとに区切る [独自：30° の区切りで、回る板の端の通り道の弦が円から 3.4 % 内へ入るまで] */
export const MID_STEP_DEG = 30;
/** 途中の形の数の上限（区切りは 1 つ多い）[独自：模型を書き出す時間とファイルを抑える。8 区切りで 270° も 1 区切り 34°] */
export const MID_MAX = 7;
/** ジョイントの回る量のいちばん大きい物（度）maxDeg から、途中の形の進み（0〜1 の間、等分）。回らなければ空 */
export function midKs(maxDeg) {
  const seg = Math.min(MID_MAX + 1, Math.ceil(Math.abs(maxDeg) / MID_STEP_DEG - 1e-9));
  return seg > 1 ? Array.from({ length: seg - 1 }, (_, i) => (i + 1) / seg) : [];
}
