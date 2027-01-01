// 自由な部品：機体エディタ（index.html。捨てる予定）の形式の部品を、機体エディタ Ver2 のパーツとして持つ。
// 機体エディタの機体 = 部品の並び { name, kind (extrude / lathe / hull / mesh), op, color, mirror, pts, depth, …, bone, pivot, team, glow, pos, rot（ラジアン）, scl }。
// Ver2 では、その並びをそのまま 1 つの「自分のパーツ」（def.free = true）のブロックにする：
//   ブロック = 機体エディタの部品。置き方だけ tf { p: pos, r: rot（度）, s: scl } に直す。ほかの項目（名前・骨・回転の中心・色・陣営色…）はそのまま
//   引くブロックは、一覧で自分より上のブロックを削る（機体エディタと同じ決まり）。左右ミラーは、パーツの x = 0（= 機体の真ん中）で反転
//   付く骨は、機体エディタと同じ決まり（部品の名前から。指定があればそれ）。左右は、その形の真ん中の x で決まる
// 置いたパーツ（item）が動かしていなければ、書き出しでは元の部品の並びにそのまま戻す（機体エディタで書き出すのと同じ形になる）。
import * as THREE from 'three';
import { rotMatrix } from './xsasm.js';

const D = Math.PI / 180;
const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
/** 機体エディタの部品の、形の項目の既定値（保存された機体はぜんぶ持っている。AI が書いた機体は省いていることがある） */
export const E1 = { kind: 'extrude', op: 'add', color: '#c3c9d2', mirror: false, pts: rect(0.8, 0.8), depth: 0.4, bevel: 0.04, bevelSegs: 1, corner: 0, cornerSegs: 1, taper: 1, tiltY: 0, ridge: 0,
  segments: 24, arrayCount: 1, arrayStep: [0, 0.15, 0], metal: 0.55, rough: 0.38, blockout: false, bone: 'auto', team: false, glow: null, pivot: 'auto', noHit: false, noHeight: false, gun: null, opacity: null, side: null, top: null, planes: null };

// ---- 付く骨・回転の中心（機体エディタと同じ決まり） ----
// （cannon_l・cannon_r：砲身1（左）・砲身2（右）の骨を、真ん中から左右の自動の分け方によらず選ぶ。issue 1743。書き出しは xsengine.js barrelSide）
export const BONE_CHOICES = { auto: '自動（名前から）', head: '頭', torso: '胴', hips: '腰', arm: '腕（肩〜ひじ）', shoulder: '肩アーマー（肩関節で回る。動きの指定が無ければ上腕と一緒）', elbow: 'ひじの節（2 重関節）', fore: '前腕・手', leg: '太もも', knee: 'ひざの節（2 重関節）', shin: 'すね', foot: '足（足首から下）', cannon: '大砲の砲身', cannon_l: '砲身1（左。モーションで回せる。左右ミラーの写しは砲身2）', cannon_r: '砲身2（右。モーションで回せる。左右ミラーの写しは砲身1）', track: '履帯（その履帯の骨。モーションで回せる）', tire: 'タイヤ（装輪式の時、そのタイヤの骨で回る）', wing: '翼（背中・ゲームが開く）', skirt: 'スカート（腰の蝶番・脚に押されて開く）' };
export const PIVOT_CHOICES = { auto: '自動（名前から）', none: 'なし', head: '頭', torso: '胴', arm: '腕（肩）', fore: '前腕（ひじ）', leg: '太もも（股関節）', shin: 'すね（ひざ）', cannon: '大砲（付け根）', skirt: 'スカート（蝶番）' };
const BONE_RULES = [
  ['hips', /キャタピラ|履帯|車体|転輪|起動輪|誘導輪/],
  ['torso', /ウイング|付け根|バックパック|フィン|ロッド|背中|レーダー|ミサイル|ブースター/],
  ['head', /頭|^首|目|バイザー|トサカ|顔|ヘルメット|ほほ|耳|カメラ|アンテナ|額/],
  ['shin', /すね|ふくらはぎ|ひざ|足首/],
  ['foot', /足|つま先|かかと|靴底/],
  ['leg', /太もも|股関節/],
  ['fore', /前腕|手|指|ライフル|銃|マガジン|マズル|パイル|杭|シールド|バズーカ/],
  ['arm', /肩|腕|ひじ/],
  ['hips', /腰|股|スカート/],
];
const PIVOT_RULES = [['arm', /肩関節/], ['fore', /^ひじ$|ひじ関節/], ['leg', /股関節/], ['shin', /ひざ関節|^ひざ$/], ['foot', /^足首$|足首関節|足首の関節/], ['head', /^首$/], ['torso', /^腹$|腹のフレーム|旋回/],
  ['cannon', /(大砲|キャノン|砲).*(付け根|台座|基部)|砲架/], ['skirt', /スカートの蝶番/]];
