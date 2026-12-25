// 機体エディタ Ver2 のジョイント（issue 1225、テスター ポッチャさん 2026-11-27 #色々なツールへの要望：
// 「形態 1・形態 2 の変形で部品を 1 つずつ動かす手間を、ジョイントでつないでまとめて動かせるようにしたい」）。
// エディタの中の道具だけで、ゲーム・中央・UE は変えない：ジョイントは、つないだパーツの形態 2 からの「ずらす・回す」（item.forms[n] の p・r）をまとめて書く。
//   付け根のパーツ：item.joint = { id: 'j1', type: 'hinge' | 'spin' | 'slide', at: [x, y, z]（軸の点。付け根の原点からの、付け根の向きの座標。拡大は掛けない）,
//                                 axis: 'x' | 'y' | 'z'（付け根の向きの軸）, min, max, v: { 形態の番号: 角度（度）か距離 },
//                                 rev?: true（逆向き：値の向きを返す。issue 1293）, delay?: ミリ秒（付け根が動き出してから、つないだパーツが動き出すまで。issue 1293） }
//   1 つの付け根にジョイントを 2 つ以上（issue 1293、ポッチャさん 2026-11-28「1 つのパーツにジョイントを複数付けられるように」）：
//     item.joint を、その形の並び [{ id: 'j1', … }, { id: 'j2', … }] にする（1 つの時は今までどおりの 1 つの形のまま保存する：putJoints）。
//     ジョイントごとに軸・種類・値・遅れを持ち、つながるパーツはどれか 1 つ（item.jt）につながる。読むのはいつも jointsOn で
//   つながるパーツ：item.jt = 'j1'（付け根でもあってよい：ジョイントの先にジョイント。issue 1293）
// 形態 n のつながるパーツの置き方 ＝ 付け根の形態 n の置き方 × ジョイントの動き（軸の回りに v[n] 度、スライダーは軸の向きに v[n]）× 付け根の形態 1 の置き方の逆 × そのパーツの形態 1 の置き方。
// 付け根・つながるパーツの形態 1 の置き方を直しても、計算し直すと付いてくる（v2.js syncJoints）。
// 連鎖（issue 1293、ポッチャさん 2026-11-28「親が回ったら、子のパーツ・ブロック（ジョイントの軸）も一緒に付いて回るように」）：
//   つながるパーツをさらに付け根にしてよい。親のジョイントから先に計算する（jointOrder）ので、子の付け根の形態 n の置き方に親の動きが入り、子の軸もその先も付いて回る。
//   輪になるつながり（自分の先祖につなぐ）は作らせず、あれば外す（jointCycle）。
// 形態の間の動き：つながったパーツは、途中も付け根とジョイントの今の値で置く（下の「形態の途中」、issue 1360）。ほかのパーツは今までどおり、パーツごとに真っ直ぐ（v2-forms.js itemFormDelta）
import * as THREE from 'three';

export const JOINT_KIND = { hinge: 'ヒンジ', spin: '回転', slide: 'スライダー' };
/** 種類ごとの、下限・上限の既定 [独自]（ヒンジ：角度に上限・下限、回転：制限なし（1 回りずつ両へ）、スライダー：距離） */
export const JOINT_RANGE = { hinge: [-90, 90], spin: [-360, 360], slide: [-0.5, 0.5] };
export const isSlide = j => j?.type === 'slide';

