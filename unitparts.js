// 機体エディタ Ver2 の機体（置いたパーツ・寸法の調整・塗り・自分のパーツ）→ 機体エディタ（index.html）の部品。
// Ver2 の画面（v2.js）・機体エディタ（ゲーム用の書き出し）・画面なしの道具（tools/bodyxs.ts）が同じものを使う。
//   機体の JSON：{ format: 'xs-unit', version: 2, items: [{ part, mov, rot, scal }], adj, paint, userParts: { id: def } }
//   頭のパーツは id に「h·」が付く（頭の組み立てのカタログ。頭の座標で持ち、headPlace で首の上へ縮めて置く）
//   自分のパーツ（id が u· で始まる。頭は h·u·）は、カタログのパーツと同じ形の def に { user, half, base } を足したもの
import { byId, halfOf as halfOf0, bodyParts, ADJ0 } from './bodyparts.js';
import { LOWER, lowerById } from './parts/lower/index.js';
import { UPPER, upperById } from './parts/upper/index.js';
import { BACK, backById } from './parts/back/index.js';
import { JET_R, fxOf, stowKindsOf } from './parts/back/jetshield.js';
import { ARM, armById } from './parts/arm/index.js';
import { LEG, legById } from './parts/leg/index.js';
import { PARTS as HEAD_RAW, byId as headRawById } from './xsasm-parts.js';
import { rotMatrix } from './xsasm.js';
import { shapesOf, isSub, freeShapes, exportPcs } from './partgeo.js';
import { freeParts, freeDef, isGlowPart } from './freeparts.js';
import { FREE_SETS } from './parts/free/artillery.js';
import { FREE_SETS as EYE_SETS } from './parts/free/eyes.js';
import { FREE_SETS as TIRE_SETS } from './parts/free/tires.js';
import * as THREE from 'three';
import { headDims, faceOf } from './xsasm-random.js';
import { colorOf, finishOf, roleAlpha, roleAlphaForm, roleOf } from './paint.js';
import { formWhenCode, ownWhenOf } from './v2-forms.js';
import { makeSheet } from './xsbody.js';

const S = makeSheet();
export const HP = 'h·';
/** 頭のパーツ（id に h· を付けたもの）。目次 byId にも入れる */
export const HEAD = HEAD_RAW.map(d => ({ ...d, id: HP + d.id }));
for (const d of HEAD) byId[d.id] = d;
byId[HP + 'boxhelm'] = byId[HP + 'headshell'];   // 消した殻（角ばった頭）を持つ機体は、「頭の殻」として読む（xsasm-parts.js）
byId[HP + 'vfin'] = { ...headRawById.vfin, id: HP + 'vfin' };   // 分ける前の V 字アンテナ（刃と中央が一体）。カタログには出さず、保存してある機体のために残す
export const isHead = id => String(id).startsWith(HP);
export const rawHead = it => ({ ...it, part: it.part.slice(HP.length) });
export const asHead = it => ({ ...it, part: HP + it.part });
/** どの部分か。自由な部品（def.free）は 'free'、頭まるごと（def.tab = 'head'）は 'head' */
export const halfOf = id => (isHead(id) ? 'head' : byId[id]?.free ? byId[id].tab ?? 'free' : byId[id]?.deco ? 'weapon' : halfOf0(id));
/** 自由な部品（機体エディタの形式の機体・頭まるごと）の目次 */
export const FREE = [], freeById = {};