const JOINT_PARENT = { arm: 'torso', shoulder: 'torso', fore: 'arm', leg: 'hips', shin: 'leg', foot: 'shin', head: 'torso', torso: 'hips', cannon: 'torso', wing: 'torso', skirt: 'hips' };
const GUN_RE = /ライフル|銃|マガジン|マズル/, BAZOOKA_RE = /バズーカ/, CANNON_RE = /大砲|キャノン|砲身/, GLOW_RE = /目|センサー|バイザー|アイ/, TRACK_RE = /キャタピラ|履帯/;
/** 回転の中心になる部品か（どの関節の）。ならなければ null */
export const pivotOfPart = p => {
  const t = TURRET.get(p);
  if (t) return t.pivot;
  return pivotOfPiece(p);
};
const pivotOfPiece = p => {
  if (p.pivot && p.pivot !== 'auto') return p.pivot === 'none' ? null : p.pivot;
  for (const [g, re] of PIVOT_RULES) if (re.test(p.name ?? '')) return g;
  return null;
};
// ---- 大砲のブロック（砲塔） ----
// カタログの分類が「大砲」の自分のパーツ（肩の砲など）で、大砲の付け根（台座・基部・砲架）の部品があれば、そのブロックは付け根から先がまるごと砲：
//   骨を決めていない部品はぜんぶ大砲の骨（cannon：ゲームが迫撃砲・収束砲で起こす所）に付き、回転の中心は名前が付け根の部品だけ。
//   骨を決めた部品（砲のアームなど、胴に付ける物）はそのまま。付け根の部品は今までどおり胴の側（回転の中心）。
// それまでは名前で 1 個ずつ決めていて、「六角柱」「箱」「ピストン」「蛇腹」のような名前の部品は胴に残り、砲身だけが起きてずれた。
// また「回転の中心：大砲（付け根）」を砲の部品ぜんぶに付けた作品では、その部品が全部胴の側（関節の動かない側）になって砲が少しも動かず、
// 回転の中心も砲身の途中になっていた [作者 しゃりんさん 2026-11-22 #不具合報告用「迫撃砲、収束砲仕様時に、「砲身のみ」が可動し、台座や細かいパーツなどがその場に固定されて
// ズレてしまっています」「そもそも砲塔が全く可動していません。こちらも砲塔の基部から稼働するようにしてほしいです」]
const TURRET_BASE_RE = /(大砲|キャノン|砲).*(付け根|台座|基部)|砲架/;
const TURRET = new WeakMap();   // 部品 → { bone, pivot }（大砲のブロックの中の決まり。markTurret が入れる）
/** 大砲のブロックの部品の骨・回転の中心を決める（ブロックが変わっても呼び直せば入れ直す） */
export function markTurret(def) {
  if (!def || !Array.isArray(def.pieces)) return;
  for (const p of def.pieces) TURRET.delete(p);
  if (!def.free || def.cat !== '大砲') return;
  const isBase = p => TURRET_BASE_RE.test(p.name ?? '') && (!p.pivot || p.pivot === 'auto' || p.pivot === 'cannon');
  if (!def.pieces.some(isBase)) return;
  for (const p of def.pieces) {
    const own = p.bone && p.bone !== 'auto' ? p.bone : null, pv = pivotOfPiece(p);
    if (isBase(p)) TURRET.set(p, { bone: own ?? JOINT_PARENT.cannon, pivot: 'cannon' });
    else if (pv && pv !== 'cannon') continue;   // ほかの関節の中心（そのまま）
    else TURRET.set(p, { bone: own ?? 'cannon', pivot: null });
  }
}
/** 大砲のブロックの部品なら、書き出す部品に骨・回転の中心を書き込む（機体エディタの書き出しは名前で決め直すので、決まった値で渡す） */
const turretFix = (pc, part) => { const t = TURRET.get(pc); return t ? Object.assign(part, { bone: t.bone, pivot: t.pivot ?? 'none' }) : part; };
// ---- 履帯の機体の動かし方（issue 1721）----
// 履帯（キャタピラ・履帯という名前の部品）のある機体を、「履帯」で走らせるか「足関節（骨）」で動かすか。機体の文書の adj.drive = { [形態]: 'legs' }
// （書いていない形態は「履帯」：今までどおり）。どれか 1 つの形態でも足関節なら、書き出す骨組みに脚の骨を入れ、脚の部品は脚に付く（ゲームの模型は
// 形態 2 も形態 1 と同じ骨で動くので、骨組みは全部の形態を合わせた物）。履帯の部品は、足関節の時も見た目の飾りとして腰（下の履帯の骨）に付く
// [テスター 赤味噌さん 2026-12-10 #色々なツールへの要望「履帯機体の駆動方式選択（履帯／足関節）」「変形前・変形後のそれぞれで…選択できるように」]
// 装輪式（'wheels'、issue 1785 [テスター 赤味噌さん 2026-12-13 #色々なツールへの要望「足回りの動かし方に「装輪式（タイヤで動かす）」を新たに追加してほしい」]）：
// 履帯と同じく脚の骨が無く、タイヤの部品（下の isTirePart）が、タイヤ 1 本ごとの骨 tire<k>_l・tire<k>_r（腰の子、前から k = 1〜4、8 本まで）に付く。
// ゲームは進む速さに合わせてその骨を回す（client/src/tires.ts）。
// 履帯の部品の無い機体は、書いていない形態が「足関節」（今までどおりの脚の機体）。どれかの形態を装輪式にした時は、ほかの形態も全部書いておく（'legs'）
export const DRIVES = { track: '履帯（今までどおり。脚の骨は無く、脚の部品は腰に付く）', legs: '足関節（脚の骨で動かす。履帯・タイヤは飾り）', wheels: '装輪式（タイヤで走る。脚の骨は無く、脚の部品は腰に付く）' };
/** 形態 n の動かし方（'track' | 'legs' | 'wheels'）。belts：履帯の部品のある機体か */
export const driveOf = (adj, n, belts = true) => { const d = adj?.drive?.[n]; return d === 'legs' || d === 'wheels' ? d : belts ? 'track' : anyWheelsDrive(adj) ? 'wheels' : 'legs'; };
/** 形態 n の動かし方を書き換える（'track' は消す。どの形態にも無くなったら adj.drive ごと消す）。
 *  履帯の部品の無い機体（belts = false）は、装輪式の形態がある間だけ、形態の数 count まで全部を書く */
