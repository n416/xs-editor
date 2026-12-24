// 間引かない面（機体エディタ Ver2）：作った人が「ここはつぶしてほしくない」所を 3D の機体の面に塗る。
// [依頼主 2026-12-24「モデラーさん的に『ここはつぶしてほしくない！』って部分を簡単に設定できるようにしたい」「面を塗る方式で」]
//   塗り：置いたパーツ item.keep = [[x, y, z, r], [x, y, z, r, 入れ物], …]（筆の球。座標はその置いたパーツの入れ物（'main' はパーツの Group、
//   ほかは骨ごとの入れ物 g.userData.extra。デカールの d.on と同じ）の座標。パーツを動かす・回す・大きさを変えても一緒に付いて行く）。
//   書き出し（v2.js exportGame0）：機体の座標の球に直し（keepSpheres）、書き出した glb の体の節の三角形のうち、真ん中が球に入る物に
//   印 extras.xsKeep（v2-weld.js keepRanges）を付ける（markKeep）。間引く道具（v2-weld.js weldShapes の opt.simplify・tools/glbsimp.ts）は
//   その三角形の頂点を動かさない。ゲームは印を読まない（見た目・当たりは変わらない）。
// [独自] 筆の大きさ・球の数の上限・塗りの色は、ここで決めた値。
import * as THREE from 'three';
import { readGlb, writeGlb } from './v2-midform.js';
import { readAcc, keepRanges } from './v2-weld.js';
import { holderOfHit } from './v2-decal.js';

/** 筆の半径（機体の座標。機体の背丈がおよそ 2） */
export const KEEP_R = { min: 0.01, max: 0.3, def: 0.05 };
/** 1 つの機体の球の数の上限（保存の大きさ） */
export const KEEP_MAX = 3000;
const r5 = v => Math.round(v * 1e5) / 1e5;

/** 塗りの球の数（機体ぜんたい） */
export const keepCount = items => items.reduce((s, it) => s + (it?.keep?.length ?? 0), 0);
const holderOf = (g, on) => (!on || on === 'main' ? g : g?.userData.extra?.get(on) ?? null);
/** 入れ物の大きさ（球の半径を世界の長さにする：縦横高さの平均） */
const scaleOf = m => { const s = new THREE.Vector3(); m.decompose(new THREE.Vector3(), new THREE.Quaternion(), s); return (Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3; };

/** 当たり（Raycaster の物）の所に塗る（erase：消す）。groups[i] の置いたパーツへ。r は世界の長さ。変わったら true */
export function paintAt(items, groups, hit, r, erase) {
  const i = hit.object.userData.index, g = groups[i], it = items[i], hd = g && it && holderOfHit(hit.object, g);
  if (!hd) return false;
  hd.h.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(hd.h.matrixWorld).invert(), p = hit.point.clone().applyMatrix4(inv), rl = r / (scaleOf(hd.h.matrixWorld) || 1);
  const on = hd.key === 'main' ? null : hd.key;
  if (erase) {   // （筆の中に真ん中のある球を外す。入れ物の違う球は残す）
    const before = it.keep?.length ?? 0;
    if (!before) return false;
    it.keep = it.keep.filter(s => (s[4] ?? null) !== on || Math.hypot(s[0] - p.x, s[1] - p.y, s[2] - p.z) > rl);
    if (!it.keep.length) delete it.keep;
    return (it.keep?.length ?? 0) !== before;
  }
  // （前の球と近すぎる所は足さない：なぞると球が増えすぎる）
  if (it.keep?.some(s => (s[4] ?? null) === on && Math.abs(s[3] - rl) < rl * 0.2 && Math.hypot(s[0] - p.x, s[1] - p.y, s[2] - p.z) < rl * 0.35)) return false;
  if (keepCount(items) >= KEEP_MAX) return 'full';
  (it.keep ??= []).push([r5(p.x), r5(p.y), r5(p.z), r5(rl), ...(on ? [on] : [])]);
  return true;
}

/** 機体の座標（root の座標）の球 [[x, y, z, r], …]（書き出しの印を付ける用） */
export function keepSpheres(items, groups, root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), out = [], v = new THREE.Vector3();
  items.forEach((it, i) => {
    if (!it?.keep?.length || !groups[i]) return;
    for (const s of it.keep) {
      const h = holderOf(groups[i], s[4]);
      if (!h) continue;
      const M = new THREE.Matrix4().multiplyMatrices(inv, h.matrixWorld);
      v.set(s[0], s[1], s[2]).applyMatrix4(M);
      out.push([v.x, v.y, v.z, s[3] * scaleOf(M)]);
    }
  });
  return out;
}

