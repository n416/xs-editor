// The game export and the two checks (connections, joints) of an XS, without any screen.
// Input: the parts of 機体エディタ's documents ({ name, kind, op, color, pos, rot, scl, pts / planes / tris / mesh, ... }: DEFAULTS below),
// or a unit of 機体エディタ Ver2 (applyUnit: unitparts.js turns it into such parts). Output: the skinned .glb the game loads
// (docs/models.md: the bones, three LODs, the material classes, the attachment points) and what the checks found.
// Used by 機体エディタ Ver2 (v2.js: ゲーム用に書き出す / チェックだけする) and, through engine.html, by tools/exportxs.ts and tools/bodyxs.ts.
// This code came out of 機体エディタ 1 (index.html) as it was — the same shapes, the same numbers (copied once; 機体エディタ 1 was removed on 2026-10-02).
// This file is now the source.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { toCreasedNormals, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Brush, Evaluator, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';
import { MeshBVH } from 'three-mesh-bvh';
import { buildHull, hullReach } from './hull.js';
import { hull2, pushAngle } from './skirtpush.js';
import { doubleJoint, ELBOW_AXES, KNEE_AXES, BEND } from './doublejoint.js';
import { MESHES, ensureMeshes, applyJoints, meshGeometry, IMPORT_BONES } from './meshparts.js';
import { registerUnit, unitParts } from './unitparts.js';
import { setLegsDrive, setWheelsDrive, isTirePart } from './freeparts.js';
import { bodyParts, register, byId, pivotOffsets, WRIST_LABEL, HAND_LABEL, wristCentre, isHandName } from './bodyparts.js';

const deg = THREE.MathUtils.degToRad;

// ---------- parts ----------
const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
export const DEFAULTS = {
  name: '部品', kind: 'extrude', op: 'add', color: '#c3c9d2', mirror: false,
  pts: rect(0.8, 0.8), depth: 0.4, bevel: 0.04, bevelSegs: 1, corner: 0, cornerSegs: 1, taper: 1, tiltY: 0, ridge: 0,
  segments: 24, arrayCount: 1, arrayStep: [0, 0.15, 0], metal: 0.55, rough: 0.38, blockout: false, bone: 'auto', team: false, glow: null, pivot: 'auto',
  noHit: false,            // not counted in the joint check's cutting-in (power pipes, lights)
  orb: null,               // a part of an orb (ORB) from the body generator: { i: its number, size: 's' | 'm' | 'l', len, dock: [x, y, z] its dock in the part's frame }
  noHeight: false,         // not counted in the XS's height (wings and back gear that rise above the head)
  gun: null,               // a hand weapon the game hides for melee: true / false, null = by its name
  mouth: null,             // where a weapon's shot leaves, chosen on the block (機体エディタ Ver2 「武器の口」, issue #144): one of MOUTH_NODE's keys; null = by its name
  opacity: null,           // a see-through part (lights from the body generator): 0..1, null = solid
  alpha: null,             // Ver2's paint made this part see-through (its colour role's 透明度, issue #746): 0..1, null = solid. The unit's
                           //     model draws it so (materials of its own, transparent); `opacity` is not used there
  formAlpha: null,         // ... and in Ver2's other 形態 (issue #863): { form number (2..): opacity 0..1, 1 = solid }, only the forms that differ
                           //     from form 1. Its own materials again, which carry it (userData.formAlpha, glTF extras) for the game's AXIS shape
  fin: false,              // 塗りの役の質感（Ver2 の paint.finish、issue #2134）で metal・rough が決まった部品：質感ごとに別の材質にする（平均しない）
  pos: [0, 0, 0], rot: [0, 0, 0], scl: [1, 1, 1],
  side: null, top: null,   // extrude only: outlines seen from the side [[z, y], ...] and from above [[x, z], ...]; null = none
  planes: null,            // kind 'hull' only: the planes of a convex solid [[nx, ny, nz, d, bevel?], ...] (hull.js); n·p ≤ d is kept
  mesh: null,              // kind 'mesh' only: the id of an imported mesh (IndexedDB), shown instead of an outline
  tris: null, nors: null,  // kind 'tri' only: the triangles themselves (positions and normals, 9 numbers a triangle), from 機体エディタ Ver2's
  trisLow: null,           //     parts editor (pushed-out / turned / cut blocks: partgeo.js); trisLow: the plainer shape for the far LODs
  joint: null,             // imported meshes: where the bone this part rides on turns, in the part's own frame
  rig: null,               // a skinned imported mesh: { bone name: [x, y, z] } where each bone turns, in the part's frame
  joints: null,            // an imported mesh cut by joint spheres: { joint: { p: [x, y, z], r } } in the part's frame
  regions: null,           // ... and the pieces given to a bone by hand: [{ bone, lassos: [{ view, pts: [[u, v]] }], subs, picks, unpicks, skip }]
                           //     (picks / unpicks: plates clicked, [{ p, n, a }]: the point, the face's normal, the crease angle)
                           //     (a lasso goes right through its view; subs: lassos cut out; skip: leave what earlier regions took)
  wings: null,             // ... whether it has wing joints
  fromBones: null,         // ... imported with bones of its own: their weights are what is not given by hand (not the spheres)
  blend: null,             // a part that bends over a joint (機体エディタ Ver2's bellows, partgeo.js blendOf): { to: bone group, a, b, pivot }
                           //     in the part's frame: at a it is all its own bone's, at b all `to`'s, shared on the way; `to` turns at pivot
  bendJoint: null,         // 関節で曲げる（機体エディタ Ver2 のブロックの欄、issue 1384）：{ to: 隣の骨の組（'arm' 上腕・'fore' 前腕・'leg' 太もも・'shin' すね・'foot' 足・'torso' 胴・'hips' 腰・'head' 頭）, w: 幅 }。
                           //     付く骨とその隣の骨の間の関節（書き出しの関節の位置）を中心に、幅 w の間で頂点の重みを付く骨から隣の骨へなめらかに移す（blendOfPiece）。
                           //     隣どうしでない骨の組なら何もしない（硬い部品のまま）
  mid: null,               // ... and the x of its centre line (left and right spheres mirror about it; none = 0)
  precut: false,           // kind 'tri' from Ver2, already cut by the cutters of its own part (partgeo.js): not cut again here
  mouthN: null,            // 武器の口の撃つ順番（mouthOrder、1〜99）。null = 番号なし
  jet: null,               // Ver2's nozzle part or flame point (parts/back/jetshield.js): { r: the mouth's radius, point: a flame point with no
                           //     shape (a blockout) }; its mouth at the part's origin, blowing along its -z. A flame comes out of each (nozzlesOf);
                           //     with a flame point among them, from these alone (the parts named 噴射口 no longer)
  fx: null,                // Ver2's smoke / spark point (parts/back/jetshield.js fxpoint, issue 1024): { k, w, n, s } (fxOf); a blockout at
                           //     the point, blowing along its -z. Exported as a bone fx_<n> with these in its extras (buildGameModel)
  stow: null,              // Ver2's 武器を掛ける点 (parts/back/jetshield.js stowgun / stowmelee, issue 1318): 'gun' | 'melee'; a blockout at the
                           //     weapon's middle, its tip along -z, its top along +y. Exported as the bone stow_gun / stow_melee (buildGameModel)
  stowKinds: null,         // ... a gun's: the families of gun hung there (issue 1545, jetshield.js STOW_FAMILY; none or empty: any). The bone's extras
  shield: false,           // a part of the shield's look (Ver2: a part on the bone 盾; a blockout): exported as the node `shield` (buildGameModel)
  roman: 0,                // ロマン砲変形 (Ver2's item.roman, issue #795): weapon slot × 2, + 1 when it shows only once that slot is spent (else it comes
                           //     off then); 0 none. 8: comes off when the XS's special system starts (Ver2's item.sysPurge /
                           //     pc.sysPurge, issue 1546). The game model's vertices carry it (_ROMAN; client/src/roman.ts)
  formw: 0,                // 「ゲームで形態 2 になる時」の、Ver2 のブロック・置いたパーツだけの決まり（issue 1377、v2-forms.js formWhenCode）: 0 follows the
                           //     unit's (adj.formWhen). The game model's vertices carry it (_FORMW; client/src/models.ts axisMorphPrep)
  tireOwn: false,          // 置いたパーツまるごと 1 本のタイヤ（Ver2 の「付ける骨」の「タイヤ」、issue 1787。unitparts.js）：tireBone が置いたパーツ（src）ごとにまとめる
};
const FIELDS = Object.keys(DEFAULTS);


let parts = [];
let sceneAi = '';     // the AI the model was made with ('' = not recorded); kept with the document
let sceneRole = '';   // what the XS is for (raid / heavy / ...): decides the moves the joint check plays
// 骨の原点のずらし（Ver2 の adj.pivot、issue 1388）：ゲームの骨の名前 → [dx, dy, dz]（エディタの座標）。applyUnit が入れ、load が空にする。jointPositions が最後に足す
let pivotOff = {};
let nextId = 1;

function makePart(data) {
  const p = { id: nextId++ };
  for (const k of FIELDS) p[k] = structuredClone(data[k] ?? DEFAULTS[k]);
  p.src = data.src ?? null;   // the placed part of 機体エディタ Ver2 it came from (its number in the unit's items; unitparts.js). Not saved with the part
  p.proxy = new THREE.Object3D();   // where the part is (position, rotation, scale)
  p.proxy.position.fromArray(p.pos);
  p.proxy.rotation.set(...p.rot);
  p.proxy.scale.fromArray(p.scl);
  return p;
}
function serialize(p) {
  const out = {};
  for (const k of FIELDS) out[k] = structuredClone(p[k]);
  out.pos = p.proxy.position.toArray();
  out.rot = [p.proxy.rotation.x, p.proxy.rotation.y, p.proxy.rotation.z];
  out.scl = p.proxy.scale.toArray();
  return out;
}
const getPart = id => parts.find(p => p.id === id);

// ---------- geometry ----------
// 2D profile corners: replace each vertex by a chamfer (segs=1) or a rounded arc (segs>1)
function roundCorners(pts, r, segs, closed) {
  if (r <= 0) return pts.map(p => p.slice());
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (!closed && (i === 0 || i === n - 1)) { out.push(p.slice()); continue; }
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const v1 = [a[0] - p[0], a[1] - p[1]], v2 = [b[0] - p[0], b[1] - p[1]];
    const l1 = Math.hypot(...v1), l2 = Math.hypot(...v2);
    const d = Math.min(r, l1 * 0.45, l2 * 0.45);
    if (d < 1e-4) { out.push(p.slice()); continue; }
    const s = [p[0] + v1[0] / l1 * d, p[1] + v1[1] / l1 * d];
    const e = [p[0] + v2[0] / l2 * d, p[1] + v2[1] / l2 * d];
    for (let k = 0; k <= segs; k++) {
      const t = k / segs, u = 1 - t;
      out.push([u * u * s[0] + 2 * u * t * p[0] + t * t * e[0], u * u * s[1] + 2 * u * t * p[1] + t * t * e[1]]);
    }
  }
  return out;
}

function signedArea(loop) {
  let a = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i], q = loop[(i + 1) % loop.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

// closed silhouette of a lathe profile (right half, including the axis)
function latheLoop(p) {
  const pts = roundCorners(p.pts.map(([x, y]) => [Math.max(0, x), y]), p.corner, p.cornerSegs, false);
  let loop = [[0, pts[0][1]], ...pts, [0, pts[pts.length - 1][1]]];
  loop = loop.filter((v, i) => i === 0 || Math.hypot(v[0] - loop[i - 1][0], v[1] - loop[i - 1][1]) > 1e-6);
  if (signedArea(loop) < 0) loop.reverse();
  return loop;
}

function buildLocalGeometry(p) {
  if (p.kind === 'mesh') return meshGeometry(p);
  const key = p.kind === 'tri' ? `tri${p.tris?.length ?? 0}${p._lod ? 'L' : ''}` : JSON.stringify([p.kind, p.pts, p.depth, p.bevel, p.bevelSegs, p.corner, p.cornerSegs, p.taper, p.tiltY, p.ridge, p.segments, p.side, p.top, p.planes]);
  if (p._geoKey === key) return p._geo;
  let g;
  if (p.kind === 'tri') {   // triangles as they are (Ver2's parts editor made the shape: partgeo.js)
    const low = p._lod && p.trisLow;
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(low || p.tris || [], 3));
    if (!low && p.nors?.length === p.tris?.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(p.nors, 3)); else g.computeVertexNormals();
    p._geo?.dispose();
    p._geo = g; p._geoKey = key;
    return g;
  }
  if (p.kind === 'hull') {   // a convex solid cut out by its planes, its edges bevelled (hull.js)
    const h = buildHull(p.planes ?? [], { bevel: p.bevel, bevelSegs: p.bevelSegs, reach: hullReach(p.planes ?? []) });
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(h.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(h.normals, 3));
    p._geo?.dispose();
    p._geo = g; p._geoKey = key;
    return g;
  }
  if (p.kind === 'extrude') {
    const pts = roundCorners(p.pts, p.corner, p.cornerSegs, true);
    const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const b = Math.min(p.bevel, p.depth * 0.45);
    const inner = Math.max(0.001, p.depth - 2 * b);
    g = new THREE.ExtrudeGeometry(shape, {
      depth: inner, curveSegments: 1,
      bevelEnabled: b > 0.0005, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: p.bevelSegs,
    });
    g.translate(0, 0, -inner / 2);
    if (p.taper !== 1) {
      const pos = g.attributes.position, half = p.depth / 2;
      for (let i = 0; i < pos.count; i++) {
        const t = (pos.getZ(i) + half) / p.depth;
        const s = 1 + (p.taper - 1) * t;
        pos.setXY(i, pos.getX(i) * s, pos.getY(i) * s);
      }
    }
    // Angle the faces: thickness varies with height (tiltY) and shrinks away from the centre line (ridge),
    // so the front becomes sloped and/or folded into two planes. Rates are per unit of local x/y, which lets
    // a plate with the same pos/tiltY/ridge and a slightly larger depth sit flush on the sloped surface.
    if (p.tiltY || p.ridge) {
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const k = Math.max(0.05, 1 + p.tiltY * pos.getY(i) - p.ridge * Math.abs(pos.getX(i)));
        pos.setZ(i, pos.getZ(i) * k);
      }
    }
    if (p.side || p.top) g = carve(g, p);
  } else {
    g = new THREE.LatheGeometry(latheLoop(p).map(([x, y]) => new THREE.Vector2(x, y)), p.segments);
  }
  g.deleteAttribute('uv');
  g = toCreasedNormals(g, deg(35));
  p._geo?.dispose();
  p._geo = g; p._geoKey = key;
  return g;
}

// The side and top outlines: of the part pushed out from its front outline, keep only what also lies inside the
// side outline (pushed out across x) and the top outline (pushed out up and down). Three views of one solid.
const SIDE_TURN = new THREE.Matrix4().makeRotationY(-Math.PI / 2);   // outline x -> local z, extruded along x
const TOP_TURN = new THREE.Matrix4().makeRotationX(Math.PI / 2);     // outline y -> local z, extruded along y
let carveEval = null;
function carve(g, p) {
  carveEval ??= Object.assign(new Evaluator(), { attributes: ['position', 'normal'], useGroups: false });
  g.deleteAttribute('uv'); g.clearGroups();
  g.computeBoundingBox();
  const reach = g.boundingBox.getSize(new THREE.Vector3()).length() + 1;
  let brush = new Brush(g); brush.updateMatrixWorld();
  for (const [pts, turn] of [[p.side, SIDE_TURN], [p.top, TOP_TURN]]) {
    if (!Array.isArray(pts) || pts.length < 3) continue;
    const loop = roundCorners(pts, p.corner, p.cornerSegs, true);
    const prism = new THREE.ExtrudeGeometry(new THREE.Shape(loop.map(([a, b]) => new THREE.Vector2(a, b))), { depth: 2 * reach, bevelEnabled: false, curveSegments: 1 });
    prism.translate(0, 0, -reach).applyMatrix4(turn);
    prism.deleteAttribute('uv'); prism.clearGroups();
    const cut = new Brush(prism); cut.updateMatrixWorld();
    const next = carveEval.evaluate(brush, cut, INTERSECTION);
    prism.dispose();
    if (!next.geometry.attributes.position?.count) { next.geometry.dispose(); continue; }   // no overlap: leave the part whole
    if (brush.geometry !== g) brush.geometry.dispose();
    brush = next;
  }
  if (brush.geometry !== g) g.dispose();
  return brush.geometry;
}

function flipWinding(g) {
  for (const name of ['position', 'normal']) {
    const a = g.attributes[name].array;
    for (let i = 0; i < a.length; i += 9)
      for (let k = 0; k < 3; k++) { const t = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = t; }
  }
}

const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1);
function worldGeometries(p) {
  const base = buildLocalGeometry(p);
  p.proxy.updateMatrixWorld();
  const mats = [];
  for (let k = 0; k < Math.max(1, p.arrayCount); k++) {
    const m = new THREE.Matrix4().makeTranslation(p.arrayStep[0] * k, p.arrayStep[1] * k, p.arrayStep[2] * k).multiply(p.proxy.matrixWorld);
    mats.push(m);
    if (p.mirror) mats.push(MIRROR.clone().multiply(m));
  }
  return mats.map(m => {
    const g = base.clone().applyMatrix4(m);
    if (m.determinant() < 0) flipWinding(g);
    g.computeBoundingBox();
    return g;
  });
}

// ---------- the solid shapes: every part in place, the cutting parts taken out of the parts listed above them ----------
const evaluator = Object.assign(new Evaluator(), { attributes: ['position', 'normal'], useGroups: false });
const resultGroup = new THREE.Group();   // one mesh for every copy of every solid part (userData.partId)
let cutters = [];
function rebuild() {
  for (const o of [...resultGroup.children]) { o.geometry?.dispose(); resultGroup.remove(o); }
  for (const b of cutters) b.geometry.dispose();
  cutters = [];
  // a cutting part only cuts the parts listed above it, so later parts (eyes in a recess) survive; and a cutting piece of a placed part of
  // 機体エディタ Ver2 (part.src) cuts only its own placed part, as the editor draws it (partgeo.js cuttersOf: a part's cutters cut its own pieces).
  // Till 2026-11-23 it cut every part listed above it: ニャーノ's chest's round hole cut its head, listed first [テスター WonD さん 2026-11-23 #不具合報告用
  // 「ニャーノの新規モデルの頭部が、胴オブジェクトに置かれている丸穴ブロック（削る形）に削られてしまっています。」]
  for (const p of parts.filter(p => p.op === 'sub' && !p.blockout)) for (const g of worldGeometries(p)) {
    const b = new Brush(g); b.updateMatrixWorld();
    b.userData.order = parts.indexOf(p); b.userData.src = p.src; cutters.push(b);
  }
  for (const p of parts.filter(p => p.op === 'add' && !p.blockout)) for (const g of worldGeometries(p)) {
    let geo = g;
    if (p.kind !== 'mesh' && !p.precut) {   // (an imported mesh is never cut; nor a piece Ver2 already cut by the cutters of its own part (precut): cut again, its cut faces lie on the cutters' faces and the result came out differently from one export to the next)
      let brush = new Brush(g); brush.updateMatrixWorld();
      for (const sb of cutters) {
        if (sb.userData.order < parts.indexOf(p)) continue;
        if (sb.userData.src != null && p.src != null && sb.userData.src !== p.src) continue;
        if (!g.boundingBox.intersectsBox(sb.geometry.boundingBox)) continue;
        const next = evaluator.evaluate(brush, sb, SUBTRACTION);
        if (brush.geometry !== g) brush.geometry.dispose();
        brush = next;
      }
      if (brush.geometry !== g) g.dispose();
      geo = brush.geometry;
    }
    const mesh = new THREE.Mesh(geo);
    mesh.userData.partId = p.id;
    resultGroup.add(mesh);
  }
}

// ---------- connectivity check ----------
// Two parts are connected when their surfaces intersect or come within TOUCH of each other.
// Everything reachable from the largest cluster is the body; anything else is floating.
const TOUCH = 0.004;
function checkConnections() {
  rebuild();
  return connectivity(resultGroup.children.filter(o => o.isMesh && !isLight(getPart(o.userData.partId))).map(m => ({ m, g: m.geometry, id: m.userData.partId })));   // lights hang in the air
}
// items: [{ g: world geometry, id: part id, ... }] -> { total, floating: [{ members, gap, near }] }
function connectivity(list) {
  const I = new THREE.Matrix4(), v = new THREE.Vector3(), hit = { point: new THREE.Vector3() };
  const items = list.map(it => {
    const g = it.g;
    g.computeBoundingBox();
    const cx = (g.boundingBox.min.x + g.boundingBox.max.x) / 2;
    return { ...it, bvh: new MeshBVH(g), side: cx > 0.02 ? '右' : cx < -0.02 ? '左' : '' };
  });
  const vertDist = (a, b) => {
    const pos = a.g.attributes.position, step = Math.max(1, Math.floor(pos.count / 400));
    let best = Infinity;
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i);
      if (b.g.boundingBox.distanceToPoint(v) > best) continue;
      const r = b.bvh.closestPointToPoint(v, hit, 0, best);
      if (r && r.distance < best) { best = r.distance; if (best <= TOUCH) break; }
    }
    return best;
  };
  const gap = (a, b) => a.bvh.intersectsGeometry(b.g, I) ? 0 : Math.min(vertDist(a, b), vertDist(b, a));
  const n = items.length, adj = items.map(() => []), gaps = [];
  for (let a = 0; a < n; a++) {
    const near = items[a].g.boundingBox.clone().expandByScalar(0.05);
    for (let b = a + 1; b < n; b++) {
      if (!near.intersectsBox(items[b].g.boundingBox)) continue;
      const d = gap(items[a], items[b]);
      if (d <= TOUCH) { adj[a].push(b); adj[b].push(a); } else gaps.push([a, b, d]);
    }
  }
  const comp = new Array(n).fill(-1);
  let count = 0;
  for (let s = 0; s < n; s++) {
    if (comp[s] >= 0) continue;
    const stack = [s]; comp[s] = count;
    while (stack.length) { const u = stack.pop(); for (const w of adj[u]) if (comp[w] < 0) { comp[w] = count; stack.push(w); } }
    count++;
  }
  const groups = [];
  comp.forEach((c, k) => (groups[c] ||= []).push(k));
  groups.sort((x, y) => y.length - x.length);
  const body = new Set(groups[0] || []);
  const floating = groups.slice(1).map(g => {
    let best = null;
    for (const [a, b, d] of gaps) {
      const inA = g.includes(a), inB = g.includes(b);
      if ((inA && body.has(b)) || (inB && body.has(a))) if (!best || d < best.d) best = { d, near: items[inA ? b : a] };
    }
    return { members: g.map(k => items[k]), gap: best?.d, near: best?.near };
  });
  return { total: n, floating };
}

// Moves each group of floating parts, as it is, the shortest way onto the body (a little into it, so they touch).
// One group at a time and then counted again: moving a mirrored part moves its other side too.
function attachFloating(rounds = 16) {
  const moved = new Set(), v = new THREE.Vector3(), hit = { point: new THREE.Vector3() };
  for (let r = 0; r < rounds; r++) {
    rebuild();
    const list = resultGroup.children.filter(o => o.isMesh).map(m => ({ m, g: m.geometry, id: m.userData.partId }));
    const { floating } = connectivity(list);
    if (!floating.length) break;
    const off = new Set(floating.flatMap(f => f.members.map(it => it.m)));
    const f = floating[0], group = f.members;
    const gbox = new THREE.Box3(); for (const it of group) gbox.union(it.g.boundingBox);
    const body = list.filter(it => !off.has(it.m)).map(it => ({ ...it, bvh: new MeshBVH(it.g) }));
    let best = { d: Infinity };
    const sample = (from, onto, flip) => {
      const pos = from.g.attributes.position, step = Math.max(1, Math.floor(pos.count / 1500));
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i);
        if (onto.g.boundingBox.distanceToPoint(v) > best.d) continue;
        const h = onto.bvh.closestPointToPoint(v, hit, 0, best.d);
        if (h && h.distance < best.d) best = { d: h.distance, from: flip ? h.point.clone() : v.clone(), to: flip ? v.clone() : h.point.clone() };
      }
    };
    for (const it of group) for (const b of body) sample(it, b, false);   // group vertices onto the body
    for (const b of body) if (b.g.boundingBox.distanceToPoint(gbox.getCenter(new THREE.Vector3())) < best.d + gbox.getSize(new THREE.Vector3()).length())
      for (const it of group) sample(b, it, true);                       // and body vertices onto the group
    if (!(best.d < Infinity)) break;
    const delta = best.to.clone().sub(best.from);
    const len = delta.length();
    if (len > 1e-9) delta.multiplyScalar((len + TOUCH * 2) / len);
    const done = new Set();
    for (const it of group) {
      const p = getPart(it.id);
      if (!p || done.has(p.id)) continue;
      done.add(p.id); moved.add(p.id);
      // the mirrored copy sits on the other side of x = 0 from the part itself
      const cx = (it.g.boundingBox.min.x + it.g.boundingBox.max.x) / 2;
      const copy = p.mirror && cx * p.proxy.position.x < 0;
      p.proxy.position.add(new THREE.Vector3(copy ? -delta.x : delta.x, delta.y, delta.z));
      p.pos = p.proxy.position.toArray();
    }
  }
  return moved.size;
}