export function setDrive(adj, n, d, belts = true, count = 1) {
  if (!belts) {
    const all = Object.fromEntries(Array.from({ length: Math.max(count, n) }, (_, i) => [i + 1, i + 1 === n ? d : driveOf(adj, i + 1, false)]));
    if (Object.values(all).includes('wheels')) adj.drive = all; else delete adj.drive;
    return;
  }
  const all = { ...(adj.drive ?? {}) };
  if (d === 'legs' || d === 'wheels') all[n] = d; else delete all[n];
  if (Object.keys(all).length) adj.drive = all; else delete adj.drive;
}
/** 形態の数 count までの、足関節・装輪式の形態（保存・書き出しの前に。無ければ undefined） */
export const drivesIn = (adj, count) => { const o = Object.fromEntries(Object.entries(adj?.drive ?? {}).filter(([n, d]) => +n >= 1 && +n <= count && (d === 'legs' || d === 'wheels'))); return Object.keys(o).length ? o : undefined; };
/** どれかの形態が足関節か */
export const anyLegsDrive = adj => Object.values(adj?.drive ?? {}).some(d => d === 'legs');
/** どれかの形態が装輪式か（issue 1785） */
export const anyWheelsDrive = adj => Object.values(adj?.drive ?? {}).some(d => d === 'wheels');
/** どれかの形態が履帯か（形態の数 count まで） */
export const anyTrackDrive = (adj, count = 1) => Array.from({ length: Math.max(1, count) }, (_, i) => i + 1).some(n => driveOf(adj, n) === 'track');
// 今の機体のどれかの形態が足関節か（機体を組む時に入れる：v2.js rebuild、xsengine.js applyUnit）。true の間は isTrackedSet が false
let legsDrive = false;
export const setLegsDrive = v => { legsDrive = !!v; };
// どれかの形態が装輪式か（同じ所で入れる）。true の間はタイヤの部品がタイヤの骨に付き、（足関節の形態が無ければ）脚の骨が無い（issue 1785）
let wheelsDrive = false;
export const setWheelsDrive = v => { wheelsDrive = !!v; };
/** 履帯の名前の部品があるか（動かし方によらない） */
export const hasTrackSet = pieces => pieces.some(p => (p.op ?? 'add') === 'add' && !p.blockout && TRACK_RE.test(p.name ?? ''));
/** キャタピラ・装輪式の機体か（脚の骨が無い：脚の部品は腰に付く）。足関節にした機体は false */
export const isTrackedSet = pieces => !legsDrive && (wheelsDrive || hasTrackSet(pieces));
// タイヤの部品（issue 1785）：名前に タイヤ・ホイール・車輪 のある物（カバー・枠などでない物）か、付く骨を「タイヤ」にした物
const TIRE_RE = /タイヤ|ホイール|車輪/, TIRE_SKIP_RE = /フェンダー|カバー|枠|フレーム|スカート|サスペンション/;
export const isTirePart = p => p.bone === 'tire' || ((!p.bone || p.bone === 'auto' || p.bone === 'hips') && TIRE_RE.test(p.name ?? '') && !TIRE_SKIP_RE.test(p.name ?? ''));
/** タイヤの部品があるか（「足回り」の欄を出す） */
export const hasTireSet = pieces => pieces.some(p => (p.op ?? 'add') === 'add' && !p.blockout && isTirePart(p));
// 履帯の帯（輪・ローラー・枠などでない、帯その物）の部品：骨を決めていなければ履帯の骨（track）に付く（issue 1721）
const BELT_SKIP_RE = /輪|ローラー|フェンダー|カバー|枠|フレーム|スカート/;
export const isBeltPart = p => TRACK_RE.test(p.name ?? '') && !BELT_SKIP_RE.test(p.name ?? '');
/** 部品が付く骨の組（head・torso・hips・arm・elbow・fore・leg・knee・shin・foot・cannon・wing・skirt） */
export const groupOfPart = (p, tracked = false) => {
  const t = TURRET.get(p);
  if (t) return t.bone;
  let g = 'torso';
  const pv = pivotOfPart(p), name = p.name ?? '';
  // （腰に付けた履帯の帯（カタログのキャタピラは腰と書いてある。前の自動の骨）も、その履帯の骨に、issue 1721 [独自]）
  if (p.bone === 'hips' && !pv && isBeltPart(p)) g = 'track';
  else if (wheelsDrive && !pv && isTirePart(p)) g = 'tire';   // （装輪式のタイヤ、issue 1785）
  else if (p.bone === 'tire') g = 'hips';   // （装輪式でない時は、腰に付いた飾り）
  else if (p.bone && p.bone !== 'auto') g = p.bone;
  else if (pv) g = JOINT_PARENT[pv] ?? 'torso';
  else if (CANNON_RE.test(name) && !GUN_RE.test(name)) g = 'cannon';
  else if (isBeltPart(p)) g = 'track';   // （履帯の帯：その履帯の骨、issue 1721。前は腰）
  else for (const [k, re] of BONE_RULES) if (re.test(name)) { g = k; break; }
  return tracked && (g === 'leg' || g === 'knee' || g === 'shin' || g === 'foot') ? 'hips' : g;
};
export const isGunPart = p => p.gun ?? GUN_RE.test(p.name ?? '');
/** 手持ちの武器（銃・バズーカ）か */
export const isHeldPart = p => isGunPart(p) || BAZOOKA_RE.test(p.name ?? '');
export const isGlowPart = p => p.glow ?? GLOW_RE.test(p.name ?? '');
/** 書き出しの骨の名前（左右つき：forearm_r・arm_l・skirt_front_l など）。部品の bone にこの形で入っている物がある（見本の武器 samples/w_*.json は forearm_r） */
const SIDED_BONE = /^(arm|shoulder|elbow|forearm|leg|knee|shin|foot)_([lr])$/;
/** Ver2 の画面で入れる骨の入れ物：組 g と、その形の真ん中の x（機体の左が +x）。
 *  g が左右つきの骨の名前なら、その骨の入れ物（左右も名前のとおり）。
 *  （2026-11-15 までは知らない名前として胴に入れていて、見本の銃が肘・前腕を動かしても手に付いて行かなかった。issue #693） */
