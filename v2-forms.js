// 機体エディタ Ver2 の「形態」（変形の見た目、issue #145。依頼主 2026-11-06：エディタと「みんなの機体」の中だけ、戦場では変形しない）。
// 形態 1 は今までどおりの形（書き出す形・関節のチェック・小さな絵もこれ）。形態 1 にも「出さない」と、噴射口の「炎を出さない」だけは付けられる
//   （pc.forms[1] = { hide: true }・item.forms[1] = { hide?, noFlame? }。issue 1544、下の「形態 1 の決まり」）。形態 2 からは、ブロックごとに
//   pc.forms[n] = { hide?: true（この形態では出さない）, color?: '#rrggbb', p?: [x, y, z]（ずらす。パーツの座標）, r?: [x, y, z]（回す。度、ブロックの真ん中で） }
// を持つ（書いていないブロックは形態 1 と同じ）。形態の数は、使っているブロックのいちばん大きい n（と、足しただけでまだ使っていない分）。
// 切り替えは FORM_MS かけて、位置・向き・色を間でつなぎ、出す／出さないは大きさで（出さない側は 0 まで縮む）。
// 画面の形（v2.js が作るメッシュ。userData.pc がブロック）に重ねるだけで、ブロックの形・置き方のデータは変えない。
import * as THREE from 'three';
import { tfMatrix, tfFromMatrix, instFlip, isSub, formPerInst, drawn } from './partgeo.js';
import { jointsOn } from './v2-joints.js';
import { moveSuji } from './suji-frame.js';

export const FORM_MAX = 4;
export const FORM_MS = 700;
// 置いたパーツごとの「移る時の遅れ」（issue #813、テスター ポッチャさん「形態を移行する際、部品ごとにディレイをかけられるようにしてほしい」）：
//   item.formDelay（ミリ秒、0〜FORM_DELAY_MAX）。形態を切り替えると、そのパーツ（中のブロックの形態も）はこの分だけ待ってから FORM_MS かけて移る。
//   行きも帰りも同じ遅れ。書いていないパーツは 0（今までどおり、すぐ移る）
export const FORM_DELAY_MAX = 3000;
/** 置いたパーツ it の移る時の遅れ（ミリ秒） */
export const formDelayOf = it => Math.max(0, Math.min(FORM_DELAY_MAX, Math.round(+it?.formDelay || 0)));
// ブロックごとの「移る時の遅れ」（テスター ポッチャさん 2026-11-20 #色々なツールへの要望「パーツエディタのほうでも遅延が欲しい」）：
//   pc.formDelay（ミリ秒、0〜FORM_DELAY_MAX）。パーツエディタでブロックに付ける。置いたパーツの遅れ（item.formDelay）の後に、さらにこの分だけ待つ。
//   置いたパーツの遅れと同じく、エディタとみんなの機体の中の切り替えだけ（ゲームの形態 2 への移り方は模型ごと 1 つ：client/src/models.ts axisMorph）
/** 置いたパーツの並びの、切り替えにかかる時間（いちばん遅いパーツ・ブロックが移り終えるまで。ミリ秒）。defOf(it)：置いたパーツのパーツ（ブロックの遅れを数える） */
export const formSpanOf = (items, defOf = () => null) => FORM_MS + Math.max(0, ...items.map(it => formDelayOf(it) + Math.max(0, ...(defOf(it)?.pieces ?? []).map(formDelayOf))));
const D = Math.PI / 180;

/** ブロック pc の形態 n の見た目（形態 1 と同じなら null）。形態 1 は「出さない」「炎を出さない」の決まりだけ（無ければ null） */
export const formOf = (pc, n) => (n >= 1 && pc?.forms?.[n]) || null;
// 形態 1 の決まり（issue 1544、ポッチャさん 2026-12-05 #色々なツールへの要望「形態2だけでなくその形態（例；形態1ときとか形態３とき）でパーツを出さないおよび、
// 火をださないように設定できるようにしてほしい」）：forms[1] は hide（ブロック・置いたパーツ）と noFlame（噴射口・炎の点）だけを持つ（ずらす・回す・色は無い：
// 形態 1 はいつもの置き方そのもの）。形態 1 で出さない物は、形態 1 の間は縮んで見えず、形態を移る時に大きさで出てくる（形態 2 からの hide と同じ縮み方）。
// ゲームへは、形態 1 の模型でも除かずに縮めて残す（HIDE_S、三角形の並びを形態 2 と同じに：v2.js exportGame0）。関節のチェック・全高は形態 1 で出さない物も数える
/** 機体の文書 doc（unitDoc() の物）に、形態 1 で出さない置いたパーツ・ブロックがあるか */
export const hasForm1Hide = doc => (doc.items ?? []).some(it => it.forms?.[1]?.hide) || Object.values(doc.userParts ?? {}).some(d => (d?.pieces ?? []).some(pc => pc.forms?.[1]?.hide));
/** 機体の文書 doc に、形態 1 の決まり（出さない・炎を出さない）を持つ物があるか */
export const hasForm1 = doc => (doc.items ?? []).some(it => it.forms?.[1]) || Object.values(doc.userParts ?? {}).some(d => (d?.pieces ?? []).some(pc => pc.forms?.[1]));
/** o（置いたパーツ・ブロック）の形態 1 の決まりを外す（形態 n を形態 1 に写した後：写した形態 1 には hide を付けない、issue 1532） */
const dropForm1 = o => { if (!o.forms?.[1]) return; const { 1: _, ...rest } = o.forms; if (Object.keys(rest).length) o.forms = rest; else delete o.forms; };
/** パーツの並び defs のブロックが使っている形態の数（1〜FORM_MAX） */
export function formsUsed(defs) {
  let n = 1;
  for (const def of defs) for (const pc of def?.pieces ?? []) for (const k of Object.keys(pc.forms ?? {})) if (+k > n && +k <= FORM_MAX) n = +k;
  return n;
}
/** 置いたパーツ（items）が使っている形態の数（1〜FORM_MAX）。置いたパーツの形態は item.forms（下の itemFormDelta） */
export const itemFormsUsed = items => formsUsed([{ pieces: items }]);
/** 形態 n の見た目を書き換える（空になったら消す：データに形態 1 と同じ物を残さない）。置いたパーツ（item.forms）にも使う */
export function setForm(pc, n, change) {
  const f = { ...(pc.forms?.[n] ?? {}), ...change };
  for (const k of Object.keys(f)) if (f[k] == null || f[k] === false || (Array.isArray(f[k]) && f[k].every(v => !v))) delete f[k];
  const all = { ...(pc.forms ?? {}) };
  if (Object.keys(f).length) all[n] = f; else delete all[n];
  if (Object.keys(all).length) pc.forms = all; else delete pc.forms;
}

// 形態を消す（issue 1277、Wijick さん 2026-11-28 #色々なツールへの要望「形態を減らす」）：形態 n（2 から）の値を消し、n より後ろの形態を 1 つずつ前へ詰める
//   （形態 3 が形態 2 に）。形態の番号を鍵に持つ物（pc.forms・item.forms・ジョイントの v・塗りの formAlpha・adj.formKind・武器の点 def.wpts）に使う
/** 形態の番号を鍵にした map から形態 n を消して詰めた写し（空になったら undefined）。1 と数でない鍵はそのまま */
export function dropFormKey(map, n) {
  if (!map || n < 2) return map;
  const out = {};
  for (const [k, v] of Object.entries(map)) {
    const f = +k;
    if (!Number.isFinite(f) || f < n) out[k] = v;
    else if (f > n) out[f - 1] = v;
  }
  return Object.keys(out).length ? out : undefined;
}
/** obj[key]（形態の番号を鍵にした map）から形態 n を消して詰める（空になったら obj[key] ごと消す）。変わった時 true */
export function dropFormIn(obj, key, n) {
  if (!obj?.[key]) return false;
  const before = JSON.stringify(obj[key]), m = dropFormKey(obj[key], n);
  if (m) obj[key] = m; else delete obj[key];
  return JSON.stringify(obj[key] ?? null) !== before;
}