// ---------- export for the game (docs/models.md) ----------
// One skeleton with the bones the game drives; every part is bound rigidly (weight 1) to one bone.
// Geometry is merged per material class so LOD0 stays within the draw-call budget, and LOD1/LOD2 are
// generated by simplifying and then boxing the parts. The parts face +Z; the game faces -Z with the
// sole at y = 0, so everything is turned 180° about Y and dropped onto the ground.
const GAME_LIMITS = { tris: [30000, 5000, 800], drawCalls: 5 };
export const BONE_CHOICES = { auto: '自動（部品名から）', head: '頭', torso: '胴', hips: '腰', arm: '腕（肩〜ひじ）', shoulder: '肩アーマー（肩関節で回る。動きの指定が無ければ上腕と一緒）', elbow: 'ひじの節（2 重関節）', fore: '前腕・手', leg: '太もも', knee: 'ひざの節（2 重関節）', shin: 'すね', foot: '足（足首から下）', cannon: '大砲の砲身' , track: '履帯（その履帯の骨。モーションで回せる）', tire: 'タイヤ（装輪式の時、そのタイヤの骨で回る）', wing: '翼（背中・ゲームが開く）', skirt: 'スカート（腰の蝶番・脚に押されて開く）' };
// first match wins; the order keeps e.g. 「ウイングの腕」 on the torso and 「肩の付け根」 on the chest
const BONE_RULES = [
  ['hips', /キャタピラ|履帯|車体|転輪|起動輪|誘導輪/],
  ['torso', /ウイング|付け根|バックパック|フィン|ロッド|背中|レーダー|ミサイル|ブースター/],
  ['head', /頭|^首|目|バイザー|トサカ|顔|ヘルメット|ほほ|耳|カメラ|アンテナ|額/],   // ^首: not 足首 / 手首
  ['shin', /すね|ふくらはぎ|ひざ|足首/],          // 足首（アーマー・カバー）: on the shin, the foot turns under it
  ['foot', /足|つま先|かかと|靴底/],
  ['leg', /太もも|股関節/],
  ['fore', /前腕|手|指|ライフル|銃|マガジン|マズル|パイル|杭|シールド|バズーカ/],
  ['arm', /肩|腕|ひじ/],
  ['hips', /腰|股|スカート/],
];
const GLOW_RE = /目|センサー|バイザー|アイ/;
// hand weapons go to the `gun` node, which the game hides during saber and knife cuts, throws and the bazooka
const GUN_RE = /ライフル|銃|マガジン|マズル/;
const isGun = p => p.gun ?? GUN_RE.test(p.name);
// the bazooka goes to the `bazooka` node, which the game shows only while a bazooka is selected (the gun is hidden then)
const BAZOOKA_RE = /バズーカ/;
const isBazooka = p => BAZOOKA_RE.test(p.name);
const isHeld = p => isGun(p) || isBazooka(p);   // hand weapons the game hides for melee and throws
const JOINT_PARENT = { arm: 'torso', shoulder: 'torso', fore: 'arm', leg: 'hips', shin: 'leg', foot: 'shin', head: 'torso', torso: 'hips', cannon: 'torso', wing: 'torso', skirt: 'hips' };
// Tracked XS (artillery, docs/models.md「キャタピラの XS」): a part named キャタピラ makes the model tracked. It has no
// leg bones (leg and shin parts go on the hips with the chassis), its belts are exported as track_l / track_r with a
// tread texture the game scrolls along U. On any XS (tracked or on legs) the barrels of 大砲 / キャノン / 砲身 turn on a
// `cannon` node the game raises about x (the mortar) and shoves along the barrels (recoil, the barrel ram).
const TRACK_RE = /キャタピラ|履帯/;
const isBelt = p => TRACK_RE.test(p.name) && !/輪|ローラー|フェンダー|カバー|枠|フレーム|スカート/.test(p.name);
const hasTracks = () => parts.some(p => p.op === 'add' && !p.blockout && TRACK_RE.test(p.name));
// 履帯の機体の動かし方（Ver2 の adj.drive、freeparts.js driveOf、issue 1721）：applyUnit が入れ、load が空にする。
// unitDrive：形態ごとの足関節 { [形態]: 'legs' }（無ければ null）。どれか 1 つでも足関節なら脚の骨を書き出し（isTracked が false）、
// 帯は、足関節の時も帯を流す形（track_l / track_r）のまま（形態 1 と形態 2 で網の並びを同じにする。流すかはゲームが決める）。
// 模型の xs 節の extras.drive に書く（ゲームが形態ごとに読む）
// 装輪式 'wheels'（issue 1785）：履帯の部品が無くても、どの形態も足関節でなければ脚の骨なし。タイヤの部品はタイヤの骨 tire<k>_l・_r に付く
let unitDrive = null;
const driveHas = d => !!unitDrive && Object.values(unitDrive).includes(d);
/** 脚の骨の無いキャタピラ・装輪式の XS か（履帯の部品があるか装輪式で、どの形態も足関節でない） */
const isTracked = () => !driveHas('legs') && (driveHas('wheels') || hasTracks());
/** 帯を流す形（track_l / track_r）にするか */
const beltsScroll = hasTracks;
const CANNON_RE = /大砲|キャノン|砲身/;
const boneGroupOf = p => {
  let g = 'torso';
  const pv = typeof pivotOf === 'function' ? pivotOf(p) : null;   // a joint stays on the side that doesn't turn
  // (a belt on the hips (as the catalog's crawlers say, the old automatic bone) goes on its track's bone too, issue 1721 [独自])
  if (p.bone === 'hips' && !pv && isBelt(p)) g = 'track';
  else if (driveHas('wheels') && !pv && isTirePart(p)) g = 'tire';   // a tyre of a wheeled XS: its tyre's bone (issue 1785)
  else if (p.bone === 'tire') g = 'hips';   // (not wheeled: an ornament on the hips)
  else if (p.bone && p.bone !== 'auto') g = p.bone;
  else if (pv) g = JOINT_PARENT[pv];
  else if (CANNON_RE.test(p.name) && !GUN_RE.test(p.name)) g = 'cannon';   // a rifle's barrel stays with the gun
  else if (isBelt(p)) g = 'track';   // a belt: its track's bone (issue 1721; till then the hips)
  else for (const [k, re] of BONE_RULES) if (re.test(p.name)) { g = k; break; }
  return isTracked() && (g === 'leg' || g === 'knee' || g === 'shin' || g === 'foot') ? 'hips' : g;
};
const isGlow = p => p.glow ?? GLOW_RE.test(p.name);
// a light (the body generator's effects): glows, takes no hits, is not joined to the body
const isLight = p => !!p && !!p.noHit && p.glow === true;
// editor +X is the XS's left (it faces +Z), so after the 180° turn it lands on the game's -X = left
// a skirt plate goes on skirt_front_* in front of the hips (+Z) and skirt_back_* behind them
// the barrels (issue 1722): what rides on the cannon mount goes on a bone of its own side, cannon_l / cannon_r (children of
// cannon, so the game's raise and shove carry them; the motion editor turns them as 砲身1 / 砲身2). What sits in the middle
// (within CANNON_MID of the XS's middle: a crossbar, a single back gun) stays on the mount itself [独自]
const CANNON_MID = 0.05;   // (editor units, 1 = 6 m: 30 cm)
// the tracks (issue 1721 [テスター 赤味噌さん 2026-12-10 #色々なツールへの要望「履板…を、モーションエディタで動かせるように関節（骨）として追加」
// 「履帯を追加した数や構成に合わせて、履帯1、履帯2……のように関節（骨）枠へ追加」]): the belts (and parts put on the bone 履帯) of each placed part of Ver2
// (part.src), on each side, go on a bone of their own, track<k>_l / track<k>_r (children of the hips, turning at their middle), k = 1.. in the order the
// placed parts come, TRACK_MAX of them at most (more stay on the hips) [独自]. The motion editor turns them as 履帯1（左）, 履帯2（右）, 履帯3（左）...
const TRACK_MAX = 4;
const TRACK_BONES = Array.from({ length: TRACK_MAX }, (_, i) => [`track${i + 1}_l`, `track${i + 1}_r`]).flat();
let trackRanks = null;   // { list, n, map: src → k-1 } (rebuilt when the parts change: rebuild, load)
function trackRankOf(p) {
  if (!trackRanks || trackRanks.list !== parts || trackRanks.n !== parts.length) {
    const map = new Map();
    for (const q of parts) if (q.op === 'add' && !q.blockout && boneGroupOf(q) === 'track') { const k = q.src ?? -1; if (!map.has(k)) map.set(k, map.size); }
    trackRanks = { list: parts, n: parts.length, map };
  }
  return trackRanks.map.get(p.src ?? -1) ?? -1;
}
// タイヤの骨（issue 1785 [テスター 赤味噌さん 2026-12-13 #色々なツールへの要望「装輪式を選択した場合、新たに骨(関節)にタイヤ1～8までを追加してほしい（参考は装輪戦車の8輪）」]）：
// タイヤ 1 本ごとに骨 tire<k>_l・tire<k>_r（腰の子、そのタイヤの真ん中）。1 本のタイヤの部品（溝・側面・ホイール・腕）は、横から見た真ん中が、その側の
// 大きい部品の円の中に入る物どうし（置いたパーツが別でもよい）。左右それぞれ前から k = 1〜4（装輪戦車の並び）。5 本目からは腰のまま（回らない）[独自]
const TIRE_MAX = 4;
const TIRE_BONES = Array.from({ length: TIRE_MAX }, (_, i) => [`tire${i + 1}_l`, `tire${i + 1}_r`]).flat();
// 真ん中の 1 本（三輪車の前輪など、x = 0 をまたぐタイヤ、issue 1787）は _l の骨に入り、その番号の _r は空ける：後ろの左右の 2 本の番号がそろう。
// 置いたパーツの「付ける骨」が「タイヤ」の物（part.tireOwn）は、形によらず置いたパーツごとに 1 本（x = 0 をまたがず左右に分かれる物は左右 1 本ずつ）[独自]
const TIRE_MID = 0.02;   // （真ん中と見る幅。編集の単位、1 = 6 m：12 cm）
let tireTable = null;   // { list, n, wheels: [{ s: 'l' | 'r' | 'c', own: src | null, z, y, r, x0, x1, name }] } （部品が変わったら作り直す）
/** 部品 p の形（真ん中 cx, cy, cz）が付くタイヤの骨の名前（5 本目からは腰） */
function tireBone(p, cx, cy, cz) {
  if (!tireTable || tireTable.list !== parts || tireTable.n !== parts.length) {
    const all = [], own = new Map(), wheels = [];
    const wheelOf = (b, s, o = null) => ({ s, own: o, z: (b.min.z + b.max.z) / 2, y: (b.min.y + b.max.y) / 2, r: Math.max(b.max.z - b.min.z, b.max.y - b.min.y) / 2, x0: b.min.x, x1: b.max.x });
    const sideOf = b => { const x = (b.min.x + b.max.x) / 2; return Math.abs(x) <= TIRE_MID && b.min.x < 0 && b.max.x > 0 ? 'c' : x >= 0 ? 'l' : 'r'; };
    for (const q of parts) if (q.op === 'add' && !q.blockout && boneGroupOf(q) === 'tire') for (const g of worldGeometries(q)) {
      g.computeBoundingBox(); const b = g.boundingBox; if (b.isEmpty()) continue;
      if (q.tireOwn) { const k = q.src ?? -1; if (!own.has(k)) own.set(k, []); own.get(k).push(b.clone()); } else all.push(wheelOf(b, sideOf(b)));
    }
    for (const [k, bs] of own) {
      const join = l => l.reduce((u, b) => u.union(b), new THREE.Box3());
      const l = bs.filter(b => b.min.x + b.max.x >= 0), r = bs.filter(b => b.min.x + b.max.x < 0), whole = join(bs);
      // （左右に分かれる：どの形も x = 0 をまたがず、左の物と右の物の間が空いている）
      if (l.length && r.length && join(l).min.x - join(r).max.x > TIRE_MID) wheels.push(wheelOf(join(l), 'l', k), wheelOf(join(r), 'r', k));
      else wheels.push(wheelOf(whole, sideOf(whole), k));
    }
    // （大きい順、同じ大きさは真ん中に近い順。x0〜x1 は、入った部品の分だけ広げる。真ん中をまたぐ部品が左右の輪に入る時は広げない：左右をつなぐ軸など）
    const midX = w => (w.x0 + w.x1) / 2, size = w => Math.round(w.r * 1e3);
    all.sort((a, b) => size(b) - size(a) || Math.abs(midX(a)) - Math.abs(midX(b)));
    let auto = [];
    for (const w of all) {
      const o = auto.find(o => Math.hypot(o.z - w.z, o.y - w.y) < o.r && (w.s === 'c' || onSide(o, midX(w))));
      if (!o) auto.push(w); else if (w.s !== 'c' || o.s === 'c') { o.x0 = Math.min(o.x0, w.x0); o.x1 = Math.max(o.x1, w.x1); }
    }
    // （同じ円で、左の物と右の物が真ん中でくっつく：幅の列が左右に分かれた真ん中の 1 本、issue 1787）
    for (const l of auto.filter(w => w.s === 'l')) {
      const r = auto.find(w => w.s === 'r' && Math.hypot(l.z - w.z, l.y - w.y) < Math.min(l.r, w.r) / 2 && l.x0 - w.x1 < TIRE_MID);
      if (r) { l.s = 'c'; l.x0 = r.x0; auto = auto.filter(w => w !== r); }
    }
    wheels.push(...auto);
    const front = (a, b) => b.z - a.z || b.y - a.y, mid = new Set();
    wheels.filter(w => w.s !== 'r').sort(front).forEach((w, i) => { w.name = i < TIRE_MAX ? `tire${i + 1}_l` : 'hips'; if (w.s === 'c') mid.add(i); });
    let i = 0;
    for (const w of wheels.filter(w => w.s === 'r').sort(front)) { while (mid.has(i)) i++; w.name = i < TIRE_MAX ? `tire${i + 1}_r` : 'hips'; i++; }
    tireTable = { list: parts, n: parts.length, wheels };
  }
  const mine = p.tireOwn ? tireTable.wheels.filter(w => w.own === (p.src ?? -1)) : tireTable.wheels.filter(w => w.own === null && onSide(w, cx));
  if (p.tireOwn && mine.length > 1) return mine.find(w => w.s === (cx >= 0 ? 'l' : 'r')).name;
  let best = null, bd = Infinity;
  for (const o of mine) { const d = Math.hypot(o.z - cz, o.y - cy) / o.r; if (d < bd) { bd = d; best = o; } }
  return best?.name ?? 'hips';
}
/** 真ん中の x が cx の形が、タイヤ w の側の物か（真ん中のタイヤは、その幅の中とすぐ横：ホイールのふた・腕など） */
const onSide = (w, cx) => (w.s === 'c' ? cx > w.x0 - 0.05 && cx < w.x1 + 0.05 : w.s === (cx >= 0 ? 'l' : 'r'));
// 砲身の骨を選んだ部品（Ver2 の「付ける骨」・パーツエディタの「付く骨」の 砲身1（左）／砲身2（右）、issue 1743 [テスター 赤味噌さん 2026-12-11
// #色々なツールへの要望「砲身は自分で置いたパーツから選択し、つける骨から砲身1.砲身2を選択する方法は可能ですか？」]）：真ん中から 30 cm の自動の分け方
// （CANNON_MID）によらず、その骨に付く。左右ミラーの部品の写し（部品その物と x = 0 の反対側）は、反対の砲身の骨へ（選んだ方が部品その物の側）[独自]
const BARREL_OTHER = { cannon_l: 'cannon_r', cannon_r: 'cannon_l' };
const barrelSide = (p, g, cx) => { const own = p.proxy?.position.x ?? p.pos?.[0] ?? 0; return p.mirror && own * cx < 0 ? BARREL_OTHER[g] : g; };
/** the bone a part goes on, sided (sided below) and, for a track, numbered by its placed part; a tyre by where it is (issue 1785) */
const boneOfPart = (p, cx, cz = 0, cy = 0) => {
  const g = boneGroupOf(p);
  if (BARREL_OTHER[g]) return barrelSide(p, g, cx);
  if (g === 'tire') return tireBone(p, cx, cy, cz);
  // （知らない骨の名前（古い保存・手で書いたファイル）は、画面（freeparts.js holderKey）と同じく胴に付ける：骨の位置が無く、関節のチェックが止まっていた、issue 1990。
  //  盾の形（shield）は体の骨ではないのでそのまま）
  if (g !== 'track') { const n = sided(g, cx, cz); return n === 'shield' || GAME_BONES.some(([b]) => b === n) ? n : 'torso'; }
  const k = trackRankOf(p);
  return k >= 0 && k < TRACK_MAX ? `track${k + 1}_${cx >= 0 ? 'l' : 'r'}` : 'hips';
};
const sided = (group, cx, cz = 0) => group === 'track' || group === 'tire' ? 'hips' : group === 'skirt' ? `skirt_${cz >= 0 ? 'front' : 'back'}_${cx >= 0 ? 'l' : 'r'}`
  : group === 'cannon' ? (cx > CANNON_MID ? 'cannon_l' : cx < -CANNON_MID ? 'cannon_r' : 'cannon')
  : ['arm', 'shoulder', 'elbow', 'leg', 'knee', 'shin', 'foot', 'fore', 'wing'].includes(group) ? `${group === 'fore' ? 'forearm' : group}_${cx >= 0 ? 'l' : 'r'}` : group;
const GAME_BONES = [['hips', null], ['torso', 'hips'], ['head', 'torso'], ['arm_l', 'torso'], ['arm_r', 'torso'],
  ['shoulder_l', 'torso'], ['shoulder_r', 'torso'],   // shoulder armour on its own bone (issue 1376): at the shoulder joint, turned with the upper arm unless a motion turns it (only exported when used)
  ['leg_l', 'hips'], ['knee_l', 'leg_l'], ['shin_l', 'leg_l'], ['leg_r', 'hips'], ['knee_r', 'leg_r'], ['shin_r', 'leg_r'],   // knee_*: the link of a double knee (below)
  ['foot_l', 'shin_l'], ['foot_r', 'shin_r'],         // ankles: the game keeps the soles level with the ground (only exported when a part is on them)
  ['elbow_l', 'arm_l'], ['elbow_r', 'arm_r'],       // the link of a double elbow (only exported when a part is on it)
  ['forearm_l', 'arm_l'], ['forearm_r', 'arm_r'],   // elbows: extra bones the spec allows
  ['cannon', 'torso'],                                // tracked XS: the cannon mount (only exported when it carries barrels)
  ['cannon_l', 'cannon'], ['cannon_r', 'cannon'],     // the barrels on the mount's left / right (issue 1722; only exported when used)
  ['wing_l', 'torso'], ['wing_r', 'torso'],           // wings the game opens with the thrust (only exported when used)
  ['skirt_front_l', 'hips'], ['skirt_front_r', 'hips'], ['skirt_back_l', 'hips'], ['skirt_back_r', 'hips'],   // skirts the legs push open (docs/models.md「スカート」)
  ...Array.from({ length: 4 }, (_, i) => [[`track${i + 1}_l`, 'hips'], [`track${i + 1}_r`, 'hips']]).flat(),   // the tracks (issue 1721; only exported when used)
  ...TIRE_BONES.map(n => [n, 'hips'])];   // the tyres (issue 1785; only exported when used)
const SKIRT_BONES = ['skirt_front_l', 'skirt_front_r', 'skirt_back_l', 'skirt_back_r'];
// Cutting-in between the torso (bone torso) and the hips (bone hips, the skirts) is not counted: the torso sits on the
// waist band and goes into it whenever it leans (the user: hitting the band is fine; avoiding it would take a spine).
// Arms and legs against the hips are counted as before.
// (the tracks' bones (issue 1721) count as the hips here, as when the belts were on the hips)
const lowBody = n => n === 'hips' || n.startsWith('skirt_') || /^(track|tire)\d_/.test(n);
const atWaist = (a, b) => (a === 'torso' && lowBody(b)) || (b === 'torso' && lowBody(a));
const OPTIONAL_BONES = new Set(['shoulder_l', 'shoulder_r', 'foot_l', 'foot_r', 'elbow_l', 'elbow_r', 'knee_l', 'knee_r', 'cannon', 'cannon_l', 'cannon_r', 'wing_l', 'wing_r', ...SKIRT_BONES, ...TRACK_BONES, ...TIRE_BONES]);
// Double joints (doublejoint.js, docs/models.md「2 重関節」): a link (elbow_* / knee_*) between the upper and the lower
// part. The link turns about its own bone (the upper axis), the lower part (forearm_* / shin_*) about its bone (the
// lower axis). The game turns the lower bone as ever; up to `first` only the lower axis bends, past it the link turns
// by the rest and carries the lower bone with it. [lower bone group]: [link, first (rad), the side it folds to]
const LINKS = { forearm: ['elbow', ELBOW_AXES[2], BEND.elbow], shin: ['knee', KNEE_AXES[2], BEND.knee] };

/** Ver2's paint opacity of a part as a whole percent (1..99), or 0 when it is solid (alpha null or 1) */
const alphaKey = p => (p.alpha != null && p.alpha < 1 ? Math.max(0, Math.min(99, Math.round(p.alpha * 100))) || '0' : 0);
/** Ver2's paint opacity of a part in its other 形態 (issue #863) as a key: '2:30,3:100' (form:percent), '' when none differs */
const formAlphaKey = p => Object.entries(p.formAlpha ?? {}).filter(([n, a]) => +n > 1 && a != null).sort((x, y) => x[0] - y[0]).map(([n, a]) => `${+n}:${Math.max(0, Math.min(100, Math.round(a * 100)))}`).join(',');
/** a material key's opacity in form 1 (null = solid), its other forms' ({ form: opacity }, null = none) and the name's suffix */
function alphaOfKey(key) {
  const a = /\|a(\d+)/.exec(key), f = /\|f([\d:,]+)/.exec(key);
  const alpha = a ? +a[1] / 100 : null, form = f ? Object.fromEntries(f[1].split(',').map(e => { const [n, v] = e.split(':'); return [n, +v / 100]; })) : null;
  return { alpha, form, sfx: (alpha != null ? `_a${a[1]}` : '') + (form ? '_f' + Object.entries(form).map(([n, v]) => `${n}a${Math.round(v * 100)}`).join('_') : '') };
}
/** 塗りの役の質感（部品の fin、issue #2134）の、材質の鍵の後ろに付ける分（'|q金属感_粗さ'、%）。無ければ '' */
const finKey = p => (p.fin ? `|q${Math.round(p.metal * 100)}_${Math.round(p.rough * 100)}` : '');
const finOfKey = key => { const m = /\|q(\d+)_(\d+)/.exec(key); return m ? [+m[1], +m[2]] : null; };
const finSfx = key => { const q = finOfKey(key); return q ? `_q${q[0]}_${q[1]}` : ''; };
/** 質感で分けた分として、近くの形の描画回数の上限に足してよい数 [独自]。銃・バズーカ・体・発光で 4〜5 回を使うので、足さないと主装甲と副装甲を別の質感に
 *  できない。試合では、材質の値（色・粗さ・金属感）だけが違う部品は 1 つの描きにまとまる（client/src/models.ts XsMulti の progKey） */
const FIN_EXTRA = 4;
/** 質感の分を除いた鍵・その組の数 */
const plainKey = k => k.replace(/\|q\d+_\d+/, ''), plainSize = groups => new Set([...groups.keys()].map(plainKey)).size;
/** 近くの形の材質の組 groups（鍵 → 部品）を、描画回数の上限 budget に収める：質感だけが違う組（同じ種類・色・透明度）の、いちばん近い 2 つから 1 つに
 *  まとめる（まとめた組の質感は、頂点の数で平均した値になる）。どれも質感が決まっていて「body」の名の組が無い時は、最初の組を body にする
 *  （ゲームは体の形を xs_body の名前で探す：client/src/models.ts） */