export const holderKey = (g, cx) => {
  const m = SIDED_BONE.exec(g);
  if (m) return `${m[1] === 'forearm' ? 'fore' : m[1]}_${m[2]}`;
  if (/^skirt_/.test(g)) return 'hips';
  if (/^(track|tire)/.test(g)) return 'hips';   // （履帯・タイヤの骨：画面では腰と一緒に、issue 1721・1785）
  return ['arm', 'shoulder', 'elbow', 'fore', 'leg', 'knee', 'shin', 'foot'].includes(g) ? `${g}_${cx >= 0 ? 'l' : 'r'}` : g === 'head' ? 'headw' : g === 'hips' || g === 'skirt' ? 'hips' : 'torso';
};

// ---- 機体エディタの部品 ⇔ ブロック ----
const r5 = v => Math.round(v * 1e5) / 1e5;
/** 機体エディタの部品 → ブロック */
export function blockOf(p) {
  const { pos, rot, scl, id, proxy, _geo, _geoKey, ...rest } = p;
  const out = { ...structuredClone(E1), ...structuredClone(rest), name: String(p.name ?? '部品') };
  out.tf = { p: (pos ?? [0, 0, 0]).map(r5), r: (rot ?? [0, 0, 0]).map(v => v / D), s: (scl ?? [1, 1, 1]).slice() };
  out.pos = [0, 0, 0];
  return out;
}
/** ブロック → 機体エディタの部品 */
export function partOf(pc) {
  const { tf, pos, ...rest } = pc;
  return { ...structuredClone(rest), pos: (tf?.p ?? [0, 0, 0]).slice(), rot: (tf?.r ?? [0, 0, 0]).map(v => v * D), scl: (tf?.s ?? [1, 1, 1]).slice() };
}
/** 機体エディタの部品の並び → Ver2 の自分のパーツ（def.free）。opt.tab：カタログのどのタブに並べるか（'head' = 頭まるごと） */
export function freeDef(id, name, parts, opt = {}) {
  return { id, name, cat: opt.tab === 'head' ? '頭まるごと' : '自由な機体', size: [1, 1, 1], user: true, free: true, half: 'free', ...(opt.tab ? { tab: opt.tab } : {}), ...(opt.role ? { role: opt.role } : {}), ...(opt.from ? { from: opt.from } : {}),
    pieces: parts.filter(p => p && typeof p === 'object').map(blockOf) };
}
/** 置いたパーツが、置いたまま（動かしていない）か */
export const atRest = it => it.mov.every(v => Math.abs(v) < 1e-9) && it.rot.every(v => Math.abs(v) < 1e-9) && it.scal.every(v => Math.abs(v - 1) < 1e-9);
/**
 * 置いた自由なパーツ → 機体エディタの部品の並び。
 *   動かしていなければ：元の部品そのまま（機体エディタで書き出すのと同じ形になる）
 *   動かしてある：形を三角形にして、置き方を掛ける（shapes(def) = partgeo.js の freeShapes。1 個ずつ：ミラーの写しは反対側の骨に付く）
 */