/** パーツ it のジョイントの並び（無ければ空。1 つの形でも並びの形でも：issue 1293） */
export const jointsOn = it => (Array.isArray(it?.joint) ? it.joint.filter(Boolean) : it?.joint ? [it.joint] : []);
/** パーツ it のジョイントを list にする（0 なら消し、1 つなら今までの 1 つの形、2 つからは並び） */
export function putJoints(it, list) {
  if (!list.length) delete it.joint; else it.joint = list.length === 1 ? list[0] : list;
  return it;
}
/** id のジョイント（j）とその付け根（it）。無ければ null */
export function jointById(items, id) {
  if (!id) return null;
  for (const it of items) { const j = jointsOn(it).find(x => x.id === id); if (j) return { it, j }; }
  return null;
}
/** it がつながっているジョイントの付け根（親）。無ければ null（it 自身が付け根でも、親を返す） */
export const jointParent = (items, it) => (it?.jt ? items.find(o => o !== it && jointsOn(o).some(j => j.id === it.jt)) ?? null : null);
/** 付け根（item.joint を持つ物）を探す：it が付け根ならそれ、つながるパーツなら付け根。無ければ null */
export function jointRoot(items, it) {
  if (!it) return null;
  if (jointsOn(it).length) return it;
  return jointParent(items, it);
}
/** ジョイント j（省くと付け根の最初のジョイント）につながるパーツの並び */
export function jointKids(items, root, j = jointsOn(root)[0]) {
  return j ? items.filter(o => o !== root && o.jt === j.id) : [];
}
/** it から親へたどった付け根の並び（近い順）。輪になっていたら null */
export function jointAncestors(items, it) {
  const seen = new Set([it]), out = [];
  for (let p = jointParent(items, it); p; p = jointParent(items, p)) { if (seen.has(p)) return null; seen.add(p); out.push(p); }
  return out;
}
/** kid を root のジョイントにつなぐと輪になるか（root が kid 自身か、kid の子孫） */
export function jointCycle(items, root, kid) {
  if (root === kid) return true;
  const up = jointAncestors(items, root);
  return up == null || up.includes(kid);
}
/** 付け根を、親のジョイントが先に来る順に並べる（輪になっている物は入れない） */
export function jointOrder(items) {
  const roots = items.filter(it => jointsOn(it).length).map(it => ({ it, d: jointAncestors(items, it) }));
  return roots.filter(r => r.d).sort((a, b) => a.d.length - b.d.length).map(r => r.it);
}
/** 同じ id のジョイントが 2 つ以上の付け根にあれば、並びで最初の物だけ残す（外した物があれば true）。前は「複製」が付け根のジョイントごと写し、
 *  つながるパーツが写しの方の付け根と角度で置かれて、決めていない形態でも開いた（issue 2013）。前に保存した機体もこれで直る */
export function dropTwinJoints(items) {
  const seen = new Set(); let changed = false;
  for (const it of items) {
    const all = jointsOn(it), keep = all.filter(j => !seen.has(j.id) && seen.add(j.id));
    if (keep.length !== all.length) { putJoints(it, keep); changed = true; }
  }
  return changed;
}
/** 新しいジョイントの id（今の items に無い物） */
export const newJointId = items => { for (let n = 1; ; n++) if (!items.some(it => jointsOn(it).some(j => j.id === `j${n}`))) return `j${n}`; };
/** 新しいジョイント（ヒンジ、付け根の原点に x の軸） */
export const makeJoint = (items, type = 'hinge') => ({ id: newJointId(items), type, at: [0, 0, 0], axis: 'x', min: JOINT_RANGE[type][0], max: JOINT_RANGE[type][1], v: {} });
/** 値 v をそのジョイントの下限・上限に収める */
export function clampJoint(j, v) {
  const lo = Math.min(j.min, j.max), hi = Math.max(j.min, j.max);
  return Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : 0));
}
/** 形態 n の値（決めていなければ 0、形態 1 はいつも 0） */
export const jointValue = (j, n) => (n > 1 ? clampJoint(j, +(j.v?.[n] ?? 0)) : 0);
/** 種類を変える：下限・上限を新しい種類の既定にし、値を収め直す */
export function setJointType(j, type) {
  j.type = type; [j.min, j.max] = JOINT_RANGE[type];
  for (const n of Object.keys(j.v ?? {})) j.v[n] = clampJoint(j, j.v[n]);
}

