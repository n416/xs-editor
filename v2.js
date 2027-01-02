// 機体エディタ Ver2：全身（頭・上半身・背中・腕・下半身・脚）を、カタログのパーツを置いて組む。
//   ・全身をランダムに組んで当たりを付け、気に入らない部位だけランダムを回す・パーツを入れ替える
//   ・色はパーツではなく機体が持つ（paint.js：役で塗る。「いい感じに塗る」「ビビッドを差す」「塗りの候補」）
//   ・頭は頭の組み立て（xsasm-*.js）のカタログ・置き方・ランダムをそのまま使う。頭のパーツは頭の座標（頭の殻の幅が 0.19 ほど）で持ち、
//     頭の入れ物（headHolder）が首の上へ縮めて置く。頭のパーツの id は、ほかの部位と重ならないよう「h·」を付けて持つ
// 置いたパーツは { part, name, mov, rot, scal } の並びで、塗り・寸法の調整と一緒に localStorage に自動保存する（保存先は前の画面 lowerasm.html と別）。
// パーツは付く骨ごとの入れ物に入れて、ゲームと同じ関節のまわりに動かす（ひじ・ひざは 2 重関節 doublejoint.js、スカートは蝶番で脚に押されて開く skirtpush.js）。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { Store, SAVE_PRE, USER_KEY } from './v2-store.js';
import { LOWER, lowerById, SAMPLES, placementOf, randomLower } from './parts/lower/index.js';
import { UPPER, upperById, UPPER_SAMPLES, placementOfUpper, randomUpper, SHOULDER_AT } from './parts/upper/index.js';
import { pipeDef, randomPipeGen } from './parts/upper/pipegen.js';
import { BACK, backById, BACK_SAMPLES, BACK_GROUP, FX_CAT, DEFAULT_RACK, placementOfBack, nextDockItems, usesDock, canDock, randomBack } from './parts/back/index.js';
import { ARM, armById, ARM_SAMPLES, ARM_CAT, placementOfArm, randomArm } from './parts/arm/index.js';
import { LEG, legById, LEG_SAMPLES, placementOfLeg, randomLeg, LEG_AT } from './parts/leg/index.js';
import { doubleJoint, ELBOW_AXES, KNEE_AXES, BEND, ankleAngle, ANKLE_RANGE } from './doublejoint.js';
import { rotMatrix } from './xsasm.js';
import { mirrorOf, randomHead, placementsFor, headDims } from './xsasm-random.js';
import { PARTS as HEAD_RAW } from './xsasm-parts.js';
import { f1HeadSample } from './parts/index.js';
import { HP, HEAD, FREE, isHead, rawHead, asHead, halfOf, registerUser, unregisterUser, headShell as headShellIn, headPlace as headPlaceIn, unitParts, registerUnit, DECO, DECO_CAT, refreshDecos } from './unitparts.js';
import { XS, VEHICLES, UNIT_M, ROLES, DEFAULTS, shipSeat, gameToEditor } from './xsengine.js';
import { initAi } from './v2-ai.js';
import { AI_SHAPE_KEYS, AI_MOVE_KEYS, engineParts, settleJoints, settledParts, unsettledParts, tireParts, aimDecal, flatEyes, formsOf } from './aiparts.js';
import { initShare, errWhere } from './v2-share.js';
import { stampFrom, joinOrigins, setOrigins, makersOf, originLines, isLegacy, safeText, shapeMark } from './v2-origin.js';   // 自分のパーツの出どころ
import { PART_RECIPES, keptPieces, recipeText, canAsk, SLOT_WORD, HEAD_WHOLE, headWholeText } from './airecipes.js';
import { initPartEdit, cornersOf, planesOf, recallShow, keepShow } from './v2-partedit.js';
import { workKeep } from './v2-work.js';
import { makeWeaponBench } from './v2-weapon.js';
import { FONTS as DECAL_FONTS, DECAL_MAX, DECAL_BYTES, DECAL_TEXT_MAX, newText as newDecalText, readImage as readDecalImage, decalLoad, holderOfHit, spotOf, buildDecals, clearDecals, hideDecals, mergeDecals, GAME_DECAL_MAX, gameDecals } from './v2-decal.js';
import { atlasOf, bakeDecals } from './v2-decalglb.js';
import { FORM_DELAY_MAX, FORM_MAX, FORM_MS, ease as formEase, bakeForm, formAtBase, dropFormIn, formDelayOf, formSpanOf, hasPurge, purgedDoc, hasSysPurgeBlock, sysPurgedDoc, SYS_KINDS, hasForm1, hasForm1Hide, HIDE_S, liftItemForm, liftJoint, canLiftPieces, liftPieces, liftPaintAlpha, FORM_WHEN, formWhenOf, formWhenNOf, setFormWhenN, gameForms, needsFormMerge, mergeGameForms, effWhenOf, ownWhenOf, ownWhenHtml, wireOwnWhen, setOwnWhen, hasOwnWhen, whenMatches, FORM_KIND, formKindOf, setFormKind, isFlyKind, flyTilt, formOf, formsUsed, itemFlame, itemFormAt, itemFormDelta, itemFormsUsed, keepBase, mirrorForms, setForm, showForms, stretchOf } from './v2-forms.js';
import { addMidShapes, midKs } from './v2-midform.js';
import { weldShapes, repackGlb } from './v2-weld.js';
import { KEEP_R, KEEP_MAX, keepCount, paintAt, keepSpheres, markKeep, showKeep, clearKeepView } from './v2-keep.js';
import { geoOf, isSub, disposeStale, instGeosOf, drawn, boxOf as blockBox, drawBoxOf, cuttersOf, flipNames, tfMatrix, tfFromMatrix, soloGeo, inkPc } from './partgeo.js';
import { moveSuji } from './suji-frame.js';
import { freeDef, blockOf, headOf, groupOfPart, isTrackedSet, hasTrackSet, hasTireSet, setLegsDrive, setWheelsDrive, anyLegsDrive, anyWheelsDrive, driveOf, setDrive, DRIVES, holderKey, isHeldPart, isGlowPart, sidedName, freeJoints, atRest, markTurret, BARREL_OTHER, partOf, pivotOfPart } from './freeparts.js';
import { MESHES, ensureMeshes, importModel, applyJoints, ensureJoints, meshToBlocks, openJoints, meshReady, setMeshHost, IMPORT_BONES, rigRequest, installPack, GW_PREFIX } from './meshparts.js';
import { AXIS_GLOW, axisGlowOf, DEFAULT_PAINT, ROLE_LABEL, GLOW_ROLES, colorOf, finishBase, finishOf, setFinish, opacityOf, opacityAt, roleAlphaAt, setFormAlpha, paintFormsUsed, loadPaint, randomPalette, randomVivid, hexToHsl } from './paint.js';
import { buildHull, hullReach } from './hull.js';
import { makeSheet } from './xsbody.js';
import { hull2, pushAngle, bandedOutlines } from './skirtpush.js';
import { fitTiltBoth, tilted, TILT_GRID } from './kneetilt.js';
import { autoFix } from './v2-autofix.js';
import { P, XH, XL, YH, YL, ZH, ZL, box } from './xsasm-lib.js';
import { JET_R, JET, FX_KINDS, FX_WHEN, FX_N, FX_S, fxOf, STOW_KINDS, STOW_FAMILY, STOW_GUN_MAX, stowKindsOf } from './parts/back/jetshield.js';
import { JOINT_KIND, JOINT_RANGE, isSlide, jointsOn, putJoints, jointById, jointRoot, jointKids, jointParent, jointAncestors, jointCycle, jointOrder, jointDelayOf, makeJoint, clampJoint, jointValue, setJointType, jointMotion, kidForm, kidPlace, jointValueAt, blockJointAt, blockLerp, syncBlockJoints, makeJointLinks, jointRowMarks, dropJoint, dropTwinJoints, blockJointPlace, flipPlace, rideHost, newRideKey, tidyRides, remapRides } from './v2-joints.js';
import { BONE_WORDS, boneName, sideBone } from './bonenames.js';
import { own as ownName, jaText } from './words.js';
import { initPoses } from './v2-poses.js';
import { paintHits } from './findhits.js';
/** パーツの名前を画面に出す時：自分のパーツ（★）の名前は人が付けた物なので訳さない（words.js） */
const pn = def => (def?.user ? ownName(def.name) : def?.name);
import { byId, register, boneOf as boneOf0, SIDED, sideOf, hasLink as hasLinkIn, bodyParts, fitItem, jointsOf, kneeAxesOf, SEG, ADJ0, adjSide, SIDE_KEYS, PIVOTS, WRIST_LABEL, HAND_LABEL, wristCentre, blockLabel } from './bodyparts.js';

const $ = s => document.querySelector(s);
const D = Math.PI / 180;
// 保存先（このブラウザの中）。?save=名前 を付けて開くと、別の保存先になる（ふだんの組み立てを触らずに試すため）
// ?skin=<みんなの機体の id>：ゲームのページの見えない窓の中で開かれ、その機体を書き出してゲームへ渡すだけ（下の「ゲームのスキンにする」）。
// ふだんの「つづきから」と自分のパーツには触らない
const SKIN_MODEL = new URLSearchParams(location.search).get('skin');
const SAVE_KEY = 'xsv2.' + (new URLSearchParams(location.search).get('save') ?? (SKIN_MODEL ? 'skin' : 'v1'));
const S = makeSheet();

// 部品の目次（byId）・どの部分か（halfOf：upper・back・lower・arm・leg）・動力パイプの登録（register）は bodyparts.js（機体エディタと共通）
// 頭のパーツ：頭の組み立てのカタログを、id に「h·」を付けて同じ目次に入れる（上半身の襟と id が重なるものがある）
const boneOf = def => (isHead(def?.id) ? 'head' : def?.free ? 'hips' : boneOf0(def));
/** 頭の見本：どれも依頼主が自分で組んだ置き方（顔はこちらで推し量って作らない）。
 *  1 番目は機体エディタ Ver2 で組んだ頭（2026-10-02 に貼ってもらった機体の JSON から）。最初に出る頭もこれ。2 番目は DoGA で組んだ頭。
 *  3 番目は連合の強襲の頭（機体エディタ 1 の形式の頭を部品に分けたもの：parts/peakhelm.js。置き方は元の頭のまま。tools/headgen/e1head.mjs が出す） */
const TALL_HEAVY = [
  { part: 'heavyhelmplain', mov: [0, 0, -0.125], rot: [0, 0, 0], scal: [3, 4.338, 3] }, { part: 'monoeyelens', mov: [0, 0.0573, 0.1279], rot: [0, 0, 0], scal: [2.919, 2.631, 1.509] },
  { part: 'china', mov: [-0.0063, -0.2349, 0.0919], rot: [24, 0, 0], scal: [5.766, 4.764, 4.329] }, { part: 'neckarmor', mov: [0, -0.4311, -0.1772], rot: [0, 0, 0], scal: [2.289, 2.994, 2.289] }];
const HEAD_SAMPLES = { 'バイザーとマスクと耳ブロック': [
  { part: 'headshell', mov: [0, 0, 0.0246], rot: [0, 0, 0], scal: [3.1, 2.999, 2.327] }, { part: 'maska', mov: [0, -0.0698, -0.0898], rot: [0, 0, 0], scal: [3.1, 3.2, 2.2] },
  { part: 'earblock', mov: [-0.2404, 0.0493, 0.0735], rot: [6.5, 14.4, 0], scal: [-1.477, 2.2, 2.2] }, { part: 'earblock', mov: [0.2404, 0.0493, 0.0735], rot: [6.5, -14.4, 0], scal: [1.477, 2.2, 2.2] },
  { part: 'facemask', mov: [0, 0.1525, 0.2419], rot: [-0.4, 0, 0], scal: [1, 1, 1] }, { part: 'neck', mov: [0, -0.4502, -0.05], rot: [0, 0, 0], scal: [1.69, 1.69, 1.69] },
  { part: 'headbandthin', mov: [0, 0.018, 0.0152], rot: [0, 0, 0], scal: [3.1, 3.805, 2.581] }].map(asHead),
  'ひれとクレスト': [
  { part: 'headshell', mov: [0, 0, -0.125], rot: [0, 0, 0], scal: [3.1, 3.2, 2.2] }, { part: 'facemask', mov: [0, 0, 0], rot: [0, 0, 0], scal: [1, 1, 1] },
  { part: 'jawblock', mov: [0, -0.175, -0.175], rot: [10, -180, 0], scal: [2.2, 1.2, 1.3] }, { part: 'fin', mov: [0.3, 0.175, 0], rot: [-20, 10, -110], scal: [1, 1, 1] },
  { part: 'fin', mov: [-0.3, 0.175, 0], rot: [-20, -10, 110], scal: [-1, 1, 1] }, { part: 'crest', mov: [0, 0.3, 0.025], rot: [20, 0, 0], scal: [1, 1, 0.6] }].map(asHead),
  '強襲の頭（ひさしとトサカ）': [
  { part: 'peakhelm', mov: [0, 0, -0.125], rot: [0, 0, 0], scal: [3, 3.1, 2.2] }, { part: 'peakcheek', mov: [0.1035, -0.0722, 0.0079], rot: [0, 0, 0], scal: [3, 3.1, 2.2] },
  { part: 'peakcheek', mov: [-0.1035, -0.0722, 0.0079], rot: [0, 0, 0], scal: [-3, 3.1, 2.2] }, { part: 'earsensor', mov: [0.2871, 0.0273, -0.1371], rot: [0, 0, 0], scal: [3, 3.1, 2.2] },
  { part: 'earsensor', mov: [-0.2871, 0.0273, -0.1371], rot: [0, 0, 0], scal: [-3, 3.1, 2.2] }, { part: 'crestblade', mov: [0, 0.5276, -0.147], rot: [0, 0, 0], scal: [3, 3.1, 2.2] },
  { part: 'browplate', mov: [0, 0.2331, 0.1812], rot: [0, 0, 0], scal: [3, 3.1, 2.2] }, { part: 'neckblocks', mov: [0, -0.4579, -0.0539], rot: [0, 0, 0], scal: [3, 3.1, 2.2] }].map(asHead),
  // F1 型：取り込んだ機体の頭の組み方そのまま（parts/f1.js の sample。tools/partimport.mjs が書く）
  'F1 型': f1HeadSample.map(asHead),
  // 重装の頭を縦に伸ばした頭（2026-10-05 に貼ってもらった頭の部品の並びから。置き方は元のまま：殻の幅を 3 として戻した）。モノアイあり・なし
  '重装の頭（高いドームとモノアイ）': TALL_HEAVY.map(asHead),
  '重装の頭（高いドーム・モノアイなし）': TALL_HEAVY.filter(it => it.part !== 'monoeyelens').map(asHead) };
const randomHeadV2 = () => randomHead(Math.random, HEAD_RAW).map(asHead);
/** いくつでも付けられる部位（カタログを押すと増える）。ほかの部位は 1 つだけ（押すと、置いてある同じ部位のパーツと入れ替わる）。
 *  左右の対は、左右で 1 組。オーブ・挿せるタンクは収納口の数まで増える */
const MULTI = new Set(['タイヤ', '噴射口', 'ベルト', '腰の筒', '動力パイプ', '胸の飾り', '胴の動力パイプ', '肩の動力パイプ', 'バックパックの装備', '翼の装備', 'エフェクト（光）', '前腕の飾り', '顔', '飾り', 'トサカ', 'アンテナ（額）', 'アンテナの中央（額）', '首当て', '胸の増加装甲', '肩の増加装甲', '前腕の増加装甲', 'すねの増加装甲']);   // （首当ては首に足して付ける。首と同じ部位にしていたら、首当てを選ぶと首が外れた）
const isMulti = def => MULTI.has(def.cat);
const TRACK_CAT = 'キャタピラ';
// 「1 つだけの部位も足す」（issue #185、テスター 静流りおさん 2026-11-05「いくつも付けたい」）：入れると、1 つだけの部位も入れ替えずに足して置く（同じ所に置いたものは 4 cm ずつ下へずれる）。
// 足したものは、移動のつまみか「付ける骨」で好きな所へ。入り切りはこの画面を開いた人のブラウザだけで覚える
const ADD_MORE_KEY = 'xsv2.addMore';
const addMore = () => !!document.querySelector('#addMore')?.checked;
let addMoreLabel = () => {};
/** 1 つだけの部位：置いてある同じ部位（同じ部分の、同じ部位名）のパーツを外す。外したパーツを返す（置き方を次のパーツへ写す：carryPlace） */
function dropSameCat(def) {
  const half = halfOf(def.id);
  return dropItems(it => halfOf(it.part) === half && byId[it.part]?.cat === def.cat);
}
/** 当てはまる置いたパーツを外して返す */
function dropItems(test) {
  const out = items.filter(test);
  if (out.length) { items = items.filter(it => !test(it)); selected = -1; }
  return out;
}
/**
 * 入れ替え：外したパーツ old の位置・角度・大きさを、これから置くパーツ add に写す（issue 1858、テスター ポッチャさん 2026-12-14「元の位置、角度、拡大を参照して配置してほしい」）。
 * homeOf(外したパーツ)：そのパーツを、今カタログで押したら置く所（add と同じ並び）。add と同じなら、置き方をそのまま写す（頭のほかの部位はみなこれ）。
 * 違う時（頭のパーツは、形ごとに殻に合わせた位置・倍率で置く）は、決まった所から動かした分（ずれ・回した分・倍率の比）だけを写す。
 * 左右の対は、それぞれの側の物から。片側しか置いていなければ、もう片側はその鏡像。同じ側に 2 つ以上ある時（足した物）は、先に置いた物から
 */
function carryPlace(add, old, homeOf = () => add) {
  if (!old.length) return;
  const homes = homeOf(old[0]);
  if (homes.length !== add.length) return;   // （左右の対と 1 つの物：決まった所に置く）
  const left = old.slice(), take = f => { const i = left.findIndex(f); return i < 0 ? null : left.splice(i, 1)[0]; };
  const flipped = v => v.scal[0] < 0;
  // 鏡像の向き（拡大の x の符号）で左右を決める：真ん中を越えて動かしたパーツも、元の側のまま
  const from = homes.map(h => take(it => flipped(it) === flipped(h)));
  if (add.length === 2) {
    homes.forEach((h, k) => { from[k] ??= take(it => sideOf(it) === sideOf(h)); });
    if (!from[0] && from[1]) from[0] = mirrorOf(from[1]); else if (from[0] && !from[1]) from[1] = mirrorOf(from[0]);
  } else from[0] ??= left[0];
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6), quat = rot => new THREE.Quaternion().setFromRotationMatrix(rotMatrix(rot));
  add.forEach((to, k) => {
    const o = from[k], h = homes[k], t = { mov: to.mov.slice(), rot: to.rot.slice(), scal: to.scal.slice() };
    if (!o) return;
    to.mov = near(h.mov, t.mov) ? o.mov.slice() : t.mov.map((v, i) => round(v + o.mov[i] - h.mov[i], 4));
    to.scal = near(h.scal, t.scal) ? o.scal.slice() : t.scal.map((v, i) => round(h.scal[i] ? v * o.scal[i] / h.scal[i] : v, 3));
    if (o.tilt) to.tilt = o.tilt;   // （ひざ当てを自動で倒した分の覚え）
    if (near(h.rot, t.rot)) { to.rot = o.rot.slice(); return; }
    if (near(h.rot, o.rot)) return;   // 回していない
    const e = new THREE.Euler().setFromQuaternion(quat(o.rot).multiply(quat(h.rot).invert()).multiply(quat(t.rot)), 'YXZ');
    to.rot = [round(e.x / D, 1), round(e.y / D, 1), round(e.z / D, 1)];
  });
}
// 塗り（paint.js）：機体が持つ色の組とビビッド
let paint = DEFAULT_PAINT();
const placeOf = def => (def.free ? { mov: [0, 0, 0], pair: false } : { head: () => ({ mov: [0, 0, 0], pair: false }), weapon: () => ({ mov: [0, 0, 0], pair: false }), upper: placementOfUpper, back: d => placementOfBack(d, items), arm: placementOfArm, leg: placementOfLeg, lower: placementOf }[halfOf(def.id)](def));
/** 寸法の調整で上半身と一緒に動く部分（上半身・背中と腕） */
const withUpper = id => ['upper', 'back', 'arm'].includes(halfOf(id));

let items = [];
let unitName = '', saveId = '', savedHash = '';
// ほかの人の「みんなの機体」を開いた機体：その作品の id（保存・投稿・ファイルにも残す）。この印のある機体は .glb に書き出せない
// [依頼主 2026-12-22「開いたものもglb出力はできないように」]。自分の作品を開いた時・新しく始めた時は空
let lockGlb = '';
const glbRefused = box => { if (!lockGlb) return false; (box ?? $('#gameOut')).textContent = 'ほかの人の「みんなの機体」から開いた機体は、.glb に書き出せません。'; return true; };   // 今の機体の名前・保存先（保存した機体の id）・保存したときの形（機体の保存と読み込み）
let selected = -1;
let groups = [];   // items と同じ並びの Group

// ---- 3D ----
const canvas = $('#view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14161a);
const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
const orbit = new OrbitControls(camera, canvas);
const AT = new THREE.Vector3(0, 1.9, 0);
const WEAPON_CAT = '手持ちの武器';
let shipNow = '', viewDist = 5.6, kindSig = 'xs', XS_GAME_IDS = null;   // 艦を開いている間：その種類（battleship / assault）と、向きのボタンの距離
scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a2d33, 0.9));
const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(1.2, 2.6, 1.6); scene.add(key);
const fill = new THREE.DirectionalLight(0x8fb3ff, 0.5); fill.position.set(-1.5, 1.2, -1); scene.add(fill);
const hemi = scene.children.find(o => o.isHemisphereLight);
// 「影を消す」の時だけ点ける、主の光の反対側と下からの光（issue 1204：反対側が暗くて作りづらい。エディタの見た目だけで、ゲームの中の見え方は変えない）
const back = new THREE.DirectionalLight(0xffffff, 0); back.position.set(-1.2, 1.4, -1.6); scene.add(back);
const under = new THREE.DirectionalLight(0xffffff, 0); under.position.set(0.4, -2, 0.6); scene.add(under);
const grid = new THREE.GridHelper(2, 20, 0x2c3038, 0x22252b); scene.add(grid);
const guideGroup = new THREE.Group(); scene.add(guideGroup);   // 艦のガイド（ゲームで決まっている大きさと場所。書き出さない）
const root = new THREE.Group();
// （空を飛ぶ形を「ゲームの向きで見る」時だけ、描く間だけ前へ倒す組：issue 1036、v2-forms.js flyTilt。描き終えたら元に戻すので、ほかの計算はいつも立った形）
const flyGroup = new THREE.Group(); scene.add(flyGroup); flyGroup.add(root);
const gizmo = new TransformControls(camera, canvas);
gizmo.setSize(0.8);
// 「武器を作る」の欄（v2-weapon.js）：持っている武器の点（握り・銃口・刃の根元・刃の先）・元の武器の点線の箱・武器だけを見る
const bench = makeWeaponBench({
  get gizmo() { return gizmo; }, get orbit() { return orbit; }, get camera() { return camera; }, byId,
  items: () => items, groups: () => groups, form: () => formNow,
  own: i => { const it = items[i]; if (!it) return null; const d = byId[it.part]; if (d?.user) return d; const c = makeUserCopy(d); keepUser(c); it.part = c.id; return c; },
  persist: () => persistUser(), save: () => save(), rebuild: () => rebuild(), note: (t, w) => note(t, w), fire: list => fireInTurn(list),
  side: () => ($('#gameId').value[0] === 'b' ? 'b' : 'a'),
});
gizmo.addEventListener('dragging-changed', e => { orbit.enabled = !e.value; if (!PE.active() && gizmo.object?.userData.wpt) { if (!e.value) bench?.onDragEnd(); return; } if (PE.active()) { if (!e.value) PE.onDragEnd(); return; } if (e.value) { if (gizmo.object === pivot) pivotStart(); return; } save(); rebuild(); });
gizmo.addEventListener('objectChange', () => { if (PE.active()) { PE.onGizmoChange(); return; } if (bench?.onGizmo()) return; if (gizmo.object === pivot) { pivotMove(); return; } if (selected >= 0) { readBackFromGroup(items[selected], gizmo.object); applyToGroup(items[selected], groups[selected]); fillFields(); } });
scene.add(gizmo);

/** 関節のまわりに回す入れ物：outer は関節の位置で回り、inner は元の座標（中の物は立った姿勢の世界の座標のまま置く） */
function joint(parent, p) {
  const outer = new THREE.Group(), inner = new THREE.Group();
  outer.position.set(...p); inner.position.set(-p[0], -p[1], -p[2]);
  outer.add(inner); parent.add(outer);
  return { outer, inner, at: p.slice() };
}
const torsoJ = joint(root, [0, S.belly.y, 0]);
const headJ = joint(torsoJ.inner, [0, S.neck.y, 0]);   // 自由な部品（機体エディタの形式）の頭：首の付け根で回る。中は体の座標のまま
// 頭の入れ物：頭のパーツは頭の座標のまま入れ、入れ物が首の上へ縮めて置く（placeHead）。首の関節の中に入れ、ゲームの首と同じく首の付け根で回る（issue 1328）
const headHolder = new THREE.Group(); headJ.inner.add(headHolder);
// 頭のパーツのうち部位「首」の物：頭と同じ置き方で、胴に付く（首と一緒には回らない）。ゲームの書き出しと同じ（unitparts.js unitParts：首は骨 torso。issue 1362）
const neckHolder = new THREE.Group(); torsoJ.inner.add(neckHolder);
const armJ = { l: joint(torsoJ.inner, SHOULDER_AT), r: joint(torsoJ.inner, [-SHOULDER_AT[0], SHOULDER_AT[1], SHOULDER_AT[2]]) };
// 肩アーマーの骨（issue 1376）：胴に付き、腕と同じ肩の点で回る。腕の回りをそのまま受け、その上に「肩アーマー」のつまみの分だけ回る
const shoulderJ = { l: joint(torsoJ.inner, SHOULDER_AT), r: joint(torsoJ.inner, [-SHOULDER_AT[0], SHOULDER_AT[1], SHOULDER_AT[2]]) };
const ELBOW = s => [s * (SHOULDER_AT[0] + 0.13), SHOULDER_AT[1] - 0.55, 0];
const foreJ = { l: joint(armJ.l.inner, ELBOW(1)), r: joint(armJ.r.inner, ELBOW(-1)) };
const up = (p, d) => [p[0], p[1] + d, p[2]];
const elbowJ = { l: joint(armJ.l.inner, up(ELBOW(1), ELBOW_AXES[0])), r: joint(armJ.r.inner, up(ELBOW(-1), ELBOW_AXES[0])) };   // 節は上の軸 P1 のまわり
const KNEE = s => [s * LEG_AT[0], LEG_AT[1], LEG_AT[2]];
const legJ = { l: joint(root, [S.hip.x, S.hip.y, 0]), r: joint(root, [-S.hip.x, S.hip.y, 0]) };
const kneeJ = { l: joint(legJ.l.inner, up(KNEE(1), KNEE_AXES[0])), r: joint(legJ.r.inner, up(KNEE(-1), KNEE_AXES[0])) };
const shinJ = { l: joint(legJ.l.inner, KNEE(1)), r: joint(legJ.r.inner, KNEE(-1)) };
const ANKLE = s => [s * LEG_AT[0], LEG_AT[1] - 0.87, LEG_AT[2]];   // 足首（ひざの中心の 0.87 下）
const footJ = { l: joint(shinJ.l.inner, ANKLE(1)), r: joint(shinJ.r.inner, ANKLE(-1)) };
/** 姿勢で回る関節の全部（立った姿勢の置き方を出す：parentWorld） */
const JOINTS = [torsoJ, headJ, ...[armJ, shoulderJ, foreJ, elbowJ, legJ, kneeJ, shinJ, footJ].flatMap(j => [j.l, j.r])];
const itemsIn = { head: headHolder, neck: neckHolder, headw: headJ.inner, foot_l: footJ.l.inner, foot_r: footJ.r.inner, hips: root, torso: torsoJ.inner, arm_l: armJ.l.inner, arm_r: armJ.r.inner, shoulder_l: shoulderJ.l.inner, shoulder_r: shoulderJ.r.inner, elbow_l: elbowJ.l.inner, elbow_r: elbowJ.r.inner, fore_l: foreJ.l.inner, fore_r: foreJ.r.inner,
  leg_l: legJ.l.inner, leg_r: legJ.r.inner, knee_l: kneeJ.l.inner, knee_r: kneeJ.r.inner, shin_l: shinJ.l.inner, shin_r: shinJ.r.inner,
  shield: foreJ.l.inner };   // 付ける骨「盾」の部品：左の前腕と一緒に動く（ゲームでは、その XS の盾として左手に持つ。盾の欄）
/** 関節の入れ物の位置を p に（回る中心も p） */
const moveJoint = (j, p) => { j.at = p.slice(); j.outer.position.set(...p); j.inner.position.set(-p[0], -p[1], -p[2]); };

const hullGeo = planes => {
  const h = buildHull(planes, { reach: hullReach(planes) });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(h.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(h.normals, 3));
  return g;
};
// ブロックの形は partgeo.js（面で囲った形・押し出し・回転体。「引く」ブロックに削られた後の形）
const MATS = new Map();
// 光る部品（glow）は自分の色で光り、透ける部品（opacity）は奥が見える（光の翼・オーラ・リボン・虫の羽）。塗りの役の透明度（paint.alpha、issue #746）も同じ
const material = (pc, def) => {
  // 自由な部品（機体エディタの形式）は、塗りではなく自分の色・質感。光るかどうかは名前からも決まる
  const free = !!(def?.free || def?.deco), glow = free ? !!isGlowPart(pc) : !!pc.glow;   // （武器の飾りも、武器の色・質感のまま）
  const c = free && !pc.role ? pc.color ?? '#c3c9d2' : colorOf(pc, def?.cat ?? '', paint), op = free && !pc.role ? pc.opacity ?? null : opacityOf(pc, paint), fin = finishOf(pc, paint, free);   // （fin：塗りの役の質感、issue #2134）
  const metal = fin ? fin.metal : free ? pc.metal ?? 0.55 : glow ? 0 : 0.45, rough = fin ? fin.rough : free ? pc.rough ?? 0.38 : 0.5, k = `${c}|${glow ? 1 : 0}|${op ?? 1}|${metal}/${rough}`;
  if (!MATS.has(k)) MATS.set(k, new THREE.MeshStandardMaterial({ color: c, metalness: metal, roughness: rough, side: THREE.DoubleSide,
    ...(glow ? { emissive: c, emissiveIntensity: 0.85 } : {}), ...(op != null ? { transparent: true, opacity: op, depthWrite: false } : {}) }));
  return MATS.get(k);
};
/** スジボリの溝の面（partgeo.js の geo.userData.ink：墨の色ごと）を、ブロックのメッシュ m の子に付け直す。子は userData.pc を持たない（ink の印だけ）。
 *  形か色が変わるたびに呼ぶ */
function syncInk(m) {
  const list = m.geometry.userData.ink ?? [], was = m.children.filter(c => c.userData.ink);
  was.slice(list.length).forEach(c => m.remove(c));
  list.forEach((k, i) => {
    const mat = material(inkPc(m.userData.pc, k.color), m.userData.def), c = was[i] ?? new THREE.Mesh(k.geo, mat);
    c.geometry = k.geo; c.material = mat; Object.assign(c.userData, { index: m.userData.index, noHit: true, ink: true });
    if (!was[i]) m.add(c);
  });
}

/** 置いた部品 1 個 → three の Group（mov・rot・scal を持つ）。蝶番のある piece は、蝶番の軸に置いた子の Group（hinges）に入れる。
 *  部品の中に、ほかの骨に付く piece があれば（すねの部品：中身は骨 shin、ひざの関節の節は骨 knee）、その骨ごとの別の Group（userData.extra）に入れる */
// ---- 取り込んだ形（GLB のスキン。meshparts.js）：骨ごとの形に分けて、骨の入れ物へ入れる ----
const MESH_MATS = new Map(), BONE_GEOS = new WeakMap();
const meshMat = (pc, entry) => {
  const k = `${entry.texId}|${pc.color}|${pc.metal}|${pc.rough}`;
  if (!MESH_MATS.has(k)) MESH_MATS.set(k, new THREE.MeshStandardMaterial({ map: entry.tex ?? null, color: entry.tex ? 0xffffff : pc.color ?? '#c8ccd4', metalness: pc.metal ?? 0.3, roughness: pc.rough ?? 0.6, side: THREE.DoubleSide }));
  return MESH_MATS.get(k);
};
/** 形を、骨ごとの形（同じ頂点を使い、三角形だけ分ける）に。関節で切り分けた形は、三角形がどれも 1 本の骨に付いている。切り分けていない形（骨付きで読んだまま）は、まるごと 1 つ（-1） */
function boneGeos(geo) {
  if (BONE_GEOS.has(geo)) return BONE_GEOS.get(geo);
  const out = new Map(), SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight, I = geo.index.array, P = geo.attributes.position, v = new THREE.Vector3();
  let rigid = !!SI;
  if (rigid) for (let i = 0; i < SW.count; i += 53) if (SW.getX(i) < 0.999) { rigid = false; break; }
  if (!rigid) out.set(-1, geo);
  else {
    const lists = new Map();
    for (let t = 0; t < I.length; t += 3) { const b = SI.getX(I[t]); (lists.get(b) ?? lists.set(b, []).get(b)).push(I[t], I[t + 1], I[t + 2]); }
    for (const [b, idx] of lists) {
      const g = new THREE.BufferGeometry(), box = new THREE.Box3();
      for (const [n, a] of Object.entries(geo.attributes)) g.setAttribute(n, a);
      g.setIndex(idx);
      for (const i of idx) box.expandByPoint(v.fromBufferAttribute(P, i));
      g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      out.set(b, g);
    }
  }
  BONE_GEOS.set(geo, out);
  return out;
}
const applyTf = (o, pc) => { const tf = pc.tf ?? {}, r = tf.r ?? [0, 0, 0]; o.position.set(...(tf.p ?? [0, 0, 0])); o.rotation.set(r[0] * D, r[1] * D, r[2] * D, 'XYZ'); o.scale.set(...(tf.s ?? [1, 1, 1])); };
/** 形が読み込まれた・切り分けが変わった：置いたパーツを作り直す（続けて何度も来るので、次の描画のときにまとめて） */
let meshDirty = false;
setMeshHost({
  note: (t, w) => note(t, w),
  loaded: id => { for (const def of FREE) for (const pc of def.pieces) if (pc.mesh === id && pc.joints) applyJoints(pc); meshDirty = true; redrawThumbs(id); },
  changed: () => { meshDirty = true; },
  closed: () => { persistUser(); meshDirty = true; if (PE.active()) PE.touch(); else save(); },
});
/** その側の股の幅（寸法の調整。外へ正、issue 1383） */
const hipOf = s => adjSide(adj, s).hip || 0;
/** 標準の骨格の股関節（股の幅の分、外へ） */
const hipAt = (s, sg) => [sg * (S.hip.x + hipOf(s)), S.hip.y, 0];
/** 自由な機体（置いたまま）の骨が回る中心を、機体エディタと同じ決め方で出して、関節の入れ物を動かす。無ければ標準の骨格 */
function placeFreeJoints() {
  const i = items.findIndex(it => byId[it.part]?.free && !byId[it.part].tab && atRest(it));
  if (i < 0 || !groups[i]) { moveJoint(torsoJ, [0, S.belly.y, 0]); moveJoint(headJ, [0, S.neck.y, 0]); for (const [s, sg] of [['l', 1], ['r', -1]]) moveJoint(legJ[s], hipAt(s, sg)); return; }
  const g = groups[i], pieces = [], rigs = [];
  for (const t of [g, ...g.userData.extra.values()]) for (const o of t.children) {
    if (!o.isMesh || !o.userData.pc) continue;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    if (o.geometry.boundingBox.isEmpty()) continue;
    o.updateMatrix();
    pieces.push({ bone: o.userData.ebone ?? 'torso', box: o.geometry.boundingBox.clone().applyMatrix4(o.matrix), pc: o.userData.pc });
  }
  for (const pc of byId[items[i].part].pieces) if (pc.kind === 'mesh' && pc.rig && MESHES.has(pc.mesh)) rigs.push({ rig: pc.rig, M: tfMatrix(pc.tf) });
  if (!pieces.length) return;
  const at = freeJoints(pieces, rigs), P = n => at[n].toArray();
  // 自由な部品が形を持つ骨だけ、その決め方の位置へ動かす。持たない骨（上半身と太ももだけの部品に、カタログのすね・足を付けた時のすね・足首など）は、
  // freeJoints の推測（すねの部品が無ければ太ももの 1/4 下、足が無ければ部品全体の下の端）ではなく、標準の骨格の位置のまま。
  // 推測の足首はひざより上に来ていて、ひざを曲げると足がすねから離れた（issue #90）
  const has = new Set(pieces.map(p => p.bone)), carried = n => has.has(n) || rigs.some(r => Array.isArray(r.rig?.[n]));
  moveJoint(torsoJ, carried('torso') ? P('torso') : [0, S.belly.y, 0]); moveJoint(headJ, carried('head') ? P('head') : [0, S.neck.y, 0]);
  for (const [s, sg] of [['l', 1], ['r', -1]]) {
    if (carried('arm_' + s) || carried('shoulder_' + s)) { moveJoint(armJ[s], P('arm_' + s)); moveJoint(shoulderJ[s], P('arm_' + s)); }
    if (carried('forearm_' + s)) { moveJoint(foreJ[s], P('forearm_' + s)); moveJoint(elbowJ[s], P('forearm_' + s)); }
    moveJoint(legJ[s], carried('leg_' + s) ? P('leg_' + s) : hipAt(s, sg));
    if (carried('shin_' + s)) { moveJoint(shinJ[s], P('shin_' + s)); moveJoint(kneeJ[s], P('shin_' + s)); }
    if (carried('foot_' + s)) moveJoint(footJ[s], P('foot_' + s));
  }
}
/**
 * 首の関節（headJ）の回る中心を、ゲーム用に書き出した模型の head の骨と同じ所に置く（issue 1362：WonD さん 2026-11-29「関節位置が違いそうです」。
 * 前は標準の骨格の [0, S.neck.y, 0] のままで、測ると .glb の head の骨から 18〜52 cm 離れていた：tools/v2neckpivottest.ts）。
 * 決め方は xsengine.js jointPositions の head と同じ：回転の中心が「頭」のブロック（「自動」で名前が「首」）があれば、その 1 つずつの真ん中の平均。
 * 無ければ、頭と一緒に回る物（首の関節の中の形）の箱の、いちばん下の高さ・前後の真ん中（左右は 0）。どちらも無い（仮の頭だけ）なら標準の骨格のまま。
 * 首の長さ・頭の前後・頭の大きさの調整、脚の長さで体が上がった分は、置いた形に入っているので付いてくる。
 * 測るのは立った姿勢で（関節の回りを一度外して測り、戻す）。座標は体（root）の中
 */
const POSE_JOINTS = () => [torsoJ, headJ, ...['l', 'r'].flatMap(s => [armJ[s], shoulderJ[s], foreJ[s], elbowJ[s], legJ[s], kneeJ[s], shinJ[s], footJ[s]])];
function placeHeadJoint() {
  const js = POSE_JOINTS(), keep = js.map(j => [j.outer.quaternion.clone(), j.outer.position.clone()]);
  for (const j of js) { j.outer.quaternion.identity(); j.outer.position.set(...j.at); }
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert(), M = new THREE.Matrix4(), v = new THREE.Vector3();
  // （形の頂点を体の座標へ移した、ぴったりの箱。書き出しも、置き方を焼いた形の箱で決める。回した形の箱を移すと箱が膨らみ、jg2 の頭で 4 cm 下へずれた）
  const boxOf = o => { const P = o.geometry.attributes.position; if (!P?.count) return null; M.multiplyMatrices(toRoot, o.matrixWorld); const b = new THREE.Box3();
    for (let i = 0; i < P.count; i++) b.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(M)); return b; };
  // （書き出しは、パージで外れる物・ロマン砲変形の物を除いた体で関節を決める：exportGame0 の body。ここでも数えない）
  const off = new Set();
  items.forEach((it, i) => { const g = groups[i]; if (!g || !(it.purge || it.roman || it.sysPurge)) return; for (const t of [g, ...g.userData.extra.values()]) t.traverse(o => off.add(o)); });
  const counts = o => o.isMesh && o.userData.pc && !o.userData.pc.purge && !o.userData.pc.sysPurge && !off.has(o);
  // 回転の中心が「頭」のブロック（xsengine.js pivotOf と同じ：「自動」なら名前「首」）。体のどこにあっても数える。
  // 頭のパーツのブロックは、部位「首」のパーツの「頭」の物だけ（書き出す時、unitparts.js unitParts がほかの頭のブロックを「なし」にし、名前に「頭・」を付ける）
  const pivotHead = (pc, o) => {
    for (let p = o; p && p !== root; p = p.parent) if (p === headHolder || p === neckHolder) return p === neckHolder && pc.pivot === 'head';
    return pc.pivot === 'head' || ((!pc.pivot || pc.pivot === 'auto') && /^首$/.test(pc.name ?? ''));
  };
  const hubs = [];
  root.traverse(o => { if (counts(o) && pivotHead(o.userData.pc, o)) { const b = boxOf(o); if (b) hubs.push(b.getCenter(new THREE.Vector3())); } });
  // 頭と一緒に回る物：首の関節の中の形（頭の入れ物・自由な部品の頭）
  const head = new THREE.Box3();
  headJ.outer.traverse(o => { if (!counts(o)) return; const b = boxOf(o); if (b) head.union(b); });
  for (let i = 0; i < js.length; i++) { js[i].outer.quaternion.copy(keep[i][0]); js[i].outer.position.copy(keep[i][1]); }
  let p = null;
  if (hubs.length) { v.set(0, 0, 0); for (const c of hubs) v.add(c); v.multiplyScalar(1 / hubs.length); p = v.toArray(); }
  else if (!head.isEmpty()) p = [0, head.min.y, (head.min.z + head.max.z) / 2];
  if (!p) p = [0, S.neck.y, 0];
  // （回っている間に置き場だけ変える：回りはそのまま、回る中心を新しい所へ）
  const q = headJ.outer.quaternion.clone();
  moveJoint(headJ, p.map(x => round(x, 5)));
  headJ.outer.quaternion.copy(q);
  root.updateMatrixWorld(true);
}
/** 自由な部品（機体エディタの形式）の Group：形 1 個ずつ（ミラー・繰り返しの写しごと）を、付く骨の入れ物（userData.extra）へ分ける。腰に付くものは g そのもの */
const draftMat = new THREE.MeshStandardMaterial({ color: 0x5fa8ff, transparent: true, opacity: 0.28, depthWrite: false, roughness: 0.9, metalness: 0 });
function freeGroup(item, index, def) {
  const g = new THREE.Group();
  g.userData.index = index; g.userData.hinges = []; g.userData.extra = new Map();
  markTurret(def);   // （大砲のブロックは付け根から先がまるごと砲：freeparts.js markTurret）
  const tracked = isTrackedSet(def.pieces);
  const put = (key, m) => {
    if (key === 'hips' || item.bone === 'shield') { g.add(m); return; }   // （盾にした部品は、ブロックの骨によらず全部が盾の入れ物へ）
    if (!g.userData.extra.has(key)) { const e = new THREE.Group(); e.userData.index = index; g.userData.extra.set(key, e); }
    g.userData.extra.get(key).add(m);
  };
  for (const pc of def.pieces) {
    if (pc.kind === 'mesh' && !pc.blockout) {   // 取り込んだ形：骨ごとの形に分けて置く（まだ読み込めていなければ、読み込んでから作り直す）
      const entry = MESHES.get(pc.mesh);
      if (!entry) { ensureMeshes([pc.mesh]); continue; }
      for (const [b, geo] of boneGeos(entry.geo)) {
        const en = b < 0 ? 'torso' : IMPORT_BONES[b] ?? 'torso', key = en === 'hips' ? 'hips' : en === 'head' ? 'headw' : en.startsWith('wing') ? 'torso' : en.replace('forearm', 'fore');
        const m = new THREE.Mesh(geo, meshMat(pc, entry));
        applyTf(m, pc);
        Object.assign(m.userData, { index, noHit: true, pc, def, meshPart: true, ebone: en });
        put(key, m);
      }
      continue;
    }
    // あたり（下書き。書き出す形には入らない）は、薄い青の形で見せる
    const draft = !!pc.blockout && !isSub(pc) && pc.kind !== 'mesh';
    if (!drawn(pc) && !draft) continue;
    const grp = item.bone === 'tire' ? 'hips' : groupOfPart(pc, tracked);   // （まるごとタイヤにしたパーツは、全部が腰の入れ物へ、issue 1787）
    instGeosOf(def, pc).forEach((geo, k) => {
      if (!geo.boundingBox) geo.computeBoundingBox();
      const bb = geo.boundingBox, cx = (bb.min.x + bb.max.x) / 2 * item.scal[0] + item.mov[0], key = holderKey(grp, cx);
      const m = new THREE.Mesh(geo, draft ? draftMat : material(pc, def));
      Object.assign(m.userData, { index, noHit: !!pc.noHit || draft, pc, def, inst: k, ebone: sidedName(grp, cx, (bb.min.z + bb.max.z) / 2) });
      if (!draft) syncInk(m);
      put(key, m);
    });
  }
  applyToGroup(item, g);
  return g;
}
function groupOf(item, index) {
  const def = byId[item.part];
  if (def.free) return freeGroup(item, index, def);
  const g = new THREE.Group();
  g.userData.index = index; g.userData.hinges = []; g.userData.extra = new Map();
  const subs = new Map(), b0 = boneOf(def);
  for (const pc of def.pieces) {
    if (isSub(pc)) continue;   // 引くブロックは形を持たない（上に並ぶブロックを削るだけ）
    // 形態（v2-forms.js）のあるブロックは、ミラー・繰り返しの写しを 1 つずつのメッシュに（ミラーの写しは逆へ動く）
    (pc.forms ? instGeosOf(def, pc) : [geoOf(def, pc)]).forEach((geo, k) => {
    const m = new THREE.Mesh(geo, material(pc, def));
    m.userData.index = index; m.userData.noHit = !!pc.noHit; m.userData.pc = pc; m.userData.def = def;
    if (pc.forms) m.userData.inst = k;
    syncInk(m);
    const pos = new THREE.Vector3(...(pc.pos ?? [0, 0, 0]));
    if (pc.hinge) {
      const k = JSON.stringify(pc.hinge);
      if (!subs.has(k)) {
        const sub = new THREE.Group(); sub.position.set(0, pc.hinge.y, pc.hinge.z); g.add(sub);
        subs.set(k, sub); g.userData.hinges.push({ sub, dir: pc.hinge.dir });
      }
      const sub = subs.get(k);
      m.position.copy(pos.sub(sub.position));
      sub.add(m);
    } else if (pc.bone && pc.bone !== b0 && !item.bone) {   // （付ける骨を選んだ部品は、ブロックごとの骨を使わず、全部をその骨へ）
      if (!g.userData.extra.has(pc.bone)) { const e = new THREE.Group(); e.userData.index = index; g.userData.extra.set(pc.bone, e); }
      m.position.copy(pos); g.userData.extra.get(pc.bone).add(m);
    } else { m.position.copy(pos); g.add(m); }
    });
  }
  applyToGroup(item, g);
  return g;
}
/** 部品ごとに選べる付ける骨（item.bone。issue #185、テスター vault さん 2026-11-05）：無ければ部位の決まり（boneOf）。腕・脚は置いた x の向きの側。
 *  頭は、首の付け根で回る体の座標の入れ物（自由な部品の頭と同じ）。ひじ・ひざの節（2 重関節）は、節の部品のある時だけ骨があるので選ばせない */
// （名前はモーションエディタの関節と同じ表 bonenames.js：issue 1755。足 → 足首）
const BONE_PICK = [...['hips', 'torso', 'head', 'arm', 'shoulder', 'fore', 'leg', 'shin', 'foot', 'cannon_l', 'cannon_r'].map(b => [b, boneName(b)]), ['tire', 'タイヤ（装輪式で回る）'], ['shield', '盾（左手に持つ）']];
// 砲身1（左）・砲身2（右）（issue 1743 [テスター 赤味噌さん 2026-12-11 #色々なツールへの要望「砲身は自分で置いたパーツから選択し、つける骨から砲身1.砲身2を選択する方法は可能ですか？」]）：
// 大砲の付け根の子の骨 cannon_l / cannon_r（issue 1722。モーションエディタの「砲身1（左）」「砲身2（右）」）。選ばなければ今までどおり、真ん中から 30 cm より左・右で
// 自動に分ける（xsengine.js CANNON_MID）。画面では胴と一緒に動く（大砲の付け根と同じ。エディタの動きに大砲の関節は無い）
// タイヤ（issue 1787 [テスター 赤味噌さん 2026-12-13 #色々なツールへの要望「自分で作ったタイヤをつける骨（関節）からタイヤとして登録できるようにしたい」]）：置いたパーツまるごとを
// 1 本のタイヤにする（ブロックの名前・付く骨によらない。印は unitparts.js unitParts、骨の番号は xsengine.js tireTable）。画面では腰と一緒に動く
const BONE_HOLDER = { head: 'headw', cannon_l: 'torso', cannon_r: 'torso', tire: 'hips' };
const canPickBone = it => !!it && !isHead(it.part) && !byId[it.part]?.free;
/** 自分のパーツ（自由なパーツ）で、大砲の骨に付くブロック（砲身）があるもの：付ける骨は 自動・砲身1・砲身2 だけ選べる。
 *  選ぶと、そのパーツの大砲のブロックがその骨に付く（付け根の部品は胴の側のまま。左右ミラーの写しは反対の砲身。freeparts.js barrelFix）（issue 1743） */
const hasBarrel = it => {
  const d = it && !isHead(it.part) ? byId[it.part] : null;
  if (!d?.free || !Array.isArray(d.pieces)) return false;
  markTurret(d);
  const t = isTrackedSet(d.pieces);
  return d.pieces.some(pc => !pc.blockout && (pc.op ?? 'add') === 'add' && /^cannon(_[lr])?$/.test(groupOfPart(pc, t)));
};
/** その置いたパーツで選べる付ける骨（[骨, 名前] の並び。選べなければ空） */
const bonePicks = it => (canPickBone(it) ? BONE_PICK : BONE_PICK.filter(([b]) => (b === 'tire' ? canTire(it) : BARREL_OTHER[b] && hasBarrel(it))));
/** まるごとタイヤにできる自分のパーツか（取り込んだ形は自分の骨を持つので除く。最初から入っている自由なパーツは、タイヤの部品が初めから分けてある）（issue 1787） */
const canTire = it => { const d = it && !isHead(it.part) ? byId[it.part] : null; return !!d?.free && d.user && d.tab !== 'weapon' && Array.isArray(d.pieces) && !d.pieces.some(pc => pc.kind === 'mesh'); };
/** 置いた部品を入れる骨の入れ物（腕・脚の骨は置いた x の向きで左右） */
const holderFor = (b, item) => itemsIn[b] ?? (SIDED.includes(b) ? itemsIn[`${b}_${sideOf(item)}`] : root);
const isNeckItem = item => isHead(item.part) && byId[item.part]?.cat === '首';
// （自分のパーツの砲身1・砲身2 は、ブロックごとの入れ物のまま：大砲のブロックは胴に入っている。issue 1743）
const holderOf = item => (isNeckItem(item) ? neckHolder : holderFor(item.bone && !(BARREL_OTHER[item.bone] && byId[item.part]?.free) ? BONE_HOLDER[item.bone] ?? item.bone : boneOf(byId[item.part]), item));
/** 置いたパーツを Group に写す。腕・脚のパーツは、寸法の調整（関節の間の長さ）を掛けた置き方で（fitItem） */
// 置いたパーツの形態（issue #810、v2-forms.js itemFormDelta）：今見せている形態 { from, to, el }（showFormNow が入れる。null は形態 1）。
// el は切り替えてからのミリ秒（切り替え中でなければ Infinity）。パーツごとの途中 t は、その遅れ（issue #813 formDelayOf）を引いて出す
let itemView = null;
// （「条件を選んで見る」で選んだ条件では形態 2 にならない置いたパーツは、形態 1 のまま：issue 1377 tryStill）
const viewOf = item => itemView && !tryStill(item) && { from: itemView.from, to: itemView.to, t: (itemView.el - formDelayOf(item)) / FORM_MS };
function applyToGroup(item, g) {
  const f = fitItem(item, adj), d = ((item.jt || item.ride) && jointMidDelta(item)) || itemFormDelta(item, viewOf(item));
  g.userData.fdelta = d;   // （読み戻す時に外す分）
  for (const t of [g, ...(g.userData.extra?.values() ?? [])]) {
    t.position.set(...f.mov);
    t.quaternion.setFromRotationMatrix(rotMatrix(item.rot));
    t.scale.set(...f.scal);
    if (d) { t.position.add(d.p); t.quaternion.multiply(d.q); t.scale.multiplyScalar(d.s); }
  }
}
const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;
function readBackFromGroup(item, g) {
  // 形態 2 からを見ている間のつまみ：形態のずれ（applyToGroup が足した分）を外して、形態 1 の置き方として読む
  const d = g.userData.fdelta, pos = g.position.clone(), q = g.quaternion.clone(), sc = g.scale.clone();
  if (d) { pos.sub(d.p); q.multiply(d.q.clone().invert()); sc.divideScalar(d.s); }
  item.mov = pos.toArray().map(v => round(v, 4));
  const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');   // Ry·Rx·Rz：この組み立ての回転の順
  item.rot = [round(e.x / D, 1), round(e.y / D, 1), round(e.z / D, 1)];
  item.scal = sc.toArray().map(v => round(v, 3));
  // 寸法の調整で掛かっている分（位置の x・y、拡大の y）は、置いたパーツの数値からは外す（x は股の幅。左右はその部品の側で決める）
  const sx = item.mov[0] < 0 ? -1e-9 : 0, f0 = fitItem({ ...item, mov: [sx, 0, 0], scal: [1, 1, 1] }, adj);
  item.mov[0] = round(item.mov[0] - (f0.mov[0] - sx), 4); item.mov[1] = round(item.mov[1] - f0.mov[1], 4); item.scal[1] = round(item.scal[1] / f0.scal[1], 3);
}

// ---- 周りの仮の部品：胸（腹の中心で回る）、首と頭、腕（肩で回り、前腕はひじで曲がる）、左右の脚（股関節で回り、すねはひざで曲がる） ----
const ghostMat = new THREE.MeshStandardMaterial({ color: 0x8a94a3, metalness: 0, roughness: 0.9, transparent: true, opacity: 0.22, depthWrite: false, flatShading: true });
const ghostEdge = new THREE.LineBasicMaterial({ color: 0x8a94a3, transparent: true, opacity: 0.35 });
const ghostAll = [];
const pivotGroup = (parent, p) => { const g = new THREE.Group(); g.position.set(...p); parent.add(g); return g; };
/** 仮の部品を group に置く（planes は立った姿勢の世界の座標。group の世界の位置を引いて置く） */
function ghost(group, planes, origin = null) {
  const geo = hullGeo(planes);
  const o = origin ?? group.getWorldPosition(new THREE.Vector3());
  const m = new THREE.Mesh(geo, ghostMat); m.position.set(-o.x, -o.y, -o.z); group.add(m);
  const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), ghostEdge); e.position.copy(m.position); group.add(e);
  ghostAll.push(m, e);
  return { geo, meshes: [m, e] };
}
const KNEE_Y = S.hip.y - 0.44, KNEE_Z = -0.03;
const legs = {};
let ghostChest;
const ghostHips = [];   // 仮の腰（下半身の「腰」を置いたら隠す）と、仮の腰の関節（下半身の「腰の関節」を置いたら隠す）。2 個ずつ
const ghostHead = [];   // 仮の首と頭（頭のパーツを置いたら隠す）
const ghostLimb = { arm_l: [], arm_r: [], leg_l: [], leg_r: [] };   // 腕・脚の部品を置いたら、その側の仮の腕・脚を隠す
{
  scene.updateMatrixWorld(true);
  const zero = new THREE.Vector3();
  const cy = S.waist.yTop;   // 仮の胸は、腹の下の端（腰の帯の上の端）まで
  ghostChest = ghost(torsoJ.inner, [...box(-S.chest.hw, S.chest.hw, cy, S.neck.y - 0.06, -S.chest.hd, S.chest.hd), P([0, -0.9, 1], [0, cy, S.chest.hdLow]), P([0, -0.9, -1], [0, cy, -S.chest.hdLow])], zero);
  ghostHips.push(...ghost(root, [...box(-S.waist.hw, S.waist.hw, S.hip.y - 0.08, S.waist.yTop, -S.waist.hd, S.waist.hd), P([0, -1, 1], [0, S.hip.y - 0.08, S.waist.hd - 0.06]), P([0, -1, -1], [0, S.hip.y - 0.08, -S.waist.hd + 0.06])], zero).meshes,   // 腰
    ...ghost(root, [...box(-S.belly.r, S.belly.r, S.waist.yTop - 0.02, S.chest.yBot + 0.02, -S.belly.r, S.belly.r)], zero).meshes);   // 腰の関節
  ghostHead.push(...ghost(torsoJ.inner, [...box(-0.06, 0.06, S.neck.y - 0.08, S.neck.y + 0.06, -0.06, 0.06)], zero).meshes,           // 首
    ...ghost(headJ.inner, [...box(-0.14, 0.14, S.neck.y + 0.02, S.neck.y + 0.3, -0.14, 0.14)], zero).meshes);           // 頭（首の関節で回る）
  for (const [side, s] of [['l', 1], ['r', -1]]) {
    const ax = s * (SHOULDER_AT[0] + 0.13), ey = SHOULDER_AT[1] - 0.55, y = SHOULDER_AT[1];
    const X = (c, h) => [XL(Math.min(c - h, c + h)), XH(Math.max(c - h, c + h))];
    ghostLimb[`arm_${side}`].push(...ghost(armJ[side].inner, [...X(ax, 0.07), YH(y - 0.06), YL(ey + 0.14), ZH(0.075), ZL(-0.075)], zero).meshes,   // 上腕
      ...ghost(armJ[side].inner, [...X(ax, 0.07), YH(ey + 0.07), YL(ey - 0.07), ZH(0.07), ZL(-0.07)], zero).meshes,    // ひじ
      ...ghost(foreJ[side].inner, [...X(ax, 0.075), YH(ey - 0.07), YL(ey - 0.45), ZH(0.08), ZL(-0.075)], zero).meshes, // 前腕
      ...ghost(foreJ[side].inner, [...X(ax, 0.05), YH(ey - 0.44), YL(ey - 0.58), ZH(0.07), ZL(-0.06)], zero).meshes);   // 手
  }
  const { xIn, xOut } = S.legBand, top = S.hip.y - 0.05, bot = S.hip.y - 0.42;
  for (const [side, s] of [['l', 1], ['r', -1]]) {
    const X = (a, b) => s > 0 ? [XL(a), XH(b)] : [XL(-b), XH(-a)];
    const leg = pivotGroup(root, [s * S.hip.x, S.hip.y, 0]);
    scene.updateMatrixWorld(true);
    const thighG = ghost(leg, [...X(xIn, xOut), YH(top), YL(bot), ZH(S.hip.thighFront), ZL(S.hip.thighBack), P([0, -1, 1], [0, bot, 0.03]), P([0, -1, -1], [0, bot, -0.09])]), thigh = thighG.geo;
    const shin = pivotGroup(leg, [0, KNEE_Y - S.hip.y, KNEE_Z]);
    scene.updateMatrixWorld(true);
    const shinG = ghost(shin, [...X(xIn, xOut), YH(bot - 0.02), YL(0.18), ZH(0.09), ZL(-0.13), P([0, 1, 1], [0, bot - 0.02, 0.05]), P([0, 1, -1], [0, bot - 0.02, -0.11])]), shinGeo = shinG.geo;
    ghostLimb[`leg_${side}`].push(...thighG.meshes, ...shinG.meshes, ...ghost(shin, [...X(xIn - 0.02, xOut + 0.03), YL(0), YH(0.18), ZL(-0.1), ZH(0.26)]).meshes);
    // 横から見た形（立った姿勢の世界の座標）：太もも、すね（足も含めて）
    const yz = geo => { const a = geo.attributes.position, out = []; for (let i = 0; i < a.count; i++) out.push([a.getY(i), a.getZ(i)]); return out; };
    const xr = s > 0 ? [xIn - 0.02, xOut + 0.03] : [-xOut - 0.03, -xIn + 0.02];
    legs[side] = { leg, shin, outlines: [
      { poly: hull2(yz(thigh)), pivot: [S.hip.y, 0], x: xr },
      { poly: hull2([...yz(shinGeo), [0, -0.1], [0, 0.26], [0.18, -0.1], [0.18, 0.26]]), pivot: [S.hip.y, 0], knee: [KNEE_Y, KNEE_Z], x: xr },
    ] };
  }
}
$('#ghost').onchange = e => { for (const m of ghostAll) m.visible = e.target.checked; updateGhostChest(); };
/** 仮の胸は、上半身の胸（骨 torso の部品）を置いたら隠す。仮の腰・腰の関節は、下半身の「腰」「腰の関節」を置いたら隠す。仮の腕・脚は、その側に腕・脚の部品を置いたら隠す */
function updateGhostChest() {
  const whole = items.some(it => byId[it.part]?.free && !byId[it.part].tab);   // 自由な機体（全身）を置いたら、仮の形はぜんぶ隠す
  if (whole) { for (const m of ghostAll) m.visible = false; return; }
  { const any = items.some(it => halfOf(it.part) === 'head'); for (const m of ghostHead) m.visible = $('#ghost').checked && !any; }
  const has = items.some(it => halfOf(it.part) === 'upper' && ['胸', '背中', '腹', '脇腹'].includes(byId[it.part].cat)); for (const m of ghostChest.meshes) m.visible = $('#ghost').checked && !has;
  { const has = cat => items.some(it => halfOf(it.part) === 'lower' && byId[it.part].cat === cat); ghostHips.forEach((m, i) => { m.visible = $('#ghost').checked && !has(i < 2 ? '腰' : '腰の関節'); }); }
  for (const [k, list] of Object.entries(ghostLimb)) { const [h, s] = k.split('_'), any = items.some(it => halfOf(it.part) === h && (sideOf(it) === s || byId[it.part]?.cat === TRACK_CAT)); for (const m of list) m.visible = $('#ghost').checked && !any; }
}

// ---- 姿勢：ゲームと同じ回転（ゲームの骨の回転を、正面が逆向きのエディタの座標へ：Ry(π) で挟む） ----
const _flip = new THREE.Matrix4().makeRotationY(Math.PI);
function setJoint(j, r) {
  const m = _flip.clone().multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r?.x || 0, r?.y || 0, r?.z || 0, 'YXZ'))).multiply(_flip);
  j.outer.quaternion.setFromRotationMatrix(m);
}
/** 腕の関節の位置：置いた肩関節（部位「肩関節」）の中心。無ければ骨格図の位置 */
function placeArmJoints() {
  for (const [s, sign] of [['l', 1], ['r', -1]]) {
    const sj = items.find(it => byId[it.part].cat === '肩関節' && Math.sign(it.mov[0] || 1) === sign);
    const p = sj ? sj.mov : [sign * SHOULDER_AT[0], SHOULDER_AT[1], SHOULDER_AT[2]];
    const j = armJ[s], d = new THREE.Vector3(p[0] - j.at[0], p[1] - j.at[1], p[2] - j.at[2]);
    if (d.lengthSq() >= 1e-10) { moveJoint(j, p); moveJoint(shoulderJ[s], p); }
    // ひじは肩の 0.13 外・0.55 下（骨格図）
    const E = [p[0] + sign * 0.13, p[1] - SEG.upperArm - adjSide(adj, s).upperArm, p[2]];
    moveJoint(foreJ[s], E); moveJoint(elbowJ[s], up(E, ELBOW_AXES[0]));
  }
}
/** ひざの軸の位置（上・下・先に曲がる角度）：すねの長さの倍率で伸び縮みする */
const kneeAxes = () => kneeAxesOf(adj);
/** 脚の関節の位置：太ももの長さの分ひざが下がり、すねの長さの分足首が下がる。伸びた分だけ体全体を上げて、足の裏を地面に */
function placeLegJoints() {
  const ax = kneeAxes();
  for (const [s, sign] of [['l', 1], ['r', -1]]) {
    const K = [sign * (LEG_AT[0] + hipOf(s)), LEG_AT[1] - adj.thigh, LEG_AT[2]];
    moveJoint(shinJ[s], K); moveJoint(kneeJ[s], up(K, ax[0])); moveJoint(footJ[s], up(K, -SEG.shin - adj.shin));
  }
  root.position.y = adj.thigh + adj.shin;
  // 視点の中心も、体の真ん中に付いていく
  if (shipNow) return;   // （艦は、船体の中心を見る）
  const y = 1.9 + (adj.thigh + adj.shin) / 2;
  if (Math.abs(AT.y - y) > 1e-6) { camera.position.y += y - AT.y; AT.y = y; orbit.target.copy(AT); orbit.update(); }
}
const SLIDERS = ['legL', 'legR', 'shinL', 'shinR', 'twist', 'pitch', 'roll', 'armL', 'armR', 'armLz', 'armRz', 'foreL', 'foreR', 'headY', 'headP', 'shL', 'shR', 'shLz', 'shRz', 'legLz', 'legRz', 'legLy', 'legRy', 'barL', 'barR'];   // 脚の外・ひねり（issue 1835）・砲身（issue 1903）は後ろに足す（片膝・正座の並びを変えない）
const X1 = new THREE.Vector3(1, 0, 0);
// 「動かして確かめる」の砲身1・砲身2 のつまみと、今つまみで回している部品（turnBarrels。issue 1903）
const BARREL_SL = { cannon_l: 'barL', cannon_r: 'barR' };
let barrelTurned = [];
/** その側に 2 重関節の節（骨 elbow・knee）の部品があるか */
const hasLink = (bone, s) => hasLinkIn(items, bone, s);
const val = k => +$('#' + k).value;
const _v = new THREE.Vector3();
let movePose = null;   // ゲームの動きの 1 コマ（選んでいる間は、上半身と腕はこれに従う）
/** 脚 s を、太もも legDeg・ひざ shinDeg（度。つまみと同じ：前へ上げると正・曲げると負）の姿勢にする。
 *  y・z：脚の付け根のひねり・横の開き（ゲームの骨の回り、rad。issue 1835） */
function poseLeg(s, legDeg, shinDeg, y = 0, z = 0) {
  // 脚（股関節のまわり）とすね（ひざ）：2 重関節なら先にすねが下の軸で曲がり（曲がり切るまで）、残りを節が上の軸で曲がる
  setJoint(legJ[s], { x: legDeg * D, y, z });
  const q = new THREE.Quaternion().setFromAxisAngle(X1, -shinDeg * D), K = new THREE.Vector3(...shinJ[s].at);
  shinJ[s].outer.quaternion.copy(q);
  // （節の回る点は節の入れ物の所：骨の原点で節だけを動かせる、issue 1390。ひじも同じ）
  if (hasLink('knee', s)) { const dj = doubleJoint(q, K, kneeAxes(), BEND.knee, new THREE.Vector3(...kneeJ[s].at)); kneeJ[s].outer.quaternion.copy(dj.link); shinJ[s].outer.position.copy(dj.foreAt); }
  else { kneeJ[s].outer.quaternion.identity(); shinJ[s].outer.position.copy(K); }
  // 足首：足の裏が地面と平行になる向きへ（ゲームの向きの角度。エディタは前後が逆なので符号を返す）。回る範囲は、その側のすねの部品が決める
  const shinDef = byId[items.find(it => sideOf(it) === s && byId[it.part]?.cat === 'すね')?.part];
  const bend = ankleAngle(legDeg * D, shinDeg * D, shinDef?.ankle ?? ANKLE_RANGE), sum = (legDeg + shinDeg) * D, turn = (v, a) => new THREE.Quaternion().setFromAxisAngle(v, a);
  // 脚を横へ開いた分だけ、足首を逆へ返して足の裏を左右にも水平に（ゲームと同じ決め方：client/src/models.ts の足首）。z = 0 なら前の rotation.x と同じ
  const g = turn(X1, -sum).multiply(turn(new THREE.Vector3(0, 0, 1), -z)).multiply(turn(X1, sum + bend));
  footJ[s].outer.quaternion.set(-g.x, g.y, -g.z, g.w);   // （エディタは前後が逆：y 軸まわりの半回転で写す）
}
function applyPose() {
  for (const k of SLIDERS) $('#' + k + 'v').textContent = val(k) + '°';
  const pose = { l: [val('legL'), val('shinL')], r: [val('legR'), val('shinR')] };
  for (const s of ['l', 'r']) { legs[s].leg.rotation.x = -pose[s][0] * D; legs[s].shin.rotation.x = -pose[s][1] * D; }   // 前へ上げる・ひざを曲げる（足先が後ろへ）
  // 上半身と腕：ゲームの骨の回転（ひねり y、前後 x（前へ倒すと正）、横 z。腕は前へ上げると x が正、外へ開くと z）
  const mp = movePose ?? {};
  setJoint(torsoJ, mp.torso ?? { x: val('pitch') * D, y: val('twist') * D, z: val('roll') * D });
  // 頭（首）：ゲームの首の骨の回転（左右 y、上下 x（上を向くと正））。ゲームの動きを選んでいる間はその首の回転（issue 1328）
  setJoint(headJ, mp.head ?? { x: val('headP') * D, y: val('headY') * D });
  setJoint(armJ.l, mp.arm_l ?? { x: val('armL') * D, z: -val('armLz') * D });
  setJoint(armJ.r, mp.arm_r ?? { x: val('armR') * D, z: val('armRz') * D });
  // 肩アーマー（issue 1376）：腕の回りの上に、腕の向きで足す回し（つまみ。x 前後・z 外へ。ゲームのモーションエディタの肩アーマーと同じ向き）
  for (const s of ['l', 'r']) {
    moveJoint(shoulderJ[s], armJ[s].at);
    const g = new THREE.Quaternion().setFromEuler(new THREE.Euler(val(s === 'l' ? 'shL' : 'shR') * D, 0, (s === 'l' ? -1 : 1) * val(s === 'l' ? 'shLz' : 'shRz') * D, 'XYZ'));
    shoulderJ[s].outer.quaternion.copy(armJ[s].outer.quaternion).multiply(new THREE.Quaternion().setFromRotationMatrix(_flip.clone().multiply(new THREE.Matrix4().makeRotationFromQuaternion(g)).multiply(_flip)));
  }
  // 前腕（ひじ）：2 重関節なら先に前腕が下の軸で曲がり（曲がり切るまで）、残りを節が上の軸で曲がる
  for (const s of ['l', 'r']) {
    setJoint(foreJ[s], mp[`forearm_${s}`] ?? { x: val(s === 'l' ? 'foreL' : 'foreR') * D });
    const E = new THREE.Vector3(...foreJ[s].at);
    if (hasLink('elbow', s)) { const dj = doubleJoint(foreJ[s].outer.quaternion, E, ELBOW_AXES, BEND.elbow, new THREE.Vector3(...elbowJ[s].at)); elbowJ[s].outer.quaternion.copy(dj.link); foreJ[s].outer.position.copy(dj.foreAt); }
    else { elbowJ[s].outer.quaternion.identity(); foreJ[s].outer.position.copy(E); }
    // 脚の付け根の外・ひねり（issue 1835）：つまみは外へ開く・つま先を外へ向けると正。ゲームの動きを選んでいる間はその脚の回り（動きのデータの横・ひねり）
    const S = s === 'l' ? 'L' : 'R', sg = s === 'l' ? 1 : -1, fr = mp[`leg_${s}`];
    poseLeg(s, pose[s][0], pose[s][1], movePose ? fr?.y || 0 : sg * val(`leg${S}y`) * D, movePose ? fr?.z || 0 : -sg * val(`leg${S}z`) * D);
  }
  // スカートを押す脚の形：脚の部品を置いた側は、その部品の中の 1 個ずつ（どれも凸）の、今の姿勢での横から見た形
  // （ひざ当てや、すねの張り出しもスカートを押す）。置いていない側は仮の脚
  root.updateMatrixWorld(true);
  const legShapes = ['l', 'r'].flatMap(s => {
    const real = items.flatMap((it, i) => (halfOf(it.part) === 'leg' && sideOf(it) === s && groups[i] ? [groups[i], ...groups[i].userData.extra.values()].flatMap(posedOutlines) : []));
    return real.length ? real : legs[s].outlines.map(o => ({ ...o, angle: pose[s][0] * D, kneeAngle: o.knee ? pose[s][1] * D : 0 }));
  });
  // 各スカートの形は、閉じた姿勢の世界の座標で取り直す（置き方を変えてもそのまま効く）
  for (const g of groups) for (const h of g.userData.hinges) h.sub.rotation.x = 0;
  root.updateMatrixWorld(true);
  for (const g of groups) for (const h of g.userData.hinges) {
    const tris = [], x = [Infinity, -Infinity];   // 三角形ごとの頂点（形は index の無い三角形の並び）
    h.sub.traverse(o => {
      if (!o.isMesh) return;
      const a = o.geometry.attributes.position;
      for (let i = 0; i < a.count; i++) { _v.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld); tris.push(_v.x, _v.y, _v.z); x[0] = Math.min(x[0], _v.x); x[1] = Math.max(x[1], _v.x); }
    });
    const at = h.sub.getWorldPosition(new THREE.Vector3());
    h.sub.rotation.x = -h.dir * pushAngle({ tris, hinge: [at.y, at.z], dir: h.dir, x }, legShapes);   // 脚ごとにその脚の幅にかかる所で調べる
  }
  turnBarrels();
}
/** 置いた部品の中の 1 個ずつの、今の姿勢での横から見た形（y, z の凸包、x の帯ごと）。当たり判定の無い部品（動力パイプ）は入れない */
function posedOutlines(g) {
  const out = [];
  g.traverse(o => {
    if (!o.isMesh || o.userData.noHit) return;
    const a = o.geometry.attributes.position, tris = [];
    for (let i = 0; i < a.count; i++) { _v.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld); tris.push(_v.x, _v.y, _v.z); }
    out.push(...bandedOutlines(tris));   // x の幅 5 cm ごとの帯に分ける（同じ x の所どうしで比べる）
  });
  return out;
}
/** 調べる脚の姿勢（太もも・ひざの角度の組、度）：脚の動く範囲ぜんぶ（kneetilt.js の TILT_GRID）と、ゲームの動きの全部のコマ（3° 刻みに丸めて重なりを除く） */
function posePairs() {
  const set = new Map(TILT_GRID.map(p => [p.join(), p])), n = set.size;
  for (const p of [[92, -92], [83, -83], [-30, -86]]) set.set(p.join(), p);
  const deg = v => Math.round((v || 0) / D / 3) * 3;
  for (const frames of Object.values(MOVES)) for (const f of frames) for (const s of ['l', 'r']) { const p = [deg(f[`leg_${s}`]?.x), deg(f[`shin_${s}`]?.x)]; set.set(p.join(), p); }
  return { pairs: [...set.values()], moves: n };   // moves：ここから後ろがゲームの動き（と片膝）
}
/**
 * ひざ当ての角度を、置いてある前スカートに合わせる（kneetilt.js）：すねに付くひざ当てを、付け根を軸に前へ倒して、
 * 前スカートを押さない、いちばん小さい角度にする。置いた部品の mov・rot を書き換える（あとで手で動かしてもよい）
 */
function fitKneeGuards() {
  const isGuard = it => byId[it.part]?.cat === 'ひざ当て' && byId[it.part].pieces?.[0]?.bone === 'shin' && !byId[it.part].fixed;   // fixed：倒さないひざ当て（ひざの真ん前に付く盾。parts/leg/vw.js）
  if (!items.some(isGuard)) return;
  const { pairs, moves } = posePairs();
  for (const g of groups) for (const h of g.userData.hinges) h.sub.rotation.x = 0;
  root.updateMatrixWorld(true);
  const shapes = idx => idx.flatMap(i => [groups[i], ...groups[i].userData.extra.values()].flatMap(posedOutlines));
  const set = (i, deg) => { items[i] = tilted(items[i], deg); applyToGroup(items[i], groups[i]); groups[i].updateMatrixWorld(true); };
  // 左右それぞれの：ひざ当て（置いた順）、前スカートの形、ほかの脚の部品
  const side = {};
  for (const s of ['l', 'r']) {
    const gi = items.map((it, i) => i).filter(i => sideOf(items[i]) === s && isGuard(items[i])), skirts = [];
    groups.forEach((g, i) => {
      if (sideOf(items[i]) !== s) return;
      for (const h of g.userData.hinges) {
        if (h.dir <= 0) continue;
        const tris = [], x = [Infinity, -Infinity];
        h.sub.traverse(o => { if (!o.isMesh) return; const a = o.geometry.attributes.position; for (let k = 0; k < a.count; k++) { _v.fromBufferAttribute(a, k).applyMatrix4(o.matrixWorld); tris.push(_v.x, _v.y, _v.z); x[0] = Math.min(x[0], _v.x); x[1] = Math.max(x[1], _v.x); } });
        const at = h.sub.getWorldPosition(new THREE.Vector3());
        skirts.push({ tris, hinge: [at.y, at.z], dir: 1, x });
      }
    });
    const others = items.map((it, i) => i).filter(i => halfOf(items[i].part) === 'leg' && sideOf(items[i]) === s && !gi.includes(i));
    const pose = ([a, b]) => { poseLeg(s, a, b); legJ[s].outer.updateMatrixWorld(true); };
    side[s] = { gi, skirts, pose, others };
  }
  // 左の k 番目と右の k 番目のひざ当てを 1 組にして、同じ角度にそろえる
  const done = [];
  for (let k = 0; k < Math.max(side.l.gi.length, side.r.gi.length); k++) {
    const sds = ['l', 'r'].filter(s => side[s].gi[k] != null).map(s => { const { gi, skirts, pose, others } = side[s], i = gi[k];
      return { i, skirts, poses: pairs, moves, other: p => { pose(p); return shapes(others); }, guard: (p, deg) => { pose(p); set(i, deg); return shapes([i]); } }; });
    const r = fitTiltBoth(sds);
    for (const sd of sds) set(sd.i, r.tilt);
    done.push(`${r.tilt}°${!r.ok ? '（合う角度なし）' : r.pushes ? '（スカートが長く、ひざ当てに押されて少し開く）' : ''}`);
  }
  applyPose(); if (selected >= 0) fillFields(); save();
  note(`ひざ当ての角度を前スカートに合わせました：前へ ${done.join('、')}`, done.some(d => d.includes('なし')));
}
const stopMove = () => { playing = false; movePose = null; $('#moveSel').value = ''; };
for (const k of SLIDERS) $('#' + k).oninput = () => { swing = false; stopMove(); applyPose(); };
const setPose = (v) => { swing = false; stopMove(); SLIDERS.forEach((k, i) => { $('#' + k).value = v[i] ?? 0; }); applyPose(); };
$('#bRest').onclick = () => setPose([]);
$('#bKneel').onclick = () => setPose([92, -12, -10, -86]);   // 片膝：前の脚は太ももが水平、後ろの脚はすねが後ろへ寝る
$('#bSeiza').onclick = () => setPose([86, 86, -163, -163]);   // 正座（ゲームの動きには無い）：太ももを前へ、すねを折りたたむ（2 重関節のひざ）
let swing = false, t0 = 0;
$('#bSwing').onclick = () => { stopMove(); swing = !swing; t0 = performance.now(); };
// 保存した姿勢（v2-poses.js、issue 2294）。砲身のつまみは、砲身の骨に付く部品がある時だけある（turnBarrels が行を隠す）
initPoses({ sliders: SLIDERS, usable: k => $('#' + k).closest('.pose').style.display !== 'none', get: val, apply: v => setPose(v), moving: () => !!$('#moveSel').value, note: (s, warn) => note(s, warn) });

// ゲームの動き（poses.json）：選ぶと 16 コマをくり返し再生する。脚はつまみへ写す（スカートの押し開きもそれで動く）
const MOVE_LABEL = { saber_0_袈裟斬り: '剣：袈裟斬り', saber_1_横薙ぎ: '剣：横薙ぎ', saber_2_斬り上げ: '剣：斬り上げ', saber_3_唐竹割り: '剣：唐竹割り', saber_dash_唐竹割り: '剣：突進して唐竹割り',
  knife_0_横薙ぎ: 'ナイフ：横薙ぎ', knife_1_突き: 'ナイフ：突き', ram_0_旋回打ち: '打撃：旋回打ち', ram_1_振り下ろし: '打撃：振り下ろし', throw: '投げる', throw_windup_hold: '投げる構え',
  weapon_change: '持ち替え', crouch: 'しゃがむ', twist_aim: 'ひねって構える', charge: '突進', carry: '運ぶ', walk_aim: '歩いて構える', look_dash: 'ダッシュ', look_aim: '銃を構える', kneel_迫撃: '片膝（迫撃）', sit_片膝: '片膝をつく' };
let MOVES = {}, playing = false, moveAt = 0;
fetch('./poses.json').then(r => r.json()).then(j => {
  MOVES = j.moves;
  $('#moveSel').innerHTML = '<option value="">（つまみで動かす）</option>' + Object.keys(MOVES).map(k => `<option value="${k}">${MOVE_LABEL[k] ?? k}</option>`).join('');
}).catch(() => { $('#moveSel').innerHTML = '<option value="">（動きを読めません）</option>'; });
$('#moveSel').onchange = e => { swing = false; if (!e.target.value) { stopMove(); applyPose(); return; } playing = true; moveAt = performance.now(); };
function moveFrame(now) {
  const frames = MOVES[$('#moveSel').value];
  if (!frames?.length) return;
  const f = Math.max(0, now - moveAt) / 1000 * 10, i = Math.floor(f) % (frames.length + 6), fr = frames[Math.min(i, frames.length - 1)];   // 1 秒に 10 コマ、終わりで少し止まる
  movePose = fr;
  const deg = v => Math.round((v || 0) / D);
  $('#legL').value = deg(fr.leg_l?.x); $('#legR').value = deg(fr.leg_r?.x); $('#shinL').value = deg(fr.shin_l?.x); $('#shinR').value = deg(fr.shin_r?.x);
  $('#legLz').value = -deg(fr.leg_l?.z); $('#legRz').value = deg(fr.leg_r?.z); $('#legLy').value = deg(fr.leg_l?.y); $('#legRy').value = -deg(fr.leg_r?.y);   // （表示だけ。形は動きのデータの値そのまま）
  applyPose();
}

// ---- 向き ----
const VIEWS = { front: [0, 0, 1], side: [1, 0, 0], threeq: [0.75, 0.35, 1], top: [0, 1, 0.001], back: [-0.5, 0.25, -1], rear: [0, 0, -1], side2: [-1, 0, 0], low: [0.6, -0.55, 1] };   // rear・side2：真後ろ・逆の真横（dousan さん 2026-11-25 #色々なツールへの要望）
let focus = null;   // パーツエディタを開いている間：{ c: 見る中心, dist: 距離 }（向きのボタンが、機体ではなくパーツを映す）
function setView(k) { const d = new THREE.Vector3(...VIEWS[k]).normalize(), c = focus?.c ?? AT; camera.position.copy(c).addScaledVector(d, focus?.dist ?? viewDist); orbit.target.copy(c); orbit.update(); }
document.querySelectorAll('[data-view]').forEach(b => { b.onclick = () => setView(b.dataset.view); });
/** 視点を開いた時の位置へ戻す（issue 1382）：機体は機体全体が入る斜めから（開いた時の setView('threeq')）、パーツエディタはそのパーツが入る斜めから。向き・距離・見る先だけを変え、形・選択・表示は変えない */
function resetView() { if (PE.active()) PE.home(); else setView('threeq'); }
$('#bViewHome').onclick = resetView;
{   // 左右のペインを畳む（ブラウザに覚える）
  const set = (side, on) => { document.body.classList.toggle('fold' + side, on); const b = document.getElementById('fold' + side), open = side === 'L' ? '›' : '‹', shut = side === 'L' ? '‹' : '›'; b.textContent = on ? open : shut; b.title = on ? (side === 'L' ? '左のペインを開く' : '右のペインを開く') : (side === 'L' ? '左のペインを畳む' : '右のペインを畳む'); try { localStorage.setItem('xsv2.fold' + side, on ? '1' : ''); } catch {} };
  for (const side of ['L', 'R']) { let on = false; try { on = localStorage.getItem('xsv2.fold' + side) === '1'; } catch {} set(side, on); document.getElementById('fold' + side).addEventListener('click', () => set(side, !document.body.classList.contains('fold' + side))); }
}
{ const el = document.getElementById('views'); new ResizeObserver(() => document.documentElement.style.setProperty('--viewsH', el.offsetHeight + 'px')).observe(el); }   // 視点のボタンが折り返したら、パーツエディタの道具の列をその下へ
// ▾ で開く箱（上の段の ファイル・ランダム・色、3D の上の 視点・見せ方。依頼主 2026-12-18「ヘッダーのボタン群がカオス」）：▾ で開き、外を押すと閉じる。
// 中のボタンを押すと閉じる（「見せ方」= .stay は開いたまま、続けて切り替えられる）。中で入っている切り替え（.tog.on）があれば ▾ を青く
{
  const close = () => document.querySelectorAll('.menu.open').forEach(m => m.classList.remove('open'));
  for (const m of document.querySelectorAll('.menu')) {
    const btn = m.querySelector(':scope > .mbtn'), pop = m.querySelector(':scope > .pop');
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const was = m.classList.contains('open'); close(); if (was) return;
      m.classList.add('open');
      const b = m.getBoundingClientRect();   // （開いた所に fixed で：スマホで横に送る上の段の中でも切れない）
      pop.style.left = Math.max(4, Math.min(b.left, innerWidth - pop.offsetWidth - 4)) + 'px'; pop.style.top = (b.bottom + 4) + 'px';
    });
    pop.addEventListener('click', e => { if (!m.classList.contains('stay') && e.target.closest('button')) close(); });
    const lit = () => btn.classList.toggle('lit', !!pop.querySelector('button.tog.on'));
    new MutationObserver(lit).observe(pop, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] }); lit();
  }
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.menu')) close(); });
  // カタログの ★ の ⋯ メニューも、外を押すと閉じる
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.cat .ops')) document.querySelectorAll('.cat .ops.open').forEach(o => o.classList.remove('open')); });
  addEventListener('resize', close);
  addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.menu.open')) { close(); e.stopPropagation(); } }, true);   // （メニューを閉じるだけ。選んだ物は外さない）
}

/** 頭の殻（部位「頭蓋」）の置いたパーツ。無ければ null */
const headShell = () => headShellIn(items);
/** 頭の入れ物の置き方（unitparts.js の headPlace）：{ k, at }。体の座標 = at + k · 頭の座標 */
const headPlace = () => headPlaceIn(items, adj);
function placeHead() { const { k, at } = headPlace(); for (const h of [headHolder, neckHolder]) { h.scale.setScalar(k); h.position.set(...at); } }
function rebuild() {
  endFlash();
  rebuildMain();
  if (PE.active()) clearDecals(); else buildDecals(items, groups, scene);   // デカール（issue 1751）：パーツの形・置き方を作った後に、面へ投影して作り直す。パーツエディタの間は出さない
  showKeep(items, groups, keepShown());   // 間引かない面の塗り（v2-keep.js）
  drawEdges();
  applyPurgeView();
  if (!PE.active()) bench?.afterRebuild();
}

// ---- パージ後を見る（issue #745）：「パージで外れる」の印（item.purge）を付けた部品を隠す。見た目だけ（保存・書き出す形は変わらない）。パーツエディタの間は隠さない ----
let showPurged = recallShow('purged', false);   // （この 3 つの選びも、輪郭線・影と同じくブラウザに覚える、issue 2302）
// 撃ち切り後を見る（issue #795）：「ロマン砲変形」の印（item.roman）の、撃ち切ると外れる部品を隠し、撃ち切ると出る部品だけを出す。印の無い時は全部を出す
// （出る部品も、ふだんは見えて置き直せる）。見た目だけ
let showRoman = recallShow('roman', false);
// 発動後を見る（issue 1546）：「特殊システムの発動で外れる」の印（item.sysPurge・ブロックの pc.sysPurge）の部品を隠す。見た目だけ
let showSysOff = recallShow('sysoff', false);
$('#bPurged').classList.toggle('on', showPurged); $('#bRoman').classList.toggle('on', showRoman); $('#bSysOff').classList.toggle('on', showSysOff);
function applyPurgeView() {
  if (PE.active()) return;   // （パーツエディタの間は触らない：見せる・隠すは dimOthers が決める。前は組み直すたびに全部を見せ、「ほかのパーツ 隠す」が開いた時に効かなかった、issue 2302）
  const hide = it => (showPurged && it?.purge) || (showRoman && it?.roman?.m === 'd') || (showSysOff && it?.sysPurge && !it?.roman);
  // （パーツエディタで「パージで外れる」を付けたブロック pc.purge も隠す。ポッチャさん 2026-11-20「パーツエディタの方でも、パージする設定ほしい」）
  const off = showPurged, sysOff = showSysOff;
  groups.forEach((g, i) => {
    const v = !hide(items[i]); g.visible = v;
    for (const e of g.userData.extra.values()) e.visible = v;
    for (const r of [g, ...g.userData.extra.values()]) r.traverse(o => { if (o.isMesh && (o.userData.pc?.purge || o.userData.pc?.sysPurge)) o.visible = !((off && o.userData.pc.purge) || (sysOff && o.userData.pc.sysPurge && !items[i]?.roman)); });
  });
}
/** パージで外れる物の数：置いたパーツ（item.purge）と、それ以外のパーツの中のブロック（pc.purge） */
const purgeCount = () => { const ks = kept(); return { items: ks.filter(it => it.purge).length, blocks: ks.filter(it => !it.purge).reduce((n, it) => n + (byId[it.part]?.pieces ?? []).filter(pc => pc.purge).length, 0) }; };
$('#bRoman').onclick = () => {
  showRoman = keepShow('roman', !showRoman); $('#bRoman').classList.toggle('on', showRoman); applyPurgeView();
  if (showRoman) { const ms = kept().filter(it => it.roman), d = ms.filter(it => it.roman.m === 'd').length; note(ms.length ? `武器を撃ち切った後の姿（外れる部品 ${d} 個を隠し、出る部品 ${ms.length - d} 個を出しています。どのスロットも撃ち切った姿）。もう一度押すと戻る` : '「ロマン砲変形」の印を付けた部品がありません（部品を選んで、右の欄の「ロマン砲変形」で付ける）', !ms.length); }
};
/** 特殊システムの発動で外れる物の数：置いたパーツ（item.sysPurge。ロマン砲変形の印のある物はそちら）と、それ以外のパーツの中のブロック（pc.sysPurge） */
const sysPurgeCount = () => { const ks = kept().filter(it => !it.roman); return { items: ks.filter(it => it.sysPurge).length, blocks: ks.filter(it => !it.sysPurge).reduce((n, it) => n + (byId[it.part]?.pieces ?? []).filter(pc => pc.sysPurge).length, 0) }; };
/** 印を付けた部品がある時、今の種別に特殊システムが無ければ注意（保存はできる） */
function sysPurgeWarn() {
  const el = $('#fSysPurgeNote'); if (!el) return;
  const c = sysPurgeCount(), any = c.items + c.blocks > 0, none = !SYS_KINDS.includes($('#gameId').value);
  el.hidden = !(any && none);
  el.textContent = any && none ? `この種別（${$('#gameId').selectedOptions[0]?.textContent ?? ''}）には特殊システム（AXIS・飛行形態）を持つ XS が無いので、ゲームでは外れません（保存はできます）` : '';
}
$('#gameId').addEventListener('change', () => sysPurgeWarn());   // （種別を替えた時も注意を出し直す）
$('#bSysOff').onclick = () => {
  showSysOff = keepShow('sysoff', !showSysOff); $('#bSysOff').classList.toggle('on', showSysOff); applyPurgeView();
  if (showSysOff) { const c = sysPurgeCount(), n = c.items + c.blocks; note(n ? `特殊システムを発動した後の姿（外れる部品 ${c.items} 個${c.blocks ? `・パーツの中のブロック ${c.blocks} 個` : ''}を隠しています）。もう一度押すと戻る` : '「特殊システムの発動で外れる」の印を付けた部品がありません（部品を選んで、右の欄のチェックで付ける。パーツエディタではブロックごとに付けられる）'); }
};
$('#bPurged').onclick = () => {
  showPurged = keepShow('purged', !showPurged); $('#bPurged').classList.toggle('on', showPurged); applyPurgeView();
  if (showPurged) { const c = purgeCount(), n = c.items + c.blocks; note(n ? `パージで外れた後の姿（外れる部品 ${c.items} 個${c.blocks ? `・パーツの中のブロック ${c.blocks} 個` : ''}を隠しています）。もう一度押すと戻る` : '「パージで外れる」の印を付けた部品がありません（部品を選んで、右の欄のチェックで付ける。パーツの中のブロックだけなら、パーツエディタの「ゲーム用」で）', !n); }
};
/**
 * 関節の入れ物を置き直す：腕・脚・頭の入れ物・自由な機体の骨・首、最後に骨の原点のずらし（placePivots は今の位置に足すので、先に全部を置き直す）。
 * 組み立て直す時（rebuildMain）と、置いたパーツの置き方だけを変えた時（位置の欄・まとめて動かす）の両方で、同じ順で置く。
 * （issue 1926、とりさん 2026-12-16「上腕、前腕の原点の初期位置が極端に下」：前は置き方だけを変えた時に腕の関節だけを置き直し、
 *  前腕の関節が骨格図の所（肩から 0.55 下）へ戻って、骨の原点のずらしと、自由な機体の形から決めた位置が、次に組み直すまで消えていた）
 */
function placeJoints() {
  placeArmJoints();
  placeLegJoints();
  placeHead();
  placeFreeJoints();
  placeHeadJoint();
  placePivots();
}
function rebuildMain() {
  setWheelsDrive(anyWheelsDrive(adj));   // （装輪式の形態があるか、issue 1785）
  setLegsDrive(anyLegsDrive(adj));   // （履帯の機体を足関節で動かす形態があるか：脚の部品の付く骨が変わる、issue 1721）
  applyKind();
  seatWeapons();
  refreshDecos();
  syncPartJoints();
  multiAt = null;
  for (const g of groups) { g.parent?.remove(g); for (const e of g.userData.extra.values()) e.parent?.remove(e); }
  groups = items.map((it, i) => { const g = groupOf(it, i); holderOf(it).add(g); for (const [b, e] of g.userData.extra) holderFor(b, it).add(e); return g; });
  placeJoints();
  attachGizmo();
  renderList();
  fillFields();
  markCatalog();
  updateGhostChest();
  applyPose();
  renderForms();
  showFormNow();
  if (PE.active()) PE.afterRebuild();
  disposeStale();
}

// ---- 輪郭線：形の折れ目（30° より急な所）に線を引いて見せる。見た目だけ（押して選ぶ・書き出す形には入らない）。パーツエディタの間は引かない ----
let showEdges = false;
try { showEdges = localStorage.getItem('xsv2.edges') === '1'; } catch { /* storage blocked */ }
const edgeMat = new THREE.LineBasicMaterial({ color: 0x0b0d10, transparent: true, opacity: 0.55 }), edgeGeos = new WeakMap();
function drawEdges() {
  if (!showEdges || PE.active()) return;
  for (const g of groups) for (const t of [g, ...g.userData.extra.values()]) {
    const meshes = []; t.traverse(o => { if (o.isMesh && o.userData.pc && (o.geometry.attributes.position?.count ?? 0) < 60000) meshes.push(o); });
    for (const m of meshes) {
      let eg = edgeGeos.get(m.geometry); if (!eg) { eg = new THREE.EdgesGeometry(m.geometry, 30); edgeGeos.set(m.geometry, eg); }
      const line = new THREE.LineSegments(eg, edgeMat); line.raycast = () => {}; line.userData.edge = true; m.add(line);
    }
  }
}
$('#bEdges').classList.toggle('on', showEdges);
$('#bEdges').onclick = () => { showEdges = !showEdges; $('#bEdges').classList.toggle('on', showEdges); try { localStorage.setItem('xsv2.edges', showEdges ? '1' : '0'); } catch { /* storage blocked */ } rebuild(); };

// ---- 影を消す（issue 1204）：反対側と下からも光を当て、空の光を強めて、暗い側を無くす。エディタの見た目だけ（書き出す形・ゲームの光は変えない） ----
let flatLight = false;
try { flatLight = localStorage.getItem('xsv2.flatlight') === '1'; } catch { /* storage blocked */ }
function applyLight() {
  back.intensity = flatLight ? 1.1 : 0;
  under.intensity = flatLight ? 0.5 : 0;
  hemi.intensity = flatLight ? 1.3 : 0.9;
  hemi.groundColor.setHex(flatLight ? 0x8a8f99 : 0x2a2d33);
  $('#bLight').classList.toggle('on', flatLight);
}
applyLight();
$('#bLight').onclick = () => { flatLight = !flatLight; try { localStorage.setItem('xsv2.flatlight', flatLight ? '1' : '0'); } catch { /* storage blocked */ } applyLight(); };

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
}
// 押している間（つまみ・スライダーを引いている間）は、届いたモデルで作り直さない：作り直すと、つまみから手が離れた（開いた直後の数秒、回線越しで起きた。2027-01-02）
let pressing = false;
for (const [t, f] of [['pointerdown', () => true], ['pointerup', () => false], ['pointercancel', () => false], ['blur', () => false], ['pointermove', e => pressing && e.buttons !== 0]]) window.addEventListener(t, e => { pressing = f(e); }, true);
function tick(now) {
  if (swing) {
    const a = Math.sin((now - t0) / 1000 * 1.6);
    $('#legL').value = Math.round(a > 0 ? a * 92 : a * 29); $('#legR').value = Math.round(-a > 0 ? -a * 92 : -a * 29);
    $('#shinL').value = Math.round(-Math.max(0, a) * 60); $('#shinR').value = Math.round(-Math.max(0, -a) * 60);
    applyPose();
  }
  if (meshDirty && !pressing) { meshDirty = false; rebuild(); }
  if (playing) moveFrame(now);
  flashTick(now);
  if (formAnim) { showFormNow(); if (now - formAnim.t0 >= formSpanOf(items, it => byId[it.part])) { formAnim = null; showFormNow(); multiAt = null; fillMulti(); } }
  shotTick(now);
  flameTick(now);
  resize(); orbit.update(); if (PE.active()) PE.tick();
  const tilted = tiltForView(); jointMarkTick(); renderer.render(scene, camera); if (tilted) untilt();
  requestAnimationFrame(tick);
}

// ---- クリックで選ぶ・キー ----
const ray = new THREE.Raycaster();
/** 画面の点を通る光線を作る。空を飛ぶ形は描く間だけ前へ倒していて（tiltForView）、ほかの計算は立った形のままなので、光線の方を倒した分だけ戻す：
 *  見えている所を押した物に当たる [依頼主 2027-01-01「変形後の翼をクリックしてるけど選択できない」] */
function aim(ndc) {
  ray.setFromCamera(ndc, camera);
  if (!tiltForView()) return;
  const back = flyGroup.matrixWorld.clone().invert(); untilt();
  ray.ray.applyMatrix4(back);
}
let downAt = null;
canvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', e => {
  if (keepMode) { downAt = null; return; }   // （間引かない面を塗っている間は選ばない：v2-keep.js の筆）
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4 || gizmo.dragging) { downAt = null; return; }
  downAt = null;
  const r = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  if (PE.active()) { PE.pick(ndc, e.ctrlKey || e.shiftKey || e.metaKey, e.altKey); return; }   // パーツを直している間は、ブロック・角・辺・面を選ぶ（Ctrl・Shift で選び足す。Alt：グループでもその 1 つだけ、issue 1907）
  if (decalWait) { placeDecal(ndc); return; }   // デカールを貼る面を待っている（issue 1751）
  const i = hitAt(ndc);
  if (e.altKey) selectOne(i); else select(i, e.ctrlKey || e.shiftKey || e.metaKey);   // Ctrl・Shift で選び足す・外す。Alt はグループの中の 1 つだけ
});
/** 画面の点（-1〜1）にある置いたパーツの番号（無ければ -1） */
function hitAt(ndc) {
  aim(ndc);
  const shown = o => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };   // （「パージ後を見る」で隠した部品は押せない）
  // （骨ごとの別の入れ物 userData.extra に分けたブロックも押せる：「頭まるごと」などの自由なパーツは、形が全部 extra の側にあり、g には何も無い。
  //  前は g だけを見ていて、頭を押すと後ろの襟・胸が選ばれ、頭が動かせなかった。issue 1927）
  const hits = ray.intersectObjects(groups.flatMap(g => [g, ...(g.userData.extra?.values() ?? [])]), true).filter(h => shown(h.object));
  return hits.length ? hits[0].object.userData.index : -1;
}
canvas.addEventListener('dblclick', e => {   // ダブルクリック：グループの中の 1 つだけを選ぶ
  if (PE.active()) return;
  const r = canvas.getBoundingClientRect();
  selectOne(hitAt(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)));
});
document.addEventListener('keydown', e => {
  // パーツエディタの Esc（選ぶのをやめる）：チェック・つまみを触った後でも効く。文字・数字の欄では、まず欄から出る
  if (e.key === 'Escape' && PE.active() && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !e.isComposing && !document.querySelector('dialog[open]')) { e.target.blur(); if (/^(checkbox|radio|range|color)$/.test(e.target.type)) PE.key(e); return; }
  if (e.key === 'Escape' && document.querySelector('dialog[open]')) return;   // （開いている窓を閉じる Esc）
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
  if (e.key === 'Home' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); resetView(); return; }   // Home：視点を開いた時の位置へ（機体の画面でもパーツエディタでも）
  if (PE.active()) { PE.key(e); return; }   // パーツエディタを開いている間は、キーはパーツエディタのもの（元に戻す・やり直すも）
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); $('#bSaveAs').onclick(); return; }   // Ctrl+Shift+S：名前を付けて保存
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); $('#bSave').onclick(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') { e.preventDefault(); e.shiftKey ? ungroupPicked() : groupPicked(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && !window.getSelection()?.toString()) { e.preventDefault(); copyParts(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') { e.preventDefault(); pasteParts(); return; }
  if (e.key === 'w') gizmo.setMode('translate'); else if (e.key === 'e') gizmo.setMode('rotate'); else if (e.key === 'r') gizmo.setMode('scale');
  else if (e.key === 'Delete' && selected >= 0) removeSelected();
});
for (const b of document.querySelectorAll('#gizmo button')) b.onclick = () => (PE.active() ? PE.setGizmoMode(b.dataset.mode) : gizmo.setMode(b.dataset.mode));

// ---- 一覧と欄 ----
const labelOf = it => (it.name ?? byId[it.part]?.name ?? it.part) + (placeOf(byId[it.part]).pair ? (it.mov[0] >= 0 ? '（+x）' : '（−x）') : '');
// ---- 選ぶ・グループ（issue #170、テスター 静流りおさん 2026-11-05）：グループ（item.grp が同じパーツ）は、押すと全部が選ばれ、つまみでまとめて動く・回る・大きさが変わる。
// Ctrl・Shift を押しながら押すと選び足す（もう一度押すと外す）。2 つ以上を選ぶと、つまみは選んだもの全部の真ん中に出る（向きは左右・上下・前後）。
// 骨の違うパーツ（胴と腕など）も、世界の座標でまとめて動かして、それぞれの骨の入れ物の数値に戻す。Alt を押して押すか、ダブルクリックで、グループの中の 1 つだけ
let picked = [];   // 選んでいるパーツの番号（selected はその中の、欄に出す 1 つ）
const membersOf = i => (items[i]?.grp ? items.flatMap((it, j) => (it.grp === items[i].grp ? [j] : [])) : i >= 0 && items[i] ? [i] : []);
/** 選んでいるものを今の items に合わせる（items を入れ替えて selected を −1 にした所・足して selected を変えた所の後） */
function syncPicked() {
  picked = picked.filter(i => i >= 0 && i < items.length);
  if (selected < 0 || selected >= items.length) picked = [];
  else if (!picked.includes(selected)) picked = membersOf(selected);
}
function select(i, add = false) {
  if (PE.active()) return;
  const m = membersOf(i);
  if (add && m.length) {
    if (m.every(j => picked.includes(j))) { picked = picked.filter(j => !m.includes(j)); selected = picked.length ? picked[picked.length - 1] : -1; }
    else { picked = [...picked.filter(j => !m.includes(j)), ...m]; selected = i; }
  } else if (!add) { picked = m; selected = m.length ? i : -1; }
  if (selected >= 0 && items[selected]) showTab(halfOf(items[selected].part));
  attachGizmo(); renderList(); fillFields(); if (picked.length) flash(picked);
}
/** グループの中の 1 つだけを選ぶ */
function selectOne(i) { if (PE.active()) return; picked = i >= 0 && items[i] ? [i] : []; selected = picked.length ? i : -1; attachGizmo(); renderList(); fillFields(); if (picked.length) flash(picked); }
// まとめて動かすつまみの点：選んだもの全部（骨の入れ物に分けたブロックも）の箱の真ん中
const pivot = new THREE.Object3D(); scene.add(pivot);
let pivotFrom = null;   // { P: つまみを掴んだ時のつまみの行列, W: その時の選んだもの 1 つずつの行列 }
function attachGizmo() {
  syncPicked();
  if (picked.length > 1) {
    scene.updateMatrixWorld(true);
    const b = new THREE.Box3();
    for (const i of picked) for (const t of groups[i] ? [groups[i], ...groups[i].userData.extra.values()] : []) b.expandByObject(t);
    pivot.position.copy(b.isEmpty() ? new THREE.Vector3() : b.getCenter(new THREE.Vector3())); pivot.quaternion.identity(); pivot.scale.set(1, 1, 1); pivot.updateMatrixWorld(true);
    gizmo.attach(pivot);
  } else if (selected >= 0 && groups[selected]) gizmo.attach(groups[selected]);
  else gizmo.detach();
}
function pivotStart() { scene.updateMatrixWorld(true); pivotFrom = { P: pivot.matrixWorld.clone(), W: picked.map(i => groups[i].matrixWorld.clone()) }; }
const _d = new THREE.Matrix4(), _m = new THREE.Matrix4();
function pivotMove() {
  if (!pivotFrom) pivotStart();
  pivot.updateMatrixWorld(true);
  _d.copy(pivot.matrixWorld).multiply(_m.copy(pivotFrom.P).invert());   // 掴んでからつまみが動いた分（世界の座標で）
  picked.forEach((i, k) => {
    const g = groups[i]; if (!g?.parent) return;
    g.parent.updateMatrixWorld(true);
    _m.copy(g.parent.matrixWorld).invert().multiply(_d).multiply(pivotFrom.W[k]);
    _m.decompose(g.position, g.quaternion, g.scale);
    readBackFromGroup(items[i], g); applyToGroup(items[i], g);
  });
  multiAt = null; placeJoints(); applyPose(); fillFields();
}
const newGrp = () => { for (let n = 1; ; n++) if (!items.some(it => it.grp === `g${n}`)) return `g${n}`; };
/** 選んでいるもの（2 つ以上）を 1 つのグループに（中に別のグループがあれば、それも含めて 1 つに） */
function groupPicked() {
  if (PE.active()) return;
  if (picked.length < 2) { note('グループにするには、Ctrl か Shift を押しながら 2 つ以上を選びます'); return; }
  const g = newGrp(); for (const i of picked) items[i].grp = g;
  rebuild(); save(); note(`${picked.length} 個をグループにしました（押すと全部が選ばれる。1 つだけ選ぶのは Alt を押して押すか、ダブルクリック）`);
}
function ungroupPicked() {
  if (PE.active() || !picked.some(i => items[i]?.grp)) return;
  for (const i of picked) delete items[i].grp;
  rebuild(); save(); note('グループを解きました（今は選んだままなので、このまま動かすとまとめて動く）');
}
// ---- 1 つに統合（issue 1425、Wijick さん 2026-12-01 #色々なツールへの要望「形はそれぞれの「置いたパーツ」を維持したまま統合」）：
// 選んだ置いたパーツ（2 つ以上）のブロックを、それぞれの置き方（位置・回転・大きさ）を掛けた形のまま、1 つの自分のパーツにして、置いたパーツ 1 つへ入れ替える。
// 置き方の基準は、今選んでいるパーツ（selected）。ほかのパーツのブロックは、基準のパーツの座標へ移した置き方を焼き込む：
//   面で囲った形は角を移して面を作り直す。置き方（tf）を持つ形は tf に掛ける（回したブロックを違う倍率で伸ばすと tf では表せないので、統合しない）。
//   ミラーは、写しを別のブロックに分ける（移した後は x = 0 で反転しないため）。繰り返しの間隔も同じ置き方で移す。
// 入れ替えた後、統合した物の形（骨の入れ物と色ごとの面積・重心・箱）を前と比べ、違えば元に戻して理由を出す（形も色も変えない）。元に戻す（Ctrl+Z）1 回で元の並びへ戻る
/** 置いたパーツ i の形の目印：骨の入れ物と色（材質）ごとの、面積・面積で重みを付けた重心・箱（世界の座標）。三角形の分け方によらない。
 *  flat：骨の入れ物と色を分けずに 1 つにまとめる（1 番目に合わせる統合は、骨・塗りが 1 番目の物に変わるので、今の姿での形だけを比べる） */
function shapeSign(ix, flat = false) {
  scene.updateMatrixWorld(true);
  const out = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3();
  for (const i of ix) for (const t of groups[i] ? [groups[i], ...groups[i].userData.extra.values()] : []) t.traverse(o => {
    if (!o.isMesh || !o.userData.pc || o.material === flashMat) return;
    const m = o.material, key = flat ? '' : `${t.parent?.uuid}|${m.color?.getHexString()}|${m.emissive?.getHexString() ?? ''}|${m.opacity}|${m.metalness}|${m.roughness}`;
    const s = out.get(key) ?? out.set(key, { area: 0, cen: new THREE.Vector3(), box: new THREE.Box3() }).get(key);
    const P = o.geometry.attributes.position, I = o.geometry.index, n = I ? I.count : P.count, at = k => (I ? I.getX(k) : k);
    for (let k = 0; k + 2 < n; k += 3) {
      a.fromBufferAttribute(P, at(k)).applyMatrix4(o.matrixWorld); b.fromBufferAttribute(P, at(k + 1)).applyMatrix4(o.matrixWorld); c.fromBufferAttribute(P, at(k + 2)).applyMatrix4(o.matrixWorld);
      const ar = u.subVectors(b, a).cross(w.subVectors(c, a)).length() / 2;
      s.area += ar; s.cen.addScaledVector(a.clone().add(b).add(c), ar / 3); s.box.expandByPoint(a).expandByPoint(b).expandByPoint(c);
    }
  });
  return out;
}
/** 2 つの目印が同じか（tol：長さの許し） */
function sameSign(A, B, tol) {
  if (A.size !== B.size) return false;
  for (const [k, s] of A) {
    const t = B.get(k); if (!t) return false;
    if (Math.abs(s.area - t.area) > Math.max(s.area, 1e-9) * 2e-3 + tol * tol) return false;
    if (s.area > 1e-12 && s.cen.clone().divideScalar(s.area).distanceTo(t.cen.clone().divideScalar(t.area)) > tol) return false;
    if (!s.box.isEmpty() && (s.box.min.distanceTo(t.box.min) > tol || s.box.max.distanceTo(t.box.max) > tol)) return false;
  }
  return true;
}
const MX = new THREE.Matrix4().makeScale(-1, 1, 1), MZ = new THREE.Matrix4().makeScale(1, 1, -1);
/** ブロック pc を、行列 H（パーツの座標 → 統合したパーツの座標）で移したブロックの並び（ミラーは別のブロックに分ける）。表せない時は文字列（理由）。
 *  Hm：ミラーの写しを移す行列（写しが元と違う骨の入れ物にある時。既定は H）。
 *  byTf：面で囲った形も、面を作り直さずに置き方（tf）で移す（表せない時だけ面を作り直す。武器への統合、issue 1833：
 *  小さく縮めたカタログの胸（0.3 倍）は、面を作り直すと形が変わって止まった） */
function movedPieces(pc, H, free, Hm = H, byTf = false) {
  const kind = pc.kind ?? 'hull';
  if (kind === 'mesh') return '取り込んだ形のブロック';
  if (kind === 'bellows') return '蛇腹のブロック';
  if (pc.hinge) return '蝶番で動くブロック';
  if (pc.forms) return '形態 2 からの置き方を持つブロック';
  // カタログのパーツの pos（置く側が足すずれ）は、移す行列に入れて、ブロックからは外す（自由なパーツは pos を形に入れないので使わない）
  const P = !free && pc.pos ? new THREE.Matrix4().makeTranslation(...pc.pos) : new THREE.Matrix4();
  const one = M => {
    const q = structuredClone(pc); delete q.pos; delete q.mirror; delete q.mirrorZ;
    const L = new THREE.Matrix3().setFromMatrix4(M);
    if ((q.arrayCount ?? 1) > 1) q.arrayStep = new THREE.Vector3(...(pc.arrayStep ?? [0, 0.05, 0])).applyMatrix3(L).toArray();
    const asTf = T => { const tf = tfFromMatrix(T, pc.tf, { pre: kind !== 'mesh' && Array.isArray(pc.tf?.pre) }), back = tfMatrix(tf).elements; return T.elements.some((v, k) => Math.abs(v - back[k]) > 1e-5 * Math.max(1, Math.abs(v))) ? null : tf; };
    if (kind === 'hull' && byTf) { const tf = asTf(M.clone().multiply(tfMatrix(pc.tf))); if (tf) { q.tf = tf; return q; } }
    if (kind === 'hull') {
      const T = M.clone().multiply(tfMatrix(pc.tf)), pl = planesOf(cornersOf(pc.planes).map(p => new THREE.Vector3(...p).applyMatrix4(T).toArray()));
      if (!pl) return '面で囲った形を作り直せないブロック';
      q.planes = pl; delete q.tf; if (q.suji) q.suji = moveSuji(q.suji, T.elements); return q;
    }
    // （置き方に拡大の前の回転 pre（issue 1493）を持つブロックは、pre も使って表す。持たないブロックは前のまま位置・回転・拡大だけで、表せなければ断る）
    const tf = asTf(M.clone().multiply(tfMatrix(pc.tf)));
    if (!tf) return 'ゆがむブロック（回したブロックを、左右・上下・前後で違う倍率に伸ばしている）';
    q.tf = tf; return q;
  };
  const list = [one(H.clone().multiply(P))];
  if (pc.mirror) list.push(one(Hm.clone().multiply(MX).multiply(P)));
  if (pc.mirrorZ) list.push(one(H.clone().multiply(MZ).multiply(P)));   // （前後ミラーの写しは元と同じ側：元の入れ物の行列で）
  if (pc.mirror && pc.mirrorZ) list.push(one(Hm.clone().multiply(MX).multiply(MZ).multiply(P)));
  return list.find(x => typeof x === 'string') ?? list;
}
// ---- 1 番目に合わせて統合（issue 1488、Wijick さん 2026-12-03 #色々なツールへの要望「統合の際にエラーが出る場合には、１番目に選択したパーツを親とし、
// それ以降に選択されたパーツは１番目（親）の設定に従って強制的に統合できるようにして下さい」）：
// 設定の違い（形態の条件・形態の遅れ・パージ・ロマン砲変形・付ける骨、骨の違い、塗りの部位の違いで形か色が変わる）で統合できない時、
// 「1 つに統合」のボタンは、1 番目に選んだパーツに合わせて何が変わるかを出して聞き、OK なら 1 番目を親にして統合する：
//   置いたパーツの設定は 1 番目の物。2 番目からのブロックは、今の姿で見えている場所のまま、1 番目のパーツの骨（同じ骨の入れ物にあれば、その骨。無ければ 1 番目の形の一番多い骨）へ移す。
//   カタログのパーツの塗りは 1 番目の部位の塗りになる（自由なパーツはブロックが自分の色を持つので変わらない）。
// 役目のある部品・自由なパーツとカタログのパーツの混ざり・表せないブロック（ゆがむ・取り込んだ形・蝶番など）は、合わせても統合できないので今までどおり止める。
/** 1 番目に合わせる統合の、ブロックの行き先（骨の入れ物の親 P とブロックの骨 bone、そこに入る形の数 n）。base：1 番目の置いたパーツ */
function mergeFrames(base) {
  const it = items[base], d = byId[it.part], g = groups[base], out = [];
  const count = t => { let n = 0; t.traverse(o => { if (o.isMesh && o.userData.pc) n++; }); return n; };
  // （ブロックの骨の名前：自由なパーツは freeparts.js holderKey が読める形、カタログのパーツは groupOf の付ける骨）
  const freeBone = k => (k === 'headw' ? 'head' : /^fore_[lr]$/.test(k) ? `forearm_${k.slice(-1)}` : k);
  if (d.free) {
    out.push({ P: g.parent, bone: 'hips', n: count(g) });
    for (const [k, e] of g.userData.extra) out.push({ P: e.parent, bone: freeBone(k), n: count(e) });
  } else {
    out.push({ P: g.parent, bone: boneOf(d), n: count(g) });
    for (const [k, e] of g.userData.extra) out.push({ P: e.parent, bone: k, n: count(e) });
  }
  return out.filter(f => f.P);
}
/** 置いたパーツ i の、ブロック pc の形が入っている骨の入れ物の親（元と、ミラーの写しが違う入れ物にあればそれも）。形の無いブロックは null */
function holdersOf(i, pc) {
  const g = groups[i], found = [];
  for (const t of [g, ...g.userData.extra.values()]) t.traverse(o => { if (o.isMesh && o.userData.pc === pc && t.parent) found.push({ P: t.parent, inst: o.userData.inst ?? 0 }); });
  if (!found.length) return null;
  const P0 = (found.find(x => x.inst === 0) ?? found[0]).P;
  return { P: P0, Pm: found.find(x => x.P !== P0)?.P ?? P0 };
}
/** 1 番目に合わせると変わる物の行（聞く前に出す） */
function forceChanges(ix, base) {
  const b = items[base], bd = byId[b.part], lines = [];
  const bl = i => [...bonesOf(i).keys()].map(k => boneLabel(k, false)).join('・') || '—';
  const WORDS = [['パージ', it => !!it.purge], ['発動で外れる', it => !!it.sysPurge], ['ロマン砲変形', it => JSON.stringify(it.roman ?? null)], ['形態の条件', it => JSON.stringify(ownWhenOf(it) ?? null)], ['形態の遅れ', it => formDelayOf(it) || 0], ['付ける骨', it => it.bone ?? null]];
  for (const i of ix) {
    if (i === base) continue;
    const it = items[i], d = byId[it.part], what = [];
    if (bl(i) !== bl(base)) what.push(`骨：${bl(i)} → ${bl(base)}（今の場所のまま、「${labelOf(b)}」の骨に付く）`);
    const diff = WORDS.filter(([, f]) => f(it) !== f(b)).map(([w]) => w);
    if (diff.length) what.push(`${diff.join('・')}：「${labelOf(b)}」と同じになる`);
    if (!d.free && d.cat !== bd.cat) what.push(`塗り：「${bd.cat}」の部位の塗りになる（色が変わる事があります）`);
    if (what.length) lines.push(`・${labelOf(it)}\n    ${what.join('\n    ')}`);
  }
  return lines;
}
/** 武器に統合する時（issue 1833）、カタログのパーツのブロック q（元 pc、パーツ d）に今の塗りの色・質感を焼き込む（material と同じ色・透明度・光り方）。
 *  役 keep：統合した武器は自由なパーツなので、塗りの役で塗り直さない（後で機体の塗りを変えても、この色のまま） */
function bakePaint(q, pc, d) {
  const op = opacityOf(pc, paint), glow = !!pc.glow, fin = finishOf(pc, paint);
  Object.assign(q, { color: colorOf(pc, d.cat ?? '', paint), metal: glow ? 0 : 0.45, rough: 0.5, ...(fin ?? {}), glow, role: 'keep' });
  if (op != null) q.opacity = op; else delete q.opacity;
}
/** 武器に統合した武器 nd（元 src）の、名前で決まる点（形態 1 の銃口・刃の先：xsengine.js weaponPoints の決め方）が、足したブロックで変わる時は、
 *  元の武器の所に置く（issue 1833：足したパーツに「マズル」のブロックがあると、銃口の印がずれた）。置いてある点・握りは変えない */
function keepWeaponPoints(nd, src) {
  const solid = list => list.filter(pc => !isSub(pc) && !pc.blockout && (pc.kind ?? 'hull') !== 'mesh');
  const boxOf = list => { const b = new THREE.Box3(); for (const pc of list) b.union(new THREE.Box3().setFromBufferAttribute(soloGeo(pc).attributes.position)); return b; };
  const muzzle = list => { const b = boxOf(solid(list).filter(pc => /マズル|銃口/.test(pc.name ?? ''))); return b.isEmpty() ? null : b.getCenter(new THREE.Vector3()).toArray(); };
  // 刃の先：「柄」「刃先」「先端」の名前のブロックがあればその、無ければ光らないブロック全部の、握りから一番遠い端（武器の模型の −Z ＝ パーツの −y）
  const tipY = list => { const s = solid(list), named = s.filter(pc => /柄|刃先|先端/.test(pc.name ?? '')), b = boxOf(named.length ? named : s.filter(pc => !isGlowPart(pc))); return b.isEmpty() ? null : b.min.y; };
  const r4 = v => Math.round(v * 1e4) / 1e4, pts = structuredClone(nd.wpts ?? {}), p1 = pts[1] ?? {};
  if (!p1.muzzle) { const a = muzzle(src.pieces), b = muzzle(nd.pieces); if (a && (!b || a.some((v, k) => Math.abs(v - b[k]) > 1e-6))) p1.muzzle = a.map(r4); }
  // （刃の先は、名前で刃の先の決まる武器（「柄」「刃先」「先端」のブロックを持つ剣など）だけ：銃に「刃の先」の印を増やさない）
  const bladed = solid(src.pieces).some(pc => /柄|刃先|先端/.test(pc.name ?? '')), h = src.hand ?? [0, 0, 0];
  if (!p1.tip && bladed) { const a = tipY(src.pieces), b = tipY(nd.pieces); if (a != null && (b == null || Math.abs(a - b) > 1e-6)) p1.tip = [h[0], a, h[2]].map(r4); }
  if (p1.muzzle || p1.tip) { pts[1] = p1; nd.wpts = pts; }
}
/** 選んでいるもの（2 つ以上）を 1 つの自分のパーツに統合する。統合できた時は新しいパーツ、できなかった時は null（理由は note に 1 行）。
 *  finish(nd, it)：形が変わっていないのを確かめた後、残す前に、統合したパーツ nd と置いたパーツ it に手を入れる（「武器にする」toWeaponPicked）
 *  force：1 番目に選んだパーツに合わせて統合する（issue 1488）。できなかった時、1 番目に合わせれば統合できる理由なら mergePicked.forceable が true */
function mergePicked({ force = false, finish = null } = {}) {
  mergePicked.forceable = false; mergePicked.why = '';
  if (PE.active()) return null;
  syncPicked();
  const ix = picked.filter(i => items[i] && !items[i].tmp);
  const no = (why, forceable = false) => { mergePicked.forceable = forceable && !force; mergePicked.why = why; note(`統合しませんでした：${why}`, true); return null; };
  if (ix.length < 2) return no('Ctrl か Shift を押しながら、置いたパーツを 2 つ以上選びます');
  const defs = ix.map(i => byId[items[i].part]);
  if (defs.some(d => !d)) return no('パーツが見つからない物がある');
  // 武器に統合（issue 1833、アズキトギさん 2026-12-14 #色々なツールへの要望、依頼主 2026-12-14「1-A」）：武器が 1 つ入っている時は、選んだ順によらず武器を親にする。武器のブロックはそのまま、
  // ほかのパーツのブロックは今見えている場所のまま武器の骨へ移す（1 番目に合わせる統合と同じ移し方）。カタログのパーツは今の塗りの色を焼き込む
  // （武器のブロックは自分の色を持つため）。握り・銃口・刃の点は元の武器の物のまま（名前で決まる点は、変わるなら元の所に置く）。
  // 武器が 2 つ以上の時は統合しない（握りと「元の武器」は武器 1 つに 1 組）
  const wix = ix.filter(i => byId[items[i].part].tab === 'weapon');
  if (wix.length > 1) return no('武器が 2 つ以上ある（武器に統合できるのは、武器 1 つとほかのパーツです）');
  const toWeapon = wix.length === 1, follow = force || toWeapon;
  // 基準：ふだんは今選んでいるパーツ。1 番目に合わせる時は、1 番目に選んだパーツ（picked は選んだ順）。武器に統合する時は武器
  const base = toWeapon ? wix[0] : force ? ix[0] : ix.includes(selected) ? selected : ix[0];
  // 役目のある部品（噴射口・盾・武器の点・ラック・効果）は 1 つずつのまま。武器の飾り（見た目だけの武器）は、武器に統合する時・「武器にする」時は混ぜられる
  // （Wijick さん 2026-12-31 #モデラーだけ：飾りで置いたバズーカが「役目のある部品」と断られ、武器にできなかった）
  for (const i of ix) {
    const it = items[i], d = byId[it.part];
    if (isJet(it)) return no(`${labelOf(it)} は噴射口（役目のある部品は統合できません）`);
    if (it.bone === 'shield') return no(`${labelOf(it)} は盾（役目のある部品は統合できません）`);
    if (isFx(it) || isStow(it) || (d.deco && !toWeapon)) return no(`${labelOf(it)} は役目のある部品（統合できません）`);
    if (i === base && toWeapon) { if (it.joint || it.jt) return no(`${labelOf(it)} はジョイントにつながっている`); continue; }   // （武器のブロックは移さない）
    // （武器に統合する時は、銃の部品の名前（「マズル」など）のブロックを持つ自由なパーツも足せる：銃口などの点は元の武器の物のまま、keepWeaponPoints）
    if (d.wpts?.length || d.tab === 'weapon' || (!toWeapon && d.free && d.pieces.some(pc => !pc.blockout && isHeldPart(pc)))) return no(`${labelOf(it)} は武器の点を持つ部品（統合できません）`);
    if (it.forms || d.pieces.some(pc => pc.forms)) return no(`${labelOf(it)} は形態 2 からの置き方を持っている（形態ごとの置き方が違う物は統合できません）`);
    if (it.joint || it.jt) return no(`${labelOf(it)} はジョイントにつながっている`);
  }
  if (!toWeapon && new Set(defs.map(d => !!d.free)).size > 1) return no('自由なパーツ（機体エディタの形式）とカタログのパーツが混ざっている');
  // 形態の条件・パージ・ロマン砲変形は、みな同じ物だけ（統合したパーツに 1 つで持つ）。1 番目に合わせる時は 1 番目の物
  const keyOf = it => JSON.stringify([!!it.purge, !!it.sysPurge, it.roman ?? null, ownWhenOf(it) ?? null, formDelayOf(it) || 0, it.bone ?? null]);
  if (!follow && new Set(ix.map(i => keyOf(items[i]))).size > 1) return no('形態の条件・形態の遅れ・パージ・発動で外れる・ロマン砲変形・付ける骨のどれかが違う物が混ざっている', true);
  const bones = i => [...bonesOf(i).keys()].sort().join();
  if (!follow && new Set(ix.map(bones)).size > 1) return no(`骨が違う物が混ざっている（${[...new Set(ix.map(i => [...bonesOf(i).keys()].map(k => boneLabel(k, false)).join('・')))].join(' と ')}）`, true);
  // 基準のパーツの座標へ：骨の入れ物の中の置き方（groups の行列）どうしで移す（腕・脚の寸法の調整も入った行列）
  for (const i of ix) groups[i].updateMatrix();
  const toBase = groups[base].matrix.clone().invert();
  // 1 番目に合わせる時：2 番目からのブロックは、今の姿の世界の置き方のまま、行き先の骨の入れ物の中の 1 番目の置き方へ移す
  //   H = (行き先の入れ物の世界の行列 × 1 番目の置き方)⁻¹ × (今の入れ物の世界の行列 × そのパーツの置き方)。同じ入れ物の中なら、ふだんの H と同じ
  //   （武器に統合する時は、どれも武器の形の一番多い骨（手持ちなら前腕）へ：腕を動かすと武器と一緒に動く）
  const frames = follow ? mergeFrames(base) : [], main = frames.reduce((a, f) => (f.n > (a?.n ?? -1) ? f : a), null);
  if (follow) scene.updateMatrixWorld(true);
  const into = (P, i) => { const f = (toWeapon ? null : frames.find(x => x.P === P)) ?? main; return { f, H: f.P.matrixWorld.clone().multiply(groups[base].matrix).invert().multiply(P.matrixWorld.clone().multiply(groups[i].matrix)) }; };
  // 並び：引くブロックを持つパーツを先に（引くブロックは自分より上に並ぶブロックだけを削る）
  //   （武器に統合する時は武器を先に：書き出しは名前で決まる銃口を、並びの最初の物から取る）
  const order = [...ix].sort((x, y) => (toWeapon && (x === base || y === base) ? (x === base ? -1 : 1) : (byId[items[y].part].pieces.some(isSub) ? 1 : 0) - (byId[items[x].part].pieces.some(isSub) ? 1 : 0)));
  // 削る相手の組（cg、partgeo.js cutsOf。issue 1433、Wijick さん 2026-12-01「「引くブロックが2つ以上ある」場合でも、そのまま統合できるようにして下さい」）：
  // 元のパーツごとに組 k を付け（前に統合した組は 'k.その組' に下げる）、引くブロックが元のパーツの中だけを削るようにする。
  // 引くブロックも組も無い時は付けない（今までの統合と同じ文書）
  const grouped = order.some(i => byId[items[i].part].pieces.some(pc => isSub(pc) || pc.cg != null));
  const pieces = [];
  for (const [k, i] of order.entries()) {
    const d = byId[items[i].part], H = toBase.clone().multiply(groups[i].matrix);
    let last = null;   // （形の無いブロック（引くブロックなど）は、その前のブロックと同じ入れ物の物として移す：削る相手と同じ座標に置くため）
    for (const pc of d.pieces) {
      let got;
      if (toWeapon && i === base) got = [structuredClone(pc)];   // 武器のブロック：手を付けない
      else if (follow && i !== base) {
        const h = holdersOf(i, pc) ?? last ?? { P: groups[i].parent, Pm: groups[i].parent };
        last = { P: h.P, Pm: h.P };
        const a = into(h.P, i), m = h.Pm === h.P ? a : into(h.Pm, i);
        got = movedPieces(pc, a.H, !!d.free, m.H, toWeapon);
        if (d.deco && typeof got !== 'string') for (const q of got) { delete q.pivot; delete q.gun; delete q.noHeight; if (!q.glow) delete q.noHit; }   // （飾りの印を外す：ふつうの武器のブロックに戻す）
        if (typeof got !== 'string') got.forEach((q, n) => { q.bone = (n ? m : a).f.bone; if (toWeapon && !d.free && !(d.deco && (pc.role ?? 'keep') === 'keep')) bakePaint(q, pc, d); });
      } else got = movedPieces(pc, H, !!d.free);
      if (typeof got === 'string') return no(`${labelOf(items[i])} に${got}がある`);
      if (grouped) for (const q of got) q.cg = q.cg == null ? String(k) : `${k}.${q.cg}`;
      pieces.push(...got);
    }
  }
  const before = shapeSign(ix, follow), keep = structuredClone(items), tol = Math.max(1e-4, new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()).length() * 2e-4);
  const src = byId[items[base].part], nd = makeUserCopy(src);
  nd.name = `${src.name.replace(/（改）$/, '')}（統合）`;
  setOrigins(nd, joinOrigins(ix.map(i => byId[items[i].part])));   // （まとめた全部のパーツの出どころを残す）
  nd.pieces.length = 0; nd.pieces.push(...pieces);   // （並びは入れ替えずに中身を替える：頭のパーツは、頭の組み立ての目次の写しも同じ並びを指している）
  if (toWeapon) keepWeaponPoints(nd, src);
  const b = items[base], { part, ...rest } = b, it = { ...rest, part: nd.id }, baseName = labelOf(b);
  if (it.grp && !items.some((x, j) => !ix.includes(j) && x.grp === it.grp)) delete it.grp;   // （グループの全部をまとめたら、グループは無くなる）
  const at = Math.min(...ix);
  items = [...items.slice(0, at).filter((_, j) => !ix.includes(j)), it, ...items.slice(at).filter((_, j) => !ix.includes(j + at))];
  selected = at; picked = [at];
  rebuild();
  if (!sameSign(before, shapeSign([at], follow), tol)) {
    items = keep; selected = base; picked = ix; unregisterUser(nd.id); rebuild(); attachGizmo(); renderList(); fillFields();
    if (toWeapon) return no('武器に統合すると、今の場所から形がずれてしまう');
    return force ? no('1 番目に合わせても、まとめると今の場所から形がずれてしまう（左右に分かれるブロックなど）')
      : no('まとめると形か色が変わってしまう（骨・塗りの部位の違う物が混ざっているかもしれません）', true);
  }
  if (finish) { finish(nd, it); selected = items.indexOf(it); picked = [selected]; rebuild(); }
  keepUser(nd); attachGizmo(); renderList(); fillFields(); save();
  note(`${ix.length} 個を 1 つの自分のパーツ「${nd.name}」（ブロック ${pieces.length} 個）に統合しました${toWeapon ? `（武器「${baseName}」に。カタログのパーツの色は今の塗りの色のまま）` : force ? `（1 番目の「${baseName}」に合わせた）` : ''}（元に戻すで元の並びへ）`);
  return nd;
}
// ---- 武器にする（Wijick さん 2026-12-31 #モデラーだけ「折角バズ作ったのになぜか武器判定がなくて武器に投稿できない」、依頼主 2026-12-31「作って」; 作り 独自）：
// 「手持ちの武器」の印（def.tab = 'weapon'）は「新しい武器を作る」か元からある武器を直した物にしか付かず、ふつうのパーツで作った銃は後から武器にできなかった。
// 選んだ置いたパーツ（1 つから）を、仮の武器（小さな箱 1 つ）へ「武器に統合」して（形・色はそのまま、issue 1833 と同じ道）、仮の箱を外し、握りと向きを決める
/** 銃口・刃の先（無ければ前 +z に長い形の前）が下（−y：腕を下ろした姿勢の銃の向き）を向く回転。そのままでよければ null */
function weaponTurn(pieces) {
  const boxOf = list => { const b = new THREE.Box3(); for (const pc of list) b.union(new THREE.Box3().setFromBufferAttribute(soloGeo(pc).attributes.position)); return b; };
  const solid = pieces.filter(pc => !isSub(pc) && !pc.blockout), all = boxOf(solid), size = all.getSize(new THREE.Vector3());
  const front = boxOf(solid.filter(pc => /マズル|銃口|刃先|先端/.test(pc.name ?? '')));
  const d = front.isEmpty() ? new THREE.Vector3(0, 0, size.z > Math.max(size.x, size.y) ? 1 : 0) : front.getCenter(new THREE.Vector3()).sub(all.getCenter(new THREE.Vector3()));
  const [ax, ay, az] = d.toArray().map(Math.abs);
  if (Math.max(ax, ay, az) < 1e-6 || (ay >= ax && ay >= az && d.y < 0)) return null;
  const X = a => new THREE.Matrix4().makeRotationX(a), Y = a => new THREE.Matrix4().makeRotationY(a);
  if (ay >= ax && ay >= az) return X(Math.PI);
  return X(Math.PI / 2).multiply(Y(az >= ax ? (d.z > 0 ? 0 : Math.PI) : d.x > 0 ? -Math.PI / 2 : Math.PI / 2));   // （前 +z へ向けてから、前を下へ・上を前へ倒す）
}
/** 「武器にする」のボタン：選んだ置いたパーツを 1 つの手持ちの武器にして、右手に持たせる。できた時は新しい武器、できなかった時は null（理由は note に 1 行） */
function toWeaponPicked() {
  if (busy()) return null;
  syncPicked();
  const ix = picked.filter(i => items[i] && !items[i].tmp), no = why => { note(`武器にできませんでした：${why}`, true); return null; };
  if (!ix.length) return no('置いたパーツを選んでください');
  if (ix.some(i => byId[items[i].part]?.tab === 'weapon')) return no('もう武器のパーツが入っている（武器にほかのパーツを足す時は「1 つに統合」）');
  const was = items, h = handNow() ?? [-0.59, 1.6, 0], name = items[ix[0]].name ?? byId[items[ix[0]].part]?.name ?? '武器';
  // 仮の武器：右手の中心の小さな箱（ブロックの骨は右の前腕）
  const seed = { ...freeDef(freeId(), '武器', [{ name: '握り', pts: [[-0.01, -0.01], [0.01, -0.01], [0.01, 0.01], [-0.01, 0.01]], depth: 0.02, bone: 'forearm_r', pos: h, color: '#808080' }], { tab: 'weapon', from: 'new' }), cat: WEAPON_CAT, hand: h.map(v => round(v, 4)) };
  registerUser(seed);
  items = [...items, { part: seed.id, mov: [0, 0, 0], rot: [0, 0, 0], scal: [1, 1, 1] }];
  picked = [...ix, items.length - 1]; selected = ix[0];
  let turned = false, swapped = false, nd = null;
  try {
    rebuild();
    nd = mergePicked({ finish: (d, it) => {
      let list = d.pieces.slice(seed.pieces.length);   // （武器のブロックが先に並ぶので、仮の箱は先頭）
      const T = weaponTurn(list), moved = T && list.map(pc => movedPieces(pc, T, true, T, true));
      if (moved?.every(Array.isArray)) { list = moved.flat(); turned = true; }
      d.name = name;
      // 握り：「握り」「グリップ」「柄」のブロックの真ん中、無ければ形の真ん中（後は「武器を作る」の点「握り」で動かす）
      const box = new THREE.Box3(), grip = list.filter(pc => !isSub(pc) && /握り|グリップ|柄/.test(pc.name ?? ''));
      for (const pc of grip.length ? grip : list.filter(pc => !isSub(pc) && !pc.blockout)) box.union(new THREE.Box3().setFromBufferAttribute(soloGeo(pc).attributes.position));
      // 握りが右手の中心に来る所へ形を移す（体の無い機体では seatWeapons が動かさず、画面の外に残っていた）
      const at = box.getCenter(new THREE.Vector3()).toArray(), M = new THREE.Matrix4().makeTranslation(...seed.hand.map((v, k) => v - at[k])), put = list.map(pc => movedPieces(pc, M, true, M, true));
      if (put.every(Array.isArray)) { list = put.flat(); d.hand = seed.hand.slice(); } else d.hand = at.map(v => round(v, 4));
      d.pieces.length = 0; d.pieces.push(...list);
      delete it.hand; it.mov = [0, 0, 0];   // （右手の所へは seatWeapons が置く）
      const n = items.length;
      items = items.filter(x => x === it || byId[x.part]?.tab !== 'weapon'); swapped = items.length !== n;   // （武器は 1 つ：「武器」のタブで持たせる時と同じに入れ替える）
    } });
  } finally {
    if (!nd) { items = was; picked = ix; selected = ix[0]; }
    unregisterUser(seed.id);
    if (!nd) { rebuild(); attachGizmo(); renderList(); fillFields(); }
  }
  if (!nd) return no(mergePicked.why);
  showTab('weapon');
  const rest = kept().length - 1;
  note(`「${name}」を手持ちの武器にして、右手に持たせました${turned ? '（銃口が下を向くように回しました）' : ''}${swapped ? '（前の武器と入れ替え）' : ''}。左の「武器を作る」で握りと銃口の点を合わせてください。`
    + (rest ? `「みんなの機体」の「武器」に出す時は、ほかの置いたパーツ ${rest} 個を外してから投稿します。` : 'このまま投稿すると「みんなの機体」の「武器」に並びます。') + '元に戻すで元の並びへ');
  return nd;
}
/** 「1 つに統合」のボタン：統合できず、1 番目に合わせれば統合できる時は、変わる物を出して聞き、OK なら 1 番目に合わせて統合する（issue 1488） */
function mergeOrForce() {
  const nd = mergePicked();
  if (nd || !mergePicked.forceable) return nd;
  syncPicked();
  const ix = picked.filter(i => items[i] && !items[i].tmp), base = ix[0], lines = forceChanges(ix, base);
  const msg = `統合できません：${mergePicked.why}\n\n1 番目に選んだ「${labelOf(items[base])}」を親にして、ほかのパーツをその設定に合わせて統合しますか？\n`
    + `（ブロックは今の場所のまま。置いたパーツの設定は「${labelOf(items[base])}」の物になります）\n\n変わる物：\n${lines.length ? lines.join('\n') : '・塗り・骨の入れ物（形と場所はそのまま）'}\n\n元に戻す（Ctrl+Z）1 回で元の並びへ戻ります。`;
  if (!confirm(msg)) return null;
  return mergePicked({ force: true });
}
// ---- 骨ごとに選ぶ（issue #1008、テスター アズキトギさん 2026-11-20「特定の骨に紐付けされたパーツ全てをまとめて移動」）：
// 選んでいるパーツの骨に付いたパーツを全部選ぶ。選んだ後は、今のまとめて動かすつまみがそのまま効く。
// パーツの骨は、その形が入っている骨の入れ物（カタログの部品は「付ける骨」の欄と同じ。自由な部品（機体エディタの形式）は、形ごとに骨の入れ物へ分かれるので、
// 形の入っている骨の全部）。2 つ以上の骨にまたがるパーツは、どの骨でも選ばれ、動かすとまるごと動く（パーツの位置は 1 つなので）。
// 選んでいるパーツが 2 つ以上の骨にまたがる時は、どの骨かを欄で選ぶ（既定は形の一番多い骨）。
// 左右のある骨（上腕・前腕・太もも・すね・足など）は、既定は同じ側だけ。「左右の両側」に印を付けると反対側の同じ骨も。隠しているパーツ（パージ後・撃ち切り後を見る）は選ばない
/** 骨の入れ物 h の名前（'arm_l' など。頭の 2 つの入れ物は 'head' に揃える。盾の入れ物は左の前腕と同じ物なので、盾の印のパーツだけ 'shield'） */
function holderName(h, it) {
  if (it.bone === 'shield' && h === itemsIn.shield) return 'shield';
  const k = Object.keys(itemsIn).find(n => n !== 'shield' && itemsIn[n] === h) ?? 'hips';
  return k === 'headw' || k === 'neck' ? 'head' : k;   // （頭のパーツの首も、選ぶ時は頭のまま：issue 1362 で胴に付く入れ物に分けた）
}
/** 置いたパーツ i の形が入っている骨と、その形の数（Map。形の多い順）。組み上がっていなければ空 */
function bonesOf(i) {
  const it = items[i], g = groups[i], m = new Map();
  if (!it || !g?.parent) return m;
  for (const t of [g, ...g.userData.extra.values()]) {
    if (!t.parent) continue;
    let n = 0; t.traverse(o => { if (o.isMesh && o.userData.pc) n++; });
    if (n) { const k = holderName(t.parent, it); m.set(k, (m.get(k) ?? 0) + n); }
  }
  if (!m.size) m.set(holderName(g.parent, it), 0);   // （形の無いパーツは、位置の乗る骨）
  return new Map([...m].sort((x, y) => y[1] - x[1]));
}
const boneBase = k => k.replace(/_[lr]$/, '');
// （名前はモーションエディタの関節と同じ表 bonenames.js、左右は「左の上腕」の形：issue 1755。左右の両側の時は左右を付けない）
const boneLabel = (k, both) => (boneBase(k) !== k && !both ? boneName(k) : BONE_WORDS[boneBase(k)] ?? boneName(k));
/** 選んでいるパーツの、選ぶ骨（欄で選んだ物。無ければ形の一番多い骨） */
function boneToPick() {
  const bs = selected >= 0 ? [...bonesOf(selected).keys()] : [], v = $('#fPickBone').value;
  return bs.includes(v) ? v : bs[0] ?? null;
}
/** 骨 k に付いたパーツの番号の並び（both：左右の両側） */
function onBone(k, both) {
  if (!k) return [];
  const hit = both && boneBase(k) !== k ? o => boneBase(o) === boneBase(k) : o => o === k;
  return items.flatMap((_, j) => (groups[j]?.visible !== false && [...bonesOf(j).keys()].some(hit) ? [j] : []));
}
function pickBone() {
  if (PE.active() || selected < 0) return;
  const k = boneToPick(), sided = !!k && boneBase(k) !== k, both = sided && $('#fBoneBoth').checked, list = onBone(k, both);
  if (!list.length) return;
  picked = list; if (!picked.includes(selected)) selected = picked[0];
  attachGizmo(); renderList(); fillFields(); flash(picked);
  const wide = list.filter(j => bonesOf(j).size > 1).length;
  note(`「${boneLabel(k, both)}」に付いたパーツ ${list.length} 個を選びました。つまみ（移動・回転・拡大）でまとめて動く${wide ? `（そのうち ${wide} 個はほかの骨にもまたがるので、まるごと動く）` : ''}`);
}
/** 「この骨の部品を全部選ぶ」の欄を、選んでいるパーツに合わせる */
function showBoneBar() {
  const bs = selected >= 0 ? [...bonesOf(selected).keys()] : [];
  $('#boneBar').hidden = !bs.length;
  if (!bs.length) return;
  const sel = $('#fPickBone'), keep = sel.dataset.of === String(selected) ? sel.value : '';   // （ほかのパーツを選んだら、形の一番多い骨から）
  sel.dataset.of = String(selected);
  sel.innerHTML = bs.map(b => `<option value="${b}">${boneLabel(b, false)}</option>`).join('');
  sel.value = bs.includes(keep) ? keep : bs[0]; sel.hidden = bs.length < 2;
  const k = sel.value, sided = boneBase(k) !== k, both = sided && $('#fBoneBoth').checked;
  $('#bPickBone').textContent = `「${boneLabel(k, both)}」の部品を全部選ぶ（${onBone(k, both).length} 個）`;
  $('#fBoneBothL').hidden = !sided;
}
/** 写した並びのグループを、元と別の新しいグループにする（写したものどうしは同じグループのまま） */
function regroup(list) {
  const map = new Map(), used = new Set(items.map(it => it.grp).filter(Boolean));
  let n = 1;
  for (const it of list) if (it.grp) { if (!map.has(it.grp)) { while (used.has(`g${n}`)) n++; map.set(it.grp, `g${n}`); used.add(`g${n}`); } it.grp = map.get(it.grp); }
  return list;
}
/** 足したもの（items の後ろ n 個）を選ぶ */
const pickLast = n => { picked = items.map((_, j) => j).slice(-n); selected = items.length - 1; attachGizmo(); renderList(); fillFields(); };
// ---- 選んだパーツを光らせて知らせる：3D のそのパーツ・カタログのそのパーツのボタン・一覧の行が、2 回点滅する（依頼主の案）。
// 3D で押せば「カタログのどれか」が、一覧・カタログから選べば「機体のどこか」が分かる
const flashMat = new THREE.MeshBasicMaterial({ color: 0x6fb3ff, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
let flashing = null;   // { meshes: 重ねた光, t0 }
const FLASH_MS = 900;
function endFlash() { if (!flashing) return; for (const m of flashing.meshes) m.parent?.remove(m); flashing = null; }
/** 置いたパーツ（items の番号の並び）を点滅させる。カタログのボタンと一覧の行は、最初の 1 個のもの */
function flash(ix) {
  endFlash();
  const meshes = [];
  for (const i of ix) for (const t of groups[i] ? [groups[i], ...groups[i].userData.extra.values()] : []) t.traverse(o => { if (o.isMesh && o.userData.pc && o.material !== flashMat) meshes.push(o); });
  flashing = { t0: performance.now(), meshes: meshes.map(o => { const m = new THREE.Mesh(o.geometry, flashMat); m.renderOrder = 8; m.raycast = () => {}; o.add(m); return m; }) };
  for (const el of document.querySelectorAll('.flash')) el.classList.remove('flash');
  const blink = el => { if (!el) return; void el.offsetWidth; el.classList.add('flash'); el.scrollIntoView({ block: 'nearest' }); };
  blink(catButtons.get(items[ix[0]]?.part));
  blink($('#items').children[ix[0]]);
}
function flashTick(now) {
  if (!flashing) return;
  const t = (now - flashing.t0) / FLASH_MS;
  if (t >= 1) { endFlash(); return; }
  flashMat.opacity = 0.55 * Math.abs(Math.sin(t * Math.PI * 2));   // 2 回
}
const ONE_EACH = new Set(['前スカート', '横スカート', '後ろスカート', '太もも', 'すね', '足']);
function renderList() {
  const el = $('#items');
  el.innerHTML = '';
  // （ジョイントの親子：選んでいる物のジョイントの付け根・つながるパーツ・親の付け根の行の左に、3D の線と同じ色の帯。issue 1360 の 3）
  const sit = selected >= 0 && !PE.active() ? items[selected] : null, rowMk = jointRowMarks(items, sit, shownJoint(sit, jointRoot(items, sit)));
  items.forEach((it, i) => {
    const d = document.createElement('div');
    d.className = picked.includes(i) ? 'sel' : '';
    if (rowMk.has(it)) d.style.boxShadow = `inset 4px 0 0 ${rowMk.get(it)}`;
    // 1 か所に 1 つの部位（スカート・太もも・すね・足）が同じ側に 2 つ以上あれば、重なっていると知らせる（別々に動くので、板が 2 枚に見える）
    const cat = byId[it.part]?.cat, dup = ONE_EACH.has(cat) ? items.findIndex((o, j) => j !== i && byId[o.part]?.cat === cat && sideOf(o) === sideOf(it)) : -1;
    d.innerHTML = `<span>${i + 1}. ${labelOf(it)}${it.grp ? ` <b class="grp" title="グループ（押すと全部が選ばれる。1 つだけはダブルクリック）">［${it.grp.replace(/^g/, 'グループ ')}］</b>` : ''}${it.bone ? ` <i class="bone">骨：${BONE_PICK.find(([b]) => b === it.bone)?.[1] ?? it.bone}</i>` : ''}${it.purge ? ' <i class="bone" title="パージで外れる">パージ</i>' : ''}${it.sysPurge ? ' <i class="bone" title="特殊システムの発動で外れる（AXIS の発動・飛行形態に入った時）">発動外</i>' : ''}${jointsOn(it).length ? ` <i class="bone" title="ジョイントの付け根（親）。かっこの中は、つながっているパーツ（子）の数（issue 1225・1360）">ジョイント ${jointsOn(it).map(j => `${j.id}（子 ${jointKids(items, it, j).length}）`).join('・')}</i>` : ''}${it.jt ? ` <i class="bone" title="ジョイントにつながっている（子）。かっこの中は付け根（親）の番号。形態 2 からのずらす・回すはジョイントで決まる">→${it.jt}（親 ${(() => { const p = jointParent(items, it); return p ? `${items.indexOf(p) + 1} 番` : 'なし'; })()}）</i>` : ''}${it.ride ? ` <i class="bone" title="パーツの中のジョイントでつないだブロックに付いている。形態 2 からのずらす・回すは、そのブロックの動きで決まる">→${items.indexOf(rideHost(items, it)) + 1} 番の ${it.ride.jt}</i>` : ''}${it.roman ? ` <i class="bone" title="ロマン砲変形：スロット ${it.roman.s} を撃ち切ると${it.roman.m === 'd' ? '外れる' : '出る'}">撃切${it.roman.s}${it.roman.m === 'd' ? '外' : '出'}</i>` : ''}${dup >= 0 ? ` <b style="color:#e8a33d">⚠ ${dup + 1} 番と同じ部位（重なっている）</b>` : ''}</span>`;
    d.onclick = e => (e.detail >= 2 && !(e.ctrlKey || e.shiftKey || e.metaKey) ? selectOne(i) : select(i, e.ctrlKey || e.shiftKey || e.metaKey));   // 2 度目の押し（ダブルクリック）はグループの中の 1 つだけ（行は押すたびに作り直すので dblclick は届かない）
    el.appendChild(d);
  });
  $('#sel').hidden = selected < 0;
  const many = picked.length > 1, grouped = picked.some(i => items[i]?.grp), oneGroup = many && picked.every(i => items[i]?.grp && items[i].grp === items[picked[0]].grp);
  for (const r of document.querySelectorAll('#sel .one')) r.hidden = many;
  $('#multiInfo').hidden = !many;
  if (many) $('#multiInfo').textContent = `${picked.length} 個を選んでいます${oneGroup ? `（${items[picked[0]].grp.replace(/^g/, 'グループ ')}）` : ''}。つまみ（移動・回転・拡大）でまとめて動く`;
  $('#bGroup').hidden = !many || oneGroup; $('#bUngroup').hidden = !grouped; $('#bMerge').hidden = !many;
  $('#bToWeapon').hidden = !!shipKind() || !picked.some(i => items[i] && !items[i].tmp) || picked.some(i => byId[items[i]?.part]?.tab === 'weapon');
  fillMulti();   // まとめて数値で動かす（issue 1190）
  showBoneBar();   // 骨ごとに選ぶ（issue #1008）
  renderJetShield();
  renderFx();
  renderStow();
}
const FIELDS = { mx: ['mov', 0], my: ['mov', 1], mz: ['mov', 2], rx: ['rot', 0], ry: ['rot', 1], rz: ['rot', 2], sx: ['scal', 0], sy: ['scal', 1], sz: ['scal', 2] };
function fillFields() {
  if (selected < 0) return;
  const it = items[selected];
  $('#fName').value = it.name ?? byId[it.part]?.name ?? it.part;
  const picks = bonePicks(it), b0 = canPickBone(it) ? boneOf(byId[it.part]) : '';
  const auto = BONE_PICK.find(([b]) => b === b0)?.[1] ?? (!canPickBone(it) && hasBarrel(it) ? '真ん中から左・右で分ける' : !canPickBone(it) && picks.length ? 'ブロックごと' : '部位の決まり');
  $('#fBone').innerHTML = `<option value="">自動（${auto}）</option>` + picks.map(([b, l]) => `<option value="${b}">${l}${['arm', 'shoulder', 'fore', 'leg', 'shin', 'foot'].includes(b) ? `（${sideOf(it) === 'l' ? '+x' : '−x'} の側）` : ''}</option>`).join('');
  $('#fBone').value = it.bone ?? ''; $('#fBone').disabled = !picks.length;
  $('#fPurge').checked = pickedList().every(i => items[i].purge);
  $('#fSysPurge').checked = pickedList().every(i => items[i].sysPurge);
  sysPurgeWarn();
  { const r = pickedList().map(i => items[i].roman ? `${items[i].roman.s}${items[i].roman.m}` : ''); $('#fRoman').value = r.every(v => v === r[0]) ? r[0] : ''; }
  for (const [id, [k, j]] of Object.entries(FIELDS)) $('#' + id).value = it[k][j];
  fillJetDir();
  fillItemForm();
  fillJoint();
  fillMulti();
  fillDecal();
}
for (const [id, [k, j]] of Object.entries(FIELDS)) $('#' + id).oninput = () => {
  if (selected < 0) return;
  const it = items[selected], v = parseFloat($('#' + id).value);
  if (!Number.isFinite(v)) return;
  it[k][j] = v; applyToGroup(it, groups[selected]); placeJoints(); applyPose(); save();
};
$('#fName').oninput = () => { if (selected >= 0) { items[selected].name = $('#fName').value; renderList(); save(); } };
// 付ける骨：立った姿勢の位置はそのまま（骨の入れ物は、どれも立った姿勢の世界の座標）、動かす時にその骨と一緒に動く
$('#fBone').onchange = () => { const it = items[selected], b = $('#fBone').value, picks = bonePicks(it); if (!picks.length || (b && !picks.some(([x]) => x === b))) return; if (b) it.bone = b; else delete it.bone; rebuild(); save();
  if (b === 'tire') note(anyWheelsDrive(adj) ? 'このパーツまるごとを 1 本のタイヤにしました（左右ミラーのブロックは左と右の 2 本）。ゲームで進む速さに合わせて回る' : 'このパーツまるごとを 1 本のタイヤにしました。回すには、右の「足回り」の「動かし方」で「装輪式」を選ぶ'); };
// パージで外れる（issue #745）：選んでいる部品（いくつか選んでいれば全部）に印 item.purge を付ける・外す。左右の対の部品は、反対側（同じパーツで x だけが逆）にも同じ印
const twinOf = i => { const it = items[i]; if (!it || Math.abs(it.mov[0]) < 1e-4) return -1; return items.findIndex((o, j) => j !== i && o.part === it.part && Math.abs(o.mov[0] + it.mov[0]) < 1e-3 && Math.abs(o.mov[1] - it.mov[1]) < 1e-3 && Math.abs(o.mov[2] - it.mov[2]) < 1e-3); };
$('#fPurge').onchange = () => {
  if (selected < 0) return;
  const on = $('#fPurge').checked, set = new Set(pickedList()), mine = set.size;
  for (const i of [...set]) { const t = twinOf(i); if (t >= 0) set.add(t); }
  for (const i of set) { if (on) items[i].purge = true; else delete items[i].purge; }
  rebuild(); save(); note(`${set.size} 個を${on ? 'パージで外れる部品にしました' : 'パージで外れない部品に戻しました'}${set.size > mine ? '（左右の対の反対側も）' : ''}`);
};
// 特殊システムの発動で外れる（issue 1546）：選んでいる部品（いくつか選んでいれば全部）に印 item.sysPurge を付ける・外す。左右の対の部品は反対側にも（「パージで外れる」と同じ）
$('#fSysPurge').onchange = () => {
  if (selected < 0) return;
  const on = $('#fSysPurge').checked, set = new Set(pickedList()), mine = set.size;
  for (const i of [...set]) { const t = twinOf(i); if (t >= 0) set.add(t); }
  for (const i of set) { if (on) items[i].sysPurge = true; else delete items[i].sysPurge; }
  rebuild(); save(); sysPurgeWarn();
  note(`${set.size} 個を${on ? '特殊システムの発動で外れる部品にしました' : '特殊システムの発動で外れない部品に戻しました'}${set.size > mine ? '（左右の対の反対側も）' : ''}`);
};
// ロマン砲変形（issue #795）：選んでいる部品（いくつか選んでいれば全部）に印 item.roman = { s: 武器スロット 1〜3, m: 'd' 撃ち切ると外れる | 's' 撃ち切ると出る }。
// 左右の対には写さない（片腕だけに付ける武装が多い：原作の撃ち切りのミサイルも左手だけ）
$('#fRoman').onchange = () => {
  if (selected < 0) return;
  const v = $('#fRoman').value, set = pickedList();
  for (const i of set) { if (v) items[i].roman = { s: +v[0], m: v[1] }; else delete items[i].roman; }
  rebuild(); save(); note(v ? `${set.length} 個を、スロット ${v[0]} の武器を撃ち切ると${v[1] === 'd' ? '外れて落ちる' : '現れる'}部品にしました` : `${set.length} 個のロマン砲変形の印を外しました`);
};
// ---- デカール（issue 1751 [テスター ポッチャさん 2026-12-11 #色々なツールへの要望]、v2-decal.js）：文字・PNG 画像を、置いたパーツの面に貼る。
// 「文字を貼る」「画像を貼る」を押してから 3D の面を押すと、押したパーツ（item.decals）に貼る。欄で文字・書体・色・大きさ・角度、貼り直す・複製・消す。
// 今はエディタの中だけの見た目（ゲーム用の書き出し・みんなの機体には入らない）
var decalWait = null;   // （var：ほかの所から先に呼ばれても困らないように）面を押すのを待っている：{ add: 新しいデカール } か { move: 貼り直すデカール }
var decalSel = { it: null, k: -1 };
var decalPick = new Set();   // 一覧でチェックした（まとめる）デカール   // 欄に出しているデカール（置いたパーツと、その何番目か）
$('#fDecalFont').innerHTML = DECAL_FONTS.map(([v, l]) => `<option value='${v}'>${l}</option>`).join('');
const decalNow = () => (decalSel.it && decalSel.it === items[selected] ? decalSel.it.decals?.[decalSel.k] ?? null : null);
function waitDecal(w, msg) {
  decalWait = w; canvas.style.cursor = 'crosshair';
  note(msg ?? '3D の機体の、貼りたい面を押してください（Esc でやめる）');
}
function stopDecalWait() { decalWait = null; canvas.style.cursor = ''; }
function decalRoom(extra = 0) {
  const { n, bytes } = decalLoad(kept());
  if (n + 1 > DECAL_MAX) { note(`デカールは 1 つの機体に ${DECAL_MAX} 枚までです`, true); return false; }
  if (bytes + extra > DECAL_BYTES) { note(`画像のデカールが大きすぎます（合わせて ${Math.round(DECAL_BYTES / 1e6 * 10) / 10} MB まで。ブラウザの保存が溢れないように）`, true); return false; }
  return true;
}
/** 面を押した：その点に貼る（新しく・貼り直す） */
function placeDecal(ndc) {
  aim(ndc);
  const shown = o => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
  const hit = ray.intersectObjects(groups, true).find(h => shown(h.object) && h.object.userData.pc && !h.object.userData.pc.blockout);
  if (!hit) { note('パーツの面を押してください（Esc でやめる）', true); return; }
  const i = hit.object.userData.index, g = groups[i], hd = g && holderOfHit(hit.object, g);
  if (!hd || !items[i]) { note('このパーツには貼れません', true); return; }
  const spot = spotOf(hit, hd.h, ray.ray.direction), w = decalWait;
  let d;
  if (w.move) {   // 貼り直す：元のパーツから外して、押したパーツへ
    const from = decalSel.it; d = w.move;
    if (from?.decals) { from.decals = from.decals.filter(x => x !== d); if (!from.decals.length) delete from.decals; }
  } else d = w.add;
  Object.assign(d, { on: hd.key, p: spot.p, n: spot.n });
  (items[i].decals ??= []).push(d);
  stopDecalWait();
  if (selected !== i) selectOne(i);
  decalSel = { it: items[i], k: items[i].decals.length - 1 };
  rebuild(); save();
  note(w.move ? 'デカールを貼り直しました' : 'デカールを貼りました。右の欄で文字・大きさ・角度を変えられます');
}
function fillDecal() {
  const it = selected >= 0 ? items[selected] : null, box = $('#decalBox');
  if (!box || !decalSel) return;
  box.hidden = !it || picked.length > 1;
  if (!it) return;
  if (decalSel.it !== it) { decalSel = { it, k: it.decals?.length ? 0 : -1 }; decalPick = new Set(); }
  for (const d of [...decalPick]) if (!it.decals?.includes(d)) decalPick.delete(d);
  const list = $('#decalList'); list.innerHTML = '';
  list.hidden = !it.decals?.length;
  (it.decals ?? []).forEach((d, k) => {
    const r = document.createElement('div'); r.className = k === decalSel.k ? 'sel' : '';
    const ck = document.createElement('input'); ck.type = 'checkbox'; ck.checked = decalPick.has(d); ck.title = 'まとめる物に選ぶ';
    ck.onclick = e => { e.stopPropagation(); if (ck.checked) decalPick.add(d); else decalPick.delete(d); fillDecal(); };
    const sp = document.createElement('span'); sp.textContent = `${k + 1}. ${d.kind === 'img' ? `${d.merged ? `まとめた ${d.merged} 枚` : '画像'}（${d.w}×${d.h}）` : `文字「${d.text}」`}`;
    r.appendChild(ck); r.appendChild(sp);
    r.onclick = () => { decalSel = { it, k }; fillDecal(); };
    list.appendChild(r);
  });
  $('#decalMergeBar').hidden = (it.decals?.length ?? 0) < 2;
  $('#bDecalMerge').disabled = decalPick.size < 2;
  const n = decalLoad(kept()).n, gm = $('#decalGame');
  gm.textContent = `ゲームに出せるのは 1 機体 ${GAME_DECAL_MAX} 枚まで（今 ${n} 枚）${n > GAME_DECAL_MAX ? '。多すぎます：同じ向きの面のものをチェックして「1 枚にまとめる」' : ''}`;
  gm.style.color = n > GAME_DECAL_MAX ? '#f66' : '';
  const d = decalNow();
  $('#decalEdit').hidden = !d;
  if (!d) return;
  const txt = d.kind !== 'img';
  $('#decalTextRow').hidden = !txt; $('#decalFontRow').hidden = !txt;
  if (txt) { $('#fDecalText').value = d.text ?? ''; $('#fDecalFont').value = d.font ?? DECAL_FONTS[0][0]; $('#fDecalBold').checked = !!d.bold; $('#fDecalColor').value = d.color ?? '#ffffff'; }
  $('#fDecalSize').value = d.size ?? 0.12; $('#fDecalRot').value = d.rot ?? 0;
}
/** 欄で変えた：形だけ作り直す（パーツは作り直さない） */
function decalChanged(relist = false) { buildDecals(items, groups, scene); save(); if (relist) fillDecal(); }
$('#bDecalText').onclick = () => { if (selected < 0 || !decalRoom()) return; waitDecal({ add: newDecalText() }); };
$('#bDecalImg').onclick = () => { if (selected < 0) return; $('#fDecalFile').value = ''; $('#fDecalFile').click(); };
$('#fDecalFile').onchange = async () => {
  const f = $('#fDecalFile').files?.[0]; if (!f) return;
  try {
    const im = await readDecalImage(f);
    if (!decalRoom(im.img.length)) return;
    waitDecal({ add: { kind: 'img', ...im, size: 0.15, rot: 0 } }, `画像（${im.w}×${im.h}）を読みました。3D の機体の、貼りたい面を押してください（Esc でやめる）`);
  } catch (e) { note(e.message, true); }
};
$('#fDecalText').oninput = () => { const d = decalNow(); if (!d) return; d.text = $('#fDecalText').value.slice(0, DECAL_TEXT_MAX); decalChanged(); const r = $('#decalList').children[decalSel.k]?.firstChild; if (r) r.textContent = `${decalSel.k + 1}. 文字「${d.text}」`; };
$('#fDecalFont').onchange = () => { const d = decalNow(); if (d) { d.font = $('#fDecalFont').value; decalChanged(); } };
$('#fDecalBold').onchange = () => { const d = decalNow(); if (d) { d.bold = $('#fDecalBold').checked; decalChanged(); } };
$('#fDecalColor').oninput = () => { const d = decalNow(); if (d) { d.color = $('#fDecalColor').value; decalChanged(); } };
$('#fDecalSize').oninput = () => { const d = decalNow(), v = parseFloat($('#fDecalSize').value); if (d && Number.isFinite(v) && v > 0) { d.size = Math.min(2, v); decalChanged(); } };
$('#fDecalRot').oninput = () => { const d = decalNow(), v = parseFloat($('#fDecalRot').value); if (d && Number.isFinite(v)) { d.rot = v; decalChanged(); } };
$('#bDecalMerge').onclick = async () => {
  const it = decalSel.it; if (!it?.decals) return;
  const list = it.decals.filter(d => decalPick.has(d));   // （一覧の並び＝重なりの順）
  let r;
  try { r = await mergeDecals(list); } catch (e) { r = { error: String(e?.message ?? e) }; }
  if (r.error) { note(r.error, true); return; }
  const others = decalLoad(kept()).bytes - list.reduce((s, d) => s + (d.kind === 'img' ? d.img?.length ?? 0 : 0), 0);
  if (others + r.d.img.length > DECAL_BYTES) { note(`まとめた画像が大きすぎます（画像のデカールは合わせて ${Math.round(DECAL_BYTES / 1e6 * 10) / 10} MB まで）。範囲の狭いものだけでまとめてください`, true); return; }
  const at = it.decals.indexOf(list[0]);
  it.decals = it.decals.filter(d => !decalPick.has(d)); it.decals.splice(at, 0, r.d);
  decalPick = new Set(); decalSel = { it, k: at };
  decalChanged(true);
  note(`${list.length} 枚を 1 枚にまとめました（${r.d.w}×${r.d.h} px）。元に戻す（Ctrl+Z）でばらした状態に戻ります`);
};
$('#bDecalMove').onclick = () => { const d = decalNow(); if (d) waitDecal({ move: d }, '3D で、このデカールを新しく貼りたい面を押してください（Esc でやめる）'); };
$('#bDecalDup').onclick = () => { const d = decalNow(); if (!d || !decalRoom(d.kind === 'img' ? d.img.length : 0)) return; const c = structuredClone(d); delete c.on; delete c.p; delete c.n; waitDecal({ add: c }, '3D で、写しを貼りたい面を押してください（Esc でやめる）'); };
$('#bDecalDel').onclick = () => {
  const d = decalNow(), it = decalSel.it; if (!d) return;
  it.decals = it.decals.filter(x => x !== d); if (!it.decals.length) delete it.decals;
  decalSel = { it, k: it.decals?.length ? Math.min(decalSel.k, it.decals.length - 1) : -1 };
  decalChanged(true); note('デカールを消しました');
};
addEventListener('keydown', e => { if (e.key === 'Escape' && decalWait) { stopDecalWait(); note('デカールを貼るのをやめました'); } });

// ---- 間引かない面（v2-keep.js）：「塗る」を押している間、左ボタンでなぞった所を塗る（Shift か「消す」で消す）。回すのは右ボタン、寄るのはホイール。
// 左右の対：「左右にも」なら、機体の真ん中（x = 0）の向こう側の同じ所にも塗る
// [依頼主 2026-12-24「モデラーさん的に『ここはつぶしてほしくない！』って部分を簡単に設定できるようにしたい」「面を塗る方式で」] ----
var keepMode = null;   // （var：上の pointerup が先に読む）null・'paint'・'erase'
let keepDrag = false, keepRaf = 0, keepLast = null;
function keepShown() { return !PE.active() && (!!keepMode || !!$('#keepShow')?.checked); }   // （function：rebuild がこの行より先に呼ぶ）
const keepBrush = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), new THREE.MeshBasicMaterial({ color: 0xffb070, wireframe: true, transparent: true, opacity: 0.6, depthTest: false }));
keepBrush.visible = false; keepBrush.renderOrder = 10; keepBrush.raycast = () => {}; flyGroup.add(keepBrush);   // （倒して見る形でも、塗る面に付いて見えるように）
const keepRad = () => Number($('#keepR').value) || KEEP_R.def;
function keepNote() { const n = keepCount(kept()); $('#keepInfo').textContent = n ? `塗った所 ${n} か所（上限 ${KEEP_MAX}）` : 'まだ塗っていません'; }
function setKeepMode(m) {
  keepMode = m;
  $('#bKeepPaint').classList.toggle('acc', m === 'paint'); $('#bKeepErase').classList.toggle('acc', m === 'erase');
  orbit.mouseButtons.LEFT = m ? null : THREE.MOUSE.ROTATE; orbit.mouseButtons.RIGHT = m ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
  canvas.style.cursor = m ? 'crosshair' : '';
  if (m) { gizmo.detach(); note('左ボタンでなぞって塗る（Shift を押しながらで消す）。回すのは右ボタン。Esc でやめる'); } else keepBrush.visible = false;
  showKeep(items, groups, keepShown()); keepNote();
}
function keepHits(e) {
  const r = canvas.getBoundingClientRect(), ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  aim(ndc);
  const shown = o => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
  const pick = () => ray.intersectObjects(groups.flatMap(g => [g, ...(g.userData.extra?.values() ?? [])]), true).find(h => shown(h.object) && h.object.userData.index != null && !h.object.userData.pc?.blockout);
  const hit = pick(), out = hit ? [hit] : [];
  if (hit && $('#keepMirror').checked) {   // （真ん中の向こう側：光線を機体の座標で x について折り返す）
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), o = ray.ray.origin.clone().applyMatrix4(inv), d = ray.ray.direction.clone().transformDirection(inv);
    o.x = -o.x; d.x = -d.x;
    ray.ray.origin.copy(o.applyMatrix4(root.matrixWorld)); ray.ray.direction.copy(d.transformDirection(root.matrixWorld));
    const h2 = pick();
    if (h2 && Math.abs(h2.point.clone().applyMatrix4(inv).x) > keepRad() * 0.5) out.push(h2);
  }
  return out;
}
function keepStroke(e) {
  const hits = keepHits(e), erase = keepMode === 'erase' || e.shiftKey, r = keepRad();
  if (hits[0]) { keepBrush.position.copy(hits[0].point); keepBrush.scale.setScalar(r); keepBrush.visible = true; } else keepBrush.visible = false;
  if (!keepDrag) return;
  const touched = new Set();
  for (const h of hits) { const k = paintAt(items, groups, h, r, erase); if (k === 'full') { note(`塗れるのは 1 つの機体に ${KEEP_MAX} か所までです`, true); continue; } if (k) touched.add(h.object.userData.index); }
  for (const i of touched) showKeep(items, groups, true, i);
  if (touched.size) keepNote();
}
canvas.addEventListener('pointerdown', e => {
  if (!keepMode || e.button !== 0 || PE.active()) return;
  keepDrag = true; canvas.setPointerCapture(e.pointerId); keepStroke(e);
});
canvas.addEventListener('pointermove', e => {
  if (!keepMode || PE.active()) return;
  keepLast = e;
  if (!keepRaf) keepRaf = requestAnimationFrame(() => { keepRaf = 0; if (keepLast) keepStroke(keepLast); });
});
canvas.addEventListener('pointerup', e => { if (!keepDrag) return; keepDrag = false; canvas.releasePointerCapture?.(e.pointerId); save(); });
canvas.addEventListener('pointerleave', () => { keepBrush.visible = false; });
$('#bKeepPaint').onclick = () => setKeepMode(keepMode === 'paint' ? null : 'paint');
$('#bKeepErase').onclick = () => setKeepMode(keepMode === 'erase' ? null : 'erase');
$('#keepShow').onchange = () => showKeep(items, groups, keepShown());
$('#bKeepClear').onclick = () => { if (!keepCount(kept())) return; if (!confirm('この機体の「間引かない面」の塗りを全部消しますか？（元に戻す Ctrl+Z で戻せます）')) return; for (const it of items) delete it.keep; showKeep(items, groups, keepShown()); keepNote(); save(); };
$('#keepR').min = KEEP_R.min; $('#keepR').max = KEEP_R.max; $('#keepR').value = KEEP_R.def;
addEventListener('keydown', e => { if (e.key === 'Escape' && keepMode) { setKeepMode(null); note('塗るのをやめました'); } });
document.querySelector('#keepBox')?.addEventListener('toggle', e => { if (!e.target.open && keepMode) setKeepMode(null); keepNote(); });

// ---- まとめて数値で動かす（issue 1190、テスター Wijick さん 2026-11-25「形態を複数作る時、グループしたパーツは数値を入力したら一緒に動かせるように」）：
// 2 つ以上を選んでいる時（グループを押すと全部が選ばれる）、右の「位置」は選んだもの全部の真ん中、「回転」はその真ん中を軸に回した量（選び直すと 0）。
// 数を変えると全部が一緒に動く（部品どうしの位置・向きはそのまま）。形態 1 では置き方（mov・rot）を、形態 2 からはその形態のずらす・回す（item.forms[n] の p・r）を変える。
// 軸は機体の 左右・上下・前後（root の座標。空を飛ぶ形を倒して見ている時も）
let multiAt = null;   // { key, c: 真ん中（root の座標）, r: 回した量 [x, y, z]（度） }
const multiKey = () => `${picked.join(',')}|${formNow}`;
function multiCenter() {
  scene.updateMatrixWorld(true);
  const b = new THREE.Box3();
  for (const i of picked) for (const t of groups[i] ? [groups[i], ...groups[i].userData.extra.values()] : []) b.expandByObject(t);
  return root.worldToLocal(b.isEmpty() ? new THREE.Vector3() : b.getCenter(new THREE.Vector3()));
}
function fillMulti() {
  const box = $('#multiMove'); if (!box) return;
  box.hidden = picked.length < 2 || PE.active();
  if (box.hidden) { multiAt = null; return; }
  if (multiAt?.key !== multiKey()) multiAt = { key: multiKey(), c: multiCenter(), r: [0, 0, 0] };
  [0, 1, 2].forEach(k => { $('#mm' + 'xyz'[k]).value = round(multiAt.c.getComponent(k), 3); $('#mr' + 'xyz'[k]).value = multiAt.r[k]; });
  $('#multiHint').textContent = formNow === 1
    ? '位置は選んだもの全部の真ん中、回転はその真ん中を軸に回す量（度）。数を変えると全部が一緒に動く（形態 1 の置き方）'
    : `形態 ${formNow} での、選んだもの全部のずらし・回し（位置は全部の真ん中、回転はその真ん中を軸に回す量）。形態 1 の置き方はそのまま`;
}
/** 選んだもの全部に、root の座標での動き Dl（行列）を掛ける。形態 1 は置き方を、形態 2 からはその形態のずれを書き換える */
function moveMulti(Dl) {
  root.updateMatrixWorld(true);
  const Rw = root.matrixWorld, Dw = Rw.clone().multiply(Dl).multiply(Rw.clone().invert()), n = formNow;
  for (const i of picked) {
    const it = items[i], g = groups[i]; if (!it || !g?.parent) continue;
    g.parent.updateMatrixWorld(true);
    const P = g.parent.matrixWorld, f = fitItem(it, adj), q0 = new THREE.Quaternion().setFromRotationMatrix(rotMatrix(it.rot));
    const fv = n > 1 ? formOf(it, n) : null, p = fv?.p ?? [0, 0, 0], r = fv?.r ?? [0, 0, 0];
    const qf = new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0] * D, r[1] * D, r[2] * D, 'XYZ'));
    const L = new THREE.Matrix4().compose(new THREE.Vector3(...f.mov).add(new THREE.Vector3(...p)), q0.clone().multiply(qf), new THREE.Vector3(...f.scal));
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    P.clone().invert().multiply(Dw).multiply(P).multiply(L).decompose(pos, q, s);
    if (n === 1) { g.userData.fdelta = null; g.position.copy(pos); g.quaternion.copy(q); g.scale.copy(s); readBackFromGroup(it, g); applyToGroup(it, g); continue; }
    const e = new THREE.Euler().setFromQuaternion(q0.invert().multiply(q), 'XYZ');
    setForm(it, n, { p: pos.sub(new THREE.Vector3(...f.mov)).toArray().map(v => round(v, 4)), r: [e.x, e.y, e.z].map(v => round(v / D, 2)) });
  }
  if (n === 1) { placeJoints(); applyPose(); } else showFormNow();
  attachGizmo(); save();
}
{
  const vals = k => [0, 1, 2].map(a => parseFloat($('#' + k + 'xyz'[a]).value));
  for (const a of 'xyz') {
    $('#mm' + a).oninput = () => {
      if (!multiAt) return;
      const v = vals('mm'); if (!v.every(Number.isFinite)) return;
      const d = new THREE.Vector3(...v).sub(multiAt.c); if (d.lengthSq() < 1e-12) return;
      multiAt.c.add(d); moveMulti(new THREE.Matrix4().makeTranslation(d.x, d.y, d.z));
    };
    $('#mr' + a).oninput = () => {
      if (!multiAt) return;
      const v = vals('mr'); if (!v.every(Number.isFinite)) return;
      const qa = new THREE.Quaternion().setFromEuler(new THREE.Euler(...multiAt.r.map(x => x * D), 'XYZ'));
      const qb = new THREE.Quaternion().setFromEuler(new THREE.Euler(...v.map(x => x * D), 'XYZ'));
      const R = new THREE.Matrix4().makeRotationFromQuaternion(qb.multiply(qa.invert())), c = multiAt.c;
      multiAt.r = v;
      moveMulti(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(R).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z)));
    };
  }
}
$('#bGroup').onclick = groupPicked;
$('#bUngroup').onclick = ungroupPicked;
$('#bMerge').onclick = () => mergeOrForce();
$('#bToWeapon').onclick = () => toWeaponPicked();
$('#bPickBone').onclick = pickBone;
$('#fBoneBoth').onchange = showBoneBar;
$('#fPickBone').onchange = showBoneBar;

// ---- ジョイント（issue 1225、テスター ポッチャさん 2026-11-27「形態 1・形態 2 の変形で部品を 1 つずつ動かす手間を、ジョイントでつないでまとめて動かせるように」、v2-joints.js）：
// 付け根のパーツに軸（ヒンジ・回転・スライダー）を置き、ほかのパーツをつなぐ。形態 2 からで角度（スライダーは距離）を決めると、つないだパーツの形態のずらす・回す
// （item.forms[n] の p・r）がまとめて入る。付け根の形態 n の置き方にも付いて行く。保存のたびに計算し直す（syncJoints）ので、形態 1 の置き方を直しても付いてくる。
// 骨の違うパーツどうし（胴と腕など）は、立った姿勢での骨の位置で計算する（parentWorld、issue 2013）
/** 置いたパーツ it の、形態 n の置き方の行列（withScale：拡大も掛ける）と、fitItem の結果・形態 1 の向き */
function formPlace(it, n, withScale) {
  const f = fitItem(it, adj), q0 = new THREE.Quaternion().setFromRotationMatrix(rotMatrix(it.rot));
  const fv = n > 1 ? formOf(it, n) : null, p = fv?.p ?? [0, 0, 0], r = fv?.r ?? [0, 0, 0];
  const qf = new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0] * D, r[1] * D, r[2] * D, 'XYZ'));
  const L = new THREE.Matrix4().compose(new THREE.Vector3(...f.mov).add(new THREE.Vector3(...p)), q0.clone().multiply(qf), withScale ? new THREE.Vector3(...f.scal) : new THREE.Vector3(1, 1, 1));
  return { L, f, q0 };
}
/** 置いたパーツ i の骨の入れ物の世界の行列を、立った姿勢で（「動かして確かめる」のつまみ・動きの分は入れない）。前は今の姿勢で計算したので、姿勢を動かしたまま
 *  保存すると、違う骨につないだパーツの形態のずれがその姿勢の物になり、姿勢を戻すとジョイントから外れて見えた（issue 2013） */
function parentWorld(i) {
  const g = groups[i]; if (!g?.parent) return null;
  const rest = new Map(JOINTS.map(j => [j.outer, j.at])), M = new THREE.Matrix4();
  for (let o = g.parent; o; o = o.parent) {
    const at = rest.get(o);
    if (at) M.premultiply(new THREE.Matrix4().makeTranslation(at[0], at[1], at[2])); else { o.updateMatrix(); M.premultiply(o.matrix); }
  }
  return M;
}
/** つながったパーツの形態のずれ（とジョイントの遅れ）を、ジョイントから計算し直す（変わった物があれば true）。付け根の無いつながり・輪になるつながりは外す。
 *  ジョイントの先のジョイント（issue 1293）：親のジョイントから先に計算する（jointOrder）ので、子の付け根の形態 n の置き方（formPlace）に親の動きが入り、子の軸とその先も付いて回る */
function syncJoints() {
  if (PE.active() || groups.length !== items.length) return false;
  let changed = dropTwinJoints(items);
  for (const it of items) if (it.jt && (!jointParent(items, it) || jointAncestors(items, it) == null)) { delete it.jt; changed = true; }
  const roots = jointOrder(items);
  const top = Math.min(FORM_MAX, Math.max(formCount(), ...roots.flatMap(rt => jointsOn(rt).flatMap(j => Object.keys(j.v ?? {}).map(Number).filter(Number.isFinite)))));   // （連鎖の先まで同じ形態の数で）
  for (const rt of roots) for (const j of jointsOn(rt)) {   // （1 つの付け根に 2 つ以上のジョイント：それぞれのつながるパーツを、そのジョイントで：issue 1293）
    const ri = items.indexOf(rt), Pr = parentWorld(ri); if (!Pr) continue;
    const Lr1 = formPlace(rt, 1, false).L, dl = jointDelayOf(j, formDelayOf(rt));
    items.forEach((ct, ci) => {
      if (ct === rt || ct.jt !== j.id) return;
      const Pc = parentWorld(ci); if (!Pc) return;
      const c1 = formPlace(ct, 1, true), mov = new THREE.Vector3(...c1.f.mov);
      for (let n = 2; n <= top; n++) {
        const kf = kidForm({ Pr, Lr1, Lrn: formPlace(rt, n, false).L, J: jointMotion(j, jointValue(j, n)), Pc, Lc1: c1.L, mov, q0: c1.q0 });
        const before = JSON.stringify(ct.forms?.[n] ?? null);
        setForm(ct, n, { p: kf.p, r: kf.r });
        if (JSON.stringify(ct.forms?.[n] ?? null) !== before) changed = true;
      }
      // ジョイントの遅れ（issue 1293）：決めてあれば、つないだパーツの遅れ ＝ 付け根の遅れ ＋ ジョイントの遅れ（決めていなければパーツの遅れのまま）
      if (dl != null) { const ms = formDelayOf({ formDelay: dl }); if (ms !== formDelayOf(ct)) { if (ms) ct.formDelay = ms; else delete ct.formDelay; changed = true; } }
    });
  }
  if (syncRides(top)) changed = true;   // （パーツの中のジョイントに付けた噴射口：付く先のパーツが決まった後で）
  return changed;
}
// 噴射口を、置いたパーツの中のジョイントでつないだブロックに付ける（issue 2119、テスター ZRH さん 2026-12-25。v2-joints.js「噴射口を…」）
/** 置いたパーツ host の中のジョイント id：{ rt 付け根のブロック, j, kid つながるブロックの 1 つ, pieces }。つながるブロックが無ければ null */
function rideJoint(host, id) {
  const pieces = byId[host?.part]?.pieces, hit = Array.isArray(pieces) ? jointById(pieces, id) : null, kid = hit && jointKids(pieces, hit.it, hit.j)[0];
  return kid ? { rt: hit.it, j: hit.j, kid, pieces } : null;
}
/** 付けた噴射口の形態のずれを、付く先の置いたパーツとブロックの動きから計算し直す（変わった物があれば true）。付く先が無くなった物は外す（ずれは残す） */
function syncRides(top) {
  let changed = tidyRides(items, (it, host) => isJet(it) && !!rideJoint(host, it.ride.jt));
  items.forEach((it, i) => {
    if (!it.ride) return;
    const host = rideHost(items, it), Pr = parentWorld(items.indexOf(host)), Pc = parentWorld(i); if (!Pr || !Pc) return;
    const h = rideJoint(host, it.ride.jt), { cen, turn } = blockCens(byId[host.part]), Lr1 = formPlace(host, 1, true).L, c1 = formPlace(it, 1, true), mov = new THREE.Vector3(...c1.f.mov);
    for (let n = 2; n <= top; n++) {
      const kf = kidForm({ Pr, Lr1, Lrn: formPlace(host, n, true).L, J: flipPlace(blockJointPlace(h.rt, h.j, n, cen, turn), it.ride.flip), Pc, Lc1: c1.L, mov, q0: c1.q0 });
      const before = JSON.stringify(it.forms?.[n] ?? null);
      setForm(it, n, { p: kf.p, r: kf.r });
      if (JSON.stringify(it.forms?.[n] ?? null) !== before) changed = true;
    }
  });
  return changed;
}
/** 付けた噴射口 it の、形態 from → to の途中のずれ（jointMidAt と同じ形）。kOf(パーツ)・kPc(パーツ, ブロック)：進み（ease した後の 0〜1） */
function rideMidAt(it, from, to, kOf, kPc, memo) {
  const host = rideHost(items, it), h = host && rideJoint(host, it.ride.jt), Pr = h && parentWorld(items.indexOf(host)), Pc = h && parentWorld(items.indexOf(it));
  if (!Pr || !Pc) return null;
  const { cen, turn } = frameCens(byId[host.part]), b = blockJointAt(h.pieces, h.kid, from, to, pc => kPc(host, pc), cen, new Map(), turn); if (!b) return null;
  const C = turn(h.kid), J = new THREE.Matrix4().makeTranslation(C.x + b.p.x, C.y + b.p.y, C.z + b.p.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(b.q)).multiply(new THREE.Matrix4().makeTranslation(-C.x, -C.y, -C.z));
  const r1 = formPlace(host, 1, true), dr = (host.jt && jointMidAt(host, from, to, kOf, memo)) || itemFormAt(host, from, to, kOf(host)), c1 = formPlace(it, 1, true);
  const Lrn = dr ? new THREE.Matrix4().compose(new THREE.Vector3(...r1.f.mov).add(dr.p), r1.q0.clone().multiply(dr.q), new THREE.Vector3(...r1.f.scal)) : r1.L;
  const { pos, q } = kidPlace({ Pr, Lr1: r1.L, Lrn, J: flipPlace(J, it.ride.flip), Pc, Lc1: c1.L });
  return { p: pos.sub(new THREE.Vector3(...c1.f.mov)), q: c1.q0.clone().invert().multiply(q), s: itemFormAt(it, from, to, kOf(it))?.s ?? 1 };
}
/** 噴射口 i を付けられる所の並び（近い順）：[{ host 置いたパーツの番号, jt, flip, name ブロックの名前, more ほかのブロックの数 }]。形態 1 の所からの近さで */
function rideChoices(i) {
  const it = items[i], Pc = parentWorld(i); if (!it || !Pc) return [];
  const at = new THREE.Vector3().applyMatrix4(Pc.multiply(formPlace(it, 1, true).L)), out = [];
  items.forEach((host, hi) => {
    const def = byId[host.part], pieces = def?.pieces;
    if (hi === i || host.ride || host.tmp || !Array.isArray(pieces) || !pieces.some(pc => pc.jt)) return;
    const Pr = parentWorld(hi); if (!Pr) return;
    const M = Pr.multiply(formPlace(host, 1, true).L), { turn } = frameCens(def);
    for (const rt of pieces) for (const j of jointsOn(rt)) {
      const near = new Map();   // 返し方 → { いちばん近いブロック, 距離, 数 }
      for (const pc of jointKids(pieces, rt, j)) if (!isSub(pc)) for (const flip of flipNames(pc)) {
        const c = turn(pc).clone(); if (flip.includes('x')) c.x = -c.x; if (flip.includes('z')) c.z = -c.z;
        const d = c.applyMatrix4(M).distanceTo(at), old = near.get(flip);
        near.set(flip, { pc: old && old.d <= d ? old.pc : pc, d: Math.min(old?.d ?? Infinity, d), n: (old?.n ?? 0) + 1 });
      }
      for (const [flip, x] of near) out.push({ host: hi, jt: j.id, flip, name: x.pc.name ?? '', more: x.n - 1, d: x.d });
    }
  });
  return out.sort((a, b) => a.d - b.d);
}
/** 噴射口 i を choice（rideChoices の 1 つ。null は外す）に付ける。付ける骨も、そのブロックの骨に合わせる（歩く・構える間も一緒に動く） */
function setRide(i, choice) {
  const it = items[i]; if (busy() || !it || !isJet(it)) return;
  if (!choice) { if (it.ride) { delete it.ride; save(); renderList(); fillFields(); note('噴射口をブロックから外しました（形態のずれはそのまま）'); } return; }
  if (jointsOn(it).length) { note('ジョイントの付け根になっている噴射口は、ブロックに付けられません（先にジョイントを消してください）', true); return; }
  const host = items[choice.host];
  host.rk ??= newRideKey(items);
  delete it.jt; it.ride = { to: host.rk, jt: choice.jt, ...(choice.flip ? { flip: choice.flip } : {}) };
  if (canPickBone(it)) {
    let bone = null; const kid = rideJoint(host, choice.jt)?.kid;
    for (const t of [groups[choice.host], ...(groups[choice.host]?.userData.extra?.values() ?? [])]) t?.traverse(o => { if (!bone && o.isMesh && o.userData.pc === kid && t.parent) bone = boneBase(holderName(t.parent, host)); });
    if (bone === 'shield') bone = 'fore';   // （盾は左の前腕と一緒に動く）
    if (bone === 'torso') delete it.bone; else if (BONE_KEYS.has(bone)) it.bone = bone;
  }
  rebuild(); save(); fillFields();
  note(`噴射口を「${choice.name ? ownName(choice.name) : `ブロック（${choice.jt}）`}」に付けました。形態を変えてブロックが動くと、一緒に動きます`);
}
// 形態の途中のつながったパーツ（issue 1360、v2-joints.js の「形態の途中」）：ずらす・回すを別々に補わず、付け根の今の置き方（付け根もつながっていれば、
// その途中の置き方）とジョイントの今の値で置く。付け根が軸の点の回りに回す円の上を通り、270° は大回り、−90° は反対の向きに回る
let midMemo = new Map();
/** つながったパーツ it の、今の形態の途中のずれ（applyToGroup の d の形）。切り替えの途中でない・つながっていない時は null（保存した形態のずれのまま） */
// （window.__jointMidOff = true で前のやり方：ずらす・回すを別々に補う。比べる用。client/src/skinsphere.ts の __skinSphereOff に合わせた）
function jointMidDelta(it) {
  // （「条件を選んで見る」で形態 1 のままのパーツは、ジョイントの途中でも動かさない。付け根だけがそうなら、付け根が移る物として計算する：
  //  端の形＝保存した形態のずれがそうなので。前は進みが NaN になり、切り替えの間だけ消えた：issue 2013）
  if (!itemView || itemView.from === itemView.to || !(it?.jt || it?.ride) || PE.active() || window.__jointMidOff || tryStill(it)) return null;
  const el = itemView.el, k = ms => formEase(Math.min(1, Math.max(0, (el - ms) / FORM_MS)));
  if (it.ride) return rideMidAt(it, itemView.from, itemView.to, x => k(formDelayOf(x)), (x, pc) => k(formDelayOf(x) + formDelayOf(pc)), midMemo);
  return jointMidAt(it, itemView.from, itemView.to, x => formEase(Math.min(1, Math.max(0, (itemView.el - formDelayOf(x)) / FORM_MS))), midMemo);
}
/** つながったパーツ it の、形態 from → to の途中のずれ（jointMidDelta の中身）。kOf(パーツ)：そのパーツの進み（ease した後の 0〜1）、memo：1 回の中の覚え */
function jointMidAt(it, from, to, kOf, memo) {
  if (from === to || !it?.jt) return null;
  if (memo.has(it)) return memo.get(it);
  memo.set(it, null);   // （輪になったつながりでも止まる）
  const hit = jointById(items, it.jt), rt = hit?.it, ri = rt ? items.indexOf(rt) : -1, ci = items.indexOf(it);
  const Pr = ri >= 0 ? parentWorld(ri) : null, Pc = ci >= 0 ? parentWorld(ci) : null;
  if (!hit || !Pr || !Pc) return null;
  const r1 = formPlace(rt, 1, false), dr = (rt.jt && jointMidAt(rt, from, to, kOf, memo)) || itemFormAt(rt, from, to, kOf(rt));
  const Lrt = dr ? new THREE.Matrix4().compose(new THREE.Vector3(...r1.f.mov).add(dr.p), r1.q0.clone().multiply(dr.q), new THREE.Vector3(1, 1, 1)) : r1.L;
  const k = kOf(it), c1 = formPlace(it, 1, true);
  const { pos, q } = kidPlace({ Pr: Pr.clone(), Lr1: r1.L, Lrn: Lrt, J: jointMotion(hit.j, jointValueAt(hit.j, from, to, k)), Pc: Pc.clone(), Lc1: c1.L });
  const out = { p: pos.sub(new THREE.Vector3(...c1.f.mov)), q: c1.q0.clone().invert().multiply(q), s: itemFormAt(it, from, to, k)?.s ?? 1 };
  memo.set(it, out);
  return out;
}
// ---- ゲームへ書き出す途中の形（issue 1360 の 2：v2-midform.js）----
/** ジョイントの形態 1 → 2 の回る量のいちばん大きい物（度。置いたパーツと自分のパーツのブロックの、スライダーでないジョイント） */
/** 形態 2 の「回す」の一番大きな角（度）：置いたパーツの回す・そのパーツの中のブロックの回すを足した物。ゲームは頂点を形態 1 → 2 へまっすぐ動かすので、
 *  回る部品は途中で縮んで横切り、エディタの途中（回りながら動く）と違った [依頼主 2026-12-05、コッフィーラの変形の動画「おかしいですよ」：
 *  脚が折れ上がらずに縮み、腕・肩の装甲が回らずに動いた]。この角でも途中の形を焼く（midKs、ジョイントの機体と同じ仕組み） */
function formTurnMax(doc, n = 2) {
  const ang = r => { if (!r?.some(v => v)) return 0; const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0] * Math.PI / 180, r[1] * Math.PI / 180, r[2] * Math.PI / 180, 'XYZ')); return 2 * Math.acos(Math.min(1, Math.abs(q.w))) * 180 / Math.PI; };
  const inPart = new Map(Object.entries(doc.userParts ?? {}).map(([id, def]) => [id, Math.max(0, ...(def?.pieces ?? []).map(pc => ang(formOf(pc, n)?.r)))]));
  let m = 0;
  for (const it of doc.items ?? []) m = Math.max(m, ang(formOf(it, n)?.r) + (inPart.get(it.part) ?? 0));
  return m;
}
function jointTurnMax(doc, n = 2) {
  let m = 0;
  const of = list => { for (const it of list ?? []) for (const j of jointsOn(it)) if (!isSlide(j)) m = Math.max(m, Math.abs(jointValue(j, n) - jointValue(j, 1))); };
  of(doc.items);
  for (const def of Object.values(doc.userParts ?? {})) of(def?.pieces);
  return m;
}
/**
 * 形態 1 → 2 の進み k（ease した後。ゲームの axisMorph の k と同じ）の見た目を、形態 2 として持つ機体の文書（bakeForm(…, 2, …) で焼く）。
 * つながったパーツ・ブロックはエディタの途中と同じ置き方（jointMidAt・blockJointAt）、ほかは 1 と 2 の間（itemFormAt・blockLerp）。
 * 遅れ（formDelay）は入れない：ゲームの形態の移り方は 1 つの進みで全部が動く。出さない（hide）は進みに合わせて縮める（sc。形態 2 の模型も縮めて残すので同じ三角形の並び）
 */
/** パーツ id を置いた 1 個（向きが反転していない物から）の伸び S（v2-forms.js stretchOf。等倍・置いていなければ null）：
 *  形態の印のある回す（pc.forms[n].seen、issue 1493）を書き出しで焼く時に、画面と同じ伸びで直す（bakeForm の opt.stretch） */
function partStretch(id) {
  const ix = items.map((_, i) => i).filter(i => items[i].part === id), i = ix.find(k => items[k].scal[0] > 0) ?? ix[0];
  const g = i == null ? null : groups[i];
  if (!g) return null;
  g.updateWorldMatrix(true, false);
  return stretchOf(g.matrixWorld);
}
function midDocAt(k, n = 2, timeline = false) {   // （n：書き出す形態。飛ぶ形が形態 3 の作品も：ドゥンケルデュレ）
  // （timeline：k は進みでなく「変形の途中」のつまみと同じ時間の流れ（0〜1 が形態を移る間の全部）。置いたパーツ・ブロックごとの遅れ（formDelay）を画面と同じに入れ、
  //  それぞれ FORM_MS かけて ease で移る（showFormNow・showForms）。可変機の変形した姿（tools/sharexs.ts --timeline、ゲームは時間をそのまま渡す：world.ts）
  //  [2026-12-05 エアラリーツヴァイ：遅れの無い部品は画面では早く終わるので、遅れを入れない途中の形ではゲームが作品より遅れて見えた]）
  const span = timeline ? formSpan() : 0, cl = x => Math.min(1, Math.max(0, x));
  const kIt = it => (timeline ? formEase(cl((k * span - formDelayOf(it)) / FORM_MS)) : k), kPc = (it, pc) => (timeline ? formEase(cl((k * span - formDelayOf(it) - formDelayOf(pc)) / FORM_MS)) : k);
  const doc = unitDoc(), out = structuredClone(doc), memo = new Map(), D = Math.PI / 180;
  // （s：出さない物の、途中の大きさ（HIDE_S から）。bakeForm は f.s があれば除かずにその大きさにする：issue 1544。形態 n で出さない物も、画面と同じく
  //  進みに合わせて縮める（showForms の s：1 → 0）：形態 n の模型も縮めて残すので、三角形の並びが同じ）
  const put = (o, f2, d, seen = false, s = null) => {
    const e = new THREE.Euler().setFromQuaternion(d.q, 'XYZ');
    o.forms = { [n]: { ...(s != null ? { s } : f2.hide ? { hide: true } : {}), p: d.p.toArray(), r: [e.x / D, e.y / D, e.z / D], ...(seen ? { seen: true } : {}) } };
  };
  // （形態 1 で出さない物・形態 n で出さない物は、除かずに途中の大きさで残す：形態 1・形態 n の模型と同じ並びの三角形に）
  const hid1 = x => !!formOf(x, 1)?.hide;
  const sOf = (x, f2, kk) => { const a = hid1(x) ? 0 : 1, b = f2?.hide ? 0 : 1; return a === 0 || b === 0 ? Math.max(HIDE_S, a + (b - a) * kk) : null; };
  doc.items.forEach((it, i) => {
    const f2 = formOf(it, n);
    if (!f2 && !hid1(it)) { delete out.items[i].forms; return; }
    const ki = kIt(it), d = (it.jt && jointMidAt(it, 1, n, kIt, memo)) || (it.ride && rideMidAt(it, 1, n, kIt, kPc, memo)) || itemFormAt(it, 1, n, ki);
    if (d) put(out.items[i], f2 ?? {}, d, false, sOf(it, f2, ki));
  });
  for (const [id, def] of Object.entries(doc.userParts ?? {})) {
    const pieces = def?.pieces; if (!Array.isArray(pieces)) continue;
    // （ブロックの遅れは、そのパーツを置いた 1 個めの遅れの後：自分のパーツは置いたパーツごとに別の遅れを持てないので、最初に置いた物で）
    const host = doc.items.find(it => it.part === id);
    const at = new Map(), { cen, turn } = blockCens(def);
    pieces.forEach((pc, i) => {
      const f2 = formOf(pc, n), o = out.userParts[id].pieces[i];
      if (!f2 && !hid1(pc)) { delete o.forms; return; }
      const kp = kPc(host, pc), jd = pc.jt && blockJointAt(pieces, pc, 1, n, p => kPc(host, p), cen, at, turn), d = jd || blockLerp(pc, 1, n, kp);
      put(o, f2 ?? {}, d, !jd && !!f2?.seen, sOf(pc, f2, kp));   // （画面で見た回転の印：issue 1493。ジョイントで置くブロックには付けない）
      if (f2?.color) o.forms[n].color = f2.color;
    });
  }
  return out;
}
/** パーツ def のブロックの真ん中 2 つ（v2-joints.js syncBlockJoints の centerOf・turnOf、覚え付き）：軸の点の元と、形態の「回す」の中心 */
function blockCens(def) {
  const memo = f => { const m = new Map(); return p => { if (!m.has(p)) m.set(p, f(p).getCenter(new THREE.Vector3())); return m.get(p); }; };
  return { cen: memo(blockBox), turn: memo(p => drawBoxOf(def, p)) };
}
/** 形態を焼く時のブロックの範囲（bakeForm・liftPieces の boxOf）：ジョイントにつながったブロックのずれは、削った後の形の真ん中で回す物 */
const formBox = (pc, def) => (pc.jt && def ? drawBoxOf(def, pc) : blockBox(pc));
/** 「引く」で削られるブロックのあるジョイントを、削った後の形の真ん中で計算し直す（前に保存した・取り込んだ自分のパーツは、削る前の形の真ん中で計算した
 *  ずれを持っていて、軸から外れて開く：issue 2013）。組み直すたびに、置いてある自分のパーツを見る（直っていれば変わらない） */
function syncPartJoints() {
  if (PE.active()) return;   // （パーツエディタの間は v2-partedit.js jointsSync）
  let changed = false;
  for (const def of new Set(items.map(it => byId[it.part]))) {
    if (!def || userParts[def.id] !== def) continue;
    const ps = def.pieces ?? [];
    if (!ps.some(p => p.jt) || !ps.some(p => (p.jt || jointsOn(p).length) && cuttersOf(def, p).length)) continue;
    const top = Math.min(FORM_MAX, Math.max(formCount(), ...ps.flatMap(p => jointsOn(p).flatMap(j => Object.keys(j.v ?? {}).map(Number).filter(Number.isFinite))))), { cen, turn } = blockCens(def);
    if (syncBlockJoints(ps, top, cen, formDelayOf, FORM_DELAY_MAX, turn)) changed = true;
  }
  if (changed) persistUser();
}
/** パーツ def のブロックの真ん中（blockCens）と途中の置き方 at の、1 回の描き直しの中の覚え */
function frameCens(def) {
  let memo = blockCenters.get(def.pieces);
  if (!memo || memo.frame !== blockFrame) blockCenters.set(def.pieces, memo = { frame: blockFrame, at: new Map(), ...blockCens(def) });
  return memo;
}
/** つながったブロックの、形態の途中の置き方（v2-forms.js showForms の jointAt。ブロックの真ん中は v2-partedit.js centerOf と同じ boxOf の真ん中） */
let blockFrame = {}, blockCenters = new WeakMap();   // （描き直しごとに作り直す覚え：showFormNow）
function blockMid(o, pc, from, to, kOf) {
  const pieces = o.userData.def?.pieces;
  if (!pieces?.includes(pc) || window.__jointMidOff) return null;
  const memo = frameCens(o.userData.def);
  return blockJointAt(pieces, pc, from, to, kOf, memo.cen, memo.at, memo.turn);
}
/** 計算し直して、今の形態の見た目にする */
function jointsNow() { if (syncJoints()) showFormNow(); }
// 3D の軸の印：付け根（またはつながったパーツ）を選んでいる間、軸の線と軸の点を出す（スライダーは向きの線だけ）
const jointMark = new THREE.Group();
{
  const mat = new THREE.LineBasicMaterial({ color: 0xffb02e, depthTest: false, transparent: true });
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.25, 0, 0), new THREE.Vector3(0.25, 0, 0)]), mat);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffb02e, depthTest: false, transparent: true }));
  line.renderOrder = dot.renderOrder = 9; line.raycast = dot.raycast = () => {};
  dot.name = 'dot'; jointMark.add(line, dot);
}
jointMark.visible = false; jointMark.matrixAutoUpdate = false; scene.add(jointMark);
// 親子の線（issue 1360 の 3、v2-joints.js makeJointLinks）：軸の点から、そのジョイントにつながるパーツの原点へ緑、付け根が親のジョイントにつながっていれば その軸の点へ青
const jointLinks = makeJointLinks(); scene.add(jointLinks);
/** 付け根 ri のジョイント j の軸の点（世界の座標。スライダーは付け根の原点） */
function jointPointW(ri, j) {
  const g = groups[ri]; g.updateWorldMatrix(true, false);
  const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  g.matrixWorld.decompose(pos, q, s);
  return new THREE.Vector3(...(isSlide(j) ? [0, 0, 0] : j.at ?? [0, 0, 0])).applyQuaternion(q).add(pos);
}
const AXQ = { x: new THREE.Quaternion(), y: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)), z: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -Math.PI / 2, 0)) };
/** 欄と軸の印に出すジョイント：つながっているだけのパーツなら、そのジョイント。付け根なら、選んでいる物（jointCur）か最初の物（issue 1293） */
let jointCur = null;
function shownJoint(it, rt) {
  if (!rt) return null;
  if (rt !== it) return jointById(items, it.jt)?.j ?? null;
  const list = jointsOn(rt);
  return list.find(j => j.id === jointCur) ?? list[0] ?? null;
}
function jointMarkTick() {
  const it = selected >= 0 && !PE.active() ? items[selected] : null, rt = jointRoot(items, it), ri = rt ? items.indexOf(rt) : -1, g = groups[ri], j = shownJoint(it, rt);
  jointMark.visible = !!j && !!g?.parent && !!g.visible;
  if (!jointMark.visible) { jointLinks.visible = false; return; }
  g.updateWorldMatrix(true, false);
  const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  g.matrixWorld.decompose(pos, q, s);   // （拡大は掛けない：軸の点は付け根の原点からの、拡大の無い座標）
  const at = isSlide(j) ? [0, 0, 0] : j.at ?? [0, 0, 0];
  jointMark.matrix.compose(pos, q, new THREE.Vector3(1, 1, 1)).multiply(new THREE.Matrix4().compose(new THREE.Vector3(...at), AXQ[j.axis] ?? AXQ.x, new THREE.Vector3(1, 1, 1)));
  jointMark.matrixWorldNeedsUpdate = true;
  jointMark.getObjectByName('dot').visible = !isSlide(j);
  const kids = jointKids(items, rt, j).map(k => groups[items.indexOf(k)]).filter(kg => kg?.parent && kg.visible).map(kg => { kg.updateWorldMatrix(true, false); return new THREE.Vector3().setFromMatrixPosition(kg.matrixWorld); });
  const up = jointById(items, rt.jt), ui = up ? items.indexOf(up.it) : -1;
  jointLinks.userData.set(jointPointW(ri, j), kids, ui >= 0 && groups[ui]?.parent ? jointPointW(ui, up.j) : null);
}
/** 置いたパーツ i の原点（形態 1）を、付け根 ri の座標（拡大の無い）で */
function originIn(ri, i) {
  const Pr = parentWorld(ri), Pc = parentWorld(i); if (!Pr || !Pc) return [0, 0, 0];
  const v = new THREE.Vector3().applyMatrix4(Pc.clone().multiply(formPlace(items[i], 1, true).L));
  return v.applyMatrix4(Pr.clone().multiply(formPlace(items[ri], 1, false).L).invert()).toArray().map(x => round(x, 4));
}
function fillJoint() {
  const box = $('#itemJoint'); if (!box) return;
  const it = selected >= 0 && !PE.active() ? items[selected] : null;
  if (!it) { box.innerHTML = ''; return; }
  const rt = jointRoot(items, it), others = picked.filter(i => i !== selected && items[i]);
  const head = '<div class="bar" style="margin-top:6px"><b style="font-size:12px;align-self:center">ジョイント</b></div>';
  // 作る（付け根：このパーツ）。ほかのジョイントにつながっているパーツも付け根にできる（ジョイントの先のジョイント、issue 1293）
  // 付け根に、もうジョイントがあれば「足す」（1 つの付け根に 2 つ目からの軸：issue 1293）
  const has = jointsOn(it).length > 0;
  const makeBtn = others.length ? `<div class="bar"><button class="small" id="bJointMake" title="今のパーツ（最後に選んだ物）が付け根、ほかに選んだ物がつながるパーツ${has ? '。このパーツの今のジョイントはそのままで、別の軸を足す' : ''}">ジョイントを${has ? '足す' : '作る'}（付け根：このパーツ、つなぐ：ほかの ${others.length} 個）</button></div>` : '';
  const makeOn = () => { if ($('#bJointMake')) $('#bJointMake').onclick = () => {
    const kids = others.filter(i => !jointCycle(items, it, items[i]));
    if (!kids.length) { note('つなぐパーツが、どれもこのパーツの親のジョイントの付け根です（輪になるつなぎ方はできません）', true); return; }
    const nj = makeJoint(items);
    putJoints(it, [...jointsOn(it), nj]); jointCur = nj.id;
    for (const i of kids) items[i].jt = nj.id;
    save(); renderList(); fillFields();
    note(`ジョイント ${nj.id} を${has ? '足しました' : '作りました'}（付け根：${labelOf(it)}、つなぐ：${kids.length} 個${kids.length < others.length ? '。親のジョイントの付け根は外しました' : ''}）。形態 2 からで角度を決めます`);
  }; };
  const about = '<div class="hint">ジョイント：付け根のパーツに軸（ヒンジ・回転・スライダー）を置き、ほかのパーツをつなぐ。形態 2 からで角度（スライダーは距離）を決めると、つないだパーツの、その形態のずらす・回すがまとめて入る（付け根を形態で動かすと、つないだパーツも付いて行く）。作るには、つなぐパーツを選び、最後に付け根を Ctrl を押しながら選んで「ジョイントを作る」。もうジョイントのある付け根で同じようにすると、別の軸を足せる（「ジョイントを足す」）。エディタの中の道具で、ゲームには形態のずれとして入る。形態の切り替えの途中も、つないだパーツは軸の回りに回る（値が 0 から 270 なら大回りに 270°、−90 なら反対の向きに 90°。180° を超えるには、種類を「回転」にするか上限・下限を広げる）。選ぶと、軸から子のパーツへ緑、親のジョイントの軸へ青の線が出て、一覧の行の左に同じ色の帯が付く（付け根は橙）</div>';
  if (!rt) { box.innerHTML = head + makeBtn + about; makeOn(); return; }
  const j = shownJoint(it, rt); if (!j) { box.innerHTML = head + makeBtn + about; makeOn(); return; }
  const ri = items.indexOf(rt), kid = rt !== it, kids = jointKids(items, rt, j), fN = formNow, slide = isSlide(j), all = jointsOn(rt);
  const unit = slide ? '' : '°', step = slide ? 0.01 : 5, v = jointValue(j, fN);
  const addable = others.filter(i => items[i].jt !== j.id && !jointCycle(items, rt, items[i]));
  const up = !kid && jointParent(items, rt);   // （この付け根が、さらに親のジョイントにつながっている：issue 1293）
  box.innerHTML = head
    + `<div class="hint">${kid ? `このパーツは、ジョイント ${j.id}（付け根：${labelOf(rt)}）につながっています。形態 2 からのずらす・回すは、ジョイントで決まります` : all.length > 1 ? `このパーツは、ジョイント ${all.map(x => x.id).join('・')} の付け根です（${all.length} 個の軸）。下で選んだジョイント ${j.id} につながっているパーツ：${kids.length} 個` : `このパーツは、ジョイント ${j.id} の付け根です。つながっているパーツ：${kids.length} 個`}</div>`
    + (!kid && all.length > 1 ? `<div class="row"><label>ジョイント</label><select id="jPick" title="この付け根の、どのジョイントを見るか（軸ごとに、つながるパーツ・種類・値が別）">${all.map(x => `<option value="${x.id}" ${x === j ? 'selected' : ''}>${x.id}（${JOINT_KIND[x.type] ?? x.type}・${x.axis}、${jointKids(items, rt, x).length} 個）</option>`).join('')}</select></div>` : '')
    + (up ? `<div class="hint">この付け根も、ジョイント ${rt.jt}（付け根：${labelOf(up)}）につながっています。親のジョイントが回ると、このジョイントの軸とつないだパーツも一緒に付いて回ります</div><div class="bar"><button class="small" id="bJointUp">親の付け根を選ぶ</button></div>` : '')
    + makeBtn
    + `<div class="row"><label>種類</label><select id="jType">${Object.entries(JOINT_KIND).map(([k, t]) => `<option value="${k}" ${j.type === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`
    + `<div class="row"><label>${slide ? '向き' : '軸'}</label><select id="jAxis">${['x', 'y', 'z'].map(a => `<option value="${a}" ${j.axis === a ? 'selected' : ''}>付け根の ${a}</option>`).join('')}</select></div>`
    + (slide ? '' : `<div class="row"><label>軸の点</label>${[0, 1, 2].map(a => `<input type="number" step="0.01" data-jat="${a}" value="${j.at?.[a] ?? 0}">`).join('')}</div>`
      + `<div class="bar"><button class="small" id="bJointAt0" title="軸の点を、付け根のパーツの原点（つまみの出る所）に">付け根の原点に</button>${kid ? '<button class="small" id="bJointAtKid" title="軸の点を、このパーツ（つながっている方）の原点に">このパーツの原点に</button>' : ''}</div>`)
    + `<label class="chk" title="値の向きを返す（ヒンジ・回転は回る向き、スライダーはずれる向き）"><input type="checkbox" id="jRev" ${j.rev ? 'checked' : ''}>逆向きに${slide ? 'ずらす' : '回す'}</label>`
    + (formCount() > 1 ? `<div class="row"><label>遅れ</label><input type="number" id="jDelay" min="0" max="${FORM_DELAY_MAX / 1000}" step="0.05" value="${(j.delay ?? 0) / 1000}" title="形態を切り替えた時、付け根が動き出してから、つないだパーツが動き出すまでの秒（0〜${FORM_DELAY_MAX / 1000}）"><span class="hint" style="align-self:center">秒</span></div>`
      + '<div class="hint">遅れ：形態を切り替えた時、付け根が動き出してから、つないだパーツが動き出すまでの秒。決めると、つないだパーツの「遅れ」はこれで決まる（ジョイントの先のジョイントは、その分さらに遅れる）</div>' : '')
    + `<div class="row"><label>下限・上限</label><input type="number" step="${step}" id="jMin" value="${j.min}"><input type="number" step="${step}" id="jMax" value="${j.max}"><span class="hint" style="align-self:center">${unit}</span></div>`
    + (fN > 1
      ? `<div class="row"><label>形態 ${fN}</label><input type="range" id="jValR" min="${Math.min(j.min, j.max)}" max="${Math.max(j.min, j.max)}" step="${slide ? 0.005 : 1}" value="${v}"><input type="number" id="jVal" step="${step}" value="${v}" style="width:64px"><span class="hint" style="align-self:center">${slide ? '距離' : '度'}</span></div>`
      : '<div class="hint">形態 1 はいつもの置き方（ジョイントは 0）。上の「形態」で形態 2 からを選ぶと、その形態での角度（スライダーは距離）を決められる</div>')
    + `<div class="bar">${addable.length ? `<button class="small" id="bJointAdd" title="ほかに選んでいるパーツを、このジョイントにつなぐ">選んでいる ${addable.length} 個をつなぐ</button>` : ''}${kid ? '<button class="small" id="bJointOff" title="このパーツをジョイントから外す（今の形態のずれはそのまま残る）">このパーツを外す</button><button class="small" id="bJointRoot">付け根を選ぶ</button>' : ''}<button class="small" id="bJointDel" title="ジョイントを消す（つながっていたパーツの形態のずれはそのまま残る）">ジョイントを消す</button></div>`
    + about;
  const redo = () => { jointsNow(); save(); };
  if ($('#jPick')) $('#jPick').onchange = e => { jointCur = e.target.value; fillJoint(); renderList(); };
  $('#jType').onchange = e => { setJointType(j, e.target.value); redo(); fillJoint(); };
  $('#jAxis').onchange = e => { j.axis = e.target.value; redo(); if (all.length > 1) fillJoint(); };   // （ジョイントを選ぶ欄の「軸」の字も直す）
  $('#jRev').onchange = e => { if (e.target.checked) j.rev = true; else delete j.rev; redo(); };
  if ($('#jDelay')) $('#jDelay').onchange = e => { j.delay = formDelayOf({ formDelay: (+e.target.value || 0) * 1000 }); e.target.value = j.delay / 1000; redo(); fillItemForm(); };
  if ($('#bJointUp')) $('#bJointUp').onclick = () => select(items.indexOf(up));
  makeOn();
  for (const el of box.querySelectorAll('[data-jat]')) { el.oninput = () => { j.at = [0, 1, 2].map(a => +box.querySelector(`[data-jat="${a}"]`).value || 0); jointsNow(); }; el.onchange = () => save(); }
  if ($('#bJointAt0')) $('#bJointAt0').onclick = () => { j.at = [0, 0, 0]; redo(); fillJoint(); };
  if ($('#bJointAtKid')) $('#bJointAtKid').onclick = () => { j.at = originIn(ri, selected); redo(); fillJoint(); };
  const lim = () => {
    const a = +$('#jMin').value, b = +$('#jMax').value;
    if (Number.isFinite(a)) j.min = a; if (Number.isFinite(b)) j.max = b;
    for (const n of Object.keys(j.v ?? {})) j.v[n] = clampJoint(j, j.v[n]);
    redo(); fillJoint();
  };
  $('#jMin').onchange = lim; $('#jMax').onchange = lim;
  if (fN > 1) {
    const setV = (x, from) => {
      const c = clampJoint(j, +x); j.v = { ...(j.v ?? {}), [fN]: c }; if (!c) delete j.v[fN];
      if (from !== 'r') $('#jValR').value = c; if (from !== 'n') $('#jVal').value = c;
      jointsNow();
    };
    $('#jValR').oninput = e => setV(e.target.value, 'r'); $('#jValR').onchange = () => save();
    $('#jVal').oninput = e => setV(e.target.value, 'n'); $('#jVal').onchange = e => { setV(e.target.value); save(); };
  }
  if ($('#bJointAdd')) $('#bJointAdd').onclick = () => { for (const i of addable) items[i].jt = j.id; redo(); renderList(); fillFields(); note(`${addable.length} 個をジョイント ${j.id} につなぎました`); };
  if ($('#bJointOff')) $('#bJointOff').onclick = () => { delete it.jt; save(); renderList(); fillFields(); note(`ジョイント ${j.id} から外しました（形態のずれはそのまま）`); };
  if ($('#bJointRoot')) $('#bJointRoot').onclick = () => select(ri);
  $('#bJointDel').onclick = () => { for (const k of kids) delete k.jt; putJoints(rt, all.filter(x => x !== j)); save(); renderList(); fillFields(); note(`ジョイント ${j.id} を消しました（形態のずれはそのまま）`); };
}

function addItems(list) { items.push(...list); selected = items.length - 1; rebuild(); save(); if (!PE.active() && !addOnly) flash(list.map((_, k) => items.length - list.length + k)); }
function removeSelected() {
  if (selected < 0) return;
  const out = new Set(picked.length ? picked : [selected]);
  items = items.filter((_, j) => !out.has(j)); picked = []; selected = out.size > 1 ? -1 : Math.min(selected, items.length - 1); rebuild(); save();
}
$('#bDel').onclick = removeSelected;
// 複製・反対側にも：選んでいるもの全部を写す。グループは写した方が新しいグループになり、写したものを選ぶ
const pickedList = () => (picked.length ? picked : [selected]).filter(i => items[i]);
$('#bDup').onclick = () => { if (selected < 0) return; const list = regroup(pickedList().map(i => { const it = structuredClone(items[i]); delete it.joint;   /* （付け根の写しはジョイントを持たない：同じ id が 2 つになり、つながるパーツが写しの方で動いた。issue 2013） */ it.mov = [it.mov[0] + 0.05, it.mov[1], it.mov[2]]; return it; })); remapRides(list, items); addItems(list); pickLast(list.length); };
// コピー・貼り付け（テスター 静流りおさん 2026-11-08 #要望用「作った部品…使いたい部品（腕の飾り→盾）などに入れたい」「コピーして他部品で貼り付けて
// 使うでもいい」; ハブの決め）：選んでいるパーツを覚え、貼る時に選んでいるパーツ（貼り先）の所へ、その骨に付けて置く。形・色・役は覚えた
// パーツのまま（同じパーツを置く）。貼り先が左右の対の片方なら、反対側にも鏡像を置く。貼り先が無ければ、元の所に少しずらして置く [形 独自]
let clip = null;
function copyParts() {
  const list = pickedList();
  if (!list.length) return;
  clip = list.map(i => structuredClone(items[i]));
  note(`${clip.length} 個のパーツをコピーしました。付けたい所のパーツを選んで「貼り付け」（Ctrl+V）`);
}
const BONE_KEYS = new Set(BONE_PICK.map(([b]) => b));
function pasteParts() {
  if (!clip?.length) { note('先に、貼りたいパーツを選んで「コピー」（Ctrl+C）', true); return; }
  const tgt = items[selected], c = [0, 1, 2].map(k => clip.reduce((a, it) => a + (it.mov?.[k] ?? 0), 0) / clip.length);
  const bone = tgt && canPickBone(tgt) ? tgt.bone ?? (BONE_KEYS.has(boneOf(byId[tgt.part])) ? boneOf(byId[tgt.part]) : null) : null;
  // (貼り付けた物は、元の形の写しを持つ自分のパーツ（★）：パーツエディタで直しても元は変わらない。同じパーツから貼った物どうし
  // （左右の対の両方）は 1 つの写しを分け合う [テスター 静流りおさん 2026-11-08 #要望用「コピーで増やした方は…自由に形状変化させたい」; ハブの決め])
  const copies = new Map();
  const ownOf = id => { if (!copies.has(id)) { const def = makeUserCopy(byId[id]); keepUser(def); copies.set(id, def.id); } return copies.get(id); };
  const out = clip.map(src => {
    const it = dropJoint(structuredClone(src));   // （貼り付けた物はジョイントを外し、形態のずれだけ残す：issue 1225）
    if (byId[src.part]) it.part = ownOf(src.part);
    if (tgt) { it.mov = [0, 1, 2].map(k => round(tgt.mov[k] + (src.mov?.[k] ?? 0) - c[k], 4)); if (bone && canPickBone(it)) it.bone = bone; }
    else it.mov = [(it.mov?.[0] ?? 0) + 0.05, it.mov?.[1] ?? 0, it.mov?.[2] ?? 0];
    return it;
  });
  // 貼り先が左右の対の片方（同じパーツが x を返した所にある）：反対側にも
  const twin = tgt && Math.abs(tgt.mov[0]) > 1e-4 && items.some(o => o !== tgt && o.part === tgt.part && Math.abs(o.mov[0] + tgt.mov[0]) < 1e-3 && Math.abs(o.mov[1] - tgt.mov[1]) < 1e-3);
  const list = regroup(twin ? [...out, ...out.map(it => mirrorItem(structuredClone(it)))] : out);
  addItems(list); pickLast(list.length);
  note(`${clip.length} 個のパーツを貼り付けました${twin ? '（反対側にも）' : ''}${bone ? `。付ける骨：${BONE_PICK.find(([b]) => b === bone)?.[1] ?? bone}` : ''}`);
}
/** この片方だけ別にする：選んでいるパーツに、元の形の写しを持つ自分のパーツ（★）を持たせ、同じパーツを指すほかの物（左右の対の反対側など）
 *  と切り離す。直しても、ほかの物は変わらない */
function splitParts() {
  const list = pickedList().filter(i => items.some((o, j) => j !== i && o.part === items[i].part));
  if (!list.length) { note('選んでいるパーツは、ほかの物と同じ形を分け合っていません（もう別になっています）'); return; }
  for (const i of list) { const def = makeUserCopy(byId[items[i].part]); keepUser(def); items[i].part = def.id; }
  rebuild(); save(); renderList(); fillFields();
  note(`${list.length} 個のパーツを別の形にしました。直しても、ほかの物は変わりません`);
}
$('#bSplitP').onclick = splitParts;
$('#bCopyP').onclick = copyParts;
$('#bPasteP').onclick = pasteParts;
$('#bMirror').onclick = () => {
  if (selected < 0) return;
  const list = regroup(pickedList().map(i => { const src = items[i], m = mirrorItem(structuredClone(src)); if (src.name) m.name = src.name.replace(/（鏡像）$/, '') + '（鏡像）'; else delete m.name; return m; }));   // 名前を付けていないパーツは、カタログの名前のまま（左右は一覧の（±x）で分かる）
  addItems(list); pickLast(list.length);
};

// ---- 寸法の調整：上半身の部品をまとめて上下、肩関節と肩アーマーをまとめて左右・上下に動かす。つまみの値は組み立てと一緒に保存し、
// 動かした量（前の値との差）だけ置いた部品の位置を変える（元に戻すでも戻る）
// 新しい機体の寸法の調整：上半身を 24 cm 下げて腰の帯に載せ（胴を短く）、肩を 2 cm 内へ（胴を細くした分。4 cm では、投げる動きで肩アーマーが胸の芯に 6 cm 入った）（依頼主が写真を見せて「胴体長すぎ」「デブ」）。
// 保存してある機体・読み込む機体は、その機体の値のまま（値が無ければ 0）
const NEW_ADJ = { ...ADJ0, up: -0.24, sh: -0.02, upperArm: -0.15, foreArm: -0.13, std: 2 };   // 腕は写真の長さ（肩の関節から拳の先まで全高の 31%）
let adj = { ...NEW_ADJ };
const SHOULDER_CAT = new Set(['肩関節', '肩アーマー', '肩の増加装甲']);
/** 肩の左右・高さの調整で一緒に動く部品：肩関節・肩アーマーと腕 */
const followsShoulder = def => SHOULDER_CAT.has(def.cat) || ARM_CAT.has(def.cat);
/** 前の頭身の機体（上半身が腰の帯から浮いていて、腰の関節の柱が見える）を、開いたときに 1 回だけ新しい標準へ直す：上半身・背中・腕の部品を腰の帯に載る高さへ下げ、
 *  肩を 2 cm 内へ、腕は長さを変えていなければ写真の長さへ（ゲームの機体を直した tools/lineup/rebody.mjs と同じ動かし方）。直した印は寸法の調整の std。
 *  全身が 1 つの形の機体（艦など）と、上半身があるのに腰の帯（下半身の「腰」）の無い機体（キャタピラの車体など）は変えない。直したら true */
function toNewBody(list, a) {
  if (a.std >= 2) return false;
  a.std = 2;
  const has = f => list.some(it => byId[it.part] && f(it.part, byId[it.part]));
  // 上半身の部品がまだ無い機体は、寸法だけ新しい標準に（あとから足す標準の上半身がその高さに載る）
  if (a.up <= NEW_ADJ.up + 1e-6 || has((id, def) => def.free && !def.tab) || (has(withUpper) && !has((id, def) => halfOf(id) === 'lower' && def.cat === '腰'))) return false;
  const d = NEW_ADJ.up - a.up;
  for (const it of list) {
    if (!byId[it.part] || !withUpper(it.part)) continue;
    it.mov = (it.mov ?? [0, 0, 0]).slice(); it.mov[1] = round(it.mov[1] + d, 4);
    if (followsShoulder(byId[it.part])) it.mov[0] = round(it.mov[0] + Math.sign(it.mov[0] || 1) * NEW_ADJ.sh, 4);
  }
  a.up = NEW_ADJ.up; a.sh = round(a.sh + NEW_ADJ.sh, 4);
  if (!a.upperArm && !a.foreArm) { a.upperArm = NEW_ADJ.upperArm; a.foreArm = NEW_ADJ.foreArm; }
  return true;
}
// 関節の間の長さ・頭・股の幅：置いたパーツの数値は変えず、表示と書き出しのときに掛ける（bodyparts.js の fitItem・jointsOf、headPlace）
const SEG_ADJ = [['neck', 'adjNeck'], ['headZ', 'adjHeadZ'], ['upperArm', 'adjUArm'], ['foreArm', 'adjFArm'], ['thigh', 'adjThigh'], ['shin', 'adjShin'], ['hip', 'adjHip']];
const MOVE_ADJ = [['up', 'adjUp'], ['sh', 'adjSh'], ['shY', 'adjShY']];
/** 変える側（issue 1383）：'' は両側、'l' は機体の左（+x）だけ、'r' は右（−x）だけ。片側だけにできるのは SIDE_KEYS（上腕・前腕・肩の左右・肩の高さ・股の幅）。
 *  ほかのつまみは片側を選んでいる間は止める */
const adjSel = () => $('#adjSide').value;
const cm = v => Math.round(v * 100);
function showAdj() {
  const s = adjSel(), L = adjSide(adj, 'l'), R = adjSide(adj, 'r');
  for (const [k, id] of [...MOVE_ADJ, ...SEG_ADJ]) {
    const sided = SIDE_KEYS.includes(k), v = sided && s ? adjSide(adj, s)[k] : sided ? L[k] : adj[k];
    $('#' + id).value = cm(v); $('#' + id).disabled = !!s && !sided;
    // 両側を見ている時に左右で違えば、両方の値を出す
    $('#' + id + 'v').textContent = sided && !s && cm(L[k]) !== cm(R[k]) ? `左 ${cm(L[k])}・右 ${cm(R[k])} cm` : `${cm(v)} cm`;
  }
  $('#adjHeadK').value = Math.round(adj.headK * 100); $('#adjHeadKv').textContent = `${Math.round(adj.headK * 100)} %`; $('#adjHeadK').disabled = !!adjSel();
  showPivot();   // （骨の原点の欄も、読み込み・元に戻す・新しく始めるで adj が替わる）
}
/** 寸法 k を v に：s が 'l'・'r' ならその側だけ（両側と同じ値なら片側の値は消す）、無ければ両側（片側だけの値も消す）。adj は新しい物に替える（元に戻すの記録と分ける） */
function setAdj(k, v, s = null) {
  const side = { ...(adj.side ?? {}) }, next = { ...adj };
  if (!s) next[k] = v;
  for (const t of ['l', 'r']) {
    if (s && t !== s) continue;
    const o = { ...(side[t] ?? {}) };
    if (s && Math.abs(v - next[k]) > 1e-9) o[k] = v; else delete o[k];
    if (Object.keys(o).length) side[t] = o; else delete side[t];
  }
  if (Object.keys(side).length) next.side = side; else delete next.side;
  adj = next;
}
for (const [k, id] of SEG_ADJ) $('#' + id).oninput = () => { setAdj(k, +$('#' + id).value / 100, SIDE_KEYS.includes(k) ? adjSel() || null : null); showAdj(); rebuild(); save(); };
$('#adjHeadK').oninput = () => { adj.headK = +$('#adjHeadK').value / 100; showAdj(); rebuild(); save(); };
$('#adjSide').onchange = showAdj;
// ---- 骨の原点（issue 1388、Wijick さん 2026-11-30）：骨ごとに回る中心をずらす（adj.pivot。bodyparts.js PIVOTS）。置いたパーツは動かさない ----
/** エディタの関節の入れ物：骨の原点の key → 動かす入れ物（2 重関節の節は下の骨と一緒に。肩アーマーの骨は applyPose が肩に付ける） */
const pivotJoints = key => { const [b, s] = key.split('_');
  return { head: [headJ], torso: [torsoJ], arm: [armJ[s]], fore: [foreJ[s], elbowJ[s]], elbow: [elbowJ[s]], leg: [legJ[s]], shin: [shinJ[s], kneeJ[s]], knee: [kneeJ[s]], foot: [footJ[s]] }[b] ?? []; };
/** 手首（エディタの動きに手首の関節は無い）：ゲームが手首の骨を置く所（xsengine.js wristAt と同じ決め方）を、前腕の入れ物の中の座標（立った姿の体の座標）で。
 *  骨の原点のずらしは足さない。手首の部品も手も無ければ、右手の中心（左は鏡）、それも無ければ null */
function wristRest(s) {
  const J = foreJ[s], sets = { wrist: new Map(), hand: new Map() }, v = new THREE.Vector3();
  root.updateMatrixWorld(true);
  const toIn = J.inner.matrixWorld.clone().invert();
  J.inner.traverse(o => {
    if (!o.isMesh || !o.userData.pc || !o.userData.def || !o.visible) return;
    const it = items[o.userData.index], label = it ? blockLabel(it, o.userData.def, o.userData.pc) : '';
    const into = HAND_LABEL.test(label) ? sets.hand : WRIST_LABEL.test(label) ? sets.wrist : null;
    if (!into) return;
    const pos = o.geometry.attributes.position, M = toIn.clone().multiply(o.matrixWorld);
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(M); into.set(`${Math.round(v.x * 1e5)},${Math.round(v.y * 1e5)},${Math.round(v.z * 1e5)}`, v.clone()); }
  });
  const c = wristCentre({ wrist: [...sets.wrist.values()], hand: [...sets.hand.values()] }, new THREE.Vector3(...J.at));
  if (c) return c.toArray();
  const h = handNow();
  return h ? [s === 'r' ? h[0] : -h[0], h[1], h[2]] : null;
}
/** 骨の原点の手首の点（ずらしを足した、前腕の入れ物の中の座標）。決められなければ null */
const wristPivot = s => { const w = wristRest(s), d = pivotOf('wrist_' + s); return w ? w.map((v, i) => round(v + d[i], 5)) : null; };
const pivotOf = key => { const d = adj.pivot?.[key]; return Array.isArray(d) ? d.map(v => +v || 0) : [0, 0, 0]; };
// ---- 骨の原点の砲身1・砲身2（issue 1743）：書き出しで cannon_l / cannon_r に付く部品の形の範囲（胴の入れ物の座標）----
// 書き出しと同じ決め方（xsengine.js boneOfPart・barrelSide、freeparts.js barrelFix）：付ける骨・付く骨が砲身1・砲身2ならその骨（左右ミラーの写しは反対）、
// 大砲の骨（自動）なら真ん中から 30 cm（CANNON_MID）より左・右。組み直す（groups が替わる）たびに数え直す
const CANNON_MID = 0.05;
let barrelCache = null;
function barrelBoxes() {
  if (barrelCache?.groups === groups) return barrelCache.boxes;
  // （数え直すのは、つまみで回していない形で：回していたら外して数え、数えた後に回し直す。issue 1903）
  const turned = barrelTurned.length > 0;
  unturnBarrels();
  const boxes = {}, meshes = {}, mounts = {}, bb = new THREE.Box3(), inv = new THREE.Matrix4();
  root.updateMatrixWorld(true); inv.copy(torsoJ.inner.matrixWorld).invert();
  for (const g of groups ?? []) {
    if (!g) continue;
    const it = items[g.userData.index], def = it && byId[it.part];
    if (!def || isJet(it) || isFx(it) || isStow(it)) continue;
    const t = def.free && Array.isArray(def.pieces) ? isTrackedSet(def.pieces) : false;
    const each = o => {
      const pc = o.userData.pc;
      if (!o.isMesh || !pc || pc.blockout || !o.visible) return;
      // 大砲の付け根の部品（回転の中心：大砲）：その側の砲身の骨の回る点（書き出しの xsengine.js の「joint parts win」と同じ。issue 1903）
      if (pivotOfPart(pc) === 'cannon') {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        bb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
        const cx = (bb.min.x + bb.max.x) / 2, side = cx > CANNON_MID ? 'cannon_l' : cx < -CANNON_MID ? 'cannon_r' : null;
        if (side) (mounts[side] ??= []).push(bb.getCenter(new THREE.Vector3()));
      }
      const grp = def.free ? groupOfPart(pc, t) : it.bone ?? pc.bone ?? '';
      if (!/^cannon(_[lr])?$/.test(grp)) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      let b = def.free && BARREL_OTHER[it.bone] ? it.bone : BARREL_OTHER[grp] ? grp : null;
      if (b && def.free && pc.mirror) { const lb = o.geometry.boundingBox; if ((lb.min.x + lb.max.x) / 2 * (pc.tf?.p?.[0] ?? 0) < 0) b = BARREL_OTHER[b]; }
      bb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
      if (!b) { const cx = (bb.min.x + bb.max.x) / 2; b = cx > CANNON_MID ? 'cannon_l' : cx < -CANNON_MID ? 'cannon_r' : null; }
      if (b) { (boxes[b] ??= new THREE.Box3()).union(bb); (meshes[b] ??= []).push(o); }
    };
    g.traverse(each);
    for (const e of g.userData.extra?.values() ?? []) e.traverse(each);
  }
  barrelCache = { groups, boxes, meshes, mounts };
  if (turned) turnBarrels();
  return boxes;
}
// ---- 「動かして確かめる」の砲身1・砲身2（issue 1903 [テスター 赤味噌さん 2026-12-15 #色々なツールへの要望「機体エディタで「動かして確かめる」欄に砲身1、砲身2を上下に動かす項目が欲しいです」]）----
// エディタでは砲身の部品は胴の入れ物の中にあり、砲身の関節の入れ物は無い：つまみの分だけ、その骨に付く部品（barrelBoxes と同じ決め方）を、
// 書き出しがその骨を置く所（xsengine.js：その側の付け根の部品の真ん中（2 つ以上なら平均）、無ければその側の砲身の部品の範囲の真ん中の高さ・後ろの端。
// 骨の原点のずらしを足す）を中心に、胴の x 軸で回す（砲口を上げると正。ゲーム・モーションエディタの骨の x の回しと同じ向き：エディタは前が +Z）。
// 部品の置き方（位置・向き）は変えず、画面の形だけを回す（matrix を直に置く）。次に回す前・数え直す前に外す
function unturnBarrels() { for (const o of barrelTurned) { o.matrixAutoUpdate = true; o.updateMatrix(); } barrelTurned = []; }
/** 砲身の骨 key が回る点（胴の入れ物の座標）。その骨に付く部品が無ければ null */
function barrelPivotAt(key) {
  const bx = barrelBoxes()[key];
  if (!bx) return null;
  const m = barrelCache.mounts[key], d = pivotOf(key);
  const c = m?.length ? m.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(1 / m.length)
    : new THREE.Vector3((bx.min.x + bx.max.x) / 2, (bx.min.y + bx.max.y) / 2, bx.min.z);
  return c.add(new THREE.Vector3(...d));
}
function turnBarrels() {
  unturnBarrels();
  barrelBoxes();
  const { meshes } = barrelCache;
  let toTorso = null;
  for (const [key, id] of Object.entries(BARREL_SL)) {
    const row = $('#' + id).closest('.pose'), list = meshes[key] ?? [];
    row.style.display = list.length ? '' : 'none';   // （砲身の骨に付く部品がある時だけ出す：骨の原点の欄の砲身と同じ）
    const a = list.length ? val(id) * D : 0;
    if (!a) continue;
    if (!toTorso) { root.updateMatrixWorld(true); toTorso = torsoJ.inner.matrixWorld.clone().invert(); }
    const c = barrelPivotAt(key), M = new THREE.Matrix4();
    const R = new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(new THREE.Matrix4().makeRotationX(-a)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
    const set = new Set(list);
    for (const o of list) {
      let up = o.parent, inSet = false;
      while (up) { if (set.has(up)) { inSet = true; break; } up = up.parent; }
      if (inSet) continue;   // （回る部品の子は、親と一緒に回る）
      const P = M.copy(toTorso).multiply(o.parent.matrixWorld);   // 親の座標 → 胴の入れ物の座標
      o.updateMatrix();
      o.matrix.premultiply(P).premultiply(R).premultiply(P.clone().invert());
      o.matrixAutoUpdate = false;
      barrelTurned.push(o);
    }
  }
  if (toTorso) root.updateMatrixWorld(true);
}
/** その骨の原点を、今の機体で動かせるか：2 重関節の節（issue 1390）は、その側に節の部品がある時だけ。砲身1・砲身2（issue 1743）は、その骨に付く部品がある時だけ */
const pivotUsable = b => (b.barrel ? !!barrelBoxes()[b.key] : !b.link || hasLink(b.link, b.s));
/** 骨の原点の欄の名前（左右のある骨は 左・右 を頭に。砲身は名前に入っている） */
const pivotLabel = b => (b.s && !b.barrel ? sideBone(b.label, b.s) : b.label);   // （「左の上腕」の形：モーションエディタの関節と同じ、issue 1755）
/** 骨の欄の選び肢：節は、節の部品がある側だけ出す（選んでいた節が消えたら、その下の骨（ひじ・ひざ）を選ぶ）。砲身も、その骨に付く部品がある時だけ（消えたら腹） */
function showPivotChoices() {
  const sel = $('#pivotBone');
  for (const b of PIVOTS) { const o = sel.querySelector(`option[value="${b.key}"]`); if (o) o.hidden = o.disabled = !pivotUsable(b); }
  const now = PIVOTS.find(b => b.key === sel.value);
  if (now && !pivotUsable(now)) { sel.value = now.barrel ? 'torso' : (now.link === 'elbow' ? 'fore_' : 'shin_') + now.s; showPivot(); }
}
/** 寸法の調整で決まった関節の位置（rebuildMain の placeArmJoints … placeHeadJoint）に、骨ごとのずらしを足す。毎回、元の位置から置き直した後に呼ぶ */
function placePivots() {
  for (const b of PIVOTS) {
    const d = pivotOf(b.key);
    if (d.every(v => Math.abs(v) < 1e-9) || !pivotUsable(b)) continue;
    for (const j of pivotJoints(b.key)) { const q = j.outer.quaternion.clone(); moveJoint(j, j.at.map((v, i) => round(v + d[i], 5))); j.outer.quaternion.copy(q); }
  }
  showPivotChoices();
  showPivotMark();
}
/** 骨 key のずらしを d に（反対側の鏡も、選んでいれば）。全部 0 の骨は消す */
function setPivot(key, d, mirror = $('#pivotMirror').checked) {
  const P = { ...(adj.pivot ?? {}) }, put = (k, v) => { if (v.every(x => Math.abs(x) < 1e-9)) delete P[k]; else P[k] = v.map(x => round(x, 4)); };
  put(key, d);
  const [b, s] = key.split('_'), other = s && PIVOTS.find(x => x.key === `${b}_${s === 'l' ? 'r' : 'l'}`);
  if (mirror && other && pivotUsable(other)) put(other.key, [-d[0], d[1], d[2]]);   // （節は、反対側にも節の部品がある時だけ）
  adj = { ...adj };
  if (Object.keys(P).length) adj.pivot = P; else delete adj.pivot;
}
$('#pivotBone').innerHTML = PIVOTS.map(b => `<option value="${b.key}">${pivotLabel(b)}</option>`).join('');
const PIV_AX = ['pivX', 'pivY', 'pivZ'];
function showPivot() {
  const key = $('#pivotBone').value, d = pivotOf(key);
  PIV_AX.forEach((id, i) => { const c = Math.round(d[i] * 1000) / 10; $('#' + id).value = c; $('#' + id + 'n').value = c; });
  const moved = PIVOTS.filter(b => pivotUsable(b) && pivotOf(b.key).some(v => Math.abs(v) > 1e-9)).map(pivotLabel);
  $('#pivotNow').textContent = moved.length ? `動かしている骨：${moved.join('・')}` : '動かしている骨はありません';
  showPivotMark();
}
const onPivot = src => () => {
  const d = PIV_AX.map(id => +$('#' + id + (src === 'n' ? 'n' : '')).value / 100);
  if (d.some(v => !Number.isFinite(v))) return;
  setPivot($('#pivotBone').value, d); showPivot(); rebuild(); save();
};
for (const id of PIV_AX) { $('#' + id).oninput = onPivot(''); $('#' + id + 'n').onchange = onPivot('n'); }
$('#pivotBone').onchange = showPivot;
$('#bPivotReset').onclick = () => { setPivot($('#pivotBone').value, [0, 0, 0]); showPivot(); rebuild(); save(); };
$('#bPivotAll').onclick = () => { adj = { ...adj }; delete adj.pivot; showPivot(); rebuild(); save(); };
// 選んだ骨の回る中心の印（橙の玉）：その関節の入れ物の回る点に付けるので、動きにも付いていく（エディタの中だけ。書き出さない・押して選べない）
const pivotMark = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 10), new THREE.MeshBasicMaterial({ color: 0xff9a3c, depthTest: false, transparent: true, opacity: 0.9 }));
pivotMark.renderOrder = 999; pivotMark.raycast = () => {};
function showPivotMark() {
  const key = $('#pivotBone').value, [b, s] = key.split('_');
  // （手首は関節の入れ物が無いので、前腕の入れ物の中に、ゲームが手首の骨を置く所へ）
  // （砲身1・砲身2（issue 1743）は関節の入れ物が無いので、胴の入れ物の中に、書き出しが骨を置く所（その骨の部品の後ろの端。付け根の部品は数えない目安）へ）
  const bx = b === 'cannon' ? barrelBoxes()[key] : null;
  if (bx) { const d = pivotOf(key); return showMarkAt(torsoJ.inner, [(bx.min.x + bx.max.x) / 2 + d[0], (bx.min.y + bx.max.y) / 2 + d[1], bx.min.z + d[2]]); }
  const w = b === 'wrist' ? wristPivot(s) : null, j = b === 'wrist' ? (w ? foreJ[s] : null) : pivotJoints(key)[0];
  const on = $('#pivotMark').checked && $('#pivotBox').open && !!j;
  if (!on) { pivotMark.parent?.remove(pivotMark); return; }
  const at = w ? j.inner : j.outer;
  if (pivotMark.parent !== at) at.add(pivotMark);
  if (w) pivotMark.position.set(...w); else pivotMark.position.set(0, 0, 0);
}
/** 印を入れ物 at の中の p に（印を出さない設定・欄を閉じている時は外す） */
function showMarkAt(at, p) {
  if (!($('#pivotMark').checked && $('#pivotBox').open)) { pivotMark.parent?.remove(pivotMark); return; }
  if (pivotMark.parent !== at) at.add(pivotMark);
  pivotMark.position.set(...p);
}
$('#pivotMark').onchange = showPivotMark;
$('#pivotBox').addEventListener('toggle', showPivotMark);
$('#bAdjReset').onclick = () => { for (const [k] of SEG_ADJ) setAdj(k, 0); adj.headK = 1; showAdj(); rebuild(); save(); };
/** 上半身の上下・肩の左右・肩の高さを v にする：前の値との差だけ、置いた部品を動かす。肩の左右・高さは s の側だけ（無ければ両側を v に） */
function moveAdj(k, v, s = null) {
  if (k === 'up') {
    const d = v - adj.up;
    for (const it of items) if (withUpper(it.part)) it.mov[1] = round(it.mov[1] + d, 4);
    setAdj(k, v);
    return;
  }
  for (const t of s ? [s] : ['l', 'r']) {
    const d = v - adjSide(adj, t)[k];
    for (const it of items) {
      if (!withUpper(it.part) || !followsShoulder(byId[it.part]) || sideOf(it) !== t) continue;
      if (k === 'shY') it.mov[1] = round(it.mov[1] + d, 4);
      else it.mov[0] = round(it.mov[0] + (t === 'l' ? 1 : -1) * d, 4);
    }
  }
  setAdj(k, v, s);
}
for (const [k, id] of MOVE_ADJ) $('#' + id).oninput = () => { moveAdj(k, +$('#' + id).value / 100, SIDE_KEYS.includes(k) ? adjSel() || null : null); showAdj(); rebuild(); save(); };
/**
 * 体型の雛形：ゲームの XS の関節の位置に合わせる（テスターの声 2026-11-21「ニャーノの肩の位置は今の寸法の調整で設定できる位置よりも下にある」、依頼主「対応してあげて」）。
 * ニャーノ（GIO の支援機。ゲームの形は機体エディタの部品でできた「自由な機体」1 つで、カタログの骨格と違う）の関節を、ゲームの模型
 * public/models/b_support_04.glb の骨の位置で測った値（エディタの単位。足の裏が 0、全高 3.01）[独自: 測った値]：
 *   肩 x 0.50・y 2.199、首の付け根（head）y 2.199、ひざ y 1.059、足首 y 0.309、股関節 y 1.434、ひじ 1.769、右手 1.394。
 * 脚・腕の長さは、カタログの骨格でその位置になる値（npx tsx out/nyano/probe.ts で書き出して確かめた：太もも −5・すね −12 で ひざの下の軸 0.89〜上の軸 1.10・股関節 1.43、
 * 上腕 −17・前腕 −12 で 肩→ひじ 0.43・ひじ→手 0.37）。肩と首は、その長さにしてから今の機体の肩関節・首の位置を測って、差だけ動かす
 * （肩関節は jointsOf と同じ所、首はゲーム用の書き出しの頭の骨と同じ所：neckBaseY）。
 * 合わせられない所：股の幅（ニャーノ 0.27・カタログ 0.175）、腕・脚が外へ開く角度（ニャーノのひじ・足首は肩・股関節より外）、腹の回る中心（ニャーノ 1.40・カタログ 2.0）
 */
const BODY_TYPES = { nyano: { thigh: -0.05, shin: -0.12, upperArm: -0.17, foreArm: -0.12, shoulder: [0.5, 2.199], neckBase: 2.199 } };
/** 首の付け根の高さ（表示している形で。脚の長さで体が上がった分も入る）。ゲーム用の書き出しの頭の骨と同じ決め方（xsengine.js jointPositions）：
 *  頭の回る中心のブロック（回転の中心が「頭」か、名前が「首」。カタログの首では「段」）があればその中心、無ければ頭のパーツのいちばん下。頭が無ければ null */
function neckBaseY() {
  root.updateMatrixWorld(true);
  const neck = new THREE.Box3(), all = new THREE.Box3();
  const pivotHead = pc => pc.pivot === 'head' || ((!pc.pivot || pc.pivot === 'auto') && pc.name === '首');
  items.forEach((it, i) => { if (!groups[i]) return; groups[i].traverse(o => { if (!o.isMesh || !o.userData.pc) return; if (isHead(it.part)) all.expandByObject(o); if (pivotHead(o.userData.pc)) neck.expandByObject(o); }); });
  return !neck.isEmpty() ? (neck.min.y + neck.max.y) / 2 : all.isEmpty() ? null : all.min.y;
}
function applyBodyType(T) {
  for (const k of ['thigh', 'shin', 'upperArm', 'foreArm']) setAdj(k, T[k]);   // （片側だけの値も両側の値にそろえる）
  const lift = adj.thigh + adj.shin, J = jointsOf(items, adj).arm_l, L = adjSide(adj, 'l');
  moveAdj('sh', round(L.sh + T.shoulder[0] - Math.abs(J[0]), 4));
  moveAdj('shY', round(L.shY + T.shoulder[1] - lift - J[1], 4));
  rebuild();
  const y = neckBaseY();
  if (y !== null) { adj.neck = round(adj.neck + T.neckBase - y, 4); rebuild(); }
  showAdj(); save();
}
$('#bBodyNyano').onclick = () => applyBodyType(BODY_TYPES.nyano);

// ---- カタログ（部品ごとに小さな絵）。押すと決まった所に置く（左右の対は両側に） ----
// 押すたびに増やす（頭の組み立てと同じ）。「同じ部位は入れ替える」を入れると、同じ部位の部品を消してから置く。
// 同じ部品が同じ所にあれば、重ならないよう 4 cm ずつ下へずらす（あとで移動・回転・拡大で動かす）
/** 動力パイプをランダムに：作り方を選んで部品の形を作り、決まった所に置く（左右の対は両側に） */
function placeRandomPipe() {
  const gen = randomPipeGen(), def = pipeDef(gen);
  byId[def.id] = def;
  const before = items.length;
  place(def);
  for (const it of items.slice(before)) it.gen = gen;
  save();
}
/** 頭のパーツを置く：頭の組み立てと同じ決め方で、頭の殻に合わせた目安の真ん中に（左右の対は両側に）。殻が無ければ、先に標準の殻を置く */
function placeHeadPart(def) {
  const raw = def.id.slice(HP.length), r4 = v => round(v, 4);
  if (def.cat === '頭蓋') {
    const old = headShell();   // 殻は 1 つ：置いてあれば、同じ置き方のまま入れ替える（新しく作るパーツは、同じ置き方で足すだけ）
    if (old && (addOnly || addMore())) { addItems([{ part: def.id, mov: old.mov.slice(), rot: old.rot.slice(), scal: old.scal.slice() }]); return; }   // （「1 つだけの部位も足す」の時も、入れ替えずに同じ置き方で足す）
    if (old) { old.part = def.id; const n = items.length; items = items.filter(it => it === old || !(isHead(it.part) && byId[it.part]?.cat === '頭蓋')); if (items.length !== n) selected = -1; rebuild(); save(); return; }   // （足して増やした殻も外す：ほかの部位の入れ替えと同じ）
    addItems([{ part: def.id, mov: [0, 0, -0.125], rot: [0, 0, 0], scal: [3, 3.1, 2.2] }]); return;
  }
  if (!headShell()) items.push({ part: HP + 'headshell', mov: [0, 0, -0.125], rot: [0, 0, 0], scal: [3, 3.1, 2.2] });
  const old = !isMulti(def) && !addOnly && !addMore() ? dropSameCat(def) : [];   // （「1 つだけの部位も足す」の時は外さない：テスター Wijick さん 2026-12-06、頭のタブだけ入れ替わっていた）
  const placed = id => placementsFor(id, rawHead(headShell()), () => 0.5).map(it => asHead({ part: it.part, mov: it.mov.map(r4), rot: it.rot.map(v => round(v, 1)), scal: it.scal.map(v => round(v, 3)) }));
  // 首当ては首に足して付ける：首の無い頭に置いたら、標準の首も一緒に置く（首の無い頭にしない）
  if (def.cat === '首当て' && !addOnly && !items.some(it => isHead(it.part) && byId[it.part]?.cat === '首')) items.push(...placed('neck'));
  const add = placed(raw);
  carryPlace(add, old, it => placed(it.part.slice(HP.length)));
  const same = m => items.some(it => it.part === def.id && Math.abs(it.mov[0] - m[0]) < 1e-6 && Math.abs(it.mov[1] - m[1]) < 1e-6 && Math.abs(it.mov[2] - m[2]) < 1e-6);
  for (let k = 0; k < 20 && add.some(it => same(it.mov)); k++) for (const it of add) it.mov[1] = round(it.mov[1] - 0.03, 4);
  addItems(add);
}
/**
 * 新しく作るパーツは、機体を変えない（依頼主の指摘：作る部位を選んで作り始めただけで、組んでいる機体の頭の殻が新しい箱に入れ替わった。
 * 頼まれていないのに機体を書き換えてはいけない）。パーツエディタを開いている間だけ、位置合わせのために仮に置く（tmp の印付き。今あるパーツとは入れ替えず、
 * 足すだけ）。完了でもやめるでも仮のものは外し、機体は開く前と同じ。できたパーツはカタログに入るだけで、置くのは依頼主がカタログで押したとき。
 * addOnly：仮に置く間だけ true
 */
let addOnly = false;
function placeNew(def) { const n = items.length; addOnly = true; try { place(def); } finally { addOnly = false; } for (const it of items.slice(n)) it.tmp = true; persist(); }
/** 仮に置いたものを外す */
const dropTmp = () => { const n = items.length; items = items.filter(it => !it.tmp); if (items.length !== n) selected = -1; };
/** 武器の飾りを置く（issue #265）：いくつでも。握る所を背中の右寄りに、骨は胴（銃身は下を向く）。そこから「付ける骨」とつまみで好きな所へ。
 *  手に持つ武器とは別のもの：持っている武器は入れ替えない */
function placeDeco(def) {
  const at = [0.12, round(S.neck.y - 0.12 + adj.up, 4), round(-S.chest.hd - 0.06, 4)];
  const same = m => items.some(it => it.part === def.id && Math.abs(it.mov[0] - m[0]) < 1e-6 && Math.abs(it.mov[1] - m[1]) < 1e-6 && Math.abs(it.mov[2] - m[2]) < 1e-6);
  for (let k = 0; k < 20 && same(at); k++) at[1] = round(at[1] - 0.04, 4);
  addItems([{ part: def.id, bone: 'torso', mov: at, rot: [0, 0, 0], scal: [1, 1, 1] }]);
}
/** 自由な部品を置く。頭まるごと：今の頭と入れ替えて、首の付け根の上へ（首のある頭は、首が襟の中へ入る）。自由な機体：そのままの位置に足す */
function placeFree(def) {
  if (def.tab === 'weapon') {   // 手持ちの武器：今の武器と入れ替えて、右手へ（置き場所は seatWeapons が決める）
    if (!addOnly) { const n = items.length; items = items.filter(it => byId[it.part]?.tab !== 'weapon'); if (items.length !== n) selected = -1; }
    addItems([{ part: def.id, mov: [0, 0, 0], rot: [0, 0, 0], scal: [1, 1, 1] }]);
    return;
  }
  if (def.tab === 'head') {
    const old = addOnly ? [] : dropItems(it => halfOf(it.part) === 'head');
    const home = d => [{ part: d.id, mov: [0, round(S.neck.y + 0.02 + adj.up + adj.neck - (d.bottom ?? S.neck.y), 4), round(adj.headZ, 4)], rot: [0, 0, 0], scal: [1, 1, 1] }], add = home(def);
    carryPlace(add, old.filter(it => byId[it.part]?.free), it => home(byId[it.part]));   // （頭のパーツで組んだ頭からは写さない：1 つの置き方が無い）
    addItems(add);
  } else {
    // 脚・背中のタブの自由なパーツ（キャタピラの車体・大砲）：同じ部位のものと入れ替える。キャタピラの車体は脚そのものなので、置いてある脚の部品も外す
    let old = [];
    if (def.tab && !isMulti(def) && !addOnly && !addMore()) { old = dropSameCat(def); if (def.cat === TRACK_CAT) { const n = items.length; items = items.filter(it => !(halfOf(it.part) === 'leg' && !byId[it.part]?.free)); if (items.length !== n) selected = -1; } }
    // （タイヤ：いくつでも。同じ所に重ならないよう、空いている所まで後ろへずらす、issue 1785）
    const mov = [0, 0, 0];
    if (isMulti(def)) for (let k = 0; k < 20 && items.some(it => it.part === def.id && Math.abs(it.mov[2] - mov[2]) < 1e-6); k++) mov[2] = round(mov[2] - 0.54, 4);
    const add = [{ part: def.id, mov, rot: [0, 0, 0], scal: [1, 1, 1] }];
    carryPlace(add, old.filter(it => byId[it.part]?.free));
    addItems(add);
  }
}
function place(def) {
  if (busy()) return;
  if (def.jet) { addJet(def); return; }   // 噴射口（背中のタブ）：胴の後ろへ 1 つ（「噴射口」の欄の「＋ 噴射口を足す」と同じ）。形を直した「噴射口（改）」はそれを置く（issue 1162）
  if (def.deco) { placeDeco(def); return; }
  if (def.free) { placeFree(def); return; }
  if (isHead(def.id)) { placeHeadPart(def); return; }
  // 背中：バックパックと翼は一緒に付けられる（Ver2 から。前の画面は、どちらか片方だった）。バックパック・翼そのものはそれぞれ 1 つだけで、
  // 入れ替えると、置いてある装備は新しい付ける所へ移す
  const grp = BACK_GROUP[def.cat], base = def.cat === 'バックパック' || def.cat === '翼';
  let old = [];   // 入れ替えで外したパーツ
  if (grp) {
    if (base && !addOnly && !addMore()) old = dropItems(it => byId[it.part]?.cat === def.cat);   // （「1 つだけの部位も足す」の時は、バックパック・翼も入れ替えずに足す：Wijick さん 2026-12-06）
    // 装備だけを置こうとして、付ける相手（バックパック・翼）が無ければ、標準のものを先に置く
    const baseCat = grp === 'pack' ? 'バックパック' : '翼';
    if (!base && !items.some(it => byId[it.part]?.cat === baseCat)) place(byId[grp === 'pack' ? 'backpack' : def.slot === 'dock' ? DEFAULT_RACK : 'wingblade']);
  }
  // オーブ（ORB）：ORB 収納ラックの次の空いている収納口へ、左右 1 基ずつ入れる。収納口のある翼が無ければ、先に標準のラックを置く（今の翼と入れ替わる）。
  // 挿せるタンク（斜め下・垂直）も、収納口のある翼ではここへ入る（ほかの翼では吊り下げる所に吊る）
  if (usesDock(def, items)) {
    if (!nextDockItems(items, def.id)) place(byId[DEFAULT_RACK]);
    addItems(nextDockItems(items, def.id));
    return;
  }
  // エフェクト・遠隔砲台は、ほかの部品と同じく押すたびに増える（いくつ置いてもよい。入れ替えたいときは「同じ部位は入れ替える」）
  const { mov, pair, based, rot: rot0 = [0, 0, 0] } = placeOf(def);
  const shL = adjSide(adj, 'l'), shR = adjSide(adj, 'r');
  if (withUpper(def.id) && !based) { mov[1] += adj.up + (followsShoulder(def) ? shL.shY : 0); if (followsShoulder(def)) mov[0] += shL.sh; }
  if (!isMulti(def) && !grp && !addOnly && !addMore()) old = dropSameCat(def);   // （背中の入れ替えは上で済んでいる）
  if (halfOf(def.id) === 'leg' && !addOnly && !addMore()) { const n = items.length; items = items.filter(it => byId[it.part]?.cat !== TRACK_CAT); if (items.length !== n) selected = -1; }   // 脚の部品を置いたら、キャタピラの車体は外す
  const same = m => items.some(it => it.part === def.id && Math.abs(it.mov[0] - m[0]) < 1e-6 && Math.abs(it.mov[1] - m[1]) < 1e-6 && Math.abs(it.mov[2] - m[2]) < 1e-6);
  const at = mov.slice();
  for (let k = 0; k < 20 && same(at); k++) at[1] = round(at[1] - 0.04, 4);
  // rot0：決まった傾き（斜め下のタンク）。反対側は鏡像（回転の y・z の符号を返す）
  const add = pair ? [1, -1].map(s => ({ part: def.id, mov: [s * at[0], at[1], at[2]], rot: [rot0[0], s * rot0[1], s * rot0[2]], scal: [s, 1, 1] }))
    : [{ part: def.id, mov: at, rot: rot0.slice(), scal: [1, 1, 1] }];
  // 右側（鏡像）の肩の部品は、右の肩の寸法の所へ（左右で肩の寸法が違う時、issue 1383）
  if (pair && withUpper(def.id) && !based && followsShoulder(def)) add[1].mov = [round(add[1].mov[0] - (shR.sh - shL.sh), 4), round(add[1].mov[1] + shR.shY - shL.shY, 4), add[1].mov[2]];
  // ひざ当て：前スカートに合わせて自動で倒した分（tilt）は、戻してから写す（新しいひざ当ての形で合わせ直す）。手で回してある時は、その角度のまま写し、合わせ直さない
  const turned = def.cat === 'ひざ当て' && old.some(it => { const r = tilted(it, 0).rot; return r.some(v => Math.abs(v) > 0.05); });
  carryPlace(add, def.cat === 'ひざ当て' && !turned ? old.map(it => tilted(it, 0)) : old);
  addItems(add);
  if (base && !addOnly && !addMore()) reseatGear(def);   // （足しただけなら、置いてある装備は前のバックパック・翼のまま）
  // ラック（ひれ付きの吊り柱）を置いたら、吊り柱の無い装備（タンク）をラックの下の端へ移す
  if (def.id === 'wgrack') { for (const it of items) { const g = byId[it.part]; if (!g?.bare) continue; const m = placementOfBack(g, items).mov; it.mov = [round(Math.sign(it.mov[0] || 1) * m[0], 4), round(m[1], 4), round(m[2], 4)]; } rebuild(); save(); }
  if (!addOnly && !turned && (def.cat === 'ひざ当て' || def.cat === '前スカート')) fitKneeGuards();   // ひざ当ての角度は、前スカートに合わせる
}
/** 置いてある装備を、新しく置いたバックパック・翼（def）の付ける所へ移す（左右は今の側のまま） */
function reseatGear(def) {
  const gearCat = def.cat === 'バックパック' ? 'バックパックの装備' : '翼の装備';
  let moved = false;
  // オーブは、新しい翼の収納口へ入れ直す（収納口が足りない分・収納口の無い翼では外す）。挿せるタンクは、収納口のある翼なら収納口へ、無い翼なら吊り下げる所へ
  if (def.cat === '翼') {
    const docked = it => { const g = byId[it.part]; return g?.slot === 'dock' || (!!def.docks?.length && canDock(g)); };
    const orbs = items.filter(it => docked(it) && it.mov[0] >= 0).map(it => it.part);
    if (orbs.length) {
      items = items.filter(it => !docked(it)); selected = -1; moved = true;
      orbs.slice(0, def.docks?.length ?? 0).forEach(id => { const add = nextDockItems(items, id); if (add) items.push(...add); });
    }
  }
  for (const it of items) {
    const g = byId[it.part];
    if (g?.slot === 'dock' || (g?.cat !== gearCat && !(g?.cat === FX_CAT && g.slot !== 'center'))) continue;   // エフェクト（光の帯・光の刃）も付け直す
    const pl = placementOfBack(g, items), m = pl.mov, s = it.mov[0] < 0 ? -1 : 1;
    it.mov = [round(s * m[0], 4), round(m[1], 4), round(m[2], 4)]; moved = true;
    if (g.dockable) { const r = pl.rot ?? [0, 0, 0]; it.rot = [r[0], s * r[1], s * r[2]]; }   // 収納口から吊り下げる所へ戻るときは、傾きも戻す
  }
  if (moved) { rebuild(); save(); }
}
// 「同じ部位は入れ替える」の入り切りを覚える（この画面を開いた人のブラウザだけ）
let thumbR = null, thumbScene = null;
/** カタログのボタンの絵。canvas のまま並べず、画像（PNG）にして img に入れる：canvas 600 枚ほどは、スマートフォンなどで GPU が失われると中身が全部空（真っ黒）になり、
 *  3D の画面が戻っても戻らなかった [テスター WonD さん 2026-12-22 #不具合報告用「各パーツのサムネイル画像が見えなくなってしまっている（真っ黒に表示される）」, issue 2060] */
// 描いた絵を覚えておく（パーツの id → { key, src }）。カタログを作り直すたびに全部（600 枚ほど）を描き直していて、自分のパーツを作る・直す・複製するたびに
// 0.6〜1 秒止まり、自分のパーツが増えるほど重くなった（テスター 2026-12-24「after a while it seems to get bogged down it slows down alot when changing parts」、
// tools/v2swapslowprobe.ts）。key は塗りと、自分のパーツはブロックの並び：変わった物だけ描き直す。形が読み込まれた時・WebGL が戻った時は、必ず描き直す（force）
const THUMBS = new Map();
// （取り込んだ形（.glb）を使うパーツは覚えない：形が後から読み込まれる物は、前は次にカタログを作り直した時にも描き直されていた）
const thumbKey = def => { if (def.pieces?.some(pc => pc.mesh || pc.kind === 'mesh')) return null; try { return JSON.stringify(paint) + (def.user ? JSON.stringify(def.pieces) : ''); } catch { return null; } };
function thumbnail(def, img, force = false) {
  const key = thumbKey(def), had = THUMBS.get(def.id);
  if (!force && key != null && had?.key === key) { img.src = had.src; return; }
  const w = 192, h = 144;
  if (!thumbR) {
    thumbR = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: true, alpha: true, preserveDrawingBuffer: true });
    thumbR.setSize(w, h, false);
    thumbScene = new THREE.Scene();
    thumbScene.add(new THREE.HemisphereLight(0xdde4f0, 0x1a1c22, 0.9));
    const k = new THREE.DirectionalLight(0xffffff, 1.3); k.position.set(1, 2, 1.5); thumbScene.add(k);
    thumbR.domElement.addEventListener('webglcontextrestored', redrawAllThumbs);   // （three が戻した後に呼ばれる）
  }
  if (thumbR.getContext().isContextLost()) return;   // 失われている間は描けない。今の絵を残し、戻った時に描き直す
  const g0 = groupOf({ part: def.id, mov: [0, 0, 0], rot: [0, 0, 0], scal: [1, 1, 1] }, -1), g = def.free ? new THREE.Group().add(g0, ...g0.userData.extra.values()) : g0;
  thumbScene.add(g);
  const b = new THREE.Box3().setFromObject(g);
  const c = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3()).length();
  const cam = new THREE.PerspectiveCamera(30, w / h, 0.01, 100);
  cam.position.copy(c).add(new THREE.Vector3(0.7, 0.3, 0.75).multiplyScalar(size * 1.9));
  cam.lookAt(c);
  thumbR.render(thumbScene, cam);
  img.src = thumbR.domElement.toDataURL();
  thumbScene.remove(g);
  if (key != null) THUMBS.set(def.id, { key, src: img.src });
}
const catButtons = new Map();
/** 絵を描く WebGL が失われて戻った：失われている間に描けなかった絵が残らないように、全部を 1 コマ 10 ms までに区切って描き直す */
let thumbRun = 0;
function redrawAllThumbs() {
  const run = ++thumbRun, left = [...catButtons.keys()], cv = thumbR.domElement;
  thumbR.setSize(cv.width, cv.height, false);   // GPU ごと落ちた後の Chrome は、大きさを入れ直すまで、描けても canvas から取り出す絵が空になる（tools/v2thumbtest.ts）
  const step = () => {
    if (run !== thumbRun || thumbR.getContext().isContextLost()) return;   // また失われたら、次に戻った時に初めから
    for (const t0 = performance.now(); left.length && performance.now() - t0 < 10;) {
      const id = left.shift(), def = byId[id], img = catButtons.get(id)?.querySelector('img');
      if (def && img?.isConnected) try { thumbnail(def, img, true); } catch (e) { console.warn('thumbnail', id, e); }
    }
    if (left.length) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
/** 形が読み込まれた：その形を使うカタログのボタンの絵を描き直す（ゲームの武器の模型 issue 1101 など、絵を描いた時にまだ形が無かった物は空の絵だった） */
function redrawThumbs(meshId) {
  for (const def of FREE) {
    if (!def.pieces.some(pc => pc.mesh === meshId)) continue;
    const img = catButtons.get(def.id)?.querySelector('img');
    if (img?.isConnected) try { thumbnail(def, img, true); } catch (e) { console.warn('thumbnail', def.id, e); }
  }
}
// 左のタブ：部位ごとにカタログを出す
const TABS = [['head', '頭', HEAD], ['upper', '上半身', UPPER], ['back', '背中', BACK], ['arm', '腕', ARM], ['lower', '下半身', LOWER], ['leg', '脚', LEG], ['weapon', '武器', []], ['free', '取り込み', []]];
/** そのタブに並べるパーツ：頭のタブには「頭まるごと」（機体エディタの機体から取り出した頭）、取り込みのタブには自由な機体 */
// 脚のタブには自由なパーツの「キャタピラの車体」、背中のタブには「大砲」も（目次に入っていたのに、どのタブにも出ていなかった。issue #185）
const tabList = (half, list) => (half === 'head' ? [...list.filter(d => !d.retired), ...FREE.filter(d => d.tab === 'head')] : half === 'weapon' ? [...FREE.filter(d => d.tab === 'weapon'), ...DECO] : half === 'free' ? FREE.filter(d => !d.tab) : [...list, ...(half === 'back' ? [JET] : []), ...FREE.filter(d => d.tab === half)]);
let tab = 'head';
function showTab(t) {
  tab = t;
  for (const b of $('#tabs').children) b.classList.toggle('on', b.dataset.tab === t);
  for (const sec of $('#catalog').children) sec.hidden = sec.dataset.half !== t;
  $('#catalog').scrollTop = 0;
}
$('#tabs').innerHTML = TABS.map(([h, title]) => `<button data-tab="${h}">${title}</button>`).join('');
for (const b of $('#tabs').children) b.onclick = () => showTab(b.dataset.tab);
function renderCatalog() {
  const el = $('#catalog');
  el.innerHTML = '';
  for (const [half, , list0] of TABS) {
    const list = tabList(half, list0);
    const sec = document.createElement('div'); sec.className = 'half'; sec.dataset.half = half; sec.hidden = half !== tab; el.appendChild(sec);
    if (half === 'weapon') {   // 手持ちの武器：名前の決まりと、新しく作るボタン
      const wb = document.createElement('div'); wb.className = 'wbench'; wb.style.cssText = 'margin-top:8px;padding:6px 8px;border:1px solid var(--line, #3a3f48);border-radius:6px;display:flex;flex-direction:column;gap:4px'; sec.appendChild(wb); bench?.mount(wb);
      const top = document.createElement('div'); top.className = 'hint'; top.style.marginTop = '8px';
      top.innerHTML = '右手に持つ武器。押すと持つ（今の武器と入れ替わる）。腕の長さや手を変えても、手に付いていく。「直す」でパーツエディタ。<br>ブロックの名前で、ゲームでの扱いが決まる：「ライフル」「銃」「マガジン」「マズル」＝銃（格闘・投げる間は隠れる）、「バズーカ」＝バズーカ（選んだときだけ出る）、「マズル」「銃口」＝弾の出る所。<br>機体が武器を持っていなければ、書き出すときに陣営の強襲の 1 式を持たせる。<div class="row" style="margin-top:6px"><button class="small" id="bNewWeapon" style="flex:1">新しい武器を作る</button></div>腕を下ろした姿勢では、銃は下を向く（腕を前へ上げると前を向く）。<br>下の「武器の飾り」は、同じ武器の形を見た目だけの部品として足す（いくつでも。腰・背中・腕など好きな骨に付けて、動かす・回す・大きさを変える。撃つ所・強さは変わらない）。';
      sec.appendChild(top);
      top.querySelector('#bNewWeapon').onclick = newWeapon;
    }
    if (half === 'free' && !list.length) sec.innerHTML = '<div class="hint" style="margin-top:8px">機体エディタ（1）の形式の機体を開くと、ここに並ぶ。「開く」→「機体エディタ 1 に残っているもの」か、ファイルから</div>';
    for (const cat of [...new Set(list.map(p => p.cat))]) {
      const h = document.createElement('h2'); h.innerHTML = `${cat}<i>${cat === '頭まるごと' ? '押すと、今の頭と入れ替わる' : cat === WEAPON_CAT ? '押すと、右手に持つ（今の武器と入れ替わる）' : cat === DECO_CAT ? 'いくつでも。見た目だけ（撃てない・当たりも強さも変わらない）。押すと背中に足す。「付ける骨」とつまみで好きな所へ' : cat === '自由な機体' ? '押すと、今の機体に足して置く' : isMulti({ cat }) ? 'いくつでも（押すと増える）' : cat === TRACK_CAT ? '1 つ（押すと脚と入れ替わる）' : '<span class="oneLabel">1 つ（押すと入れ替わる）</span>'}</i>`; sec.appendChild(h);
      const grid = document.createElement('div'); grid.className = 'cat'; sec.appendChild(grid);
      for (const def of list.filter(p => p.cat === cat)) {
        const b = document.createElement('button');
        const img = document.createElement('img'); img.alt = ''; img.draggable = false; b.appendChild(img);
        const s = document.createElement('span'); s.textContent = (def.user ? '★ ' : '') + pn(def); b.appendChild(s);
        b.title = pn(def) + (placeOf(def).pair ? '（左右の対）' : '');
        if (def.user) {   // だれの機体から来たパーツか（出どころの記録がある物だけ）
          const who = makersOf(def);
          b.dataset.by = who.length ? ` ${who.map(w => w.u).join(' ')} ` : ' me ';
          if (who.length) { const o = document.createElement('span'); o.className = 'by'; o.translate = false; o.textContent = who.map(w => w.n).join('・'); b.appendChild(o); b.title += `\n出どころ：${originLines(def).join('\n　　　　　')}`; }
        }
        b.onclick = () => place(def);
        // 自分のパーツ（★）：カタログから直接、直す・複製・消す（機体に置かなくてもできる）
        if (def.user && !def.deco) {   // （武器の飾りは、元の武器を直す・消すと一緒に変わる）
          const ops = document.createElement('span'); ops.className = 'ops';
          ops.innerHTML = '<span class="more" title="このパーツの名前・直す・複製・消す">⋯</span><span class="opsmenu"><span class="name" title="名前を変える・だれの機体から来たパーツかを見る">名前</span><span class="edit" title="このパーツをパーツエディタで開いて直す">直す</span><span class="dup" title="このパーツの写しを、カタログの同じ部位に ★ 付きで作る（元のパーツは変わらない。写しを「直す」で派生品にする）">複製</span><span class="del" title="このパーツをカタログから消す">消す</span></span>';
          ops.querySelector('.more').onclick = e => { e.stopPropagation(); const on = !ops.classList.contains('open'); document.querySelectorAll('.cat .ops.open').forEach(o => o.classList.remove('open')); ops.classList.toggle('open', on); };
          ops.querySelector('.opsmenu').addEventListener('click', e => { e.stopPropagation(); ops.classList.remove('open'); });
          ops.querySelector('.name').onclick = e => { e.stopPropagation(); if (!busy()) openPartName(def); };
          ops.querySelector('.edit').onclick = e => { e.stopPropagation(); if (busy()) return; selected = -1; gizmo.detach(); PE.startDef(def); };
          ops.querySelector('.dup').onclick = e => { e.stopPropagation(); dupUserPart(def); };
          ops.querySelector('.del').onclick = e => { e.stopPropagation(); dropUserPart(def); };
          b.appendChild(ops);
        }
        grid.appendChild(b);
        catButtons.set(def.id, b);
        try { thumbnail(def, img); } catch (e) { console.warn('thumbnail', def.id, e); }
      }
    }
  }  addMoreLabel(); fillMakers();
}
// ---- 自分のパーツの名前と出どころ ----
// [匿名希望さん 2026-12-14 #機体モデラーの工場「『（基礎パーツ名）（改）』までしかわからず、他の人の機体を表示閲覧するとドンドン溜まっていくので元を辿れない」; 形 独自]
/** カタログを作者で絞る：選んだ人のパーツだけを出す（'me'：出どころの記録の無い、自分で作った物） */
function fillMakers() {
  const sel = $('#makerSel'), was = sel.value, own = Object.values(userParts), who = new Map();
  for (const d of own) for (const w of makersOf(d)) who.set(w.u, w.n);
  sel.innerHTML = '';
  sel.add(new Option('すべてのパーツ', ''));
  if (own.some(d => !makersOf(d).length)) sel.add(new Option('★ 自分のパーツ（出どころの記録なし）', 'me'));
  for (const [u, n] of [...who].sort((a, b) => a[1].localeCompare(b[1], 'ja'))) sel.add(new Option(`★ ${ownName(n)} さんのパーツ`, String(u)));
  sel.value = [...sel.options].some(o => o.value === was) ? was : '';
  $('#makerBox').hidden = !who.size;
  if (!who.size) sel.value = '';
  showMaker();
}
function showMaker() {
  const v = $('#makerSel').value;
  for (const grid of document.querySelectorAll('#catalog .cat')) {
    let n = 0;
    for (const b of grid.children) { b.hidden = !!v && !(b.dataset.by ?? '').includes(` ${v} `); if (!b.hidden) n++; }
    grid.hidden = !n && !!v; if (grid.previousElementSibling?.tagName === 'H2') grid.previousElementSibling.hidden = grid.hidden;
  }
}
$('#makerSel').onchange = showMaker;
/** 名前を変える窓。置いてあるパーツの並び・保存した機体は id で持っているので、変わるのは名前だけ */
function openPartName(def) {
  const box = $('#partName'), lines = originLines(def), ul = box.querySelector('ul'), inp = box.querySelector('input');
  inp.value = def.name;
  ul.innerHTML = '';
  for (const t of lines.length ? lines : ['記録なし（自分で作ったパーツか、出どころの記録ができる前に取ったパーツ。元の機体を「みんなの機体」から開き直すと、記録が付く）']) { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); }
  const drop = box.querySelector('.drop');
  drop.hidden = !isLegacy(def);
  drop.onclick = () => { if (!confirm(`「${ownName(def.name)}」は自分が作ったパーツですか？\n出どころの記録を外します。ほかの人のパーツの記録は外さないでください。`)) return; delete def.by; persistUser(); renderCatalog(); showTab(tab); box.close(); };
  box.querySelector('form').onsubmit = () => {
    const name = safeText(inp.value);
    if (!name || name === def.name) return;
    def.name = name;
    if (def.half === 'head') unregisterUser(def.id);   // （頭の組み立ての目次は、名前の写しを持つ）
    registerUser(def); persistUser(); renderCatalog(); showTab(tab); rebuild(); renderList(); save();
    note(`パーツの名前を「${name}」にしました`);
  };
  box.showModal(); inp.select();
}
{
  const box = $('#addMore');
  try { box.checked = localStorage.getItem(ADD_MORE_KEY) === '1'; } catch { /* storage blocked */ }
  const label = () => { for (const el of document.querySelectorAll('#catalog .oneLabel')) el.textContent = box.checked ? '1 つ（入れ替えずに足す）' : '1 つ（押すと入れ替わる）'; };
  box.onchange = () => { try { localStorage.setItem(ADD_MORE_KEY, box.checked ? '1' : '0'); } catch { /* storage blocked */ } label(); };
  addMoreLabel = label;
}
function markCatalog() { for (const [id, b] of catButtons) b.classList.toggle('on', items.some(it => it.part === id)); }

// ---- 保存・元に戻す（Ctrl+Z）・やり直す（Ctrl+Y）・読み込み・書き出し ----
const hist = [];
let histPos = -1, histAt = 0;
// 保存・元に戻すの記録には、仮に置いたもの（新しく作っているパーツ）を入れない：機体は、パーツを作っている間も開く前のまま
const kept = () => items.filter(it => !it.tmp);
/** 機体が自分の武器を持っている（書き出す・調べる時に見本の銃とバズーカを持たせない）：手の武器の名前の部品のある自由なパーツ、または機体の模型に入る
 *  「武器」のタブの武器（def.shape の無い物。名前に「銃」の無い斧なども：issue 1047。2026-11-21 までは部品の名前だけで決め、見本の銃と重ねて書き出していた） */
const ownsWeapon = () => kept().some(it => { const d = byId[it.part]; return !!d?.free && ((d.tab === 'weapon' && !d.shape) || d.pieces.some(pc => !pc.blockout && isHeldPart(pc))); });
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify({ items: kept(), adj, paint, name: unitName, saveId, savedHash, ...(lockGlb ? { lockGlb } : {}) })); } catch { /* storage blocked */ } }
function save() {
  if (addOnly) return;   // 仮に置いている途中（まだ印が付いていない）は記録しない
  jointsNow();   // （ジョイントにつながったパーツの形態のずれを、今の置き方から計算し直す：issue 1225）
  persist();
  const snap = JSON.stringify({ items: kept(), paint, adj });
  if (hist[histPos] === snap) return;
  const now = Date.now();
  if (now - histAt < 400 && histPos >= 0) hist[histPos] = snap;
  else { hist.length = histPos + 1; hist.push(snap); histPos = hist.length - 1; if (hist.length > 100) { hist.shift(); histPos--; } }
  histAt = now;
  showUnitName();
  jetCountSoon();
}
function restore(pos) {
  if (pos < 0 || pos >= hist.length) return;
  histPos = pos; histAt = 0;
  { const d = JSON.parse(hist[pos]); items = register(d.items).filter(it => byId[it.part] && !it.tmp); paint = d.paint; adj = { ...ADJ0, ...d.adj }; } selected = -1; showAdj(); rebuild(); showPaint(); persist(); showUnitName();
  note(`${pos + 1} / ${hist.length}`);
}
const undo = () => restore(histPos - 1), redo = () => restore(histPos + 1);
$('#bUndo').onclick = () => (PE.active() ? PE.undo() : undo());
$('#bRedo').onclick = () => (PE.active() ? PE.redo() : redo());
function load() { try { const d = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null'); if (d && Array.isArray(d.items)) { items = register(d.items).filter(it => byId[it.part] && !it.tmp); adj = { ...ADJ0, ...(d.adj ?? {}) }; toNewBody(items, adj); unitName = d.name ?? ''; lockGlb = typeof d.lockGlb === 'string' ? d.lockGlb : ''; saveId = d.saveId ?? ''; savedHash = d.savedHash ?? ''; if (d.paint?.pal) { paint = d.paint; const same = savedHash && (() => { try { return savedHash === docHash(); } catch { return false; } })(); paint = loadPaint(d.paint); if (same) savedHash = docHash(); /* 足した色の枠で埋めただけなら、保存した時のままと見る */ } return true; } } catch { /* storage blocked */ } return false; }
/** 上半身・腕の見本・ランダムの部品を、今の寸法の調整の位置へずらす */
const adjusted = list => list.map(it => {
  const sh = followsShoulder(byId[it.part]), m = (it.mov ?? [0, 0, 0]).slice(), a = adjSide(adj, m[0] >= 0 ? 'l' : 'r');
  m[1] += adj.up + (sh ? a.shY : 0); if (sh) m[0] += Math.sign(m[0] || 1) * a.sh;
  return { ...it, mov: m };
});
const tidy = list => register(list).filter(it => byId[it.part]).map(it => ({ part: it.part, name: it.name, ...(it.gen ? { gen: it.gen } : {}), ...(it.tilt != null ? { tilt: it.tilt } : {}), ...(it.bone ? { bone: it.bone } : {}), ...(it.grp ? { grp: it.grp } : {}), ...(it.purge ? { purge: true } : {}), ...(it.sysPurge ? { sysPurge: true } : {}), ...(it.roman ? { roman: { s: it.roman.s, m: it.roman.m } } : {}), ...(it.forms ? { forms: it.forms } : {}), ...(formDelayOf(it) ? { formDelay: formDelayOf(it) } : {}), ...(ownWhenOf(it) ? { formWhen: ownWhenOf(it) } : {}), ...(it.joint ? { joint: it.joint } : {}), ...(it.jt ? { jt: it.jt } : {}), ...(it.rk ? { rk: it.rk } : {}), ...(it.ride ? { ride: it.ride } : {}), ...(stowKindsOf(it).length ? { stowKinds: stowKindsOf(it) } : {}), ...(it.decals?.length ? { decals: it.decals } : {}), ...(it.keep?.length ? { keep: it.keep } : {}), mov: it.mov ?? [0, 0, 0], rot: it.rot ?? [0, 0, 0], scal: it.scal ?? [1, 1, 1] }));
$('#bApply').onclick = () => {
  try {
    const d = JSON.parse($('#paste').value.trim());
    const list = Array.isArray(d) ? d : d.items;
    if (!Array.isArray(list)) throw new Error('機体の JSON の形が違います');
    if (busy()) return;
    adoptUserParts(d); registerUnit(d); for (const def of Object.values(d.userParts ?? {})) if (def?.id && byId[def.id] === def) userParts[def.id] = def;
    persistUser(); renderCatalog();
    // 部位だけの JSON（half 付き）：その部位だけを入れ替える。色・寸法の調整は今のまま
    if (d.half) { replaceHalf(d.half, list.filter(it => halfOf(it.part) === d.half)); note(`${HALF_NAME[d.half] ?? d.half}だけ入れ替えました`); return; }
    if (d.adj) { adj = { ...adj, std: 0, ...d.adj }; if (!d.adj.side) delete adj.side; if (!d.adj.pivot) delete adj.pivot; }   // （片側だけの寸法は、貼った機体の物だけ）
    if (d.paint?.pal) { paint = loadPaint(d.paint); showPaint(); }
    items = tidy(list); const fixed = d.adj && toNewBody(items, adj); showAdj(); selected = -1; rebuild(); save(); note(fixed ? '読みました。前の頭身の機体なので、新しい頭身（上半身を腰の帯に載せる）に直しました' : '読みました（保存した機体としては、まだ保存していません）');
  } catch (e) { note('読めません：' + e.message, true); }
};
/** 機体の全部：置いたパーツ・寸法の調整・塗りと、使っている自分のパーツ（ほかのブラウザ・道具でも読めるように） */
const usedUser = list => Object.fromEntries(Object.entries(userParts).filter(([id]) => list.some(it => it.part === id || byId[it.part]?.src === id)));   // （武器の飾りは、元の自分の武器を持っていく：読んだ側で飾りが作られる）
const unitDoc = () => ({ format: 'xs-unit', version: 2, ...(unitName ? { name: unitName } : {}), items: kept(), adj, paint, userParts: usedUser(kept()), ...(lockGlb ? { lockGlb } : {}) });
const HALF_NAME = { head: '頭', upper: '上半身', back: '背中', arm: '腕', lower: '下半身', leg: '脚' };
/** 部位だけ：その部位の置いたパーツ（と、そこで使っている自分のパーツ） */
const halfDoc = half => { const list = items.filter(it => halfOf(it.part) === half); return { format: 'xs-unit-part', version: 2, half, items: list, userParts: usedUser(list) }; };
$('#bCopyAsm').onclick = () => { const h = $('#copyHalf').value; copy(JSON.stringify(h ? halfDoc(h) : unitDoc(), null, 1), `${h ? HALF_NAME[h] + 'だけ' : '機体（全身）'}の JSON をコピーしました`); };
/** 機体エディタの部品（bodyparts.js）：名前は「腰・部品・piece」「胸・…」「腕・…」「脚・…」、骨は piece の bone（無ければ半身ごとの既定）、骨が回る点 joint 付き */
/** 機体（全身）→ 機体エディタの部品（unitparts.js）。頭は骨 head、色は塗りの色 */
const editorParts = () => unitParts(unitDoc()).parts;
async function copy(text, msg) { try { await navigator.clipboard.writeText(text); note(msg); } catch { $('#paste').value = text; note('クリップボードに書けないので、読み込み欄に出しました'); } }
function note(s, warn) { const el = $('#note'); el.textContent = s; el.style.color = warn ? 'var(--warn)' : 'var(--dim)'; clearTimeout(note.t); note.t = setTimeout(() => { el.textContent = ''; }, 4000); }

// 見本：上半身の見本は上半身の部品だけ、下半身・腕・脚の見本はその部分の部品だけを入れ替える
const SAMPLE_SETS = { h: ['head', '頭', HEAD_SAMPLES], u: ['upper', '上半身', UPPER_SAMPLES], b: ['back', '背中', BACK_SAMPLES], a: ['arm', '腕', ARM_SAMPLES], l: ['lower', '下半身', SAMPLES], g: ['leg', '脚', LEG_SAMPLES] };
$('#sampleSel').innerHTML = Object.entries(SAMPLE_SETS).map(([h, [, title, set]]) => `<optgroup label="${title}">${Object.keys(set).map(k => `<option value="${h}:${k}">${k}</option>`).join('')}</optgroup>`).join('');
$('#bPipe').onclick = placeRandomPipe;
$('#bNew').onclick = () => { if (busy() || !okToLeave('新しく始めます')) return; resetForms(); unitName = ''; lockGlb = ''; saveId = ''; savedHash = ''; items = []; paint = DEFAULT_PAINT(); showPaint(); adj = { ...NEW_ADJ }; showAdj(); selected = -1; rebuild(); save(); };
$('#bRandom').onclick = () => { if (busy()) return; adj = { ...NEW_ADJ }; showAdj(); items = tidy([...randomHeadV2(), ...randomLower(), ...adjusted(randomUpper()), ...adjusted(randomBack()), ...adjusted(randomArm()), ...randomLeg()]); selected = -1; rebuild(); save(); fitKneeGuards(); };
$('#bKneeFit').onclick = fitKneeGuards;
/** その部分だけ入れ替える */
const replaceHalf = (half, list, fit = true) => { if (busy()) return; items = [...items.filter(it => halfOf(it.part) !== half || isJet(it) || it.bone === 'shield'), ...tidy(list)]; selected = -1; rebuild(); save(); if (fit && (half === 'leg' || half === 'lower')) fitKneeGuards(); };
$('#bRandomHead').onclick = () => replaceHalf('head', randomHeadV2());
$('#bRandomUp').onclick = () => replaceHalf('upper', adjusted(randomUpper()));
$('#bRandomBack').onclick = () => replaceHalf('back', adjusted(randomBack()));
$('#bRandomPack').onclick = () => replaceHalf('back', adjusted(randomBack(Math.random, 'pack')));
$('#bRandomWing').onclick = () => replaceHalf('back', adjusted(randomBack(Math.random, 'wing')));
$('#bRandomLow').onclick = () => replaceHalf('lower', randomLower());
$('#bRandomArm').onclick = () => replaceHalf('arm', adjusted(randomArm()));
$('#bRandomLeg').onclick = () => replaceHalf('leg', randomLeg());
$('#bSample').onclick = () => {
  const [h, k] = [$('#sampleSel').value.slice(0, 1), $('#sampleSel').value.slice(2)];
  const [half, , set] = SAMPLE_SETS[h], list = structuredClone(set[k]);
  // ひざ当ての角度（tilt）を持っている見本は、置かれていた角度のままにする（前スカートに合わせて倒し直さない）
  replaceHalf(half, withUpper(list[0]?.part) ? adjusted(list) : list, !list.some(it => it.tilt != null));
};

// ---- 自分のパーツ（形を直した写し・新しく作ったパーツ）。このブラウザに残し、カタログの同じ部位に ★ 付きで並ぶ ----
// def = カタログのパーツと同じ形に { user: true, half, base } を足したもの。id は u· で始まる（頭は h·u·）
// 置き場は IndexedDB（v2-store.js の 'userparts'。前は localStorage の xsv2.userparts：艦 1 隻で 0.66 MB あり、数隻で入らなくなった）
const userParts = {};
function persistUser() { if (SKIN_MODEL) return; Store.set(USER_KEY, JSON.stringify(userParts)).then(ok => { if (!ok) note('自分のパーツを保存できませんでした（ブラウザの保存の容量）', true); }); }
function loadUser() { try { for (const def of Object.values(JSON.parse(Store.get(USER_KEY) ?? '{}'))) if (def?.id && Array.isArray(def.pieces)) { registerUser(def); userParts[def.id] = def; } } catch { /* storage blocked */ } }
/** パーツ src の写しを、自分のパーツとして目次に入れる（fresh：新しく作るときのひな形として） */
function makeUserCopy(src, fresh = false) {
  if (src.free) {   // 自由な部品（最初から入っている武器など）の写し：自由な部品のまま
    const def = { ...structuredClone(src), id: freeId(), name: src.name.replace(/（改）$/, '') + '（改）', user: true };
    registerUser(def);
    return def;
  }
  const half = halfOf(src.id), pre = half === 'head' ? HP : '', base = (src.user ? src.base : src.id.slice(pre.length)) ?? src.id.slice(pre.length);
  let id; for (let n = 1; ; n++) { id = `${pre}u·${base}·${n}`; if (!byId[id]) break; }
  const def = { ...structuredClone(src), id, name: fresh ? `新しい${src.cat}` : src.name.replace(/（改）$/, '') + '（改）', user: true, half, base };
  registerUser(def);
  return def;
}
// ---- 形態（変形の見た目、issue #145。v2-forms.js）：右の「形態」と、パーツエディタの「形態」で切り替える。書き出す形・チェック・小さな絵は形態 1 ----
// 条件を選んで見る（issue 1377）：formTry は選んだ「ゲームで形態 2 になる時」の条件（Set。null は今までどおり全部の部分を動かす）。
// 選んだ条件のどれも当てはまらない部分（ブロック → 置いたパーツ → 機体の決まり、v2-forms.js effWhenOf）は、形態を切り替えても形態 1 のまま
let formTry = null;
/** 置いたパーツ it（ブロック pc）が、選んだ条件では形態 1 のままか */
const tryStill = (it, pc = null) => !!formTry && !whenMatches(effWhenOf(adj, it, pc, whenForm()), formTry);
/** 条件を見る・決める形態（今の形態。形態 1 の間・形態 1 へ戻る間は、移る元の形態か形態 2。形態ごとの条件：v2-forms.js formWhenNOf） */
const whenForm = () => Math.max(2, formNow, formAnim?.from ?? 0);
/** 自分の決まり（ゲームで形態 2 になる時）を持つ置いたパーツ・この機体のブロックの数 */
const ownCount = () => kept().filter(it => ownWhenOf(it)).length + [...new Set(kept().map(it => byId[it.part]))].reduce((a, d) => a + (d?.pieces ?? []).filter(pc => ownWhenOf(pc)).length, 0);
let formNow = 1, formAdded = 1, formAnim = null;   // formAdded：「＋」で足した数（ブロックに書くまでは数に入らないので）
const formCount = () => Math.min(FORM_MAX, Math.max(formAdded, formsUsed(kept().map(it => byId[it.part])), itemFormsUsed(kept()), paintFormsUsed(paint)));
const formRoots = () => groups.flatMap(g => [g, ...g.userData.extra.values()]);
/** メッシュ o の、塗りのとおりの材質（形態で色を変える時は、この写しに色を入れる） */
function formMat(o) { return o.userData.meshPart ? o.userData.fb?.m ?? o.material : o.userData.pc.blockout && o.userData.def?.free ? draftMat : material(o.userData.pc, o.userData.def); }
/** メッシュ o の形態 n の不透明度（塗りの役の形態ごとの透明度、issue #863。塗らないメッシュは形態で変わらないので -1） */
function formOp(o, n) {
  const pc = o.userData.pc, def = o.userData.def;
  if (o.userData.meshPart || (pc.blockout && def?.free) || ((def?.free || def?.deco) && !pc.role)) return -1;
  return opacityAt(pc, paint, n);
}
function showFormNow() {
  const v = formView(); blockFrame = {};
  // （置いたパーツごとに、その遅れを引いた途中の見た目：issue #813）
  groups.forEach((g, i) => showForms([g, ...g.userData.extra.values()], v.from, v.to, (v.el - formDelayOf(items[i])) / FORM_MS, formMat, formOp, blockMid, formTry && items[i] ? pc => tryStill(items[i], pc) : null));
  placeItemForms(v);
}
/** 置いたパーツの形態（item.forms）を、形態の途中 v（null は形態 1）の置き方にする */
function placeItemForms(v) {
  itemView = v; midMemo = new Map();
  groups.forEach((g, i) => { if (items[i] && (items[i].forms || g.userData.fdelta)) applyToGroup(items[i], g); });
}
/** 今の形態の途中：{ from, to, el（移り始めてからのミリ秒） }。「変形の途中」のつまみ（formScrub）を動かしている間は、形態 1 → 見ている形態のその時 */
function formView() {
  if (formScrub != null) return { from: 1, to: scrubTo(), el: formScrub * formSpan() };
  return formAnim ? { from: formAnim.from, to: formAnim.to, el: performance.now() - formAnim.t0 } : { from: formNow, to: formNow, el: Infinity };
}
const formSpan = () => formSpanOf(items, it => byId[it.part]);
/** 「変形の途中」のつまみの行き先：見ている形態（形態 1 の時は形態 2） */
const scrubTo = () => (formNow > 1 ? formNow : Math.min(2, formCount()));
// ---- 変形の種類と、変形の途中を見る（issue 1036、v2-forms.js FORM_KIND）----
// formScrub：「変形の途中」のつまみ（0〜1、null は動かしていない）。gameTilt：空を飛ぶ形を、ゲームと同じに前へ倒して見る
let formScrub = null, gameTilt = true, tiltMid = 0;
/** 形態の途中 v での、空を飛ぶ形への倒れ（0 立った〜1 腹ばい）。ゲームは模型の変形と同じ間に倒れる（world.ts の tiltP）。
 *  倒さない空を飛ぶ形（'flyUp'、issue 1201）は倒れない（0） */
function flyK(v) {
  const a = formKindOf(adj, v.from) === 'fly' ? 1 : 0, b = formKindOf(adj, v.to) === 'fly' ? 1 : 0;
  if (a === b) return a;
  return a + (b - a) * Math.min(1, Math.max(0, v.el / formSpan()));
}
/** 描く前に倒す（倒した時 true）。体の真ん中は、立った形の足の裏から頭の上までの半分（ゲームは RULES.unitHeight / 2） */
function tiltForView() {
  if (!gameTilt || shipNow || PE.active() || !adj.formKind) return false;
  const k = flyK(formView());
  if (k <= 0) { tiltMid = 0; return false; }   // （立った形に戻った：次に倒す時、今の形の高さを測り直す）
  if (!tiltMid) { root.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(root); tiltMid = b.isEmpty() ? 1 : Math.max(0.1, b.max.y / 2); }
  const t = flyTilt(k, tiltMid);
  flyGroup.rotation.x = t.rx; flyGroup.position.set(0, t.y, t.z); flyGroup.updateMatrixWorld(true);
  return true;
}
function untilt() { flyGroup.rotation.x = 0; flyGroup.position.set(0, 0, 0); flyGroup.updateMatrixWorld(true); }
/** 変形の種類・ゲームの向きで見る・変形の途中のつまみ（形態が 2 つからの時） */
function fillFormKind(n) {
  const box = $('#formKind'); if (!box) return;
  if (n < 2) { box.innerHTML = ''; return; }
  const kinds = Array.from({ length: n - 1 }, (_, i) => i + 2).map(f => {
    const k = formKindOf(adj, f) ?? '';
    return `<div class="row"><label style="width:auto">形態 ${f} の種類</label><select data-fkind="${f}"><option value="" ${k ? '' : 'selected'}>種類なし（見た目だけ）</option>${Object.entries(FORM_KIND).map(([v, t]) => `<option value="${v}" ${k === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`;
  }).join('');
  const span = formSpan() / 1000, to = scrubTo(), t = formScrub ?? 1;
  const warn = isFlyKind(formKindOf(adj, 2)) && !formWhenOf(adj).includes('sys') ? '<div class="hint warn">形態 2 が空を飛ぶ形なのに、下の「ゲームで形態 2 になる時」に「特殊システムの間（…飛行形態の間）」が入っていない：ゲームの飛行形態でこの姿にならない</div>' : '';
  box.innerHTML = '<div class="hint" style="margin-top:6px"><b>変形の種類</b>（空を飛ぶ形の形態 2 は、ゲームの変形できる XS の自分のスキンで、飛行形態の姿になる。ゲームは模型ごと体の真ん中を軸に前へ倒すので、空を飛ぶ形は立ったまま作る：脚をそろえて下へ、腕は頭の上へ、翼を広げる、など。「体を倒さない」の方は、ゲームでも倒さず、作った形の向きのまま飛ぶ。地上を走る形は、ゲームではまだ使わない）</div>'
    + kinds + warn
    + `<label class="chk"><input type="checkbox" id="formTilt" ${gameTilt ? 'checked' : ''}>空を飛ぶ形を、ゲームの向きで見る（体の真ん中を軸に前へ倒す。見た目だけで、置き方のデータは立った形のまま。「体を倒さない」の形は倒さない）</label>`
    + `<div class="row"><label style="width:auto">変形の途中</label><input type="range" id="formScrub" min="0" max="1000" value="${Math.round(t * 1000)}"><span id="formScrubV" class="hint">${formScrub == null ? '' : `${(t * span).toFixed(2)} / ${span.toFixed(2)} 秒`}</span></div>`
    + `<div class="bar"><button class="small" id="bFormPlay" title="形態 1 から形態 ${to} へ、ゲームと同じ速さで動かして見る">形態 1 → ${to} を動かして見る</button></div>`;
  for (const el of box.querySelectorAll('[data-fkind]')) el.onchange = () => {
    setFormKind(adj, +el.dataset.fkind, el.value || null); tiltMid = 0; save(); fillFormKind(formCount());
    note(el.value ? `形態 ${el.dataset.fkind}：${FORM_KIND[el.value]}。次に「ゲーム用に書き出す」・みんなの機体からスキンにすると模型に入る` : `形態 ${el.dataset.fkind}：種類なし`);
  };
  $('#formTilt').onchange = () => { gameTilt = $('#formTilt').checked; };
  $('#formScrub').oninput = () => {
    formAnim = null; formScrub = +$('#formScrub').value / 1000;
    $('#formScrubV').textContent = `形態 1 → ${scrubTo()}：${(formScrub * span).toFixed(2)} / ${span.toFixed(2)} 秒`;
    showFormNow();
  };
  $('#bFormPlay').onclick = () => { formScrub = null; const n2 = scrubTo(); formNow = 1; formAnim = null; switchForm(n2); };
}
/** 履帯の機体の動かし方（履帯／足関節）を形態ごとに選ぶ（履帯の名前の部品がある時だけ出す、issue 1721 [テスター 赤味噌さん 2026-12-10 #色々なツールへの要望
 *  「履帯機体の駆動方式選択（履帯／足関節）」「変形前・変形後のそれぞれで「履帯を使用するか／足関節（骨）を使用するか」を選択できるように」]）。
 *  adj.drive（freeparts.js driveOf）。どれか 1 つでも足関節なら、書き出す骨組みに脚の骨が入る（ゲームの形態 2 は形態 1 と同じ骨で動く）。
 *  形態ごとの値は、書き出す模型の xs 節の extras.drive に書く */
function fillDrive(n) {
  const box = $('#driveBox'), sec = $('#driveSec'); if (!box) return;
  const any = f => items.some(it => { const d = byId[it.part]; return Array.isArray(d?.pieces) && f(d.pieces); });
  const belts = any(hasTrackSet), tires = any(hasTireSet) || items.some(it => it.bone === 'tire'), has = belts || tires;   // （タイヤの部品のある機体にも：装輪式、issue 1785）
  if (sec) sec.hidden = !has && !adj.drive;
  if (!has && !adj.drive) { box.innerHTML = ''; return; }
  const rows = Array.from({ length: n }, (_, i) => i + 1).map(f => {
    const d = driveOf(adj, f, belts);
    return `<div class="row"><label style="width:auto">${n > 1 ? `形態 ${f}` : '動かし方'}</label><select data-drive="${f}">${Object.entries(DRIVES).filter(([v]) => v !== 'track' || belts).map(([v, t]) => `<option value="${v}" ${d === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`;
  }).join('');
  const legs = anyLegsDrive(adj), wheels = anyWheelsDrive(adj);
  box.innerHTML = rows
    + (legs ? '<div class="hint">足関節の形態があるので、書き出す骨組みに脚の骨（太もも・すね・足）が入り、脚の名前の部品は脚に付く。履帯の帯は、その履帯の骨（腰の子）に付いた飾りになる。</div>' : '')
    + (wheels ? `<div class="hint">装輪式：タイヤの部品は、タイヤ 1 本ごとに「タイヤ1（左）」「タイヤ2（右）」…の骨になる（左右それぞれ前から 4 本、8 本まで。真ん中の 1 本は「（左）」の方に入る）。ゲームでは進む速さに合わせて回り、モーションエディタでほかの関節と同じに向きを変えられる。${legs ? '' : '履帯の機体と同じく脚の骨が無いので、スキンに使えるのはキャタピラの種別。'}${tires ? '' : '<b>タイヤの部品がまだ無い</b>：脚のタブの「タイヤ」を置くか、自分で作ったパーツの「付ける骨」を「タイヤ」にする。'}</div>`
      : tires ? '<div class="hint">タイヤの部品がある。「装輪式」を選ぶと、タイヤごとの骨（タイヤ1〜8）が入り、ゲームで進む速さに合わせて回る。</div>' : '')
    + (!belts ? '' : '<div class="hint">履帯の帯の部品は、置いたパーツ・左右ごとに「履帯1（左）」「履帯2（右）」…の骨になる（4 つの置いたパーツ、8 本まで）。モーションエディタで、ほかの関節と同じに回せる。</div>');
  for (const el of box.querySelectorAll('[data-drive]')) el.onchange = () => {
    setDrive(adj, +el.dataset.drive, el.value, belts, n);
    save(); rebuild();
    note(`${n > 1 ? `形態 ${el.dataset.drive}：` : ''}${el.value === 'legs' ? '足関節で動かす' : el.value === 'wheels' ? '装輪式（タイヤ）で走る' : '履帯で走る'}。次に「ゲーム用に書き出す」と模型に入る`);
  };
}
function switchForm(n) {
  n = Math.max(1, Math.min(formCount(), n));
  if (formScrub != null) { formScrub = null; formAnim = null; if (n === formNow) { showFormNow(); renderForms(); return; } }
  if (n === formNow && !formAnim) return;

  formAnim = { from: formNow, to: n, t0: performance.now() }; formNow = n;
  renderForms(); showPaint();   // （色の欄の透明度は、今の形態の値）
  // （「武器を作る」の欄の「点（形態 n）」と点の印も、今の形態の物に描き直す：前は機体を組み直すまで前の形態のまま、issue 1051。パーツエディタの間は描かない：rebuild と同じ）
  if (!PE.active()) bench?.afterRebuild();
}
function addForm() { if (formCount() >= FORM_MAX) return; formAdded = formCount() + 1; switchForm(formAdded); }
// 形態を消す（issue 1277、Wijick さん 2026-11-28 #色々なツールへの要望「使わない形態・間違って増やした形態を消せるようにしたい」）：
// 今見ている形態 n（2 から。形態 1 はゲームに書き出す形なので消せない）を消し、後ろの形態を 1 つずつ前へ詰める（形態 3 が形態 2 に）。
// 消す物：置いたパーツの形態（item.forms）・ジョイントの値（joint.v）・この機体で使っている自分のパーツのブロックの形態（pc.forms）と
// 武器の点（def.wpts）・塗りの形態ごとの透明度（paint.formAlpha）・変形の種類（adj.formKind）・形態 3 からの「ゲームで形態 n になる時」（adj.formWhenN）。
// 形態 2 を消して、形態 3 に条件があった時は、その条件が形態 2 の条件（adj.formWhen）になる。形態 3 に条件の無かった機体（前に保存した物も）は、
// 形態 2 の条件をそのまま残す（詰めて形態 2 になった物に効く：前のとおり）。自分のパーツはカタログの物を書き換えるので、
// ほかの機体でも同じパーツを使っていれば、その形態も消える（パーツエディタでブロックの形態を変えた時と同じ）
function removeForm(n = formNow) {
  const N = formCount();
  if (n < 2 || n > N) return false;
  if (PE.active()) { note('パーツエディタを閉じてから、形態を消してください', true); return false; }
  const list = kept(), defs = new Set();
  for (const it of list) for (const d of [byId[it.part], byId[byId[it.part]?.src]]) if (d && userParts[d.id] === d) defs.add(d);
  const shared = [...defs].filter(d => d.pieces?.some(pc => pc.forms?.[n]));
  if (!confirm(`形態 ${n} を消します。${n < N ? `\n形態 ${n + 1}${n + 1 < N ? `〜${N}` : ''} は 1 つずつ前へ詰まります（形態 ${n + 1} が形態 ${n} に）。` : ''}`
    + (shared.length ? `\n自分のパーツ ${shared.map(d => `「${ownName(d.name)}」`).join('')} のブロックの形態 ${n} も消えます（ほかの機体で同じパーツを使っていれば、そちらからも消えます）。` : '')
    + '\n（↶ 戻すで取り戻せます。自分のパーツのブロックの形態は戻りません）')) return false;
  for (const it of list) { dropFormIn(it, 'forms', n); for (const j of jointsOn(it)) dropFormIn(j, 'v', n); }
  let userTouched = false;
  for (const d of defs) {
    for (const pc of d.pieces ?? []) { if (dropFormIn(pc, 'forms', n)) userTouched = true; for (const j of jointsOn(pc)) if (dropFormIn(j, 'v', n)) userTouched = true; }   // （ブロックのジョイントの値も：issue 1293）
    if (dropFormIn(d, 'wpts', n)) userTouched = true;
  }
  if (paint) dropFormIn(paint, 'formAlpha', n);
  dropFormIn(adj, 'formKind', n);
  dropFormIn(adj, 'drive', n);   // （履帯／足関節、issue 1721）
  dropFormIn(adj, 'formWhenN', n);
  if (adj.formWhenN?.[2]) { const { 2: w2, ...rest } = adj.formWhenN; if (Object.keys(rest).length) adj.formWhenN = rest; else delete adj.formWhenN; setFormWhenN(adj, 2, w2); }   // （形態 3 の条件が形態 2 へ詰まった）
  if (userTouched) persistUser();
  formAdded = Math.max(1, Math.min(formAdded, N - 1));
  formNow = n - 1; formAnim = null; formScrub = null; tiltMid = 0;
  save(); rebuild(); renderForms(); showPaint(); showFormNow();
  note(`形態 ${n} を消しました（形態は ${formCount()} つ）`);
  return true;
}
// 形態を形態 1 に写す（issue 1532、もちゅなさん 2026-12-04 #色々なツールへの要望「機体エディタにて、形態２の状態を形態１に移せるようにしてほしいです。」）：
// 今見ている形態 n（2 から）の見た目を形態 1 にする。形態 n とほかの形態の見た目はそのまま（形態 n は形態 1 と同じになる。形態の数は変えない）。
// 写す物：置いたパーツの置き方と形態（item.forms）・ジョイントの値（joint.v）・塗りの形態ごとの透明度（paint.formAlpha）、
// この機体で使っている自分のパーツのブロックの形と形態（pc.forms）・武器の点（def.wpts）。v2-forms.js liftItemForm・liftPieces など。
// 自分のパーツは写し（「（改）」）を作ってこの機体のパーツをそれに替える：ほかの機体の同じパーツは変わらず、↶ 戻すで全部が元に戻る
// （武器の飾りの元の武器だけは、元の物を書き換える：形態を消すと同じ）。形態 1 には「出さない」が無いので、形態 n で出さない物は除く
function liftForm(n = formNow) {
  const N = formCount();
  if (n < 2 || n > N) return false;
  if (PE.active()) { note('パーツエディタを閉じてから、形態を写してください', true); return false; }
  const list = kept(), needs = d => !!d && userParts[d.id] === d && (d.pieces?.some(pc => formOf(pc, n)) || (n === 2 && !!d.wpts?.[2]));
  const own = new Set(), src = new Set();
  for (const it of list) { const d = byId[it.part]; if (needs(d)) own.add(d); const s0 = d && byId[d.src]; if (needs(s0)) src.add(s0); }
  const bad = [...own, ...src].find(d => !canLiftPieces(d, n, jointsOn));
  if (bad) { note(`自分のパーツ「${ownName(bad.name)}」で、ジョイントの付け根のブロックが形態 ${n} で動くか消えるので、写せません（付け根を形態 ${n} で動かさない形にしてから）`, true); return false; }
  const goneItems = list.filter(it => formOf(it, n)?.hide).length, goneBlocks = [...own, ...src].reduce((a, d) => a + d.pieces.filter(pc => formOf(pc, n)?.hide).length, 0);
  if (!confirm(`形態 ${n} の見た目を形態 1 に写します。形態 1 の今の形は上書きされます（ほかの形態の見た目はそのまま）。`
    + (goneItems || goneBlocks ? `\n形態 ${n} で出さない${goneItems ? `置いたパーツ ${goneItems} 個` : ''}${goneItems && goneBlocks ? '・' : ''}${goneBlocks ? `ブロック ${goneBlocks} 個` : ''}は、形態 1 に「出さない」が無いので除きます（ほかの形態でも出なくなります）。` : '')
    + (own.size ? `\n自分のパーツ ${[...own].map(d => `「${pn(d)}」`).join('')} は写し（（改））を作って、この機体ではそれに替えます。` : '')
    + (src.size ? `\n武器の元のパーツ ${[...src].map(d => `「${pn(d)}」`).join('')} は、元の物を書き換えます（↶ 戻すでは戻りません）。` : '')
    + '\n（↶ 戻すで取り戻せます）')) return false;
  // （ブロックの形態 1 の画面の色：塗りの役の色。形態の色を焼くブロックの、ほかの形態の色にする）
  const shownColor = d => pc => (pc.blockout && d.free ? null : '#' + material(pc, d).color.getHexString());
  const top = Math.max(N, formAdded), sync = d => ps => { const { cen, turn } = blockCens(d); syncBlockJoints(ps, top, cen, formDelayOf, FORM_DELAY_MAX, turn); };
  // 自分のパーツ：写しを作って焼き込み、この機体の置いたパーツをそれに替える（伸びは元のパーツを置いた物で）
  for (const d of own) {
    const S = partStretch(d.id), c = makeUserCopy(d);
    liftPieces(c, n, N, formBox, () => S, jointsOn, sync(c), shownColor(d));
    userParts[c.id] = c;
    for (const it of list) if (it.part === d.id) it.part = c.id;
  }
  for (const d of src) { const S = partStretch(d.id); liftPieces(d, n, N, formBox, () => S, jointsOn, sync(d), shownColor(d)); }
  // 置いたパーツ・ジョイント・塗り
  const drop = new Set(list.filter(it => !liftItemForm(it, n, N)));
  for (const it of list) for (const j of jointsOn(it)) liftJoint(j, n, N);
  if (drop.size) items = items.filter(it => !drop.has(it));
  if (paint) liftPaintAlpha(paint, n, N);
  if (own.size || src.size) { refreshDecos(); persistUser(); renderCatalog(); }
  formAdded = N; formNow = 1; formAnim = null; formScrub = null; tiltMid = 0; selected = -1;
  rebuild(); save(); renderForms(); showPaint(); showFormNow();
  note(`形態 ${n} を形態 1 に写しました`);
  return true;
}
function resetForms() { formNow = 1; formAdded = 1; formAnim = null; formScrub = null; tiltMid = 0; renderForms(); showPaint(); }
function renderForms() {
  const bar = $('#formBar'); if (!bar) return;
  const n = formCount();
  if (formNow > n) { formNow = n; formAnim = null; }   // （その形態を使うブロックが無くなった）
  bar.innerHTML = Array.from({ length: n }, (_, i) => `<button class="small ${i + 1 === formNow ? 'acc' : ''}" data-form="${i + 1}">形態 ${i + 1}</button>`).join('')
    + (n < FORM_MAX ? '<button class="small" id="bFormAdd" title="形態を 1 つ足す（パーツエディタでブロックを選び、右の「形態」で、この形態での見た目を決める）">＋ 形態を足す</button>' : '')
    + (formNow > 1 ? `<button class="small" id="bFormLift" title="今見ている形態 ${formNow} の見た目を形態 1 に写す（形態 1 の今の形は上書きされる。↶ 戻すで取り戻せる）">形態 ${formNow} を形態 1 に写す</button>` : '')
    + (formNow > 1 ? `<button class="small" id="bFormDel" title="今見ている形態 ${formNow} を消す（後ろの形態は 1 つずつ前へ詰まる。形態 1 は消せない）">− 形態 ${formNow} を消す</button>` : '');
  for (const b of bar.querySelectorAll('[data-form]')) b.onclick = () => switchForm(+b.dataset.form);
  if ($('#bFormAdd')) $('#bFormAdd').onclick = addForm;
  if ($('#bFormDel')) $('#bFormDel').onclick = () => removeForm(formNow);
  if ($('#bFormLift')) $('#bFormLift').onclick = () => liftForm(formNow);
  fillFormWhen(n);
  fillFormKind(n);
  fillDrive(n);
  fillItemForm();
  fillJoint();
}
// ゲームで形態 n になる時（ポッチャさん 2026-11-20「形態変形状態をチャージ時、特殊システム発動、迫撃砲使用時などの条件が欲しい」、v2-forms.js FORM_WHEN）：
// 形態が 2 つからの時に出す。選んだどれか 1 つでも当てはまる間、ゲームの自分のスキンがその形態になる。形態ごとに別の条件（Wijick さん 2026-12-06、v2-forms.js formWhenNOf）：
// 上の帯で選んでいる形態の条件を出す（形態 1 の間は形態 2）。形態 2 は adj.formWhen、形態 3 からは adj.formWhenN[n]（何も選ばなければ、ゲームではその形態を使わない）
function fillFormWhen(n) {
  const box = $('#formWhen'); if (!box) return;
  if (n < 2) { box.innerHTML = ''; return; }
  const f = Math.min(n, Math.max(2, formNow)), on = new Set(formWhenNOf(adj, f)), used = gameForms(adj, n);
  const sum = n > 2 ? `<div class="hint">形態ごとの条件：${Array.from({ length: n - 1 }, (_, i) => i + 2).map(m => `形態 ${m} ${formWhenNOf(adj, m).length ? formWhenNOf(adj, m).map(k => FORM_WHEN[k].replace(/（.*$/, '')).join('・') : 'なし（ゲームでは使わない）'}`).join('、')}。`
    + `${formNow === 1 ? '上で形態 3 から選ぶと、その形態の条件を決められる。' : ''}1 つの部分が条件のある 2 つの形態で動く時は、ゲームでは番号の小さい形態の動きだけになる（書き出しで知らせる）</div>` : '';
  box.innerHTML = `<div class="hint" style="margin-top:6px"><b>ゲームで形態 ${f} になる時</b>（自分のスキンで。選んだどれか 1 つでも当てはまる間。何も選ばなければ、ゲームでは${f === 2 ? '形態 1 のまま' : `形態 ${f} を使わない`}）</div>`
    + Object.entries(FORM_WHEN).map(([k, v]) => `<label class="chk"><input type="checkbox" data-fwhen="${k}" ${on.has(k) ? 'checked' : ''}>${v}</label>`).join('')
    + sum
    // （部品・ブロックごとの決まり：issue 1377。置いたパーツは上の「置いたパーツ」の「形態」、ブロックはパーツエディタの「形態」で）
    + `<div class="hint">ここは機体の決まり。置いたパーツ・ブロックごとに別の決まりにもできる（置いたパーツは上の「置いたパーツ」の「形態」、ブロックはパーツエディタの「形態」。いくつも選ぶとまとめて付く。形態ごとの条件の代わりに使う）${ownCount() ? `。今、自分の決まりを持つ物：<span id="formOwnN">${ownCount()}</span> 個` : ''}</div>`
    + `<div class="hint" style="margin-top:6px"><b>条件を選んで見る</b>（選んだ条件が当てはまった時の見た目。当てはまらない部分は、形態を切り替えても形態 1 のまま。何も選ばなければ全部の部分が動く${used.some(m => m > 2) ? '。形態ごとの条件は、切り替えた先の形態の物' : ''}）</div>`
    + Object.entries(FORM_WHEN).map(([k, v]) => `<label class="chk"><input type="checkbox" data-ftry="${k}" ${formTry?.has(k) ? 'checked' : ''}>${v}</label>`).join('');
  for (const el of box.querySelectorAll('[data-ftry]')) el.onchange = () => {
    const now = Object.keys(FORM_WHEN).filter(k => box.querySelector(`[data-ftry="${k}"]`).checked);
    formTry = now.length ? new Set(now) : null; showFormNow();
  };
  for (const el of box.querySelectorAll('[data-fwhen]')) el.onchange = () => {
    const now = Object.keys(FORM_WHEN).filter(k => box.querySelector(`[data-fwhen="${k}"]`).checked);
    setFormWhenN(adj, f, now);   // （形態 2 の今までどおりの ['sys'] は書かない、形態 3 からの [] は消す）
    save(); fillFormKind(formCount()); fillFormWhen(formCount()); if (formTry) showFormNow();
    note(now.length ? `ゲームで形態 ${f} になる時：${now.map(k => FORM_WHEN[k]).join('・')}。次に「ゲーム用に書き出す」・みんなの機体からスキンにすると入る` : f === 2 ? 'ゲームでは形態 2 にならない（形態 1 のまま）' : `ゲームでは形態 ${f} を使わない`);
  };
}
// ---- 置いたパーツ単体の形態（issue #810、テスター ポッチャさん「右枠のパーツ単体でも形態のエディットさせてほしい」）：
// 右の「置いたパーツ」で選んだパーツ（最後に選んだ 1 つ）の、今の形態でのパーツ全体の見た目（出す・消す、ずらす、回す）。item.forms（v2-forms.js itemFormDelta）
/** 左右反転の写し：形態も左右を返す */
function mirrorItem(it) { const m = mirrorOf(it); delete m.decals;   /* （デカールは左右の反転の写しには写さない：文字が裏返るので。issue 1751） */ if (it.forms) m.forms = mirrorForms(it.forms); if (BARREL_OTHER[m.bone]) m.bone = BARREL_OTHER[m.bone]; return dropJoint(m); }   // （砲身1・砲身2 は、反対側の写しでは入れ替わる：issue 1743）   // （写しはジョイントを外し、形態のずれだけ残す：issue 1225）
function fillItemForm() {
  const box = $('#itemForm'); if (!box) return;
  const it = selected >= 0 ? items[selected] : null;
  if (!it) { box.innerHTML = ''; return; }
  const n = formCount(), fN = formNow, fv = formOf(it, fN) ?? {}, p = fv.p ?? [0, 0, 0], r = fv.r ?? [0, 0, 0];
  const jointKid = jointParent(items, it) != null;   // （ジョイントにつながったパーツ：ずらす・回すはジョイントで決まる、issue 1225。付け根でもある時も：issue 1293）
  const jDelay = jointKid && jointById(items, it.jt)?.j?.delay != null;   // （遅れもジョイントで決まる：issue 1293）
  const seg = Array.from({ length: n }, (_, i) => `<button class="small ${i + 1 === fN ? 'acc' : ''}" data-iform="${i + 1}">形態 ${i + 1}</button>`).join('')
    + (n < FORM_MAX ? '<button class="small" id="bIFormAdd" title="形態を 1 つ足す">＋</button>' : '');
  // 移る時の遅れ（issue #813）：形態が 2 つからの時に出す。秒で見せ、ミリ秒で持つ（item.formDelay）
  const delay = n > 1
    ? `<div class="row one"><label>遅れ</label><input type="number" id="iFDelay" min="0" max="${FORM_DELAY_MAX / 1000}" step="0.05" value="${formDelayOf(it) / 1000}" ${jDelay ? 'disabled' : ''} title="形態を切り替えた時、このパーツが動き出すまでの秒（0〜${FORM_DELAY_MAX / 1000}）"><span class="hint" style="align-self:center">秒${jDelay ? `（ジョイント ${it.jt} の遅れで決まる）` : ''}</span></div>`
      + '<div class="hint one">遅れ：形態を切り替えた時、このパーツ（中のブロックの形態も）がこの秒数だけ待ってから動く。パーツごとに変えると、順に変形して見える。行きも帰りも同じ遅れ</div>'
    : '';
  // ゲームで形態 2 になる時の、置いたパーツだけの決まり（issue 1377）：形態が 2 つからの時に出す。いくつも選んでいる時は、選んだ全部にまとめて
  const whenTo = pickedList(), whenBox = n > 1 ? ownWhenHtml('iFWhen', whenTo, it, '機体') : '';
  // 形態 1 も「出さない」「炎を出さない」だけは選べる（issue 1544、v2-forms.js「形態 1 の決まり」）。ずらす・回すは形態 2 から
  const hideRows = `<label class="chk"><input type="checkbox" id="iFHide" ${fv.hide ? 'checked' : ''}>形態 ${fN} では、このパーツを出さない</label>`
    + (isJet(it) ? `<label class="chk" title="この噴射口（炎の点）から、形態 ${fN} では炎を出さない。「噴射口」の欄の「炎の見本を出す」で見える"><input type="checkbox" id="iFNoFlame" ${fv.noFlame ? 'checked' : ''}>形態 ${fN} では、炎を出さない</label>` : '');
  box.innerHTML = `<div class="bar"><b style="font-size:12px;align-self:center">形態</b>${seg}</div>` + delay + whenBox + (fN === 1
    ? hideRows + '<div class="hint">形態 1 はいつもの置き方（ゲーム用に書き出す形）。形態 1 では出さない物は、ゲームでは形態 2 になる時に出てくる。形態 2 からを選ぶと、その形態でのこのパーツ全体の見た目（出す・消す、ずらす、回す）を決められる。ブロックごとに変えるのは、パーツエディタの「形態」</div>'
    : hideRows
      + (it.ride
        ? `<div class="hint one">形態 ${fN} のずらす・回すは、付けたブロックの動きで決まります（「噴射口」の欄の「付けるブロック」）</div>`
        : jointKid
        ? `<div class="hint one">形態 ${fN} のずらす・回すは、ジョイント ${it.jt} で決まります（下の「ジョイント」の欄）</div>`
        : `<div class="row one"><label>ずらす</label>${[0, 1, 2].map(a => `<input type="number" step="0.01" data-ifp="${a}" value="${p[a]}">`).join('')}</div>`
          + `<div class="row one"><label>回す</label>${[0, 1, 2].map(a => `<input type="number" step="5" data-ifr="${a}" value="${r[a]}">`).join('')}</div>`
          + '<div class="hint one">ずらす：左右・上下・前後（位置の欄と同じ向き）。回す：度、パーツの原点（つまみの出る所）で、パーツの向きの x・y・z の軸の回り。「反対側にも」で写すと左右を返す。つまみと位置・回転・拡大の欄は、形態 1 の置き方を動かす</div>'
          + `<div class="bar"><button class="small" id="bIFReset">形態 ${fN} を形態 1 と同じに戻す</button></div>`));
  for (const b of box.querySelectorAll('[data-iform]')) b.onclick = () => switchForm(+b.dataset.iform);
  if ($('#bIFormAdd')) $('#bIFormAdd').onclick = addForm;
  for (const r of box.querySelectorAll('.one')) r.hidden = picked.length > 1;   // （2 つ以上を選んでいる時は、上の「位置」「回転」でまとめて：issue 1190）
  if ($('#iFDelay')) $('#iFDelay').onchange = e => {
    const ms = formDelayOf({ formDelay: (+e.target.value || 0) * 1000 });
    if (ms) it.formDelay = ms; else delete it.formDelay;
    e.target.value = ms / 1000; save();
  };
  wireOwnWhen(box, 'iFWhen', list => {
    const xs = whenTo.map(i => items[i]).filter(Boolean);
    setOwnWhen(xs, list); save(); fillFormWhen(formCount()); if (formTry) showFormNow();
    note(list ? `${xs.length > 1 ? `選んだ ${xs.length} 個` : 'このパーツ'}だけの、ゲームで形態 2 になる時：${list.length ? list.map(k => FORM_WHEN[k]).join('・') : 'なし（ゲームでは形態 1 のまま）'}` : `${xs.length > 1 ? `選んだ ${xs.length} 個` : 'このパーツ'}は、機体の決まりに従う`);
  });
  const set = change => { if (change) setForm(it, fN, change); else if (it.forms) { delete it.forms[fN]; if (!Object.keys(it.forms).length) delete it.forms; } showFormNow(); };
  const vec = k => [0, 1, 2].map(a => +box.querySelector(`[data-${k}="${a}"]`).value || 0);
  $('#iFHide').onchange = e => { set({ hide: e.target.checked || null }); save(); renderForms(); };
  if ($('#iFNoFlame')) $('#iFNoFlame').onchange = e => {
    set({ noFlame: e.target.checked || null }); save(); renderForms();
    if (!$('#jetFlameOn').checked) { $('#jetFlameOn').checked = true; note('炎の見本を出しました（「噴射口」の欄の「炎の見本を出す」）'); }
  };
  if (fN === 1) return;
  for (const el of box.querySelectorAll('[data-ifp],[data-ifr]')) { el.oninput = () => set({ p: vec('ifp'), r: vec('ifr') }); el.onchange = () => save(); }
  if ($('#bIFReset')) $('#bIFReset').onclick = () => { set(null); save(); renderForms(); };
}
// ---- 武器の口の試し撃ち（issue #144）：「武器の口」を選んだブロックの真ん中から、機体の前（+Z）へ短いビームを見せる。見た目だけ ----
const shotGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 10).rotateX(Math.PI / 2).translate(0, 0, 0.5);
let shots = [];
/** 1 本の試し撃ちのビーム：p から向き dir（無ければ機体の前 +Z）へ、時刻 t0 に */
function addShot(p, t0, dir = null) {
  const m = new THREE.Mesh(shotGeo, new THREE.MeshBasicMaterial({ color: 0x8cecff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  if (dir) m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  m.position.copy(p); m.scale.set(1, 1, 1e-3); m.renderOrder = 12; m.visible = false; scene.add(m);
  shots.push({ m, t0 });
}
/** 撃つ順の並び [{ pos, dir?, n? }] から 1 発ずつ、2 周（同じ番号 n は同時。issue 2304） */
function fireInTurn(list) {
  const t0 = performance.now(), turns = [...new Set(list.map((s, i) => s.n ?? `i${i}`))];
  for (let k = 0; k < 2; k++) list.forEach((s, i) => addShot(s.pos, t0 + (k * turns.length + turns.indexOf(s.n ?? `i${i}`)) * 260, s.dir));
  note(`${turns.length} か所の銃口から、番号の順に撃ちました（見た目だけ。ゲームでは 1 発ごとに次の銃口から出る）`);
}
function testFire(only) {
  const at = [];
  for (const t of formRoots()) t.traverse(o => {
    if (!o.isMesh || !o.userData.pc?.mouth || (only && o.userData.pc !== only) || o.scale.x < 0.01) return;
    o.updateWorldMatrix(true, false);
    // （カタログ型のパーツは、ミラー・繰り返しの写しが 1 つのメッシュ：写しごとに）
    for (const g of o.userData.inst == null && !o.userData.meshPart ? instGeosOf(o.userData.def, o.userData.pc) : [o.geometry]) {
      if (!g.boundingBox) g.computeBoundingBox();
      at.push({ pos: g.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(o.matrixWorld), n: o.userData.pc.mouthN ?? null });
    }
  });
  if (!at.length) { note(only ? '先にこのブロックの「武器の口」を選んでください' : '「武器の口」を選んだブロックがありません（パーツエディタでブロックを選び、右の「ゲーム用」の「武器の口」で選ぶ）', true); return; }
  // （「撃つ順番」の番号のある口があれば、番号の順に 1 つずつ。番号の無い口は最後）
  if (!only && at.some(s => s.n != null)) { fireInTurn(at.map(s => ({ pos: s.pos, n: s.n ?? 100 })).sort((a, b) => a.n - b.n)); return; }
  const t0 = performance.now();
  for (const s of at) for (let k = 0; k < 3; k++) addShot(s.pos, t0 + k * 260);
  note(`${at.length} か所の武器の口から撃ちました（見た目だけ。ゲームでは、その種類の武器を撃つとここから出る）`);
}
function shotTick(now) {
  shots = shots.filter(({ m, t0 }) => {
    const t = (now - t0) / 420;
    if (t >= 1) { scene.remove(m); m.material.dispose(); return false; }
    m.visible = t >= 0;
    if (t >= 0) { m.scale.z = 1.8 * Math.min(1, t * 3); m.material.opacity = 0.95 * (1 - t); }
    return true;
  });
}
// ---- 炎の見本（issue #812、テスター ポッチャさん「噴射口のエフェクトも形態ごとにONOFFさせてほしい」）：「噴射口」の欄の「炎の見本を出す」で、
// 置いた噴射口・炎の点（jetshield.js の jet・jetpoint）の口から、噴く向き（−z）へ炎の形を出す。エディタの中だけ（書き出さない・小さな絵に写さない）。
// 置いたパーツの組の子なので、形態のずれ（ずらす・回す・出さない）と一緒に動き、形態ごとの「炎を出さない」（item.forms[n].noFlame、
// v2-forms.js itemFlame）で、形態を移る間に縮んで消える・伸びて出る。名前に「噴射口」の付いた部品からの炎は形が分かりにくいので出さない
// （「部品の噴射口も動かせるようにする」で炎の点にすれば出る）[独自]。形・色はゲームの炎に寄せた目安 [独自]
const FLAME_LEN = 0.5;   // 炎の長さ（拡大 1 のとき。口の半径 JET_R の約 8 倍）[独自]
const flameGeos = [[JET_R * 0.95, FLAME_LEN], [JET_R * 0.55, FLAME_LEN * 0.6]].map(([r, h]) => new THREE.ConeGeometry(r, h, 14, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -h / 2));
const flameMats = [0xff8a3d, 0xfff1c4].map(c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
let flamesHidden = false;   // （小さな絵を撮る間）
function flameOf(g) {
  if (g.userData.flame) return g.userData.flame;
  const f = new THREE.Group(); f.name = '炎の見本';
  for (let k = 0; k < 2; k++) { const m = new THREE.Mesh(flameGeos[k], flameMats[k]); m.renderOrder = 11; m.raycast = () => {}; f.add(m); }
  g.add(f); g.userData.flame = f;
  return f;
}
function flameTick(now) {
  const on = !flamesHidden && !!$('#jetFlameOn')?.checked;
  groups.forEach((g, i) => {
    if (!g) return;
    const it = items[i], k = on && isJet(it) ? itemFlame(it, viewOf(it)) : 0;   // （遅れのある噴射口は、その遅れの後で炎も移る：issue #813）
    if (!k && !g.userData.flame) return;
    const f = flameOf(g);
    f.visible = k > 0.01;
    if (f.visible) f.scale.set(k, k, k * (1 + 0.06 * Math.sin(now / 45 + i * 1.7)));   // （少し揺らす）
  });
}
/** パーツを直している間は、組み替えの操作を止める */
const busy = () => { if (!PE.active()) return false; note('パーツエディタを開いている間は、組み替えできません（「完了して機体へ戻る」か「やめる」で終わってから）', true); return true; };
/** パーツエディタで直している途中の控え（v2-work.js、issue 2122）。ゲームのスキンにする見えない窓（?skin）では残さない */
const work = SKIN_MODEL ? null : workKeep(SAVE_KEY);
const PE = initPartEdit({
  work,
  scene, camera, orbit, gizmo, canvas, byId, items: () => items, groups: () => groups, note, save: () => save(),
  rebuild: () => rebuild(), restPose: () => setPose([]),
  /** 形態（v2-forms.js）：今の形態・数・切り替える・足す・ブロックの見た目を変えた後にかけ直す。武器の口の試し撃ち */
  form: () => formNow, forms: () => formCount(), setForm: n => switchForm(n), addForm: () => addForm(), showForms: () => { renderForms(); showFormNow(); }, testFire: pc => testFire(pc), repaint: () => applyPaint(), refreshCatalog: () => renderCatalog(),
  colorOf: (pc, def) => (def?.free && !pc.role ? pc.color ?? '#c3c9d2' : colorOf(pc, def?.cat ?? '', paint)),   // （自由なパーツでも役を書いたブロックは塗りの色。issue 1021）
  /** パーツ def のブロックの形が変わった：置いてあるメッシュを新しい形に付け替える */
  regeo: def => {
    let redo = false; const n = new Map(), inks = [];   // n：ブロック → 出ている形の数
    for (const g of groups) for (const t of [g, ...g.userData.extra.values()]) t.traverse(o => { if (o.isMesh && o.userData.meshPart) { if (o.userData.def === def) { applyTf(o, o.userData.pc); keepBase(o); } return; } if (o.isMesh && o.userData.def === def) { const q = o.userData.pc; n.set(q, (n.get(q) ?? 0) + 1); const ng = def.free || o.userData.inst != null ? instGeosOf(def, o.userData.pc)[o.userData.inst] : geoOf(def, o.userData.pc); if (!ng) redo = true; else if (o.geometry !== ng) { o.geometry = ng; if (!o.userData.pc.blockout) inks.push(o); } } });
    for (const o of inks) syncInk(o);
    // 写しの数が変わった（ミラー・繰り返し）ら、置いたパーツを作り直す。写しを 1 つずつの形で持つブロック（自由な部品・形態のあるブロック）ごとに数える
    // （前は自由な部品の合計だけを見ていて、形態のあるブロックは、ミラーを付けても次に作り直すまで写しが出なかった。下書きがあると合計が偶然合うこともあった
    //  [依頼主 2027-01-01「ミラーのチェックボックスを押下した直後反映されない事がある」]）
    const put = items.filter(it => it.part === def.id).length;
    if (!redo) redo = def.pieces.some(pc => (def.free ? !isSub(pc) && pc.kind !== 'mesh' : pc.forms && drawn(pc)) && (n.get(pc) ?? 0) !== instGeosOf(def, pc).length * put);
    if (redo) rebuild(); else showFormNow();
    disposeStale();
  },
  /** 画面をパーツ用に切り替える・戻す（左右の欄と上の並びが入れ替わり、仮の形は隠す） */
  setMode: on => { document.body.classList.toggle('pe', on); document.querySelector('aside.right').scrollTop = 0; for (const m of ghostAll) m.visible = !on && $('#ghost').checked; if (!on) { updateGhostChest(); $('#bUndo').disabled = $('#bRedo').disabled = false; } },
  setFocus: f => { focus = f; },
  /** 取り込んだ形：関節と切り分けの画面を開く／ブロックの部品に変える（変えたブロックの並びを返す） */
  openJoints: pc => { if (!MESHES.has(pc.mesh)) { note('形を読み込み中です。少し待ってから、もう一度押してください', true); ensureMeshes([pc.mesh]); return; } openJoints(pc); },
  toBlocks: async pc => { if (!MESHES.has(pc.mesh)) { note('形を読み込み中です', true); return null; } const made = await meshToBlocks(pc); return made ? made.map(blockOf) : null; },
  meshInfo: pc => { const e = MESHES.get(pc.mesh); return e ? { tris: e.geo.index.count / 3, cut: !!pc.joints, tex: !!e.tex } : null; },
  undoButtons: (u, r) => { $('#bUndo').disabled = !u; $('#bRedo').disabled = !r; },
  makeUserCopy,
  /** パーツの部位を変える・ブロックを分ける（issue #870）：部位の選択肢と、変える処理（recatPart） */
  catOptions: sel => '<option value="">部位を選ぶ…</option>' + catOptions(sel), recat: (def, tplId, pick) => recatPart(def, tplId, pick),
  swapPart: (from, to) => { for (const it of items) if (it.part === from) it.part = to; },
  placeDef: def => placeNew(def),
  saveUserPart: def => { userParts[def.id] = def; persistUser(); },
  dropTmp: () => dropTmp(),
  removeUserPart: (id, dropItems) => { if (dropItems) { items = items.filter(it => it.part !== id); selected = -1; } unregisterUser(id); delete userParts[id]; persistUser(); },
});
$('#bEditPart').onclick = () => { if (selected >= 0 && !PE.active()) { const i = selected; picked = [i]; gizmo.detach(); PE.start(i); } };
/** 自分のパーツをカタログから消す（確かめてから）。機体に置いてあるものも外れる。保存した機体は、自分の中にそのパーツの写しを持っているので、開けばまた使える */
function dropUserPart(def) {
  if (busy()) return;
  const n = items.filter(it => it.part === def.id).length;
  if (!confirm(`自分のパーツ「${ownName(def.name)}」をカタログから消します。${n ? `\n今の機体に置いてある ${n} 個も外れます。` : '\n今の機体には置いていません。'}`)) return;
  items = items.filter(it => it.part !== def.id); selected = -1; unregisterUser(def.id); delete userParts[def.id]; persistUser(); renderCatalog(); showTab(tab); rebuild(); save();
  note(`「${ownName(def.name)}」をカタログから消しました`);
}
/** 自分のパーツを複製する（issue 1260）：写しを、カタログの同じ部位の新しい自分のパーツ（★）にする。元のパーツ・機体は変えない。
 *  名前は「元の名前（写し）」、もうあれば「（写し 2）」…（makeUserCopy の「（改）」のままだと、（改）の物を写すと同じ名前が並ぶ） */
function dupUserPart(def) {
  if (busy() || !def?.user) return;
  const c = makeUserCopy(def);
  const head = def.name, names = new Set(Object.values(byId).map(d => d?.name));
  c.name = `${head}（写し）`;
  for (let n = 2; names.has(c.name); n++) c.name = `${head}（写し ${n}）`;
  keepUser(c);
  note(`「${pn(def)}」の写し「${ownName(c.name)}」を、カタログの「${c.cat}」に ★ 付きで作りました。元のパーツと機体は変えていません（写しの「直す」でパーツエディタ）`);
}
$('#bDropPart').onclick = () => {
  if (selected < 0 || PE.active()) return;
  const def = byId[items[selected].part];
  if (!def?.user) { note('カタログのパーツは消せません（消せるのは ★ の付いた自分のパーツ）', true); return; }
  dropUserPart(def);
};
/** 新しいパーツを作る：選んだ部位の最初のパーツをひな形（付く骨・置き場所）にする */
function fillNewPartSel() {
  // 最初は何も選ばれていない（選ぶまで「新しいパーツを作る」は押せない）。こちらで勝手に部位を決めない：前は最初から「頭蓋」が選ばれていた
  $('#newPartSel').innerHTML = '<option value="">作る部位を選ぶ…</option>' + catOptions();
}
/** 部位の選択肢（部分ごとの組）。値はその部位のひな形のパーツの id。sel：選んでおく id */
function catOptions(sel = '') {
  return [['頭', HEAD], ['上半身', UPPER], ['背中', BACK], ['腕', ARM], ['下半身', LOWER], ['脚', LEG]].map(([title, list]) =>
    `<optgroup label="${title}">${[...new Set(list.map(d => d.cat))].map(cat => { const id = tplOf(list, cat, true).id; return `<option value="${id}" ${id === sel ? 'selected' : ''}>${cat}</option>`; }).join('')}</optgroup>`).join('');
}
/**
 * パーツ def の部位を変える・ブロックを分ける（issue #870。パーツエディタの「パーツの部位」）。tplId：変える先の部位のひな形（catOptions の値）。
 * pick：分けるブロックの番号（null は全部＝部位を変える）。変える先の部位の新しい自分のパーツを作って返す。
 * ・ブロックの付く骨・回転の中心・蝶番は、ひな形の最初のブロックのもの（新しく作るパーツと同じ：v2-partedit.js carry）。部位の骨に付くように
 * ・機体に置いてある所（def を使う置いたパーツごと）は、立った姿勢・形態 1 の世界の位置・向き・大きさのまま、新しい部位の骨の入れ物へ入れ直す
 *   （部位を変える：置いたパーツをそのまま付け替える。分ける：同じ所に新しいパーツを足し、元のパーツからはそのブロックを外す）
 * ・元のパーツはカタログから消さない。ほかに保存した機体は、自分の中にパーツの写しを持つので変わらない（registerUnit）
 */
function recatPart(def, tplId, pick = null) {
  const tpl = byId[tplId];
  if (!tpl || !def || def.free || def.deco) return null;
  const whole = !pick || pick.length >= def.pieces.length, take = whole ? def.pieces.map((_, i) => i) : [...new Set(pick)].sort((a, b) => a - b);
  // 立った姿勢・形態 1 で、今の置き方（世界の行列）を覚える
  setPose([]); formNow = 1; formAnim = null; renderForms(); rebuild();
  const at = [];
  items.forEach((it, i) => { if (it.part === def.id && !it.tmp && groups[i]) { groups[i].updateWorldMatrix(true, false); at.push({ i, W: groups[i].matrixWorld.clone() }); } });
  const nd = makeUserCopy(tpl, true), ref = tpl.pieces[0];
  nd.name = whole ? def.name : `${def.name}（分けた）`;
  setOrigins(nd, structuredClone(def.by));   // （ひな形ではなく、元のパーツの出どころ）
  nd.base = def.base ?? String(def.id).replace(/^h·/, '');   // （パーツエディタの「元：」は、ひな形ではなく元のパーツ）
  // （ブロックの並びは入れ替えずに中身を替える：頭のパーツは、頭の組み立ての目次の写しも同じ並びを指している：registerUser）
  nd.pieces.length = 0;
  nd.pieces.push(...take.map(k => { const pc = structuredClone(def.pieces[k]); for (const key of ['bone', 'pivot', 'hinge']) { if (ref?.[key] !== undefined) pc[key] = structuredClone(ref[key]); else delete pc[key]; } return pc; }));
  if (!whole) for (const k of [...take].reverse()) def.pieces.splice(k, 1);
  // 置いてあった所へ：まず仮の位置（腕・脚の左右は位置の x の向きで決まる）で入れ、骨の入れ物が決まってから世界の行列を入れ物の座標に直す
  const made = [];
  for (const { i, W } of at) {
    const old = items[i], { part, mov, rot, scal, bone, tmp, tilt, name, ...rest } = old, p = new THREE.Vector3().setFromMatrixPosition(W);
    const it = { ...rest, ...(whole && name ? { name } : {}), part: nd.id, mov: [p.x, p.y, p.z], rot: [0, 0, 0], scal: [1, 1, 1] };
    if (whole) { items[i] = it; made.push({ j: i, W }); } else { items.push(it); made.push({ j: items.length - 1, W }); }
  }
  rebuild();
  for (const { j, W } of made) {
    const g = groups[j]; if (!g?.parent) continue;
    g.parent.updateWorldMatrix(true, false);
    g.parent.matrixWorld.clone().invert().multiply(W).decompose(g.position, g.quaternion, g.scale);
    readBackFromGroup(items[j], g);
  }
  selected = -1;
  userParts[nd.id] = nd; userParts[def.id] = def; persistUser();
  rebuild(); save(); renderCatalog();
  return nd;
}
/** その部位のひな形：カタログの最初のパーツ。自分のパーツ（★）しか無い部位は、own なら自分のパーツの最初、でなければ無し。
 *  前は自分のパーツしか無い部位で undefined.id になり、起動の途中で落ちて 3D が真っ暗になった（テスター 静流りおさん 2026-11-08） */
function tplOf(list, cat, own) { return list.find(d => d.cat === cat && !d.user) ?? (own ? list.find(d => d.cat === cat) : undefined); }
const newPartReady = () => { $('#bNewPart').disabled = !$('#newPartSel').value; };
$('#newPartSel').onchange = newPartReady;
$('#bNewPart').onclick = () => { if (busy()) return; const t = byId[$('#newPartSel').value]; if (!t) return; selected = -1; gizmo.detach(); $('#newPartSel').value = ''; newPartReady(); PE.startNew(t); };

// ---- 塗り：役ごとの色（パレット）とビビッド。色を変えたら、置いてあるパーツの材質だけ付け替える（形は作り直さない） ----
function applyPaint() {
  for (const g of groups) for (const t of [g, ...g.userData.extra.values()]) { const inks = []; t.traverse(o => { if (o.isMesh && o.userData.pc && !o.userData.meshPart) { o.material = formMat(o); if (o.geometry.userData.ink) inks.push(o); } }); inks.forEach(syncInk); }
  showFormNow();
}
const ROLE_KEYS = Object.keys(ROLE_LABEL);
/** 役 r の光沢・金属感（%。光沢は 1 − 粗さ、issue #2134）。決めていない役は、今まで描いてきた値 */
const finPct = (r, k) => { const v = paint.finish?.[r]?.[k] ?? finishBase(r)[k]; return Math.round((k === 'rough' ? 1 - v : v) * 100); };
/** 役 r の、今の形態の透明度（%。塗りの alpha・formAlpha は不透明度。形態 2 からは paint.formAlpha、issue #863） */
const tpOf = r => Math.round((1 - roleAlphaAt(r, paint, formNow)) * 100);
function showPaint() {
  $('#paintTeam').checked = !!paint.team;
  $('#paintAxis').value = axisGlowOf(paint) ?? AXIS_GLOW;   // （AXIS 発動中の発光の色、issue 1533）
  const el = $('#paintBox'), row = r => `<div class="pal"><input type="color" data-role="${r}" value="${paint.pal[r]}"><span>${ROLE_LABEL[r]}</span><label title="「いい感じに塗る」でこの色を変えない"><input type="checkbox" data-lock="${r}" ${paint.lock?.[r] ? 'checked' : ''}>固定</label>`
    // 透明度（issue #746）：0% は不透明、100% は見えない。その役のブロックがみな同じだけ透ける（盾・武器も、ブロックの色の役で選んだ枠の透明度になる）
    + `<div class="palA"><span title="${formNow > 1 ? `形態 ${formNow} での透明度（形態 1 と同じにすると、形態 1 の値に従う）` : '形態 1 の透明度（ほかの形態も、変えていなければこの値）'}">${formNow > 1 ? `透明度（形態 ${formNow}）` : '透明度'}</span><input type="range" min="0" max="100" step="5" data-alpha="${r}" value="${tpOf(r)}"><b>${tpOf(r)}%</b></div>`
    // 光沢・金属感（issue #2134）：動かした役だけに効く。発光の役は光沢だけ
    + `<div class="palA"><span title="高いほど、つやが出る。動かすまでは今までの質感のまま（形態で変えることはできない）">光沢</span><input type="range" min="0" max="98" step="1" data-fin="${r}" data-fk="rough" value="${finPct(r, 'rough')}"><b>${finPct(r, 'rough')}%</b></div>`
    + (GLOW_ROLES.has(r) ? '' : `<div class="palA"><span title="高いほど、金属のように見えて暗くなる。低いほど明るく見える。動かすまでは今までの質感のまま">金属感</span><input type="range" min="0" max="100" step="1" data-fin="${r}" data-fk="metal" value="${finPct(r, 'metal')}"><b>${finPct(r, 'metal')}%</b></div>`)
    + `<button class="small palF" data-finoff="${r}" ${paint.finish?.[r] ? '' : 'hidden'}>質感を元に戻す</button></div>`;
  // 光らない色・光る色に分けて並べる。追加の色・発光 2〜3 は、パーツエディタでブロックの「色の役」に選んだ所だけに付く
  el.innerHTML = '<div class="hint">光らない色</div>' + ROLE_KEYS.filter(r => !GLOW_ROLES.has(r)).map(row).join('')
    + '<div class="hint">光る色</div>' + ROLE_KEYS.filter(r => GLOW_ROLES.has(r)).map(row).join('')
    + '<div class="hint">追加の色 1〜3・発光 2〜3 は、パーツエディタでブロックの「色の役」に選ぶと使える</div>'
    + `<div class="hint">${paint.type ? `型：${paint.type}` : '塗る前の色（パーツを作ったときの色）'}</div>`
    + `<h2>ビビッド</h2>` + (paint.vivid.colors.length
      ? paint.vivid.colors.map((c, k) => `<div class="pal"><input type="color" data-vivid="${k}" value="${c}"><span>${Object.keys(paint.vivid.on).filter(cat => paint.vivid.on[cat] === k).join('・') || '差し色だけ'}</span></div>`).join('')
        + '<div class="hint">部位名のパーツは、主装甲をその色で塗る。差し色のブロックもビビッドの色になる</div>'
      : '<div class="hint">なし（上の「色 ▾」の「ビビッドを差す」で、鮮やかな色を 1〜3 色、目を引く部位に入れる）</div>');
  for (const i of el.querySelectorAll('[data-role]')) i.oninput = () => { paint.pal[i.dataset.role] = i.value; paint.type = ''; applyPaint(); save(); };
  for (const i of el.querySelectorAll('[data-alpha]')) i.oninput = () => {
    const r = i.dataset.alpha, t = +i.value;
    // 形態 2 からは、その形態だけの透明度（paint.formAlpha、issue #863）。形態 1 は今までどおり paint.alpha
    if (formNow > 1) setFormAlpha(paint, formNow, r, (100 - t) / 100);
    else { const alpha = { ...(paint.alpha ?? {}) }; if (t > 0) alpha[r] = (100 - t) / 100; else delete alpha[r]; paint.alpha = alpha; }
    i.nextElementSibling.textContent = `${t}%`; applyPaint(); save();
  };
  for (const i of el.querySelectorAll('[data-fin]')) i.oninput = () => {
    const r = i.dataset.fin, k = i.dataset.fk, v = +i.value / 100;
    setFinish(paint, r, k, k === 'rough' ? 1 - v : v);
    i.nextElementSibling.textContent = `${i.value}%`; el.querySelector(`[data-finoff="${r}"]`).hidden = false; applyPaint(); save();
  };
  for (const b of el.querySelectorAll('[data-finoff]')) b.onclick = () => { setFinish(paint, b.dataset.finoff, null, null); applyPaint(); showPaint(); save(); };
  for (const i of el.querySelectorAll('[data-lock]')) i.onchange = () => { paint.lock = { ...paint.lock, [i.dataset.lock]: i.checked }; save(); };
  for (const i of el.querySelectorAll('[data-vivid]')) i.oninput = () => { paint.vivid.colors[+i.dataset.vivid] = i.value; applyPaint(); save(); };
}
const setPaint = p => { paint = p; applyPaint(); showPaint(); save(); };
/** いま機体にある部位名（ビビッドを塗る候補） */
const catsNow = () => [...new Set(items.map(it => byId[it.part]?.cat).filter(Boolean))];
const newVivid = () => randomVivid(Math.random, catsNow(), hexToHsl(paint.pal.main));
$('#bPaint').onclick = () => setPaint(randomPalette(Math.random, paint));
$('#bVivid').onclick = () => setPaint({ ...paint, vivid: newVivid() });
$('#bVividOff').onclick = () => setPaint({ ...paint, vivid: { colors: [], on: {} } });
$('#bPaintReset').onclick = () => setPaint(DEFAULT_PAINT());
// 塗りの候補：12 通りを小さな絵で並べ、押したものを機体の塗りにする（色の組をランダムに、6 割はビビッドも）
$('#bPaintGrid').onclick = () => {
  const box = $('#paintGrid'), keep = paint, sel = selected;
  box.innerHTML = '<div class="pghead"><b>塗りの候補</b><span class="hint">押すとその塗りになる（固定した色はそのまま）</span><button id="pgMore">別の 12 通り</button><button id="pgClose">閉じる</button></div><div class="pgcells"></div>';
  const cells = box.querySelector('.pgcells');
  if (sel >= 0) gizmo.detach();
  resize();
  // 小さな絵は、機体が大きく写るよう視点を少し寄せて描く（終わったら戻す）
  const camAt = camera.position.clone(); camera.position.lerp(orbit.target, 0.14); camera.updateMatrixWorld();
  const cands = [];
  for (let i = 0; i < 12; i++) {
    const base = randomPalette(Math.random, keep), cand = { ...base, vivid: Math.random() < 0.6 ? randomVivid(Math.random, catsNow(), hexToHsl(base.pal.main)) : { colors: [], on: {} } };
    cands.push(cand);
    paint = cand; applyPaint(); renderer.render(scene, camera);
    const cv = document.createElement('canvas'), W = 300, Hh = 300, src = renderer.domElement, side = Math.min(src.width, src.height);
    cv.width = W; cv.height = Hh;
    cv.getContext('2d').drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, W, Hh);
    const b = document.createElement('button'); b.appendChild(cv);
    const t = document.createElement('span'); t.textContent = cand.type + (cand.vivid.colors.length ? ` ＋ビビッド ${cand.vivid.colors.length} 色` : ''); b.appendChild(t);
    b.onclick = () => { box.hidden = true; setPaint(cand); };
    cells.appendChild(b);
  }
  paint = keep; applyPaint(); camera.position.copy(camAt);
  if (sel >= 0 && groups[sel]) gizmo.attach(groups[sel]);
  box.hidden = false;
  box.querySelector('#pgClose').onclick = () => { box.hidden = true; };
  box.querySelector('#pgMore').onclick = () => $('#bPaintGrid').onclick();
  window.__asm.cands = cands;
};

// ---- ゲーム用に書き出す・チェックだけする：xsengine.js（骨・LOD・材質を付けた .glb を作る、つながりと関節を調べる）を使う ----
// 手持ちの武器はこの画面に無いので、陣営ごとの武器の 1 式（samples/weapons-a.json・weapons-b.json：いまの強襲の銃とバズーカ）を右手に持たせる
/** Claws (parts whose name starts with 爪): hands that hold nothing, so no sample gun or bazooka is put in them */
const clawHands = () => kept().some(it => !byId[it.part]?.deco && (byId[it.part]?.pieces ?? []).some(pc => /^爪/.test(pc.name ?? '') && !pc.blockout));
// 書き出し・チェックの道具（xsengine.js applyUnit → unitparts.js registerUnit）は、渡した機体の JSON の自分のパーツ（structuredClone の写し・形態を焼いた写し）を
// 目次（byId）に入れ替える。そのままだと、書き出し・チェックの後は画面が写しを見て、userParts（保存・次の書き出しが読む方）と別の物になり、その後に直した所が
// 保存に入らず、次の書き出し・チェックで目次が userParts の前の中身に戻って画面から消えていた（issue 2067、Wijick さん「書き出すと保存していなかった部分がロールバック」）。
// applyUnit の後は、目次を userParts の物に戻す（道具は applyUnit の中で組み立てを読み終えていて、後で目次を見ない）
function keepUserRegistry() { for (const [id, def] of Object.entries(userParts)) if (byId[id] && byId[id] !== def) { unregisterUser(id); registerUser(def); } }
const engineX = Object.create(XS, { applyUnit: { value: async (doc, opt) => { try { return await XS.applyUnit(doc, opt); } finally { keepUserRegistry(); } } } });
async function editorWorker() { await XS.ready(); return engineX; }
/** 関節のチェックの進み具合を out に出す（onStep(done, total)。チェックの間もページは動く） */
const stepNote = (out, what) => (done, total) => { out.textContent = `${what}（姿勢 ${done} / ${total}）`; };
/** 機体 id（a_raid など）で書き出す → { glb (base64), report, floating（つながっていない部品）, loose（関節で外れる・めり込む）, weapons } */
// ---- 噴射口と盾（テスター もちゅなさん 2026-11-15「スラスターの噴射口の位置を変更する方法」「噴射口を増設する方法」「盾を自作することはできる？」、
// #要望用「スラスター噴射専用のパーツの実装と、噴射する方向を矢印で表示して欲しい」; 依頼主「エディタの要望叶えてあげて」）[作り 独自] ----
// 噴射口：炎を出す専用の部品（parts/back/jetshield.js の jet）。背中のタブの「噴射口」か、「噴射口」の欄の「＋ 噴射口を足す」で置き、
// 動かす・回す（向きの矢印も一緒に回る）・拡大（炎の太さ）・複製・反対側にも・外す。腕・脚には「付ける骨」で。部品の名前に「噴射口」の
// 付いた物（ランドセルの口など）からの炎はそのまま、そこに足される。
// 炎の点（jetpoint）：「部品の噴射口も動かせるようにする」で、部品の名前による炎を 1 つずつ形の無い点に写す。点があると名前による炎は
// 出ず、炎は噴射口の部品と点からだけ出る。「炎の点を外す」で元に戻る。
// 盾：付ける骨「盾」の部品が、戦闘で左手に持つ盾の見た目になる（盾を持つ XS だけ。大きさはその XS の盾に合わせる。見た目だけ）
// 保存データ（機体の JSON の items）にそのまま残る：噴射口 { part: 'jet', mov, rot, scal, bone? }、炎の点 { part: 'jetpoint', … }、盾の部品
// { …, bone: 'shield' }。書き出し（xsengine.js）は同じ items から炎の点（jet_<n>）と盾（節 shield）を作る（tools/bodyxs.ts でも同じ）
// （関数と var：組み立ての初めの描き直し（renderList）からも呼ばれる）
function isJet(it) { return !!byId[it?.part]?.jet; }
function isJetPoint(it) { return byId[it?.part]?.jet === 'point'; }
function canShield(it) { return !!it && !isHead(it.part) && !isJet(it) && !isFx(it) && !isStow(it); }   // （頭の部品は頭の座標で持つので、盾にできない）
// 書き出しの道具（xsengine.js）は 1 つの機体しか持てない：書き出しと、部品の噴射口の数えを 1 つずつ順に
let engineQ = Promise.resolve();
const onEngine = fn => { const r = engineQ.then(fn, fn); engineQ = r.catch(() => {}); return r; };
/** ゲームの骨（書き出しの名前）→ 付ける骨（BONE_PICK） */
const pickOfBone = b => { const m = /^(arm|shoulder|elbow|forearm|leg|knee|shin|foot|wing|skirt_front|skirt_back)_([lr])$/.exec(b); return m ? { arm: 'arm', shoulder: 'shoulder', elbow: 'arm', forearm: 'fore', leg: 'leg', knee: 'leg', shin: 'shin', foot: 'foot', wing: 'torso' }[m[1]] ?? 'hips' : b === 'hips' || b === 'head' ? b : /^(track|tire)\d/.test(b) ? 'hips' : 'torso'; };
/** 部品の名前による噴射口（ランドセルの口など。噴射口の部品・炎の点は入れない）→ [{ pos, dir, r, bone }]（エディタの座標、立った姿勢） */
const partNozzles = () => onEngine(async () => {
  const X = await editorWorker();
  X.load({ parts: [], ai: '', role: 'raid' });
  await X.applyUnit(structuredClone({ ...unitDoc(), items: kept().filter(it => !isJet(it)) }));
  return X.partNozzles();
});
/** 噴射口 1 つ → 炎の点の置いたパーツ（−z が噴き出す向き。回転は Ry·Rx·Rz） */
const pointItem = z => {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), new THREE.Vector3(...z.dir).normalize()), e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
  const k = round(Math.min(4, Math.max(0.25, z.r / JET_R)), 3), b = pickOfBone(z.bone);
  return { part: 'jetpoint', mov: z.pos.map(v => round(v, 4)), rot: [round(e.x / D, 1), round(e.y / D, 1), round(e.z / D, 1)], scal: [k, k, k], ...(b !== 'torso' ? { bone: b } : {}) };
};
var partJets = null, jetTimer = 0, shieldGuide = null;   // 部品の名前による噴射口の数（数え終わるまで null）、数え直しの時計、盾の目安の枠
function jetCountSoon() {
  clearTimeout(jetTimer);
  if (!$('#jetBox')?.open || items.some(isJetPoint)) return;
  jetTimer = setTimeout(async () => { try { partJets = (await partNozzles()).length; } catch { partJets = null; } renderJetShield(); }, 700);
}
/** 噴射口の部品を 1 つ：胴の部品の後ろの面に、真ん中から少し横へ（足すたびに左右を替える）、後ろ下へ噴く向きで */
/** 噴射口を胴の後ろへ 1 つ足す。def：置く噴射口（既定は元の「噴射口」。カタログの「★ 噴射口（改）」は自分のパーツを置く：issue 1162） */
function addJet(def = byId.jet) {
  if (busy()) return;
  const box = new THREE.Box3();
  items.forEach((it, i) => { if (!isJet(it) && groups[i] && holderOf(it) === torsoJ.inner) box.expandByObject(groups[i]); });
  const n = items.filter(it => byId[it.part]?.jet === 'part').length, side = n % 2 ? -1 : 1;
  const at = box.isEmpty() ? [0, 2.25, -0.3] : [0, box.getCenter(new THREE.Vector3()).y + 0.05, box.min.z - 0.02];
  addItems([{ part: def.id, mov: [round(side * (0.1 + 0.04 * Math.floor(n / 2)), 4), round(at[1], 4), round(at[2], 4)], rot: [-45, 0, 0], scal: [1, 1, 1] }]); pickLast(1);
  note('噴射口を 1 つ足しました。オレンジの矢印が噴射の向き。つまみか「位置・回転・拡大」で動かす（回すと矢印も回る）');
}
async function addJetPoints() {
  if (busy() || items.some(isJetPoint)) return;
  note('部品の噴射口を調べています…');
  const zs = await partNozzles();
  if (!zs.length) { note('名前に「噴射口」の付いた部品がありません', true); return; }
  addItems(zs.map(pointItem)); pickLast(1);
  note(`部品の噴射口の炎 ${zs.length} 個を、動かせる炎の点にしました（点があると、部品の名前による炎は出ません）`);
}
function resetJets() {
  if (busy() || !items.some(isJetPoint)) return;
  items = items.filter(it => !isJetPoint(it)); selected = -1; picked = []; rebuild(); save();
  note('炎の点を外しました。部品の噴射口から炎が出ます');
}
// 盾の目安：ゲームの標準の盾（高さ 8 m・幅 4.6 m）を、ゲームが持たせる所（左手の外、手より少し上）に枠で出す（書き出さない）
function shieldAt() { const e = foreJ.l.at ?? ELBOW(1); return [e[0] + 0.15, e[1] - 0.12, e[2]]; }
function placeShieldBase() {
  if (busy()) return;
  addItems([{ part: 'shieldbase', mov: shieldAt().map(v => round(v, 4)), rot: [0, 0, 0], scal: [1, 1, 1], bone: 'shield' }]); pickLast(1);
  note('盾の土台を左の前腕に置きました。ほかの部品も「盾にする」で盾に足せます');
}
function setShield(on) {
  const list = pickedList().filter(i => canShield(items[i]));
  if (!list.length) { note(on ? '盾にする部品を選んでください（頭の部品と噴射口は盾にできません）' : '盾の部品を選んでください', true); return; }
  for (const i of list) { if (on) items[i].bone = 'shield'; else if (items[i].bone === 'shield') delete items[i].bone; }
  rebuild(); save();
  note(on ? `${list.length} 個の部品を盾にしました（左の前腕と一緒に動き、ゲームでは盾として持つ）` : `${list.length} 個の部品を盾から外しました`);
}
function renderJetShield() {
  const jl = $('#jetList'); if (!jl) return;
  const own = items.map((it, i) => [it, i]).filter(([it]) => isJet(it)), points = own.filter(([it]) => isJetPoint(it)).length;
  jl.innerHTML = '';
  let nj = 0, np = 0;
  own.forEach(([it, i]) => {
    const d = document.createElement('div'); d.className = picked.includes(i) ? 'sel' : '';
    const b = it.bone ? BONE_PICK.find(([x]) => x === it.bone)?.[1] ?? it.bone : '胴', side = ['arm', 'fore', 'leg', 'shin', 'foot'].includes(it.bone) ? (sideOf(it) === 'l' ? '・左' : '・右') : '';
    d.innerHTML = `<span>${isJetPoint(it) ? `炎の点 ${++np}` : `噴射口 ${++nj}`}（${b}${side}、大きさ ${round((Math.abs(it.scal[0]) + Math.abs(it.scal[1])) / 2, 2)}）</span><b class="x" title="外す">×</b>`;
    d.onclick = e => { if (e.target.classList.contains('x')) { items.splice(i, 1); selected = -1; picked = []; rebuild(); save(); return; } selectOne(i); };
    jl.appendChild(d);
  });
  jl.hidden = !own.length;
  fillJetDir();
  fillJetRide();
  $('#jetInfo').innerHTML = (nj ? `噴射口の部品 <b>${nj} 個</b>。` : '') + (points
    ? `部品の名前による炎は、<b>${points} 個</b>の炎の点に写してあります（部品からは出ません）。`
    : `名前に「噴射口」の付いた部品（ランドセルの口など）からも炎が出ます${partJets == null ? '' : `：<b>${partJets} 個</b>`}。`) + 'オレンジの矢印が噴射の向き';
  $('#bJetReset').hidden = !points; $('#bJetPoints').hidden = !!points;
  const sh = items.filter(it => it.bone === 'shield').length, sel = items[selected];
  $('#shieldInfo').innerHTML = sh ? `盾の部品：<b>${sh} 個</b>` : '盾の部品はまだありません（ゲームではいつもの盾）';
  $('#bShieldOn').disabled = !canShield(sel) || sel.bone === 'shield'; $('#bShieldOff').disabled = !(sel?.bone === 'shield');
  const want = !!$('#shieldBox')?.open && $('#shieldGuideOn').checked;
  if (want && !shieldGuide) { shieldGuide = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.08, 8 / UNIT_M, 4.6 / UNIT_M)), new THREE.LineBasicMaterial({ color: 0x6fb3ff, transparent: true, opacity: 0.55 })); foreJ.l.inner.add(shieldGuide); }
  if (shieldGuide) shieldGuide.visible = want;
  if (want) { const a = shieldAt(); shieldGuide.position.set(a[0] + 0.04, a[1], a[2]); }
}
// 噴射の向き（テスター もちゅなさん 2026-11-16 #要望用「スラスターの噴射方向を細かく設定できるようにしてほしい」）：選んでいる噴射口・炎の点の
// 向きを、左右・上下の 2 つの角度（1° きざみ）で入れる・矢印をドラッグして回す。向きは置いたパーツの回転（rot）そのもので、保存データに残り、
// 書き出し・ゲームの炎も同じ向き。角度は付ける骨の、立った姿勢の向きで：左右 0° が真後ろ、+ が機体の左（+x）へ、上下 0° が水平、− が下へ。
// 回転は [上下, −左右, 0]（Ry·Rx の順に −z を回すと、噴く向き (−cos 上下·sin(−左右)…) になる）。ひねり（z の回転）は向きを変えないので 0 にする [独自]
/** 置いたパーツの回転 → 噴く向きの [左右, 上下]（度） */
function jetAngles(it) {
  const d = new THREE.Vector3(0, 0, -1).applyMatrix4(rotMatrix(it.rot ?? [0, 0, 0]));
  return [Math.round(Math.atan2(d.x, -d.z) / D), Math.round(Math.asin(Math.max(-1, Math.min(1, d.y))) / D)];
}
function setJetAngles(i, yaw, pitch) {
  const it = items[i];
  yaw = ((Math.round(yaw) + 540) % 360) - 180; pitch = Math.max(-90, Math.min(90, Math.round(pitch)));
  it.rot = [pitch, yaw ? -yaw : 0, 0];
  if (groups[i]) applyToGroup(it, groups[i]);
  applyPose();
}
function fillJetDir() {
  const box = $('#jetDir'); if (!box) return;
  const it = items[selected], on = selected >= 0 && isJet(it) && picked.length <= 1;
  box.hidden = !on;
  if (!on) return;
  const [y, p] = jetAngles(it);
  if (document.activeElement !== $('#jetYaw')) $('#jetYaw').value = y;
  if (document.activeElement !== $('#jetPitch')) $('#jetPitch').value = p;
}
// 付けるブロック（issue 2119）：選んでいる噴射口を、パーツエディタのジョイントでつないだブロックに付ける欄
function fillJetRide() {
  const box = $('#jetRide'); if (!box) return;
  const it = items[selected], on = selected >= 0 && isJet(it) && picked.length <= 1;
  box.hidden = !on; if (!on) return;
  const sel = $('#jetRideTo'), list = rideChoices(selected), host = rideHost(items, it);
  const now = list.findIndex(c => items[c.host] === host && c.jt === it.ride?.jt && c.flip === (it.ride?.flip ?? ''));
  const side = { x: '・左右の写し', z: '・前後の写し', xz: '・左右前後の写し' };
  sel.replaceChildren(new Option('付けない（付ける骨とだけ動く）', ''), ...list.map((c, k) => {
    const h = items[c.host], what = `${c.name ? ownName(c.name) : 'ブロック'}`;
    return new Option(`${c.host + 1}. ${h.name || byId[h.part]?.user ? ownName(labelOf(h)) : labelOf(h)}：${what}${c.more ? `（ほか ${c.more} 個）` : ''}${side[c.flip] ?? ''}・${c.jt}`, String(k));
  }));
  sel.value = now < 0 ? '' : String(now); sel.disabled = !list.length;
  sel.onchange = () => setRide(selected, list[+sel.value] && sel.value !== '' ? list[+sel.value] : null);
  $('#jetRideNone').hidden = !!list.length;
}
for (const id of ['jetYaw', 'jetPitch']) $('#' + id).oninput = () => {
  if (selected < 0 || !isJet(items[selected])) return;
  const y = parseFloat($('#jetYaw').value), p = parseFloat($('#jetPitch').value);
  if (!Number.isFinite(y) || !Number.isFinite(p)) return;
  setJetAngles(selected, y, p); fillFields(); save();
};
// 矢印をドラッグ：選んでいる噴射口（か炎の点）を押してドラッグすると、口を中心に、押している所の方へ向く（口のまわりの球に画面の線が
// 当たる所。当たらなければ線のいちばん近い所）。掴むのは矢印（口はつまみと重なる）。押すだけ（動かさない）なら今までどおり選ぶ
let jetDrag = null;
canvas.addEventListener('pointerdown', e => {
  if (PE.active() || gizmo.dragging || e.button !== 0 || selected < 0 || !(isJet(items[selected]) || isFx(items[selected])) || !groups[selected]) return;
  const r = canvas.getBoundingClientRect();
  aim(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1));
  // (掴むのは矢印：口はつまみの真ん中と重なるので、つまみに譲る)
  if (!ray.intersectObject(groups[selected], true).some(h => /^向きの矢印/.test(h.object.userData.pc?.name ?? ''))) return;
  jetDrag = { i: selected, id: e.pointerId };
  e.stopImmediatePropagation();   // （視点は回さない）
  canvas.setPointerCapture(e.pointerId);
}, true);
canvas.addEventListener('pointermove', e => {
  if (!jetDrag || e.pointerId !== jetDrag.id) return;
  const g = groups[jetDrag.i], r = canvas.getBoundingClientRect();
  aim(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1));
  g.updateWorldMatrix(true, false);
  const o = new THREE.Vector3().setFromMatrixPosition(g.matrixWorld), R = 0.29 * Math.max(0.3, Math.abs(g.getWorldScale(new THREE.Vector3()).y));
  const hit = ray.ray.intersectSphere(new THREE.Sphere(o, R), new THREE.Vector3()) ?? ray.ray.closestPointToPoint(o, new THREE.Vector3());
  const d = hit.sub(o);
  if (d.lengthSq() < 1e-8) return;
  d.normalize().applyQuaternion(g.parent.getWorldQuaternion(new THREE.Quaternion()).invert());   // （付ける骨の向きで）
  setJetAngles(jetDrag.i, Math.atan2(d.x, -d.z) / D, Math.asin(Math.max(-1, Math.min(1, d.y))) / D);
  fillFields();
}, true);
const endJetDrag = e => { if (!jetDrag || e.pointerId !== jetDrag.id) return; jetDrag = null; save(); renderJetShield(); renderFx(); };
canvas.addEventListener('pointerup', endJetDrag, true);
canvas.addEventListener('pointercancel', endJetDrag, true);
$('#bJetAdd').onclick = () => addJet();
$('#bJetReset').onclick = resetJets;
$('#bJetPoints').onclick = addJetPoints;
$('#jetBox').ontoggle = () => { jetCountSoon(); renderJetShield(); };
$('#bShieldBase').onclick = placeShieldBase;
$('#bShieldOn').onclick = () => setShield(true);
$('#bShieldOff').onclick = () => setShield(false);
$('#shieldBox').ontoggle = renderJetShield;
$('#shieldGuideOn').onchange = renderJetShield;

// 煙・火花の点（parts/back/jetshield.js の fxpoint。issue 1024、モデレーター なおぴおさん 2026-11-20 #要望用「煙や火花のエフェクトを発生させる
// アイテムを追加してほしい」「それらを作動させる条件付け(移動中、ブースト中、特定の形態中など)を出来るようにしてほしい」）：形の無い点。
// 置いたパーツの item.fx = { k: 種類, w: 出す時, n: 量, s: 大きさ }（jetshield.js fxOf）。向きは噴射口と同じく回転（rot）で、角度の欄と矢印のドラッグ。
// 書き出しは骨 fx_<n>（xsengine.js）、ゲームは自分のスキンだけで出す（client/src/models.ts fxPts、world.ts）
function isFx(it) { return !!byId[it?.part]?.fx; }
// 武器を掛ける点（parts/back/jetshield.js の stowgun・stowmelee。issue 1318、テスター ポッチャさん「武器を懸架する（背負う・腰に付ける）場所を
// 決められるように」）：形の無い点。原点が武器の真ん中、−z が武器の先、+y が武器の上。向きは回転（rot）で、ほかの部品と同じに動かす。
// 書き出しは骨 stow_gun / stow_melee（xsengine.js。銃の所はすべて stow_gun・stow_gun_2…、格闘の武器の所は最初の 1 つ、issue 1545）、ゲームは手にしていない
// 武器をそこに掛ける（client/src/models.ts setupStow・setStowed）
function isStow(it) { return !!byId[it?.part]?.stow; }
// 置く所の既定 [独自]：銃は胴の後ろの真ん中に銃口を下へ・上を背中の外へ（rot [-90, 0, 0]）、格闘の武器は左の腰の外に刃の先を下へ・上を外（+x、
// 機体の左）へ（rot [-90, -90, 0]、付ける骨は腰）
function addStow(k) {
  if (busy()) return;
  if (k === 'gun' && items.filter(it => it.part === 'stowgun').length >= STOW_GUN_MAX) { note(`銃を掛ける所は ${STOW_GUN_MAX} つまでです`, true); renderStow(); return; }
  // (格闘の武器は腰と太ももの部品（スカート）の外へ：腰の部品だけだとスカートの中に隠れた)
  const box = new THREE.Box3(), hold = k === 'gun' ? [torsoJ.inner] : [root, legJ.l.inner, legJ.r.inner];
  const wide = new THREE.Box3();
  items.forEach((it, i) => {
    if (isJet(it) || isFx(it) || isStow(it) || !groups[i] || !hold.includes(holderOf(it))) return;
    wide.expandByObject(groups[i]);
    if (holderOf(it) === hold[0]) box.expandByObject(groups[i]);   // (高さ・前後は胴か腰の部品から)
  });
  if (k === 'melee' && !wide.isEmpty()) box.max.x = Math.max(box.isEmpty() ? -Infinity : box.max.x, wide.max.x);
  const c = box.isEmpty() ? null : box.getCenter(new THREE.Vector3());
  const it = k === 'gun'
    ? { part: 'stowgun', mov: [0, round(c ? c.y : 2.25, 4), round(box.isEmpty() ? -0.3 : box.min.z - 0.08, 4)], rot: [-90, 0, 0], scal: [1, 1, 1] }
    : { part: 'stowmelee', bone: 'hips', mov: [round(box.isEmpty() ? S.hip.x + 0.12 : box.max.x + 0.05, 4), round(c ? c.y : S.hip.y, 4), round(c ? c.z : 0, 4)], rot: [-90, -90, 0], scal: [1, 1, 1] };
  addItems([it]); pickLast(1);
  note(`${STOW_KINDS[k]}を掛ける所を 1 つ足しました。点が武器の真ん中、矢印が武器の先。つまみか「位置・回転」で動かす`);
}
// 銃を掛ける所（issue 1545）：いくつも置け、すべて使う。一覧の順＝ゲームで先に使う順（行の ↑ ↓ で並べ替え）。所ごとに掛けてよい系統
// （item.stowKinds、何も選んでいない＝どれでも）。格闘の武器を掛ける所は今のまま最初の 1 つだけ使う
const stowFamText = it => { const k = stowKindsOf(it); return k.length ? k.map(x => STOW_FAMILY.find(([c]) => c === x)[1]).join('・') : 'どれでも'; };
function moveStow(i, d) {
  // （銃の所の並びの中で、1 つ前・後の銃の所と items の中の場所を入れ替える。選んでいる物はそのまま選ぶ）
  const own = items.map((it, j) => [it, j]).filter(([it]) => it.part === 'stowgun').map(([, j]) => j), at = own.indexOf(i), j = own[at + d];
  if (at < 0 || j === undefined || busy()) return;
  [items[i], items[j]] = [items[j], items[i]];
  picked = picked.map(x => x === i ? j : x === j ? i : x); selected = selected === i ? j : selected === j ? i : selected;
  rebuild(); save();
}
function renderStow() {
  const fl = $('#stowList'); if (!fl) return;
  const own = items.map((it, i) => [it, i]).filter(([it]) => isStow(it));
  let melee1 = false, gunN = 0;
  fl.innerHTML = '';
  own.forEach(([it, i]) => {
    const k = byId[it.part].stow, used = k === 'gun' || !melee1; if (k === 'melee') melee1 = true;
    const d = document.createElement('div'); d.className = picked.includes(i) ? 'sel' : '';
    const b = it.bone ? BONE_PICK.find(([x]) => x === it.bone)?.[1] ?? it.bone : '胴', side = ['arm', 'fore', 'leg', 'shin', 'foot'].includes(it.bone) ? (sideOf(it) === 'l' ? '・左' : '・右') : '';
    const n = k === 'gun' ? ++gunN : 0;
    d.innerHTML = k === 'gun'
      ? `<span>${STOW_KINDS[k]}を掛ける所 ${n}（${b}${side}、${stowFamText(it)}）</span><b class="up" title="上へ（ゲームで先に使う）">↑</b><b class="dn" title="下へ">↓</b><b class="x" title="外す">×</b>`
      : `<span>${STOW_KINDS[k]}を掛ける所（${b}${side}）${used ? '' : '（使わない：同じ物が先にある）'}</span><b class="x" title="外す">×</b>`;
    d.onclick = e => {
      if (e.target.classList.contains('x')) { items.splice(i, 1); selected = -1; picked = []; rebuild(); save(); return; }
      if (e.target.classList.contains('up') || e.target.classList.contains('dn')) { moveStow(i, e.target.classList.contains('up') ? -1 : 1); return; }
      selectOne(i);
    };
    fl.appendChild(d);
  });
  fl.hidden = !own.length;
  $('#stowInfo').innerHTML = own.length ? `銃：<b>${gunN ? `${gunN} か所` : 'なし'}</b>${gunN >= STOW_GUN_MAX ? `（${STOW_GUN_MAX} か所まで）` : ''}・格闘の武器：<b>${melee1 ? 'あり' : 'なし'}</b>` : 'まだありません。下のボタンで、手にしていない武器を掛ける所を置く';
  $('#bStowGun').disabled = gunN >= STOW_GUN_MAX;
  $('#bStowGun').title = gunN >= STOW_GUN_MAX ? `銃を掛ける所は ${STOW_GUN_MAX} つまで` : '手にしていない銃をここに掛ける。胴の後ろに置く（銃口が下）';
  // 選んでいる銃の所の系統（いくつも選んでいる時はまとめて掛かる。表示は最初の物）
  const guns = picked.filter(i => items[i]?.part === 'stowgun'), box = $('#stowSel');
  box.hidden = !guns.length;
  if (!guns.length) return;
  const wb = $('#stowKinds');
  if (!wb.children.length) wb.innerHTML = STOW_FAMILY.map(([v, t]) => `<label class="chk" style="display:inline-flex;margin-right:6px"><input type="checkbox" data-k="${v}">${t}</label>`).join('');
  const now = stowKindsOf(items[guns[0]]);
  for (const c of wb.querySelectorAll('input')) c.checked = now.includes(c.dataset.k);
  $('#stowSelInfo').textContent = guns.length > 1 ? `選んでいる銃の所 ${guns.length} つにまとめて掛かる。` : '';
}
$('#stowKinds').onchange = () => {
  const k = [...$('#stowKinds').querySelectorAll('input:checked')].map(c => c.dataset.k);
  for (const i of picked) if (items[i]?.part === 'stowgun') { if (k.length) items[i].stowKinds = k; else delete items[i].stowKinds; }
  save(); renderStow();
};
$('#bStowGun').onclick = () => addStow('gun');
$('#bStowMelee').onclick = () => addStow('melee');
$('#stowBox').ontoggle = renderStow;
function addFx(k) {
  if (busy()) return;
  const box = new THREE.Box3();
  items.forEach((it, i) => { if (!isJet(it) && !isFx(it) && groups[i] && holderOf(it) === torsoJ.inner) box.expandByObject(groups[i]); });
  const n = items.filter(isFx).length, side = n % 2 ? -1 : 1;
  const at = box.isEmpty() ? [0, 2.25, -0.3] : [0, box.getCenter(new THREE.Vector3()).y + 0.1, box.min.z - 0.02];
  addItems([{ part: 'fxpoint', mov: [round(side * (0.08 + 0.04 * Math.floor(n / 2)), 4), round(at[1], 4), round(at[2], 4)], rot: [-20, 0, 0], scal: [1, 1, 1], fx: fxOf({ fx: { k } }) }]); pickLast(1);
  note(`${FX_KINDS[k]}を出す点を 1 つ足しました。水色の矢印が出す向き。種類・量・大きさ・出す時は「煙・火花」の欄で`);
}
function setFx(patch) {
  const it = items[selected]; if (!isFx(it)) return;
  it.fx = fxOf({ fx: { ...fxOf(it), ...patch } }); save(); renderFx();
}
function renderFx() {
  const fl = $('#fxList'); if (!fl) return;
  const own = items.map((it, i) => [it, i]).filter(([it]) => isFx(it));
  fl.innerHTML = '';
  own.forEach(([it, i], k) => {
    const f = fxOf(it), d = document.createElement('div'); d.className = picked.includes(i) ? 'sel' : '';
    const b = it.bone ? BONE_PICK.find(([x]) => x === it.bone)?.[1] ?? it.bone : '胴', side = ['arm', 'fore', 'leg', 'shin', 'foot'].includes(it.bone) ? (sideOf(it) === 'l' ? '・左' : '・右') : '';
    d.innerHTML = `<span>${FX_KINDS[f.k]} ${k + 1}（${b}${side}、${f.w.map(w => FX_WHEN[w]).join('・')}）</span><b class="x" title="外す">×</b>`;
    d.onclick = e => { if (e.target.classList.contains('x')) { items.splice(i, 1); selected = -1; picked = []; rebuild(); save(); return; } selectOne(i); };
    fl.appendChild(d);
  });
  fl.hidden = !own.length;
  $('#fxInfo').innerHTML = own.length ? `煙・火花の点 <b>${own.length} 個</b>${own.length > 8 ? '（ゲームに書き出すのは先に置いた 8 個まで）' : ''}。水色の矢印が出す向き` : 'まだありません。下のボタンで、煙か火花を出す点を置く';
  const it = items[selected], on = selected >= 0 && isFx(it) && picked.length <= 1;
  $('#fxSel').hidden = !on;
  if (!on) return;
  const f = fxOf(it), ks = $('#fxKind');
  if (!ks.options.length) ks.innerHTML = Object.entries(FX_KINDS).map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
  ks.value = f.k;
  if (document.activeElement !== $('#fxN')) $('#fxN').value = f.n;
  if (document.activeElement !== $('#fxS')) $('#fxS').value = f.s;
  const wb = $('#fxWhen');
  if (!wb.children.length) wb.innerHTML = Object.entries(FX_WHEN).map(([v, t]) => `<label class="chk" style="display:inline-flex;margin-right:6px"><input type="checkbox" data-w="${v}">${t}</label>`).join('');
  for (const c of wb.querySelectorAll('input')) c.checked = f.w.includes(c.dataset.w);
  const [y, p] = jetAngles(it);
  if (document.activeElement !== $('#fxYaw')) $('#fxYaw').value = y;
  if (document.activeElement !== $('#fxPitch')) $('#fxPitch').value = p;
}
$('#bFxSmoke').onclick = () => addFx('smoke');
$('#bFxSpark').onclick = () => addFx('spark');
$('#fxBox').ontoggle = renderFx;
$('#fxKind').onchange = e => setFx({ k: e.target.value });
$('#fxN').onchange = e => setFx({ n: parseFloat(e.target.value) });
$('#fxS').onchange = e => setFx({ s: parseFloat(e.target.value) });
$('#fxWhen').onchange = e => {
  // （「ずっと」はほかを含むので、ずっとを入れるとほかは外れ、ほかを入れるとずっとは外れる。1 つも選ばないと、ずっと）
  const t = e.target?.dataset?.w;
  if (t && e.target.checked) for (const c of $('#fxWhen').querySelectorAll('input')) if (c !== e.target && (t === 'always' || c.dataset.w === 'always')) c.checked = false;
  const w = [...$('#fxWhen').querySelectorAll('input:checked')].map(c => c.dataset.w);
  setFx({ w: w.length ? w : ['always'] });
};
for (const id of ['fxYaw', 'fxPitch']) $('#' + id).oninput = () => {
  if (selected < 0 || !isFx(items[selected])) return;
  const y = parseFloat($('#fxYaw').value), p = parseFloat($('#fxPitch').value);
  if (!Number.isFinite(y) || !Number.isFinite(p)) return;
  setJetAngles(selected, y, p); fillFields(); save();
};

// opt.form（2〜）：その形態の形（v2-forms.js bakeForm。色は形態 1 のまま：三角形の並びを変えない）も、形態 1 と同じ骨・床・高さで書き出す（out.form）。
// ゲームで能力の間だけ姿を替える機体（client/src/models.ts axisMorph、AXIS の間のブルーフェイト1号機）の、替えた後の模型
// （base64 ⇔ バイト：書き出しの glb は base64 で返る）
const b64bytes = b64 => { const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; };
const bytesB64 = u8 => { let bin = ''; for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(bin); };
async function exportGame(id, onStep, opt = {}) { return onEngine(() => exportGameMerged(id, onStep, opt)); }
// 形態ごとの条件（v2-forms.js formWhenNOf）：条件のある形態 3・4 があれば、書き出しの間だけ、その動きを形態 2 へまとめ（mergeGameForms）、
// 形態 2 の模型に入れる（その部分の頂点に形態 n の条件の印）。書き出した後で元に戻す（保存する機体は変えない）。無ければ前と同じ書き出し
async function exportGameMerged(id, onStep, opt = {}) {
  if (opt.form !== 2 || !needsFormMerge(adj, formCount())) return exportGame0(id, onStep, opt);
  const mg = mergeGameForms(unitDoc(), formCount(), opt.formPrefer ?? null);
  try { return { ...await exportGame0(id, onStep, opt), formMerged: mg.moved, formClash: mg.clash }; } finally { mg.undo(); }
}
async function exportGame0(id, onStep, opt = {}) {
  const X = await editorWorker();
  const w = await (await fetch(`./samples/weapons-${id[0] === 'b' ? 'b' : 'a'}.json`)).json();
  const own = ownsWeapon();   // 自由な機体が自分の武器を持っている
  const held = own || clawHands() ? [] : w.parts, purges = hasPurge(unitDoc());   // （置いたパーツの item.purge と、パーツエディタのブロックの pc.purge）
  // 形態 1 の決まり（形態 1 で出さない・炎を出さない、issue 1544）：関節のチェック・骨・床・全高は今までどおり全部で測り、形態 1 の模型は
  // 決まりを焼いた形（出さない物は除かずに HIDE_S まで縮め、炎を出さない噴射口は骨の extras に off）で同じ骨・床・高さで書き出し直す。
  // 形態 2（と途中の形）も出さない物を縮めて残し、三角形の並びを形態 1 と同じにする（ゲームは頂点ごとに動かす：client/src/models.ts axisMorph）。
  // 決まりの無い機体は前と同じ
  const has1 = hasForm1(unitDoc()), hide1 = hasForm1Hide(unitDoc());
  const form1Doc = () => bakeForm(unitDoc(), 1, blockBox, { shape: true, shrinkHidden: true, stretch: partStretch });
  // パージで外れる部品・ロマン砲変形の部品（撃ち切ると外れる・出る）があれば、先にそれを除いた体の骨・床を測る
  // （外れる・出る部品は床・関節を決めない：xsengine.js buildGameModel の opt.body。アルトゴッジョの前腕のハンドミサイルユニットは足より下まで垂れる）
  let body = null;
  // （特殊システムの発動で外れる部品（issue 1546、item.sysPurge・ブロックの pc.sysPurge）も同じく外れる物なので除く）
  if (purges || kept().some(it => it.roman || it.sysPurge) || hasSysPurgeBlock(unitDoc())) {
    X.load({ parts: held, ai: '', role: id.replace(/^[ab]_/, '') });
    const bare = sysPurgedDoc(purgedDoc(unitDoc()));
    await X.applyUnit({ ...bare, items: bare.items.filter(it => !it.roman) }, { weaponHand: w.hand_r });
    body = (await X.exportNow(id, true, { height: true })).frame;
  }
  X.load({ parts: held, ai: '', role: id.replace(/^[ab]_/, '') });
  const sib = opt.shieldInBody ? { shieldInBody: true } : {};   // （盾を体の形に：unitparts.js unitParts の doc.shieldInBody）
  const applied = await X.applyUnit({ ...(opt.form > 1 ? formAtBase(unitDoc(), opt.form) : structuredClone(unitDoc())), ...sib }, { weaponHand: w.hand_r });   // （形態 n も書き出す時：v2-forms.js formAtBase）
  // 形態 2 も書き出す時は、形態 1・形態 2（・途中の形）をまとめずに書き出し、後でどの形でも同じ所の頂点だけを 1 つの対応でまとめる（issue 1360 の 2、v2-weld.js）：
  // 形ごとにまとめると、部品が動いた所でまとまる頂点が変わって頂点の数・並びがずれ、ゲームが頂点ごとに動かせなかった（window.__midFormOff = true で前のやり方）
  const joint = opt.form > 1 && !window.__midFormOff;
  // （形態の無い機体も間引く時（opt.simplify）：形態のある機体と同じ道（weldShapes）を、形態 1 を形態 2 として通す。丸い所の頂点を動かさない・部品の表を書き直す決まりも同じ
  //  [依頼主 2026-12-07「丸い部品は間引かないんじゃなくて『正しく間引け』」「全部の機体でそれをすべき」]）
  const solo = !joint && !!opt.simplify && !hasForm1(unitDoc()) && !unitDoc().items?.some?.(it => it.purge);
  // opt.noCheck：つながり・関節のチェックをしない（「チェックせずに書き出す」、issue 1427）。.glb の中身は変わらない。floating・loose・depths は null で返す
  const chk = opt.noCheck ? { floating: null, loose: null, depths: null } : await X.checkAsync(id, onStep), { frame, ...out } = await X.exportNow(id, true, { ...(opt.form > 1 ? { lodPlan: 'record' } : {}), height: !!body || opt.form > 1, body, noMerge: joint || solo, axisGlow: axisGlowOf(paint) });   // （AXIS 発動中の発光の色：模型の xs 節の extras、issue 1533）
  // パージで外れる部品（item.purge、issue #745）があれば、それを除いた姿（外れた後）も、付けた姿と同じ骨・床・高さで書き出す。
  // ゲームでは増加装甲の 2 機（shared/data.ts PLATE）だけが、付けた姿（PLATE_MODEL）と外れた姿（modelOf）の 2 つの模型を使う
  if (has1) {
    X.load({ parts: held, ai: '', role: id.replace(/^[ab]_/, '') });
    await X.applyUnit(form1Doc(), { weaponHand: w.hand_r });
    out.glb = (await X.exportNow(id, true, { frame, noMerge: joint, axisGlow: axisGlowOf(paint) })).glb;
  }
  // 間引かない面（作った人が塗った所、v2-keep.js）：形態 1 の模型の体の三角形に印 extras.xsKeep。間引く道具（下の weldShapes・tools/glbsimp.ts）はその頂点を動かさない
  const keepS = keepSpheres(items, groups, root);
  if (keepS.length) { const mk = markKeep(b64bytes(out.glb), keepS, out.report.floor); out.glb = bytesB64(mk.glb); out.keepTris = mk.tris; }
  let purged = null;
  if (purges) {
    X.load({ parts: held, ai: '', role: id.replace(/^[ab]_/, '') });
    await X.applyUnit(purgedDoc(has1 ? form1Doc() : unitDoc()), { weaponHand: w.hand_r });
    purged = (await X.exportNow(id, true, { frame, axisGlow: axisGlowOf(paint) })).glb;
  }
  let form = null, midInfo = null;
  if (opt.form > 1) {
    X.load({ parts: held, ai: '', role: id.replace(/^[ab]_/, '') });
    // （部品・ブロックごとの決まりのある機体：形態 2 で出さない物も除かずに縮めて残す。三角形の並びを形態 1 と同じにして、ゲームが頂点ごとに別の進みで動かせるように。
    // 除くと、その材質の形がまるごと半ばで差し替わり、決まりの違う部分まで形態 2 になる：issue 1377）
    // （出さない物は除かず縮めて残す：画面も縮めて消す（showForms の s）。除くと形態 1 と三角形の数が合わず、その材質の形がまるごと半ばで差し替わり、
    // 体の本体が変形の途中を見せずに人型のまま倒れた [依頼主 2026-12-05、コッフィーラの変形の動画「おかしいですよ」：拳の覆い・足の噴射口が形態 2 で出さない]。
    // 前は部品ごとの「ゲームで形態 2 になる時」のある機体だけ）
    const shrinkHidden = opt.form > 1;
    await X.applyUnit({ ...bakeForm(unitDoc(), opt.form, blockBox, { shape: true, shrinkHidden, stretch: partStretch }), headAt: headPlace(), ...sib }, { weaponHand: w.hand_r });   // （頭の置き方は形態 1 のまま：unitparts.js unitParts の doc.headAt）
    const lodPlan = out.lodPlan; delete out.lodPlan;   // （遠くの形の部品の選び方は形態 1 と同じ：xsengine.js LOD_PLAN）
    form = (await X.exportNow(id, true, { frame, lodPlan, noMerge: joint, formWhen: formWhenOf(adj), formKind: formKindOf(adj, opt.formPrefer ?? opt.form), axisGlow: axisGlowOf(paint) })).glb;   // （変形の種類：issue 1036。ゲームは 'flyUp' の時に倒さない：issue 1201）   // （ゲームで形態 2 になる時：模型の xs 節の extras）
    // ジョイントで回る機体は、途中の形も焼いて形態 2 の模型に入れる（issue 1360 の 2、v2-midform.js）：ゲームの変形も軸の点の回りを大回りに回る
    // （window.__midFormOff = true で入れない：比べる用）
    let ks = joint ? midKs(Math.max(jointTurnMax(unitDoc(), opt.form), formTurnMax(unitDoc(), opt.form))) : [];
    // （時間の流れで焼く時（opt.timeline）は、遅れのある機体は途中の形を 6 つは入れる：遅れで部品ごとに動く時がずれる）
    if (joint && opt.timeline && ks.length < 6 && formSpan() > FORM_MS + 1) ks = Array.from({ length: 6 }, (_, i) => (i + 1) / 7);   // （回る部品のある機体も：formTurnMax）
    const mids = [];
    for (const k of ks) {
      X.load({ parts: held, ai: '', role: id.replace(/^[ab]_/, '') });
      await X.applyUnit({ ...bakeForm(midDocAt(k, opt.form, !!opt.timeline), opt.form, blockBox, { shape: true, stretch: partStretch }), headAt: headPlace(), ...sib }, { weaponHand: w.hand_r });
      mids.push(b64bytes((await X.exportNow(id, true, { frame, lodPlan, noMerge: true })).glb));
    }
    // （opt.extraForms：形態 2 のほかに、形態 n（3〜）の形も同じ骨・床・高さで、まとめる前の（三角形ごとの頂点の）形で書き出し、形態 1・2 のまとめる前の形と一緒に
    //  out.raw に入れる（まとめた模型は前と同じ）。tools/formdelta.ts が、まとめた模型の頂点を形態 1・2 の位置で照らし合わせて形態 n の位置を取り、形態 2 の模型に
    //  2 つ目の行き先として入れる（client/src/models.ts formExtraOf）。形態 2 と同じ部品が別の向きへ動く形態のため：エアラートの形態 3（射撃時の体勢）・
    //  形態 4（索敵時）は、形態 2（飛行形態）と同じ背の部品を動かす [テスター こひかぐさん・作者 わかやまさん、依頼主 2026-12-19「作り始めて」]）
    const extra = [];
    for (const n of joint ? (opt.extraForms ?? []) : []) {
      X.load({ parts: held, ai: '', role: id.replace(/^[ab]_/, '') });
      await X.applyUnit({ ...bakeForm(unitDoc(), n, blockBox, { shape: true, shrinkHidden: true, stretch: partStretch }), headAt: headPlace(), ...sib }, { weaponHand: w.hand_r });
      extra.push(b64bytes((await X.exportNow(id, true, { frame, lodPlan, noMerge: true })).glb));
    }
    if (joint) {
      let wopt = {};
      if (opt.simplify) { const { MeshoptSimplifier: simp } = await import('https://cdn.jsdelivr.net/npm/meshoptimizer@1.1.1/meshopt_simplifier.js'); await simp.ready; wopt = { simplify: { simp, ratio: opt.simplify, err: opt.simplifyErr ?? 0.002, flags: opt.simplifyFlags ?? [] } }; }   // （頂点を減らす：v2-weld.js opt.simplify。tools/sharexs.ts --simplify）
      if (extra.length) out.raw = { base: out.glb, form, extra: Object.fromEntries(opt.extraForms.map((n, i) => [n, bytesB64(extra[i])])) };
      const wd = weldShapes(b64bytes(out.glb), b64bytes(form), mids, wopt);
      out.glb = bytesB64(wd.base);
      form = bytesB64(wd.form);
      if (ks.length) {
        const m = addMidShapes(wd.base, wd.form, wd.mids, ks, { lean: !!opt.timeline });   // （可変機は小さく：v2-midform.js opt.lean）
        form = bytesB64(opt.timeline ? repackGlb(m.glb) : m.glb); midInfo = { ks, prims: m.prims, verts: m.verts, maxDev: m.maxDev };
      }
    }
  }
  if (solo) {
    const { MeshoptSimplifier: simp } = await import('https://cdn.jsdelivr.net/npm/meshoptimizer@1.1.1/meshopt_simplifier.js'); await simp.ready;
    const wd = weldShapes(b64bytes(out.glb), b64bytes(out.glb), [], { simplify: { simp, ratio: opt.simplify, err: opt.simplifyErr ?? 0.002, flags: opt.simplifyFlags ?? [] } });
    out.glb = bytesB64(wd.base);
  }
  // デカール（先の 4 枚）を形態 1・外れた後・形態 2 の模型に焼く（v2-decalglb.js、issue 1751 [依頼主 2026-12-16]）。opt.noDecal で焼かない
  let baked = { glb: out.glb, purged, form, decalTris: 0 };
  if (!opt.noDecal) {
    const gd = await gameDecals(kept(), root);
    if (gd.shapes.length) {
      const { png, cells } = await atlasOf(gd.srcs);
      baked = bakeDecals(baked, gd.shapes.map(s => ({ ...s, cell: cells[s.k] })), png, out.report.floor, b64bytes, bytesB64);
    }
  }
  return { ...out, glb: baked.glb, purged: baked.purged, form: baked.form, decalTris: baked.decalTris, midInfo, floating: chk.floating, loose: chk.loose, depths: chk.depths, weapons: applied.weapons, own, frame: body ?? frame };   // （frame：関節の位置。検査が首の回る中心と比べる：tools/v2neckpivottest.ts）
}
const GAME_LIMIT = [30000, 5000, 800];
$('#bGame').onclick = async () => {
  if (busy() || glbRefused()) return;
  const id = $('#gameId').value, box = $('#gameOut'), esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  if (shipKind()) {   // 艦：骨なしの 1 つの形。大きさがゲームの当たり判定と合っているかも出す
    box.textContent = '書き出しています…（部品の多い艦は 10〜30 秒）';
    await new Promise(r => setTimeout(r, 30));
    try {
      const r = await exportShip(), p = r.report;
      const bin = atob(r.glb), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([u8], { type: 'model/gltf-binary' })); a.download = `${id}.glb`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      const near = (got, want) => (Math.abs(got - want) <= want * 0.15 ? '✓' : '✗');
      box.innerHTML = `<b>${id}.glb を書き出しました</b>（${(u8.length / 1048576).toFixed(1)} MB）<br>`
        + `長さ ${Math.round(p.len)} m ${near(p.len, p.wantLen)}（ゲームの当たり判定 ${p.wantLen} m）・幅 ${Math.round(p.width)} m ${near(p.width, p.wantWidth)}（${p.wantWidth} m）・高さ ${Math.round(p.height)} m<br>`
        + `三角形 ${p.tris.toLocaleString()}、描画 ${p.calls} 回（${esc(p.materials.join(', '))}）<br>`
        + (p.bridge ? '艦長の視点：艦橋の上 ✓<br>' : '<span style="color:var(--warn)">「艦橋」という名前のブロックが無いので、艦長の視点は船体の上になります</span><br>')
        + `<div style="white-space:pre-line${r.conn.ok ? '' : ';color:var(--warn)'}">${esc(r.conn.text)}</div>`
        + `<span class="hint">public/models/${id}.glb に置くと、ゲームがこの形を使う（無ければ今までの形）</span>`;
    } catch (e) { box.textContent = '書き出せませんでした：' + (e?.message ?? e); }
    return;
  }
  box.textContent = '書き出しています…';
  try {
    // 形態 2 のある機体は、その姿も同じ骨・床・高さで <id>_form2.glb に書き出す（ゲームの自分のスキンで、AXIS の間・飛行形態の間その姿へ動く。issue 951）
    // 「チェックせずに書き出す」の印が付いている時は、つながり・関節のチェックを通さない（issue 1427）
    const noCheck = $('#gameNoCheck').checked;
    const r = await exportGame(id, stepNote(box, '書き出しています…つながりと関節を調べています'), { ...formCount() > 1 ? { form: 2 } : {}, noCheck });
    const bin = atob(r.glb), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([u8], { type: 'model/gltf-binary' })); a.download = `${id}.glb`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    if (r.purged) {   // パージで外れた姿（印の付いた部品を除いた姿）：もう 1 つのファイル
      const pb = atob(r.purged), p8 = new Uint8Array(pb.length); for (let i = 0; i < pb.length; i++) p8[i] = pb.charCodeAt(i);
      await new Promise(ok => setTimeout(ok, 400));   // （続けて 2 つ落とすと、ブラウザが 2 つ目を止めることがある）
      const b = document.createElement('a'); b.href = URL.createObjectURL(new Blob([p8], { type: 'model/gltf-binary' })); b.download = `${id}_purged.glb`; b.click(); setTimeout(() => URL.revokeObjectURL(b.href), 2000);
    }
    if (r.form) {   // 形態 2 の姿：もう 1 つのファイル
      const fb = atob(r.form), f8 = new Uint8Array(fb.length); for (let i = 0; i < fb.length; i++) f8[i] = fb.charCodeAt(i);
      await new Promise(ok => setTimeout(ok, 400));
      const b = document.createElement('a'); b.href = URL.createObjectURL(new Blob([f8], { type: 'model/gltf-binary' })); b.download = `${id}_form2.glb`; b.click(); setTimeout(() => URL.revokeObjectURL(b.href), 2000);
    }
    const ok = (v, lim) => (v <= lim ? '✓' : '✗');
    box.innerHTML = `<b>${id}.glb を書き出しました</b>（${(u8.length / 1048576).toFixed(1)} MB）<br>`
      + (noCheck ? 'つながり・関節：チェックしていません<br>'
        : `つながり ${r.floating.length ? `✗ 離れている部品 ${r.floating.length} 組` : '✓'} ／ 関節 ${r.loose.length ? `✗ ${r.loose.length} 個の動きで外れる・めり込む` : '✓'}<br>`)
      + `三角形 ${r.report.tris.map((t, i) => `${t.toLocaleString()} ${ok(t, GAME_LIMIT[i])}`).join(' / ')}（近く・中・遠く）、描画 ${r.report.calls[0]} 回 ${ok(r.report.calls[0], r.report.maxCalls ?? 5)}、骨 ${r.report.bones.length} 本<br>`
      + (r.keepTris ? `間引かない面：三角形 ${r.keepTris.toLocaleString()} に印を付けました（運営が三角形を減らす時、ここは動かしません）<br>` : '')
      + `炎の出る噴射口 ${r.report.jets} 個（${r.report.ownJets ? '置いた噴射口' : '部品の噴射口'}）、盾 ${r.report.shield ? `あり（三角形 ${r.report.shield.tris.toLocaleString()}）` : 'なし（ゲームのいつもの盾）'}<br>`
      + (r.purged ? `パージで外れた姿 ${id}_purged.glb も書き出しました（「パージで外れる」の部品 ${purgeCount().items} 個${purgeCount().blocks ? `・ブロック ${purgeCount().blocks} 個` : ''}を除いた姿。ゲームでパージできる機体で、外れた後の姿に使う）<br>` : '')
      + (r.form ? `形態 2 の姿 ${id}_form2.glb も書き出しました（ゲームの自分のスキンで ${id}.glb と一緒に選ぶと、「ゲームで形態 n になる時」の間その姿になる）<br>` : '')
      + (r.formMerged ? `条件のある形態 3 からの動き（${r.formMerged} か所）も ${id}_form2.glb に入れました（その部分は、その形態の条件の間だけ動く）<br>` : '')
      + (r.formClash?.length ? `<span style="color:var(--warn)">条件のある 2 つの形態で動く部分 ${r.formClash.length} か所は、番号の小さい形態の動きだけが入りました：${r.formClash.slice(0, 6).map(esc).join('、')}${r.formClash.length > 6 ? ' ほか' : ''}</span><br>` : '')
      + (r.midInfo ? `ジョイントで回る部品の途中の形 ${r.midInfo.ks.length} つも ${id}_form2.glb に入れました（ゲームの変形でも、軸の点の回りを大回りに回る）<br>` : '')
      + skinStepsHtml(id, { purged: !!r.purged, form: !!r.form, bad: !noCheck && (r.floating.length > 0 || r.loose.length > 0) })
      + (noCheck ? [] : [...r.floating.slice(0, 4).map(f => '離れている：' + esc(f)), ...r.loose.slice(0, 4).map(esc)]).map(t => `<span style="color:var(--warn)">${t}</span><br>`).join('')
      + `<span class="hint">（開発者向け）ゲームの標準の形にするには public/models/${id}.glb に置き、出す前のテスト 3 つ（docs/models.md）を通す。手持ちの武器は${id[0] === 'b' ? ' GIO' : '連合'}の強襲のもの</span>`;
  } catch (e) { box.textContent = '書き出せませんでした：' + (e?.message ?? e); }
};
// ---- 書き出した .glb を、ゲームで自分のスキンにする手順（日本語と English）----
// [テスター アズキトギさん 2026-11-20 #色々なツールへの要望「自分で作った機体エディタのモデルってどうやってスキンとして使うんですか？」、
//  ポッチャさんの答え「エクオンの設定のその他の方にぶち込む」「たまに骨の設定が間違ってる場合があるんで」; 依頼主 2026-11-20「あのスレッドの内容は手厚く」]
// 書き出しの後に出し、「ゲームでスキンにするには？」でも書き出さずに出す。ゲームの側の同じ手順は client/src/settingsui.ts の skinhelp
const KIND_EN = { raid: 'Raid', heavy: 'Heavy', support: 'Support', sniper: 'Sniper', artillery: 'Artillery (tracks)', artillery_leg: 'Artillery (legs)' };
function skinStepsHtml(id, o = {}) {
  const ja = $('#gameId').selectedOptions[0]?.textContent ?? id, role = id.replace(/^[ab]_/, ''), en = `${id[0] === 'b' ? 'GIO' : 'Union'} ${KIND_EN[role] ?? role}`;
  const more = [o.purged && `${id}_purged.glb`, o.form && `${id}_form2.glb`].filter(Boolean);
  const k = t => `<kbd>${t}</kbd>`;
  return `<div class="skinsteps"><b class="sk-h">ゲームで自分のスキンにする</b><ol>`
    + `<li><span>${k('書き出す')}で <b>${id}.glb</b> ができる</span></li>`
    + `<li><span>ゲームの ${k('設定')} → ${k('その他')}</span></li>`
    + `<li><span>${k('機体')}で「${ja}」の XS を選ぶ</span></li>`
    + `<li><span>${k('.glb を選ぶ')}で ${id}.glb を入れる</span></li>`
    + `<li><span>次の出撃から自分の XS が着る</span></li></ol>`
    + (more.length ? `<p class="sk-one">${more.join('・')} も Ctrl で一緒に選ぶ</p>` : '')
    + `<p class="sk-one">※ 自分の画面だけ。ほかの人には見えません</p>`
    + (o.bad ? `<p class="sk-one sk-warn">✗ があります → ${k('チェックだけする')}で直してから</p>` : '')
    + `<details><summary>注意を見る</summary><ul>`
    + `<li><b>ほかの人には見えない</b><br>このブラウザの自分の画面だけ。みんなに見せるなら${k('みんなの機体')}へ</span></li>`
    + `<li><b>種別が違うと崩れる</b><br>部品がめり込む・浮く。✗ の出た機体も崩れる</span></li>`
    + `<li><b>崩れた時・戻す時</b><br>種別を合わせ、✗ を直して書き出し直す<br>ゲームの${k('外す')}で標準の見た目へ</li></ul></details>`
    + `<details><summary>English</summary><ol>`
    + `<li><span>${k('書き出す')} (Export) makes <b>${id}.glb</b></span></li>`
    + `<li><span>In the game: ${k('Settings')} → ${k('Other')}</span></li>`
    + `<li><span>Under ${k('XS')}, pick a "${en}" XS</span></li>`
    + `<li><span>${k('Choose .glb')} and pick ${id}.glb</span></li>`
    + `<li><span>From your next launch your XS wears it</span></li></ol>`
    + `<p class="sk-one">Only on your own screen: no one else sees it.</p></details></div>`;
}
$('#bSkinHow').onclick = () => {
  if (shipKind()) { $('#gameOut').textContent = '艦は、自分のスキンにできません（XS の種別を選ぶと手順が出ます）'; return; }
  $('#gameOut').innerHTML = skinStepsHtml($('#gameId').value);
};
/** チェックだけ：つながりと関節を調べて、結果をぜんぶ出す（ファイルは作らない） */
$('#bCheck').onclick = async () => {
  if (busy()) return;
  const id = $('#gameId').value, box = $('#gameOut'), esc2 = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  box.textContent = '調べています…';
  try {
    const X = await editorWorker();
    if (shipKind()) {   // 艦：つながりだけ（関節は無い）
      X.load({ parts: [], ai: '', role: shipKind() });
      await X.applyUnit(structuredClone(unitDoc()));
      const c = X.connect('部品');
      box.innerHTML = `<b>艦として調べました</b><div style="white-space:pre-line${c.ok ? '' : ';color:var(--warn)'}">${esc2(c.text)}</div>`;
      return;
    }
    await loadForCheck(X, id, unitDoc());
    const r = await X.reportAsync(id, stepNote(box, '調べています…')); window.__lastCheck = r;   // （確かめる道具が、めり込みの深さ r.depths を読む）
    const line = (t, ok) => `<div style="white-space:pre-line${ok ? '' : ';color:var(--warn)'}">${esc2(t)}</div>`;
    box.innerHTML = `<b>${$('#gameId').selectedOptions[0].textContent} として調べました</b>${line(r.conn, r.connOk)}${line(r.joint, r.jointOk)}`;
    // めり込む組があれば：置いたパーツを少しずらす・縮めて直すボタン（issue #264。v2-autofix.js）
    if (r.detail.pairs.some(p => fixable(p.a) || fixable(p.b))) {
      const bar = document.createElement('div'); bar.className = 'bar';
      bar.innerHTML = '<button class="small acc" id="bAutoFix" title="めり込むパーツを、少しずらす・縮める（形は変えない。左右の対は両方）。直した後にもう一度調べて、通るまで繰り返す。Ctrl+Z で直す前に戻る">めり込みを自動で直す</button>';
      box.appendChild(bar);
      $('#bAutoFix').onclick = () => runAutoFix(id, box);
    }
    // 機体エディタの部品でできた機体（AI で作った機体・機体エディタ 1 の機体）：結果を AI に渡して直してもらえる
    const frees = kept().map(it => byId[it.part]);
    if (!r.ok && frees.length && frees.every(d => d?.free && !d.tab)) {
      const bar = document.createElement('div'); bar.className = 'bar';
      bar.innerHTML = '<button class="small" id="bAiFix" title="この結果と今の機体を、AI に直してもらう文章にしてコピーする。AI との会話に貼って送る">結果を AI に渡す用にコピー</button><button class="small" id="bAiPaste" title="AI が直して返してきた答えを貼る（見て・確かめてから、この機体と入れ替える）">AI の答えを貼る</button>';
      box.appendChild(bar);
      const text = AI.fixText(`【つながりチェック】
${r.conn}

【関節チェック】
${r.joint}`, kept().every(atRest) ? frees.flatMap(d => unsettledParts(d.pieces, d.pieces.map(partOf))) : X.doc().parts, frees[0].ai ?? '', aiExtra());   // （置いたまま：元のブロック。X の部品は、断面をつなぐ形などが三角形になっている）
      $('#bAiFix').onclick = async () => { $('#bAiFix').textContent = (await AI.copy(text)) ? 'コピーしました' : 'コピーできませんでした'; };
      $('#bAiPaste').onclick = () => AI.openPaste(id.replace(/^[ab]_/, ''));
    }
  } catch (e) { console.error('チェックで例外', e); box.textContent = '調べられませんでした：' + (e?.message ?? e) + errWhere(e); }
};
/** 関節のチェックの前に：機体をチェックの部品にする（手持ちの武器が無ければ、陣営の強襲の銃とバズーカを右手に持たせる） */
const checkWeapons = {};   // （陣営ごとの銃とバズーカ：自動の直しは何十回も読み込むので、1 度だけ取ってくる）
async function loadForCheck(X, id, doc) {
  const f = id[0] === 'b' ? 'b' : 'a', w = structuredClone(checkWeapons[f] ??= await (await fetch(`./samples/weapons-${f}.json`)).json());
  const own = ownsWeapon();
  X.load({ parts: own || clawHands() ? [] : w.parts, ai: '', role: id.replace(/^[ab]_/, '') });
  await X.applyUnit(structuredClone(doc), { weaponHand: w.hand_r });
}
// ---- めり込みを自動で直す（issue #264、テスター るぅてしぁさん 2026-11-06「自分じゃ直せないので、良い感じに調節してくれる機能が欲しい」）----
// 置いたパーツの位置・大きさ・付ける骨だけを変える（形は変えない）。直し方の決まりは v2-autofix.js。直した後は Ctrl+Z の 1 回で直す前に戻る
// 動かさないパーツ：手持ちの武器（ゲームが持たせる物）、機体まるごとの部品（機体エディタ 1 の機体：動かすと全部が動く）、頭の殻（頭の置き方そのものが変わる）、下の FIX_CORE
// 体の芯（胸・背中・腹・腰の殻）と腕・脚の区間のパーツ（上腕・前腕・太もも・すね：長さは骨格が決め、ずらすと関節から離れて見える）も動かさない：相手の小さい方を動かす
const FIX_CORE = new Set(['頭蓋', '胸', '背中', '腹', '腰', '上腕', '前腕', '太もも', 'すね']);
const fixable = i => { const it = kept()[i], def = it && byId[it.part]; return !!def && def.tab !== 'weapon' && !(def.free && !def.tab) && !FIX_CORE.has(def.cat); };
async function runAutoFix(id, box) {
  if (busy()) return;
  const X = await editorWorker(), base = unitDoc(), hash = docHash(), orig = kept(), { k } = headPlaceIn(orig, adj);
  const sideWord = it => (it.mov[0] > 1e-3 ? '（左）' : it.mov[0] < -1e-3 ? '（右）' : '');
  const info = i => ({ name: (it => `${byId[it.part]?.name ?? '?'}${sideWord(it)}`)(orig[i]), head: isHead(orig[i].part), k, movable: fixable(i), bone: canPickBone(orig[i]) });
  const docOf = list => ({ ...base, items: list });
  const btn = $('#bAutoFix'); if (btn) btn.disabled = true;
  try {
    const res = await autoFix({
      items: orig.map(it => structuredClone(it)), info,
      check: async list => { await loadForCheck(X, id, docOf(list)); return X.reportAsync(id); },
      probe: async (list, only) => { await loadForCheck(X, id, docOf(list)); return X.probe(id, only); },
      onStep: t => { box.textContent = t; },
    });
    window.__lastFix = res; window.__lastCheck = res.after;
    if (docHash() !== hash) { box.textContent = '直している間に機体が変わったので、直した結果は入れませんでした。もう一度押してください。'; return; }
    for (const [i, it] of res.items.entries()) { orig[i].mov = it.mov; orig[i].scal = it.scal; if (it.bone) orig[i].bone = it.bone; else delete orig[i].bone; }
    if (res.changes.length) { histAt = 0; rebuild(); save(); }
    const e = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
    const dir = (v, c) => (Math.abs(v) < 0.005 ? '' : `${[['左', '右'], ['上', '下'], ['前', '後ろ']][c][v > 0 ? 0 : 1]}へ ${Math.abs(v).toFixed(2)} m`);
    const li = list => list.map(t => `<div>・${e(t)}</div>`).join('');
    box.innerHTML = `<b>${res.changes.length ? 'めり込みを自動で直しました（Ctrl+Z で直す前に戻る）' : '直せる所がありませんでした（機体は変えていません）'}</b>`
      + (res.fixed.length ? `<div>直った組 ${res.fixed.length}：</div>${li(res.fixed.map(f => `${f.pair} — ${f.how}`))}` : '')
      + (res.changes.length ? `<div>変えたパーツ：</div>${li(res.changes.map(c => `${c.name}：${[...c.move.map(dir).filter(Boolean), ...(Math.abs(c.scale - 1) > 1e-3 ? [`${c.scale} 倍`] : []), ...(c.bone ? [`付ける骨 ${c.bone}`] : [])].join('・')}`))}` : '')
      + (res.failed.length ? `<div style="color:var(--warn)">直せなかった組 ${res.failed.length}：</div><div style="color:var(--warn)">${li(res.failed.map(f => `${f.pair}（${f.depth.toFixed(2)} m）— ${f.why}`))}</div>` : '')
      + `<div style="white-space:pre-line${res.after.jointOk ? '' : ';color:var(--warn)'}">${e(res.after.joint)}</div>`
      + `<div style="white-space:pre-line${res.after.connOk ? '' : ';color:var(--warn)'}">${e(res.after.conn)}</div>`
      + '<span class="hint">直したのは置き方（位置・大きさ・付ける骨）だけ。見た目が気に入らなければ Ctrl+Z で戻し、自分でずらしてください</span>';
  } catch (err) { box.textContent = '直せませんでした：' + (err?.message ?? err); }
}
/** 持っている武器だけを、武器のモデルとして書き出す（w_<陣営>_<形の名前>.glb：骨なし・メートル・握る所が原点・長さは -Z。docs/model-delivery-design.md）。
 *  機体の腕の長さや置いた向きには関係なく、その武器を作ったときの形のまま出す */
// 「武器を作る」（v2-weapon.js）で置いた点（def.wpts）と、形態 2（変形する武器）も入れる：形態 2 はブロックの形態を焼き込んだ部品（出さないブロックは
// 縮めて残す：同じ並びの三角形）を xsengine.js buildWeapon の opt.form2 に渡し、模型の中の動き（モーフ）と点 muzzle_2・blade_tip_2・grip_2 になる
/** 武器の文書 { parts, hand_r, points, form2 }（samples/w_<陣営>_<形の名前>.json と同じ形。tools/exportweapon.ts・tools/sharewpn.ts もこれを使う） */
// place：作品の中の置き方で書き出す時（tools/sharewpn.ts：手に付けた武器を回したり縮めたりして置いた作品）。{ mov, rot, scal, hand }、無ければ今までどおり
function weaponDoc(def, place = null) {
  // 塗りは今の機体の塗り（機体の「書き出す」と同じ）：役で塗るブロック（発光など）を、エディタに見えている色で出す。
  // 2026-11-21 までは塗り無し（paint: null）で、役のブロックがブロック自身の色（白など）で出て、ゲームで発光が白くなっていた（issue 1066）
  const doc = d => ({ items: [{ part: d.id, mov: place?.mov ?? [0, 0, 0], rot: place?.rot ?? [0, 0, 0], scal: place?.scal ?? [1, 1, 1] }], adj: { ...ADJ0 }, paint, userParts: {} });
  const { parts } = unitParts(doc(def), { shaped: true });
  const wp = bench?.pointsOf(def) ?? {};
  let form2 = null;
  if (formsUsed([def]) > 1) {
    const baked = bakeForm({ userParts: { [def.id]: def } }, 2, blockBox, { shape: true, shrinkHidden: true }).userParts[def.id];
    const keep = byId[def.id];
    byId[def.id] = { ...def, pieces: baked.pieces };
    try { form2 = { parts: unitParts(doc(def), { shaped: true }).parts, hand: wp.hand2, points: wp.points2 }; } finally { byId[def.id] = keep; }
  }
  return { parts, hand_r: (place?.hand ?? def.hand ?? [0, 0, 0]).slice(), points: place ? undefined : wp.points, form2: place ? null : form2 };
}
async function exportWeaponGlb(def, name, place = null) {
  const X = await editorWorker(), d = weaponDoc(def, place);
  X.load({ parts: d.parts, ai: '', role: '' });
  return X.exportWeapon(d.hand_r, { points: d.points, form2: d.form2 });
}
$('#bWeaponGlb').onclick = async () => {
  if (busy()) return;
  const box = $('#gameOut'), it = kept().find(x => byId[x.part]?.tab === 'weapon'), def = it && byId[it.part];
  if (glbRefused(box)) return;
  if (!def) { box.textContent = '武器を持っていません。左の「武器」のタブで、書き出す武器を持たせてください'; return; }
  // （空なら「武器を作る」の元の武器 def.wbase：ゲームの設定の「自分の武器のスキン」がファイルの名前からその形に入れる、issue 1020）
  const shape = ($('#weaponShape').value.trim() || def.wbase || def.shape || '').replace(/[^a-z0-9_]/gi, '').toLowerCase();
  if (!shape) { box.textContent = '形の名前（半角の英数字と _。例 heat_axe）を入れてください。ゲームの武器のデータの「held」と同じ名前'; return; }
  const file = `w_${def.faction === 'a' || def.faction === 'b' ? def.faction : $('#gameId').value[0] === 'b' ? 'b' : 'a'}_${shape}.glb`;   // （陣営は「武器を作る」の陣営、無ければ書き出しの機体の陣営）
  if (await othersWeapon(def)) { box.textContent = WEAPON_REFUSED; return; }
  box.textContent = '書き出しています…';
  try {
    const r = await exportWeaponGlb(def, shape), p = r.report;
    const bin = atob(r.glb), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([u8], { type: 'model/gltf-binary' })); a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    box.innerHTML = `<b>${file} を書き出しました</b>（${(u8.length / 1024).toFixed(0)} KB）<br>握る所から先まで ${p.len.toFixed(2)} m・後ろへ ${p.behind.toFixed(2)} m、三角形 ${p.tris.toLocaleString()}、描画 ${p.calls} 回${p.muzzles > 1 ? `、弾の出る所 ${p.muzzles} つ（1 発ごとに順に）` : p.muzzle ? '、弾の出る所あり' : ''}<br>`
        + (p.form2 ? (p.form2.ok ? '形態 2（変形）：動きとして入りました<br>' : `<span style="color:var(--warn)">形態 2（変形）：動きにできませんでした（${p.form2.why}）。削る部品が形態 2 で動くと、形が変わって動きにできません</span><br>`) : '')
      + `<span class="hint">自分の画面だけで使うには：ゲームの設定の「自分のスキン」→「自分の武器のスキン」の「武器の .glb を選ぶ」でこのファイルを入れる（形の名前 ${shape} の武器が、次の出撃から自分の XS の手でこの見た目になる。「当てる範囲」で、同じ系統だけ・武器 1 つだけにもできる。ほかの人には見えない。当たり・性能は今の武器のまま。弾の出る所も今の武器のまま、銃口を 2 つ以上置いた武器だけは置いた銃口から順に）。`
      + `みんなのゲームに入れるのは、作品を「みんなの機体」に投稿して採用された時（運営が tools/sharewpn.ts で取り込む）</span>`;
  } catch (e) { box.textContent = '書き出せませんでした：' + (e?.message ?? e); }
};
/** ほかの人の作品の武器か（出どころの記録のどれかが、自分の作品でない）。作者を確かめられない時も、そうだとする */
async function othersWeapon(def) {
  for (const id of new Set((def?.by ?? []).flatMap(c => c.map(h => h.m)))) if (await SHARE.originOf(id).catch(() => true)) return true;
  return false;
}
const WEAPON_REFUSED = 'ほかの人の作品から取り込んだ武器は、.glb に書き出せません。';
/** ふつうの .glb：今の形（立った姿勢）を、骨なしで書き出す */
$('#bGlb').onclick = async () => {
  if (busy() || glbRefused()) return;
  if (kept().length && kept().every(it => byId[it.part]?.tab === 'weapon') && await othersWeapon(byId[kept()[0].part])) { $('#gameOut').textContent = WEAPON_REFUSED; return; }
  try {
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
    setPose([]); root.updateMatrixWorld(true);
    const g = new THREE.Group();
    for (const grp of groups) for (const t of [grp, ...grp.userData.extra.values()]) t.traverse(o => { if (o.isMesh && (o.userData.ink || (o.userData.pc && !o.userData.pc.blockout)) && o.material !== flashMat) { const geo = o.geometry.clone().applyMatrix4(o.matrixWorld); g.add(new THREE.Mesh(geo, o.material)); } });
    const data = await new Promise((ok, ng) => new GLTFExporter().parse(g, ok, ng, { binary: true }));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'model/gltf-binary' })); a.download = `${safeName(unitName)}.glb`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    $('#gameOut').textContent = `${ownName(safeName(unitName))}.glb を書き出しました（${(data.byteLength / 1048576).toFixed(1)} MB。骨なし・立った姿勢。ゲームには「書き出す」のほうを使う）`;
    window.__asm.lastGlb = data.byteLength;
  } catch (e) { $('#gameOut').textContent = '書き出せませんでした：' + (e?.message ?? e); }
};
$('#paintTeam').onchange = e => { paint.team = e.target.checked; save(); };
// AXIS 発動中の発光の色（issue 1533）：既定の赤と同じなら持たない（選んでいない機体と同じ書き出し）
$('#paintAxis').oninput = e => { const c = String(e.target.value).toLowerCase(); if (c === AXIS_GLOW) delete paint.axisGlow; else paint.axisGlow = c; save(); };
$('#paintAxisReset').onclick = () => { delete paint.axisGlow; $('#paintAxis').value = AXIS_GLOW; save(); };
// 「チェックせずに書き出す」：付けたまま残す（このブラウザだけ。初めは外れている、issue 1427）
try { $('#gameNoCheck').checked = localStorage.getItem('xsv2.nocheck') === '1'; } catch { /* storage blocked */ }
$('#gameNoCheck').onchange = e => { try { localStorage.setItem('xsv2.nocheck', e.target.checked ? '1' : '0'); } catch { /* storage blocked */ } };

// ---- 機体の保存と読み込み ----
// ・保存：名前を付けて、このブラウザに何体でも（IndexedDB。v2-store.js の 'save:<id>' に 1 体ずつ { name, at, thumb, doc }。前は localStorage の xsv2.saves に全部まとめて入れていて、5 MB ほどで入らなくなった。doc は機体の JSON：置いたパーツ・寸法の調整・塗り・使っている自分のパーツ）
// ・開く：保存した機体の一覧（絵つき）から。ファイル（.json）に保存・ファイルから開く・画面に落として開く
// ・今の機体は別に自動で残る（SAVE_KEY。閉じても続きから）。そこに名前・保存先・保存したときの形（savedHash）も入れて、保存してから変えたかどうか（●）を出す
const strHash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + '.' + s.length; };
const docHash = () => strHash(JSON.stringify({ items: kept(), adj, paint }));
const dirty = () => docHash() !== savedHash;
/** 保存した機体ぜんぶ { id: { name, at, thumb, doc } }（読むたびに新しい写し。壊れた 1 体は飛ばす） */
const readSaves = () => { const s = {}; for (const k of Store.keys(SAVE_PRE)) { try { s[k.slice(SAVE_PRE.length)] = JSON.parse(Store.get(k)); } catch { /* 読めない 1 体 */ } } return s; };
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function showUnitName() {
  const el = $('#unitName'), d = dirty();
  el.textContent = (unitName ? ownName(unitName) : '名前なし') + (d ? ' ●' : '');
  el.style.color = d ? 'var(--warn)' : 'var(--text)';
  el.title = `今の機体：${unitName ? ownName(unitName) : '名前なし'}。${!saveId ? 'まだ保存していない（「保存」で名前を付けて保存）' : d ? '保存してから変えたところがある（「保存」で上書き）' : '保存済み'}`;
}
/** 保存していない変更があるとき、開く・新しくする前に確かめる */
const okToLeave = what => !dirty() || !items.length || confirm(`今の機体${unitName ? `「${ownName(unitName)}」` : ''}には、保存していない変更があります。このまま${what}か？\n（「キャンセル」で戻って、先に保存できます）`);
/** 今の機体の小さな絵（斜め前から。つまみ・仮の形は写さない） */
function unitThumb() {
  const cam = camera.position.clone(), tgt = orbit.target.clone(), gv = gizmo.visible, ghosts = ghostAll.map(m => m.visible), guides = guideGroup.visible;
  endFlash(); gizmo.visible = false; guideGroup.visible = false; for (const m of ghostAll) m.visible = false;   // （艦の当たり判定のガイドも写さない）
  resize(); setView('threeq'); camera.position.lerp(orbit.target, 0.1); camera.updateMatrixWorld();
  showForms(formRoots(), 1, 1, 1, formMat); placeItemForms(null);   // （小さな絵は形態 1）
  flamesHidden = true; flameTick(0);   // （炎の見本は写さない）
  // （「見せ方」のパージ後・撃ち切り後・発動後で隠した部品も写す：選びを次に開いた時も残すので、押したままでも投稿・保存の絵から部品が消えないように。issue 2302）
  const cut = [showPurged, showRoman, showSysOff], whole = cut.some(Boolean) && !PE.active();
  if (whole) { showPurged = showRoman = showSysOff = false; applyPurgeView(); }
  // （デカールは小さな絵にも写す：申請を見る人が絵で見る。issue 1751）
  renderer.render(scene, camera);
  if (whole) { [showPurged, showRoman, showSysOff] = cut; applyPurgeView(); }
  flamesHidden = false;
  showFormNow();
  const cv = document.createElement('canvas'), src = renderer.domElement, side = Math.min(src.width, src.height);
  cv.width = cv.height = 220;
  cv.getContext('2d').drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, 220, 220);
  camera.position.copy(cam); orbit.target.copy(tgt); orbit.update(); gizmo.visible = gv; guideGroup.visible = guides; ghostAll.forEach((m, i) => { m.visible = ghosts[i]; });
  return cv.toDataURL('image/jpeg', 0.82);
}
/** 今の機体を保存する。id を渡すとそこへ上書き、無ければ新しく */
async function saveUnit(name, id = '') {
  if (busy()) return false;
  const prevName = unitName, hash = docHash();   // （保存するのは今の形。書き終わるのを待つ間に変えた分は「保存していない変更」のまま）
  id ||= 's' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
  unitName = name.trim() || '名前なし';
  if (!await Store.set(SAVE_PRE + id, JSON.stringify({ name: unitName, at: new Date().toISOString(), thumb: unitThumb(), doc: unitDoc() }))) { unitName = prevName; note('保存できませんでした：このブラウザの保存の容量がいっぱいです。「開く」→「ファイルに保存」で、ファイルに残してください', true); return false; }
  saveId = id; savedHash = hash; persist(); showUnitName();
  note(`「${ownName(unitName)}」を保存しました`);
  return true;
}
/** 開く機体の JSON の自分のパーツが、このブラウザの自分のパーツと同じ id で中身が違う時：ブラウザの方を残し、ファイルの方を空いている id
 *  （同じ元の名前の次の番号）に付け替えて入れる（機体の items の part も付け替える）。パーツの id は作った人のブラウザごとの番号（u·元·n）で、
 *  ほかの人の作品やゲームの見本と重なる。今までは開いた方に入れ替わり、自分のほかの機体のパーツが消えた [テスター WonD さん 2026-11-23
 *  #色々なツールへの要望「機体エディタの一部パーツがニャーノの物に置き換わってしまいました…すね（ホバー）・脚部増加装甲」]。中身が同じならそのまま。
 *  付け替えた数を返す */
function adoptUserParts(d) {
  const up = d?.userParts; if (!up) return 0;
  const same = (a, b) => a.name === b.name && JSON.stringify(a.pieces) === JSON.stringify(b.pieces);
  // （出どころの記録ができる前に保存した機体を開いても、カタログの同じパーツに付いた記録を消さない）
  for (const def of Object.values(up)) { const had = def?.id && !def.by ? userParts[def.id] : null; if (had?.by && shapeMark(had) === shapeMark(def)) def.by = structuredClone(had.by); }
  // （名前を変えたパーツの元の機体を開き直した時：変えた名前のまま同じ物として扱う。同じパーツが元の名前でもう 1 つ増えない）
  const from = u => { const h = u?.by?.[0]?.at(-1); return h ? `${h.m}/${h.p}` : ''; };
  for (const def of Object.values(up)) { const at = from(def); if (!at) continue; const had = Object.values(userParts).find(u => from(u) === at && u.name !== def.name && JSON.stringify(u.pieces) === JSON.stringify(def.pieces)); if (had) def.name = had.name; }
  const moved = {}, names = {};
  for (const def of Object.values(up)) {
    if (!def?.id || !Array.isArray(def.pieces)) continue;
    const had = byId[def.id];
    if (!had || !had.user || had === def || same(had, def)) continue;
    const base = def.id.replace(/·\d+$/, '');
    // (前に同じ中身で付け替えて入れた自分のパーツがあれば、それを使う：開くたびに増えない)
    const kept = Object.values(userParts).find((u) => u.id !== def.id && u.id.startsWith(`${base}·`) && same(u, def));
    let n = 1, id = kept?.id;
    if (!id) do id = `${base}·${n++}`; while (byId[id] || up[id] || Object.values(moved).includes(id));
    moved[def.id] = id; names[def.id] = def.name;
  }
  const ids = Object.keys(moved);
  if (!ids.length) return 0;
  // 付け替えは全部決めてから入れ直す。その場で消して入れると、付け替えた先（前に同じ中身で入れた番号：u·元·3 など）がこの機体のまだ見ていない
  // パーツと同じ番号の時、そのパーツを付け替える所で消えた（テスター 2026-12-06「みんなの機体で開くを押すと Cannot read properties of
  // undefined (reading 'name')」：同じ作者の機体を続けて開くと u·forearmmass·1 と ·3 で起きた。tools/shareopentest.ts）
  const out = {};
  for (const [key, def] of Object.entries(up)) {
    const to = def?.id && moved[def.id];
    if (to) out[to] = { ...def, id: to };
    else if (!(key in out)) out[key] = def;
  }
  for (const k of Object.keys(up)) delete up[k];
  Object.assign(up, out);
  const list = Array.isArray(d) ? d : d.items;
  for (const it of list ?? []) if (moved[it.part]) it.part = moved[it.part];
  note(`この機体の自分のパーツ ${ids.length} 個が、このブラウザの自分のパーツと同じ番号で中身が違ったので、ブラウザの方を残し、この機体の方を別の番号で入れました（${ids.map((i) => names[i] ?? moved[i]).join('・')}）`);
  return ids.length;
}
/** 機体の JSON（全身）を今の機体にする */
function openDoc(d, name = '', id = '') {
  const list = Array.isArray(d) ? d : d.items;
  if (!Array.isArray(list)) throw new Error('機体の JSON の形が違います');
  // 開く途中で投げた時に戻す、前の機体（パーツだけ出て動かせない、半分だけ替わった画面を残さない。issue 1973）
  const was = { items: structuredClone(items), adj, paint, unitName, saveId, savedHash, lockGlb };
  try {
    adoptUserParts(d); registerUnit(d); for (const def of Object.values(d.userParts ?? {})) if (def?.id && byId[def.id] === def) userParts[def.id] = def;
    persistUser(); renderCatalog(); showTab(tab);
    adj = { ...ADJ0, ...(d.adj ?? {}) };
    paint = loadPaint(d.paint); showPaint();
    items = tidy(list); selected = -1; resetForms();
    const fixed = toNewBody(items, adj); showAdj();   // 前の頭身の機体は新しい頭身へ（保存してある方は、保存し直すまで前のまま）
    unitName = name || d.name || ''; lockGlb = Array.isArray(d) ? '' : typeof d.lockGlb === 'string' ? d.lockGlb : ''; saveId = id; savedHash = '';
    rebuild(); save();
    if (id) { savedHash = fixed ? '' : docHash(); persist(); showUnitName(); }
  } catch (e) {
    ({ items, adj, paint, unitName, saveId, savedHash, lockGlb } = was); selected = -1;
    try { resetForms(); showPaint(); showAdj(); rebuild(); persist(); showUnitName(); } catch { /* 前の機体も描けない時は、そのまま知らせる */ }
    throw e;
  }
}
const safeName = n => String(n || '機体').replace(/[\\/:*?"<>|]/g, '_');
function saveFile(doc = unitDoc(), name = `${safeName(unitName)}.xsunit.json`) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 1)], { type: 'application/json' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  note(`${name} を書き出しました（ブラウザのダウンロードの場所に入ります）`);
}
/** 機体の JSON に入っている自分のパーツを、カタログに入れる */
function takeUserParts(d) { adoptUserParts(d); registerUnit(d); for (const def of Object.values(d.userParts ?? {})) if (def?.id && byId[def.id] === def) userParts[def.id] = def; persistUser(); renderCatalog(); showTab(tab); }
/** ファイル（機体の JSON）を開く。部位だけの JSON なら、その部位だけ入れ替える */
async function openFile(file) {
  if (busy()) return;
  if (/\.(glb|gltf)$/i.test(file.name) || /gltf/.test(file.type)) { await importGlb(file); return; }
  try {
    const d = JSON.parse(await file.text());
    if (d?.half && Array.isArray(d.items)) { takeUserParts(d); replaceHalf(d.half, d.items.filter(it => halfOf(it.part) === d.half)); note(`${HALF_NAME[d.half] ?? d.half}だけ入れ替えました`); return; }
    const e1 = Array.isArray(d) && d[0]?.kind ? d : Array.isArray(d?.parts) ? d.parts : Array.isArray(d?.scene) ? d.scene : null;   // 機体エディタ（1）の形式
    if (e1) { if (!okToLeave('ファイルを開きます')) return; openE1(e1, d.name || d.title || file.name.replace(/\.json$/i, ''), d.role); $('#saveBox').hidden = true; return; }
    if (!Array.isArray(d?.items)) throw new Error('機体のファイルではありません');
    if (!okToLeave('ファイルを開きます')) return;
    openDoc(d, d.name || file.name.replace(/(\.xsunit)?\.json$/i, ''));
    $('#saveBox').hidden = true;
    note(`「${unitName ? ownName(unitName) : '名前なし'}」をファイルから開きました（このブラウザにはまだ保存していません。「保存」で残せます）`);
  } catch (e) { note('開けません：' + e.message, true); }
}
// 「名前を付けて保存」で開いた時は、上書きのボタンを出さず、いつも新しい機体として残す（issue 744）
let saveAsMode = false, svFind = '';
/** 同じ名前の保存の id（前後の空白を除いて全く同じ名前。大文字・小文字・全角半角は区別する。いくつもあれば新しい方）。無ければ '' */
const sameNameId = (s, name) => Object.keys(s).filter(id => String(s[id].name ?? '').trim() === name).sort((a, b) => (s[b].at ?? '').localeCompare(s[a].at ?? ''))[0] ?? '';
function renderSaves() {
  const s = readSaves(), ids = Object.keys(s).sort((a, b) => (s[b].at ?? '').localeCompare(s[a].at ?? '')), box = $('#saveBox .box');
  const asNew = saveAsMode || !(saveId && s[saveId]);
  const day = t => { const d = new Date(t); return Number.isNaN(+d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  box.innerHTML = `<div class="top"><b>機体の保存と読み込み</b><button id="svClose">閉じる（Esc）</button></div>
    <h2>今の機体${unitName ? `：${esc(ownName(unitName))}` : ''}${dirty() ? '<span class="hint">　● 保存していない変更がある</span>' : ''}</h2>
    <div class="now"><input type="text" id="svName" placeholder="機体の名前" value="${esc(unitName)}">
      ${!asNew ? `<button id="svOver" class="acc" title="保存してある「${esc(ownName(s[saveId].name))}」を、今の機体で置き換える">上書き保存</button><button id="svNew" title="今の機体を、別の機体として新しく保存する（元の保存は残る）">別の機体として保存</button>` : '<button id="svNew" class="acc" title="今の機体を、この名前で新しい機体として保存する（元の保存は残る。同じ名前があれば、置き換えるか別に残すかを聞く）">名前を付けて保存</button>'}
      <button id="svFile" title="今の機体を .json のファイルにする（別のパソコン・ブラウザへ持っていく、手元に残す）">ファイルに保存</button>
      <button id="svOpenFile" title="ファイル（.json）から機体を開く。画面にファイルを落としても開く">ファイルから開く</button>
      <button id="svGlb" title="Blender や 3D 生成 AI で作った .glb を読み込んで、機体にする（骨に合わせて曲がるスキン。部位ごとに切り分ける）">GLB を読み込む</button>
      <button id="svRig" title="パソコンの AI（Claude Code など）に Blender で骨を付けてもらう頼み方を出す">AI に骨を付けてもらう</button></div>
    <div class="hint" style="margin-top:4px" id="svRoom">保存はこのブラウザの中に残ります（ブラウザのデータを消すと無くなる）。大事な機体は「ファイルに保存」でも残してください</div>
    <h2>保存した機体 <span class="hint" id="svCount">${ids.length} 体</span>${ids.length ? `<input type="text" class="svfind" id="svFind" placeholder="名前で絞り込む" title="名前にこの文字が入っている機体だけを並べる" value="${esc(svFind)}">` : ''}</h2>
    ${ids.length ? `<div class="svcells">${ids.map(id => `<div class="svcell ${id === saveId ? 'cur' : ''}" data-id="${id}"><img src="${s[id].thumb ?? ''}" alt="" title="開く"><div class="nm" translate="no" title="${esc(s[id].name)}">${esc(s[id].name)}</div><div class="hint">${day(s[id].at)}${id === saveId ? '・今の機体' : ''}</div>
      <div class="bar"><button class="small acc" data-act="open">開く</button><button class="small" data-act="file" title="この機体を .json のファイルにする">ファイルへ</button><button class="small" data-act="del">消す</button></div></div>`).join('')}</div>` : '<div class="hint">まだありません。上の「名前を付けて保存」で、今の機体がここに並びます</div>'}`;
  renderE1(box);
  Store.room().then(r => { const el = $('#svRoom'); if (r?.quota && el) el.textContent = jaText(el) + `　今このサイトで使っている量：${(r.used / 1048576).toFixed(1)} MB（このブラウザでは ${r.quota > 1073741824 ? `${(r.quota / 1073741824).toFixed(0)} GB` : `${Math.round(r.quota / 1048576)} MB`} くらいまで入る）`; });
  const nameNow = () => $('#svName').value.trim();
  const needName = () => { if (nameNow()) return true; note('機体の名前を入れてください', true); $('#svName').focus(); return false; };
  $('#svClose').onclick = () => { $('#saveBox').hidden = true; };
  $('#svNew').onclick = async () => {
    if (!needName()) return;
    const dup = sameNameId(s, nameNow());   // 同じ名前があれば、置き換えるか別に残すかを聞く
    const id = dup && confirm(`同じ名前の「${nameNow()}」があります。\n「OK」で置き換え、「キャンセル」で別の機体として残します`) ? dup : '';
    if (await saveUnit(nameNow(), id)) { saveAsMode = false; renderSaves(); }
  };
  if ($('#svOver')) $('#svOver').onclick = async () => { if (needName() && await saveUnit(nameNow(), saveId)) renderSaves(); };
  $('#svFile').onclick = () => { if (nameNow()) { unitName = nameNow(); persist(); showUnitName(); } saveFile(); };
  $('#svOpenFile').onclick = () => $('#unitFile').click();
  $('#svGlb').onclick = () => $('#unitFile').click();
  $('#svRig').onclick = showRigRequest;
  $('#svName').onkeydown = e => { if (e.key === 'Enter') ($('#svOver') ?? $('#svNew')).click(); };
  // 名前で絞り込む（並びは日時の新しい順のまま。大文字・小文字は区別しない）
  const find = () => {
    const q = svFind.trim().toLowerCase(); let n = 0;
    for (const cell of box.querySelectorAll('.svcell[data-id]')) { const on = !q || String(s[cell.dataset.id]?.name ?? '').toLowerCase().includes(q); cell.style.display = on ? '' : 'none'; if (on) n++; }
    paintHits('saves', box.querySelectorAll('.svcell[data-id] .nm'), q, t => t.toLowerCase());   // 当たった所に色
    $('#svCount').textContent = q ? `${ids.length} 体のうち ${n} 体` : `${ids.length} 体`;
  };
  if ($('#svFind')) $('#svFind').oninput = e => { svFind = e.target.value; find(); };
  find();
  for (const cell of box.querySelectorAll('.svcell[data-id]')) {
    const id = cell.dataset.id, open = () => {
      if (busy()) return;
      if (id !== saveId && !okToLeave(`「${ownName(s[id].name)}」を開きます`)) return;
      if (id === saveId && dirty() && !confirm(`「${ownName(s[id].name)}」を、保存したときの形に戻します（保存してからの変更は消えます。↶ 戻すで取り戻せます）`)) return;
      try { openDoc(s[id].doc, s[id].name, id); $('#saveBox').hidden = true; note(`「${ownName(s[id].name)}」を開きました`); } catch (e) { note('開けません：' + e.message, true); }
    };
    cell.querySelector('img').onclick = open;
    cell.querySelector('[data-act=open]').onclick = open;
    cell.querySelector('[data-act=file]').onclick = () => saveFile({ ...s[id].doc, name: s[id].name }, `${safeName(s[id].name)}.xsunit.json`);
    cell.querySelector('[data-act=del]').onclick = async () => {
      if (!confirm(`保存した機体「${ownName(s[id].name)}」を消します。元に戻せません。${id === saveId ? '\n（今開いている機体そのものは画面に残りますが、保存はなくなります）' : ''}`)) return;
      if (!await Store.del(SAVE_PRE + id)) { note('消せませんでした', true); return; }
      if (id === saveId) { saveId = ''; savedHash = ''; persist(); showUnitName(); }
      renderSaves();
    };
  }
}
// （開くたびに置き場を読み直す：ほかのタブで保存した機体も並ぶ）
const openSaves = async (asNew = false) => { if (busy()) return false; saveAsMode = asNew; await Store.reload(); renderSaves(); $('#saveBox').hidden = false; return true; };
$('#bOpen').onclick = () => openSaves();
$('#bSaveAs').onclick = async () => { if (!await openSaves(true)) return; const el = $('#svName'); el.focus(); el.select(); note('名前を入れて「名前を付けて保存」を押してください（元の保存はそのまま残ります）'); };
$('#bSave').onclick = async () => { if (busy()) return; const cur = saveId && Store.get(SAVE_PRE + saveId); if (cur) await saveUnit(unitName || JSON.parse(cur).name, saveId); else { await openSaves(); $('#svName').focus(); note('名前を付けて保存してください'); } };
$('#saveBox').addEventListener('pointerdown', e => { if (e.target === $('#saveBox')) $('#saveBox').hidden = true; });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#saveBox').hidden) $('#saveBox').hidden = true; });
$('#unitFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openFile(f); };
// 画面にファイルを落として開く
let dragN = 0;
const hasFile = e => [...(e.dataTransfer?.types ?? [])].includes('Files');
window.addEventListener('dragenter', e => { if (!hasFile(e)) return; e.preventDefault(); dragN++; document.body.classList.add('drop'); });
window.addEventListener('dragleave', e => { if (!hasFile(e)) return; if (--dragN <= 0) { dragN = 0; document.body.classList.remove('drop'); } });
window.addEventListener('dragover', e => { if (hasFile(e)) e.preventDefault(); });
window.addEventListener('drop', e => { if (!hasFile(e)) return; e.preventDefault(); dragN = 0; document.body.classList.remove('drop'); const f = e.dataTransfer.files[0]; if (f) openFile(f); });

// ---- 機体エディタ（1）で作ったもの：このブラウザに残っているものと、その形式のファイル ----
// 機体エディタ（1）は捨てる予定。そこで作った機体・頭は、Ver2 へ「自由な部品」（freeparts.js）として取り込む：
//   機体として開く     ：部品の並びを 1 つの自由な機体にして、今の機体をそれにする（パーツエディタで直せる・ゲーム用に書き出せる）
//   頭だけ取り込む     ：頭の部品だけを「頭まるごと」としてカタログの頭のタブに入れる（機体は変えない。押すと今の頭と入れ替わる）
//   頭の組み立ての頭   ：頭ジェネレーター・頭の組み立てで組んだ頭は、Ver2 の頭のパーツと同じものなので、そのまま今の機体の頭にする
const E1_CURRENT = 'xs-part-editor-current-v1', E1_SAMPLES = 'xs-part-editor-samples-v1', E1_HEADS = [['xsasm.editor.v1', '頭ジェネレーター（機体エディタ 1 の中）で組んだ頭'], ['xsasm.v1', '頭の組み立て（xsasm.html）で組んだ頭']];
const freeId = () => { for (let n = 1; ; n++) if (!byId[`u·free·${n}`]) return `u·free·${n}`; };
const keepUser = def => { registerUser(def); userParts[def.id] = def; persistUser(); renderCatalog(); showTab(tab); };
/** このブラウザに残っている、機体エディタ（1）と頭の道具のデータ */
function e1Sources() {
  const out = [], get = k => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
  const cur = get(E1_CURRENT);
  if (Array.isArray(cur?.parts) && cur.parts.length) out.push({ kind: 'model', name: '機体エディタ 1 の「つづき」の機体', parts: cur.parts, role: cur.role, at: cur.savedAt });
  for (const s of (Array.isArray(get(E1_SAMPLES)) ? get(E1_SAMPLES) : [])) if (Array.isArray(s?.parts) && s.parts.length) out.push({ kind: 'model', name: s.name || '名前なし', parts: s.parts, role: s.role, thumb: s.thumb, at: s.savedAt });
  for (const [k, title] of E1_HEADS) { const d = get(k), list = (d?.items ?? []).filter(it => byId[HP + it.part]); if (list.length) out.push({ kind: 'head', name: title, items: list }); }
  return out;
}
/** 自由な機体 def を、今の機体にする */
function openFree(def, name, more = {}) {   // more：機体の調整（adj）に足す物（「AI で作る」の足回り・形態の使い方）
  keepUser(def);
  adj = { ...ADJ0, ...more }; showAdj(); paint = DEFAULT_PAINT(); showPaint();
  items = [{ part: def.id, mov: [0, 0, 0], rot: [0, 0, 0], scal: [1, 1, 1] }]; selected = -1;
  unitName = name || ''; saveId = ''; savedHash = '';
  rebuild(); save();
}
/** GLB（外で作った形）を読み込んで、今の機体にする。骨の無い形は、標準の体型の関節で切り分ける（あとで「関節と切り分け」で球を合わせる） */
async function importGlb(file) {
  if (busy() || !okToLeave(`「${ownName(file.name)}」を取り込みます`)) return null;
  try {
    note(`「${ownName(file.name)}」を読み込んでいます…（三角形を減らすので、少しかかります）`);
    const { made, inTris, outTris, usesWings, rigged } = await importModel(file);
    const pc = blockOf(made[0]);
    if (!(await meshReady(pc.mesh))) throw new Error('形を読み込めませんでした');
    if (!rigged) { ensureJoints(pc); applyJoints(pc); }
    const name = file.name.replace(/\.(glb|gltf)$/i, ''), def = freeDef(freeId(), name, [], { from: 'glb' });
    def.pieces.push(pc);
    openFree(def, name);
    $('#saveBox').hidden = true;
    const msg = `「${ownName(file.name)}」を取り込みました。三角形 ${inTris.toLocaleString()} → ${outTris.toLocaleString()}。`
      + (rigged ? 'この形に付いていた骨と、その付け方をそのまま使いました。' : '標準の体型の関節で切り分けました。機体を選んで「パーツエディタで開く」→「関節と切り分け（3 面図）」で、関節の球をこの形に合わせてください。')
      + '「動かして確かめる」で曲がり方を見られます。' + (usesWings ? '背中の翼は左右の「翼」の骨に付けました（ゲームではブースト・ダッシュ・ジャンプで開く）。' : '');
    $('#gameOut').textContent = msg; note(msg);
    return def;
  } catch (e) { note('取り込めませんでした：' + (e?.message ?? e), true); return null; }
}
/** AI に骨を付けてもらう：パソコンの AI（ファイルを読み書きできて、コマンドを動かせるもの）に渡す頼み方を出す */
function showRigRequest() {
  const box = $('#saveBox .box');
  const draw = wings => {
    box.innerHTML = `<div class="top"><b>AI に骨を付けてもらう（Blender）</b><button id="rgBack">戻る</button><button id="svClose">閉じる（Esc）</button></div>
      <div class="hint" style="margin:6px 0">3D 生成 AI などで作った .glb に、パソコンの AI（Claude Code など、ファイルを読み書きできてコマンドを動かせる AI）で骨を付けてもらう。下の頼み方をコピーして、元の .glb と一緒に AI に渡す。できた「…_骨付き.glb」を、ここで読み込む</div>
      <div class="now"><label class="chk"><input type="checkbox" id="rgWings" ${wings ? 'checked' : ''}>背中に翼がある（翼の骨も付けてもらう）</label><button id="rgCopy" class="acc">頼み方をコピー</button><button id="rgImport">できた .glb を読み込む</button><span class="hint" id="rgNote"></span></div>
      <textarea id="rgText" readonly style="height:46vh;margin-top:8px"></textarea>`;
    $('#rgText').value = rigRequest(wings);
    $('#rgWings').onchange = e => draw(e.target.checked);
    $('#rgCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#rgText').value); $('#rgNote').textContent = 'コピーしました'; } catch { $('#rgText').select(); $('#rgNote').textContent = 'コピーできないので、下の文を選びました（Ctrl+C で）'; } };
    $('#rgImport').onclick = () => $('#unitFile').click();
    $('#rgBack').onclick = renderSaves;
    $('#svClose').onclick = () => { $('#saveBox').hidden = true; };
  };
  draw(false);
}
// ---- 手持ちの武器：機体エディタの部品でできた「自由な部品」（def.tab = 'weapon'）。def.hand は、その武器を作ったときの右手の中心 ----
// 置いた武器（items の 1 つ）は、今の右手の中心に合わせて動かす（it.hand：最後に合わせた右手の中心。つまみで動かした分は残る）
let handSig = '', handAt = null;
/** 今の機体の右手の中心（書き出しと同じ探し方：bodyParts の anchors.hand_r）。手が無ければ null */
function handNow() {
  const body = items.filter(it => byId[it.part] && byId[it.part].tab !== 'weapon' && !isHead(it.part) && !(it.tmp && byId[it.part].tab));
  const sig = JSON.stringify([body.map(it => [it.part, it.mov, it.rot, it.scal]), adj]);
  if (sig !== handSig) { handSig = sig; try { handAt = bodyParts(body, adj).anchors.hand_r; } catch { handAt = null; } }
  return handAt;
}
function seatWeapons() {
  const ws = items.filter(it => byId[it.part]?.tab === 'weapon');
  if (!ws.length) return;
  const h = handNow();
  if (!h) return;
  for (const it of ws) {
    const d = byId[it.part];
    it.mov = it.hand ? it.mov.map((v, k) => v + h[k] - it.hand[k]) : h.map((v, k) => v - (d.hand?.[k] ?? v));   // （丸めない：書き出しが、武器を手へ動かす計算と同じ値になる）
    it.hand = h.slice();
  }
}
/** 新しい武器を箱から作る：今の右手の所に、握りと本体と銃身と銃口。パーツエディタで開く */
function newWeapon() {
  if (busy()) return;
  const h = handNow() ?? [-0.59, 1.6, 0], r = (w, hh) => [[-w / 2, -hh / 2], [w / 2, -hh / 2], [w / 2, hh / 2], [-w / 2, hh / 2]], at = (x, y, z) => [round(h[0] + x, 4), round(h[1] + y, 4), round(h[2] + z, 4)];
  const def = { ...freeDef(freeId(), '新しい武器', [
    // 腕を下ろした姿勢で、銃は下（−y）を向く（腕を前へ上げると前を向く。最初から入っている 1 式と同じ向き）。握りは手から前（+z）へ出て、本体につながる
    { name: '銃・握り', pts: r(0.04, 0.05), depth: 0.12, bevel: 0.008, pos: at(0, 0, 0.055), color: '#23262c' },
    { name: '銃・本体', pts: r(0.07, 0.34), depth: 0.09, bevel: 0.012, pos: at(0, -0.12, 0.11), color: '#6b727d' },
    { name: '銃身', kind: 'lathe', pts: [[0.016, -0.17], [0.016, 0.17]], segments: 12, pos: at(0, -0.44, 0.11), color: '#23262c' },
    { name: 'マズル', kind: 'lathe', pts: [[0.022, -0.02], [0.022, 0.02]], segments: 12, pos: at(0, -0.62, 0.11), color: '#23262c' },
  ], { tab: 'weapon', from: 'new' }), cat: WEAPON_CAT, hand: h.map(v => round(v, 4)) };
  keepUser(def); showTab('weapon');
  selected = -1; gizmo.detach();
  PE.startDef(def);
}

// ---- 艦（戦艦・強襲艦）：機体エディタの部品でできた、骨や関節の無い 1 つの形。「自由な機体」として持ち、用途（def.role）が艦の種類 ----
/** 今の機体が艦なら、その種類（'battleship' / 'assault'）。そうでなければ '' */
function shipKind() { const ds = items.filter(it => !it.tmp).map(it => byId[it.part]); return ds.length === 1 && ds[0]?.free && VEHICLES[ds[0].role] ? ds[0].role : ''; }
/** 見え方を、作っているものに合わせる：XS（今まで通り）か、艦（その大きさが入る距離と、ガイド） */
function applyKind() {
  XS_GAME_IDS ??= $('#gameId').innerHTML;
  const k = shipKind(), def = k ? byId[items.find(it => !it.tmp).part] : null, sig = k ? `${k}·${def.id}·${JSON.stringify(def.hit ?? null).length}` : 'xs';
  if (sig === kindSig) return;
  const was = shipNow; kindSig = sig; shipNow = k;
  for (const o of [...guideGroup.children]) { o.geometry?.dispose(); o.material?.dispose(); guideGroup.remove(o); }
  document.body.classList.toggle('ship', !!k);
  const v = VEHICLES[k];
  if (!v) {
    camera.near = 0.01; camera.far = 100; viewDist = 5.6; AT.set(0, 1.9, 0);
    grid.scale.setScalar(1); grid.position.y = 0;
    $('#gameId').innerHTML = XS_GAME_IDS;
    $('#gameOut').textContent = '選んだ機体として、つながりと関節（その機体に起こる動き）を調べてから .glb を作る';
  } else {
    const L = v.len / UNIT_M, W = v.width / UNIT_M, H = v.deckY / UNIT_M;
    camera.near = 0.1; camera.far = 1500; viewDist = L * 2.1; AT.set(0, 0, 0);
    grid.scale.setScalar(60); grid.position.y = -H - 2;
    // 当たり判定の船体と甲板：ゲームの見本から開いた艦は、その箱の組み合わせ（shared/shipshape.ts）。ほかは、大きさの箱 1 つ
    const edge = new THREE.LineBasicMaterial({ color: 0x5fd8ff, transparent: true, opacity: 0.7 });
    const deckMat = new THREE.MeshBasicMaterial({ color: 0x7dff9a, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false });
    for (const hb of def.hit ?? [{ min: [-W / 2, -H, -L / 2], max: [W / 2, H, L / 2], deck: true }]) {
      const size = hb.max.map((x, i) => x - hb.min[i]), mid = hb.max.map((x, i) => (x + hb.min[i]) / 2);
      const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...size)), edge);
      box.position.set(...mid); guideGroup.add(box);
      if (hb.deck) { const deck = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[2]), deckMat); deck.rotation.x = -Math.PI / 2; deck.position.set(mid[0], hb.max[1], mid[2]); guideGroup.add(deck); }
    }
    const bow = new THREE.Mesh(new THREE.ConeGeometry(W * 0.12, W * 0.3, 12), new THREE.MeshBasicMaterial({ color: 0xffd24a }));
    bow.rotation.x = Math.PI / 2; bow.position.set(0, H, L / 2 + W * 0.25); guideGroup.add(bow);
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(3 / UNIT_M, 16, 12), new THREE.MeshBasicMaterial({ color: 0xff8a3b, transparent: true, opacity: 0.8, depthTest: false }));
      s.position.copy(gameToEditor(shipSeat(v, i))); s.renderOrder = 5; guideGroup.add(s);
    }
    for (const o of guideGroup.children) o.raycast = () => {};   // （ガイドは選べない）
    guideGroup.visible = $('#shipGuide').checked;
    $('#shipTitle').textContent = `${v.name}（長さ ${v.len} m・幅 ${v.width} m。${def.hit ? '当たり判定は、ゲームの見本の形' : '当たり判定は、この大きさの箱'}）`;
    $('#gameId').innerHTML = `<option value="ship_a_${k}">連合・${v.name}</option><option value="ship_b_${k}">GIO・${v.name}</option>`;
    $('#gameOut').textContent = `艦として書き出す（骨なし・メートル）。つながりを調べてから .glb を作る`;
  }
  camera.updateProjectionMatrix();
  if (!!was !== !!k || k) { orbit.target.copy(AT); setView('threeq'); }
}
$('#shipGuide').onchange = e => { guideGroup.visible = e.target.checked; };
for (const t of ['寸法の調整', '動かして確かめる', '見本', '色']) [...document.querySelectorAll('aside.right details > summary')].find(s => jaText(s.firstChild).trim() === t)?.parentElement.classList.add('xsonly');
for (const t of ['ランダム', '色']) [...document.querySelectorAll('header .grp > b')].find(b => jaText(b) === t)?.parentElement.classList.add('xsonly');   // （艦の色は、ブロックごとの色。パーツエディタで変える）
$('#paintTeam').closest('label').classList.add('xsonly');
/** 艦として開く（parts：機体エディタの部品の並び。hit：ゲームの当たり判定の箱。無ければ大きさの箱 1 つ） */
function openShip(parts, name, kind, hit = null) {
  const def = openE1(parts, name, kind);
  if (Array.isArray(hit) && hit.length) { def.hit = hit; persistUser(); }
  rebuild();
  return def;
}
/** 艦の見本の部品の既定値（ship-samples.json は、これと違う所だけを持つ） */
const shipPart = o => ({ kind: 'extrude', bevel: 0.02, corner: 0, metal: 0.3, rough: 0.6, rot: [0, 0, 0], scl: [1, 1, 1], ...o });
/** 箱から作る艦：船体の箱（ガイドの大きさ）と、艦橋 */
const blankShip = kind => {
  const v = VEHICLES[kind], L = v.len / UNIT_M, W = v.width / UNIT_M, H = v.deckY / UNIT_M, r = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  return [shipPart({ name: '船体', color: '#c3c9d2', pts: r(W, 2 * H), depth: L, bevel: 0.3, taper: 0.7 }),
    shipPart({ name: '艦橋', color: '#6b727d', pts: r(W * 0.3, H * 0.8), depth: L * 0.12, bevel: 0.1, pos: [0, H * 1.35, -L * 0.15], taper: 0.8 })];
};
/** 艦としてゲーム用に書き出す → { glb (base64), report, conn { ok, text } } */
async function exportShip() {
  const kind = shipKind(), X = await editorWorker();
  X.load({ parts: [], ai: '', role: kind });
  await X.applyUnit(structuredClone(unitDoc()));
  const conn = X.connect('部品'), out = await X.exportShip(kind);
  return { ...out, conn };
}

// ---- AI で作る（v2-ai.js）：AI の機体は、機体エディタの部品の並びなので「自由な機体」として開く ----
// パーツ 1 つを AI に作ってもらう：部位（ひな形 = その部位の最初のパーツ）ごとの頼み方は airecipes.js。
// AI が作るのは装甲と中身だけ。関節の節・回転の中心・蝶番の軸など、動きを決めるブロックはひな形から残す（keptPieces）。
const ROLE_HEX = { main: '#c3c9d2', sub: '#6b727d', frame: '#23262c', accent: '#b8483e', glow: '#ffd257' };
const nearRole = hex => {
  const c = new THREE.Color(/^#[0-9a-f]{6}$/i.test(hex ?? '') ? hex : ROLE_HEX.main);
  let best = 'main', d = Infinity;
  for (const [k, h] of Object.entries(ROLE_HEX)) { const o = new THREE.Color(h), e = (c.r - o.r) ** 2 + (c.g - o.g) ** 2 + (c.b - o.b) ** 2; if (e < d) { d = e; best = k; } }
  return best;
};
const AI_GEOM = ['kind', 'op', 'pts', 'depth', 'bevel', 'bevelSegs', 'corner', 'cornerSegs', 'taper', 'tiltY', 'ridge', 'segments', 'side', 'top', 'planes', 'mirror', 'arrayCount', 'arrayStep', ...AI_SHAPE_KEYS, ...AI_MOVE_KEYS];
/** AI の答えの部品（機体エディタの部品の書き方）→ このパーツのブロック。付く骨などは、ひな形の「AI が作る所」のブロックから引き継ぐ */
function aiBlocks(list, tpl) {
  const rc = PART_RECIPES[tpl.id] ?? {}, kept = keptPieces(tpl), made = tpl.pieces.filter(pc => !kept.includes(pc));
  const ref = made[0] ?? tpl.pieces[0];
  return list.map(p => {
    const b = blockOf(p), out = { name: b.name, pos: [0, 0, 0], tf: b.tf };
    for (const k of AI_GEOM) if (b[k] !== undefined && b[k] !== null) out[k] = b[k];
    for (const k of ['bone', 'pivot', 'metal', 'rough']) if (ref?.[k] !== undefined) out[k] = structuredClone(ref[k]);
    if (rc.hinge && ref?.hinge && (b.op ?? 'add') === 'add') out.hinge = structuredClone(ref.hinge);
    const role = nearRole(p.color); out.color = ROLE_HEX[role];
    if (role === 'glow') { out.glow = true; out.metal = 0; out.rough = 0.3; }
    return out;
  });
}
/** ひな形 tpl に、AI のブロックを入れたパーツ（目次には入れない） */
const aiPieces = (list, tpl) => settleJoints([...aiBlocks(list, tpl), ...structuredClone(keptPieces(tpl))]);
const aiPartDef = (list, tpl) => ({ ...structuredClone(tpl), id: '·ai·peek', user: true, pieces: aiPieces(list, tpl) });
/** 「頭まるごと」：機体と同じ座標の自由なパーツ（首も頭と一緒に動く。headOf と同じ）。色は塗りの役 */
function aiHeadDef(list, id, name) {
  const def = freeDef(id, name, list.map(p => ({ ...p, bone: 'head', pivot: 'none' })), { tab: 'head', from: 'ai' });
  for (const pc of def.pieces) { const role = nearRole(pc.color); pc.role = role; pc.color = ROLE_HEX[role]; pc.glow = role === 'glow'; if (pc.glow) { pc.metal = 0; pc.rough = 0.3; } }
  settleJoints(def.pieces); def.bottom = 0;
  return def;
}
const isWhole = id => id === HEAD_WHOLE.id;
const aiDefOf = (list, id) => (isWhole(id) ? aiHeadDef(list, '·ai·peek', 'AI') : aiPartDef(list, byId[id]));
const slotName = def => (SLOT_WORD[def.slot] ? `${def.cat}（${SLOT_WORD[def.slot]}）` : def.cat);
/** 握りの穴などが、前後（z）に通っているか：塞いでいる物があれば、その名前 */
function blockedHole(def, hole) {
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), rc = new THREE.Raycaster();
  for (const pc of def.pieces) if (drawn(pc)) for (const g of instGeosOf(def, pc)) {
    const m = new THREE.Mesh(g, mat);
    for (let k = 0; k <= 8; k++) {
      const a = k * Math.PI / 4, q = k === 8 ? 0 : hole.r;
      rc.set(new THREE.Vector3(hole.at[0] + q * Math.cos(a), hole.at[1] + q * Math.sin(a), 2), new THREE.Vector3(0, 0, -1));
      if (rc.intersectObject(m, false).length) return pc.name;
    }
  }
  return null;
}
const boxOfPieces = pcs => { const b = new THREE.Box3(); for (const pc of pcs) if (drawn(pc)) b.union(blockBox(pc)); return b; };
const r3 = v => (Math.round(v * 1000) / 1000).toString();
const rangeText = b => `x ${r3(b.min.x)}〜${r3(b.max.x)}、y ${r3(b.min.y)}〜${r3(b.max.y)}、z ${r3(b.min.z)}〜${r3(b.max.z)}`;
function aiPartInfo(id) {
  if (isWhole(id)) {
    const { lo, hi } = HEAD_WHOLE.box, box = new THREE.Box3(new THREE.Vector3(...lo), new THREE.Vector3(...hi));
    return { cat: HEAD_WHOLE.cat, box: HEAD_WHOLE.box, pair: false, text: `部位: ${HEAD_WHOLE.cat}\n\n収める範囲（ここから大きくはみ出さない）: ${rangeText(box)}\n\n左右: 左右対称に作ってください（片側だけ書いて \`mirror: true\` にしてもかまいません）。\n\n${headWholeText()}` };
  }
  const tpl = byId[id], kept = keptPieces(tpl), made = tpl.pieces.filter(pc => !kept.includes(pc));
  const box = boxOfPieces(made.length ? made : tpl.pieces);
  let pair = isHead(id) && !!tpl.pairs; try { pair ||= !isHead(id) && !!placeOf(tpl).pair; } catch { /* placed by its own rule */ }
  const size = box.getSize(new THREE.Vector3());
  const text = [
    `部位: ${slotName(tpl)}`,
    `収める範囲（パーツの中の座標。ここから大きくはみ出さない）: ${rangeText(box)}（幅 ${r3(size.x)} × 高さ ${r3(size.y)} × 奥行き ${r3(size.z)}）`,
    pair ? '左右: このパーツは左右に 1 つずつ付きます。機体の左（+X 側）に付くものを 1 つだけ作ってください（右は自動で反転します）。+X が外側、−X が体の中心の側です。`mirror` は使わないでください。'
      : '左右: このパーツは体の真ん中に 1 つ付きます。x = 0 が体の中心です。左右対称に作ってください（片側だけ書いて `mirror: true` にしてもかまいません）。',
    recipeText(tpl.id),
    PART_RECIPES[tpl.id]?.mounts && tpl.mounts ? `装備を付ける所（ほかのパーツがここに付きます。この点に面を作ってください）: ${Object.entries(tpl.mounts).map(([k, v]) => `${{ side: '横', top: '上', back: '後ろ', hang: '吊り下げ', root: '付け根', light: '光の出る縁' }[k] ?? k} [${v.map(r3).join(', ')}]`).join('、')}` : '',
    kept.length ? `エディタが自動で付けるブロック（あなたは作らないでください。これに重ねてつなぎます）:\n${kept.filter(drawn).map(pc => `- ${pc.name}（${rangeText(blockBox(pc))}）`).join('\n')}` : '',
    `今のカタログの同じ部位のパーツ「${tpl.name}」の、あなたが作る所に当たるブロック（参考。名前と範囲）:\n${made.filter(drawn).slice(0, 30).map(pc => `- ${pc.name}（${rangeText(blockBox(pc))}）`).join('\n')}`,
  ].filter(Boolean).join('\n\n');
  return { cat: slotName(tpl), text, box: { lo: box.min.toArray(), hi: box.max.toArray() }, pair };
}
/** AI の指定した文字を、今の機体（置いたパーツ 1 つの自由な機体）の面に貼る。面が見つからなかった数を知らせる */
function stickDecals(list) {
  setPose([]);
  for (const g of groups) g.updateWorldMatrix(true, true);
  const meshes = []; groups[0].traverse(o => o.isMesh && meshes.push(o)); for (const h of groups[0].userData.extra.values()) h.traverse(o => o.isMesh && !meshes.includes(o) && meshes.push(o));
  const aim = meshes.filter(m => m.userData.pc && !m.userData.pc.blockout && !m.userData.decal && (m.userData.pc.op ?? 'add') === 'add').map(mesh => ({ mesh, name: mesh.userData.pc.name }));
  let lost = 0;
  for (const d of list) for (const flip of d.mirror ? [false, true] : [false]) {
    const a = aimDecal(d, aim, flip), hd = a && holderOfHit(a.hit.object, groups[0]);
    if (!hd || decalLoad(items).n >= DECAL_MAX) { lost++; continue; }
    const spot = spotOf(a.hit, hd.h, a.dir);
    (items[0].decals ??= []).push({ ...newDecalText(), text: d.text.slice(0, DECAL_TEXT_MAX), size: d.size ?? 0.12, rot: d.rot ?? 0, bold: d.bold !== false, ...(d.color ? { color: d.color } : {}), on: hd.key, p: spot.p, n: spot.n });
  }
  buildDecals(items, groups, scene); save();
  if (lost) note(`貼る文字のうち ${lost} 個は、貼る面が見つかりませんでした。機体を選んで「文字を貼る」で貼れます`, true);
}
/** 今の機体（自由な機体だけ）の、足回り・形態の使い方・貼った文字を、AI の書き方にした物（無ければ null） */
function aiExtra() {
  const out = {}, n = formCount();
  if (adj.drive) out.drive = structuredClone(adj.drive);
  const forms = {};
  for (let f = 2; f <= n; f++) { const kind = formKindOf(adj, f); forms[f] = { when: formWhenNOf(adj, f), ...(kind ? { kind } : {}) }; }
  if (n > 1) out.forms = forms;
  const decals = [];
  items.forEach((it, i) => { for (const d of it.decals ?? []) {
    const h = d.on === 'main' ? groups[i] : groups[i]?.userData.extra.get(d.on); if (d.kind !== 'text' || !h) continue;
    h.updateWorldMatrix(true, false);
    decals.push({ text: d.text, pos: new THREE.Vector3(...d.p).applyMatrix4(h.matrixWorld).toArray(), dir: new THREE.Vector3(...d.n).transformDirection(h.matrixWorld).toArray(), size: d.size, rot: d.rot ?? 0, bold: !!d.bold, color: d.color });
  } });
  if (decals.length) out.decals = decals;
  return Object.keys(out).length ? out : null;
}
const AI = initAi({
  busy,
  partSlots: () => [{ group: '頭', cat: HEAD_WHOLE.cat, id: HEAD_WHOLE.id }, ...[['頭', HEAD], ['上半身', UPPER], ['背中', BACK], ['腕', ARM], ['下半身', LOWER], ['脚', LEG]].flatMap(([group, list]) => {
    const tops = [...new Set(list.map(d => d.cat))].map(cat => tplOf(list, cat, false)).filter(Boolean).map(d => d.id);
    return list.filter(d => !d.user && canAsk(d.id) && (tops.includes(d.id) || SLOT_WORD[d.slot] || d.jet)).map(d => ({ group, cat: slotName(d), id: d.id }));
  }), ...(byId.jet && !BACK.includes(byId.jet) ? [{ group: '背中', cat: '噴射口', id: 'jet' }] : [])],
  /** 使い終わった：チェックが変えた足回りの旗を、今の機体の物に戻す */
  closed: () => { setWheelsDrive(anyWheelsDrive(adj)); setLegsDrive(anyLegsDrive(adj)); },
  partInfo: aiPartInfo,
  /** AI のブロックの形（パーツの中の座標）。ひな形から残すブロックも一緒に（暗く） */
  partView: (list, id, form = 1) => {
    const src = aiDefOf(list, id), n = list.length; src.pieces.forEach((pc, i) => { pc._n = i; });
    const def = form > 1 ? bakeForm({ userParts: { x: src } }, form, formBox).userParts.x : src;
    const out = def.pieces.map(pc => (drawn(pc) && !pc.editorOnly ? { geo: geoOf(def, pc).clone().translate(...(pc.pos ?? [0, 0, 0])), color: pc._n < n ? pc.color : '#3a3f48', metal: pc.metal, rough: pc.rough, glow: pc._n < n && !!pc.glow } : null)).filter(Boolean);
    disposeStale();
    return out;
  },
  /** AI のブロックを確かめる：つながっているか、収める範囲に入っているか、多すぎないか */
  partCheck: (list, id) => {
    const def = aiDefOf(list, id), info = aiPartInfo(id), lines = [], rc = PART_RECIPES[id] ?? {};
    let ok = true;
    const adds = list.filter(p => (p.op ?? 'add') === 'add').length;
    lines.push(`ブロック ${list.length} 個（足す ${adds}・引く ${list.length - adds}）`);
    if (!adds) { ok = false; lines.push('✗ 足すブロックがありません。'); }
    // つながり：AI のブロックと、ひな形から残すブロックを合わせて調べる（パーツの中の座標のまま）
    const flat = pcs => engineParts(pcs.filter(pc => !pc.editorOnly).map(pc => { const { tf, pos, joint, jt, forms, ...rest } = pc; const q = tf ? { pos: (tf.p ?? [0, 0, 0]).map((v, k) => v + (pos?.[k] ?? 0)), rot: (tf.r ?? [0, 0, 0]).map(v => v * Math.PI / 180), scl: tf.s ?? [1, 1, 1] } : { pos: pos ?? [0, 0, 0] }; return { ...rest, kind: pc.kind ?? 'hull', ...q, bone: 'torso', pivot: 'none', mirror: !!pc.mirror }; }));
    XS.load({ parts: flat(def.pieces), role: '' });
    const c = XS.connect('ブロック'); if (!c.ok) ok = false; lines.push(c.text);
    for (let n = 2; n <= formsOf(list); n++) {
      XS.load({ parts: flat(bakeForm({ userParts: { x: structuredClone(def) } }, n, formBox).userParts.x.pieces), role: '' });
      const f = XS.connect('ブロック'); if (!f.ok) ok = false; lines.push(`形態 ${n}：${f.text}`);
    }
    if (rc.head || isWhole(id)) { const eyes = flatEyes(list, false); if (eyes.length) { ok = false; lines.push(`✗ 左右の目（光るブロック）が、平らな正面向きの面にあります：${eyes.join('、')}。上から見て「八」の字になるよう、耳の側へ 25〜40° 回した面に載せてください（+X 側の目は rot の y を 0.4〜0.7 に）。`); } }
    for (const h of rc.clear ?? []) { const who = blockedHole(def, h); if (who) { ok = false; lines.push(`✗ ${h.name}（x ${h.at[0]}・y ${h.at[1]}、半径 ${h.r}、前後に通る）を「${who}」が塞いでいます。`); } else lines.push(`✓ ${h.name}が空いています。`); }
    // 範囲：ひな形の同じ所の箱と比べる
    const box = new THREE.Box3();
    for (const pc of def.pieces.slice(0, list.length)) if (drawn(pc)) for (const g of instGeosOf(def, pc)) { g.computeBoundingBox(); box.union(g.boundingBox); }
    disposeStale();
    if (!box.isEmpty()) {
      const lo = info.box.lo, hi = info.box.hi, axis = ['x', 'y', 'z'], over = [];
      for (let k = 0; k < 3; k++) {
        const tol = Math.max(0.03, (hi[k] - lo[k]) * 0.25), a = box.min.getComponent(k), b = box.max.getComponent(k);
        if (a < lo[k] - tol) over.push(`${axis[k]} の小さい側へ ${r3(lo[k] - a)}`);
        if (b > hi[k] + tol) over.push(`${axis[k]} の大きい側へ ${r3(b - hi[k])}`);
      }
      const size = box.getSize(new THREE.Vector3()), want = new THREE.Vector3(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
      if (over.length) { ok = false; lines.push(`✗ 収める範囲からはみ出しています：${over.join('、')}。今の範囲は ${rangeText(box)}、収める範囲は x ${r3(lo[0])}〜${r3(hi[0])}、y ${r3(lo[1])}〜${r3(hi[1])}、z ${r3(lo[2])}〜${r3(hi[2])}。`); }
      else if (size.x < want.x * 0.4 && size.y < want.y * 0.4 && size.z < want.z * 0.4) { ok = false; lines.push(`✗ 小さすぎます：今の大きさは 幅 ${r3(size.x)} × 高さ ${r3(size.y)} × 奥行き ${r3(size.z)}、収める範囲は 幅 ${r3(want.x)} × 高さ ${r3(want.y)} × 奥行き ${r3(want.z)}。`); }
      else lines.push(`✓ 収める範囲に入っています（今の範囲：${rangeText(box)}）。`);
    }
    return { ok, text: lines.join('\n') };
  },
  /** AI のブロックを、自分のパーツ（★）としてカタログに入れる。機体は変えない */
  takePart: (list, name, id, ai) => {
    const cat = aiPartInfo(id).cat;
    let def;
    if (isWhole(id)) { def = aiHeadDef(list, freeId(), name || 'AI の頭'); registerUser(def); }
    else { const tpl = byId[id]; def = makeUserCopy(tpl, true); def.pieces = aiPieces(list, tpl); }
    def.name = name || `AI の${cat}`; def.from = 'ai'; if (ai) def.ai = ai;
    userParts[def.id] = def; persistUser(); renderCatalog();
    const t = halfOf(def.id); if (TABS.some(x => x[0] === t)) showTab(t);
    note(`「${ownName(def.name)}」をカタログの ${def.cat} に ★ で入れました。押すと機体に付きます（「直す」でパーツエディタ）`);
    return def;
  },
  take: (list, name, role, ai, extra = null) => {
    if (!okToLeave('AI が作った機体にします')) return false;
    // 足回り・形態の使い方は機体の調整（adj）へ、タイヤは部品として、貼る文字は形ができてから面を探して貼る
    const parts = [...settledParts(list), ...tireParts(extra)], more = {}, count = formsOf(list, extra), belts = hasTrackSet(parts);
    for (const [n, d] of Object.entries(extra?.drive ?? {})) setDrive(more, +n, d, belts, count);
    for (const [n, f] of Object.entries(extra?.forms ?? {})) { if (f.when) setFormWhenN(more, +n, f.when); if (f.kind) setFormKind(more, +n, f.kind); }
    const def = openE1(structuredClone(parts), name || 'AI で作った機体', role, more);
    if (ai) { def.ai = ai; persistUser(); }   // 使った AI の名前（機体と一緒に残す）
    if (extra?.decals?.length) stickDecals(extra.decals);
    return true;
  },
});
$('#bAi').onclick = () => AI.open();
// ---- みんなの機体（v2-share.js）：投稿するのは機体の JSON（Ver2 の形）。名前に使えない文字（< > " ' ` と制御文字）は抜いて送る ----
const IMPORT_SAMPLES = ['./samples/wings-import.json'];
// （デカールの画像（PNG の data URL）は切らずにそのまま：central の models.ts cleanUnit が形を確かめて受ける。issue 1751）
const DECAL_IMG = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;
const postText = v => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>"'`]/g, '').slice(0, 120)
  : Array.isArray(v) ? v.map(postText) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'img' && typeof x === 'string' && DECAL_IMG.test(x) ? x : postText(x)])) : v;
// カタログの武器（★ でない物）は番号だけを送るので、テスターの作品から取り込んだ武器には、だれの作品かの記録だけを添える（形は送らない）。
// サーバーが元の作者の許可を確かめる（server/central/partperm.ts）[依頼主 2026-12-27「武器も直して」]
const postDoc = () => {
  const d = structuredClone(unitDoc()); delete d.name;
  for (const it of d.items) {
    const at = byId[it.part], def = byId[at?.src] ?? at;   // （武器の飾りは、元の武器）
    if (def && !def.user && def.by) d.userParts[`by·${def.id}`] = { name: def.name, ref: def.id, by: structuredClone(def.by) };
  }
  return postText(d);
};   // （デカールも載せる：出してよいかは機体の申請の時に、デカールを写した小さな絵で見る [依頼主 2026-12-16「機体申請時に見れるようにすればいいだけでは」]。issue 1751）
/** 取り込んだ形（kind 'mesh'）が中身に入る、置いたパーツ（投稿できない物）：[{ i 番号, game ゲームの武器の模型を写した物だけか }]。サーバー（models.ts cleanUnit）も
 *  中身に mesh があれば断る。「武器」のタブの模型そのまま（直していない物）は番号だけを送るので、ここには入らない（issue 1772） */
const meshItems = () => {
  const own = new Map(Object.entries(usedUser(kept())).map(([id, def]) => [id, (def.pieces ?? []).filter(pc => pc.kind === 'mesh')]).filter(([, ms]) => ms.length));
  return items.flatMap((it, i) => { const ms = it.tmp ? null : own.get(it.part) ?? own.get(byId[it.part]?.src); return ms ? [{ i, game: ms.every(pc => String(pc.mesh).startsWith(GW_PREFIX)) }] : []; });
};
const MESH_NAMES = 8;   // 断りの文に名前を並べる数（残りは数だけ）
const meshProblem = () => {
  const list = meshItems();
  if (!list.length) return '取り込んだ形（.glb）の入った機体は投稿できません。';
  const names = list.slice(0, MESH_NAMES).map(({ i, game }) => `「${i + 1}. ${labelOf(items[i])}」${game ? '（ゲームの武器の模型の写し）' : ''}`).join('、') + (list.length > MESH_NAMES ? ` ほか ${list.length - MESH_NAMES} 個` : '');
  return `取り込んだ形（.glb）の入った機体は投稿できません。入っているパーツ：${names}。外すか、ほかのパーツに替えてください。`
    + (list.some(m => m.game) ? 'ゲームの武器の模型は、「直す」や複製で自分のパーツ（★）にした物だけが投稿できません。「武器」のタブから選んだままの物なら投稿できます。' : '');
};
const xsRole = () => { const r = $('#gameId').value.replace(/^[ab]_/, ''); return ROLES[r] ? r : ''; };
/** 武器だけの作品（置いたパーツが手持ちの武器だけ、「武器を作る」）ならその武器の作ったパーツ、違えば null */
const weaponOnly = () => { const only = kept(); return only.length && only.every(it => byId[it.part]?.tab === 'weapon') ? byId[only[0].part] : null; };
// from：みんなの機体の作者と題（自分の機体なら null）。入っている自分のパーツに、だれのどの機体から来たかを書いてから開く
function openFrom(doc, title, from = null) {
  if (from?.id) doc = { ...doc, lockGlb: String(from.id) };   // （ほかの人の作品：.glb に書き出せない印）
  if (from) for (const def of Object.values(doc.userParts ?? {})) if (def?.id && Array.isArray(def.pieces)) {
    const mark = shapeMark(def), had = Object.values(userParts).find(u => !u.by && (u.id === def.id || u.name === def.name) && shapeMark(u) === mark);
    stampFrom(def, from, !!had);
  }
  openDoc(doc, title); note(`「${ownName(title)}」を開きました（このブラウザにはまだ保存していません。「保存」で残せます）`);
}
const SHARE = initShare({
  busy, okToLeave, kinds: { ...ROLES, weapon: '武器', ...Object.fromEntries(Object.entries(VEHICLES).map(([k, v]) => [k, v.name])) }, ships: Object.keys(VEHICLES), doc: postDoc, name: () => unitName, thumb: () => unitThumb(),
  // 武器だけの作品（置いたパーツが手持ちの武器だけ、「武器を作る」）は用途「weapon」で出す：みんなの機体の「武器」のタブに並び、
  // ゲームの「みんなの機体からスキンを選ぶ」（XS のスキン）には出ない（issue 1102）
  // 艦（戦艦・強襲艦）は用途にその種類（battleship・assault）を入れる：みんなの機体の「艦」のタブに並び、XS のスキンの一覧には出ない
  // [依頼主 2026-12-06 つばさんが「艦は「みんなの機体」にはまだ投稿できません。」で断られた]
  role: () => shipKind() || (weaponOnly() ? 'weapon' : xsRole()),
  xsRole: () => xsRole(),
  problem: () => {
    if (!kept().length) return 'パーツが無いので投稿できません。';
    const text = JSON.stringify(postDoc());
    if (text.includes('"kind":"mesh"')) return meshProblem();
    if (text.length > 4000000) return `機体のデータが大きすぎます（${Math.round(text.length / 1000)} KB。4000 KB まで）。自分で作ったパーツの形のデータが入るので、作ったパーツを減らしてください。`;
    return '';
  },
  // 投稿できない理由のパーツ（取り込んだ形の入った物）を選ぶ：番号の並びと、その全部を選ぶ手（issue 1772）
  badParts: () => meshItems().map(m => m.i),
  pickParts: ix => { if (PE.active() || !ix.length) return; picked = ix.filter(i => items[i]); selected = picked[0] ?? -1; if (selected >= 0) showTab(halfOf(items[selected].part)); attachGizmo(); renderList(); fillFields(); if (picked.length) flash(picked); },
  // つながりと関節（「チェックだけする」と同じ調べ方）
  check: async onStep => {
    // 艦：骨も関節も無いので、つながりだけ（「ゲーム用に書き出す」の艦と同じ調べ方）
    const ship = shipKind();
    if (ship) {
      const X = await editorWorker();
      X.load({ parts: [], ai: '', role: ship });
      await X.applyUnit(structuredClone(unitDoc()));
      const conn = X.connect('部品');
      return { ok: conn.ok, text: `${VEHICLES[ship].name}として調べました
${conn.text}` };
    }
    // 武器だけの作品（置いたパーツが手持ちの武器だけ、「武器を作る」）：機体のつながり・関節ではなく、武器として書き出して点と形態 2 を見る
    const wdef = weaponOnly();
    if (wdef) {
      const r = await onEngine(() => exportWeaponGlb(wdef, 'check')), p = r.report;
      const lines = [`武器だけの作品として調べました：握りから先まで ${p.len.toFixed(2)} m・三角形 ${p.tris.toLocaleString()}`,
        p.muzzles > 1 ? `銃口の点 ✓（${p.muzzles} つ。1 発ごとに順に出る）` : p.muzzle ? '銃口の点 ✓' : '銃口の点なし（格闘の武器なら要りません）',
        ...(p.form2 ? [p.form2.ok ? '形態 2（変形）✓' : `形態 2（変形）✗ ${p.form2.why}`] : [])];
      return { ok: !p.form2 || p.form2.ok, text: lines.join(String.fromCharCode(10)) };
    }
    const id = $('#gameId').value, X = await editorWorker();
    const w = await (await fetch(`./samples/weapons-${id[0] === 'b' ? 'b' : 'a'}.json`)).json();
    const own = ownsWeapon();
    X.load({ parts: own || clawHands() ? [] : w.parts, ai: '', role: id.replace(/^[ab]_/, '') });
    await X.applyUnit(structuredClone(unitDoc()), { weaponHand: w.hand_r });
    const r = await X.reportAsync(id, onStep);
    return { ok: r.ok, text: `${$('#gameId').selectedOptions[0].textContent} として調べました\n${r.conn}\n${r.joint}` };
  },
  openUnit: openFrom,
  openScene: (parts, title, role, ai, from = null) => { const def = openE1(parts, title, role); if (from?.id) { lockGlb = String(from.id); persist(); } if (from && def) stampFrom(def, from); if (ai) def.ai = ai; if (ai || from) { persistUser(); renderCatalog(); } },
});
$('#bShare').onclick = () => { if (!busy()) SHARE.open(); };
// ?share：開いたときに「みんなの機体」の一覧を出す（ゲームのロビーのコミュニティから直接開く入口、issue #259）
if (new URLSearchParams(location.search).has('share')) SHARE.open();
// ---- ゲームのスキンにする（issue #259 の 2）：?skin=<id>&as=<種別>&reply=<ゲームのページの origin> で、ゲームのページの中の見えない窓として開かれる。
// みんなの機体のその 1 つを開き、「ゲーム用に書き出す」と同じ exportGame で .glb を作って、親のページ（ゲーム）へ postMessage で渡す。
// 渡す物：{ xsskin: 'step', done, total } 関節を調べている途中 → { xsskin: 'glb', glb (ArrayBuffer), purged (ArrayBuffer、「パージで外れる」の部品が
// ある時だけ：それを除いた姿、ゲームはパージの後にこちらを着る), form (ArrayBuffer、形態 2 がある時だけ：その姿), title, floating, loose } か { xsskin: 'error', error }
if (SKIN_MODEL && window.parent !== window) (async () => {
  const q = new URLSearchParams(location.search), as = q.get('as') ?? '', to = q.get('reply') ?? '';
  const send = (m, tr) => { try { window.parent.postMessage(m, /^https?:\/\/[^/]+$/.test(to) ? to : '*', tr); } catch { /* the game's page went */ } };
  try {
    if (!/^[ab]_(raid|heavy|support|sniper|artillery_leg|artillery)$/.test(as)) throw new Error('この種別の機体は書き出せません。');
    const r = await (await fetch(`${SHARE.central}/api/models/${encodeURIComponent(SKIN_MODEL)}`)).json();
    const title = String(r.model?.title ?? '');
    if (r.unit) openDoc(r.unit, title);
    else if (Array.isArray(r.scene)) openE1(r.scene, title, r.model?.role ?? '');
    else throw new Error(r.error || 'この機体は開けません（形が分かりません）。');
    if (JSON.stringify(unitDoc()).includes('"kind":"mesh"')) for (let i = 0; i < 300 && !kept().every(it => (byId[it.part]?.pieces ?? []).every(pc => pc.kind !== 'mesh' || MESHES.has(pc.mesh))); i++) await new Promise(ok => setTimeout(ok, 100));
    // 形態 2 のある機体は、その姿も同じ骨・床・高さで焼いて渡す（form）：ゲームは AXIS の間（変形できる XS は飛行形態の間）その姿へ動かす（issue 932）
    const out = await exportGame(as, (done, total) => send({ xsskin: 'step', done, total }), formCount() > 1 ? { form: 2 } : {});
    const bytes = (b64) => { const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8.buffer; };
    const glb = bytes(out.glb), purged = out.purged ? bytes(out.purged) : undefined, form = out.form ? bytes(out.form) : undefined;
    send({ xsskin: 'glb', glb, purged, form, title, floating: out.floating.length, loose: out.loose.length }, [glb, ...purged ? [purged] : [], ...form ? [form] : []]);
  } catch (e) { send({ xsskin: 'error', error: String(e?.message ?? e) }); }
})();
$('#bFire').onclick = () => testFire(null);
renderForms();
// ---- スマホ：下のタブで、下に出す欄を選ぶ（パーツ＝左の欄、調整＝右の欄、3D だけ）。広い画面では使わない（CSS が無視する）----
function setSheet(k) { document.body.dataset.sheet = k; for (const b of document.querySelectorAll('#mnav button')) b.classList.toggle('on', b.dataset.sheet === k); }
for (const b of document.querySelectorAll('#mnav button')) b.onclick = () => setSheet(b.dataset.sheet);
setSheet('parts');
// ---- 作り方（手順）----
$('#bHow').onclick = () => { $('#howBox').hidden = false; };
$('#howClose').onclick = () => { $('#howBox').hidden = true; };
$('#howBox').addEventListener('pointerdown', e => { if (e.target === $('#howBox')) $('#howBox').hidden = true; });
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#howBox').hidden) $('#howBox').hidden = true; });
$('#howCheck').onclick = () => { $('#howBox').hidden = true; const d = $('#bCheck').closest('details'); if (d) d.open = true; $('#bCheck').click(); $('#bCheck').scrollIntoView({ block: 'center' }); };
// ---- 新しい版の知らせ：公開のとき BUILD がコミットの番号に書き換わる（.github/workflows/xs-editor-publish.yml）。version.json と違えば、読み直しをすすめる ----
const BUILD = '7160719';
let newBuild = null;
$('#appTitle').title = `版: ${BUILD}`;
async function checkUpdate() {
  if (BUILD === 'dev' || newBuild) return;
  try {
    const j = await (await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' })).json();
    if (j?.build && j.build !== BUILD) { newBuild = j.build; $('#updBar').hidden = false; }
  } catch { /* offline or no version file */ }
}
$('#updGo').onclick = () => { save(); location.replace(`${location.pathname}?v=${encodeURIComponent(newBuild)}${location.hash}`); };
$('#updLater').onclick = () => { $('#updBar').hidden = true; };
setTimeout(checkUpdate, 3000);
setInterval(checkUpdate, 30 * 60 * 1000);
// 部位を選んであれば、その部位のパーツを作る画面として開く（AI に頼めない部位なら、画面の中で選び直す）
$('#bAiPart').onclick = () => { const id = $('#newPartSel').value; AI.openPart(id && canAsk(id) ? id : ''); };
/** 機体エディタ（1）の部品の並びを、機体として開く */
function openE1(parts, name, role = '', more = {}) {
  const def = freeDef(freeId(), name || '機体エディタ 1 の機体', parts, { role, from: 'e1' });
  openFree(def, name, more);
  ensureMeshes(def.pieces.filter(p => p.kind === 'mesh').map(p => p.mesh));
  note(`「${ownName(def.name)}」を開きました（部品 ${def.pieces.length} 個）`);
  return def;
}
/** 機体エディタ（1）の部品の並びから、頭だけをカタログの頭のタブへ入れる（機体は変えない） */
function takeHead(parts, name) {
  const h = headOf(parts, p => blockBox(blockOf(p)));
  if (!h) { note('この機体には、頭の部品がありません（名前に 頭・首・目・バイザー・アンテナ などが付く部品、または付く骨を「頭」にした部品）', true); return null; }
  const def = freeDef(freeId(), `${name}の頭`, h.parts, { tab: 'head', from: 'e1' });
  def.bottom = Math.round(h.bottom * 1e4) / 1e4;
  keepUser(def);
  note(`「${ownName(def.name)}」（部品 ${def.pieces.length} 個）を、カタログの「頭」のタブに ★ で入れました。機体は変えていません（付けるには、カタログで押す）`);
  return def;
}
/** 「開く」の画面の中：機体エディタ 1 に残っているもの */
function renderE1(box) {
  const list = e1Sources();
  const sec = document.createElement('div');
  sec.innerHTML = `<h2>機体エディタ 1・頭の道具に残っているもの <span class="hint">このブラウザの中。${list.length} 件</span></h2>` + (list.length
    ? `<div class="svcells">${list.map((s, i) => `<div class="svcell" data-e1="${i}">${s.thumb ? `<img src="${s.thumb}" alt="">` : ''}<div class="nm" translate="no" title="${esc(s.name)}">${esc(s.name)}</div><div class="hint">${s.kind === 'model' ? `部品 ${s.parts.length} 個` : `頭のパーツ ${s.items.length} 個`}</div>
        <div class="bar">${s.kind === 'model' ? '<button class="small acc" data-act="unit" title="この機体を、今の機体として開く">機体として開く</button><button class="small" data-act="head" title="頭の部品だけを、カタログの頭のタブに入れる（機体は変えない）">頭だけ取り込む</button>' : '<button class="small acc" data-act="asm" title="この頭を、今の機体の頭にする（今の頭と入れ替わる）">今の機体の頭にする</button>'}</div></div>`).join('')}</div>`
    : '<div class="hint">見つかりません（機体エディタ 1 を、このブラウザ・同じアドレスで使ったときのデータが出ます）。ファイルに書き出してあるものは、上の「ファイルから開く」で開けます</div>');
  box.appendChild(sec);
  // 見本の機体（機体エディタ 1 に入っていた見本。samples/xs-samples.json）
  const sm = document.createElement('div');
  sm.innerHTML = '<h2>見本の機体 <span class="hint">機体エディタ 1 に入っていた見本</span></h2><div class="svcells" id="svSamples"><span class="hint">読み込み中…</span></div>';
  box.appendChild(sm);
  fetch('./samples/xs-samples.json').then(r => r.json()).then(d => {
    const el = sm.querySelector('#svSamples'); if (!el.isConnected) return;
    el.innerHTML = d.samples.map((s, i) => `<div class="svcell" data-sm="${i}"><div class="nm">${esc(s.name)}</div><div class="hint">部品 ${s.parts.length} 個</div><div class="bar"><button class="small acc" data-act="unit">機体として開く</button><button class="small" data-act="head">頭だけ取り込む</button></div></div>`).join('');
    for (const cell of el.querySelectorAll('[data-sm]')) {
      const s = d.samples[+cell.dataset.sm];
      cell.querySelector('[data-act=unit]').onclick = () => { if (busy() || !okToLeave(`「${s.name}」を開きます`)) return; openE1(structuredClone(s.parts), s.name, s.role); $('#saveBox').hidden = true; };
      cell.querySelector('[data-act=head]').onclick = () => { if (busy()) return; if (takeHead(structuredClone(s.parts), s.name)) { $('#saveBox').hidden = true; showTab('head'); } };
    }
  }).catch(() => { const el = sm.querySelector('#svSamples'); if (el) el.innerHTML = '<span class="hint">見本を読めませんでした</span>'; });
  // ゲームの今の形（tools/xs-models/units の写し samples/game-units.json、tools/genunitsamples.ts が作る）を陣営・兵科で分けて並べる（issue #676）
  const gu = document.createElement('div');
  gu.innerHTML = '<h2>見本の機体：ゲームの今の形 <span class="hint">ゲームで使っている形。型違いの機体の多くは、ここの形に色だけ変えて出ている</span></h2><div id="svGameUnits"><span class="hint">読み込み中…</span></div>';
  box.appendChild(gu);
  fetch('./samples/game-units.json').then(r => r.json()).then(d => {
    const el = gu.querySelector('#svGameUnits'); if (!el.isConnected) return;
    const groups = [];
    for (const s of d.samples) { const k = `${s.factionName}・${s.roleName}`; let g = groups.find(x => x.k === k); if (!g) groups.push(g = { k, list: [] }); g.list.push(s); }
    el.innerHTML = groups.map(g => `<h3 class="hint">${esc(g.k)}</h3><div class="svcells">${g.list.map(s => `<div class="svcell" data-gu="${d.samples.indexOf(s)}"><div class="nm" title="${esc(s.name)}">${esc(s.name)}</div><div class="hint" title="${esc(s.note)}">${s.note ? esc(s.note) : `部品 ${s.doc.items.length} 個`}</div><div class="bar"><button class="small acc" data-act="unit">機体として開く</button></div></div>`).join('')}</div>`).join('');
    for (const cell of el.querySelectorAll('[data-gu]')) {
      const s = d.samples[+cell.dataset.gu];
      // （みんなの機体から取り込んだ形（doc.from）は、みんなの機体から開いた時と同じに、作者の記録と .glb に書き出せない印を付ける
      //  [依頼主 2026-12-27「両方直して」]。作者を確かめられない時は開かない）
      const btn = cell.querySelector('[data-act=unit]');
      btn.onclick = async () => {
        if (busy()) return;
        btn.disabled = true;
        try {
          const from = s.doc.from?.share ? await SHARE.originOf(s.doc.from.share) : null;
          if (busy() || !okToLeave(`「${s.name}」を開きます`)) return;
          openFrom(structuredClone(s.doc), s.name, from); $('#saveBox').hidden = true;
        } catch (e) { note('開けません：' + e.message, true); alert('開けません：' + e.message); } finally { btn.disabled = false; }
      };
    }
  }).catch(() => { const el = gu.querySelector('#svGameUnits'); if (el) el.innerHTML = '<span class="hint">ゲームの形を読めませんでした</span>'; });
  // 艦：ゲームの今の艦（見本）から始めるか、箱から作る
  const sh = document.createElement('div');
  sh.innerHTML = '<h2>艦（戦艦・強襲艦） <span class="hint">ゲームの艦の形を作る。骨や関節の無い 1 つの形で、艦として書き出す</span></h2><div class="svcells" id="svShips"><span class="hint">読み込み中…</span></div>';
  box.appendChild(sh);
  Promise.all([fetch('./ship-samples.json').then(r => r.json()).then(d => d.samples.map(s => ({ ...s, parts: s.parts.map(shipPart) }))), fetch('./samples/ship-assault.json').then(r => r.json()).then(d => d.samples)]).then(([a, b]) => {
    const el = sh.querySelector('#svShips'); if (!el.isConnected) return;
    const list = [...a, ...b, ...Object.entries(VEHICLES).map(([k, v]) => ({ name: `${v.name}を箱から作る`, role: k, blank: true }))];
    el.innerHTML = list.map((s, i) => `<div class="svcell" data-sh="${i}"><div class="nm">${esc(s.name)}</div><div class="hint">${s.blank ? `長さ ${VEHICLES[s.role].len} m・幅 ${VEHICLES[s.role].width} m の箱と艦橋` : `${VEHICLES[s.role].name}・部品 ${s.parts.length} 個`}</div><div class="bar"><button class="small acc">${s.blank ? '箱から作る' : '艦として開く'}</button></div></div>`).join('');
    for (const cell of el.querySelectorAll('[data-sh]')) {
      const s = list[+cell.dataset.sh];
      cell.querySelector('button').onclick = () => { if (busy() || !okToLeave(`「${s.name}」を開きます`)) return; $('#saveBox').hidden = true; openShip(s.blank ? blankShip(s.role) : structuredClone(s.parts), s.blank ? `新しい${VEHICLES[s.role].name}` : s.name, s.role, s.hit); };
    }
  }).catch(() => { const el = sh.querySelector('#svShips'); if (el) el.innerHTML = '<span class="hint">艦の見本を読めませんでした</span>'; });
  // 取り込みの見本：外で作った形（.glb）を取り込んで関節で切り分けた機体（形はパックで配る：samples/*.xsmesh）
  const im = document.createElement('div');
  im.innerHTML = '<h2>取り込みの見本 <span class="hint">3D 生成 AI などで作った形を取り込んで、関節で切り分けた機体（骨に合わせて曲がるスキン）</span></h2><div class="svcells" id="svImports"><span class="hint">読み込み中…</span></div>';
  box.appendChild(im);
  Promise.all(IMPORT_SAMPLES.map(url => fetch(url).then(r => r.json()).then(d => ({ ...d, url })))).then(list => {
    const el = im.querySelector('#svImports'); if (!el.isConnected) return;
    el.innerHTML = list.map((s, i) => `<div class="svcell" data-im="${i}"><div class="nm">${esc(s.name)}</div><div class="hint">取り込んだ形 1 個（初めて開くときに形を読み込む：約 2.4 MB）</div><div class="bar"><button class="small acc">機体として開く</button></div></div>`).join('');
    for (const cell of el.querySelectorAll('[data-im]')) {
      const s = list[+cell.dataset.im], b = cell.querySelector('button');
      b.onclick = async () => {
        if (busy() || !okToLeave(`「${s.name}」を開きます`)) return;
        b.disabled = true; b.textContent = '形を読み込んでいます…';
        try {
          await installPack(new URL(s.mesh, new URL(s.url, location.href)).href, s.meshId);
          openE1([{ ...DEFAULTS, ...structuredClone(s.part), mesh: s.meshId }], s.name, s.role);
          $('#saveBox').hidden = true;
        } catch (e) { b.disabled = false; b.textContent = '機体として開く'; note('開けません：' + (e?.message ?? e), true); }
      };
    }
  }).catch(() => { const el = im.querySelector('#svImports'); if (el) el.innerHTML = '<span class="hint">取り込みの見本を読めませんでした</span>'; });
  for (const cell of sec.querySelectorAll('[data-e1]')) {
    const s = list[+cell.dataset.e1], on = (act, fn) => { const b = cell.querySelector(`[data-act=${act}]`); if (b) b.onclick = fn; };
    on('unit', () => { if (busy() || !okToLeave(`「${ownName(s.name)}」を開きます`)) return; try { openE1(structuredClone(s.parts), s.name, s.role); $('#saveBox').hidden = true; } catch (e) { note('開けません：' + e.message, true); } });
    on('head', () => { if (busy()) return; try { if (takeHead(structuredClone(s.parts), s.name)) { $('#saveBox').hidden = true; showTab('head'); } } catch (e) { note('取り込めません：' + e.message, true); } });
    on('asm', () => { if (busy()) return; replaceHalf('head', s.items.map(it => asHead(structuredClone(it)))); $('#saveBox').hidden = true; note(`${ownName(s.name)}を、今の機体の頭にしました（↶ 戻すで戻せます）`); });
  }
}

// ---- 起動 ----
// 最初から入っている武器（陣営ごとの強襲の 1 式）。保存した機体が持っていることがあるので、機体を読む前に目次へ入れる
for (const [f, id, name] of [['a', 'w·a', '連合の強襲の 1 式（ライフルとバズーカ）'], ['b', 'w·b', 'GIO の強襲の 1 式（ライフルとバズーカ）']]) {
  try {
    const w = await (await fetch(`./samples/weapons-${f}.json`)).json();
    registerUser({ ...freeDef(id, name, w.parts, { tab: 'weapon', from: 'sample' }), cat: WEAPON_CAT, user: false, hand: w.hand_r });
  } catch (e) { console.warn('weapons', f, e); }
}
// 自分のモデルとして書き出す武器（ゲームが手に持たせる 1 つの形。samples/w_<陣営>_<形の名前>.json）。def.shape が、ゲームでの形の名前
// （テスターの作品から取り込んだ武器は samples/w-index.json：tools/sharewpn.ts が足す）
const W_TAKEN = await fetch('./samples/w-index.json').then(r => (r.ok ? r.json() : []), () => []).catch(() => []);
// 武器のうち「みんなの機体」の作品から取り込んだ物の、元の作者（samples/w-from.json、tools/weaponfrom.ts が作る）。カタログの武器に出どころとして付ける
const W_FROM = await fetch('./samples/w-from.json').then(r => (r.ok ? r.json() : {}), () => ({})).catch(() => ({}));
const fromWork = (id, file) => {
  const f = W_FROM[file], def = byId[id]; if (!f || !def || def.user) return;
  const at = { id: f.p, pieces: def.pieces, by: structuredClone(f.by ?? []) };
  stampFrom(at, f); def.by = at.by;
};
for (const file of ['w_a_machine_gun', 'w_b_machine_gun', 'w_a_beam_rifle', 'w_a_beam_rifle_f1', 'w_b_beam_rifle', 'w_a_beam_shotgun', 'w_b_beam_shotgun', 'w_a_charge_rifle', 'w_b_charge_rifle', 'w_a_bazooka', 'w_b_bazooka', 'w_a_sniper_rifle', 'w_b_sniper_rifle', 'w_a_charge_sniper', 'w_b_charge_sniper', 'w_a_beam_sniper', 'w_b_beam_sniper', 'w_a_repair_torch', 'w_b_repair_torch', 'w_a_knife', 'w_b_knife', 'w_a_saber', 'w_b_saber', 'w_a_aqua_beam', 'w_b_aqua_beam', 'w_a_harpoon', 'w_b_harpoon', 'w_a_aqua_charge', 'w_b_aqua_charge', 'w_a_aqua_missile', 'w_b_aqua_missile', 'w_b_heat_axe', ...W_TAKEN]) {
  try {
    const w = await (await fetch(`./samples/${file}.json`)).json();
    // テスターの作品から取り込んだ武器（tools/sharewpn.ts）：作品の武器の自分のパーツ（形態・点のまま）を src に持つ
    if (w.src?.pieces) registerUser({ ...w.src, id: `w·${file.slice(2)}`, name: w.name, cat: WEAPON_CAT, user: false, free: true, half: 'free', tab: 'weapon', hand: w.hand_r, shape: w.shape, faction: w.faction });
    else registerUser({ ...freeDef(`w·${file.slice(2)}`, w.name, w.parts, { tab: 'weapon', from: 'sample' }), cat: WEAPON_CAT, user: false, hand: w.hand_r, shape: w.shape, faction: w.faction });
    fromWork(`w·${file.slice(2)}`, file);
  } catch (e) { console.warn('weapon', file, e); }
}
// ゲームにもうある武器の模型そのまま（issue 1101：samples/gw-index.json、tools/gameweaponparts.ts。上のブロックの形の元が無い物）。
// 取り込んだ形のブロック 1 つ（形は選んだ時に模型から作る：meshparts.js gameWeaponMesh）。握る所が原点なので def.hand は [0, 0, 0]
// （置くと seatWeapons が今の右手へ動かす。見本の武器 samples/w_*.json の hand_r と同じ）
for (const w of (await fetch('./samples/gw-index.json').then(r => (r.ok ? r.json() : null), () => null).catch(() => null))?.weapons ?? []) {
  const id = `w·gw·${w.file.slice(2)}`;
  if (byId[id]) continue;
  registerUser({ ...freeDef(id, w.name, [{ name: `${w.name}・模型`, kind: 'mesh', mesh: `${GW_PREFIX}${w.file}.${w.v}`, bone: 'fore', color: '#ffffff', metal: 0.4, rough: 0.5, pos: [0, 0, 0] }], { tab: 'weapon', from: 'game' }),
    cat: WEAPON_CAT, user: false, hand: [0, 0, 0], shape: w.shape, faction: w.faction });
  fromWork(id, w.file);
}
// 置き場（IndexedDB）を開く。前の置き場（localStorage）に残っていた機体・パーツは、ここで移る
const stored = await Store.open();
loadUser();
fillNewPartSel(); newPartReady();
renderCatalog();
showTab(tab);
if (!load()) items = tidy(structuredClone(Object.values(SAMPLES)[0]));
// （全身が 1 つの形の機体＝艦・機体エディタ 1 の機体・AI の機体には足さない。足すと、開き直すたびに艦の中へ XS の体が入り、艦でなくなっていた）
if (!items.some(it => byId[it.part]?.free && !byId[it.part].tab)) {
  if (!items.some(it => halfOf(it.part) === 'head')) items.push(...tidy(structuredClone(Object.values(HEAD_SAMPLES)[0])));   // 頭が無ければ見本の頭を足す
  if (!items.some(it => halfOf(it.part) === 'upper')) items.push(...tidy(adjusted(structuredClone(Object.values(UPPER_SAMPLES)[0]))));   // 上半身が無ければ標準の上半身を足す
  if (!items.some(it => halfOf(it.part) === 'arm')) items.push(...tidy(adjusted(structuredClone(Object.values(ARM_SAMPLES)[0]))));   // 腕・脚も同じ
  if (!items.some(it => halfOf(it.part) === 'leg')) items.push(...tidy(structuredClone(Object.values(LEG_SAMPLES)[0])));
}
showAdj();
showPaint();
setView('threeq');
rebuild();
save();
showUnitName();
requestAnimationFrame(tick);
// 確かめるための出口（画面の外から、置いた部品と視点を見る）
// 言語を替える時（ページを読み直す）：今の機体は残してから。作っている途中のパーツ（まだカタログに入っていない）は消えるので聞く（控えがあれば、読み直した後に続きから開ける）
if (globalThis.XSI18N) XSI18N.leave = () => { persist(); return !items.some(it => it.tmp) || !!work?.has() || confirm('作っている途中のパーツは、まだ保存されていません。言語を替えると、ページを読み直すので消えます。替えますか？'); };
window.__asm = { postDoc: () => postDoc(), aiExtra: () => aiExtra(), place: id => place(byId[id]), midDocAt: (k, n) => midDocAt(k, n), bodyType: { apply: k => applyBodyType(BODY_TYPES[k]), neckBaseY, adj: () => adj }, exportWeaponGlb, weaponDoc, ship: { kind: () => shipKind(), open: openShip, exportShip, guides: () => guideGroup.children.length, shipPart }, saves: { store: Store, stored, readSaves, saveUnit, openFile, dirty, name: () => unitName, id: () => saveId, openE1, takeHead, e1Sources, importGlb }, MESHES, renderer, scene, camera, orbit, root, items: () => items, groups: () => groups, paint: () => paint, editorParts, exportGame, crossCuts: async () => { const X = await editorWorker(); await X.applyUnit(structuredClone(unitDoc())); return X.crossCuts(); }, reCuts: async () => { const X = await editorWorker(); await X.applyUnit(structuredClone(unitDoc())); return X.reCuts(); }, unitDoc: () => unitDoc(), pe: PE, gizmo, select, selectOne, picked: () => picked, pivot, groupPicked, ungroupPicked, mergePicked, toWeaponPicked, postRole: () => shipKind() || (weaponOnly() ? 'weapon' : xsRole()), mergeOrForce, forceChanges, undo, userParts, byId, jointMark, jointLinks, headJ, pivotAt: k => (k.startsWith('wrist_') ? [wristPivot(k.slice(-1))] : pivotJoints(k).map(j => j.at.slice())), pivotWorld: k => { root.updateMatrixWorld(true); return pivotJoints(k).map(j => j.outer.getWorldPosition(new THREE.Vector3()).toArray()); }, pivotMark: () => pivotMark.parent ? pivotMark.getWorldPosition(new THREE.Vector3()).toArray() : null,
  barrelPivot: k => { const c = barrelPivotAt(k); if (!c) return null; root.updateMatrixWorld(true); return c.applyMatrix4(torsoJ.inner.matrixWorld).toArray(); }, barrelMeshes: k => (barrelBoxes(), barrelCache.meshes[k] ?? []) };   // （砲身のつまみ、issue 1903：回る点（世界の座標）と回る部品）
/** 前のページがパーツエディタの途中で終わっていたら、続きから再開するか尋ねる（issue 2122）。「再開しない」は控えだけを捨てる：直したパーツは
 *  前からカタログに ★ 付きで残っている。Esc で閉じた時は控えを残し、次に開いた時にまた尋ねる */
async function askWork() {
  const left = await work?.left();
  if (!left || PE.active()) return;
  const { key, rec } = left, box = $('#workBox');
  $('#workName').textContent = `「${ownName(rec.def.name)}」 ${new Date(rec.at).toLocaleString()}`;
  box.returnValue = '';
  box.onclose = () => {
    if (box.returnValue === 'no') { void work.drop(key); note('控えを捨てました'); return; }
    if (box.returnValue !== 'go' || PE.active()) return;
    const def = rec.def;
    if (byId[def.id]?.user) unregisterUser(def.id);
    registerUser(def); userParts[def.id] = def;
    selected = -1; picked = []; gizmo.detach();
    PE.resume(def, rec);   // （ここで、このページの控えに書き写る）
    void work.drop(key);
    persistUser(); renderCatalog();
  };
  box.showModal();
}
// （機体ファイルや「みんなの機体」を開きに来た時は尋ねない。控えは残る。隠れたタブでは、見えるようになってから尋ねる）
{ const q = new URLSearchParams(location.search); if (!q.has('unit') && !q.has('share')) requestAnimationFrame(() => requestAnimationFrame(() => void askWork())); }
// ?unit=<機体ファイル（この画面からの相対パス）>：開いたときにその機体を読み込む（試作を見せる用。&save=<名前> を付けると「つづきから」の保存を別の場所にする）
{
  const u = new URLSearchParams(location.search).get('unit');
  if (u && /^[\w./-]+\.json$/.test(u) && !u.includes('..')) fetch(u, { cache: 'reload' }).then(r => (r.ok ? r.text() : Promise.reject(new Error(String(r.status))))).then(t => { $('#paste').value = t; $('#bApply').click(); }).catch(e => note(`機体ファイルを読めません：${u}（${e.message}）`, true));
}