export function freeParts(def, it, shapes) {
  const out = freePartsOf(def, it, shapes);
  // 手持ちの武器（「武器」のタブ、def.tab = 'weapon'）の部品は、名前によらず全部「手の武器」（gun）：書き出しで gun・bazooka の節に入り、ゲームが
  // 格闘・投げる時・武器のスキンを出す時に隠す。骨を決めていない部品は前腕に付ける（名前に「銃」の付く部品と同じ）。2026-11-21 までは名前で決めていて、
  // 「斧・柄」のような部品は体の形（胴の骨）に焼き込まれ、ゲームで武器のスキンや格闘の形を出しても消えずに重なっていた
  // （issue 1047 [テスター もちゅなさん 2026-11-20「元の見た目が消えず重なってしまいます」]）
  if (def.tab !== 'weapon') return out;
  return out.map(p => ({ ...p, gun: true, ...(!p.bone || p.bone === 'auto' ? { bone: 'fore' } : {}) }));
}
// ---- 砲身の骨（issue 1743 [テスター 赤味噌さん 2026-12-11 #色々なツールへの要望「砲身は自分で置いたパーツから選択し、つける骨から砲身1.砲身2を選択する方法は可能ですか？」]）----
export const BARREL_OTHER = { cannon_l: 'cannon_r', cannon_r: 'cannon_l' };
/** 書き出す部品 part の砲身の骨を決める。置いたパーツの「付ける骨」が砲身1・砲身2（it.bone）なら、大砲の骨に付くブロック（自動の大砲・砲身1・砲身2。
 *  付け根の部品は胴の側のまま）をその骨へ（ブロックの付く骨より先：カタログのパーツの「付ける骨」と同じ）。
 *  三角形にした左右ミラーの写し（shape：写し 1 個の三角形。ブロックその物と x = 0 の反対側）は、反対の砲身の骨へ。
 *  ミラーのまま渡す部品は、書き出しが写しを反対の骨へ分ける（xsengine.js barrelSide）。砲身の骨でなければ part のまま */