const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
/** ジョイントの値 v の動き（付け根の座標の行列）：軸の点 at を通る軸の回りに v 度。スライダーは軸の向きに v */
export function jointMotion(j, v) {
  const a = AX[j.axis] ?? AX.x;
  if (j.rev) v = -v;   // （逆向き：issue 1293）
  if (isSlide(j)) return new THREE.Matrix4().makeTranslation(a.x * v, a.y * v, a.z * v);
  const at = new THREE.Vector3(...(j.at ?? [0, 0, 0]));
  return new THREE.Matrix4().makeTranslation(at.x, at.y, at.z)
    .multiply(new THREE.Matrix4().makeRotationAxis(a, v * Math.PI / 180))
    .multiply(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
}
/**
 * つながるパーツの形態 n のずれ（item.forms[n] の p・r）を出す。行列はどれも、v2.js の置き方の形（位置・向き・拡大）：
 *   Pr / Pc：付け根・つながるパーツの骨の入れ物の世界の行列、Lr1 / Lrn：付け根の形態 1・形態 n の置き方（拡大を掛けない）、
 *   Lc1：つながるパーツの形態 1 の置き方（拡大も）、mov：その位置（fitItem の後）、q0：その向き、J：ジョイントの動き（jointMotion）
 * 返すのは { p: [x, y, z], r: [x, y, z]（度、'XYZ'） }（v2-forms.js look と同じ形：位置に p を足し、向きの後ろに r を掛ける）
 */
export function kidForm({ Pr, Lr1, Lrn, J, Pc, Lc1, mov, q0 }) {
  const { pos, q } = kidPlace({ Pr, Lr1, Lrn, J, Pc, Lc1 });
  const e = new THREE.Euler().setFromQuaternion(q0.clone().invert().multiply(q), 'XYZ'), D = Math.PI / 180;
  const r4 = v => Math.round(v * 1e4) / 1e4, r2 = v => Math.round(v * 100) / 100;
  return { p: pos.sub(mov).toArray().map(r4), r: [e.x, e.y, e.z].map(v => r2(v / D)) };
}
/** つながるパーツの置き方（骨の入れ物の座標の位置 pos と向き q）：kidForm の行列。Lrn は付け根の今の置き方（形態 n でも、形態の途中でも） */
export function kidPlace({ Pr, Lr1, Lrn, J, Pc, Lc1 }) {
  const M = Pc.clone().invert().multiply(Pr).multiply(Lrn).multiply(J).multiply(Lr1.clone().invert()).multiply(Pr.clone().invert()).multiply(Pc).multiply(Lc1);
  const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  M.decompose(pos, q, s);
  return { pos, q };
}
// ---- 形態の途中（issue 1360、ポッチャさん 2026-11-29「親に子が付いて回る時、途中でずれる部分がある。ピタッと 1 つのパーツのように動くように」
//      「逆向きに回すにしても、形態の間の動きは短い方へ回ってしまう。大回りもできるように」）----
// 形態の間の動きは、パーツごとに ずらす を真っ直ぐ・回す を短い方の回り（slerp）で別々に補っていたので、つながったパーツは軸の点の回りの円の上を通らず
// （途中で付け根から食い込む・離れる）、270° は −90° の向きへ回っていた。つながったパーツ・ブロックは、途中も
//   置き方 ＝ 付け根の今の置き方（付け根がつながっていれば、その途中の置き方）× ジョイントの今の値の動き × …（形態 n と同じ式）
// で置く。ジョイントの今の値は、形態 from の値から形態 to の値へ、そのパーツの進み（遅れを引いて ease した物）で真っ直ぐ：
// 270° は 0 → 270 と大回りに、−90° は反対の向きに回る（回す向き・大回りは値の符号と大きさで決まる）。
// 形態の端（進み 0・1）は形態 from・to の置き方そのもの（保存した形態のずれは、丸めの分だけ違う：位置 0.1 mm・角度 0.01° まで）。
// ジョイントの遅れは、ジョイントの値の動き出しを遅らせる（つながったパーツは、その間も付け根に付いたまま動く）。
// ゲームの形態 2 への移り方（頂点ごとの補い、client/src/models.ts axisMorph）にも、書き出す時にこの途中の形をいくつか焼いて入れる（v2-midform.js・v2-weld.js、
// v2.js midDocAt）：ゲームは途中の形の間をまっすぐ動かすので、270° も大回りに回る。遅れは入らない（ゲームの形態の移り方は 1 つの進みで全部が動く）
/** ジョイント j の、形態 from → to の途中の値（k：つながる物の進み 0〜1） */
export const jointValueAt = (j, from, to, k) => jointValue(j, from) + (jointValue(j, to) - jointValue(j, from)) * k;
const _be = new THREE.Euler();
/** ブロック pc の、形態 from → to の途中 k の { p, q }（v2-forms.js look・showForms と同じ補い方。ミラーの写しは返さない） */
export function blockLerp(pc, from, to, k) {
  const at = n => { const f = n > 1 ? pc?.forms?.[n] : null, p = f?.p ?? [0, 0, 0], r = f?.r ?? [0, 0, 0]; return { p: new THREE.Vector3(...p), q: new THREE.Quaternion().setFromEuler(_be.set(r[0] * D, r[1] * D, r[2] * D, 'XYZ')) }; };
  const a = at(from), b = at(to);
  return { p: a.p.lerp(b.p, k), q: a.q.slerp(b.q, k) };
}
/**
 * つながったブロック pc の、形態 from → to の途中の { p: Vector3（ずらす）, q: Quaternion（ブロックの真ん中で回す） }（つながっていなければ null）。
 * pieces：同じパーツのブロック、kOf(pc)：ブロックの進み、centerOf(pc)・turnOf(pc)：ブロックの真ん中（syncBlockJoints と同じ物）、memo：1 回の描き直しの中の覚え
 */
export function blockJointAt(pieces, pc, from, to, kOf, centerOf, memo = new Map(), turnOf = centerOf) {
  if (!pc?.jt || from === to) return null;
  if (memo.has(pc)) return memo.get(pc);
  memo.set(pc, null);   // （輪になったつながりでも止まる）
  const rt = jointParent(pieces, pc), j = rt && jointsOn(rt).find(x => x.id === pc.jt);
  if (!j) return null;
  const Cr = centerOf(rt), Tr = turnOf(rt), Ck = turnOf(pc), r = blockJointAt(pieces, rt, from, to, kOf, centerOf, memo, turnOf) ?? blockLerp(rt, from, to, kOf(rt));
  const T = new THREE.Matrix4().makeTranslation(Tr.x + r.p.x, Tr.y + r.p.y, Tr.z + r.p.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(r.q)).multiply(new THREE.Matrix4().makeTranslation(-Tr.x, -Tr.y, -Tr.z))
    .multiply(blockMotion(j, jointValueAt(j, from, to, kOf(pc)), Cr));
  const out = { p: Ck.clone().applyMatrix4(T).sub(Ck), q: new THREE.Quaternion().setFromRotationMatrix(T) };
  memo.set(pc, out);
  return out;
}
// ---- 親子の印（issue 1360 の 1・3、ポッチャさん 2026-11-29「パーツエディタのジョイントに軸の表示が無く、調整しづらい」
//      「どれが親でどれが子か分かりにくい」）：選んでいるジョイントの軸の線と軸の点（機体の画面の印と同じ橙）に、
//      軸の点から つながる物（子）へ緑の線、付け根がさらに親のジョイントにつながっていれば その軸の点へ青の線を引く ----
export const JOINT_MARK_COLOR = 0xffb02e, JOINT_KID_COLOR = 0x5fd35f, JOINT_UP_COLOR = 0x4aa8ff;
/** 軸の線（±0.25、x の向き）と軸の点の印。入れた先の座標で、matrix を外から決める（機体の画面の jointMark と同じ形） */
export function makeAxisMark() {
  const g = new THREE.Group(), mat = new THREE.LineBasicMaterial({ color: JOINT_MARK_COLOR, depthTest: false, transparent: true });
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.25, 0, 0), new THREE.Vector3(0.25, 0, 0)]), mat);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8), new THREE.MeshBasicMaterial({ color: JOINT_MARK_COLOR, depthTest: false, transparent: true }));
  line.renderOrder = dot.renderOrder = 9; line.raycast = dot.raycast = () => {};
  dot.name = 'dot'; line.name = 'line'; g.add(line, dot);
  g.visible = false; g.matrixAutoUpdate = false;
  return g;
}
/** 親子の線。set(from, kids, up)：from（軸の点）から kids（点の並び）へ子の線、up（点か null）へ親の線。点は入れた先の座標 */
export function makeJointLinks() {
  const N = 64, pos = new Float32Array(N * 6), col = new Float32Array(N * 6), geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true }));
  m.renderOrder = 9; m.raycast = () => {}; m.frustumCulled = false; m.visible = false;
  const kc = new THREE.Color(JOINT_KID_COLOR), uc = new THREE.Color(JOINT_UP_COLOR);
  m.userData.set = (from, kids, up) => {
    const segs = [...kids.map(k => [k, kc]), ...(up ? [[up, uc]] : [])].slice(0, N);
    segs.forEach(([p, c], i) => { from.toArray(pos, i * 6); p.toArray(pos, i * 6 + 3); c.toArray(col, i * 6); c.toArray(col, i * 6 + 3); });
    geo.setDrawRange(0, segs.length * 2);
    geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true;
    m.userData.count = segs.length;   // （検査用：子の線と親の線の数）
    m.userData.kids = kids.length; m.userData.up = !!up;
    m.visible = segs.length > 0;
  };
  return m;
}
/** 一覧の行の印（線と同じ色）：選んでいる物 it の見ているジョイント j の、付け根（橙）・つながる物（緑）・付け根の親の付け根（青）。Map(物 → CSS の色) */
export function jointRowMarks(list, it, j) {
  const out = new Map(), rt = jointRoot(list, it), hex = c => '#' + c.toString(16).padStart(6, '0');
  if (!rt || !j) return out;
  for (const k of jointKids(list, rt, j)) out.set(k, hex(JOINT_KID_COLOR));
  out.set(rt, hex(JOINT_MARK_COLOR));
  const up = jointParent(list, rt); if (up) out.set(up, hex(JOINT_UP_COLOR));
  return out;
}
/** つないだパーツの遅れ（ミリ秒）：付け根の遅れ ＋ ジョイントの遅れ。ジョイントに遅れを決めていなければ null（パーツの遅れのまま） */
export const jointDelayOf = (j, rootDelay) => (j && j.delay != null ? Math.max(0, Math.round(rootDelay + (+j.delay || 0))) : null);
/** 写し（反対側にも・貼り付け）では、ジョイントを外して、値（forms）だけ残す */
export function dropJoint(it) { delete it.joint; delete it.jt; delete it.ride; delete it.rk; return it; }