// ---- 武器の飾り（issue #265、テスター 静流りおさん 2026-11-06「武器のモデル位置を自由変更したい。見た目のモデルとして使いたい」）----
// 手持ちの武器（def.tab = 'weapon'）を目次に入れると、その写しを「武器の飾り」（id wd·<武器の id>、def.deco）としても入れる。
// 飾りは見た目だけ：撃つ所・手の点・当たり・ゲームの強さには関わらない。ブロックの付く骨・回転の中心・銃の印・武器の口は外し（付ける骨は置いた部品が持つ）、
// 握る所（武器を作ったときの右手の中心 def.hand）が部品の原点。色は武器の色のまま（役 keep：塗りの色にしない）。関節のめり込み・機体の高さにも数えない
export const DECO = [], decoById = {};
export const DECO_PRE = 'wd·', DECO_CAT = '武器の飾り';
const r5 = v => Math.round(v * 1e5) / 1e5;
const decoSig = w => JSON.stringify([w.pieces, w.hand ?? null]);
function decoPieces(w) {
  const h = w.hand ?? [0, 0, 0];
  return w.pieces.filter(pc => !pc.blockout && pc.kind !== 'mesh').map(pc => {
    const { bone, pivot, gun, mouth, ...rest } = structuredClone(pc), tf = rest.tf ?? {};
    return { ...rest, tf: { ...tf, p: (tf.p ?? [0, 0, 0]).map((v, k) => r5(v - h[k])) }, pivot: 'none', gun: false, glow: !!isGlowPart(pc), noHit: true, noHeight: true, role: pc.role ?? 'keep' };
  });
}
function registerDeco(w) {
  const def = { id: DECO_PRE + w.id, name: w.name, cat: DECO_CAT, size: [1, 1, 1], deco: true, src: w.id, half: 'deco', user: !!w.user, sig: decoSig(w), pieces: decoPieces(w) };
  const old = decoById[def.id], k = old ? DECO.indexOf(old) : -1;
  if (k >= 0) DECO[k] = def; else DECO.push(def);
  decoById[def.id] = def; byId[def.id] = def;
}
/** 自分の武器をパーツエディタで直した後：その飾りの形を作り直す（置いた飾りも、次に組み直した時から新しい形） */
export function refreshDecos() { for (const d of DECO) { const w = byId[d.src]; if (w?.user && d.sig !== decoSig(w)) { d.pieces = decoPieces(w); d.sig = decoSig(w); } } }

// ---- 自分のパーツを目次に入れる・外す ----
const LISTS = { free: [FREE, freeById], lower: [LOWER, lowerById], upper: [UPPER, upperById], back: [BACK, backById], arm: [ARM, armById], leg: [LEG, legById] };
export function registerUser(def) {
  if (Array.isArray(def.pieces) && def.pieces.some(p => !p || typeof p !== 'object')) def.pieces = def.pieces.filter(p => p && typeof p === 'object');   // （壊れた部品 null などは捨てる：issue 1973）
  if (def.tab === 'weapon') registerDeco(def);
  byId[def.id] = def;
  if (def.half === 'head') {   // 頭：頭の組み立ての目次（h· の無い id）にも入れる。ブロックの並びは同じものを指す
    if (!HEAD.includes(def)) HEAD.push(def);
    const raw = def.id.slice(HP.length);
    if (!headRawById[raw]) { const r = { ...def, id: raw }; headRawById[raw] = r; HEAD_RAW.push(r); }
  } else { const [list, map] = LISTS[def.half] ?? LISTS.lower; if (!list.includes(def)) list.push(def); map[def.id] = def; }
}
export function unregisterUser(id) {
  const def = byId[id]; if (!def?.user) return;
  delete byId[id];
  { const d = decoById[DECO_PRE + id]; if (d) { delete decoById[d.id]; delete byId[d.id]; DECO.splice(DECO.indexOf(d), 1); } }
  if (def.half === 'head') { const raw = id.slice(HP.length), r = headRawById[raw]; delete headRawById[raw]; for (const [list, o] of [[HEAD, def], [HEAD_RAW, r]]) { const k = list.indexOf(o); if (k >= 0) list.splice(k, 1); } }
  else { const [list, map] = LISTS[def.half] ?? LISTS.lower; delete map[id]; const k = list.indexOf(def); if (k >= 0) list.splice(k, 1); }
}

// 最初から入っている自由なパーツ（砲撃の大砲とキャタピラの車体：parts/free/artillery.js。五角のレンズのバイザー：parts/free/eyes.js。装輪式のタイヤ：parts/free/tires.js、issue 1785）
for (const s of [...FREE_SETS, ...EYE_SETS, ...TIRE_SETS]) registerUser({ ...freeDef(s.id, s.name, s.parts, { tab: s.tab, from: 'sample' }), cat: s.cat, user: false });

/** 頭の殻（部位「頭蓋」）の置いたパーツ。無ければ null */
export const headShell = items => items.find(it => isHead(it.part) && byId[it.part]?.cat === '頭蓋') ?? null;
/**
 * 頭の置き方：頭の殻の高さが 0.3（骨格図の頭）× 頭の大きさ になるよう縮め、あごの下の端を首の付け根の少し上（＋首の長さ）へ、
 * 前後の真ん中を体の中心（＋頭の前後）へ。殻が無ければ、標準の殻の大きさで。戻り値 { k, at }：体の座標 = at + k · 頭の座標
 * 底が「頭の殻」より低い殻（バイザーの頭）は、殻の face.lift の分だけ上へ置く：同じ高さに置くと立ち襟の中に沈み、歩いて頭を起こすと後頭部が襟の後ろにめり込んだ
 */