function barrelFix(pc, part, it, tracked, shape = null) {
  const g = groupOfPart(pc, tracked);
  let b = BARREL_OTHER[it?.bone] && /^cannon(_[lr])?$/.test(g) ? it.bone : BARREL_OTHER[g] ? g : null;
  if (!b) return part;
  if (shape?.tris && pc.mirror) {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < shape.tris.length; i += 3) { lo = Math.min(lo, shape.tris[i]); hi = Math.max(hi, shape.tris[i]); }
    if ((lo + hi) / 2 * (pc.tf?.p?.[0] ?? 0) < 0) b = BARREL_OTHER[b];
  }
  part.bone = b;
  return part;
}
function freePartsOf(def, it, shapes) {
  markTurret(def);
  const tracked = isTrackedSet(def.pieces);
  // 機体エディタに無い形（断面をつなぐ形・蛇腹）は、置いたままでも三角形で渡す（写しごとに 1 個）
  // 陰をつなぐ凸の形（smooth のある hull）も三角形で渡す：面の式のまま渡すと、書き出しが面ごとに平らに作り直す
  const smoothHull = pc => (pc.kind ?? 'hull') === 'hull' && (pc.smooth > 0 || !!pc.smoothF?.length || !!pc.smoothE?.length);   // （選んだ面・辺だけ滑らかな陰の印も：issue 1750）
  // 拡大の前の回転 pre（issue 1493）を持つブロックも三角形で：機体エディタの部品の置き方（位置・回転・拡大）では表せない
  // 円状に曲げたブロック（arc）も三角形で：機体エディタの部品に曲げは無く、そのまま渡すと真っすぐに戻っていた
  // 前後ミラー（mirrorZ）のブロックも三角形で：機体エディタの部品には左右のミラーしか無い（写しを焼き込んだ三角形にする）
  // スジボリのあるブロックも三角形で：彫った形と、溝の面（墨の色の部品）にして渡す
  const native = pc => !pc.suji?.stamps?.length && ['hull', 'extrude', 'lathe', 'mesh', 'tri'].includes(pc.kind ?? 'hull') && !smoothHull(pc) && !Array.isArray(pc.tf?.pre) && !pc.mirrorZ && !pc.arc;
  if (atRest(it) && def.pieces.every(native)) return def.pieces.map(pc => barrelFix(pc, turretFix(pc, partOf(pc)), it, tracked));
  // 機体エディタに無い形を三角形にして渡す（mov：置いた位置。写しごとに 1 個）
  const asTris = (mov) => {
    const tri = new Map(); for (const s of shapes(def)) if (!native(s.of ?? s.pc)) (tri.get(s.of ?? s.pc) ?? tri.set(s.of ?? s.pc, []).get(s.of ?? s.pc)).push(s);
    return def.pieces.flatMap(pc => (native(pc) ? [(p => { p.pos = p.pos.map((v, k) => v + mov[k]); return barrelFix(pc, turretFix(pc, p), it, tracked); })(partOf(pc))]
      : (tri.get(pc) ?? []).map(({ pc: q, shape }) => { const { suji, tf, pos, pts, planes, side, top, secs, ...rest } = q, out = barrelFix(pc, turretFix(pc, { ...structuredClone(rest), ...shape, pos: mov.slice(), rot: [0, 0, 0], scl: [1, 1, 1] }), it, tracked, shape); if (q.inkOf) out.pivot = 'none'; return out; })));
  };
  if (atRest(it)) return asTris([0, 0, 0]);
  // 動かしただけ（回していない・拡大していない）：元の部品の並びのまま、位置だけ足す（手に持たせた武器。形の作り方・遠くの形の簡略化が元のまま残る）。
  // ミラーの部品は x = 0 で折り返すので、左右に動かしたときは三角形で渡す。
  // 書き出しに無い形（蛇腹・断面をつなぐ形）は、ここでも三角形で渡す：2026-11-17 までは元のまま渡し、書き出しがその形を知らずに大きな塊にした
  // （ザッコタンクの車体の前の「まっすぐな蛇腹」、径 0.18 の管が 0.8 の円筒に。依頼主 2026-11-17「履帯が壊れて ロードローラーになってる」）
  if (it.rot.every(v => Math.abs(v) < 1e-9) && it.scal.every(v => Math.abs(v - 1) < 1e-9) && !(Math.abs(it.mov[0]) > 1e-9 && def.pieces.some(pc => pc.mirror)) && !def.pieces.some(smoothHull))
    return asTris(it.mov);
  const R = rotMatrix(it.rot), e = new THREE.Euler().setFromRotationMatrix(R, 'XYZ');
  return shapes(def).map(({ pc: q, of, shape }) => {
    const pc = of ?? q, { suji, tf, pos, pts, planes, side, top, ...rest } = q;
    return barrelFix(pc, { ...structuredClone(rest), ...shape, bone: groupOfPart(pc, tracked), pivot: q.inkOf ? 'none' : pivotOfPart(pc) ?? 'none', glow: !q.inkOf && !!isGlowPart(pc), gun: !!isGunPart(pc), pos: it.mov.slice(), rot: [e.x, e.y, e.z], scl: it.scal.slice() }, it, tracked, shape);
  });
}