// ---- パーツエディタのジョイント（issue 1293 の 1、ポッチャさん 2026-11-28「パーツエディタの方でもジョイントを足せるように」）----
// 置いたパーツのジョイントと同じ形（pc.joint・pc.jt。jointsOn・jointOrder などはそのまま使える）を、パーツの中のブロックに持たせる。
// 違うのは置き方だけ：ブロックは向きを持たず、形態 n の見た目は「ブロックの真ん中 C で r 回し、p ずらす」（v2-forms.js showForms・bakeForm）。
//   付け根の軸の点 at は、付け根のブロックの真ん中からの、パーツの座標（向きもパーツの x・y・z）。
//   形態 n のつながるブロックの置き方 ＝ 付け根の形態 n の置き方 × ジョイントの動き（真ん中から at の点を通る軸）。形態 1 は動かない（付け根もつながるブロックも元の所）。
//   それを、つながるブロックの真ん中 Ck で回す形に直す：r ＝ 置き方の向き、p ＝ 置き方で Ck が行く所 − Ck。
// 真ん中は 2 つ（issue 2013）：軸の点 at の元（centerOf）は boxOf の真ん中（削る前の形、繰り返し・ミラーの写しは入れない）、形態の「回す」の中心（turnOf）は
// 画面・書き出しが回す所＝「引く」で削った後の形の真ん中（partgeo.js drawBoxOf）。前はどちらも削る前の形で計算したので、削られたブロックが軸から外れて開いた。ミラーの写しは形態のずれが左右に返るので、写しも鏡に写した所で回る。
// 繰り返しの写しは、写しごとに自分の真ん中で回るので、回るジョイントではずれる（スライダーはずれない）
const D = Math.PI / 180;
/** ブロック pc の形態 n の置き方（パーツの座標の行列）。C：ブロックの真ん中 */
export function blockPlace(pc, n, C) {
  const f = n > 1 ? pc?.forms?.[n] : null, p = f?.p ?? [0, 0, 0], r = f?.r ?? [0, 0, 0];
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0] * D, r[1] * D, r[2] * D, 'XYZ'));
  return new THREE.Matrix4().makeTranslation(C.x + p[0], C.y + p[1], C.z + p[2]).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(-C.x, -C.y, -C.z));
}
/** 付け根の真ん中 C を原点にしたジョイントの動き（パーツの座標の行列） */
export const blockMotion = (j, v, C) => new THREE.Matrix4().makeTranslation(C.x, C.y, C.z).multiply(jointMotion(j, v)).multiply(new THREE.Matrix4().makeTranslation(-C.x, -C.y, -C.z));
/** ジョイント j（付け根のブロック rt）につながるブロックの、形態 n の動き（パーツの座標の行列。同じジョイントにつながるブロックはどれも同じ） */
export const blockJointPlace = (rt, j, n, centerOf, turnOf = centerOf) => blockPlace(rt, n, turnOf(rt)).multiply(blockMotion(j, jointValue(j, n), centerOf(rt)));
/** 置き方 T（パーツの座標）を、真ん中 Ck のブロックの形態のずれ { p, r } に */
export function blockForm(T, Ck) {
  const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  T.decompose(pos, q, s);
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ'), c = Ck.clone().applyMatrix4(T).sub(Ck);
  const r4 = v => Math.round(v * 1e4) / 1e4 || 0, r2 = v => Math.round(v * 100) / 100 || 0;
  return { p: c.toArray().map(r4), r: [e.x, e.y, e.z].map(v => r2(v / D)) };
}
/**
 * パーツのブロック pieces のつながるブロックの形態のずれ（とジョイントの遅れ）を、ジョイントから計算し直す（変わった物があれば true）。
 * top：形態の数、centerOf(pc)：軸の点の元にするブロックの真ん中（THREE.Vector3、パーツの座標）、turnOf(pc)：形態の「回す」の中心（上の説明）、delayOf(pc)：ブロックの遅れ（ミリ秒）、maxDelay：遅れの上限。
 * 付け根の無いつながり・輪になるつながりは外す。親のジョイントから先に計算する（jointOrder）ので、ジョイントの先のジョイントも付いて回る
 */