/** 形態の間の進み（0〜1 の t を、動き出しと止まりをなめらかに）。ジョイントの途中の角度も同じ進みで（v2-joints.js、issue 1360） */
export const ease = t => t * t * (3 - 2 * t);
const _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _e = new THREE.Euler();
const _c = new THREE.Vector3(), _mid = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _col = new THREE.Color(), _cb = new THREE.Color();
/** 形態 n の値（ミラーの写しは返す：flip.x 左右・flip.z 前後。false は返さない）：{ p: Vector3, q: Quaternion, s: 0|1, color: string|null } */
function look(pc, n, flip, q) {
  const f = formOf(pc, n), p = f?.p ?? [0, 0, 0], r = f?.r ?? [0, 0, 0], fx = !!flip?.x, fz = !!flip?.z;
  // （x の面に写すと y・z の回りが返り、z の面に写すと x・y の回りが返る）
  q.setFromEuler(_e.set((fz ? -r[0] : r[0]) * D, (fx !== fz ? -r[1] : r[1]) * D, (fx ? -r[2] : r[2]) * D, 'XYZ'));
  return { p: new THREE.Vector3(fx ? -p[0] : p[0], p[1], fz ? -p[2] : p[2]), s: f?.hide ? 0 : 1, color: f?.color ?? null, seen: !!f?.seen && r.some(v => v) };
}
// 形態の「回す」を画面で見た回転にする印（issue 1493 の再オープン、しゃりんさん「形態の「回す」だけでなく…同じ形状を保ったままパーツを回転させられるように」）：
//   pc.forms[n].seen = true。縦横で違う倍率に置いたパーツの中では、パーツの座標で回すと伸びが後から掛かって画面でゆがむ。印のある形態の回すは、
//   置いたパーツの伸び S（極分解 L = R·S の S）で S⁻¹·回転·S にして掛け、画面では形を変えずに回る（パーツエディタのつまみ・数値の回転と同じ：v2-partedit.js seenMove）。
//   パーツエディタで回すを打った形態にだけ付く。前に作った機体の形態（印なし）は前のまま [依頼主 2026-12-04「打ち直した物だけ画面の回転」]。
//   ジョイントにつながったブロック（ジョイントで置く）には使わない
/** 行列 m の線形の部分 L を極分解した L = R·S の S（対称、平行移動なしの Matrix4）。等倍（S が k·単位行列）なら null */
export function stretchOf(m) {
  const e = m.elements, L = [[e[0], e[4], e[8]], [e[1], e[5], e[9]], [e[2], e[6], e[10]]];
  // 極分解：R ← (R + R⁻ᵀ) / 2 をくり返すと、直交の R に寄る（鏡に映した置き方でも、行列式 −1 の R に寄る）
  const inv3 = a => { const v = new THREE.Matrix3().set(...a.flat()).invert().elements; return [[v[0], v[3], v[6]], [v[1], v[4], v[7]], [v[2], v[5], v[8]]]; };
  let R = L.map(r => r.slice());
  for (let it = 0; it < 60; it++) {
    const Ri = inv3(R), N = R.map((r, i) => r.map((v, j) => (v + Ri[j][i]) / 2));
    const d = Math.max(...N.flat().map((v, k) => Math.abs(v - R.flat()[k]))); R = N;
    if (d < 1e-13) break;
  }
  const S = [0, 1, 2].map(i => [0, 1, 2].map(j => R[0][i] * L[0][j] + R[1][i] * L[1][j] + R[2][i] * L[2][j])).map((r, i, A) => r.map((v, j) => (v + A[j][i]) / 2));
  const k = (Math.abs(S[0][0]) + Math.abs(S[1][1]) + Math.abs(S[2][2])) / 3 || 1;
  if (S.every((r, i) => r.every((v, j) => Math.abs(v - (i === j ? k : 0)) < 1e-6 * k))) return null;
  return new THREE.Matrix4().set(S[0][0], S[0][1], S[0][2], 0, S[1][0], S[1][1], S[1][2], 0, S[2][0], S[2][1], S[2][2], 0, 0, 0, 0, 1);
}
/** 回り W（パーツの座標、Matrix4）を、伸び S のパーツの中で画面で見た回りに直す：S⁻¹·W·S（W を書き換えて返す） */
const seenTurn = (W, S) => W.premultiply(S.clone().invert()).multiply(S);
/** ミラーの写しなら、どちらに返したか { x: 左右, z: 前後 }。元の形は false（写しの並び：partgeo.js instFlip） */
const mirroredMesh = o => { const pc = o.userData.pc; if (!pc?.mirror && !pc?.mirrorZ) return false; const f = instFlip(pc, o.userData.inst); return f.x || f.z ? f : false; };

// ---- 置いたパーツ 1 つごとの形態（issue #810：右の「置いたパーツ」で選んだパーツ単体の形態）----
//   item.forms[n] = { hide?: true（この形態では出さない）, noFlame?: true（噴射口・炎の点：この形態では炎を出さない。下の itemFlame）, p?: [x, y, z]（ずらす。右の「位置」と同じ 左右・上下・前後）, r?: [x, y, z]（回す。度、パーツの原点で・パーツの向きの軸で） }
// ブロックの形態（pc.forms）の上に重なる（ブロックが動いた形のまま、パーツごと動く）。色はブロックの形態で変える
/**
 * 置いたパーツ it の、形態 view.from → view.to の途中 view.t（0〜1）のずれ（形態 1 のまま・形態の無いパーツは null）
 * { p: Vector3（位置に足す）, q: Quaternion（向きの後ろに掛ける）, s: 拡大に掛ける数（出さない形態へ 0 まで縮む） }
 */
export function itemFormDelta(it, view) {
  // （view が null＝形態 1 のまま：形態 1 で出さないパーツは縮めておく。issue 1544）
  return view ? itemFormAt(it, view.from, view.to, ease(Math.min(1, Math.max(0, view.t)))) : itemFormAt(it, 1, 1, 1);
}
/** 置いたパーツ it の、形態 from → to の進み k（ease した後の 0〜1）のずれ（itemFormDelta と同じ形。ゲームへ書き出す途中の形にも使う：v2.js midDocAt） */
export function itemFormAt(it, from, to, k) {
  if (!it?.forms || (from === 1 && to === 1 && !it.forms[1]?.hide)) return null;
  const qb = new THREE.Quaternion(), q = new THREE.Quaternion();
  const a = look(it, from, false, q), b = look(it, to, false, qb);
  return { p: a.p.lerp(b.p, k), q: q.slerp(qb, k), s: Math.max(a.s + (b.s - a.s) * k, 1e-4) };
}
// 噴射口の部品・炎の点（parts/back/jetshield.js）は、形態ごとに炎を出さない事もできる（issue #812、テスター ポッチャさん
// 「噴射口のエフェクトも形態ごとにONOFFさせてほしい」）：item.forms[n].noFlame = true。形態 1 も選べる（issue 1544。形態 1 で出さない噴射口も炎を出さない）。
// ゲームは形態 1 と形態 2 の模型の骨 jet_<n> の extras の off で、形態 2 になる時に炎を伸ばす・縮める（client/src/models.ts jetMorphOf）
/** 置いたパーツ it の炎の出方（0 出さない〜1 出す）：形態 view.from → view.to の途中 view.t。形態 1 のまま（view が null）は形態 1 の決まり */
export function itemFlame(it, view) {
  const on = n => (formOf(it, n)?.noFlame || (n === 1 && formOf(it, 1)?.hide) ? 0 : 1);
  if (!view) return on(1);
  const a = on(view.from), b = on(view.to);
  return a + (b - a) * ease(Math.min(1, Math.max(0, view.t)));
}
/** 左右反転の写し（xsasm-random.js mirrorOf）の形態：ずらすの左右と、回すの y・z を逆に（位置・回転の写し方と同じ） */
export function mirrorForms(forms) {
  const out = {};
  for (const [n, f] of Object.entries(forms ?? {})) out[n] = { ...f, ...(f.p ? { p: [-f.p[0], f.p[1], f.p[2]] } : {}), ...(f.r ? { r: [f.r[0], -f.r[1], -f.r[2]] } : {}) };
  return out;
}

/** メッシュ o の形態 1 の置き方を覚える（作った時・置き直した時に呼ぶ） */
export function keepBase(o) { o.userData.fb = { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone(), m: o.material }; }

/**
 * roots の中のメッシュを、形態 from → to の途中 t（0〜1）の見た目にする。baseMat(o)：塗りの材質（色を変える時はその写しに色を入れる）
 * 形態 1 のまま（from = to = 1）なら、覚えた置き方と塗りの材質に戻すだけ
 */