function fitFinish(groups, budget) {
  while (groups.size > budget) {
    const ks = [...groups.keys()].filter(finOfKey); let best = null;
    for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
      if (plainKey(ks[i]) !== plainKey(ks[j])) continue;
      const a = finOfKey(ks[i]), b = finOfKey(ks[j]), d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (!best || d < best.d) best = { d, a: ks[i], b: ks[j] };
    }
    if (!best) break;
    groups.get(best.a).push(...groups.get(best.b)); groups.delete(best.b);
  }
  if (groups.has('body')) return groups;
  const first = [...groups.keys()].find(k => /^body\|q\d+_\d+$/.test(k));
  return first ? new Map([...groups].map(([k, v]) => [k === first ? 'body' : k, v])) : groups;
}
function materialClass(p) {
  if (p.kind === 'mesh') return 'skin:' + (MESHES.get(p.mesh)?.texId ?? '');
  if (p.team) return 'team';
  if (isGlow(p)) return 'glow';
  if (p.metal >= 0.7 && !p.fin) return 'metal';   // （塗りの質感で金属感を上げた物は body のまま：ゲームの装甲の模様が付く種類を変えない）
  return 'body';
}

// the ORB rack's parts ride on a bone of their own, orb_rack: the game hides the rack (and the orbs) on an XS that carries no orbs
const RACK_RE = /ORB 収納ラック/;
// 遠くの形（LOD1・LOD2）の部品の選び方を、ほかの書き出しと同じにする（形態 n も書き出す時：v2.js exportGame0 の opt.lodPlan）。
// 'record'：選んだ部品（下の all の並びの番号、選んだ順）を覚えて返す。{ 1: [...], 2: [...] }：その番号・順で選ぶ。
// 形態 n・途中の形では部品が動き・縮むので、小さい物から落とす・大きい物の箱にする選び方が形態 1 と変わり、遠くの形の頂点の数が合わず
// ゲームが半ばで差し替えていた [2026-12-05 可変機：コッフィーラ・ジガンテF・エアラリーツヴァイ・ネッカート]
let LOD_PLAN = null, LOD_REC = null;
// meshes of one LOD: [{ geo (world, non-indexed), part, bone }]
function lodPieces(level) {
  const out = [];
  const addParts = (geos, p) => {
    for (const g of geos) {
      g.computeBoundingBox();
      const cx = (g.boundingBox.min.x + g.boundingBox.max.x) / 2, cz = (g.boundingBox.min.z + g.boundingBox.max.z) / 2;
      const geo = g.index ? g.toNonIndexed() : g;   // imported meshes are indexed
      geo.computeBoundingBox();
      out.push({ geo, part: p, bone: boneOfPart(p, cx, cz, (g.boundingBox.min.y + g.boundingBox.max.y) / 2), orb: p.orb ? 'orb_' + p.orb.i : RACK_RE.test(p.name ?? '') ? 'orb_rack' : null });
    }
  };
  const solid = parts.filter(p => p.op === 'add' && !p.blockout);
  if (level === 0) {
    rebuild();
    for (const m of resultGroup.children) if (m.isMesh) {
      const p = getPart(m.userData.partId);
      addParts([restGeometry(m, true)], p);
    }
    return out;
  }
  // LOD1: no cuts, no bevels, coarse lathes; drop the smallest parts until it fits
  const simple = p => ({ ...p, bevel: 0, bevelSegs: 1, cornerSegs: 1, corner: Math.min(p.corner, 0.01), segments: Math.min(p.segments, 8), _geo: null, _geoKey: null, _lod: 1 });
  const all = solid.flatMap(p => worldGeometries(simple(p)).map(g => ({ g, p }))), at = new Map(all.map((x, i) => [x, i])), orig = all.slice();   // （orig：並べ替える前の並び。LOD_PLAN の番号はこの並び）
  const planned = LOD_PLAN && LOD_PLAN !== 'record' ? LOD_PLAN[level] : null;
  const diag = g => { g.computeBoundingBox(); return g.boundingBox.getSize(new THREE.Vector3()).length(); };
  // the 武器の飾り of 機体エディタ Ver2 (parts named 飾り・…, issue #265: looks only) come after everything else, so that in the
  // far shapes they never push out the body or the weapon in the hand
  const isDeco = p => /^飾り・/.test(p.name ?? '');
  all.sort((a, b) => (isDeco(a.p) - isDeco(b.p)) || diag(b.g) - diag(a.g));
  if (level === 1) {
    if (planned) { for (const i of planned) if (orig[i]) addParts([orig[i].g], orig[i].p); return out; }
    let tris = 0; const kept = [];
    for (const x of all) {
      const { g, p } = x;
      const t = (g.index ? g.index.count : g.attributes.position.count) / 3;   // an imported mesh is indexed
      if (tris + t > GAME_LIMITS.tris[1] * 0.95) continue;
      tris += t; addParts([g], p); kept.push(at.get(x));
    }
    if (LOD_PLAN === 'record') (LOD_REC ??= {})[1] = kept;
    return out;
  }
  // LOD2: the largest parts as boxes (12 triangles each)
  const maxBoxes = Math.floor(GAME_LIMITS.tris[2] * 0.95 / 12);
  const pick = planned ? planned.map(i => orig[i]).filter(Boolean) : all.slice(0, maxBoxes);
  if (LOD_PLAN === 'record') (LOD_REC ??= {})[2] = pick.map(x => at.get(x));
  for (const { g, p } of pick) {
    const b = g.boundingBox, s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    const box = new THREE.BoxGeometry(Math.max(s.x, 0.01), Math.max(s.y, 0.01), Math.max(s.z, 0.01)).translate(c.x, c.y, c.z).toNonIndexed();
    box.deleteAttribute('uv');
    addParts([box], p);
  }
  return out;
}

// A part that bends over a joint (blend): where its root (a) and tip (b) are and where the tip's bone turns (pivot), in
// editor space, and that bone's name on the part's side. A mirrored copy has them mirrored (they are written for one side).
// 関節で曲げる（bendJoint、issue 1384）：骨の親子（子 → 親）。この 5 つの関節（ひじ・ひざ・足首・腹・首）だけ。子の骨が回る点が関節
// (腹：胴（torso）と腰（hips）の間。ゲームの骨に腹の骨は無く、胴が回る点（胴の部品の下の端）がその関節。ポッチャさん 2026-12-07 #色々なツールへの要望「関節で曲げるの項目に腹の関節を追加してほしい」)
// (首：胴（torso）と頭（head）の間。頭が回る点（「首」の部品、無ければ頭の部品の下の端）がその関節。WonD さん 2026-12-31 #色々なツールへの要望「胴～頭（頭～胴）を設定できるように」、issue 2277)
const BEND_PARENT = { forearm: 'arm', shin: 'leg', foot: 'shin', torso: 'hips', head: 'torso' };
const BEND_W = 0.12;   // 幅の既定（エディタの長さ。機体の全高はおよそ 3）[独自]
// 関節で曲げるブロック：付く骨とその隣の骨の間の関節 J（at、書き出しの関節の位置）を中心に、親の関節 → J の向きに幅 w の間で重みを移す。
// at が無い時（関節の位置を決める途中）は { to } だけ（骨を書き出すかどうかの判断に使う）。隣どうしでない骨なら null
function bendOfPiece(pc, at) {
  const j = pc.part.bendJoint;
  if (!j?.to || typeof j.to !== 'string') return null;
  if (!pc.geo.boundingBox) pc.geo.computeBoundingBox();
  const c = pc.geo.boundingBox.getCenter(new THREE.Vector3()), to = sided(j.to, c.x, c.z), own = pc.bone, base = n => n.replace(/_[lr]$/, '');
  const side = n => /_[lr]$/.test(n) ? n.slice(-1) : '', same = side(to) === side(own);   // (胴・腰は左右の無い骨)
  const toIsChild = BEND_PARENT[base(to)] === base(own) && same, ownIsChild = BEND_PARENT[base(own)] === base(to) && same;
  if (!toIsChild && !ownIsChild) return null;
  if (!at) return { to };
  const child = toIsChild ? to : own, parent = toIsChild ? own : to, J = at[child], Q = at[parent];
  if (!J || !Q) return { to };
  const d = J.clone().sub(Q);
  if (d.lengthSq() < 1e-12) return { to };
  d.normalize();
  const w = Math.max(1e-3, Number.isFinite(j.w) ? j.w : BEND_W), h = d.multiplyScalar(w / 2);
  // 重み 0（付く骨だけ）の端 A と重み 1（隣の骨だけ）の端 B：隣の骨が子なら親の側が A
  const A = toIsChild ? J.clone().sub(h) : J.clone().add(h), B = toIsChild ? J.clone().add(h) : J.clone().sub(h);
  return { to, A, B, smooth: true };
}
function blendOfPiece(pc, at) {
  const b = pc.part.blend;
  if (!b?.to || !Array.isArray(b.a) || !Array.isArray(b.b)) return bendOfPiece(pc, at);
  pc.part.proxy.updateMatrixWorld();
  const M = pc.part.proxy.matrixWorld, A = new THREE.Vector3(...b.a).applyMatrix4(M), B = new THREE.Vector3(...b.b).applyMatrix4(M), P = new THREE.Vector3(...(b.pivot ?? b.b)).applyMatrix4(M);
  if (!pc.geo.boundingBox) pc.geo.computeBoundingBox();
  const c = pc.geo.boundingBox.getCenter(new THREE.Vector3());
  if (Math.abs(c.x) > 1e-3 && Math.sign(c.x) !== Math.sign(A.x + B.x)) for (const v of [A, B, P]) v.x = -v.x;
  return { to: sided(b.to, c.x, c.z), A, B, P };
}
// how much of each vertex of pc.geo goes with the tip's bone: 0 at the root, 1 at the tip, along root → tip
function blendWeights(pc, bl) {
  const pos = pc.geo.attributes.position, d = bl.B.clone().sub(bl.A), dd = Math.max(1e-9, d.lengthSq()), v = new THREE.Vector3(), w = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) w[i] = Math.max(0, Math.min(1, v.fromBufferAttribute(pos, i).sub(bl.A).dot(d) / dd));
  if (bl.smooth) for (let i = 0; i < w.length; i++) w[i] = w[i] * w[i] * (3 - 2 * w[i]);   // 関節で曲げる（issue 1384）：両端で折れ目が出ないよう、なめらかに（smoothstep）
  return w;
}

// 取り込んだメッシュの切り口の点（part.joint = [x, y, z]）か。ブロックのジョイントの並び（v2-joints.js）は違う（issue 1727）
const isCutPivot = j => Array.isArray(j) && j.length === 3 && j.every(x => typeof x === 'number' && Number.isFinite(x));
// joint positions (editor space) from the bounding boxes of what each bone carries
function jointPositions(pieces) {
  // (形の無いブロック（面を削りきった凸包など、頂点 0）は関節の位置を決めない：箱が空で中心が NaN になり、左右の判定（sided）で
  //  どちらの腕の物も右へ数えられ、左腕のそのブロックの切り口の点（joint）が右肩の骨の位置になった。右腕が左肩の所で回り、
  //  左右の腕の高さがずれた [テスター オランゲさん 2026-12-09 #ちょこふれーくbotに質問「左肩が無くなっている」、issue 1637])
  pieces = pieces.filter(pc => !(pc.geo.boundingBox ?? (pc.geo.computeBoundingBox(), pc.geo.boundingBox)).isEmpty());
  const boxes = {};
  // (関節で曲げるブロック（bendJoint、issue 1384）は隣の骨の所まで伸びるので、その骨にほかの部品があれば関節の位置の見積もりに数えない：
  // 肩から手首までの 1 本の袖を上腕に付けると、上腕の箱が手首まで伸びて肩が下がった)
  for (const pc of pieces) if (!pc.part.bendJoint?.to) (boxes[pc.bone] ||= new THREE.Box3()).union(pc.geo.boundingBox);
  const plain = new Set(Object.keys(boxes));
  for (const pc of pieces) if (pc.part.bendJoint?.to && !plain.has(pc.bone)) (boxes[pc.bone] ||= new THREE.Box3()).union(pc.geo.boundingBox);
  // (the tracks' bones (issue 1721): their parts still count for where the hips are, as when they were on the hips)
  const trackKeys = Object.keys(boxes).filter(k => /^(track|tire)\d_[lr]$/.test(k));   // (the tyres' too, issue 1785)
  const hipsBox = trackKeys.length ? trackKeys.reduce((b, k) => b.union(boxes[k]), boxes.hips?.clone() ?? new THREE.Box3()) : null;
  const B = n => (n === 'hips' && hipsBox ? hipsBox : boxes[n] || null);
  const whole = new THREE.Box3(); Object.values(boxes).forEach(b => whole.union(b));
  // parts marked 全高に数えない (the body generator's wings and back gear) may rise above the head without making the body
  // smaller in the game: the XS's height is that of the rest (the export writes it into the model; client/src/models.ts scales by it)
  whole.userData = { top: whole.max.y };
  const counted = new THREE.Box3(); for (const pc of pieces) if (!pc.part.noHeight) counted.union(pc.geo.boundingBox);
  if (!counted.isEmpty() && counted.max.y < whole.max.y) whole.max.y = counted.max.y;
  const H = whole.max.y - whole.min.y;
  const at = {};
  const legTop = Math.max(B('leg_l')?.max.y ?? -Infinity, B('leg_r')?.max.y ?? -Infinity);
  at.hips = new THREE.Vector3(0, isFinite(legTop) ? legTop - 0.03 * H : B('hips')?.getCenter(new THREE.Vector3()).y ?? whole.min.y + 0.5 * H, B('hips')?.getCenter(new THREE.Vector3()).z ?? 0);
  at.torso = new THREE.Vector3(0, B('torso')?.min.y ?? at.hips.y + 0.05 * H, B('torso')?.getCenter(new THREE.Vector3()).z ?? 0);
  at.head = new THREE.Vector3(0, B('head')?.min.y ?? whole.max.y - 0.1 * H, B('head')?.getCenter(new THREE.Vector3()).z ?? 0);
  for (const s of ['l', 'r']) {
    const sign = s === 'l' ? 1 : -1;
    // (the shoulder armour's bone counts with the upper arm's for where the shoulder is: putting the armour on a bone of its own does not move it, issue 1376)
    const a0 = B('arm_' + s), sh = B('shoulder_' + s), a = a0 && sh ? a0.clone().union(sh) : a0 ?? sh, l = B('leg_' + s), k = B('shin_' + s);
    at['arm_' + s] = a ? new THREE.Vector3(sign * (Math.min(Math.abs(a.min.x), Math.abs(a.max.x)) + 0.15 * (a.max.x - a.min.x)), a.max.y - 0.18 * (a.max.y - a.min.y), a.getCenter(new THREE.Vector3()).z)
      : new THREE.Vector3(sign * 0.25 * H, at.head.y - 0.1 * H, 0);
    at['leg_' + s] = l ? new THREE.Vector3(l.getCenter(new THREE.Vector3()).x, l.max.y - 0.05 * (l.max.y - l.min.y), l.getCenter(new THREE.Vector3()).z)
      : new THREE.Vector3(sign * 0.08 * H, at.hips.y, 0);
    at['shin_' + s] = k ? new THREE.Vector3(k.getCenter(new THREE.Vector3()).x, k.max.y - 0.08 * (k.max.y - k.min.y), k.getCenter(new THREE.Vector3()).z)
      : new THREE.Vector3(at['leg_' + s].x, at['leg_' + s].y - 0.25 * H, 0);
    // the ankle: on top of the foot, a third of its length from the heel (unless a part named 足首 says where)
    const ft = B('foot_' + s);
    at['foot_' + s] = ft ? new THREE.Vector3(ft.getCenter(new THREE.Vector3()).x, ft.max.y, ft.min.z + 0.35 * (ft.max.z - ft.min.z))
      : new THREE.Vector3(at['shin_' + s].x, whole.min.y + 0.035 * H, at['shin_' + s].z);
    const f = B('forearm_' + s);
    at['forearm_' + s] = f ? new THREE.Vector3(f.getCenter(new THREE.Vector3()).x, f.max.y, f.getCenter(new THREE.Vector3()).z)
      : at['arm_' + s].clone().add(new THREE.Vector3(0, -0.18 * H, 0));
  }
  // the cannon turns about the back end of its barrels (unless a mount part says where); the barrels' bones (issue 1722) count
  // with it, so splitting them off does not move the mount. Each barrel turns about the back end of its own side's
  const cs = ['cannon', 'cannon_l', 'cannon_r'].map(B).filter(Boolean), cb = cs.length ? cs.reduce((a, b) => a.clone().union(b)) : null;
  at.cannon = cb ? new THREE.Vector3(0, cb.getCenter(new THREE.Vector3()).y, cb.min.z) : at.torso.clone();
  for (const n of ['cannon_l', 'cannon_r']) { const b = B(n); at[n] = b ? new THREE.Vector3(b.getCenter(new THREE.Vector3()).x, b.getCenter(new THREE.Vector3()).y, b.min.z) : at.cannon.clone(); }
  // a wing turns at its root: the inner, upper, front corner of what it carries
  for (const s of ['l', 'r']) {
    const w = B('wing_' + s), sign = s === 'l' ? 1 : -1;
    at['wing_' + s] = w ? new THREE.Vector3(sign * Math.min(Math.abs(w.min.x), Math.abs(w.max.x)), w.max.y - 0.15 * (w.max.y - w.min.y), w.max.z) : at.torso.clone();
  }
  // a track turns at its middle (issue 1721), a tyre at its own (issue 1785) [独自]
  for (const n of trackKeys) at[n] = boxes[n].getCenter(new THREE.Vector3());
  // a skirt turns at its top edge on the body's side (unless a hinge part says where)
  for (const n of SKIRT_BONES) {
    const b = B(n);
    at[n] = b ? new THREE.Vector3(b.getCenter(new THREE.Vector3()).x, b.max.y, n.includes('front') ? b.min.z : b.max.z) : at.hips.clone();
  }
  // joint parts win: their centre is the pivot
  const found = {}, tracked = isTracked();
  for (const pc of pieces) {
    const g = pivotOf(pc.part);
    if (!g || (tracked && (g === 'leg' || g === 'shin' || g === 'foot'))) continue;
    const c = pc.geo.boundingBox.getCenter(new THREE.Vector3());
    const name = sided(g, c.x, c.z);
    (found[name] ||= []).push(c);
  }
  // (a mount part on a side (a pair of 砲架): its own barrel turns there, and the mount where they all are, as before the split, issue 1722)
  if (found.cannon_l || found.cannon_r) found.cannon = [...(found.cannon ?? []), ...(found.cannon_l ?? []), ...(found.cannon_r ?? [])];
  for (const [name, list] of Object.entries(found)) at[name] = list.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(1 / list.length);
  if (found.leg_l && found.leg_r) at.hips = new THREE.Vector3(0, (at.leg_l.y + at.leg_r.y) / 2, (at.leg_l.z + at.leg_r.z) / 2);
  // a part bending over a joint (a bellows): the tip's bone turns in its middle, unless a joint part says where
  for (const pc of pieces) { const bl = blendOfPiece(pc); if (bl?.P && !found[bl.to]) at[bl.to] = bl.P; }   // (関節で曲げるブロックは関節の位置を決めない：P が無い)
  // imported meshes carry the pivot they were cut at (moved with the part), so the bones bend where the cuts are
  const cut = {};
  for (const pc of pieces) {
    const p = pc.part;
    // （切り口の点は数 3 つの並びだけ。機体エディタ Ver2 のブロックのジョイント（v2-joints.js、2 つからは [{ id, type, … }, …] の並び）も
    //  同じ joint の名前で来るので、それを点として読むと骨の位置が NaN になり、関節のチェックが 1 姿勢ごとに NaN の形を作って遅くなり、
    //  ゲームの .glb の骨も NaN（透明）になった [テスター LaiNoise さん 2026-12-11 #不具合報告用、issue 1727])
    if (!isCutPivot(p.joint) || p.mirror || cut[pc.bone]) continue;
    p.proxy.updateMatrixWorld();
    at[pc.bone] = cut[pc.bone] = new THREE.Vector3(...p.joint).applyMatrix4(p.proxy.matrixWorld);
    if (/^cannon_[lr]$/.test(pc.bone) && !cut.cannon) at.cannon = cut.cannon = at[pc.bone].clone();   // (a barrel's cut: the mount's too, as before the split, issue 1722)
  }
  if (cut.leg_l && cut.leg_r) at.hips = new THREE.Vector3(0, (cut.leg_l.y + cut.leg_r.y) / 2, (cut.leg_l.z + cut.leg_r.z) / 2);
  // a link (double joint) without a point of its own: a little above its lower bone
  for (const s of ['l', 'r']) for (const [link, low, d] of [['elbow', 'forearm', 0.1], ['knee', 'shin', 0.2]])
    if (boxes[`${link}_${s}`] && !cut[`${link}_${s}`]) at[`${link}_${s}`] = at[`${low}_${s}`].clone().add(new THREE.Vector3(0, d * H / 3, 0));
  // a skinned import: its rig says where every bone turns
  const rigged = pieces.find(pc => pc.part.rig && !pc.part.mirror)?.part;
  if (rigged) {
    rigged.proxy.updateMatrixWorld();
    for (const [name, p] of Object.entries(rigged.rig)) at[name] = new THREE.Vector3(...p).applyMatrix4(rigged.proxy.matrixWorld);
  }
  // 骨の原点（issue 1388）：決まった位置の後に、骨ごとのずらしを足す（2 重関節の節は下の骨と同じだけ。肩アーマーは下で肩と同じ所に）
  for (const [name, d] of Object.entries(pivotOff)) if (at[name]) at[name] = at[name].clone().add(new THREE.Vector3(d[0], d[1], d[2]));
  // shoulder armour (issue 1376): it turns about the shoulder joint, where the upper arm does
  for (const s of ['l', 'r']) at['shoulder_' + s] = at['arm_' + s].clone();
  return { at, whole };
}