export function syncBlockJoints(pieces, top, centerOf, delayOf, maxDelay, turnOf = centerOf) {
  let changed = dropTwinJoints(pieces);
  for (const pc of pieces) if (pc.jt && (!jointParent(pieces, pc) || jointAncestors(pieces, pc) == null)) { delete pc.jt; changed = true; }
  const memo = f => { const C = new Map(); return pc => { if (!C.has(pc)) C.set(pc, f(pc)); return C.get(pc); }; }, cen = memo(centerOf), turn = memo(turnOf);
  for (const rt of jointOrder(pieces)) for (const j of jointsOn(rt)) {
    const dl = jointDelayOf(j, delayOf(rt));
    for (const ct of pieces) {
      if (ct === rt || ct.jt !== j.id) continue;
      for (let n = 2; n <= top; n++) {
        const T = blockJointPlace(rt, j, n, cen, turn);
        const before = JSON.stringify(ct.forms?.[n] ?? null);
        const all = { ...(ct.forms ?? {}) }, f = { ...(all[n] ?? {}), ...blockForm(T, turn(ct)) };
        for (const k of ['p', 'r']) if (f[k].every(v => !v)) delete f[k];
        if (Object.keys(f).length) all[n] = f; else delete all[n];
        if (Object.keys(all).length) ct.forms = all; else delete ct.forms;
        if (JSON.stringify(ct.forms?.[n] ?? null) !== before) changed = true;
      }
      if (dl != null) { const ms = Math.max(0, Math.min(maxDelay, dl)); if (ms !== delayOf(ct)) { if (ms) ct.formDelay = ms; else delete ct.formDelay; changed = true; } }
    }
  }
  return changed;
}