// jointAt(o, pc, from, to, kOf)：ジョイントにつながったブロックの、形態の途中の { p: Vector3, q: Quaternion }（無ければ null。v2-joints.js blockJointAt、issue 1360）。
//   kOf(pc)：ブロック pc の途中の進み（遅れを引いて ease した物）。つながったブロックは、ずらす・回すを別々に補わず、付け根の今の置き方とジョイントの今の角度で置く
// still(pc)：形態 1 のままにするブロックか（「条件を選んで見る」で、選んだ条件では形態 2 にならないブロック：issue 1377。null は全部動かす）
export function showForms(roots, from0, to0, t, baseMat, opAt = null, jointAt = null, still = null) {
  const kOf = pc => ease(Math.min(1, Math.max(0, t - formDelayOf(pc) / FORM_MS)));
  const stretch = new Map(), stretchAt = par => { if (!stretch.has(par)) { par.updateWorldMatrix(true, false); stretch.set(par, stretchOf(par.matrixWorld)); } return stretch.get(par); };
  for (const root of roots) root.traverse(o => {
    if (!o.isMesh || !o.userData.pc) return;
    const fb = o.userData.fb ?? (keepBase(o), o.userData.fb), pc = o.userData.pc;
    const stay = !!still?.(pc), from = stay ? 1 : from0, to = stay ? 1 : to0;
    // （ブロックの遅れ pc.formDelay：その分だけ遅れて移る）
    const k = ease(Math.min(1, Math.max(0, t - formDelayOf(pc) / FORM_MS)));
    // 形態ごとの塗りの透明度（issue #863、paint.js opacityAt）：opAt(o, n) は形態 n の不透明度（null＝不透明）。形態 1 と違う所だけ変える
    const live = !!opAt && !(from === 1 && to === 1), o1 = live ? opAt(o, 1) : null;
    const oa = live ? opAt(o, from) : null, ob = live ? opAt(o, to) : null, opDiff = live && (oa !== o1 || ob !== o1);
    // （形態 1 で出さないブロックは、形態 1 のままでも縮める：issue 1544）
    const plain = (!pc.forms && !opDiff) || (from === 1 && to === 1 && !pc.forms[1]?.hide);
    if (!o.matrixAutoUpdate && o.userData.formSeen) { o.matrixAutoUpdate = true; o.userData.formSeen = false; }   // （画面で見た回し方で置いていた行列を外す）
    if (plain) {
      if (o.userData.formed) { o.position.copy(fb.p); o.quaternion.copy(fb.q); o.scale.copy(fb.s); o.material = baseMat(o); o.userData.formed = false; }
      return;
    }
    if (!pc.forms) {   // （形の形態は無く、透明度だけが形態で変わるブロック：置き方はそのまま）
      o.position.copy(fb.p); o.quaternion.copy(fb.q); o.scale.copy(fb.s);
      o.material = fadeMat(o, baseMat(o), oa, ob, k);
      o.userData.formed = true;
      return;
    }
    const mir = mirroredMesh(o), a = look(pc, from, mir, _qa), b = look(pc, to, mir, _qb);
    const sc = a.s + (b.s - a.s) * k;
    const jm = pc.jt && from !== to ? jointAt?.(o, pc, from, to, kOf) : null;
    if (jm) {   // （ミラーの写しは返す：look と同じ。回りは x の面に写すと y・z が、z の面に写すと x・y が返る）
      _q.copy(jm.q); if (mir?.x) { _q.y = -_q.y; _q.z = -_q.z; } if (mir?.z) { _q.x = -_q.x; _q.y = -_q.y; }
      a.p.copy(jm.p); if (mir?.x) a.p.x = -a.p.x; if (mir?.z) a.p.z = -a.p.z; b.p.copy(a.p);
    } else _q.copy(_qa).slerp(_qb, k);
    // ブロックの真ん中（形の箱の中心）で回す：置き方 fb のまま真ん中 C へ、そこから回した・縮めた形を戻す
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    o.geometry.boundingBox.getCenter(_c);
    const C = _mid.copy(_c).multiply(fb.s).applyQuaternion(fb.q).add(fb.p);
    o.quaternion.copy(fb.q).multiply(_q);
    o.scale.copy(fb.s).multiplyScalar(Math.max(sc, 1e-4));
    o.position.copy(C).add(_w.copy(a.p).lerp(b.p, k)).sub(_v.copy(_c).multiply(o.scale).applyQuaternion(o.quaternion));
    // 印のある回す（上の seen）：縦横で違う倍率に置いたパーツの中なら、回りを画面で見た回りに直した行列で置く（位置・向き・拡大では表せない）。
    // 行列 = 真ん中 C を (C + ずらす) へ · S⁻¹·W·S · 縮める · C を原点へ · 形態 1 の置き方（W = fb.q·q·fb.q⁻¹：今までの回り方をパーツの座標で書いた物）
    const S = !pc.jt && (a.seen || b.seen) && o.parent ? stretchAt(o.parent) : null;
    if (S) {
      const Rf = new THREE.Matrix4().makeRotationFromQuaternion(fb.q), W = Rf.clone().multiply(new THREE.Matrix4().makeRotationFromQuaternion(_q)).multiply(Rf.clone().invert());
      const s2 = Math.max(sc, 1e-4), to = _w.copy(C).add(_v.copy(a.p).lerp(b.p, k));
      o.matrix.makeTranslation(to.x, to.y, to.z).multiply(seenTurn(W, S)).multiply(new THREE.Matrix4().makeScale(s2, s2, s2))
        .multiply(new THREE.Matrix4().makeTranslation(-C.x, -C.y, -C.z)).multiply(new THREE.Matrix4().compose(fb.p, fb.q, fb.s));
      o.matrixAutoUpdate = false; o.matrixWorldNeedsUpdate = true; o.userData.formSeen = true;
    }
    // 色：どちらかの形態が色を変えるとき、このメッシュだけの材質の写しに間の色を入れる
    const m0 = baseMat(o);
    if (a.color || b.color) {
      const own = o.userData.formMat?.userData.from === m0 ? o.userData.formMat : (o.userData.formMat = Object.assign(m0.clone(), { userData: { from: m0 } }));
      _col.set(a.color ?? m0.color); _cb.set(b.color ?? m0.color); own.color.copy(_col.lerp(_cb, k));
      if (m0.emissive && m0.emissiveIntensity > 0 && m0.emissive.getHex()) own.emissive.copy(own.color);
      o.material = opDiff ? fadeMat(o, own, oa, ob, k, true) : seeAs(own, m0.transparent, m0.opacity);
    } else o.material = opDiff ? fadeMat(o, m0, oa, ob, k) : m0;
    o.userData.formed = true;
  });
}
/**
 * 形態の間の不透明度（a → b、null は不透明）を入れた材質。m0 の写しをメッシュごとに 1 つ持つ（色の写し own の時は、それに直に入れる）。
 * 透けない（1）なら透けない材質のまま（深度を書く）
 */
function fadeMat(o, m0, a, b, k, own = false) {
  const op = (a ?? 1) + ((b ?? 1) - (a ?? 1)) * k;
  if (op >= 0.999 && !own) {
    // （形態 1 で透ける役を、この形態で透けなくした：写しを透けない材質に）
    if (!m0.transparent) return m0;
  }
  const m = own ? m0 : o.userData.fadeMat?.userData.from === m0 ? o.userData.fadeMat : (o.userData.fadeMat = Object.assign(m0.clone(), { userData: { from: m0 } }));
  return seeAs(m, op < 0.999, op);
}
/** 材質 m を、透ける（op）・透けないにする（透けるかどうかが変わる時は描き方を作り直す） */
function seeAs(m, see, op) {
  if (m.transparent !== see) { m.transparent = see; m.needsUpdate = true; }
  m.opacity = see ? op : 1; m.depthWrite = !see;
  return m;
}

/**
 * 形態 n の見た目を形に焼き込んだ機体の文書（ゲームへ形態 n の模型を書き出す：v2.js exportGame0 の opt.form）。doc は unitDoc() の写し。
 * 自分のパーツのブロックごとに、showForms と同じ置き方（ブロックの真ん中＝削る前の形の箱の中心で r 回し、p ずらす。ミラーの写しは
 * partgeo.js が焼き込んだ形を写すので逆へ動く）を、面で囲った形は面に、ほかは置き方 tf に入れる。色は color に、hide のブロックは除く。
 * boxOf(pc, def)：partgeo.js のブロックの範囲（パーツの座標、pos 込み。ジョイントにつながったブロックは削った後の形：v2.js formBox）。opt.shape：形だけ（色は形態 1 のまま）。光の部品は色ごとに材質が分かれるので、
 * 色を替えると模型の三角形の並びが形態 1 と変わる：ゲームは同じ並びの 2 つの模型の間を頂点ごとに動かす（client/src/models.ts axisMorph）
 */
// opt.shrinkHidden：出さないブロックを除かず、真ん中へ HIDE_S まで縮めて残す（武器の形態 2：形態 1 と同じブロック・同じ並びの三角形にして、
// 書き出しが 2 つの形の間の動き（モーフ）にする。xsengine.js buildWeapon の opt.form2。画面の切り替えも出さない側は縮んで消える）
export const HIDE_S = 0.01;
/** 形態 n も書き出す時の、形態 1 の書き出しの文書：形態 n で動くブロックに動かない印 formAt を付け、形態 n の書き出し（bakeForm の opt.shape）と同じ道
 *  （partgeo.js shapesOf の三角形）で形を作る。面で渡すと書き出しが作り直し、遠くの形（LOD）の頂点の数が形態 n と合わず、ゲームが半ばで差し替えた [2026-12-05、コッフィーラ] */