// Nozzles (editor space), the largest first: every 噴射口 the XS carries, each with the middle of its mouth, the way it
// blows and its radius. The game puts a flame on each (bones jet_<n>, buildGameModel). A nozzle is known by the name
// of its own pieces (what follows the last ・; the set's name before it may say 噴射口 too and counts for nothing):
// 噴射口…の殻 n / の輪 n (the bell), ののど / の奥 (its inner end), の口 (the dark of its mouth), の付け根, の光; a piece
// named 噴射口 alone is the nozzle itself; の台 is its stand. Nozzles of one name (four in a row) are told apart by
// their inner ends. Also a lathe named スラスター / ブースター / バーニア, as before.
function nozzlesOf(pieces) {
  // Ver2's nozzle parts and flame points: a flame each, on top of the nozzles found by name; with a flame point among them, these alone
  const own = parts.filter(p => p.jet && p.op === 'add');
  return [...own.map(p => {
    p.proxy.updateMatrixWorld();
    const M = p.proxy.matrixWorld, pos = new THREE.Vector3().applyMatrix4(M), dir = new THREE.Vector3(0, 0, -1).transformDirection(M);
    const sc = new THREE.Vector3().setFromMatrixScale(M), r = (p.jet.r ?? 0.06) * (Math.abs(sc.x) + Math.abs(sc.y)) / 2;
    return { pos, dir, r, bone: boneOfPart(p, pos.x, pos.z, pos.y), name: p.name, own: true, key: 'i' + (p.jet.key ?? p.src ?? ''), off: !!p.jet.off, w: p.formw || 0 };
  }), ...(own.some(p => p.jet.point) ? [] : autoNozzles(pieces))].sort((a, b) => b.r - a.r);
}
// Ver2's smoke / spark points (issue 1024): each with its place, the way it gives off (its -z) and what (p.fx). At most FX_MAX go
// into the game model, the first placed first (the game reads no more) [独自]
export const FX_MAX = 8;
function fxPointsOf() {
  return parts.filter(p => p.fx && p.op === 'add').map(p => {
    p.proxy.updateMatrixWorld();
    const M = p.proxy.matrixWorld, pos = new THREE.Vector3().applyMatrix4(M), dir = new THREE.Vector3(0, 0, -1).transformDirection(M);
    return { pos, dir, fx: { ...p.fx, w: p.fx.w.slice() }, bone: boneOfPart(p, pos.x, pos.z) };
  });
}
// Ver2's 武器を掛ける点 (issue 1318): with its place, the weapon's tip way (its -z) and its top (its +y). Every gun's, in the order
// placed (issue 1545: the bones stow_gun, stow_gun_2, stow_gun_3 ...; the first keeps the old name, for the models and games before),
// and the first melee weapon's (stow_melee). A gun's families (p.stowKinds) go in its bone's extras, none when it takes any
export const STOW_GUN_MAX = 8;
function stowPointsOf() {
  const out = [];
  let guns = 0, melee = false;
  for (const p of parts) {
    if (!p.stow || p.op !== 'add') continue;
    if (p.stow === 'melee' ? melee : guns >= STOW_GUN_MAX) continue;
    const name = p.stow === 'melee' ? 'stow_melee' : ++guns === 1 ? 'stow_gun' : 'stow_gun_' + guns;
    if (p.stow === 'melee') melee = true;
    p.proxy.updateMatrixWorld();
    const M = p.proxy.matrixWorld, pos = new THREE.Vector3().applyMatrix4(M);
    out.push({ name, kinds: p.stow === 'gun' && p.stowKinds?.length ? p.stowKinds.slice() : null, pos, dir: new THREE.Vector3(0, 0, -1).transformDirection(M), up: new THREE.Vector3(0, 1, 0).transformDirection(M), bone: boneOfPart(p, pos.x, pos.z) });
  }
  return out;
}
function autoNozzles(pieces) {
  const groups = new Map();
  for (const pc of pieces) {
    if (isHeld(pc.part)) continue;
    // （パーツエディタの写し・反転が末尾に付ける印（v2-partedit.js copyBlock・uniqueName：「噴射口の光（反転）」「…（写し） 2」）は除いて読む。
    //  除かないと、写した光や殻の 1 つずつが噴射口の本体と数えられ、横や真下へ余分な炎が出た。セルド・エクスキャノン（SMR仕様）、issue 2048）
    const full = (pc.part.name ?? '').replace(/(（(反転|写し)）( \d+)?)+$/, ''), own = full.split('・').pop();
    let role = null, base = own;
    const m = own.match(/^(.*噴射口.*?)の(殻|輪|のど|奥|口|付け根|光|台)( ?\d+)?$/), ring = !m && own.match(/^(.*噴射口.*?)（\d+）$/);
    if (m) { base = m[1]; role = { 殻: 'shell', 輪: 'shell', のど: 'in', 奥: 'in', 口: 'mouth', 付け根: 'root', 光: 'light', 台: null }[m[2]]; }
    else if (ring) { base = ring[1]; role = 'shell'; }   // the rim plates of a bell, numbered （1）…（10） (parts/arm/foredeco.js nozzle): one nozzle with its の奥, not ten (each was a flame of its own)
    else if (/噴射口/.test(own) || (pc.part.kind === 'lathe' && /スラスター|ブースター|バーニア/.test(own))) role = 'body';
    if (!role) continue;
    const key = pc.bone + '|' + full.slice(0, full.length - own.length) + base;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ pc, role, c: pc.geo.boundingBox.getCenter(new THREE.Vector3()) });
  }
  const out = [];
  for (const list of groups.values()) {
    const seeds = ['in', 'mouth', 'body'].map(r => list.filter(e => e.role === r)).find(l => l.length);
    if (!seeds) continue;
    const mine = new Map(seeds.map(sd => [sd, []]));
    for (const e of list) if (!seeds.includes(e)) mine.get(seeds.reduce((a, b) => (e.c.distanceTo(a.c) <= e.c.distanceTo(b.c) ? a : b))).push(e);
    for (const [seed, rest] of mine) {
      const mean = es => es.reduce((v, e) => v.add(e.c), new THREE.Vector3()).divideScalar(es.length);
      const shells = rest.filter(e => e.role === 'shell'), bodies = rest.filter(e => e.role === 'body');
      // the way it blows: from its inner end to the middle of its bell; from the nozzle's body to the dark of its mouth
      const dir = new THREE.Vector3();
      if (seed.role === 'in' && shells.length) dir.copy(mean(shells)).sub(seed.c);
      else if (seed.role === 'mouth' && bodies.length) dir.copy(seed.c).sub(mean(bodies));
      if (dir.length() < 1e-3) {
        // no telling from its pieces: along the thinnest side of its inner end or mouth (a plate), else its longest (a
        // tube); down and back (−z is the XS's back) rather than up and forward
        const sz = seed.pc.geo.boundingBox.getSize(new THREE.Vector3()), ax = ['x', 'y', 'z'].sort((a, b) => sz[a] - sz[b]);
        dir.set(0, 0, 0)[seed.role === 'body' ? ax[2] : ax[0]] = 1;
        if (dir.y + dir.z > 0) dir.negate();
      }
      dir.normalize();
      // its mouth: as far out along that way as its pieces reach; its radius: how far from the line they are out there
      const pts = [];
      for (const e of [seed, ...rest]) if (e.role !== 'root' && e.role !== 'light') {
        const a = e.pc.geo.attributes.position;
        for (let i = 0; i < a.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(a, i).sub(seed.c); const t = v.dot(dir); pts.push([t, v.addScaledVector(dir, -t).length()]); }
      }
      const far = Math.max(...pts.map(p => p[0])), near = Math.min(...pts.map(p => p[0]));
      const rim = pts.filter(p => p[0] >= far - 0.25 * (far - near) - 1e-6);
      const r = Math.max(...rim.map(p => p[1]));
      out.push({ pos: seed.c.clone().addScaledVector(dir, far), dir, r, bone: seed.pc.bone, name: seed.pc.part.name });
    }
  }
  return out.sort((a, b) => b.r - a.r);
}

// 「武器の口」 (a block's mouth) → the node the game reads; the sided ones get _l / _r by the side the block is on
export const MOUTH_NODE = { muzzle: 'muzzle', arm: 'arm_muzzle', head: 'mouth_head', chest: 'mouth_chest', belly: 'mouth_belly', shoulder: 'mouth_shoulder', back: 'mouth_back', shield: 'mouth_shield', leg: 'mouth_leg', anchor: 'mouth_anchor' };
// （アンカー anchor：ハンドアンカー・ヒート・ロッドのワイヤーを出す口、左右 1 つずつ。ゲームは右（無ければ左）から線を出す。当たりはサーバーのまま、見た目だけ。
//  ポッチャさん 2026-12-10 #色々なツールへの要望「機体エディタにて、ハンドアンカーなどを出す口を指定できるようにしてほしい」、issue 1709）
// （脚 leg：脚の武器の口、左右 1 つずつ。節はほかの口と同じくそのブロックの骨（すね shin_l / shin_r など）の子で、脚の動きと一緒に動く。issue 1435）
/** 武器の口の「撃つ順番」（ブロックの mouthN、1〜99 の整数。無ければ null）。番号のある口は番号ごとに別の口になる：同じ種類（左右のある物はその側）の 1 つ目の節が
 *  今までの名前、2 つ目からは名前 + _m2・_m3 …で、どれも extras の order に番号を持つ。ゲームは 1 発ごとにその順で次の口から描く（client/src/models.ts mouthTurns）。
 *  番号の無いブロックは今までどおり、まとめて 1 つの口（番号のある物があれば最後の番）。見た目だけ [ポッチャさん 2027-01-01 #色々なツールへの要望、issue 2304] */
const mouthOrder = p => (Number.isInteger(p.mouthN) && p.mouthN >= 1 && p.mouthN <= 99 ? p.mouthN : null);
const LAST_TURN = 100;   // （番号の無い口の番：番号のどれよりも後）
const MOUTH_SIDED = new Set(['arm', 'head', 'shoulder', 'back', 'leg', 'anchor']);
/** where the game turns side s's wrist (editor space; client/src/wristbone.ts): the middle of the corners of the parts 「腕・前腕（…）・手首」 on
 *  that forearm, else the corner of its 「腕・手（…）」 parts nearest the elbow (corners shared as the export welds them); with neither (a hand
 *  of another shape: the game has no wrist bone and turns what is held about the hand), the hand's point (the left one mirrored) */
function wristAt(pieces, s, elbow, handR) {
  const sets = { wrist: new Map(), hand: new Map() }, fore = 'forearm_' + s, v = new THREE.Vector3();
  for (const pc of pieces) {
    if (pc.bone !== fore) continue;
    const label = pieceLabel(pc), into = HAND_LABEL.test(label) ? sets.hand : WRIST_LABEL.test(label) ? sets.wrist : null;
    if (!into) continue;
    const pos = pc.geo.attributes.position;
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); into.set(`${Math.round(v.x * 1e5)},${Math.round(v.y * 1e5)},${Math.round(v.z * 1e5)}`, v.clone()); }
  }
  const c = wristCentre({ wrist: [...sets.wrist.values()], hand: [...sets.hand.values()] }, elbow);
  if (c) return c;
  return handR ? new THREE.Vector3(s === 'r' ? handR.x : -handR.x, handR.y, handR.z) : null;
}
// attachment points (editor space) found from part names; each rides on the bone of the part it comes from
/** the right hand's middle as a unit's parts gave it (applyBody's anchors.hand_r; none for a model loaded as parts) */
let unitHand = null;
function attachPoints(pieces) {
  const find = (re, bone, pick) => {
    const cand = pieces.filter(pc => re.test(pc.part.name) && (!bone || pc.bone === bone));
    if (!cand.length) return null;
    const pc = pick ? cand.sort(pick)[0] : cand[0];
    const box = new THREE.Box3();
    cand.filter(c => c.part === pc.part && c.bone === pc.bone).forEach(c => box.union(c.geo.boundingBox));
    return { pos: box.getCenter(new THREE.Vector3()), bone: pc.bone };
  };
  const out = {};
  // the right hand: a part named 手 / 手の甲, else the middle of every part of the right forearm with 手 in its name
  // but not 手首 (the wrist). (It used to be the first such part, which for a unit of 機体エディタ Ver2 was the wrist:
  // the blade and the hand weapons came out of the wrist). Not 籠手 either (the gauntlet of 増加装甲, issue 1942: bodyparts.js isHandName)
  const handPieces = pieces.filter(pc => pc.bone === 'forearm_r' && isHandName(pc.part.name) && !isHeld(pc.part));
  out.hand_r = find(/^手$|^手の甲$/, 'forearm_r')
    || (handPieces.length ? { pos: handPieces.reduce((b, c) => b.union(c.geo.boundingBox), new THREE.Box3()).getCenter(new THREE.Vector3()), bone: 'forearm_r' } : null);
  // a skinned import: its right hand is in its rig
  const rigged = pieces.find(pc => pc.part.rig?.hand_r)?.part;
  if (!out.hand_r && rigged) { rigged.proxy.updateMatrixWorld(); out.hand_r = { pos: new THREE.Vector3(...rigged.rig.hand_r).applyMatrix4(rigged.proxy.matrixWorld), bone: 'forearm_r' }; }
  // a unit of 機体エディタ Ver2 whose hand part was renamed by its maker so that no name has 手 in it (「クローアームその2」 of the ゴッジョ
  // and アルトゴッジョ in みんなの機体, 2026-11-16): the right hand the unit's own parts found by their category 手 (bodyparts.js anchors.hand_r)
  if (!out.hand_r && unitHand) out.hand_r = { pos: new THREE.Vector3(...unitHand), bone: 'forearm_r' };
  out.muzzle = find(/マズル|銃口/, null);
  // a beam built into an arm (a weapon with mount "arm", the claw hand's): where it comes out, a part named …ビームの口 on
  // that side's forearm (nodes arm_muzzle_l / arm_muzzle_r; client/src/models.ts muzzleOf)
  for (const s of ['l', 'r']) { const p = find(/ビームの口/, 'forearm_' + s); if (p) out['arm_muzzle_' + s] = p; }
  // mouths chosen on a block (「武器の口」): a node at the middle of the blocks of each kind (and side), over the ones found by name.
  // Only where a shot is drawn from: the weapon itself is the XS kind's (client/src/models.ts muzzleOf)
  const marks = new Map();
  for (const pc of pieces) {
    const k = pc.part.mouth;
    if (!MOUTH_NODE[k]) continue;
    // a mirrored block comes as one shape with its copy (Ver2's 「左右ミラー」, its two copies baked into one): a sided mouth
    // whose shape is two lumps apart on either side of the part's middle is a mouth on each side
    let halves = [[pc.geo.boundingBox, null]];
    // (脚の口は、ブロックが左右のある骨（shin_l など）に付いていれば、その骨の側だけ：すねのブロックは 1 本の脚の中で左右の組になっている物が多く、
    // 2 つの塊に分けると片脚の口が左右両方になった。issue 1435)
    // (アンカーの口も同じ：前腕のブロックは左右の組の 1 つの形の物があり、分けると右の塊の口が左の骨 forearm_l に付いた。issue 1709)
    // (腕の口 arm も同じ：左右の腕に同じ前腕の部品を置き、その中の砲口のブロックが部品の真ん中の両側にあると、分けた右の塊の口 arm_muzzle_r が
    // 左の骨 forearm_l に付き、両腕の箱を合わせた真ん中（体の前の低い所）になった。エクスケヴィンの 3 連装ロケット・ランチャーが股の高さから出た、issue 1932)
    if (MOUTH_SIDED.has(k) && !((k === 'leg' || k === 'anchor' || k === 'arm') && /_[lr]$/.test(pc.bone))) {
      pc.part.proxy.updateMatrixWorld();
      const mid = new THREE.Vector3().setFromMatrixPosition(pc.part.proxy.matrixWorld).x, pos = pc.geo.attributes.position, L = new THREE.Box3(), R = new THREE.Box3(), v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); (v.x >= mid ? L : R).expandByPoint(v); }
      if (!L.isEmpty() && !R.isEmpty() && L.min.x - mid > 1e-3 && mid - R.max.x > 1e-3) halves = [[L, 'l'], [R, 'r']];
    }
    for (const [box, half] of halves) {
      const cx = box.min.x + box.max.x, side = half ?? (/_l$/.test(pc.bone) ? 'l' : /_r$/.test(pc.bone) ? 'r' : cx >= 0 ? 'l' : 'r');
      const name = MOUTH_NODE[k] + (MOUTH_SIDED.has(k) ? '_' + side : '');
      const order = mouthOrder(pc.part), key = name + '#' + (order ?? '');
      if (!marks.has(key)) marks.set(key, { name, order, box: new THREE.Box3(), bone: pc.bone });
      marks.get(key).box.union(box);
    }
  }
  const byName = new Map();
  for (const m of marks.values()) byName.set(m.name, [...(byName.get(m.name) ?? []), m]);
  const ordered = [...marks.values()].some(m => m.order != null);
  for (const [name, list] of byName) list.sort((a, b) => (a.order ?? LAST_TURN) - (b.order ?? LAST_TURN))
    .forEach((m, i) => { out[i ? `${name}_m${i + 1}` : name] = { pos: m.box.getCenter(new THREE.Vector3()), bone: m.bone, ...(ordered ? { order: m.order ?? LAST_TURN } : {}) }; });
  // a unit whose right forearm ends in a weapon, with no hand (アマビコさんの「アッガーノB案」, m_y2YjoFE69TMI: the launcher on the
  // right arm, the fist on the left): what is held (the heat axe's claws) comes out of the arm's beam mouth, not loose at the shoulder [独自]
  if (!out.hand_r && out.arm_muzzle_r?.bone === 'forearm_r') out.hand_r = { pos: out.arm_muzzle_r.pos.clone(), bone: 'forearm_r' };
  // the back's two largest nozzles, one a side (docs/models.md; the game's own flames come from jet_<n>, below)
  const back = nozzlesOf(pieces).filter(n => n.bone === 'torso');
  for (const s of ['l', 'r']) { const t = back.find(n => (s === 'l' ? n.pos.x > 0.02 : n.pos.x < -0.02)); if (t) out['thruster_' + s] = { pos: t.pos, bone: 'torso' }; }
  return out;
}

// ---------- joints: pivots, game poses and the range check ----------
// Game poses (client/src/models.ts, client/src/saberpose.ts, the standing upper-body twist), as game-space Euler
// rotations (YXZ) of each bone, plus the hips' drop in game metres. They include the ends of every joint's range.
const POSES = {
  待機: {},
  構え: { arm_r: { x: 1.45 }, arm_l: { x: 1.3, z: 0.45 } },
  歩き: { leg_l: { x: 0.5 }, leg_r: { x: -0.5 }, shin_r: { x: -0.6 }, arm_r: { x: 0.4 }, arm_l: { x: -0.3 } },
  ダッシュ: { torso: { x: -0.3 }, leg_l: { x: 0.55 }, shin_l: { x: -1.1 }, leg_r: { x: -0.15 }, shin_r: { x: -0.6 }, arm_l: { x: 0.2, z: -0.45 }, arm_r: { x: -0.3 } },
  投げ: { arm_r: { x: 3.8, z: 0.15 }, torso: { x: 0.2 } },
  しゃがみ: { leg_l: { x: 0.9 }, leg_r: { x: 0.9 }, shin_l: { x: -1.5 }, shin_r: { x: -1.5 }, torso: { x: -0.2 }, hips: { dy: -1.8 } },
  ひねり左: { torso: { y: 1.5 } },
  ひねり右: { torso: { y: -1.5 } },
  脚の端: { leg_l: { x: 1.12 }, shin_l: { x: -2.04 }, leg_r: { x: -0.55 } },
  腕の後ろ: { arm_r: { x: -0.8 }, arm_l: { x: -0.5, z: -0.25 } },
  ひじ曲げ: { forearm_r: { x: 1.85 }, forearm_l: { x: 0.31 } },
  // tracked XS: the upper body turns right round on the chassis; for a mortar volley the cannons rise to about 80°
  // and kick 1.4 m back along the barrels with each shot (client/src/models.ts shoveCannon)
  旋回左: { torso: { y: 1.57 } },
  旋回右: { torso: { y: -1.57 } },
  旋回後ろ: { torso: { y: 3.14 } },
  迫撃: { cannon: { x: 1.4 } },
  迫撃の反動: { cannon: { x: 1.4, fwd: -1.4 } },
  迫撃で旋回: { torso: { y: 1.57 }, cannon: { x: 1.4, fwd: -1.4 } },
};
const TRACK_POSES = ['旋回左', '旋回右', '旋回後ろ', '迫撃', '迫撃の反動', '迫撃で旋回'];
// The game's real motion, sampled frame by frame (xs-editor/poses.json, written by tools/genposes.ts):
// { moves: { name: [ { hips: { dy, x, y, z }, torso: { x, y, z }, ... } x 16 ] }, xs: { a_raid: { name, melee, tracked, ... } } }
let MOVES = {}, XS_INFO = {};
const posesReady = fetch(new URL('./poses.json', import.meta.url)).then(r => (r.ok ? r.json() : null)).then(j => { if (j && j.moves) { MOVES = j.moves; XS_INFO = j.xs || {}; } }).catch(() => {});
// 用途: what the XS is for (its role in the game). It decides which moves the joint check plays (that role's melee, the
// legged artillery's mortar kneel, no kneeling on tracks). '' = not decided: every move is checked.
export const ROLES = { raid: '強襲', heavy: '重撃', support: '支援', sniper: '狙撃', artillery: '砲撃（キャタピラ）', artillery_leg: '砲撃（脚）' };
const roleId = (role = sceneRole) => (ROLES[role] ? `a_${role}` : '');
// the moves an XS makes: the melee moves (saber_ / knife_ / ram_) of its melee weapon, the mortar kneel (kneel_) for
// the artillery on legs, the emergency-return sit (sit_) for every XS on legs
const MELEE_NAMES = { saber: 'サーベル', knife: 'ナイフ', ram: '砲身打撃' };
const movePlayed = (name, id) => {
  const x = XS_INFO[id];
  if (/^look_/.test(name)) return false;   // (only to look at in 「動かして確かめる」: genposes.ts)
  if (!x) return true;
  const m = /^(saber|knife|ram)_/.exec(name);
  if (m) return x.melee === m[1];
  if (/^kneel_/.test(name)) return !!x.kneel;
  if (/^sit_/.test(name)) return !x.tracked;
  return true;
};
const poseOf = (name, frame) => POSES[name] || MOVES[name]?.[frame] || {};

// parts that are the rotation centre of a bone (the child side of the joint), by name unless set per part
export const PIVOT_CHOICES = { auto: '自動（部品名から）', none: 'なし', head: '頭', torso: '胴', arm: '腕（肩）', fore: '前腕（ひじ）', leg: '太もも（股関節）', shin: 'すね（ひざ）', cannon: '大砲（付け根）', skirt: 'スカート（蝶番）' };
const PIVOT_RULES = [['arm', /肩関節/], ['fore', /^ひじ$|ひじ関節/], ['leg', /股関節/], ['shin', /ひざ関節|^ひざ$/], ['foot', /^足首$|足首関節|足首の関節/], ['head', /^首$/], ['torso', /^腹$|腹のフレーム|旋回/],
  ['cannon', /(大砲|キャノン|砲).*(付け根|台座|基部)|砲架/], ['skirt', /スカートの蝶番/]];
const pivotOf = p => {
  if (p.pivot && p.pivot !== 'auto') return p.pivot === 'none' ? null : p.pivot;
  for (const [g, re] of PIVOT_RULES) if (re.test(p.name)) return g;
  return null;
};

// Skirts (docs/models.md「スカート」): each plate on a skirt bone turns about its hinge just far enough that its leg
// (thigh and shin, seen from the side) doesn't cut into it, as the game does it (client/src/skirts.ts). Adds the
// skirt bones' angles to a pose (game space: + x opens a front plate forward, − x a back plate backward).
function skirtOutlines(pieces, at) {
  const sets = {};
  for (const pc of pieces) {
    if (!SKIRT_BONES.includes(pc.bone) && !/^(leg|knee|shin)_/.test(pc.bone) || pc.part.noHit) continue;   // (the feet do not reach the skirts)
    const e = (sets[pc.bone.replace(/^knee_/, 'leg_')] ||= { yz: [], tris: [], x: [Infinity, -Infinity] }), pos = pc.geo.attributes.position;   // geo は三角形ごとの頂点の並び
    for (let i = 0; i < pos.count; i++) { e.yz.push([pos.getY(i), pos.getZ(i)]); e.tris.push(pos.getX(i), pos.getY(i), pos.getZ(i)); e.x[0] = Math.min(e.x[0], pos.getX(i)); e.x[1] = Math.max(e.x[1], pos.getX(i)); }
  }
  const yz = v => [v.y, v.z];
  // tris：脚ごとにその脚の幅にかかる所だけで押し開きを調べる（脚の幅の外で後ろへ曲がった所はその脚に押されない）
  const plates = SKIRT_BONES.filter(n => sets[n]).map(n => ({ name: n, poly: hull2(sets[n].yz), tris: sets[n].tris, hinge: yz(at[n]), dir: n.includes('front') ? 1 : -1, x: sets[n].x }));
  const legs = s => ['leg_' + s, 'shin_' + s].filter(n => sets[n]).map(n => ({ bone: n, side: s, poly: hull2(sets[n].yz), x: sets[n].x, pivot: yz(at['leg_' + s]), knee: n.startsWith('shin') ? yz(at['shin_' + s]) : null }));
  return { plates, legs: [...legs('l'), ...legs('r')] };
}
function withSkirts(pose, outlines, H) {
  if (!outlines?.plates.length) return pose;
  const legs = outlines.legs.map(l => ({ ...l, angle: pose['leg_' + l.side]?.x || 0, kneeAngle: l.knee ? pose['shin_' + l.side]?.x || 0 : 0 }));
  const out = { ...pose };
  for (const p of outlines.plates) out[p.name] = { x: p.dir * pushAngle(p, legs, { margin: 0.05 * H / 18 }) };
  return out;
}