/** 球を升に分けて、点が入るかを速く見る */
function sphereTest(spheres) {
  const cell = Math.max(1e-3, ...spheres.map(s => s[3])) * 2, grid = new Map(), key = (a, b, c) => a + ',' + b + ',' + c;
  for (const s of spheres) {
    const [x, y, z, r] = s;
    for (let a = Math.floor((x - r) / cell); a <= Math.floor((x + r) / cell); a++) for (let b = Math.floor((y - r) / cell); b <= Math.floor((y + r) / cell); b++) for (let c = Math.floor((z - r) / cell); c <= Math.floor((z + r) / cell); c++) {
      const k = key(a, b, c); (grid.get(k) ?? grid.set(k, []).get(k)).push(s);
    }
  }
  return (x, y, z) => { for (const s of grid.get(key(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell))) ?? []) if ((x - s[0]) ** 2 + (y - s[1]) ** 2 + (z - s[2]) ** 2 <= s[3] * s[3]) return true; return false; };
}

/** 書き出した glb（Uint8Array）の体の節（部品の表 extras.xsParts のある節）に、球に入る三角形の印 extras.xsKeep を付ける。
 *  glb の座標は機体の座標の (−x, y − floor, −z)（xsengine.js buildGameModel）。{ glb, tris（印を付けた三角形の数） } */
export function markKeep(u8, spheres, floor) {
  if (!spheres.length) return { glb: u8, tris: 0 };
  const g = readGlb(u8), inside = sphereTest(spheres);
  let tris = 0;
  for (const nd of g.json.nodes ?? []) {
    if (nd.mesh == null || !Array.isArray(nd.extras?.xsParts)) continue;
    const prims = g.json.meshes[nd.mesh].primitives;
    if (prims.length !== 1) continue;
    const pos = readAcc(g, prims[0].attributes.POSITION)?.arr, idx = prims[0].indices != null ? readAcc(g, prims[0].indices)?.arr : null;
    if (!pos) continue;
    const nt = (idx ? idx.length : pos.length / 3) / 3, f = new Uint8Array(nt), at = idx ? (k => idx[k]) : (k => k);
    for (let t = 0; t < nt; t++) {
      let x = 0, y = 0, z = 0;
      for (let c = 0; c < 3; c++) { const v = at(t * 3 + c); x += pos[v * 3]; y += pos[v * 3 + 1]; z += pos[v * 3 + 2]; }
      if (inside(-x / 3, y / 3 + floor, -z / 3)) { f[t] = 1; tris++; }
    }
    const r = keepRanges(f);
    if (r.length) nd.extras.xsKeep = r; else delete nd.extras.xsKeep;
  }
  return { glb: writeGlb(g.json, g.bin), tris };
}

// ---- 塗った面を見せる ----
const overlayMat = new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
let made = [];
export function clearKeepView() { for (const m of made) { m.parent?.remove(m); m.geometry.dispose(); } made = []; }
/** 塗った所（球に真ん中の入る三角形）を色の膜で出す。only：その置いたパーツの番号だけ作り直す（なぞっている間） */
export function showKeep(items, groups, on, only = null) {
  if (only == null) clearKeepView();
  else { made = made.filter(m => { if (m.userData.keepOf !== only) return true; m.parent?.remove(m); m.geometry.dispose(); return false; }); }
  if (!on) return;
  const _v = new THREE.Vector3();
  items.forEach((it, i) => {
    if ((only != null && i !== only) || !it?.keep?.length || !groups[i]) return;
    const g = groups[i];
    g.updateMatrixWorld(true);
    for (const [, e] of g.userData.extra ?? []) e.updateMatrixWorld(true);
    const meshes = [];
    for (const root of [g, ...(g.userData.extra?.values() ?? [])]) root.traverse(o => { if (o.isMesh && !o.userData.keepOf && o.userData.index === i && o.geometry?.attributes.position) meshes.push(o); });
    for (const m of meshes) {
      const hd = holderOfHit(m, g);
      if (!hd) continue;
      const list = it.keep.filter(s => (s[4] ?? 'main') === hd.key);
      if (!list.length) continue;
      const inside = sphereTest(list), M = new THREE.Matrix4().copy(hd.h.matrixWorld).invert().multiply(m.matrixWorld);
      const pos = m.geometry.attributes.position, ix = m.geometry.index, nt = (ix ? ix.count : pos.count) / 3, out = [];
      for (let t = 0; t < nt; t++) {
        const a = ix ? ix.getX(t * 3) : t * 3, b = ix ? ix.getX(t * 3 + 1) : t * 3 + 1, c = ix ? ix.getX(t * 3 + 2) : t * 3 + 2;
        _v.set((pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3, (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3).applyMatrix4(M);
        if (!inside(_v.x, _v.y, _v.z)) continue;
        for (const v of [a, b, c]) out.push(pos.getX(v), pos.getY(v), pos.getZ(v));
      }
      if (!out.length) continue;
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
      const o = new THREE.Mesh(geo, overlayMat);
      o.userData.keepOf = i; o.raycast = () => {}; o.renderOrder = 5;
      m.add(o); made.push(o);
    }
  });
}