export function formAtBase(doc, n) {
  const out = structuredClone(doc);
  for (const def of Object.values(out.userParts ?? {})) for (const pc of def?.pieces ?? []) if (drawn(pc) && formOf(pc, n)) pc.formAt = { p: [0, 0, 0], r: [0, 0, 0], s: 1 };
  return out;
}
// 形態 n の f.s（数。書き出しの途中の形だけが持つ：v2.js midDocAt）：出さない・出すの間の大きさ。あれば hide より先に使い、除かない
export function bakeForm(doc, n, boxOf, opt = {}) {
  const out = structuredClone(doc), M = new THREE.Matrix4(), T = new THREE.Matrix4(), c = new THREE.Vector3(), q = new THREE.Quaternion();
  for (const [id, def] of Object.entries(out.userParts ?? {})) {
    if (!Array.isArray(def?.pieces)) continue;
    // 書き出す形（opt.shape）：画面は形態 1 の所の「引く」で削った形を動かす（showForms）。引くブロックは形態 1 の所のまま残し（出さない物も除かない）、
    // 削られる・繰り返し・曲げのブロックは面・置き方を動かさず、形態 1 の形を写しごとに動かす印 formAt を付ける（partgeo.js formPerInst・finalOf）
    const keepCut = pc => !!opt.shape && isSub(pc);
    if (!opt.shrinkHidden) def.pieces = def.pieces.filter(pc => keepCut(pc) || !formOf(pc, n)?.hide || formOf(pc, n).s != null);
    const perInst = opt.shape ? new Set(def.pieces.filter(pc => formOf(pc, n) && formPerInst(def, pc))) : null;
    for (const pc of def.pieces) {
      const f = formOf(pc, n);
      delete pc.forms;
      if (!f || keepCut(pc)) continue;
      if (f.color && !opt.shape) pc.color = f.color;
      const p = f.p ?? [0, 0, 0], r = f.r ?? [0, 0, 0], s = f.s ?? (opt.shrinkHidden && f.hide ? HIDE_S : 1);
      if (!p.some(v => v) && !r.some(v => v) && s === 1) continue;
      if (perInst?.has(pc)) {
        // （印のある回す（seen）：画面と同じく、置いたパーツの伸び S で S⁻¹·R·S にした回りの行列 L を渡す）
        const S = f.seen && !pc.jt && r.some(v => v) ? opt.stretch?.(id) ?? null : null;
        const L = S ? seenTurn(new THREE.Matrix4().makeRotationFromQuaternion(q.setFromEuler(_e.set(r[0] * D, r[1] * D, r[2] * D, 'XYZ'))), S).elements.slice() : null;
        pc.formAt = { p: p.slice(), r: r.slice(), s, ...(L ? { L } : {}) };
        continue;
      }
      // ブロックの座標（パーツの座標から pos を引いた物）で：x' = c + p + R (x − c)
      const pos = pc.pos ?? [0, 0, 0];
      boxOf(pc, def).getCenter(c).sub(new THREE.Vector3(...pos));
      q.setFromEuler(_e.set(r[0] * D, r[1] * D, r[2] * D, 'XYZ'));
      // 印のある回す（seen、issue 1493）：置いたパーツの伸び S（opt.stretch(パーツの id)。画面の showForms と同じ）で S⁻¹·R·S にする（ジョイントにつながったブロックは除く）
      const S = f.seen && !pc.jt && r.some(v => v) ? opt.stretch?.(id) ?? null : null;
      T.makeRotationFromQuaternion(q); if (S) seenTurn(T, S);
      M.makeTranslation(c.x + p[0], c.y + p[1], c.z + p[2]).multiply(T).multiply(new THREE.Matrix4().makeScale(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
      if (S) {
        // （回りがつぶれを持つ：面で囲った形は面を行列で写し、置き方を持つ形は拡大の前の回転 pre も使って置き方にする）
        if (Array.isArray(pc.planes) && !pc.tf) {
          if (pc.suji) pc.suji = moveSuji(pc.suji, M.elements);
          const Li = new THREE.Matrix3().setFromMatrix4(M).invert().transpose(), t = new THREE.Vector3().setFromMatrixPosition(M);
          pc.planes = pc.planes.map(pl => {
            const nr = new THREE.Vector3(pl[0], pl[1], pl[2]).applyMatrix3(Li), l = nr.length() / Math.hypot(pl[0], pl[1], pl[2]) || 1;
            return [nr.x / l, nr.y / l, nr.z / l, (pl[3] + nr.dot(t)) / l, ...pl.slice(4)];
          });
        } else pc.tf = tfFromMatrix(M.clone().multiply(tfMatrix(pc.tf)), pc.tf);
        continue;
      }
      if (Array.isArray(pc.planes) && !pc.tf) {
        // 面 n·x ≤ d → (R n)·x' ≤ s (d − n·c) + (R n)·(c + p)（s：縮める割合。ふだんは 1）
        const cp = new THREE.Vector3(c.x + p[0], c.y + p[1], c.z + p[2]);
        if (pc.suji) pc.suji = moveSuji(pc.suji, M.elements);
        pc.planes = pc.planes.map(pl => {
          const nn = new THREE.Vector3(pl[0], pl[1], pl[2]), nr = nn.clone().applyQuaternion(q);
          return [nr.x, nr.y, nr.z, s * (pl[3] - nn.dot(c)) + nr.dot(cp), ...pl.slice(4)];
        });
      } else {
        const tf = pc.tf ?? {}, tr = tf.r ?? [0, 0, 0];
        const m0 = new THREE.Matrix4().compose(new THREE.Vector3(...(tf.p ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(tr[0] * D, tr[1] * D, tr[2] * D, 'XYZ')), new THREE.Vector3(...(tf.s ?? [1, 1, 1])));
        const tp = new THREE.Vector3(), tq = new THREE.Quaternion(), ts = new THREE.Vector3();
        M.clone().multiply(m0).decompose(tp, tq, ts);
        const e = new THREE.Euler().setFromQuaternion(tq, 'XYZ');
        // （M は回転と等倍の拡大だけなので、拡大の前の回転 pre（issue 1493）はそのまま右に残る）
        pc.tf = { p: tp.toArray(), r: [e.x / D, e.y / D, e.z / D], s: ts.toArray(), ...(Array.isArray(tf.pre) ? { pre: tf.pre.slice() } : {}) };
      }
    }
  }
  // 置いたパーツ 1 つごとの形態（item.forms、issue #810）も焼き込む（issue 1311、テスター Wijick さん 2026-11-28「「置いたパーツ」で形態２を作るために
  // パーツをずらす、回すを行っても反映されていない」：前はブロックの形態 pc.forms だけを焼き、書き出した形態 2 の模型・みんなの機体のスキンには
  // 置いたパーツのずらす・回す・出さない（ジョイントで決まる分も、item.forms に入る）が入らなかった）。
  // 画面と同じ置き方（v2.js applyToGroup）：位置に p を足し、向き（Ry·Rx·Rz）の後ろに r（XYZ）を掛け、出さない時は除く（shrinkHidden の時は縮める）
  if (Array.isArray(out.items)) {
    // 噴射口・炎の点の印（issue 1463）：除く前の items の何番目か（_key）と、この形態で炎を出さないか（noFlame）。書き出しが骨 jet_<n> の extras に
    // key・off として書き、ゲームは形態 1 と形態 2 の同じ key の骨の間で炎を動かす（client/src/models.ts jetMorphOf）。出さない（除いた）噴射口は形態 2 に無い
    // 形態 1 で出さない噴射口（issue 1544）：炎も出さない（off）。縮めて残すので、口の大きさ（骨の extras r）は縮める前の大きさにする（_jetS、unitparts.js）：
    // ゲームは形態 2 の口の大きさとの比で炎を伸ばす（client/src/models.ts jetMorphOf）
    out.items.forEach((it, i) => { it._key = i; if (formOf(it, n)?.noFlame || (n === 1 && formOf(it, 1)?.hide) || (opt.shrinkHidden && formOf(it, n)?.hide)) it.noFlame = true; });   // （縮めて残す出さない噴射口は、炎も出さない）
    if (!opt.shrinkHidden) out.items = out.items.filter(it => !formOf(it, n)?.hide || formOf(it, n).s != null);
    for (const it of out.items) {
      const f = formOf(it, n);
      delete it.forms;
      if (!f) continue;
      const p = f.p ?? [0, 0, 0], r = f.r ?? [0, 0, 0], s = f.s ?? (opt.shrinkHidden && f.hide ? HIDE_S : 1);
      if (n === 1 && f.hide && s !== 1) it._jetS = s;
      if (p.some(v => v)) it.mov = (it.mov ?? [0, 0, 0]).map((v, i) => v + p[i]);
      if (r.some(v => v)) {
        const r0 = it.rot ?? [0, 0, 0];
        q.setFromEuler(_e.set(r0[0] * D, r0[1] * D, r0[2] * D, 'YXZ')).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0] * D, r[1] * D, r[2] * D, 'XYZ')));
        const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
        it.rot = [e.x / D, e.y / D, e.z / D];
      }
      if (s !== 1) it.scal = (it.scal ?? [1, 1, 1]).map(v => v * s);
    }
  }
  return out;
}

// ---- 形態 n を形態 1 に写す（issue 1532、もちゅなさん 2026-12-04 #色々なツールへの要望「形態２の状態を形態１に移せるようにしてほしい」）----
// 形態 1 を形態 n の見た目にする。形態 n（と、そのほかの形態）の見た目は変えない：形態のずれは形態 1 からの差なので、形態 1 が動いた分を
// ほかの形態のずれから引き直す（形態 n は形態 1 と同じになり、ずれは消える）。形態 1 には「出さない」が無いので、形態 n で出さない物は
// 置いたパーツ・ブロックごと除く（形態 3 などで出していても）。下の関数は渡した物を書き換える（v2.js liftForm が写しに使う）
const r4 = v => Math.round(v * 1e4) / 1e4 || 0, r2 = v => Math.round(v * 100) / 100 || 0;
const eulerQ = r => new THREE.Quaternion().setFromEuler(new THREE.Euler((r?.[0] ?? 0) * D, (r?.[1] ?? 0) * D, (r?.[2] ?? 0) * D, 'XYZ'));
const degOf = (q, order = 'XYZ') => { const e = new THREE.Euler().setFromQuaternion(q, order); return [e.x, e.y, e.z].map(v => r2(v / D)); };
const moves = f => !!f && (!!f.hide || (f.p ?? []).some(v => v) || (f.r ?? []).some(v => v));
/** 形態 m のずれ f を整える（0 のずれ・空の形態は書かない：setForm と同じ） */
function putForm(o, m, f) {
  for (const k of ['p', 'r']) if (f[k] && f[k].every(v => !v)) delete f[k];
  const all = { ...(o.forms ?? {}) };
  if (Object.keys(f).length) all[m] = f; else delete all[m];
  if (Object.keys(all).length) o.forms = all; else delete o.forms;
}
/**
 * 置いたパーツ it の形態 n を形態 1 にする（N：形態の数）。形態 n で出さないパーツは false（除く）。
 * 置き方は bakeForm と同じ：位置に p を足し、向き（YXZ）の後ろに r（XYZ）を掛ける。形態 m のずれは p_m − p_n・R_n⁻¹·R_m
 */