const _flip = new THREE.Matrix4().makeRotationY(Math.PI);
// Ankles (docs/models.md「足首」): the foot's parts turn on foot_l / foot_r at the ankle; the game keeps the soles level
// with the ground. How far an ankle turns [toes down, toes up] (rad): the game's default, less where the shin's
// armour is in the foot's way (safeAnkle, written into the model as the foot bones' `ankle`).
const ANKLE_RANGE = [0.8, 0.45];
let ankleNow = null;   // this model's range, from the last joint check or export (null: the default)
const CUT_DEPTH = 0.01;   // cutting-in deeper than this (per 3 units of height, ~6 cm on an 18 m XS) is reported
// bone matrices (editor space) for a pose: rotate each bone about its pivot, children follow their parents
function poseMatrices(at, pose, height) {
  const M = {};
  for (const [name, parent] of GAME_BONES) {
    let r = pose[name] || {};
    const p = at[name];
    if (!p) continue;   // a link this model does not have
    // shoulder armour (issue 1376): the upper arm's turn, then its own (pose.shoulder_*: a turn in the arm's frame, as the motion editor's)
    if (name.startsWith('shoulder_')) {
      const a = pose['arm_' + name.slice(-1)] || {}, q = new THREE.Quaternion().setFromEuler(new THREE.Euler(a.x || 0, a.y || 0, a.z || 0, 'YXZ'));
      if (pose[name]) q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(r.x || 0, r.y || 0, r.z || 0, 'XYZ')));
      const rot = _flip.clone().multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(_flip);
      M[name] = M[parent].clone().multiply(new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)).multiply(rot).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
      continue;
    }
    // the ankle: as the game turned it (poses.json), or by the game's rule (the sole level with the ground:
    // client/src/legs.ts ankleAngle), within what this model's ankle can turn (safeAnkle)
    if (name.startsWith('foot_')) {
      const s = name.slice(-1), range = ankleNow ?? ANKLE_RANGE;
      const x = pose[name] ? (r.x || 0) : -((pose['leg_' + s]?.x || 0) + (pose['shin_' + s]?.x || 0));
      r = { x: Math.max(-range[0], Math.min(range[1], x)) };
    }
    const game = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r.x || 0, r.y || 0, r.z || 0, 'YXZ'));
    const rot = _flip.clone().multiply(game).multiply(_flip);             // game faces -Z, the editor +Z
    // hips.dy drops the hips; cannon.fwd shoves the cannons along the barrels as they point now (game metres; the
    // editor's front is +Z)
    const shove = new THREE.Vector3(0, 0, (r.fwd || 0) * height / 18).applyMatrix4(rot);
    // a double joint: the link turns about its bone by what is past `first`, and carries the lower bone's pivot
    let o = p;
    const lk = LINKS[name.slice(0, -2)], P1 = lk && at[lk[0] + name.slice(-2)];
    if (P1) {
      const dj = doubleJoint(new THREE.Quaternion().setFromRotationMatrix(rot), p, [P1.y - p.y, 0, lk[1]], lk[2]);
      M[lk[0] + name.slice(-2)] = M[parent].clone().multiply(new THREE.Matrix4().makeTranslation(P1.x, P1.y, P1.z))
        .multiply(new THREE.Matrix4().makeRotationFromQuaternion(dj.link)).multiply(new THREE.Matrix4().makeTranslation(-P1.x, -P1.y, -P1.z));
      // (the lower pivot goes round P1 with the link; P1 may be off the lower pivot's upright line when the editor's 骨の原点 moved the link alone, issue 1390)
      o = new THREE.Vector3(P1.x, P1.y, P1.z).add(new THREE.Vector3(p.x - P1.x, p.y - P1.y, p.z - P1.z).applyQuaternion(dj.link));
    }
    const local = new THREE.Matrix4().makeTranslation(o.x + shove.x, o.y + (r.dy || 0) * height / 18 + shove.y, o.z + shove.z)
      .multiply(rot).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
    M[name] = parent ? M[parent].clone().multiply(local) : local;
  }
  return M;
}

/**
 * How far this model's ankles can turn before the feet cut into the shins: [toes down, toes up] in rad, each up to
 * the game's default (ANKLE_RANGE), in steps of 0.05. null without feet on their own bones. Contacts that are there
 * at rest (the ankle joint in the foot) do not count; a cut counts once it is CUT_DEPTH deeper than at rest.
 */
function safeAnkle(pieces, at, H) {
  if (!pieces.some(pc => /^foot_/.test(pc.bone))) return null;
  const I = new THREE.Matrix4(), v = new THREE.Vector3(), hit = { point: new THREE.Vector3() };
  const tri = new THREE.Triangle(), nrm = new THREE.Vector3(), d = new THREE.Vector3(), lim = CUT_DEPTH * H / 3;
  for (const pc of pieces) if (/^(shin|foot)_/.test(pc.bone)) pc.bvh ||= new MeshBVH(pc.geo);
  const depthIn = (a, g) => {
    const pos = g.attributes.position, idx = a.geo.index, ap = a.geo.attributes.position;
    let deep = 0;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (!a.geo.boundingBox.containsPoint(v)) continue;
      const r = a.bvh.closestPointToPoint(v, hit);
      if (!r) continue;
      const f = r.faceIndex * 3, ix = k => (idx ? idx.getX(f + k) : f + k);
      tri.set(new THREE.Vector3().fromBufferAttribute(ap, ix(0)), new THREE.Vector3().fromBufferAttribute(ap, ix(1)), new THREE.Vector3().fromBufferAttribute(ap, ix(2)));
      tri.getNormal(nrm);
      if (d.subVectors(v, r.point).dot(nrm) < 0) deep = Math.max(deep, r.distance);
    }
    return deep;
  };
  // pairs (foot piece, shin piece) that touch at rest are left out, as in the joint check (the ankle joint sits in the foot)
  const near = (a, g) => {
    if (a.bvh.intersectsGeometry(g, I)) return true;
    const pos = g.attributes.position, step = Math.max(1, Math.floor(pos.count / 300));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i);
      if (a.geo.boundingBox.distanceToPoint(v) > TOUCH) continue;
      const r = a.bvh.closestPointToPoint(v, hit, 0, TOUCH);
      if (r && r.distance <= TOUCH) return true;
    }
    return false;
  };
  const pairs = [];
  for (const s of ['l', 'r']) {
    const p = at['foot_' + s];
    if (!p) continue;
    for (const b of pieces.filter(pc => pc.bone === 'foot_' + s)) for (const a of pieces.filter(pc => pc.bone === 'shin_' + s)) {
      if (near(a, b.geo) || near(b, a.geo)) continue;
      pairs.push({ a, b, p });
    }
  }
  // the deepest cut between a foot and its shin with the ankle turned f (game angle: + = toes up)
  const worst = f => {
    let deep = 0;
    const done = new Map();
    for (const { a, b, p } of pairs) {
      const m = new THREE.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(_flip).multiply(new THREE.Matrix4().makeRotationX(f)).multiply(_flip).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
      let g = done.get(b);
      if (!g) { g = b.geo.clone().applyMatrix4(m); g.computeBoundingBox(); done.set(b, g); }
      if (!a.geo.boundingBox.intersectsBox(g.boundingBox) || !a.bvh.intersectsGeometry(g, I)) continue;
      deep = Math.max(deep, depthIn(a, g), depthIn(b, a.geo.clone().applyMatrix4(m.clone().invert())));
    }
    return deep;
  };
  const range = [0, 0];
  [-1, 1].forEach((sign, i) => {
    for (let f = 0.05; f <= ANKLE_RANGE[i] + 1e-6; f += 0.05) {
      if (worst(sign * f) > lim) break;
      range[i] = Math.round(f * 100) / 100;
    }
  });
  return range;
}

// A viewport mesh's shape at rest. A skinned mesh shown in a pose has its corners moved in place (skinPose), so what
// is exported, checked or measured while a pose is shown takes its rest shape (a copy), the same as in 待機.
function restGeometry(m, copy) {
  if (!m.userData.restPos) return copy ? m.geometry.clone() : m.geometry;
  const g = m.geometry.clone();
  g.attributes.position.array.set(m.userData.restPos); g.attributes.position.needsUpdate = true;
  g.attributes.normal.array.set(m.userData.restNor); g.attributes.normal.needsUpdate = true;
  return g;
}
// pieces of the current model (editor space, rest pose) straight from the viewport meshes
function currentPieces() {
  const out = [];
  for (const m of resultGroup.children) if (m.isMesh) {
    const p = getPart(m.userData.partId), g = restGeometry(m, false);
    g.computeBoundingBox();
    const cx = (g.boundingBox.min.x + g.boundingBox.max.x) / 2, cz = (g.boundingBox.min.z + g.boundingBox.max.z) / 2;
    out.push({ geo: g, part: p, bone: boneOfPart(p, cx, cz, (g.boundingBox.min.y + g.boundingBox.max.y) / 2), mesh: m });
  }
  return out;
}

// The game fits the one-knee kneel (the mortar kneel_ and the return sit_) to each model when it loads it
// (client/src/models.ts calibrateKneel): of these leg angles it keeps the one that brings the hips lowest with nothing
// under the ground in either kneel. The recorded frames carry the placeholder's angles; here they are swapped for this
// model's, scaled along the move by how far the forward thigh has come.
const KNEEL_TRY = { legL: [1.45, 1.6], legR: [-0.2, -0.5, -0.8, -1.1], shinW: [-0.9, -1.2, -1.5] };
function fitKneel(moves, pieces, at, H) {
  const kneels = Object.entries(moves).filter(([k, f]) => /^(kneel|sit)_/.test(k) && f.length);
  if (!kneels.length || !pieces.some(pc => /^(leg|shin)_/.test(pc.bone))) return moves;
  const withLegs = (pose, L, p) => ({ ...pose, leg_l: { ...pose.leg_l, x: L.legL * p }, shin_l: { ...pose.shin_l, x: -L.legL * p },
    leg_r: { ...pose.leg_r, x: L.legR * p }, shin_r: { ...pose.shin_r, x: (L.shinW - L.legR) * p } });
  const v = new THREE.Vector3();
  let best = null, bestH = Infinity;
  for (const legL of KNEEL_TRY.legL) for (const legR of KNEEL_TRY.legR) for (const shinW of KNEEL_TRY.shinW) {
    const L = { legL, legR, shinW };
    let low = Infinity, hips = 0;
    for (const [, frames] of kneels) {
      const M = poseMatrices(at, withLegs(frames[frames.length - 1], L, 1), H);
      for (const pc of pieces) {
        const pos = pc.geo.attributes.position;
        for (let i = 0; i < pos.count; i += 4) low = Math.min(low, v.fromBufferAttribute(pos, i).applyMatrix4(M[pc.bone]).y);
      }
      hips = at.hips.clone().applyMatrix4(M.hips).y;
    }
    if (hips - low < bestH) { bestH = hips - low; best = L; }
  }
  // （どの角度でも腰の高さが数にならない時（部品の頂点や骨の位置に NaN）は合わせずに、元の動きのまま。best が null のまま
  //  withLegs で止まり、チェック全体が「調べられませんでした：… reading 'legL'」になった [テスター しゃりんさん 2026-12-10、issue 1708]）
  if (!best) return moves;
  const out = { ...moves };
  for (const [k, frames] of kneels) {
    const end = frames[frames.length - 1].leg_l?.x || 1;
    out[k] = frames.map(f => withLegs(f, best, Math.max(0, Math.min(1, (f.leg_l?.x || 0) / end))));
  }
  return out;
}

// ---- range check: every pose, parts coming off the body and parts newly cutting into others
const pieceLabel = pc => pc.part.name + (pc.bone.endsWith('_l') ? '（左）' : pc.bone.endsWith('_r') ? '（右）' : '');
const NOTHING_TO_CHECK = { ok: false, connOk: false, jointOk: false, conn: 'チェックする部品がありません。', joint: 'チェックする部品がありません。' };
// both checks as the text a person (or the AI that made the model) reads (XS.report)
function reportText(rid, { total, floating }, rep) {
  const label = it => (getPart(it.id)?.name ?? '?') + (it.side ? `（${it.side}）` : '');
  const conn = !floating.length ? `✓ すべての部品（${total} 個）がつながっています。`
    : [`つながっていない部品が ${floating.length} グループあります。別の部品でつないでください。`, ...floating.map(f => {
      const names = [...new Set(f.members.map(label))];
      return `・${names.slice(0, 3).join('、')}${names.length > 3 ? ` ほか${names.length - 3}` : ''} — ${f.gap === undefined ? '本体から離れています' : `本体まで ${f.gap.toFixed(3)}（近い部品: ${label(f.near)}）`}`;
    })].join('\n');
  const bad = Object.entries(rep).filter(([k, r]) => !k.startsWith('__') && (r.off.length || r.cut.length));
  const role = rid.replace(/^[ab]_/, '');
  const skipped = rep.__skipped ? `（用途が${ROLES[role]}なので、起こらない動き ${rep.__skipped} 個（${rep.__skippedKinds}）は調べていません。格闘は${MELEE_NAMES[XS_INFO[rid]?.melee] ?? 'ありません'}）` : '';
  // 形の壊れた部品（jointSteps の __broken）：関節は残りの部品で調べ、壊れた部品の名前を先に出す（issue 1708）
  const broken = rep.__broken ?? [];
  const brokenText = broken.length ? `形が壊れている部品が ${broken.length} 個あり、関節では調べていません（大きさ・位置・回転の数を入れ直してください）：${broken.slice(0, 5).join('、')}${broken.length > 5 ? ` ほか${broken.length - 5}` : ''}\n` : '';
  const joint = brokenText + (!bad.length ? `✓ ${Object.keys(rep).filter(k => !k.startsWith('__')).length} 個の姿勢・動きで、外れる部品・めり込む部品はありません。${skipped}`
    : [`関節で問題が出る姿勢が ${bad.length} 個あります。${skipped}`, ...bad.map(([name, r]) => {
      const bits = [];
      if (r.off.length) bits.push(`外れる: ${r.off.slice(0, 4).join('、')}${r.off.length > 4 ? ` ほか${r.off.length - 4}` : ''}`);
      if (r.cut.length) bits.push(`めり込む: ${r.cut.slice(0, 3).join('、')}${r.cut.length > 3 ? ` ほか${r.cut.length - 3}` : ''}`);
      return `・${name}${r.frames.length ? `（フレーム ${r.frames.join(',')}）` : ''} — ${bits.join(' ／ ')}`;
    })].join('\n'));
  return { ok: !floating.length && !bad.length && !broken.length, connOk: !floating.length, jointOk: !bad.length && !broken.length, conn, joint, depths: rep.__depths ?? {},
    detail: { pairs: rep.__pairs ?? [], offs: rep.__offs ?? [], boxes: rep.__boxes ?? {}, H: rep.__H, floating: floating.length } };   // （機体エディタ Ver2 の自動の直し：v2-autofix.js）   // depths：めり込む組ごとの、いちばん深い所（ゲームの m、全高 18 m）
}

function jointCheck(id = roleId()) {
  const it = jointSteps(id);
  let r;
  while (!(r = it.next()).done) { /* every pose at once */ }
  return r.value;
}
// The same check, giving the browser its turn between poses (a model of many parts takes 15-40 s: done at once it froze the
// page, テスター 2026-11-05 「みんなの機体」に投稿しようとするとブラウザが止まる). onStep(done, total) says how far it has got.
// Throws if the engine is given another model meanwhile.
async function jointCheckAsync(id = roleId(), onStep, only = null) {
  const it = jointSteps(id, only), mine = parts;
  let r, t = performance.now();
  while (!(r = it.next()).done) {
    if (performance.now() - t < 40) continue;
    onStep?.(...r.value);
    await new Promise(res => setTimeout(res, 0));
    if (parts !== mine) throw new Error('調べている間に、別の機体の調べものが始まりました。もう一度押してください。');
    t = performance.now();
  }
  return r.value;
}
// yields [poses done, poses in all] after each pose; returns the report.
// only (a Set of Ver2 placed-part numbers, part.src): look only at the pairs with a piece of those in them, and take every other
// rest contact as holding (the automatic fix of 機体エディタ Ver2 trying a change to a few placed parts, v2-autofix.js); also
// measures how deep those pieces sit in others at rest (a change must not hide a cut by starting inside the other)
function* jointSteps(id, only = null) {
  rebuild();
  // 形の壊れた部品（頂点の位置に数でない値：保存した機体の大きさ・位置・回転の数が壊れた時など）は調べない。箱が NaN になり、全高・
  // 関節の位置・どの姿勢の高さも NaN になって、片膝立ちの合わせ（fitKneel）で止まっていた。名前は結果の文に出す（reportText の __broken）
  // [テスター しゃりんさん 2026-12-10 「調べられませんでした：Cannot read properties of null (reading 'legL')」、issue 1708]
  // 頂点の無い部品（「引く」ブロックで削りきったブロックなど）も調べない：触れる所もめり込む所も無く、その骨（ひじ・ひざの節、履帯）にほかの部品が
  // 無いと骨の位置も行列も無くて、行列を比べる所（same）で止まった [テスター クシャーナさん 2026-12-19「Cannot read properties of undefined
  // (reading 'elements')（three.module.js:6728）」、issue 1990]
  const all = currentPieces().filter(pc => pc.geo.attributes.position?.count), finite = pc => pc.geo.attributes.position.array.every(Number.isFinite);
  const pieces = all.filter(finite), broken = [...new Set(all.filter(pc => !finite(pc)).map(pieceLabel))];
  const { at, whole } = jointPositions(pieces);
  const H = whole.max.y - whole.min.y;
  const I = new THREE.Matrix4(), v = new THREE.Vector3(), hit = { point: new THREE.Vector3() };
  // a piece's BVH is made when it is first needed (with `only`, most pieces are never looked into)
  for (const pc of pieces) Object.defineProperty(pc, 'bvh', { get() { return this._bvh ??= new MeshBVH(this.geo); }, configurable: true });
  const want = only ? (a, b) => only.has(pieces[a].part.src) || only.has(pieces[b].part.src) : () => true;
  // parts bending over a joint: moved vertex by vertex in every pose, by their two bones' share (as the game's skin does)
  for (const pc of pieces) { const bl = blendOfPiece(pc, at); if (bl?.A) pc.blend = { ...bl, w: blendWeights(pc, bl) }; }
  const posed = (pc, M) => {
    const g = pc.geo.clone(), pos = g.attributes.position, A = M[pc.bone], B = M[pc.blend.to] ?? A, p = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) { p.fromBufferAttribute(pos, i); q.copy(p).applyMatrix4(B); p.applyMatrix4(A).lerp(q, pc.blend.w[i]); pos.setXYZ(i, p.x, p.y, p.z); }
    g.computeBoundingBox();
    return { part: pc.part, bone: pc.bone, mesh: pc.mesh, blend: pc.blend, geo: g, bvh: new MeshBVH(g), world: true };
  };
  ankleNow = safeAnkle(pieces, at, H);   // the feet turn as far as this model's ankles can (the game reads the same from the model)
  // b moved into a's rest frame; three-mesh-bvh's intersectsGeometry(geometry, matrix) reports false hits,
  // so the other shape is really moved and tested with an identity matrix
  const into = (a, ma, b, mb) => ma === mb || ma.equals(mb) ? b.geo : b.geo.clone().applyMatrix4(ma.clone().invert().multiply(mb));
  // b (moved by mb) within `limit` of a (moved by ma)?
  const gapUnder = (a, ma, b, mb, limit) => {
    const g = into(a, ma, b, mb);
    if (a.bvh.intersectsGeometry(g, I)) return true;
    const pos = g.attributes.position, step = Math.max(1, Math.floor(pos.count / 300));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i);
      if (a.geo.boundingBox.distanceToPoint(v) > limit) continue;
      const r = a.bvh.closestPointToPoint(v, hit, 0, limit);
      if (r && r.distance <= limit) return true;
    }
    return false;
  };
  // contacts in the rest pose
  const n = pieces.length, touch = [], inside = new Set();
  for (let a = 0; a < n; a++) {
    const near = pieces[a].geo.boundingBox.clone().expandByScalar(0.05);
    for (let b = a + 1; b < n; b++) {
      if (!want(a, b) || !near.intersectsBox(pieces[b].geo.boundingBox)) continue;
      if (pieces[a].bvh.intersectsGeometry(pieces[b].geo, I)) { touch.push([a, b]); inside.add(a + ',' + b); }
      else if (gapUnder(pieces[a], I, pieces[b], I, TOUCH) || gapUnder(pieces[b], I, pieces[a], I, TOUCH)) touch.push([a, b]);
    }
  }
  const restPair = new Set(touch.map(([a, b]) => a + ',' + b));
  // with `only`: the pairs that can be cut, listed once (going through every pair in every pose took most of the time)
  const onlyPairs = [];
  if (only) for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    const pa = pieces[a], pb = pieces[b];
    if (want(a, b) && !(pa.bone === pb.bone && !pa.blend && !pb.blend) && !restPair.has(a + ',' + b) && !pa.part.noHit && !pb.part.noHit && !atWaist(pa.bone, pb.bone)) onlyPairs.push([a, b]);
  }
  // with `only`: those placed parts that touch no other placed part at rest (moved off the body)
  const detached = only ? [...only].filter(s => !touch.some(([a, b]) => (pieces[a].part.src === s) !== (pieces[b].part.src === s))) : [];
  const depths = new Map();   // deepest cut per pair, in game metres (18 m tall)
  // how deep g's vertices sit inside a (0 if none): distance to a's surface for vertices behind it
  const tri = new THREE.Triangle(), nrm = new THREE.Vector3(), d = new THREE.Vector3();
  const depthIn = (a, g) => {
    const pos = g.attributes.position, idx = a.geo.index, ap = a.geo.attributes.position;
    let deep = 0;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (!a.geo.boundingBox.containsPoint(v)) continue;
      const r = a.bvh.closestPointToPoint(v, hit);
      if (!r) continue;
      const f = r.faceIndex * 3;
      const at = k => (idx ? idx.getX(f + k) : f + k);   // (a shape without an index: its triangles in order)
      tri.set(new THREE.Vector3().fromBufferAttribute(ap, at(0)), new THREE.Vector3().fromBufferAttribute(ap, at(1)), new THREE.Vector3().fromBufferAttribute(ap, at(2)));
      tri.getNormal(nrm);
      if (d.subVectors(v, r.point).dot(nrm) < 0) deep = Math.max(deep, r.distance);
    }
    return deep;
  };
  // with `only`: how deep the pieces of those placed parts sit in others at rest (pairs deeper than a reported cut)
  const restDeep = [];
  if (only) for (const k of inside) {
    const [a, b] = k.split(',').map(Number), deep = Math.max(depthIn(pieces[a], pieces[b].geo), depthIn(pieces[b], pieces[a].geo));
    if (deep > CUT_DEPTH * H / 3) restDeep.push({ a: pieces[a].part.src, b: pieces[b].part.src, la: pieceLabel(pieces[a]), lb: pieceLabel(pieces[b]), depth: deep * 18 / H });
  }
  // each cut as numbers (the automatic fix reads them): the placed parts of the two pieces, the deepest cut (game m), the poses,
  // and which way each piece would have to go (in its own rest frame) to leave the other, at the deepest
  const pairs = new Map(), offs = new Map();
  const centre = b => b.getCenter(new THREE.Vector3());
  const away = (box, other) => { const x = box.clone().intersect(other); return x.isEmpty() ? [0, 0, 0] : centre(box).sub(centre(x)).normalize().toArray(); };
  const report = {};
  // with the game's real frames loaded, those plus the basic poses; the hand-made extremes are for preview only
  const tracked = isTracked();
  const basic = Object.keys(MOVES).length ? ['構え', '歩き', 'ダッシュ', ...(tracked ? TRACK_POSES : [])]
    : Object.keys(POSES).filter(k => k !== '待機' && (tracked || !TRACK_POSES.includes(k)));
  const checks = basic.map(k => [k, POSES[k], null]);
  for (const [k, frames] of Object.entries(fitKneel(MOVES, pieces, at, H))) if (movePlayed(k, id)) frames.forEach((pose, i) => { if (i % 2 === 1) checks.push([k, pose, i]); });
  const skirts = skirtOutlines(pieces, at);
  let step = 0;
  for (const [name, pose, frame] of checks) {
    yield [step++, checks.length];
    const M = poseMatrices(at, withSkirts(pose, skirts, H), H);
    // (a bent part: its vertices already in place. With `only`, made when a pair needs it: most are never looked at)
    const cur = only ? pieces.map(pc => (pc.blend ? null : pc)) : pieces.map(pc => (pc.blend ? posed(pc, M) : pc));
    const C = only ? k => (cur[k] ??= posed(pieces[k], M)) : k => cur[k];
    const moved = pc => (pc.world ? I : M[pc.bone]);
    const hidden = /^saber|^knife|^throw/.test(name) ? pc => isHeld(pc.part) : () => false;   // the game hides the gun then
    const same = (a, b) => !a.world && !b.world && moved(a).equals(moved(b));
    // the saber's two-handed grip brings both hands to the one hilt: the left forearm and hand against the right are not counted
    const twoHands = /^saber/.test(name) ? (a, b) => /^forearm_/.test(a.bone) && /^forearm_/.test(b.bone) && a.bone !== b.bone : () => false;
    // 1) off the body: keep the rest contacts that still hold in this pose, then look for islands
    const adj = pieces.map(() => []);
    for (const [a, b] of touch) {
      if (only && !want(a, b)) { adj[a].push(b); adj[b].push(a); continue; }   // (not changed: taken as holding)
      const pa = C(a), pb = C(b);
      if (same(pa, pb) || gapUnder(pa, moved(pa), pb, moved(pb), TOUCH * 2) || gapUnder(pb, moved(pb), pa, moved(pa), TOUCH * 2)) { adj[a].push(b); adj[b].push(a); }
    }
    const comp = new Array(n).fill(-1); let c = 0;
    for (let s = 0; s < n; s++) {
      if (comp[s] >= 0) continue;
      const st = [s]; comp[s] = c;
      while (st.length) { const u = st.pop(); for (const w of adj[u]) if (comp[w] < 0) { comp[w] = c; st.push(w); } }
      c++;
    }
    const sizes = new Array(c).fill(0); comp.forEach(k => sizes[k]++);
    const body = sizes.indexOf(Math.max(...sizes));
    const offK = pieces.map((pc, k) => k).filter(k => comp[k] !== body && !hidden(pieces[k]) && !isLight(pieces[k].part));
    const off = [...new Set(offK.map(k => pieceLabel(pieces[k])))];
    for (const k of offK) { const l = pieceLabel(pieces[k]); const o = offs.get(l) ?? offs.set(l, { src: pieces[k].part.src, label: l, poses: new Set() }).get(l); o.poses.add(name); }
    // 2) cutting in: pairs moving differently that intersect now but were apart at rest (parts marked 当たり判定なし, like power pipes, are skipped)
    const cut = new Set();
    const boxOf = pc => pc.geo.boundingBox.clone().applyMatrix4(moved(pc));
    const boxes = only ? new Array(n) : cur.map(boxOf), B = only ? k => (boxes[k] ??= boxOf(C(k))) : k => boxes[k];
    const cutAt = (a, b) => {
      const pa = C(a), pb = C(b);
      if (same(pa, pb) || hidden(pa) || hidden(pb) || twoHands(pa, pb) || atWaist(pa.bone, pb.bone) || pa.part.noHit || pb.part.noHit || restPair.has(a + ',' + b) || !B(a).intersectsBox(B(b))) return;
      const gb = into(pa, moved(pa), pb, moved(pb));
      if (!pa.bvh.intersectsGeometry(gb, I)) return;
      // grazing contact at a joint's rim is fine; only real cutting-in counts
      const ga = into(pb, moved(pb), pa, moved(pa));
      const deep = Math.max(depthIn(pa, gb), depthIn(pb, ga));
      if (deep > CUT_DEPTH * H / 3) {
        const key = `${pieceLabel(pa)} ↔ ${pieceLabel(pb)}`; cut.add(key); depths.set(key, Math.max(depths.get(key) || 0, deep * 18 / H));
        const rec = pairs.get(a + ',' + b) ?? pairs.set(a + ',' + b, { a: pa.part.src, b: pb.part.src, la: pieceLabel(pa), lb: pieceLabel(pb), ba: pa.bone, bb: pb.bone, depth: 0, poses: new Set() }).get(a + ',' + b);
        rec.poses.add(name);
        if (deep * 18 / H > rec.depth) {
          if (!gb.boundingBox) gb.computeBoundingBox();
          if (!ga.boundingBox) ga.computeBoundingBox();
          Object.assign(rec, { depth: deep * 18 / H, pushA: away(pa.geo.boundingBox, gb.boundingBox), pushB: away(pb.geo.boundingBox, ga.boundingBox), pose: name, frame });
        }
      }
    };
    if (only) for (const [a, b] of onlyPairs) cutAt(a, b);
    else for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) cutAt(a, b);
    const r = (report[name] ||= { off: new Set(), cut: new Set(), frames: [] });
    off.forEach(x => r.off.add(x)); cut.forEach(x => r.cut.add(x));
    if ((off.length || cut.size) && frame !== null) r.frames.push(frame);
  }
  for (const r of Object.values(report)) { r.off = [...r.off]; r.cut = [...r.cut]; }
  report.__depths = Object.fromEntries(depths);
  report.__pairs = [...pairs.values()].map(r => ({ ...r, poses: [...r.poses] }));
  report.__offs = [...offs.values()].map(r => ({ ...r, poses: [...r.poses] }));
  report.__restDeep = restDeep;
  report.__detached = detached;
  // each placed part's box at rest and the height (to keep a change in proportion: v2-autofix.js)
  const boxes = {};
  for (const pc of pieces) if (pc.part.src !== null) (boxes[pc.part.src] ??= new THREE.Box3()).union(pc.geo.boundingBox);
  report.__boxes = Object.fromEntries(Object.entries(boxes).map(([k, b]) => [k, [b.min.toArray(), b.max.toArray()]]));
  report.__H = H;
  report.__broken = broken;
  const skipped = Object.keys(MOVES).filter(k => !/^look_/.test(k) && !movePlayed(k, id));
  report.__skipped = skipped.length;
  report.__skippedKinds = [...new Set(skipped.map(k => (/^kneel_/.test(k) ? '迫撃のひざつき' : /^sit_/.test(k) ? '緊急帰投の片膝' : 'ほかの格闘')))].join('・');
  return report;
}