// ---- 頭だけを取り出す ----
/**
 * 部品の並びから、頭の部品（付く骨が頭）と首（名前が「首…」。機体エディタでは胴に付く関節だが、頭と一緒に持っていく：骨を頭にして、回転の中心からは外す）と、
 * 頭を削っている引く部品を取り出す。boxOf(p)：部品の範囲（THREE.Box3）。
 * 戻り値 { parts, bottom: 頭の下の端の高さ（首は入れない）, hasNeck }。頭が無ければ null
 */
export function headOf(parts, boxOf) {
  const tracked = isTrackedSet(parts), isNeck = p => /^首/.test(p.name ?? '') && (p.bone ?? 'auto') === 'auto';
  const isHead = p => !p.blockout && !isHeldPart(p) && (groupOfPart(p, tracked) === 'head' || isNeck(p));
  const solid = parts.filter(p => (p.op ?? 'add') === 'add' && isHead(p));
  if (!solid.length) return null;
  const box = new THREE.Box3(), body = new THREE.Box3();
  for (const p of solid) { const b = boxOf(p); box.union(b); if (!/^首/.test(p.name ?? '')) body.union(b); }
  // 引く部品：名前で頭に付くもの、または骨の指定が無く、頭の範囲の中にあるもの
  const keep = new Set(solid);
  for (const p of parts) if (p.op === 'sub' && !p.blockout) {
    if (isHead(p) && (p.bone !== 'auto' || BONE_RULES[2][1].test(p.name ?? ''))) { keep.add(p); continue; }
    if ((p.bone ?? 'auto') !== 'auto') continue;
    const b = boxOf(p), c = b.getCenter(new THREE.Vector3());
    if (box.containsPoint(c)) keep.add(p);
  }
  return { parts: parts.filter(p => keep.has(p)).map(p => (isNeck(p) ? { ...p, bone: 'head', pivot: 'none' } : p)), bottom: (body.isEmpty() ? box : body).min.y, hasNeck: solid.some(p => /^首/.test(p.name ?? '')) };
}

// ---- 骨が回る中心（機体エディタと同じ決め方） ----
const SKIRT_BONES = ['skirt_front_l', 'skirt_front_r', 'skirt_back_l', 'skirt_back_r'];
/** 機体エディタの骨の名前：組 g と、その形の真ん中の x・z */
export const sidedName = (g, cx, cz = 0) => (g === 'skirt' ? `skirt_${cz >= 0 ? 'front' : 'back'}_${cx >= 0 ? 'l' : 'r'}`
  : ['arm', 'shoulder', 'elbow', 'leg', 'knee', 'shin', 'foot', 'fore', 'wing'].includes(g) ? `${g === 'fore' ? 'forearm' : g}_${cx >= 0 ? 'l' : 'r'}` : g);
/**
 * 自由な機体の、骨が回る中心（機体の座標）。機体エディタの書き出しと同じ決め方：骨ごとの形の範囲から。関節の部品（肩関節・ひじ・股関節・ひざ・首 など）が
 * あればその中心。取り込んだ形（スキン）は、その骨組み（rig）の点。
 *   pieces：[{ bone: 機体エディタの骨の名前, box: THREE.Box3, pc: ブロック }]　rigs：[{ rig: { 骨: [x, y, z] }, M: 置き方の行列 }]
 * 戻り値 { 骨の名前: THREE.Vector3 }
 */