export function liftItemForm(it, n, N) {
  dropForm1(it);
  const f = formOf(it, n);
  if (!f) return true;
  if (f.hide) return false;
  const p = f.p ?? [0, 0, 0], qn = eulerQ(f.r), qi = qn.clone().invert();
  if (p.some(v => v)) it.mov = (it.mov ?? [0, 0, 0]).map((v, i) => r4(v + p[i]));
  if ((f.r ?? []).some(v => v)) it.rot = degOf(new THREE.Quaternion().setFromEuler(new THREE.Euler(...(it.rot ?? [0, 0, 0]).map(v => v * D), 'YXZ')).multiply(qn), 'YXZ');
  const old = it.forms ?? {};
  delete it.forms;
  for (let m = 2; m <= N; m++) {
    if (m === n) continue;
    const g = { ...(old[m] ?? {}) }, pm = g.p ?? [0, 0, 0];
    g.p = pm.map((v, i) => r4(v - p[i]));
    g.r = degOf(qi.clone().multiply(eulerQ(g.r)));
    putForm(it, m, g);
  }
  return true;
}
/** ジョイント j の値を、形態 n が 0（形態 1）になるように引き直す。収まる範囲（下限・上限）は新しい値が入るように広げる */
export function liftJoint(j, n, N) {
  const v0 = n > 1 ? clampJointV(j, +(j.v?.[n] ?? 0)) : 0;
  if (!v0) return;
  const v = {};
  for (let m = 2; m <= N; m++) if (m !== n) { const x = r2(clampJointV(j, +(j.v?.[m] ?? 0)) - v0); if (x) v[m] = x; }
  const lo = Math.min(j.min, j.max, ...Object.values(v), 0), hi = Math.max(j.min, j.max, ...Object.values(v), 0);
  j.min = lo; j.max = hi; j.v = v;
}
const clampJointV = (j, v) => Math.max(Math.min(j.min, j.max), Math.min(Math.max(j.min, j.max), Number.isFinite(v) ? v : 0));
/** パーツ def のブロックを形態 n に写せるか：ジョイントの付け根のブロックが形態 n で動く・消える物は写せない（付け根の軸が一緒に回らないので） */
export const canLiftPieces = (def, n, jointsOf) => !(def?.pieces ?? []).some(pc => jointsOf(pc).length && moves(formOf(pc, n)));
/**
 * パーツ def のブロックの形態 n を形態 1 に焼き込む（def を書き換える）。boxOf：partgeo.js のブロックの範囲、stretch：置いた時の伸び（bakeForm の opt.stretch(id)）。
 * 形態 m のずれは、形態 1 の形が M_n で動いた分を引く：M_m·M_n⁻¹ を新しい真ん中 c' の回りの p'・r' に（p' = c + p_m − c' − W'(c + p_n − c')、W' = W_m·W_n⁻¹）。
 * 画面で見た回転の印（seen）は、形態 m か n のどちらかにあれば付ける（片方だけの時はずれが少し違う）。
 * ジョイントでつながったブロックは焼いた後に値を引き直し、ずれを計算し直す（sync：v2-joints.js syncBlockJoints）。
 * shown(pc)：ブロックの形態 1 の画面の色（'#rrggbb'。塗りの役の色を含む）。形態の色は画面では塗りの上に出る（showForms）ので、色を焼くブロックは
 * 塗らない役（role 'keep'）にして形態 n の色のまま見せ、色を持たなかったほかの形態には前の形態 1 の画面の色を書く
 */
export function liftPieces(def, n, N, boxOf, stretch, jointsOf, sync, shown = pc => pc.color ?? null) {
  const ps = def.pieces ?? [], S = stretch?.(def.id) ?? null, cen = pc => boxOf(pc, def).getCenter(new THREE.Vector3());
  for (const pc of ps) dropForm1(pc);
  const keep = ps.filter(pc => !formOf(pc, n)?.hide);
  const plan = keep.map(pc => ({ pc, f: formOf(pc, n), c: cen(pc), color: shown(pc), old: pc.forms ?? {} }));
  const baked = bakeForm({ userParts: { [def.id]: { ...def, pieces: ps } } }, n, boxOf, { stretch }).userParts[def.id].pieces;
  plan.forEach((x, i) => {
    const pc = baked[i];
    if (!x.f) { if (Object.keys(x.old).length) pc.forms = structuredClone(x.old); delete pc.forms?.[n]; if (pc.forms && !Object.keys(pc.forms).length) delete pc.forms; return; }
    if (x.f.color) pc.role = 'keep';
    const c2 = cen(pc), pn = new THREE.Vector3(...(x.f.p ?? [0, 0, 0])), qn = eulerQ(x.f.r);
    for (let m = 2; m <= N; m++) {
      if (m === n) continue;
      const g = { ...(x.old[m] ?? {}) }, pm = new THREE.Vector3(...(g.p ?? [0, 0, 0]));
      const q = eulerQ(g.r).multiply(qn.clone().invert()), seen = !!(g.seen || x.f.seen) && !!S && !x.pc.jt;
      const W = new THREE.Matrix4().makeRotationFromQuaternion(q); if (seen) seenTurn(W, S);
      const t = x.c.clone().add(pn).sub(c2).applyMatrix4(W);
      g.p = x.c.clone().add(pm).sub(c2).sub(t).toArray().map(r4);
      g.r = degOf(q);
      if (seen && g.r.some(v => v)) g.seen = true; else delete g.seen;
      // 色：形態 n の色が形態 1 になる。色を持たなかった形態は、前の形態 1 の色を持つ
      if (x.f.color && !g.color && x.color) g.color = x.color;
      if (g.color && g.color === pc.color) delete g.color;
      putForm(pc, m, g);
    }
  });
  // （並びは入れ替えずに中身を替える：頭のパーツは目次の写し（unitparts.js headRawById）が同じ並びを指す）
  ps.splice(0, ps.length, ...baked);
  for (const pc of baked) for (const j of jointsOf(pc)) liftJoint(j, n, N);
  sync?.(baked);
  // 武器の点（v2-weapon.js、形態 1・2 だけ）：形態 2 の点を形態 1 に（手で持つ所は def.hand）
  if (n === 2 && def.wpts?.[2]) {
    const { hand, ...pts } = def.wpts[2];
    if (pts.muzzle) delete def.wpts[1]?.muzzles;   // （銃口は全部まとめて形態 2 の物に：形態 1 の 2 つ目からを残さない、issue 2304）
    if (Object.keys(pts).length) def.wpts[1] = { ...(def.wpts[1] ?? {}), ...pts };
    if (hand) def.hand = hand.slice();
    delete def.wpts[2];
    if (!Object.keys(def.wpts).length) delete def.wpts;
  }
  return def;
}
/** 塗りの形態ごとの透明度（paint.formAlpha、issue #863）の形態 n を形態 1（paint.alpha）に。ほかの形態は、書いていない役に前の形態 1 の値を書く */
export function liftPaintAlpha(paint, n, N) {
  const fa = paint?.formAlpha?.[n];
  if (!fa) return;
  const old = { ...(paint.alpha ?? {}) }, now = { ...old, ...fa }, op = a => (a != null && a < 1 ? a : 1);
  paint.alpha = now;
  const all = {};
  for (let m = 2; m <= N; m++) {
    if (m === n) continue;
    const f = { ...(paint.formAlpha[m] ?? {}) };
    for (const role of Object.keys(fa)) if (!(role in f)) f[role] = op(old[role]);
    for (const role of Object.keys(f)) if (op(f[role]) === op(now[role])) delete f[role];
    if (Object.keys(f).length) all[m] = f;
  }
  if (Object.keys(all).length) paint.formAlpha = all; else delete paint.formAlpha;
}

// パージで外れるブロック（テスター ポッチャさん 2026-11-20 #色々なツールへの要望「パーツエディタの方でも、パージする設定ほしい」）：
//   pc.purge = true。パーツエディタでブロックに付ける。置いたパーツの「パージで外れる」（item.purge、issue #745）と同じく、
//   ゲーム用に書き出す時のパージで外れた姿（<id>_purged.glb）からは除かれ、「パージ後を見る」で隠れる
/** 機体の文書 doc（unitDoc() の物）に、パージで外れる物（置いたパーツ item.purge・ブロック pc.purge）があるか */
export const hasPurge = doc => (doc.items ?? []).some(it => it.purge) || Object.values(doc.userParts ?? {}).some(d => (d?.pieces ?? []).some(pc => pc.purge));
/**
 * パージで外れた後の機体の文書：doc の写しから、置いたパーツの item.purge と、自分のパーツのブロックの pc.purge を除く。
 * 足すブロックが 1 つも残らないパーツは、そのパーツを置いた物ごと除く（ブロックの印は自分のパーツにだけ付く：カタログのパーツは写しを作って直す）
 */