const toGame = (v, floor) => new THREE.Vector3(-v.x, v.y - floor, -v.z);   // turn 180° about Y, sole on y = 0

// ---- tracked XS: the tread belts
const TREAD_REPEAT = 0.9;   // game metres per tread plate (client/src/mech.ts); the game scrolls U by speed / this
// The frame the game's armour texture is thrown on a piece along (client/src/xsskin.ts), as a quaternion in the exported
// model's axes; null = the model's own axes. The texture goes on from three sides of the model, so on a piece that is
// built at a slant (a wing's beam, a rack) its lines ran across the piece's own edges (the user, 2026-10-12: 「ORBのラックの
// テクスチャが垂直水平だから結構変な感じ」). A piece that is clearly long or flat and lies more than 12° off the model's axes
// takes its own axes (the principal axes of its corners); every other piece keeps the model's, so the lines still run
// on from one piece to the next there.
function texFrame(geo) {
  const pos = geo.attributes.position, n = pos.count;
  if (n < 9) return null;
  const c = [0, 0, 0];
  for (let i = 0; i < n; i++) { c[0] += -pos.getX(i); c[1] += pos.getY(i); c[2] += -pos.getZ(i); }
  c[0] /= n; c[1] /= n; c[2] /= n;
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < n; i++) {
    const d = [-pos.getX(i) - c[0], pos.getY(i) - c[1], -pos.getZ(i) - c[2]];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) A[a][b] += d[a] * d[b] / n;
  }
  // Jacobi: A = V diag(w) V^T
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 12; sweep++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
    if (Math.abs(A[p][q]) < 1e-12) continue;
    const th = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]), cs = Math.cos(th), sn = Math.sin(th);
    for (let k = 0; k < 3; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = cs * akp - sn * akq; A[k][q] = sn * akp + cs * akq; }
    for (let k = 0; k < 3; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = cs * apk - sn * aqk; A[q][k] = sn * apk + cs * aqk; }
    for (let k = 0; k < 3; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = cs * vkp - sn * vkq; V[k][q] = sn * vkp + cs * vkq; }
  }
  const ev = [0, 1, 2].map(k => ({ w: A[k][k], v: new THREE.Vector3(V[0][k], V[1][k], V[2][k]).normalize() })).sort((a, b) => b.w - a.w);
  if (!(ev[2].w >= 0) || ev[0].w < 1e-10) return null;
  const long = ev[0].w > ev[1].w * 1.7, flat = ev[1].w > ev[2].w * 1.7;   // (clearly longer one way / clearly thinner one way)
  const sure = [...(long ? [ev[0].v] : []), ...(flat ? [ev[2].v] : [])];
  if (!sure.length) return null;
  const off = v => Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) < Math.cos(12 * Math.PI / 180);
  if (!sure.some(off)) return null;
  // the frame: the sure axes, the rest as near the model's own as they can be
  const AX = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
  const f = [sure[0].clone()];
  if (sure[1]) f.push(sure[1].clone().addScaledVector(f[0], -sure[1].dot(f[0])).normalize());
  else { const a = AX.map(x => x.clone().addScaledVector(f[0], -x.dot(f[0]))).sort((p, q) => q.length() - p.length())[0]; f.push(a.normalize()); }
  f.push(new THREE.Vector3().crossVectors(f[0], f[1]));
  // each to the model's axis it is nearest, turned to point along it
  const cols = [null, null, null], free = [0, 1, 2];
  for (const v of f) {
    const k = free.slice().sort((a, b) => Math.abs(v.getComponent(b)) - Math.abs(v.getComponent(a)))[0];
    free.splice(free.indexOf(k), 1); cols[k] = v.getComponent(k) < 0 ? v.clone().negate() : v.clone();
  }
  const m = new THREE.Matrix4().makeBasis(cols[0], cols[1], cols[2]);
  if (m.determinant() < 0) { const k = free.length ? free[0] : [0, 1, 2].sort((a, b) => Math.abs(cols[a].getComponent(a)) - Math.abs(cols[b].getComponent(b)))[0]; cols[k].negate(); m.makeBasis(cols[0], cols[1], cols[2]); }
  const q = new THREE.Quaternion().setFromRotationMatrix(m);
  return [q.x, q.y, q.z, q.w];
}

// one tread plate across the texture's width (U = along the belt), shaded from the belt part's colour
function treadTexture(hex) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 32;
  const g = c.getContext('2d'), base = new THREE.Color(hex);
  const shade = k => '#' + base.clone().multiplyScalar(k).getHexString();
  g.fillStyle = shade(0.45); g.fillRect(0, 0, 64, 32);
  g.fillStyle = shade(1); g.fillRect(4, 2, 44, 28);          // plate
  g.fillStyle = shade(1.35); g.fillRect(10, 2, 14, 28);      // cleat across the belt
  g.fillStyle = shade(0.6); g.fillRect(28, 13, 12, 6);       // guide lug
  g.fillStyle = shade(1.6); g.fillRect(50, 4, 8, 3); g.fillRect(50, 25, 8, 3);   // pins
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// Belt pieces of one side as game-space triangles with U running round the belt: seen from the side (z, y), the
// outline is walked like the game's own belts — the top run front (-z) to back, down the rear, the bottom back to
// front — and the perimeter holds a whole number of plates so the seam doesn't show.
function beltGeometry(list, floor, H) {
  const P = [], N = [];
  for (const pc of list) {
    const pos = pc.geo.attributes.position, nor = pc.geo.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      P.push(-pos.getX(i), pos.getY(i) - floor, -pos.getZ(i));
      N.push(nor ? -nor.getX(i) : 0, nor ? nor.getY(i) : 1, nor ? -nor.getZ(i) : 0);
    }
  }
  const pts = [];
  for (let i = 0; i < P.length; i += 3) pts.push([P[i + 2], P[i + 1]]);
  // convex hull (monotone chain, counter-clockwise), then reversed: clockwise in (z, y) = the top run toward +z
  const sorted = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = list => { const h = []; for (const p of list) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  const hull = [...half(sorted), ...half([...sorted].reverse())].reverse();
  // start at the front end of the top run
  const top = Math.max(...hull.map(p => p[1]));
  let start = hull.findIndex(p => p[1] > top - 1e-3 * H);
  hull.forEach((p, i) => { if (p[1] > top - 1e-3 * H && p[0] < hull[start][0]) start = i; });
  const ring = [...hull.slice(start), ...hull.slice(0, start)];
  const acc = [0];
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; acc.push(acc[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const perim = acc[ring.length] || 1;
  const plates = Math.max(1, Math.round(perim * 18 / H / TREAD_REPEAT));
  const along = (z, y) => {   // arc length of the nearest outline point
    let best = Infinity, s = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], dz = b[0] - a[0], dy = b[1] - a[1], l2 = dz * dz + dy * dy || 1;
      const t = Math.min(1, Math.max(0, ((z - a[0]) * dz + (y - a[1]) * dy) / l2));
      const d = Math.hypot(a[0] + dz * t - z, a[1] + dy * t - y);
      if (d < best) { best = d; s = acc[i] + t * Math.sqrt(l2); }
    }
    return s;
  };
  let x0 = Infinity, x1 = -Infinity;
  for (let i = 0; i < P.length; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); }
  const UV = [];
  for (let i = 0; i < P.length; i += 3) UV.push(along(P[i + 2], P[i + 1]) / perim * plates, (P[i] - x0) / (x1 - x0 || 1));
  // the belt's flat sides (facing ±x) take one plain colour (the texture's dark edge); a triangle across the seam
  // gets its low end moved up a turn
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let t = 0; t < UV.length; t += 6) {
    const k = t / 2 * 3;
    e1.set(P[k + 3] - P[k], P[k + 4] - P[k + 1], P[k + 5] - P[k + 2]);
    e2.set(P[k + 6] - P[k], P[k + 7] - P[k + 1], P[k + 8] - P[k + 2]);
    if (Math.abs(e1.cross(e2).normalize().x) > 0.7) { UV.fill(0, t, t + 6); continue; }
    const us = [UV[t], UV[t + 2], UV[t + 4]];
    if (Math.max(...us) - Math.min(...us) > plates / 2) for (let k = 0; k < 3; k++) if (us[k] < plates / 2) UV[t + k * 2] += plates;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  return g;
}