// ---- 噴射口を、パーツの中のジョイントでつないだブロックに付ける（issue 2119、テスター ZRH さん 2026-12-25 #色々なツールへの要望
// 「噴射口を、『パーツエディタ内のジョイントでつないだブロック』にも付けられるように」）----
// 噴射口は置いたパーツなので、置いたパーツどうしのジョイント（item.jt）にはつなげるが、パーツの中のブロックのジョイント（pc.jt）にはつなげず、
// 形態を変えてブロックが動いても元の所に残った。噴射口に「どの置いたパーツの、どのジョイントに付くか」を持たせる：
//   付く先の置いたパーツ：item.rk = 'r1'（付く物がある間だけ持つ印）
//   噴射口：item.ride = { to: 'r1', jt: 'j1'（そのパーツの中のジョイント）, flip?: 'x' | 'z' | 'xz'（ミラーの写しの方。左右・前後・両方） }
// ブロックでなくジョイントを覚えるのは、同じジョイントにつながるブロックがどれも同じ動きをするから（ブロックの名前を変える・合体しても残る。自分のパーツの方には何も書かない）。
// 形態 n の噴射口の置き方 ＝ パーツの形態 n の置き方 × ブロックの動き（blockJointPlace）× パーツの形態 1 の置き方の逆 × 噴射口の形態 1 の置き方。
// つながったパーツと同じく item.forms[n] の p・r に書く（v2.js syncRides）ので、書き出し・ゲーム・中央は今までどおり読むだけ
const RIDE_FLIP = { x: [-1, 1], z: [1, -1], xz: [-1, -1] };
/** ブロックの動き T（パーツの座標）を、ミラーの写し（パーツの x = 0・z = 0 で返した物）の動きに */
export function flipPlace(T, flip) {
  const f = RIDE_FLIP[flip]; if (!f) return T;
  const F = new THREE.Matrix4().makeScale(f[0], 1, f[1]);
  return F.clone().multiply(T).multiply(F);
}
/** 噴射口 it が付いている置いたパーツ（無ければ null） */
export const rideHost = (items, it) => (it?.ride ? items.find(o => o !== it && o.rk === it.ride.to) ?? null : null);
/** 新しい付く先の印（今の items に無い物） */
export const newRideKey = items => { for (let n = 1; ; n++) if (!items.some(it => it.rk === `r${n}` || it.ride?.to === `r${n}`)) return `r${n}`; };
/** 付け方の整理：同じ印が 2 つなら最初の物だけ、付く先が無い（ok(it, host) が false）・ジョイントを持つ噴射口の付け方は外す（形態のずれは残す）、使っていない印も消す。変わった物があれば true */
export function tidyRides(items, ok) {
  const seen = new Set(); let changed = false;
  for (const it of items) if (it.rk) { if (seen.has(it.rk)) { delete it.rk; changed = true; } else seen.add(it.rk); }
  for (const it of items) if (it.ride) {
    const host = rideHost(items, it);
    if (!host || host.ride || it.jt || jointsOn(it).length || !ok(it, host)) { delete it.ride; changed = true; }
  }
  const used = new Set(items.map(it => it.ride?.to).filter(Boolean));
  for (const it of items) if (it.rk && !used.has(it.rk)) { delete it.rk; changed = true; }
  return changed;
}
/** 複製した並び list の付け方：付く先も一緒に写した物は写しの方へ（新しい印）、噴射口だけの写しは元と同じ所に付いたまま */
export function remapRides(list, items) {
  for (const host of list) if (host.rk) {
    const was = host.rk, now = newRideKey([...items, ...list]), kids = list.filter(o => o.ride?.to === was);
    if (!kids.length) { delete host.rk; continue; }
    host.rk = now; for (const o of kids) o.ride = { ...o.ride, to: now };
  }
  return list;
}