export function freeJoints(pieces, rigs = []) {
  const boxes = {}, V = THREE.Vector3;
  // （履帯・タイヤの骨（issue 1721・1785）の部品も腰に数える：腰の点は、帯が腰に付いていた時と同じ）
  for (const pc of pieces) (boxes[/^(track|tire)/.test(pc.bone) ? 'hips' : pc.bone] ||= new THREE.Box3()).union(pc.box);
  const B = n => boxes[n] || null, ctr = b => b.getCenter(new V());
  const whole = new THREE.Box3(); Object.values(boxes).forEach(b => whole.union(b));
  const counted = new THREE.Box3(); for (const pc of pieces) if (!pc.pc.noHeight) counted.union(pc.box);
  if (!counted.isEmpty() && counted.max.y < whole.max.y) whole.max.y = counted.max.y;
  const H = whole.max.y - whole.min.y, at = {};
  const legTop = Math.max(B('leg_l')?.max.y ?? -Infinity, B('leg_r')?.max.y ?? -Infinity);
  at.hips = new V(0, isFinite(legTop) ? legTop - 0.03 * H : B('hips') ? ctr(B('hips')).y : whole.min.y + 0.5 * H, B('hips') ? ctr(B('hips')).z : 0);
  at.torso = new V(0, B('torso')?.min.y ?? at.hips.y + 0.05 * H, B('torso') ? ctr(B('torso')).z : 0);
  at.head = new V(0, B('head')?.min.y ?? whole.max.y - 0.1 * H, B('head') ? ctr(B('head')).z : 0);
  for (const s of ['l', 'r']) {
    // （肩アーマーの骨の形も、上腕の形と合わせて肩の点を決める：肩アーマーを別の骨にしても、肩の点は動かない。issue 1376）
    const sign = s === 'l' ? 1 : -1, a = armBox(B, s), l = B('leg_' + s), k = B('shin_' + s), ft = B('foot_' + s), f = B('forearm_' + s);
    at['arm_' + s] = a ? new V(sign * (Math.min(Math.abs(a.min.x), Math.abs(a.max.x)) + 0.15 * (a.max.x - a.min.x)), a.max.y - 0.18 * (a.max.y - a.min.y), ctr(a).z) : new V(sign * 0.25 * H, at.head.y - 0.1 * H, 0);
    at['leg_' + s] = l ? new V(ctr(l).x, l.max.y - 0.05 * (l.max.y - l.min.y), ctr(l).z) : new V(sign * 0.08 * H, at.hips.y, 0);
    at['shin_' + s] = k ? new V(ctr(k).x, k.max.y - 0.08 * (k.max.y - k.min.y), ctr(k).z) : new V(at['leg_' + s].x, at['leg_' + s].y - 0.25 * H, 0);
    at['foot_' + s] = ft ? new V(ctr(ft).x, ft.max.y, ft.min.z + 0.35 * (ft.max.z - ft.min.z)) : new V(at['shin_' + s].x, whole.min.y + 0.035 * H, at['shin_' + s].z);
    at['forearm_' + s] = f ? new V(ctr(f).x, f.max.y, ctr(f).z) : at['arm_' + s].clone().add(new V(0, -0.18 * H, 0));
  }
  // 関節の部品：その中心が回る点
  const found = {}, tracked = isTrackedSet(pieces.map(p => p.pc));
  for (const pc of pieces) {
    const g = pivotOfPart(pc.pc);
    if (!g || (tracked && (g === 'leg' || g === 'shin' || g === 'foot'))) continue;
    const c = ctr(pc.box);
    (found[sidedName(g, c.x, c.z)] ||= []).push(c);
  }
  for (const [name, list] of Object.entries(found)) at[name] = list.reduce((a, b) => a.add(b), new V()).multiplyScalar(1 / list.length);
  if (found.leg_l && found.leg_r) at.hips = new V(0, (at.leg_l.y + at.leg_r.y) / 2, (at.leg_l.z + at.leg_r.z) / 2);
  // 取り込んだ形：骨組みの点
  for (const { rig, M } of rigs) for (const [name, p] of Object.entries(rig ?? {})) if (Array.isArray(p)) at[name] = new V(...p).applyMatrix4(M);
  for (const s of ['l', 'r']) at['shoulder_' + s] = at['arm_' + s].clone();   // （肩アーマーは肩の点で回る、issue 1376）
  return at;
}
/** 肩の点を決める形の範囲：上腕と肩アーマー（issue 1376）の骨の形を合わせた物。どちらも無ければ null */
export const armBox = (B, s) => { const a = B('arm_' + s), sh = B('shoulder_' + s); return a && sh ? a.clone().union(sh) : a ?? sh ?? null; };