// opt.frame：関節の位置と全体の箱（前の書き出しの frame）をそのまま使う。パージで外れた姿を、付けた姿と同じ骨・床・高さで作るため
// （外れる部品が足先・頭の上の物でも、残る部品の頂点が付けた姿と同じ所に来る。ゲームの client/src/plateshed.ts は 2 つの模型の三角形の位置の差で装甲を数える）。
// opt.height：模型の高さ（xs 節の height）を必ず書く（付けた姿と外れた姿で、ゲームが同じ倍率で描くように。client/src/models.ts）
// opt.body：パージで外れる部品を除いた体の frame。外れる部品が足より下まで垂れても（アルトゴッジョの前腕のハンドミサイルユニット）床と関節は体の物にする
// （付けた姿の箱の底を床にすると、高さ（xs 節の height）が伸び、ゲームでは機体が小さく描かれた：2026-11-17、0.512 下の床で 0.81 倍）。上は付けた姿のまま
function buildGameModel(opt = {}) {
  const lods = [0, 1, 2].map(lodPieces);
  let frame = opt.frame ?? jointPositions(lods[0]);
  if (!opt.frame && opt.body) {
    const whole = frame.whole.clone(); whole.userData = { ...frame.whole.userData };
    whole.min.y = opt.body.whole.min.y;
    frame = { ...frame, at: opt.body.at, whole, sole: true };
  }
  const { at, whole } = frame;
  const floor = whole.min.y, H = whole.max.y - whole.min.y;
  const tracked = isTracked();
  const root = new THREE.Group(); root.name = 'xs';
  if (opt.height || opt.frame || whole.userData.top > whole.max.y + 1e-6) root.userData.height = Math.round(H * 1e4) / 1e4;   // wings above the head: the body's height
  if (frame.sole) root.userData.sole = 0;
  if (unitDrive) root.userData.drive = { ...unitDrive };   // (形態ごとの足関節 { [形態]: 'legs' }：Ver2 の adj.drive、issue 1721。ゲームが形態ごとに読む)
  if (typeof opt.formKind === 'string') root.userData.formKind = opt.formKind;   // (形態 2's kind: 'fly' | 'flyUp' | 'run' — Ver2's adj.formKind, v2-forms.js FORM_KIND, issue 1036; the game reads it: 'flyUp' flies untilted, client/src/models.ts XsInstance.formKind, issue 1201)
  if (typeof opt.axisGlow === 'string' && /^#[0-9a-f]{6}$/i.test(opt.axisGlow)) root.userData.axisGlow = opt.axisGlow.toLowerCase();   // (AXIS 発動中の発光の色 — Ver2's paint.axisGlow, issue 1533; the game reads it: client/src/models.ts XsInstance.axisGlow, axisfx.ts)
  if (Array.isArray(opt.formWhen)) root.userData.formWhen = opt.formWhen.slice();   // (形態 2's model: when the game wears it — Ver2's adj.formWhen, v2-forms.js FORM_WHEN; client/src/models.ts reads it)   // (opt.body: the soles are y = 0 though parts hang lower; the game stands the model there, client/src/models.ts fromGltf)
  // skeleton: a tracked XS has no leg bones; the cannon mount only when barrels ride on it
  // (a bone with no place (at) is not made: only shapes cut away to nothing ride on it, issue 1990)
  const gameBones = GAME_BONES.filter(([n]) => at[n] && !(tracked && /^(leg|shin|foot)_/.test(n)) && (!OPTIONAL_BONES.has(n) || lods[0].some(pc => pc.bone === n || (n === 'cannon' && (pc.bone === 'cannon_l' || pc.bone === 'cannon_r')) || pc.part.rig?.[n] || ((pc.part.blend || pc.part.bendJoint) && blendOfPiece(pc)?.to === n))));
  const bones = {};
  for (const [name, parent] of gameBones) {
    const b = new THREE.Bone(); b.name = name;
    const w = toGame(at[name], floor);
    if (parent) { b.position.copy(w.sub(toGame(at[parent], floor))); bones[parent].add(b); } else { b.position.copy(w); root.add(b); }
    bones[name] = b;
  }
  const attach = attachPoints(lods[0]);
  for (const [name, a] of Object.entries(attach)) if (a && bones[a.bone]) {
    const n = new THREE.Bone(); n.name = name;
    n.position.copy(toGame(a.pos, floor).sub(toGame(at[a.bone], floor)));
    if (a.order != null) n.userData.order = a.order;   // （武器の口の撃つ順番、mouthOrder）
    bones[a.bone].add(n);
  }
  // 手首 (骨の原点, WonD さん 2026-12-05): only on a side whose wrist was moved, a node wrist_<s> under the forearm where the game's wrist bone
  // turns (client/src/wristbone.ts addWristBones takes it over the one it finds itself). Where it would find it (wristAt) plus the shift; the
  // grip (hand_r) and the parts stay. A unit not moved is written as before
  for (const s of ['l', 'r']) {
    const d = pivotOff['wrist_' + s], fore = 'forearm_' + s;
    if (!d || !bones[fore]) continue;
    const w = wristAt(lods[0], s, at[fore], attach.hand_r?.pos);
    if (!w) continue;
    const n = new THREE.Bone(); n.name = 'wrist_' + s;
    n.position.copy(toGame(w.add(new THREE.Vector3(d[0], d[1], d[2])), floor).sub(toGame(at[fore], floor)));
    bones[fore].add(n);
  }
  // nozzles: a bone at each one's mouth, its -Y the way it blows, its radius in its extras (client/src/models.ts puts a
  // flame on each)
  // (extras key：形態 1 と形態 2 の模型（v2.js exportGame0 の opt.form）で同じ噴射口と分かる印。置いた噴射口は items の番号、部品の名前で見つけた物は
  // 名前とその名前の何番目か。off：その形態では炎を出さない。w：頂点の印 formw と同じ「ゲームで形態 2 になる時」の決まり（0 は機体の決まり）。
  // ゲームは形態 2 の間、形態 2 の模型の同じ key の骨の所・向きへ炎を動かす：client/src/models.ts jetMorphOf、issue 1463)
  const jetList = nozzlesOf(lods[0]).filter(z => bones[z.bone]), seen = new Map();
  jetList.forEach((z, i) => {
    const n = new THREE.Bone(); n.name = 'jet_' + i;
    n.position.copy(toGame(z.pos, floor).sub(toGame(at[z.bone], floor)));
    n.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-z.dir.x, z.dir.y, -z.dir.z));
    n.userData.r = Math.round(z.r * 1e4) / 1e4;
    let key = z.key;
    if (!key) { const b = 'n' + (z.name ?? ''), c = seen.get(b) ?? 0; seen.set(b, c + 1); key = b + '#' + c; }
    n.userData.key = key;
    if (z.off) n.userData.off = 1;
    if (z.w) n.userData.w = z.w;
    bones[z.bone].add(n);
  });
  // smoke / spark points (Ver2's 煙・火花の点, issue 1024): a bone at each, its -Y the way the smoke or sparks go out (as a nozzle's),
  // what it gives off in its extras: k kind, w when, n a second, s size (client/src/models.ts reads them on an own skin only)
  const fxList = fxPointsOf().filter(z => bones[z.bone]).slice(0, FX_MAX);
  fxList.forEach((z, i) => {
    const n = new THREE.Bone(); n.name = 'fx_' + i;
    n.position.copy(toGame(z.pos, floor).sub(toGame(at[z.bone], floor)));
    n.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-z.dir.x, z.dir.y, -z.dir.z));
    Object.assign(n.userData, z.fx);
    bones[z.bone].add(n);
  });
  // 武器を掛ける点 (Ver2, issue 1318): a bone stow_gun / stow_melee at each, turned as a weapon in the hand is laid out (its grip
  // at its origin, its length along -Z, its top along +Y): here its -Z the weapon's tip way, its +Y its top; the point is the weapon's
  // middle (client/src/models.ts setupStow hangs the weapon not in the hand there)
  const stowList = stowPointsOf().filter(z => bones[z.bone]);
  for (const z of stowList) {
    const n = new THREE.Bone(); n.name = z.name;
    if (z.kinds) n.userData.stowKinds = z.kinds;   // (issue 1545: the families of gun hung there; none: any)
    n.position.copy(toGame(z.pos, floor).sub(toGame(at[z.bone], floor)));
    const back = new THREE.Vector3(z.dir.x, -z.dir.y, z.dir.z).normalize();   // (+Z: the weapon's tail way in the game's frame (x, z turned over))
    const up = new THREE.Vector3(-z.up.x, z.up.y, -z.up.z); up.addScaledVector(back, -up.dot(back)).normalize();
    n.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, back), up, back));
    bones[z.bone].add(n);
  }
  // ankles: how far they can turn goes into the model (the foot bones' extras; client/src/models.ts reads it)
  const ankle = bones.foot_l || bones.foot_r ? safeAnkle(lods[0], at, H) : null;
  ankleNow = ankle;
  if (ankle) for (const n of ['foot_l', 'foot_r']) if (bones[n]) bones[n].userData.ankle = ankle;
  // double joints: how far the lower axis bends before the link turns (the link bones' extras; client/src/doublejoint.ts reads it)
  for (const [link, first] of [['elbow', ELBOW_AXES[2]], ['knee', KNEE_AXES[2]]]) for (const s of ['l', 'r']) if (bones[`${link}_${s}`]) bones[`${link}_${s}`].userData.first = Math.round(first * 1e4) / 1e4;
  // orbs (ORB, the body generator's): each orb's parts ride on a bone of its own, orb_<n> (a child of the torso, at the orb's
  // dock, turned so that its -Y runs along the barrel and its +Z is the dock's face), so the game can hide one orb (scale
  // 0) and send its own flying one out; orb_dock_<n> is the same place as a plain node, which the game does not scale.
  // The bones' extras: size ('s' | 'm' | 'l') and len (the barrel's length in the editor's units)
  const orbNames = [];
  {
    const seen = new Map();
    for (const pc of lods[0]) if (pc.part.orb && !seen.has(pc.orb)) seen.set(pc.orb, pc.part);
    const flipQ = new THREE.Quaternion(0, 1, 0, 0);
    for (const [name, p] of [...seen].sort((a, b) => a[1].orb.i - b[1].orb.i)) {
      p.proxy.updateMatrixWorld();
      const w = toGame(new THREE.Vector3(...p.orb.dock).applyMatrix4(p.proxy.matrixWorld), floor).sub(toGame(at.torso, floor));
      const q = flipQ.clone().multiply(p.proxy.getWorldQuaternion(new THREE.Quaternion())).multiply(flipQ.clone().invert());
      for (const nm of [name, name.replace('orb_', 'orb_dock_')]) {
        const b = new THREE.Bone(); b.name = nm; b.position.copy(w); b.quaternion.copy(q);
        b.userData = { size: p.orb.size, len: p.orb.len };
        bones.torso.add(b);
        if (nm === name) { bones[name] = b; orbNames.push(name); }
      }
    }
  }
  // orb_rack: at the torso bone, nothing turned (the game only scales it to 0)
  if (lods[0].some(pc => pc.orb === 'orb_rack')) { const b = new THREE.Bone(); b.name = 'orb_rack'; bones.torso.add(b); bones.orb_rack = b; orbNames.push('orb_rack'); }
  root.updateMatrixWorld(true);
  const boneNames = [...gameBones.map(([n]) => n), ...orbNames];
  const boneList = boneNames.map(n => bones[n]);
  const skeleton = new THREE.Skeleton(boneList);
  const boneIndex = Object.fromEntries(boneNames.map((n, i) => [n, i]));
  const report = { tris: [], calls: [], materials: [], bones: boneNames, tracked, belts: [], ankle, floor };   // （floor：足の裏の高さ（エディタの座標）。デカールを焼く時にゲームの座標へ直す：v2-decalglb.js）

  lods.forEach((pieces, level) => {
    // LOD0 of a tracked XS: the belts are their own meshes (track_l / track_r) so the game can scroll their texture
    const beltSides = { l: [], r: [] };
    if (level === 0 && beltsScroll()) {
      pieces = pieces.filter(pc => {
        if (!isBelt(pc.part)) return true;
        const b = pc.geo.boundingBox;
        beltSides[(b.min.x + b.max.x) / 2 >= 0 ? 'l' : 'r'].push(pc);   // editor +X is the XS's left
        return false;
      });
    }
    let tris = 0, beltCalls = 0;
    for (const [s, list] of Object.entries(beltSides)) {
      if (!list.length) continue;
      const g = beltGeometry(list, floor, H);
      const n = g.attributes.position.count;
      // (each part's vertices on its own bone: the track's, issue 1721; the hips before. beltGeometry keeps the parts' vertices in order)
      const skin = new Array(n * 4).fill(0);
      let v0 = 0;
      for (const pc of list) { const bi = boneIndex[pc.bone] ?? boneIndex.hips, cnt = pc.geo.attributes.position.count; for (let v = v0; v < v0 + cnt; v++) skin[v * 4] = bi; v0 += cnt; }
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skin, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Array(n).fill(0).flatMap(() => [1, 0, 0, 0]), 4));
      const p0 = list[0].part;
      const mat = new THREE.MeshStandardMaterial({ name: 'track_' + s, map: treadTexture(p0.color), metalness: p0.metal, roughness: p0.rough });
      const mesh = new THREE.SkinnedMesh(g, mat);
      mesh.name = 'track_' + s;
      mesh.userData.xsParts = []; let first = 0;
      for (const pc of list) { const t = pc.geo.attributes.position.count / 3; mesh.userData.xsParts.push([pieceLabel(pc), pc.bone, first, t, 0]); first += t; }
      root.add(mesh);
      mesh.bind(skeleton, new THREE.Matrix4());
      tris += n / 3; beltCalls++;
      report.materials.push(mesh.name); report.belts.push(mesh.name);
    }
    // group by material class; glow keeps its own colour per material (emissive can't take vertex colours)
    let groups = new Map();
    for (const pc of pieces) {
      let cls = isBazooka(pc.part) ? 'bazooka' : isGun(pc.part) ? 'gun' : materialClass(pc.part);
      if (cls.startsWith('skin') && !pc.geo.attributes.uv) cls = 'body';
      const a = alphaKey(pc.part), fa = formAlphaKey(pc.part), key = (cls === 'glow' && level === 0 ? 'glow:' + pc.part.color : cls) + (a ? '|a' + a : '') + (fa ? '|f' + fa : '') + (level === 0 && !cls.startsWith('skin') ? finKey(pc.part) : '');   // (塗りの質感は近くの形だけ分ける。遠くの形は平均の 1 つ、issue #2134)  (see-through parts: a material of their own per opacity, and per opacity in the other forms)
      (groups.get(key) || groups.set(key, []).get(key)).push(pc);
    }
    // stay within the draw-call budget (the belts come on top: a tracked XS may use 5 + 2, gltfrig.ts drawLimit):
    // fold extra glow colours into one, then metal into body
    const budget = GAME_LIMITS.drawCalls;
    if (level === 0 && plainSize(groups) > budget) {
      const glowKeys = [...groups.keys()].filter(k => k.startsWith('glow:') && !k.includes('|a') && !k.includes('|f'));
      const keep = glowKeys.shift();
      for (const k of glowKeys) { groups.get(keep).push(...groups.get(k)); groups.delete(k); }
    }
    if (level === 0 && plainSize(groups) > budget && groups.has('metal')) {
      (groups.get('body') || groups.set('body', []).get('body')).push(...groups.get('metal'));
      groups.delete('metal');
    }
    if (level === 0) { groups = fitFinish(groups, budget + FIN_EXTRA); if ([...groups.values()].some(l => l.some(pc => pc.part.fin))) report.maxCalls = budget + FIN_EXTRA; }
    for (const [key, list] of groups) {
      const cls = key.split(/[:|]/)[0], { alpha, form: formAlpha, sfx } = alphaOfKey(key);
      const P = [], N = [], C = [], SI = [], SW = [], UV = [], Q = [], R = [], FW = [];   // R：ロマン砲変形の印（unitparts.js p.roman：スロット × 2 + 出るなら 1、0 は印なし）
      const skinTex = cls === 'skin' ? MESHES.get(list[0].part.mesh)?.tex : null;
      let metal = 0, rough = 0, n = 0;
      const partRanges = [];   // LOD0: which triangles belong to which part, for checks outside the editor (tools/jointcheck.ts)
      for (const pc of list) {
        if (level === 0) partRanges.push([pieceLabel(pc), pc.bone, P.length / 9, pc.geo.attributes.position.count / 3, (isHeld(pc.part) ? 1 : 0) | (pc.part.noHit ? 2 : 0) | (isLight(pc.part) ? 4 : 0)]);
        const pos = pc.geo.attributes.position, nor = pc.geo.attributes.normal;
        const col = cls === 'skin' ? new THREE.Color(0xffffff) : new THREE.Color(pc.part.color), bi = boneIndex[pc.orb] ?? boneIndex[pc.bone] ?? boneIndex[GAME_BONES.find(([b]) => b === pc.bone)?.[1]] ?? boneIndex.hips;   // （骨を作らなかった時は親の骨、issue 1990）
        const uv = cls === 'skin' ? pc.geo.attributes.uv : null;
        const si = pc.part.rig ? pc.geo.attributes.skinIndex : null, sw = si ? pc.geo.attributes.skinWeight : null;
        // (首の組は近くの形だけ曲げる：中・遠くの形で胴のブロックの上の端が頭の骨に付くと、ゲームが「頭はある」と数え、落ちた頭を戻さない（client/src/farhead.ts hasHead）、issue 2277)
        const neckFar = level > 0 && !pc.part.blend && pc.part.bendJoint && (pc.bone === 'head' || pc.part.bendJoint.to === 'head');
        const bl = !si && pc.orb == null && !neckFar ? blendOfPiece(pc, at) : null, bt = bl?.A ? boneIndex[bl.to] : undefined, bw = bt !== undefined ? blendWeights(pc, bl) : null;   // a part bending over a joint
        const map = si ? IMPORT_BONES.map(n => boneIndex[n] ?? (n.startsWith('foot_') ? boneIndex['shin_' + n.slice(-1)] : undefined) ?? boneIndex.torso) : null;   // (an ankle not exported: the shin)
        const tq = (cls === 'body' || cls === 'team' || cls === 'metal') && !si ? texFrame(pc.geo) ?? [0, 0, 0, 1] : [0, 0, 0, 1];
        const rc = pc.part.roman | 0, fw = pc.part.formw | 0;
        for (let i = 0; i < pos.count; i++) {
          Q.push(tq[0], tq[1], tq[2], tq[3]); R.push(rc); FW.push(fw);
          if (uv) UV.push(uv.getX(i), uv.getY(i));
          P.push(-pos.getX(i), pos.getY(i) - floor, -pos.getZ(i));
          if (nor) N.push(-nor.getX(i), nor.getY(i), -nor.getZ(i));
          C.push(col.r, col.g, col.b);
          if (si) for (let k = 0; k < 4; k++) { SI.push(map[si.getComponent(i, k)]); SW.push(sw.getComponent(i, k)); }
          else if (bw) { SI.push(bi, bt, 0, 0); SW.push(1 - bw[i], bw[i], 0, 0); }
          else { SI.push(bi, 0, 0, 0); SW.push(1, 0, 0, 0); }
        }
        metal += pc.part.metal * pos.count; rough += pc.part.rough * pos.count; n += pos.count;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      if (N.length === P.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); else g.computeVertexNormals();
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      if (UV.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
      if (Q.some((v, i) => v !== (i % 4 === 3 ? 1 : 0))) g.setAttribute('skinq', new THREE.Float32BufferAttribute(Q, 4));   // (glTF: _SKINQ, read back as _skinq; only when a piece has a frame of its own)
      // (ロマン砲変形、issue #795：glTF の _ROMAN、ゲームは _roman で読む。印のある部品がある物だけ。client/src/roman.ts が撃ち切った武器のスロットで三角形を隠す・出す)
      if (lods[0].some(pc => pc.part.roman)) g.setAttribute('roman', new THREE.Float32BufferAttribute(R, 1));
      // (部品・ブロックごとの「ゲームで形態 2 になる時」、issue 1377：glTF の _FORMW、ゲームは _formw で読む。決まりのある部品がある物だけ（無い機体の書き出しは前と同じ）)
      if (lods[0].some(pc => pc.part.formw)) g.setAttribute('formw', new THREE.Float32BufferAttribute(FW, 1));
      // share identical corners: same look, far smaller file（opt.noMerge：まとめない。形態 2 も書き出す時、形どうしをそろえて後でまとめる：xs-editor/v2-weld.js、issue 1360）
      const merged = opt.noMerge ? g : mergeVertices(g, 1e-5);
      const glowColor = cls === 'glow' ? new THREE.Color(list[0].part.color) : null;
      const mat = new THREE.MeshStandardMaterial({
        name: (cls === 'team' ? 'team_color' : cls === 'glow' ? `glow_${[...groups.keys()].indexOf(key)}` : cls) + sfx + finSfx(key),
        vertexColors: !skinTex, map: skinTex ?? null, metalness: n ? metal / n : 0.3, roughness: n ? rough / n : 0.5,
        emissive: glowColor || 0x000000, emissiveIntensity: glowColor ? 1 : 0,
        ...(alpha != null ? { transparent: true, opacity: alpha, depthWrite: false } : {}),   // (glTF: alphaMode BLEND; the game's loader makes it see-through)
      });
      if (formAlpha) mat.userData.formAlpha = formAlpha;   // (glTF extras: the opacity in each other form, issue #863; the game reads form 2's for AXIS)
      const mesh = new THREE.SkinnedMesh(merged, mat);
      mesh.name = `xs_${mat.name}${level ? '_lod' + level : ''}`;
      if (level === 0) mesh.userData.xsParts = partRanges;   // glTF extras: [label, bone, first triangle, triangles, flags: 1 hand weapon, 2 takes no hits, 4 a light]
      if (cls === 'gun' || cls === 'bazooka') {   // gun / bazooka nodes the game shows and hides
        let held = root.getObjectByName(cls);
        if (!held) { held = new THREE.Group(); held.name = cls; root.add(held); }
        held.add(mesh);
      } else root.add(mesh);
      mesh.bind(skeleton, new THREE.Matrix4());
      tris += P.length / 9;
      if (level === 0) report.materials.push(mat.name);
    }
    report.tris[level] = Math.round(tris);
    report.calls[level] = groups.size + beltCalls;
  });
  // the shield's look (Ver2: parts on the bone 盾): the node `shield`, plain meshes (no bones) in the game's frame, its middle at the
  // node's origin. The game takes it off the model and holds it where its own shield would be, as tall as that XS's shield
  // (client/src/models.ts ownShield; the hits and the shield's strength are the XS's, not these). Cutters within one of its
  // Ver2 parts are already cut (precut); nothing else cuts them, and they cut nothing
  const shieldParts = parts.filter(p => p.shield && p.op === 'add' && p.kind !== 'mesh');
  if (shieldParts.length) {
    const byCls = new Map(), box = new THREE.Box3();
    for (const p of shieldParts) for (const g of worldGeometries(p)) {
      const geo = g.index ? g.toNonIndexed() : g, pos = geo.attributes.position, nor = geo.attributes.normal;
      const a = alphaKey(p), cls = (isGlow(p) ? 'glow:' + p.color : p.team ? 'team' : 'body') + (a ? '|a' + a : '') + finKey(p);
      if (!byCls.has(cls)) byCls.set(cls, { P: [], N: [], C: [], metal: 0, rough: 0, n: 0 });
      const o = byCls.get(cls), col = new THREE.Color(p.color);
      for (let i = 0; i < pos.count; i++) {
        const v = toGame(new THREE.Vector3().fromBufferAttribute(pos, i), floor);
        o.P.push(v.x, v.y, v.z); box.expandByPoint(v);
        if (nor) o.N.push(-nor.getX(i), nor.getY(i), -nor.getZ(i));
        o.C.push(col.r, col.g, col.b);
      }
      o.metal += p.metal * pos.count; o.rough += p.rough * pos.count; o.n += pos.count;
    }
    const c = box.getCenter(new THREE.Vector3()), node = new THREE.Group();
    node.name = 'shield'; node.position.copy(c);
    let tris = 0;
    for (const [key, o] of byCls) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(o.P, 3));
      if (o.N.length === o.P.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(o.N, 3)); else g.computeVertexNormals();
      g.setAttribute('color', new THREE.Float32BufferAttribute(o.C, 3));
      g.translate(-c.x, -c.y, -c.z);
      const k0 = key.split('|')[0], a = /\|a(\d+)/.exec(key)?.[1], alpha = a ? +a / 100 : null, sfx = (alpha != null ? `_a${a}` : '') + finSfx(key);
      const glow = k0.startsWith('glow') ? new THREE.Color(k0.slice(5)) : null;
      const mat = new THREE.MeshStandardMaterial({ name: (glow ? 'shield_glow' : k0 === 'team' ? 'team_shield' : 'body_shield') + sfx, vertexColors: !glow, color: glow ?? 0xffffff,
        metalness: o.metal / o.n, roughness: o.rough / o.n, emissive: glow ?? 0x000000, emissiveIntensity: glow ? 1 : 0,
        ...(alpha != null ? { transparent: true, opacity: alpha, depthWrite: false } : {}) });
      const mesh = new THREE.Mesh(mergeVertices(g, 1e-5), mat);
      mesh.name = 'shield_' + (glow ? 'glow' : k0) + sfx;
      node.add(mesh);
      tris += o.P.length / 9;
    }
    root.add(node);
    report.shield = { tris: Math.round(tris), height: box.max.y - box.min.y };
  }
  report.jets = jetList.length; report.ownJets = jetList.some(z => z.own); report.fx = fxList.length; report.stow = stowList.map(z => z.name.slice(5));
  report.attach = Object.keys(attach).filter(k => attach[k]);
  report.height = whole.max.y - whole.min.y;
  return { root, report, frame };
}

// ---------- 乗り物（艦）: built from the same parts, without bones or joints ----------
// Their size and the places the game fixes (the deck the XS stand on, the four gun seats) come from the game — shared/data.ts
// TACTICS, server/battle/ships.ts seatAt. 1 unit = 6 m, as for the XS.
export const VEHICLES = {
  battleship: { name: '戦艦', len: 340, width: 84, deckY: 20 },
  assault: { name: '強襲艦', len: 120, width: 30, deckY: 10 },
};
export const UNIT_M = 6;
export const isVehicle = r => !!VEHICLES[r];
/** A gun seat of a ship, in the game's frame [across (right +), up, along (forward +)] (server seatAt). */
export const shipSeat = (v, i) => i < 2 ? [(i ? 1 : -1) * (v.width / 2 + 3), -2, 0.12 * v.len] : [(i === 2 ? -1 : 1) * v.width * 0.22, -(v.deckY + 5), (i === 2 ? 0.28 : -0.22) * v.len];
/** Game frame (m) to editor space: the vehicle faces +Z here, -Z in the game; its right is -X here (export flips x, z). */
export const gameToEditor = ([a, up, l]) => new THREE.Vector3(-a / UNIT_M, up / UNIT_M, l / UNIT_M);
/**
 * A vehicle for the game: one static model (no bones), in metres, facing -Z, its origin the hull's centre as the game
 * places it; one mesh per material class (as the XS: body / metal / team_color / glow_N). A part named 艦橋 marks
 * the captain's view (a 'bridge' node on its front top). Goes to public/models/ship_<a|b>_<kind>.glb.
 */
function buildVehicle(kind) {
  const v = VEHICLES[kind];
  const pieces = lodPieces(0);
  const root = new THREE.Group(); root.name = 'ship';
  const groups = new Map();
  for (const pc of pieces) {
    const cls = materialClass(pc.part), key = (cls === 'glow' ? 'glow:' + pc.part.color : cls) + finKey(pc.part);
    (groups.get(key) || groups.set(key, []).get(key)).push(pc);
  }
  let tris = 0, gi = 0;
  const mats = [], box = new THREE.Box3();
  for (const [key, list] of groups) {
    const cls = key.split(/[:|]/)[0];
    const P = [], N = [], C = [];
    let metal = 0, rough = 0, n = 0;
    for (const pc of list) {
      const pos = pc.geo.attributes.position, nor = pc.geo.attributes.normal, col = new THREE.Color(pc.part.color);
      for (let i = 0; i < pos.count; i++) {
        const x = -pos.getX(i) * UNIT_M, y = pos.getY(i) * UNIT_M, z = -pos.getZ(i) * UNIT_M;
        P.push(x, y, z); box.expandByPoint(new THREE.Vector3(x, y, z));
        if (nor) N.push(-nor.getX(i), nor.getY(i), -nor.getZ(i));
        C.push(col.r, col.g, col.b);
      }
      metal += pc.part.metal * pos.count; rough += pc.part.rough * pos.count; n += pos.count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    if (N.length === P.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); else g.computeVertexNormals();
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    const glowColor = cls === 'glow' ? new THREE.Color(list[0].part.color) : null;
    const mat = new THREE.MeshStandardMaterial({
      name: (cls === 'team' ? 'team_color' : cls === 'glow' ? `glow_${gi++}` : cls) + finSfx(key), vertexColors: true,
      metalness: n ? metal / n : 0.3, roughness: n ? rough / n : 0.5, emissive: glowColor || 0x000000, emissiveIntensity: glowColor ? 1 : 0,
    });
    const mesh = new THREE.Mesh(mergeVertices(g, 1e-5), mat);
    mesh.name = `ship_${mat.name}`;
    root.add(mesh);
    tris += P.length / 9; mats.push(mat.name);
  }
  // the captain's view: over the front of the part named 艦橋
  const br = parts.find(p => p.op === 'add' && !p.blockout && /艦橋|ブリッジ/.test(p.name));
  if (br) {
    const bb = new THREE.Box3();
    for (const g of worldGeometries(br)) { g.computeBoundingBox(); bb.union(g.boundingBox); }
    const node = new THREE.Object3D(); node.name = 'bridge';
    node.position.set(-(bb.min.x + bb.max.x) / 2 * UNIT_M, bb.max.y * UNIT_M + 2, -bb.max.z * UNIT_M - 2);
    root.add(node);
  }
  const size = box.getSize(new THREE.Vector3());
  return { root, report: { kind, name: v.name, len: size.z, width: size.x, height: size.y, wantLen: v.len, wantWidth: v.width, tris: Math.round(tris), calls: groups.size, materials: mats, bridge: !!br } };
}

// ---------- a hand weapon as a model of its own (docs/model-delivery-design.md) ----------
// The loaded parts are one weapon, drawn in the hand of an arm hanging down (it points down, -y). `hand`: the middle of
// that hand (editor space). The model: no bones, metres, the grip at the origin, its length along -Z (away from the
// hand) and the unit's front along +Y: the frame the game's melee props are made in. Nodes: `muzzle` (a part named
// マズル / 銃口), `blade_base` (the grip) and `blade_tip` (the far end).
// opt.points: the points placed in the editor's weapon bench (xs-editor/v2-weapon.js), in the same space as `hand`:
//   { muzzle?, muzzles?, tip?, base? } — each [x, y, z]; one not placed is found as before (by the parts' names). muzzles: the 2nd muzzle and
//   on, in the order they fire: the nodes `muzzle_m2`, `muzzle_m3` … (形態 2: `muzzle_2_m2` …); the game draws each shot from the next one (issue 2304)
// opt.form2: a weapon that changes shape (its 形態 2, a transforming weapon such as the twin spear): { parts, hand?, points? } — the
//   parts of 形態 2 (v2-forms.js bakeForm with shrinkHidden: the same pieces in the same order, so the same triangles). Its shape goes
//   into the model as one morph target on each mesh (the game moves the weapon from 0 to 1 when its mode changes), and its points as
//   the nodes `muzzle_2`, `blade_tip_2`, `blade_base_2` and `grip_2` (where the hand holds it in 形態 2, in the model's frame).
//   A mesh whose 形態 2 does not have the same vertices gets no morph (report.form2.ok false, report.form2.why).
// opt.scale: [across, up, along] — the model drawn that much smaller or bigger round the grip, each way on its own (a tester's
//   weapon whose size did not fit: tools/exportweapon.ts reads it from the sample's `scale`, e.g. w_a_bullpup_gun).
function weaponGroups(h) {
  const pieces = lodPieces(0), groups = new Map();
  for (const pc of pieces) {
    const cls = materialClass(pc.part), key = (cls === 'glow' ? 'glow:' + pc.part.color + ':' + (pc.part.opacity ?? 1) : cls) + finKey(pc.part);
    (groups.get(key) || groups.set(key, []).get(key)).push(pc);
  }
  const at = (x, y, z) => [-(x - h[0]) * UNIT_M, (z - h[2]) * UNIT_M, (y - h[1]) * UNIT_M];
  const out = new Map();
  for (const [key, list] of groups) {
    const P = [], N = [], C = [];
    let metal = 0, rough = 0, n = 0;
    for (const pc of list) {
      const pos = pc.geo.attributes.position, nor = pc.geo.attributes.normal, col = new THREE.Color(pc.part.color);
      for (let i = 0; i < pos.count; i++) {
        P.push(...at(pos.getX(i), pos.getY(i), pos.getZ(i)));
        if (nor) N.push(-nor.getX(i), nor.getZ(i), nor.getY(i));
        C.push(col.r, col.g, col.b);
      }
      metal += pc.part.metal * pos.count; rough += pc.part.rough * pos.count; n += pos.count;
    }
    out.set(key, { list, P, N: N.length === P.length ? N : null, C, metal, rough, n });
  }
  return out;
}
/** the weapon's points from the loaded parts: the muzzle (the blocks marked 「武器の口」 muzzle, else a part named マズル / 銃口) and the far end, in the model's frame */
function weaponPoints(h, pts = {}) {
  const at = (x, y, z) => [-(x - h[0]) * UNIT_M, (z - h[2]) * UNIT_M, (y - h[1]) * UNIT_M];
  const out = {};
  if (pts?.muzzle) { out.muzzle = at(...pts.muzzle); if (pts.muzzles?.length) out.muzzles = pts.muzzles.map(p => at(...p)); }
  else {
    // （「武器の口」の印（mouth: 'muzzle'）のブロックがあれば、名前より先に、その全部の箱の、握りから遠い方の端の面の真ん中（印は長い銃身・軸に付く事があり、
    //  真ん中では銃口の 2 m 奥になった）。名前で見つけた物は今までどおり箱の真ん中。前は名前だけを見ていて、印しか無い武器（エクサス沿岸警備仕様の複合武装ユニット）は銃口の点が無いまま書き出され、弾が銃口から約 4 m 離れた所から出た、issue 2095）
    const solid = parts.filter(p => p.op === 'add' && !p.blockout), marked = solid.filter(p => p.mouth === 'muzzle');
    const mz = marked.length ? marked : solid.filter(p => /マズル|銃口/.test(p.name)).slice(0, 1);
    // （印のブロックに「撃つ順番」の番号があれば、番号ごとに別の銃口：1 つ目が muzzle、残りが muzzles。issue 2304）
    const turns = new Map();
    for (const p of mz) { const n = marked.length ? mouthOrder(p) ?? LAST_TURN : 0; turns.set(n, [...(turns.get(n) ?? []), p]); }
    const spots = [...turns].sort((a, b) => a[0] - b[0]).map(([, mz]) => {
      const bb = new THREE.Box3();
      for (const p of mz) for (const g of worldGeometries(p)) { g.computeBoundingBox(); bb.union(g.boundingBox); }
      const c = bb.getCenter(new THREE.Vector3()), spot = at(c.x, c.y, c.z);
      if (marked.length) {
        const m = spot.map(Math.abs), k = m.indexOf(Math.max(...m)), ends = [at(...bb.min.toArray())[k], at(...bb.max.toArray())[k]];
        spot[k] = spot[k] < 0 ? Math.min(...ends) : Math.max(...ends);
      }
      return spot;
    });
    if (spots.length) out.muzzle = spots[0];
    if (spots.length > 1) out.muzzles = spots.slice(1);
  }
  // the far end the game's cuts are measured to: the end of a part named 柄 / 刃先 / 先端 when there is one, else of
  // everything that does not glow
  if (pts?.tip) out.tip = at(...pts.tip);
  else {
    const far = list => { const b = new THREE.Box3(); for (const p of list) for (const g of worldGeometries(p)) { const q = g.attributes.position; for (let i = 0; i < q.count; i++) b.expandByPoint(new THREE.Vector3(...at(q.getX(i), q.getY(i), q.getZ(i)))); } return b.isEmpty() ? 0 : b.min.z; };
    const solid = parts.filter(p => p.op === 'add' && !p.blockout), named = solid.filter(p => /柄|刃先|先端/.test(p.name));
    out.tip = [0, 0, far(named.length ? named : solid.filter(p => materialClass(p) !== 'glow'))];
  }
  out.base = pts?.base ? at(...pts.base) : [0, 0, 0];
  return out;
}
function buildWeapon(hand, opt = {}) {
  const h = hand ?? [0, 0, 0];
  const root = new THREE.Group(); root.name = 'weapon';
  const groups = weaponGroups(h), pts = weaponPoints(h, opt.points);
  const sc = Array.isArray(opt.scale) && opt.scale.length === 3 ? opt.scale.map(Number) : null;
  // 形態 2：その形の部品を読み直して、同じ材質の組ごとに同じ数の頂点か見る（同じなら動き（モーフ）にする）
  let g2 = null, pts2 = null, form2 = null;
  if (opt.form2) {
    const keep = parts;
    parts = structuredClone(opt.form2.parts ?? []).map(makePart);
    g2 = weaponGroups(h); pts2 = weaponPoints(h, opt.form2.points);
    for (const p of parts) p._geo?.dispose();
    parts = keep;
    const bad = [...groups].filter(([k, g]) => g2.get(k)?.P.length !== g.P.length).map(([k]) => k);
    form2 = bad.length ? { ok: false, why: `形態 2 で頂点の数が変わる組: ${bad.join(', ')}` } : { ok: true };
  }
  if (sc) {   // (向き（法線）は倍率で割ってから長さ 1 に戻す：方向ごとに違う倍率でも面の向きが合う)
    const scP = P => { for (let i = 0; i < P.length; i++) P[i] *= sc[i % 3]; };
    const scN = N => { if (!N) return; for (let i = 0; i < N.length; i += 3) { const x = N[i] / sc[0], y = N[i + 1] / sc[1], z = N[i + 2] / sc[2], l = Math.hypot(x, y, z) || 1; N[i] = x / l; N[i + 1] = y / l; N[i + 2] = z / l; } };
    for (const gm of [groups, g2]) if (gm) for (const g of gm.values()) { scP(g.P); scN(g.N); }
    for (const q of [pts, pts2]) if (q) for (const k of Object.keys(q)) if (Array.isArray(q[k])) q[k] = Array.isArray(q[k][0]) ? q[k].map(p => p.map((v, i) => v * sc[i])) : q[k].map((v, i) => v * sc[i]);
  }
  let tris = 0, gi = 0;
  const mats = [], box = new THREE.Box3(), _p = new THREE.Vector3();
  for (const [key, gr] of groups) {
    const cls = key.split(/[:|]/)[0], { list, P, N, C, metal, rough, n } = gr;
    for (let i = 0; i < P.length; i += 3) box.expandByPoint(_p.set(P[i], P[i + 1], P[i + 2]));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    if (N) g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); else g.computeVertexNormals();
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    const b2 = form2?.ok ? g2.get(key) : null;
    if (b2) {
      const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(b2.P, 3));
      if (b2.N) m.setAttribute('normal', new THREE.Float32BufferAttribute(b2.N, 3)); else m.computeVertexNormals();
      // （three 0.160 の mergeVertices は動き（morphAttributes）を扱えない：形態 2 の位置・向きを、ふつうの値として一緒にまとめてから動きへ移す）
      g.setAttribute('_m2p', m.getAttribute('position')); g.setAttribute('_m2n', m.getAttribute('normal'));
      for (let i = 0; i < b2.P.length; i += 3) box.expandByPoint(_p.set(b2.P[i], b2.P[i + 1], b2.P[i + 2]));
    }
    const glowColor = cls === 'glow' ? new THREE.Color(list[0].part.color) : null, op = list[0].part.opacity;
    const mat = new THREE.MeshStandardMaterial({
      name: (cls === 'team' ? 'team_color' : cls === 'glow' ? `glow_${gi++}` : cls) + finSfx(key), vertexColors: true,
      metalness: n ? metal / n : 0.3, roughness: n ? rough / n : 0.5, emissive: glowColor || 0x000000, emissiveIntensity: glowColor ? 1 : 0,
      ...(cls === 'glow' && op != null && op < 1 ? { transparent: true, opacity: op, depthWrite: false } : {}),
    });
    const merged = mergeVertices(g, 1e-5);   // （動きのある形は、2 つの形とも同じ所の頂点だけをまとめる：_m2p・_m2n も比べる）
    if (b2) {
      merged.morphAttributes.position = [merged.getAttribute('_m2p')]; merged.morphAttributes.normal = [merged.getAttribute('_m2n')];
      merged.deleteAttribute('_m2p'); merged.deleteAttribute('_m2n');
    }
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = `weapon_${mat.name}`;
    if (b2) { mesh.updateMorphTargets(); mesh.morphTargetDictionary = { form2: 0 }; }
    root.add(mesh);
    tris += P.length / 9; mats.push(mat.name);
  }
  const node = (name, p) => { const o = new THREE.Object3D(); o.name = name; o.position.set(...p); root.add(o); return o; };
  const muzzleNodes = (name, p) => { if (p.muzzle) [p.muzzle, ...(p.muzzles ?? [])].forEach((at, i) => node(i ? `${name}_m${i + 1}` : name, at)); };
  muzzleNodes('muzzle', pts);
  node('blade_base', pts.base);
  node('blade_tip', pts.tip);
  if (form2) {
    muzzleNodes('muzzle_2', pts2);
    node('blade_base_2', pts2.base);
    node('blade_tip_2', pts2.tip);
    const h2 = opt.form2.hand;
    node('grip_2', h2 ? [-(h2[0] - h[0]) * UNIT_M * (sc?.[0] ?? 1), (h2[2] - h[2]) * UNIT_M * (sc?.[1] ?? 1), (h2[1] - h[1]) * UNIT_M * (sc?.[2] ?? 1)] : [0, 0, 0]);
  }
  const size = box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3());
  return { root, report: { len: -pts.tip[2], behind: box.isEmpty() ? 0 : box.max.z, width: size.x, height: size.y, tris: Math.round(tris), calls: groups.size, materials: mats, muzzle: !!pts.muzzle, muzzles: pts.muzzle ? 1 + (pts.muzzles?.length ?? 0) : 0, points: pts, ...(form2 ? { form2: { ...form2, points: pts2 } } : {}) } };
}