export function purgedDoc(doc) {
  const out = structuredClone(doc), gone = new Set();
  for (const [id, def] of Object.entries(out.userParts ?? {})) {
    if (!Array.isArray(def?.pieces) || !def.pieces.some(pc => pc.purge)) continue;
    def.pieces = def.pieces.filter(pc => !pc.purge);
    if (!def.pieces.some(pc => pc.op !== 'sub')) gone.add(id);
  }
  out.items = (out.items ?? []).filter(it => !it.purge && !gone.has(it.part));
  return out;
}

// 特殊システムの発動で外れる（issue 1546、もちゅなさん 2026-12-05 #色々なツールへの要望「特殊システム発動でパージする機能を追加して欲しい」）：
//   置いたパーツの item.sysPurge・自分のパーツのブロックの pc.sysPurge。別の模型は作らず、書き出す形の頂点の印 roman の 8 になる（unitparts.js）。
//   ゲームは AXIS の発動・飛行形態に入った時に今の姿勢のまま落とし、その出撃の間は隠す（client/src/roman.ts SYS_PURGE_BIT・world.ts）
/** 特殊システム（AXIS・飛行形態）を持つ XS のある種別：shared/data.ts の XS_LIST の axis と TRANSFORM.units を、client/src/skins.ts editorKindOf の
 *  種別に写した物（飛行の XS はエディタの種別に無い）。tools/syspurgetest.ts が今のデータと同じかを見る */
export const SYS_KINDS = ['a_raid', 'b_raid'];
/** 自分のパーツのどれかのブロックに pc.sysPurge があるか */
export const hasSysPurgeBlock = doc => Object.values(doc.userParts ?? {}).some(d => (d?.pieces ?? []).some(pc => pc.sysPurge));
/** 特殊システムの発動で外れた後の機体の文書（purgedDoc と同じ作り）：置いたパーツの item.sysPurge と、ブロックの pc.sysPurge を除く。
 *  書き出す時、外れる物を除いた体で骨・床を測るのに使う（ロマン砲変形の部品と同じ扱い） */
export function sysPurgedDoc(doc) {
  const out = structuredClone(doc), gone = new Set();
  for (const [id, def] of Object.entries(out.userParts ?? {})) {
    if (!Array.isArray(def?.pieces) || !def.pieces.some(pc => pc.sysPurge)) continue;
    def.pieces = def.pieces.filter(pc => !pc.sysPurge);
    if (!def.pieces.some(pc => pc.op !== 'sub')) gone.add(id);
  }
  out.items = (out.items ?? []).filter(it => !it.sysPurge && !gone.has(it.part));
  return out;
}

// ゲームで形態 2 になる時（テスター ポッチャさん 2026-11-20 #色々なツールへの要望「形態変形状態をチャージ時、特殊システム発動、迫撃砲使用時などの条件が欲しい」）：
//   adj.formWhen = ['sys', 'charge', 'mortar', 'fwdBoost', 'backBoost', 'jump', 'lock', 'sideBoost', 'anyBoost', 'missile'] のうちの選んだ物（書いていなければ ['sys']：今までどおり AXIS の間・飛行形態の間だけ）。
//   機体の文書の adj に持つ（みんなの機体の中央は adj の中の短い文字の並びをそのまま通す：server/central/models.ts cleanUnit）。
//   ゲーム用に書き出す形態 2 の模型（<id>_form2.glb）の xs 節の extras に formWhen として書き、ゲームが自分のスキンで読む
//   （client/src/models.ts createXsFromGltf → inst.formWhen、client/src/world.ts）。どれか 1 つでも当てはまる間、形態 2 になる
export const FORM_WHEN = {
  sys: '特殊システムの間（AXIS の発動中・飛行形態の間）',
  charge: 'チャージ武器を溜めている間',
  mortar: '迫撃砲を撃つ間（構えてから撃ち終えるまで。収束砲も）',
  // （前ブースト中・後ろブースト中・ジャンプ中：ポッチャさん 2026-11-26 #色々なツールへの要望、issue 1211。ゲームの判定は client/src/world.ts の axisMorph の段。
  //   当てはまらなくなっても 0.3 秒は形態 2 のまま：小刻みなブースト・着地の一コマで行ったり来たりしない）
  fwdBoost: '前ブースト中（照準の前へダッシュしている間。地上も空中も）',
  backBoost: '後ろブースト中（照準の後ろへダッシュしている間。地上も空中も）',
  jump: 'ジャンプ中（足が地面を離れてから着地するまで）',
  // （ロックオンしている時：ポッチャさん 2026-11-30 #色々なツールへの要望「機体エディタで、形態の条件に、ロックオン時を追加してほしい」、issue 1411。
  //   赤・白のどちらでも、自分がロックしている間。ゲームはサーバーの印 UF.LOCK で決めるので、ほかの人・BOT の画面でも同じ。
  //   並びの最後に足した：印 formWhenCode のビットの順（client/src/world.ts FORM_WHEN_KEYS）を変えない）
  lock: 'ロックオンしている時（赤・白のどちらでも、自分がロックしている間）',
  // （左右ブースト中・ブースト中（どの向きでも）：ポッチャさん 2026-12-02 #色々なツールへの要望「左右ブースト中と何でもいいからブースト中を追加」、issue 1471。
  //   左右は前・後ろのどちらでもない向き（照準の向きから 60° より横で 120° より前）。当てはまらなくなっても 0.3 秒は形態 2 のまま（前・後ろと同じ）。
  //   ゲームはサーバーの印 UF.DASH で決めるので、ほかの人・BOT の画面でも同じ。並びの最後に足した：印 formWhenCode のビットの順を変えない）
  sideBoost: '左右ブースト中（照準の横へダッシュしている間。地上も空中も）',
  anyBoost: 'ブースト中（どの向きでも。ダッシュしている間。地上も空中も）',
  // （ミサイルの武器を選んでいる間：Wijick さん 2026-12-04 #色々なツールへの要望「体の部位に設置してある武器を、ゲーム内で選択した際に変形するようにしたい」
  //   「ミサイルの武装を選択している間を追加してほしい」。撃たなくても、選んで持ち替えた間ずっと。ミサイルは、ロックして撃つ誘導弾（水中の魚雷も）と、
  //   名前に「ミサイル」とある武器（肩部ミサイルランチャー・ポップミサイルランチャーなど）。ゲームはサーバーの選んだ武器で決めるので、ほかの人・BOT の画面でも同じ。
  //   並びの最後に足した：印 formWhenCode のビットの順を変えない）
  missile: 'ミサイルの武器を選んでいる間（撃たなくても、選んでいる間ずっと。誘導ミサイル・魚雷と、名前に「ミサイル」とある武器）',
  // （ミサイル機の体のミサイル 3 種を、それぞれ選んでいる間：みらさんのエクスフォーキス（2026-12-05 の版）が、肩部を形態 2・背部を形態 3・脚部を形態 4 の
  //   蓋の開閉で作った［みらさん 2026-12-06「背面ミサイルおよび脚部ミサイルのハッチ開閉に対応」、依頼主「確認してリリースしてください」］。ゲームが読むのは形態 2 だけなので、
  //   取り込み（tools/sharexs.ts --merge-forms）で 3 つを形態 2 にまとめ、ブロックごとにこの決まりを付ける。武器の名前はゲームの武器（MISSILER.hatch）。
  //   並びの最後に足した：印 formWhenCode のビットの順を変えない）
  mslShoulder: '肩部ミサイルを選んでいる間（ミサイル機の体のミサイル）',
  mslBack: '背部ミサイルを選んでいる間（ミサイル機の体のミサイル）',
  mslLeg: '脚部ミサイルを選んでいる間（ミサイル機の体のミサイル）',
  // （アンカー系の武器を選んでいる間・水中にいる間・水中ステルスの間：ポッチャさん 2026-12-10 #色々なツールへの要望「機体エディタの形態の条件として、
  //   アンカー系武装選択時、水中に入った時、水中ステルス発動時を追加してほしい」、issue 1709。アンカー系は武器の元がハンドアンカーの物（ハンドアンカー・F型・T型）。
  //   水中は体の真ん中が水面より下（shared/move.ts inWater、サーバーの水中の扱いと同じ）。水中ステルスは発動している間（サーバーの印 GEAR.STEALTH、赤い光の出る間）。
  //   どれもゲームはサーバーから来る物で決めるので、ほかの人・BOT の画面でも同じ。並びの最後に足した：印 formWhenCode のビットの順を変えない）
  anchor: 'アンカー系の武器を選んでいる間（ハンドアンカー。撃たなくても、選んでいる間ずっと）',
  water: '水中にいる間（体の真ん中が水面より下）',
  stealth: '水中ステルスを発動している間',
  // （腕のビーム・ガンを選んでいる間・索敵システムを選んでいる間：わかやまさんのエアラートの形態 3（射撃時の体勢）・形態 4（索敵時）[テスター こひかぐさん 2026-12-19、
  //   依頼主「作り始めて」]。エアラートは形態 2 が飛行形態で、同じ部品が形態 3・4 でも動くので、取り込み（tools/sharexs.ts --extra-forms・tools/formdelta.ts）で
  //   形態 2 の模型に 2 つ目の行き先として入れる（client/src/models.ts formExtraOf）。腕のビーム・ガンは腕から撃つビーム・ライフル系、索敵システムはしゃがむか
  //   変形している間だけ動く武器。ゲームはサーバーの選んだ武器で決める。並びの最後に足した：印 formWhenCode のビットの順を変えない（client/src/models.ts FORM_WHEN_KEYS））
  armGun: '腕のビーム・ガンを選んでいる間（腕から撃つビーム。撃たなくても、選んでいる間ずっと）',
  scan: '索敵システムを選んでいる間（撃たなくても、選んでいる間ずっと）',
  // （背中・肩のキャノンを選んでいる間：Wijick さん 2026-12-23 #色々なツールへの要望「変形の条件の中に「キャノン（背部キャノンを選んでいる間）」を
  //   追加してほしい」、issue 2090。体に背負った砲から撃つ武器（shared/firemark.ts backCannonGun：迫撃砲・榴弾砲・キャノン砲・ロケット砲・肩部360mm・
  //   背負った大砲やガトリング砲）。ゲームはサーバーの選んだ武器で決めるので、ほかの人・BOT の画面でも同じ。
  //   並びの最後に足した：印 formWhenCode のビットの順を変えない（client/src/models.ts FORM_WHEN_KEYS））
  cannon: '背中・肩のキャノンを選んでいる間（撃たなくても、選んでいる間ずっと。手に持つキャノンは入らない）',
};
/** 機体の adj から、形態 2 になる時の並び（知らない物は除く。書いていなければ ['sys']） */
export const formWhenOf = adj => (Array.isArray(adj?.formWhen) ? adj.formWhen.filter(k => k in FORM_WHEN) : ['sys']);