export function headPlace(items, adj = ADJ0) {
  const shell = headShell(items), H = headDims(shell ? rawHead(shell) : { mov: [0, 0, -0.125], scal: [3, 3.1, 2.2] }), k = 0.3 / H.h * (adj.headK ?? 1);
  const lift = shell ? (faceOf(rawHead(shell).part).lift ?? 0) * H.sh : 0;
  return { k, at: [0, S.neck.y + 0.02 + (adj.up ?? 0) + (adj.neck ?? 0) - k * (H.chin - lift), (adj.headZ ?? 0) - k * (H.front + H.back) / 2] };
}

/**
 * 機体 → { parts: 機体エディタの部品（頭は骨 head、体は bodyParts のとおり。色は塗りの色）, anchors: { neck, hand_r }, head: 頭のパーツがあるか }。
 * paint.team：差し色（ビビッドを使っていないとき）をゲームの陣営色にする（白で「陣営色で塗る」）
 */
export function unitParts(doc, { shaped = false } = {}) {
  // 手持ちの武器（def.tab = 'weapon'）は、部品の並びのいちばん前へ：武器の「引く」部品（銃口の穴など）は自分より前の部品だけを削るので、体を削らない
  // 自分のモデルとして書き出す武器（def.shape：ゲームでの形の名前。ヒートアックスなど）は、機体のモデルに入れない（shaped: true のときだけ入れる：その武器だけを書き出すとき）
  refreshDecos();
  // _i：機体の items の何番目か（書き出す部品の src。関節の自動の直し v2-autofix.js が、めり込む部品から置いたパーツを引く）
  const all = (doc.items ?? []).map((it, i) => ({ ...it, _i: i })).filter(it => byId[it.part] && (shaped || !byId[it.part].shape)), held = it => byId[it.part].tab === 'weapon';
  const items = [...all.filter(held), ...all.filter(it => !held(it))], adj = { ...ADJ0, ...(doc.adj ?? {}) }, paint = doc.paint ?? null;
  const team = !!paint?.team && !(paint.vivid?.colors?.length);
  // 塗りの役の透明度（paint.alpha、issue #746）：その役のブロックは alpha（不透明度）を持って書き出される（xsengine.js が透ける材質にする）。
  // ブロックの自分の opacity（体ジェネレーターの光）は今までどおり書き出しでは使わない（今の機体の見た目を変えない）
  // 形態ごとの役の透明度（paint.formAlpha、issue #863）：形態 1 と違う形態だけ formAlpha: { 形態: 不透明度（1 は透けない） }。xsengine.js が材質を分け、
  // その材質に形態ごとの値を書く（ゲームは AXIS の間の形態 2 へ動かす時に、その値へ透明度を動かす：client/src/models.ts axisMorphOf）
  const formNs = Object.keys(paint?.formAlpha ?? {}).map(Number).filter(n => n > 1).sort((a, b) => a - b);
  const alphaOf = pc => {
    const a = roleAlpha(pc, paint), fa = {};
    for (const n of formNs) { const v = roleAlphaForm(pc, paint, n); if (v != null) fa[n] = v; }
    return { ...(a != null ? { alpha: a } : {}), ...(Object.keys(fa).length ? { formAlpha: fa } : {}) };
  };
  // 塗りの役の質感（paint.finish、issue #2134）：決めてある役のブロックだけ、その粗さ・金属感と印 fin を持つ（xsengine.js が質感ごとに材質を分ける）
  const finOf = (pc, def) => { const f = finishOf(pc, paint, !!(def.free || def.deco)); return f ? { ...f, fin: true } : {}; };
  const paintOf = (pc, def) => ({ ...(team && roleOf(pc) === 'accent' ? { color: '#f2f2f2', team: true } : { color: colorOf(pc, def.cat, paint) }), ...alphaOf(pc), ...finOf(pc, def) });
  // (doc.headAt：形態の形を書き出す時の頭の置き方。画面は頭の入れ物を形態 1 の所に置いたまま、頭のパーツを形態で動かす（v2.js placeHead）ので、
  // 焼いた形（v2-forms.js bakeForm）で頭蓋が動いても、頭の置き方は形態 1 の物にする：v2.js exportGame0 が渡す)
  const { k, at } = doc.headAt ?? headPlace(items, adj);
  const head = items.filter(it => isHead(it.part)).flatMap(it => {
    // 頭の組み立て（xsasm.js の placeItem）と同じ置き方。形は partgeo.js の shapesOf（パーツエディタで作った形は三角形で）
    // 首は胴に付く（骨 torso。首当ては頭の後ろを包むので、頭と一緒に動く）。ゲームは歩くとき、胴が前へ傾いた分だけ頭を起こす：首まで頭と一緒に回すと、首の付け根が背中の板にめり込む。
    // 首の上端の「段」（pivot が head のブロック）が頭の回転の中心になる
    const def = byId[it.part], onBody = def.cat === '首', mov = it.mov.map((v, i) => at[i] + k * v), scal = it.scal.map(v => v * k), R = rotMatrix(it.rot ?? [0, 0, 0]), e = new THREE.Euler().setFromRotationMatrix(R, 'XYZ');
    return shapesOf(def).map(({ pc, shape }) => {
      const off = new THREE.Vector3(pc.pos[0] * scal[0], pc.pos[1] * scal[1], pc.pos[2] * scal[2]).applyMatrix4(R), { pos, suji, ...rest } = pc;
      return { ...rest, name: `頭・${it.name ?? def.name}・${pc.name}`, ...shape, pos: [mov[0] + off.x, mov[1] + off.y, mov[2] + off.z], rot: [e.x, e.y, e.z], scl: scal.slice(),
        bone: onBody ? 'torso' : 'head', pivot: onBody && pc.pivot === 'head' ? 'head' : 'none', gun: false, glow: !!pc.glow, noHit: !!pc.noHit, ...paintOf(pc, def), src: it._i };
    });
  });
  const body = bodyParts(items.filter(it => !isHead(it.part)), adj, null);
  // 体の色：bodyParts の部品は、置いたパーツの順・ブロックの順に並ぶ
  let n = 0;
  for (const it of items.filter(x => !isHead(x.part))) { const def = byId[it.part]; if (def.free) { for (const p of freeParts(def, it, freeShapes)) { if (p.role && p.role !== 'keep') Object.assign(body.parts[n], { team: false }, paintOf(p, def)); n++; } continue; }   /* 自由な部品は役を書いたブロックだけ塗る（役のある間は、ブロックの「陣営色で塗る」は使わない：役が色を決める。issue 1021） */ for (const pc of exportPcs(def)) Object.assign(body.parts[n++], paintOf(pc, def)); }
  const nW = items.filter(held).reduce((a, it) => a + freeParts(byId[it.part], it, freeShapes).length, 0);
  const parts = [...body.parts.slice(0, nW), ...head, ...body.parts.slice(nW)];
  // 噴射口・炎の点（parts/back/jetshield.js）：エディタの中だけのブロック（editorOnly：向きの矢印、炎の点の口）は書き出さない（あたりと同じ扱い）。
  // 部品の最初のブロック（原点が部品の原点＝口の真ん中、−z が噴き出す向き）に炎の点の印 jet（口の半径、炎の点か）。
  // 付ける骨が「盾」の物：まとめて盾の形（xsengine.js の shield。体の形・つながり・関節のチェックには入らない）
  const srcOf = p => (p.src == null ? null : doc.items?.[p.src]);
  const firstOf = new Set();
  for (const p of parts) {
    const it = srcOf(p);
    // ゲームで形態 2 になる時の、ブロック・置いたパーツごとの決まり（issue 1377、v2-forms.js effWhenOf）：書き出す形の頂点の印 formw（xsengine.js、v2-forms.js formWhenCode）。
    // ブロックの決まり（部品に写った pc.formWhen）→ 置いたパーツの決まり。どちらも無ければ 0（機体の決まりに従う）
    p.formw = formWhenCode(ownWhenOf(p) ?? ownWhenOf(it));
    delete p.formWhen;
    // 特殊システムの発動で外れる（issue 1546）：ブロックの印（部品に写った pc.sysPurge）か置いたパーツの印（item.sysPurge）。頂点の印 roman の 8
    // （武器スロットに無い「スロット 4 を撃ち切ると外れる」の形。client/src/roman.ts SYS_PURGE_SLOT）。ロマン砲変形の印のある部品は下でそちらになる
    if (p.sysPurge || it?.sysPurge) p.roman = 8;
    delete p.sysPurge;
    if (!it) continue;
    const jet = byId[it.part]?.jet;
    if (jet) {
      if (p.editorOnly || jet === 'point') { p.blockout = true; p.noHeight = true; }
      // （key：形態 1 と形態 2 で同じ噴射口と分かる印。形態を焼いた文書（v2-forms.js bakeForm）は除く前の番号 _key、ふだんは items の番号。
      // off：この形態では炎を出さない（形態ごとの「炎を出さない」、bakeForm の noFlame）。issue 1463）
      // （_jetS：形態 1 で出さないので縮めて残した噴射口の縮め方。口の大きさは縮める前の大きさにする：bakeForm、issue 1544）
      if (!firstOf.has(p.src)) { firstOf.add(p.src); p.jet = { r: JET_R / (it._jetS || 1),...(jet === 'point' ? { point: true } : {}), key: it._key ?? p.src, ...(it.noFlame ? { off: true } : {}) }; }
    }
    // 煙・火花の点（jetshield.js の fxpoint、issue 1024）：形は書き出さない（あたり）。最初のブロック（原点が点、−z が出す向き）に印 fx
    // （種類・出す時・量・大きさ。xsengine.js が骨 fx_<n> にする）
    const fx = !!byId[it.part]?.fx;
    if (fx) {
      p.blockout = true; p.noHeight = true;
      if (!firstOf.has(p.src)) { firstOf.add(p.src); p.fx = fxOf(it); }
    }
    // 武器を掛ける点（jetshield.js の stowgun・stowmelee、issue 1318）：形は書き出さない（あたり）。最初のブロック（原点が武器の真ん中、
    // −z が武器の先、+y が上）に印 stow（'gun' | 'melee'。xsengine.js が骨 stow_gun / stow_melee にする）
    const stow = byId[it.part]?.stow;
    if (stow) {
      p.blockout = true; p.noHeight = true;
      if (!firstOf.has(p.src)) { firstOf.add(p.src); p.stow = stow; if (stow === 'gun' && stowKindsOf(it).length) p.stowKinds = stowKindsOf(it); }   // (系統、issue 1545)
    }
    delete p.editorOnly;
    // ロマン砲変形（issue #795）：その武器スロットを撃ち切ると外れる・出る部品。書き出す形の頂点の印 roman（xsengine.js romanCode）になる
    if (it.roman && it.roman.s >= 1 && it.roman.s <= 3) p.roman = it.roman.s * 2 + (it.roman.m === 's' ? 1 : 0);
    if (jet || fx || stow) continue;
    // タイヤにした置いたパーツ（付ける骨「タイヤ」、issue 1787）：ブロックの名前・付く骨によらず、まるごと 1 本のタイヤ（tireOwn：xsengine.js tireTable が置いたパーツごとにまとめる）
    if (it.bone === 'tire') { p.bone = 'tire'; p.pivot = 'none'; p.tireOwn = true; }
    // （doc.shieldInBody：盾を体の形の一部として左右の前腕に付ける。形態で盾が体の形の一部になる可変機（エアラリーの機首）：形と一緒に形態へ動く。v2.js exportGame0 の opt.shieldInBody）
    if (it.bone === 'shield') { if (doc.shieldInBody) { p.bone = 'fore'; p.noHeight = true; } else { p.blockout = true; p.shield = true; p.noHeight = true; p.bone = 'shield'; p.pivot = 'none'; } }
  }
  return { parts, anchors: body.anchors, head: head.length > 0 || items.some(it => byId[it.part]?.free) };
}
/** 機体の JSON を読む前に：入っている自分のパーツを目次に入れる。同じ id の自分のパーツがもう入っていれば、ファイルの方に入れ替える
 *  （ブラウザに前の版が残っていると、開いたファイルの形ではなく前の版が出ていた。最初から入っているパーツ（user でない）はそのまま） */
export function registerUnit(doc) {
  for (const def of Object.values(doc.userParts ?? {})) {
    if (!def?.id || !Array.isArray(def.pieces)) continue;
    const had = byId[def.id];
    if (had && (!had.user || had === def)) continue;
    if (had) unregisterUser(def.id);
    registerUser(def);
  }
}