// ---------- a body or a whole unit from 機体エディタ Ver2 / the body tools replaces the loaded model's body ----------
// What stays: the head (and neck), the hand weapons (gun / bazooka), blockouts. The head is set on the new neck and the
// weapons follow the right hand. The new parts are hulls with their bone and the point it turns at (joint).
function applyBody(list, anchors, opt = {}) {
  rebuild();
  unitHand = anchors?.hand_r ?? null;
  const boxOf = (ps, pick = () => true) => { const b = new THREE.Box3(); for (const p of ps) for (const g of worldGeometries(p)) if (pick(g)) b.union(g.boundingBox); return b; };
  const solid = parts.filter(p => p.op === 'add' && !p.blockout);
  const stays = p => p.blockout || (!opt.replaceHead && boneGroupOf(p) === 'head') || isHeld(p);   // (replaceHead: the new parts bring their own head)
  const oldHand = opt.weaponHand ? new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...opt.weaponHand), new THREE.Vector3(1e-4, 1e-4, 1e-4)) : boxOf(solid.filter(p => !isHeld(p) && boneGroupOf(p) === 'fore' && isHandName(p.name)), g => g.boundingBox.min.x + g.boundingBox.max.x < 0);
  const head = boxOf(solid.filter(p => boneGroupOf(p) === 'head' && !/^首/.test(p.name)));
  const gone = new Set(parts.filter(p => !stays(p)).map(p => p.id));
  for (const p of parts) if (gone.has(p.id)) p._geo?.dispose();
  parts = parts.filter(p => !gone.has(p.id));
  const shift = (p, d) => { p.proxy.position.x += p.mirror ? 0 : d.x; p.proxy.position.y += d.y; p.proxy.position.z += d.z; };
  if (anchors?.hand_r && !oldHand.isEmpty()) { const d = new THREE.Vector3(...anchors.hand_r).sub(oldHand.getCenter(new THREE.Vector3())); for (const p of parts) if (!p.blockout && isHeld(p)) shift(p, d); }
  const added = list.map(d => makePart({ metal: d.glow ? 0 : 0.45, rough: 0.5, ...d }));
  parts.push(...added);
  // the head: with a neck (parts named 首…), the head sits just over the neck's root and the neck goes down into the collar;
  // without one, it is set down onto what the new chest has under it (2 cm into it, so that it is joined)
  if (anchors?.neck && !head.isEmpty() && !opt.replaceHead) {
    const heads = parts.filter(p => !p.blockout && boneGroupOf(p) === 'head' && !isHeld(p));
    let y = anchors.neck[1] + 0.02;
    if (!heads.some(p => /^首/.test(p.name))) {
      const c = head.getCenter(new THREE.Vector3()), col = new THREE.Box3(new THREE.Vector3(c.x - 0.05, -Infinity, c.z - 0.05), new THREE.Vector3(c.x + 0.05, Infinity, c.z + 0.05));
      const under = boxOf(added.filter(p => boneGroupOf(p) === 'torso' && !isLight(p)), g => g.boundingBox.intersectsBox(col));
      if (!under.isEmpty()) y = under.max.y - 0.02;
    }
    const d = new THREE.Vector3(0, y - head.min.y, 0);
    for (const p of heads) shift(p, d);
  }
  for (const p of parts) p.pos = p.proxy.position.toArray();   // (the parts' own numbers follow what was moved)
  rebuild();
  return { added: list.length, removed: gone.size, head: !head.isEmpty() || !!opt.replaceHead, weapons: parts.some(p => !p.blockout && isHeld(p)) };
}

// ---------- what the screens and the tools call ----------
const findings = (joints, most) => Object.entries(joints).filter(([k, r]) => !k.startsWith('__') && (r.off.length || r.cut.length))
  .map(([name, r]) => `${name}: ${[...r.off.map(x => x + ' が外れる'), ...r.cut.slice(0, most).map(x => x + ' がめり込む')].join('、')}`);
export const XS = {
  /** resolves when the game's moves (poses.json) are in: the joint check needs them */
  ready: async () => { await posesReady; if (!Object.keys(MOVES).length) throw new Error('ゲームの動きのデータ（poses.json）を読めませんでした'); return true; },
  /** load a document { parts, ai, role } (tools/xs-models/*.json; parts: [] = nothing yet) */
  load: doc => {
    unitHand = null;
    pivotOff = {};
    unitDrive = doc.drive ? { ...doc.drive } : null; setLegsDrive(driveHas('legs')); setWheelsDrive(driveHas('wheels')); trackRanks = tireTable = null;   // （doc.drive：「AI で作る」の足回り。形は adj.drive と同じ）
    for (const p of parts) p._geo?.dispose();
    parts = structuredClone(doc.parts ?? []).map(makePart);
    sceneAi = String(doc.ai ?? '').slice(0, 40);
    sceneRole = String(doc.role ?? '');
    ensureMeshes(parts.filter(p => p.kind === 'mesh').map(p => p.mesh));
    for (const p of parts) if (p.kind === 'mesh' && p.joints && MESHES.has(p.mesh)) applyJoints(p);   // (a shape already loaded: cut it as this document says)
  },
  /** the loaded document as it is now */
  doc: () => ({ ai: sceneAi, role: sceneRole, parts: parts.map(serialize) }),
  /** put a body from the body tools (the items of a 組み立て JSON) on the loaded model: its head and hand weapons stay */
  applyBody: (items, adj = {}) => {
    const { parts: list, anchors } = bodyParts(register(items).filter(it => byId[it.part]), adj);
    return applyBody(list, anchors);
  },
  /** put a whole unit of 機体エディタ Ver2 (its 機体の JSON: head, body, lengths, paint, its own parts) on the loaded model: only
   *  the hand weapons stay. opt.weaponHand: where the right hand was when those weapons were placed (a weapon set from samples/) */
  applyUnit: async (doc, opt = {}) => {
    registerUnit(doc);
    pivotOff = pivotOffsets(doc.adj ?? {});   // （骨の原点、issue 1388）
    // （履帯の機体の動かし方、issue 1721：形態ごとの足関節と形態の数。unitParts の前に：脚の部品の付く骨が変わる）
    { const d = Object.fromEntries(Object.entries(doc.adj?.drive ?? {}).filter(([n, v]) => +n >= 1 && (v === 'legs' || v === 'wheels'))); unitDrive = Object.keys(d).length ? d : null; }
    setLegsDrive(driveHas('legs')); setWheelsDrive(driveHas('wheels')); trackRanks = tireTable = null;   // （装輪式、issue 1785）
    const u = unitParts(doc);
    const done = applyBody(u.parts, u.anchors, { replaceHead: u.head, ...opt });
    // imported meshes (kind 'mesh'): load them and cut them at their joints before anything is checked or exported
    const ids = [...new Set(parts.filter(p => p.kind === 'mesh' && p.mesh).map(p => p.mesh))];
    if (ids.length) {
      ensureMeshes(ids);
      for (let i = 0; i < 300 && !ids.every(id => MESHES.has(id)); i++) await new Promise(r => setTimeout(r, 100));
      for (const p of parts) if (p.kind === 'mesh' && p.joints && MESHES.has(p.mesh)) applyJoints(p);
      rebuild();
    }
    return done;
  },
  /** the loaded model's hand weapons and where its right hand is (to make a weapon set for samples/) */
  weapons: () => {
    rebuild();
    const b = new THREE.Box3();
    for (const p of parts) if (p.op === 'add' && !p.blockout && !isHeld(p) && boneGroupOf(p) === 'fore' && isHandName(p.name))
      for (const g of worldGeometries(p)) if (g.boundingBox.min.x + g.boundingBox.max.x < 0) b.union(g.boundingBox);
    return { hand_r: b.isEmpty() ? null : b.getCenter(new THREE.Vector3()).toArray(), parts: parts.filter(p => !p.blockout && isHeld(p)).map(serialize) };
  },
  /** takes the hand weapons out of the loaded model (they become models of their own: exportWeapon). Returns what weapons() did before: { hand_r, gun: parts, bazooka: parts } */
  splitWeapons: () => {
    const w = XS.weapons(), baz = /バズーカ/;
    parts = parts.filter(p => p.blockout || !isHeld(p));
    return { hand_r: w.hand_r, gun: w.parts.filter(p => !baz.test(p.name)), bazooka: w.parts.filter(p => baz.test(p.name)) };
  },
  /** both checks on the loaded model: floating groups and the joint check's findings (id: a_raid ...; the moves of that XS) */
  check: id => {
    const label = it => getPart(it.id)?.name ?? '?';
    const floating = checkConnections().floating.map(f => [...new Set(f.members.map(label))].slice(0, 4).join('、') + (f.gap === undefined ? '' : `（本体まで ${f.gap.toFixed(3)}）`));
    const joints = jointCheck(XS_INFO[id] ? id : '');
    return { floating, loose: findings(joints, 4), depths: joints.__depths };
  },
  /** both checks as the text a person (or the AI that made the model) reads: what is floating, what comes off or cuts in, in which move */
  report: id => {
    if (!parts.some(p => p.op === 'add' && !p.blockout)) return NOTHING_TO_CHECK;
    const rid = XS_INFO[id] ? id : '';
    return reportText(rid, checkConnections(), jointCheck(rid));
  },
  /** report, giving the browser its turn while it works (onStep(done, total): the joint check's poses) */
  reportAsync: async (id, onStep) => {
    if (!parts.some(p => p.op === 'add' && !p.blockout)) return NOTHING_TO_CHECK;
    const rid = XS_INFO[id] ? id : '', mine = parts, conns = checkConnections();
    await new Promise(res => setTimeout(res, 0));
    if (parts !== mine) throw new Error('調べている間に、別の機体の調べものが始まりました。もう一度押してください。');
    return reportText(rid, conns, await jointCheckAsync(rid, onStep));
  },
  /** the joint check of a few placed parts of 機体エディタ Ver2 (part.src in `only`) against all the others, and the floating groups:
   *  what the automatic fix tries a change by (v2-autofix.js) → { pairs, offs, restDeep, floating: of those, how many touch no other, H } */
  probe: async (id, only) => {
    const rid = XS_INFO[id] ? id : '', mine = parts;
    const rep = await jointCheckAsync(rid, null, new Set(only));
    if (parts !== mine) throw new Error('調べている間に、別の機体の調べものが始まりました。もう一度押してください。');
    return { pairs: rep.__pairs, offs: rep.__offs, restDeep: rep.__restDeep, floating: rep.__detached.length, H: rep.__H };   // floating：ほかのパーツに触れていない（only の）パーツの数
  },
  /** check, giving the browser its turn while it works */
  checkAsync: async (id, onStep) => {
    const label = it => getPart(it.id)?.name ?? '?';
    const floating = checkConnections().floating.map(f => [...new Set(f.members.map(label))].slice(0, 4).join('、') + (f.gap === undefined ? '' : `（本体まで ${f.gap.toFixed(3)}）`));
    const joints = await jointCheckAsync(XS_INFO[id] ? id : '', onStep);
    return { floating, loose: findings(joints, 4), depths: joints.__depths };
  },
  /** the connection check alone, as text (a part on its own has no bones to check). word: what a piece is called */
  connect: (word = '部品') => {
    if (!parts.some(p => p.op === 'add' && !p.blockout)) return { ok: false, text: `${word}がありません。` };
    const label = it => getPart(it.id)?.name ?? '?';
    const { total, floating } = checkConnections();
    return { ok: !floating.length, text: !floating.length ? `✓ すべての${word}（${total} 個）がつながっています。`
      : [`つながっていない${word}が ${floating.length} グループあります。ほかの${word}に 0.01 くらい重ねてください。`, ...floating.map(f => {
        const names = [...new Set(f.members.map(label))];
        return `・${names.slice(0, 3).join('、')}${names.length > 3 ? ` ほか${names.length - 3}` : ''} — ${f.gap === undefined ? '離れています' : `いちばん大きいかたまりまで ${f.gap.toFixed(3)}（近い${word}: ${label(f.near)}）`}`;
      })].join('\n') };
  },
  /** moves the floating parts of the loaded model onto its body (the shortest way) → how many parts were moved; doc() gives the result */
  attach: () => { const n = attachFloating(); for (const p of parts) p.pos = p.proxy.position.toArray(); return n; },
  /** the nozzles the loaded model's parts have (named 噴射口…; not the flame points set by hand) in editor space, the largest first:
   *  [{ pos, dir, r, bone (the game's bone: torso, forearm_l, ...) }]. Ver2's 噴射口 panel turns them into flame points it can move */
  /** where a cutting piece of one placed part of Ver2 cuts a piece of another placed part (what the export did till 2026-11-23, rebuild):
   *  [{ cutter, victim, srcCutter, srcVictim }] for the pairs whose cut changes the victim's shape. tools/crosscuttest.ts reads it */
  crossCuts: () => {
    const out = [];
    for (const s of parts.filter(p => p.op === 'sub' && !p.blockout && p.src != null)) {
      const k = parts.indexOf(s), sg = worldGeometries(s);
      for (const p of parts.filter(q => q.op === 'add' && !q.blockout && q.kind !== 'mesh' && q.src != null && q.src !== s.src && parts.indexOf(q) < k)) {
        for (const g of worldGeometries(p)) {
          const hit = sg.filter(c => g.boundingBox.intersectsBox(c.boundingBox));
          if (!hit.length) continue;
          const a = new Brush(g); a.updateMatrixWorld();
          let cut = false;
          for (const c of hit) { const b = new Brush(c); b.updateMatrixWorld(); const r = evaluator.evaluate(a, b, INTERSECTION); const n = r.geometry.attributes.position?.count ?? 0; r.geometry.dispose(); if (n > 0) { cut = true; break; } }
          if (cut) { out.push({ cutter: s.name, victim: p.name, srcCutter: s.src, srcVictim: p.src }); break; }
        }
      }
    }
    return out;
  },
  /** the pieces of Ver2 already cut by their own part's cutters (kind 'tri') that the export cut again with those cutters till 2026-11-23
   *  (partgeo.js did not mark them precut): [{ piece, src, before, after }] for the pieces whose triangles that second cut changes
   *  (the cut faces lie on the cutters' faces: ニャーノ's mouth came out broken [テスター WonD さん 2026-11-23]). tools/crosscuttest.ts reads it */
  reCuts: () => {
    const out = [];
    const subs = parts.filter(p => p.op === 'sub' && !p.blockout && p.src != null).map(s => ({ s, k: parts.indexOf(s), g: worldGeometries(s) }));
    for (const p of parts.filter(q => q.op === 'add' && !q.blockout && q.kind === 'tri' && q.src != null)) {
      const i = parts.indexOf(p);
      for (const g of worldGeometries(p)) {
        let brush = new Brush(g); brush.updateMatrixWorld();
        const before = g.attributes.position.count;
        let touched = false;
        for (const { s, k, g: sg } of subs) {
          if (k < i || s.src !== p.src) continue;
          for (const c of sg) {
            if (!g.boundingBox.intersectsBox(c.boundingBox)) continue;
            const b = new Brush(c); b.updateMatrixWorld();
            const next = evaluator.evaluate(brush, b, SUBTRACTION); brush = next; touched = true;
          }
        }
        const after = brush.geometry.attributes.position?.count ?? 0;
        if (touched && after !== before) { out.push({ piece: p.name, src: p.src, before: before / 3, after: after / 3 }); break; }
      }
    }
    return out;
  },
  partNozzles: () => { rebuild(); return autoNozzles(lodPieces(0)).map(z => ({ pos: z.pos.toArray(), dir: z.dir.toArray(), r: z.r, bone: z.bone })); },
  /** the poses and the game's moves a look can show */
  poses: () => [...Object.keys(POSES), ...Object.keys(MOVES)],
  frames: pose => MOVES[pose]?.length ?? 0,
  /** the loaded model for a look: every solid piece at rest (a copy of its shape) with its colours, and where the pose puts it (null = at rest) */
  view: (pose = '待機', frame = 0) => {
    rebuild();
    const pieces = currentPieces();
    let M = null;
    if (pose !== '待機' && pieces.length) {
      const { at, whole } = jointPositions(pieces), H = whole.max.y - whole.min.y;
      const ps = /^(kneel|sit)_/.test(pose) ? fitKneel({ [pose]: MOVES[pose] }, pieces, at, H)[pose][frame] : poseOf(pose, frame);
      M = poseMatrices(at, withSkirts(ps, skirtOutlines(pieces, at), H), H);
    }
    return pieces.map(pc => ({ geo: pc.geo.clone(), name: pc.part.name, color: pc.part.color, metal: pc.part.metal, rough: pc.part.rough, glow: isLight(pc.part) || isGlow(pc.part), opacity: pc.part.opacity,
      matrix: M?.[pc.bone]?.clone() ?? null }));
  },
  /** the loaded model for the game → { glb (base64), report, loose } */
  // opt：buildGameModel の { frame, height }。返す frame は、パージで外れた姿を同じ骨・床で書き出す時に opt.frame へ渡す
  exportNow: (id, skipCheck = false, opt = {}) => new Promise((resolve, reject) => {
    LOD_PLAN = opt.lodPlan ?? null; LOD_REC = null;
    let built; try { built = buildGameModel(opt); } finally { LOD_PLAN = null; }
    const { root, report, frame } = built, lodPlan = LOD_REC; LOD_REC = null;
    const loose = skipCheck ? [] : findings(jointCheck(XS_INFO[id] ? id : ''), 3);
    new GLTFExporter().parse(root, data => {
      const b = new Uint8Array(data); let bin = '';
      for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
      resolve({ glb: btoa(bin), report, loose, frame, ...(lodPlan ? { lodPlan } : {}) });
    }, reject, { binary: true });
  }),
  /** the loaded model as a ship (kind: battleship / assault) → { glb (base64), report: { len, width, height (m), wantLen, wantWidth, tris, calls, materials, bridge } } */
  exportShip: kind => new Promise((resolve, reject) => {
    const { root, report } = buildVehicle(kind);
    new GLTFExporter().parse(root, data => {
      const b = new Uint8Array(data); let bin = '';
      for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
      resolve({ glb: btoa(bin), report });
    }, reject, { binary: true });
  }),
  /** the loaded parts as one hand weapon (hand: the middle of the hand it is drawn in) → { glb (base64), report: { len (m, from the grip to the far end), behind, width, height, tris, calls, materials, muzzle } } */
  // opt: { points, form2 } (buildWeapon)
  exportWeapon: (hand, opt = {}) => new Promise((resolve, reject) => {
    const { root, report } = buildWeapon(hand, opt);
    new GLTFExporter().parse(root, data => {
      const b = new Uint8Array(data); let bin = '';
      for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
      resolve({ glb: btoa(bin), report });
    }, reject, { binary: true });
  }),
  /** a weapon's document { parts, hand_r } → its model (tools/exportweapon.ts) */
  exportWeaponDoc: doc => { XS.load({ parts: doc.parts, ai: '', role: '' }); return XS.exportWeapon(doc.hand_r, { points: doc.points, form2: doc.form2, scale: doc.scale }); },
  /** a document { parts, ai, role } → the game's model (tools/exportxs.ts) */
  exportGame: (doc, id) => { XS.load({ ...doc, role: doc.role ?? id.replace(/^[ab]_/, '') }); return XS.exportNow(id); },
};