// 形態ごとの「ゲームで形態 n になる時」（Wijick さん 2026-12-06 #色々なツールへの要望「形態2を選んでいるときは「ゲームで形態2になる時」形態３を選んでいるときは
// 「ゲームで形態３になる時」というように…それぞれ個別に条件付けをできるようにしてほしい」）：形態 2 は今までどおり adj.formWhen、形態 3 からは
//   adj.formWhenN = { [n]: [...FORM_WHEN の鍵] }（書いていない形態は、ゲームでは使わない：前に保存した機体は前のまま）。
//   ゲームが読むのは形態 2 の模型 1 つなので、書き出しで、条件のある形態 3・4 の動きを形態 2 の模型へまとめ、その部分の頂点に形態 n の条件の印を付ける
//   （下の mergeGameForms。印の組ごとに別の進みで動く作りは issue 1377 のまま：client/src/models.ts axisMorphOf）。1 つの部分が条件のある 2 つの形態で
//   動く時は、番号の小さい形態の動きだけが入る（書き出しで知らせる：clash）
/** 機体の adj から、形態 n になる時の並び（形態 2 は formWhenOf。形態 3 からは書いていなければ []：ゲームでは使わない） */
export const formWhenNOf = (adj, n) => (n <= 2 ? formWhenOf(adj) : Array.isArray(adj?.formWhenN?.[n]) ? adj.formWhenN[n].filter(k => k in FORM_WHEN) : []);
/** 形態 n になる時を list にする（形態 2 の ['sys'] は書かない、形態 3 からの [] は消す。どの形態にも無くなったら adj.formWhenN ごと消す） */
export function setFormWhenN(adj, n, list) {
  const now = Object.keys(FORM_WHEN).filter(k => list.includes(k));
  if (n <= 2) { if (now.length === 1 && now[0] === 'sys') delete adj.formWhen; else adj.formWhen = now; return; }
  const all = { ...(adj.formWhenN ?? {}) };
  if (now.length) all[n] = now; else delete all[n];
  if (Object.keys(all).length) adj.formWhenN = all; else delete adj.formWhenN;
}
/** ゲームで使う形態（2〜count のうち、条件が 1 つでもある物） */
export const gameForms = (adj, count) => Array.from({ length: Math.max(0, Math.min(FORM_MAX, count) - 1) }, (_, i) => i + 2).filter(n => formWhenNOf(adj, n).length);
/** 書き出しで形態 3 からを形態 2 へまとめるか（条件のある形態 3・4 があるか。無ければ書き出しは前と同じ） */
export const needsFormMerge = (adj, count) => gameForms(adj, count).some(n => n >= 3);
/** 形態 n で x（置いたパーツ・ブロック）が動くか（形態の値がある。ジョイントは別：jointForms） */
const movesIn = (x, n) => { const f = x?.forms?.[n]; return !!f && Object.keys(f).length > 0; };
/** ジョイント j が形態 n で 0 でない値を持つか */
const jointMoves = (j, n) => j?.v?.[n] != null && +j.v[n] !== 0;
/**
 * 書き出しの前に、条件のある形態 3・4 の動きを形態 2 へまとめる（doc の置いたパーツ・自分のパーツのブロックを、その場で書き換える。v2.js exportGame0 が
 * 書き出しの間だけ使い、undo() で元に戻す）。G：ゲームで使う形態（gameForms）。置いたパーツ・ブロックごとに、動く形態のうち G の一番小さい番号 k を選び、
 * k が 3 からなら形態 k の値を形態 2 へ写し（ほかの形態の値は外す）、自分の決まり（formWhen）が無ければ形態 k の条件を付ける。
 * ブロックの決まりは：ブロックの自分の決まり → 置いたパーツの自分の決まり → 形態 k の条件。
 * 戻り：{ undo(), moved: 形態 3 からを写した数, clash: G の 2 つ以上の形態で動く物の名前（番号の小さい形態の動きだけが入る） }
 * prefer：2 つ以上の形態で動く物は、この番号の形態の動きを入れる（番号の小さい形態でなく）。可変機の飛ぶ形（形態 3）を、ブースト中の形態 2 より先に：
 *   ドゥンケルデュレのランドセルの滑り板は形態 2 と形態 3 の両方で動き、形態 2 を選ぶと飛行形態で背中が崩れる（tools/sharexs.ts --form-prefer）
 */
export function mergeGameForms(doc, count, prefer = null) {
  const G = gameForms(doc.adj, count), cond = n => formWhenNOf(doc.adj, n);
  const kept = [];
  const keep = (o, k) => { if (!kept.some(([x, y]) => x === o && y === k)) kept.push([o, k, Object.prototype.hasOwnProperty.call(o, k), structuredClone(o[k])]); };
  const undo = () => { for (const [o, k, had, v] of kept.reverse()) { if (had) o[k] = v; else delete o[k]; } };
  const out = { undo, moved: 0, clash: [] };
  if (!G.some(n => n >= 3)) return out;
  const pick = ns => ns.length ? (prefer != null && ns.includes(prefer) ? prefer : Math.min(...ns)) : null;
  // 形態 k の値を形態 2 へ（形態 1 の決まり forms[1] は残す）
  const collapse = (x, k) => {
    if (k == null || k === 2) return;
    keep(x, 'forms');
    const f1 = x.forms?.[1], fk = x.forms?.[k], nf = { ...(f1 ? { 1: f1 } : {}), ...(fk ? { 2: fk } : {}) };
    if (Object.keys(nf).length) x.forms = nf; else delete x.forms;
    out.moved++;
  };
  const joints = x => {
    for (const j of jointsOn(x)) {
      const kj = pick(G.filter(n => jointMoves(j, n)));
      if (kj == null || kj === 2) continue;
      keep(j, 'v'); j.v = { 2: j.v[kj] };
    }
  };
  const putWhen = (x, list) => { keep(x, 'formWhen'); x.formWhen = list.slice(); };
  const own = x => (Array.isArray(x?.formWhen) ? x.formWhen.filter(k => k in FORM_WHEN) : null);
  const done = new Set();
  for (const it of doc.items ?? []) {
    const fi = G.filter(n => movesIn(it, n)), ki = pick(fi), def = doc.userParts?.[it.part];
    if (fi.length > 1) out.clash.push(it.name ?? it.part);
    const itOwn = own(it);
    if (ki != null && ki >= 3 && !itOwn) putWhen(it, cond(ki));
    collapse(it, ki); joints(it);
    if (!def || done.has(def)) continue;
    done.add(def);
    for (const pc of Array.isArray(def.pieces) ? def.pieces : []) {
      const fp = G.filter(n => movesIn(pc, n)), kp = pick(fp), all = [...new Set([...fp, ...fi])];
      if (all.length > 1) out.clash.push(`${it.name ?? it.part}・${pc.name ?? 'ブロック'}`);
      const k = pick(all);
      if (k != null && k >= 3 && !own(pc) && !(kp == null && !itOwn && ki === k)) putWhen(pc, itOwn ?? cond(k));
      collapse(pc, kp == null ? null : k); joints(pc);   // （置いたパーツが小さい番号の形態で動く時は、ブロックの大きい番号の動きは入れない：clash）
    }
  }
  return out;
}

// 部品・ブロックごとの「ゲームで形態 2 になる時」（issue 1377、ポッチャさん 2026-11-30 #色々なツールへの要望「部品及びブロックごとに、形態の条件を個別に設定できるようにしてほしい
// （一括で選択できる機能も一緒に）」）：置いたパーツ item.formWhen・ブロック pc.formWhen に、機体の adj.formWhen と同じ形の並びを持つ（空の並び＝ゲームでは形態 1 のまま）。
//   書いていない物は今までどおり：ブロックは置いたパーツの決まり、置いたパーツは機体の決まりに従う（ブロック → 置いたパーツ → 機体の順に、先に決めてある物）。
//   ゲームは模型ごと 1 つの進みでなく、頂点ごとの印（書き出しの頂点の属性 _FORMW：決まりの並びの印 formWhenCode、0 は機体の決まりに従う）の組ごとに別の進みで形態 2 へ動かす
//   （client/src/models.ts axisMorphPrep・axisMorphOf、world.ts）。形態 3 からの動きも、書き出しで形態 2 へまとめた物（mergeGameForms）にこの決まりが付く
/** 置いたパーツ・ブロック x の自分の決まり（知らない物は除く。書いていなければ null：上の決まりに従う） */
export const ownWhenOf = x => (Array.isArray(x?.formWhen) ? x.formWhen.filter(k => k in FORM_WHEN) : null);
/** ブロック pc（置いたパーツ it の中）の決まり：ブロック → 置いたパーツ → 機体（adj）の形態 n の条件の順に、先に決めてある物 */
export const effWhenOf = (adj, it, pc = null, n = 2) => ownWhenOf(pc) ?? ownWhenOf(it) ?? formWhenNOf(adj, n);
/** 決まりの並びの印（頂点の属性 _FORMW）：FORM_WHEN の並びの順のビット ＋ 1（0 は「機体の決まりに従う」に取ってある）。null は 0 */
export const formWhenCode = list => (list ? 1 + Object.keys(FORM_WHEN).reduce((a, k, i) => a | (list.includes(k) ? 1 << i : 0), 0) : 0);
/** 置いたパーツ・ブロックの並び xs に、決まり list（null で消す：上の決まりに従う）を付ける */
export function setOwnWhen(xs, list) {
  for (const x of xs) { if (list) x.formWhen = Object.keys(FORM_WHEN).filter(k => list.includes(k)); else delete x.formWhen; }
}
/** 機体の文書 doc（unitDoc() の物）に、自分の決まりを持つ置いたパーツ・ブロックがあるか */
export const hasOwnWhen = doc => (doc.items ?? []).some(it => ownWhenOf(it)) || Object.values(doc.userParts ?? {}).some(d => (d?.pieces ?? []).some(pc => ownWhenOf(pc)));
/**
 * 「ゲームで形態 2 になる時」の欄（置いたパーツ・ブロックの、自分の決まり）。xs：掛ける物（2 つから：まとめて）、shown：値を見せる物、
 * up：上の決まりの名前（'置いたパーツ'・'機体'）、id：欄の印。つなぐのは wireOwnWhen
 */
export function ownWhenHtml(id, xs, shown, up) {
  const own = ownWhenOf(shown), on = new Set(own ?? []), many = xs.length > 1;
  const mixed = many && new Set(xs.map(x => JSON.stringify(ownWhenOf(x)))).size > 1;
  return `<div class="hint" style="margin-top:6px"><b>ゲームで形を変える時</b>（${many ? `選んだ ${xs.length} 個` : 'これ'}だけの決まり。形態 2〜4 のどの形態でも、機体の形態ごとの条件の代わりにこれを使う）${mixed ? '：選んだ物で違う（下は最後に選んだ物の値。変えると全部が同じになる）' : ''}</div>`
    + `<label class="chk"><input type="checkbox" id="${id}Own" ${own ? 'checked' : ''}>${up}の決まりでなく、${many ? 'これらだけ' : 'これだけ'}の決まりにする</label>`
    + `<div id="${id}Keys" ${own ? '' : 'hidden'}>${Object.entries(FORM_WHEN).map(([k, v]) => `<label class="chk"><input type="checkbox" data-owhen="${k}" ${on.has(k) ? 'checked' : ''}>${v}</label>`).join('')}`
    + '<div class="hint">どれか 1 つでも当てはまる間、ゲームの自分のスキンでこの部分が形態 2 から（の動く形態）の形になる。何も選ばなければ、ゲームではこの部分は形態 1 のまま</div></div>';
}
/** ownWhenHtml の欄をつなぐ（root：欄のある要素）。onSet(list | null) */
export function wireOwnWhen(root, id, onSet) {
  const own = root.querySelector(`#${id}Own`), keys = root.querySelector(`#${id}Keys`);
  if (!own || !keys) return;
  const read = () => (own.checked ? Object.keys(FORM_WHEN).filter(k => keys.querySelector(`[data-owhen="${k}"]`).checked) : null);
  own.onchange = () => { keys.hidden = !own.checked; onSet(read()); };
  for (const el of keys.querySelectorAll('[data-owhen]')) el.onchange = () => onSet(read());
}
/** 画面の「条件を選んで見る」：選んだ条件 on（Set。null は全部を今までどおり）で、決まり list の部分が形態 2 になるか */
export const whenMatches = (list, on) => !on || list.some(k => on.has(k));

// 変形の種類（issue 1036、モデレーター Hotaru さん 2026-11-20 #要望用「変形機体がほしいです！地走でも空中でもいいです！」、
// 依頼主「これは作るのであれば、まずXSエディタからです。」）：形態 n（2 から）に「空を飛ぶ形」「地上を走る形」の種類を付ける。
//   adj.formKind = { [n]: 'fly' | 'flyUp' | 'run' }（書いていない形態は種類なし）。機体の文書の adj に持ち（みんなの機体の中央は adj の短い文字をそのまま通す）、
//   ゲーム用に書き出す形態 2 の模型（<id>_form2.glb）の xs 節の extras に formKind として書く。ゲームはまだ読まない（後でゲームの動き方を作る時に読む）。
//   今のゲームの可変機構（shared/data.ts TRANSFORM：人型 ⇔ 飛行形態）では、変形できる XS の自分のスキンの形態 2 が飛行形態の姿になる
//   （client/src/world.ts、issue 932）。その時ゲームは模型ごと体の真ん中を軸に前へ倒す（client/src/models.ts tiltFly）ので、
//   空を飛ぶ形は「立ったまま」作る：エディタの「ゲームの向きで見る」が、同じ倒し方（flyTilt）で見せる
// 空を飛ぶ形・体を倒さない（issue 1201、Wijick さん 2026-11-26 #色々なツールへの要望）：'flyUp'。ゲームの飛行形態の姿になるのは 'fly' と同じだが、
//   ゲームは模型を前へ倒さず（体の軸は立ったまま）、飛行形態の構え（脚をそろえる・腕を頭の上へ：models.ts poseFly）も付けない。作った形のまま飛ぶ。
//   エディタの「ゲームの向きで見る」も倒さない。模型の xs 節の extras.formKind をゲームが読む（client/src/models.ts XsInstance.formKind、world.ts）
export const FORM_KIND = {
  fly: '空を飛ぶ形（ゲームの飛行形態の姿）',
  flyUp: '空を飛ぶ形・体を倒さない（ゲームの飛行形態の姿。立った軸のまま飛ぶ）',
  run: '地上を走る形（ゲームではまだ使わない）',
};
/** 空を飛ぶ形か（前へ倒す 'fly' と、倒さない 'flyUp'） */
export const isFlyKind = k => k === 'fly' || k === 'flyUp';
/** 機体の adj から、形態 n の変形の種類（'fly' | 'flyUp' | 'run'、無ければ null） */
export const formKindOf = (adj, n) => { const k = adj?.formKind?.[n]; return k in FORM_KIND ? k : null; };
/** 形態 n の変形の種類を書き換える（null で消す。どの形態にも無くなったら adj.formKind ごと消す） */
export function setFormKind(adj, n, kind) {
  const all = { ...(adj.formKind ?? {}) };
  if (kind in FORM_KIND && n > 1) all[n] = kind; else delete all[n];
  if (Object.keys(all).length) adj.formKind = all; else delete adj.formKind;
}
/** 種類の無い形態を除いた adj.formKind（形態の数 count より大きい形態の分も除く。保存・書き出しの前に） */
export const formKindsIn = (adj, count) => Object.fromEntries(Object.entries(adj?.formKind ?? {}).filter(([n, k]) => +n > 1 && +n <= count && k in FORM_KIND));
/**
 * 空を飛ぶ形の倒れ：client/src/models.ts tiltFly と同じ式（体の真ん中 mid を軸に前へ 90°、k 0..1 をなめらかに。昇りの角度は 0）。
 * エディタの前は +z（ゲームへは y の回りに 180° 回して書き出す：xsengine.js toGame）ので、ゲームの −z への倒れを +z へ写す。
 * { rx：x 軸の回り（ラジアン）, y, z：組をずらす量 }。mid は足の裏から体の真ん中までの高さ（ゲームは RULES.unitHeight / 2）
 */
export function flyTilt(k, mid) {
  const kk = Math.min(1, Math.max(0, k)), th = (Math.PI / 2) * (kk * kk * (3 - 2 * kk));
  return { rx: th, y: mid - mid * Math.cos(th), z: -mid * Math.sin(th) };   // （体の真ん中 (0, mid, 0) が動かない）
}
