// パーツのブロック → 形（三角形）。機体エディタ Ver2 の画面（v2.js）・パーツエディタ（v2-partedit.js）・ゲーム用の書き出し（bodyparts.js・unitparts.js）が同じものを使う。
// ブロックの種類（kind）は機体エディタ（index.html）の部品と同じ 3 つ：
//   hull    面で囲った形（凸）：planes = [[nx, ny, nz, d], ...]。角を動かす・面を押す引くで直す。辺の面取り bevel・bevelSegs
//   extrude 押し出し：正面の断面 pts を厚み depth だけ押し出す。taper（奥のすぼまり）・bevel（厚みの方向の面取り）・corner（断面の角の面取り）・
//           tiltY（厚みの傾き）・ridge（中央の盛り上がり）・side / top（横・上から見た断面。3 つの形の重なりだけが残る）
//           arc（円状に曲げる量：0 = まっすぐ、1 = 端と端がつながって円）・arcC（曲げの中心：円の中心を断面の上下（y）へずらす）。
//           正面（断面の xy）から見て、ブロックを円の弧に沿って曲げる。繰り返しの写しもまとめて 1 つの円に沿わせる（縦に並べたスリットは同じ中心の弧、横に並べれば円の上に並ぶ）。
//           円の中心は下（-y）の側。全体のいちばん下（円の内側）の線の横の長さ L が、角度 arc × 360 度の弧になる（半径 R = L ÷ 角度）。上の所ほど外の大きい弧になる。
//           arcC：円の中心を上へずらす（＋で弧がきつく（小さく）、−でゆるく（大きく））。中心が形に入って裏返らないよう、上へは 0.9 R まで [しゃりんさん 2026-11-27 #色々なツールへの要望、issue 1234; 作り 独自]
//           arcSegs（曲げの分割数：曲がる向きを分ける数 3〜64。0・無しは自動。issue 2310）
//   lathe   回転体：断面 pts（右半分）を縦の軸のまわりに回す。segments（分割数）・corner
//   loft    断面をつなぐ形：高さごとの断面 secs = [{ y, w, f, b, n, x, z, hard }, ...] を下から上へなめらかにつなぐ（凸でなくてよい）。
//           w = 横の半分の幅、f / b = 前 / 後ろへの奥行き（b を省くと f）、n = 角ばり（2 = 楕円、大きいほど四角、1 = ひし形）、
//           x・z = 断面の中心のずれ、hard = その断面で面を折る（省くと前後の断面となめらかにつながる）。
//           segments（まわりの分割数）・steps（断面の間の分割数）。幅 0 の断面で閉じると先が丸くすぼまる
//           角のある断面：secs = [{ y, pts: [[x, z], ...] }, ...]。pts は上から見た輪郭の右半分（前の中央 x = 0 から、右の横を回って、後ろの中央 x = 0 まで）。
//           左半分は鏡像。どの断面も点の数を同じにする：同じ番めの点が上から下まで 1 本の稜線になる。断面の間は平らな面でつなぐ（steps・segments は使わない）
//   bellows 蛇腹：輪を、根元（原点）から +y へ伸びる円弧に沿って積む。輪はどれも同じ形（そろえる）。
//           rings（輪の数）・rOut（山＝外の半径）・rIn（谷＝内の半径）・len（受けも入れた全長）・bend（曲がりの角度、度。0 でまっすぐ）・
//           bendDir（曲がる向き、度：0 = 先が前 +z へ、90 = +x へ）・ringN（輪の断面の形：1 = 山形、2 = 丸、大きいほど角ばる）・ringSteps（1 つの輪の断面の分割）・segments（まわりの分割数）・
//           capA・capB（根元・先の受けの長さ。0 で無し）・capR（受けの太さ。山の半径に掛ける）。
//           受け・輪・受けを 1 本のつながった管として回す（三角形の数：輪の数 × ringSteps × segments × 2 ほど。ゲームの近距離の上限は機体ぜんぶで 30,000）
//           blendTo：曲がる蛇腹（ひじ・ひざ・足首をまたぐ）。根元はブロックの骨、先は blendTo の骨（'fore' 前腕・'shin' すね・'foot' 足）。
//           書き出しで頂点ごとに、根元から先へ割合を移す（blendOf）。その骨はこの蛇腹の真ん中で回る
//   fused   合体した形：パーツエディタでいくつものブロックを 1 つにまとめた形（issue 1907、ポッチャさん 2026-12-15 #色々なツールへの要望「複数のブロックを結合できる機能が欲しい」）。
//           tris・nors = 三角形そのもの（ブロックの座標、9 個の数で 1 つ。置き方 tf を掛ける前）。重なった所の中の面は残る（消さない）。
//           fid = 形の印（tris は作った後に変えないので、形が変わったかはこの印で見る）。fusedFrom = { pieces: まとめる前のブロック, tf: 作った時の置き方 }（「合体を解く」用）
// どの種類にも：
//   op      'add'（足す）か 'sub'（引く：同じパーツの中で、自分より上に並ぶブロックを削る）
//   cg      削る相手の組（文字。「1 つに統合」が付ける、issue 1433）。組のある「引く」は、上に並ぶブロックのうち、同じ組か、その下の組
//           （'2' なら '2'・'2.0'・'2.1.3' など）の物だけを削る。組の無い「引く」は今までどおり、上に並ぶブロックの全部を削る
//   mirror  パーツの x = 0 で反転した写しも作る
//   mirrorZ パーツの z = 0 で前後に反転した写しも作る（前後ミラー。mirror と両方なら、左右・前後・斜めの 3 つの写し。並びは instFlip）
//   arrayCount・arrayStep  同じ形を間隔 arrayStep で arrayCount 個並べる
//   tf      { p: 位置, r: 回転（度。x → y → z の順）, s: 拡大 }（押し出し・回転体の置き方。面で囲った形は面に焼き込むので持たない）
//           pre：拡大の前に掛ける回転（度。x → y → z の順。省くと無し）。行列は 位置·回転·拡大·pre。縦横で違う倍率で置いたパーツの中のブロックを
//           回した時、画面で見た形のまま回すと、位置・回転・拡大だけでは表せない（斜めにつぶれる）ので、その分をここに持つ（issue 1493。tfFromMatrix）
//   suji    スジボリ：表面に彫る溝（suji.js）。「引く」で削った後に彫る。溝の中の面は geo.userData.ink（墨の色ごと）に分けて持つ
//   pos     ブロックの置き場所のずれ（カタログのパーツ。形には入れず、置く側が足す）
// カタログのパーツの hull だけ・引くなしのブロックの形は、前と同じもの（buildHull の三角形そのまま）。
import * as THREE from 'three';
import { Brush, Evaluator, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';
import { buildHull, hullReach, hasSmoothMarks } from './hull.js';
import { engraved, hasSuji, inkAuto } from './suji.js';

const D = Math.PI / 180;
/**
 * 折れ角 crease（ラジアン）より小さく折れる所だけ、陰をなめらかにつなぐ法線（three の toCreasedNormals と同じ決まり：
 * 同じ位置の頂点で、自分の面と折れ角の内の面の向きを足して均す）。
 * three の物は位置を 0.01 の升目でまとめて同じ頂点と見なすので、升目より細かく頂点が並ぶ小さい形（大きさ 0.1 の卵形で
 * 断面の間が 0.01 を切る）では、離れた頂点の面まで混ざって陰が面ごとに切れていた [テスター WonD さん 2026-11-25「スムージング処理がうまくかからなくなっている」、issue 1161]。
 * ここでは位置を 1e-5 に丸めて、同じ位置の頂点だけをまとめる。
 */
function toCreasedNormals(geo, crease) {
  const g = geo.index ? geo.toNonIndexed() : geo, a = g.attributes.position, n = a.count, fc = n / 3, cd = Math.cos(crease);
  const fn = new Float64Array(fc * 3), at = new Map(), key = new Array(n);
  for (let f = 0; f < fc; f++) {
    const i = f * 3, ax = a.getX(i), ay = a.getY(i), az = a.getZ(i);
    const ux = a.getX(i + 1) - ax, uy = a.getY(i + 1) - ay, uz = a.getZ(i + 1) - az, vx = a.getX(i + 2) - ax, vy = a.getY(i + 2) - ay, vz = a.getZ(i + 2) - az;
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx, l = Math.hypot(cx, cy, cz) || 1;
    fn[f * 3] = cx / l; fn[f * 3 + 1] = cy / l; fn[f * 3 + 2] = cz / l;
  }
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(a.getX(i) * 1e5)},${Math.round(a.getY(i) * 1e5)},${Math.round(a.getZ(i) * 1e5)}`;
    key[i] = k; (at.get(k) ?? at.set(k, []).get(k)).push(Math.floor(i / 3));
  }
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const f = Math.floor(i / 3), px = fn[f * 3], py = fn[f * 3 + 1], pz = fn[f * 3 + 2];
    let sx = 0, sy = 0, sz = 0;
    for (const o of new Set(at.get(key[i]))) {
      const qx = fn[o * 3], qy = fn[o * 3 + 1], qz = fn[o * 3 + 2];
      if (px * qx + py * qy + pz * qz > cd) { sx += qx; sy += qy; sz += qz; }
    }
    const l = Math.hypot(sx, sy, sz) || 1;
    out[i * 3] = sx / l; out[i * 3 + 1] = sy / l; out[i * 3 + 2] = sz / l;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return g;
}
export const KIND_LABEL = { hull: '面で囲った形', extrude: '押し出し', lathe: '回転体', loft: '断面をつなぐ形', bellows: '蛇腹', fused: '合体した形' };
/** ブロックの設定の既定値（持っていない項目はこれ） */
export const BLOCK0 = { op: 'add', mirror: false, mirrorZ: false, arrayCount: 1, arrayStep: [0, 0.05, 0], bevel: 0, bevelSegs: 1, corner: 0, cornerSegs: 1, taper: 1, tiltY: 0, ridge: 0, arc: 0, arcC: 0, arcSegs: 0, depth: 0.1, segments: 24, steps: 4, side: null, top: null,
  rings: 10, rOut: 0.05, rIn: 0.04, len: 0.15, bend: 0, bendDir: 0, ringN: 2, ringSteps: 3, capA: 0, capB: 0, capR: 1.12, blendTo: null };
const val = (pc, k) => pc[k] ?? BLOCK0[k];
// 丸い物（回転体・筒・輪・曲げ）の回りの分割の上限：ゲームへの書き出しで多角形にして頂点を減らす（tools/sharexs.ts --seg-cap が globalThis.__xsSegCap に入れる）。
// エディタの画面では無し（作った人の分割のまま）[依頼主 2026-12-07「頂点を増やしたこと自体が元なら減らすしかないだろ。例えば円形は多角形にすればいいだろ？」]
const segCap = () => globalThis.__xsSegCap ?? Infinity;
const segsOf = (pc, lod, lodMax) => Math.min(lod ? Math.min(val(pc, 'segments'), lodMax) : val(pc, 'segments'), segCap());
// 角の丸め（cornerSegs・bevelSegs）と蛇腹の輪の断面（ringSteps）も同じ上限から：回りの 12 分割（1 つの角 30°）なら、90° の角の丸めは 3 つまで、輪の断面は 6 つまで
// ゲームへの書き出しでは、見えない細さの面取り・角の丸め（XS の部品の大きさ 1 に対して 0.012 未満：18 m の XS で数 cm）は付けない：
// キャタピラの 1 枚ずつの帯・面取り箱がそれぞれ角ごとに面を足し、ネッカートは 1 機で 6 万三角形だった（ふつうの XS は 1.3〜1.5 万）[独自: 0.012]
// 名前に globalThis.__xsKeepBevel の語を含む部品は細くても残す（tools/sharexs.ts --keep-bevel）：パーツ分割を見せる面取り
// [作者 WonD さん 2026-12-19「ニャーノ娘の耳パーツ前面のベベルが残ってるとパーツ分割部が見えやすくなって嬉しい」]
const keepBevel = pc => (globalThis.__xsKeepBevel ?? []).some(w => (pc.name ?? '').includes(w));
const fine = (pc, k) => { const x = val(pc, k); return segCap() < Infinity && x < 0.012 && !keepBevel(pc) ? 0 : x; };
const capOf = (pc, k, per) => Math.min(val(pc, k), Math.max(1, Math.round(segCap() / per)));
export const kindOf = pc => pc.kind ?? 'hull';
export const isSub = pc => pc.op === 'sub';
/** カタログのパーツと同じ、そのままの凸の形（引かれもしない）か */
export const isPlain = pc => kindOf(pc) === 'hull' && !pc.mirror && !pc.mirrorZ && !(pc.arrayCount > 1) && !isSub(pc) && !pc.tf && !hasSuji(pc);
/** ブロック pc を削るブロック：同じパーツの中で、pc より下に並ぶ「引く」（組 cg のある物は、pc がその組の時だけ） */
/** 「引く」ブロック s が、ブロック pc を削る相手にするか（組 cg：組の無い s は全部、組のある s は同じ組かその下の組だけ。issue 1433）。
 *  組の無いブロック pc（統合の後にパーツエディタで置いた物）は、組のある s にも削られる：統合で付いた組は画面に出ないので、
 *  統合したパーツに後から置いたブロックが、写した削る箱（組を持ったまま）では削られず、置き直した削る箱（組なし）でだけ削られた
 *  [テスター とりろばさん 2026-12-16「順番を変えても削られないんです」、issue 1928] */
export const cutsOf = (s, pc) => s.cg == null || pc.cg == null || pc.cg === s.cg || (typeof pc.cg === 'string' && pc.cg.startsWith(s.cg + '.'));
/** ブロック pc のはたらきを替える（sub：「引く」に、でなければ「足す」に）。「引く」に替える時は組 cg を外し、ふつうの「引く」（上に並ぶ全部を削る）にする。
 *  統合で付いた組を持ったまま「引く」に替えると、同じ組（統合の前に同じパーツだった物）しか削らず、どの段に置いても効かないように見えた
 *  [テスター とりさん 2026-12-18 #不具合報告用「どの階層に配置しても『-引く』機能がうまく動作しなくなりました」、issue 1976]。
 *  統合の前から「引く」だったブロックの組（issue 1433）は、ここを通らないので残る */
export function setOp(pc, sub) {
  if (sub) { pc.op = 'sub'; delete pc.cg; } else delete pc.op;
}
export const cuttersOf = (def, pc) => { const i = def.pieces.indexOf(pc); return i < 0 || kindOf(pc) === 'mesh' ? [] : def.pieces.slice(i + 1).filter(p => isSub(p) && !p.blockout && cutsOf(p, pc)); };
/** 形として描く・書き出すブロックか（引くブロック・あたり（下書き）・取り込んだ形（mesh。まだ Ver2 では描けない）は描かない） */
export const drawn = pc => !isSub(pc) && !pc.blockout && kindOf(pc) !== 'mesh';
/** 形態で動くブロックのうち、書き出しで形態 1 の形（削った後）を写しごとに動かして焼くもの（v2-forms.js bakeForm の opt.shape、pc.formAt）：
 *  削られる・繰り返し・円状に曲げたブロック。画面（v2-forms.js showForms）は、形態 1 の所の「引く」で削った形を、写しごとにその形の箱の真ん中で動かす。
 *  面や置き方を動かして作り直すと、削る形が形態 1 の所に残って別の所を削り、繰り返しの写しは 1 個めの真ん中で回って、画面と違う形になった
 *  [依頼主 2026-12-05「全然違うんじゃない？部品も外れてるし」：コッフィーラの肩の丸い装甲が形態 2 で閉じず、穴の空いた板になった] */
export const formPerInst = (def, pc) => drawn(pc);
/** pc.formAt = { p, r, s }（形態のずらす・回す・縮める）の、写し k ごとの行列（ブロックの座標）：画面と同じく、その写しの形 insts[k] の箱の真ん中で回し・縮め、ずらす。
 *  ミラーの写し（奇数番）は左右を返す（v2-forms.js look） */
function formXfs(pc, insts) {
  const f = pc.formAt, p = f.p ?? [0, 0, 0], r = f.r ?? [0, 0, 0], s = f.s ?? 1;
  return insts.map((g, k) => {
    const mir = !!pc.mirror && k % 2 === 1, c = new THREE.Vector3();
    g.computeBoundingBox(); g.boundingBox.getCenter(c);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0] * D, (mir ? -r[1] : r[1]) * D, (mir ? -r[2] : r[2]) * D, 'XYZ'));
    // （L：印のある回す（seen）の回りの行列（v2-forms.js bakeForm）。ミラーの写しは x の面に写す）
    const X = new THREE.Matrix4().makeScale(-1, 1, 1), L = f.L ? new THREE.Matrix4().fromArray(f.L) : null, turn = L ? (mir ? X.clone().multiply(L).multiply(X) : L) : new THREE.Matrix4().makeRotationFromQuaternion(q);
    return new THREE.Matrix4().makeTranslation(c.x + (mir ? -p[0] : p[0]), c.y + p[1], c.z + p[2]).multiply(turn)
      .multiply(new THREE.Matrix4().makeScale(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
  });
}

// ---- 断面（2D） ----
/** 断面の角を落とす：頂点ごとに面取り（segs = 1）か丸め（segs > 1） */
export function roundCorners(pts, r, segs, closed) {
  if (!(r > 0)) return pts.map(p => p.slice());
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (!closed && (i === 0 || i === n - 1)) { out.push(p.slice()); continue; }
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const v1 = [a[0] - p[0], a[1] - p[1]], v2 = [b[0] - p[0], b[1] - p[1]];
    const l1 = Math.hypot(...v1), l2 = Math.hypot(...v2);
    const d = Math.min(r, l1 * 0.45, l2 * 0.45);
    if (d < 1e-5) { out.push(p.slice()); continue; }
    const s = [p[0] + v1[0] / l1 * d, p[1] + v1[1] / l1 * d], e = [p[0] + v2[0] / l2 * d, p[1] + v2[1] / l2 * d];
    for (let k = 0; k <= segs; k++) { const t = k / segs, u = 1 - t; out.push([u * u * s[0] + 2 * u * t * p[0] + t * t * e[0], u * u * s[1] + 2 * u * t * p[1] + t * t * e[1]]); }
  }
  return out;
}
const signedArea = loop => { let a = 0; for (let i = 0; i < loop.length; i++) { const p = loop[i], q = loop[(i + 1) % loop.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
/** 回転体の断面の閉じた輪郭（右半分。軸の上の点も含む） */
export function latheLoop(pc, lod = 0) {
  const pts = roundCorners(pc.pts.map(([x, y]) => [Math.max(0, x), y]), lod ? 0 : fine(pc, 'corner'), capOf(pc, 'cornerSegs', 4), false);
  let loop = [[0, pts[0][1]], ...pts, [0, pts[pts.length - 1][1]]];
  loop = loop.filter((v, i) => i === 0 || Math.hypot(v[0] - loop[i - 1][0], v[1] - loop[i - 1][1]) > 1e-6);
  if (signedArea(loop) < 0) loop.reverse();
  return loop;
}

// ---- 断面をつなぐ形 ----
const SEC0 = { y: 0, w: 0.1, n: 2, x: 0, z: 0 };
/** 断面を高さの順に、足りない項目を埋めて */
export const loftSecs = pc => (pc.secs ?? []).map(s => ({ ...SEC0, ...s, f: s.f ?? s.w ?? SEC0.w, b: s.b ?? s.f ?? s.w ?? SEC0.w })).sort((a, b) => a.y - b.y);
const SEC_KEYS = ['y', 'w', 'f', 'b', 'n', 'x', 'z'];
const closed = s => !(s.w > 1e-6) && !(s.f > 1e-6) && !(s.b > 1e-6);
/** 断面と断面の間を steps に分けた輪の並び（hard の断面で区切り、区切りの中は Catmull-Rom でなめらかに） */
function loftRings(pc, lod) {
  const secs = loftSecs(pc), steps = lod ? 1 : Math.max(1, Math.round(val(pc, 'steps'))), out = [];
  if (secs.length < 2) return secs;
  const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i < secs.length - 1; i++) {
    const s1 = secs[i], s2 = secs[i + 1];
    // 幅 0 で閉じる端（hard でない）：先を丸くする（四分の一の楕円）。その隣の区間は、丸みの終わりから真っすぐ始める
    const tipLo = i === 0 && closed(s1) && !s1.hard, tipHi = i === secs.length - 2 && closed(s2) && !s2.hard;
    const s0 = i > 0 && !s1.hard ? (i === 1 && closed(secs[0]) && !secs[0].hard ? s2 : secs[i - 1]) : s1;
    const s3 = i + 2 < secs.length && !s2.hard ? (i === secs.length - 3 && closed(secs[i + 2]) && !secs[i + 2].hard ? s1 : secs[i + 2]) : s2;
    const n = tipLo || tipHi ? Math.max(steps, 3) : steps;
    for (let k = i ? 1 : 0; k <= n; k++) {
      const t = k / n, r = {};
      if (k === 0) Object.assign(r, s1); else if (k === n) Object.assign(r, s2);
      else if (tipLo || tipHi) {
        const a = (tipLo ? t : 1 - t) * Math.PI / 2, tip = tipLo ? s1 : s2, wide = tipLo ? s2 : s1, u = Math.sin(a), v = 1 - Math.cos(a);
        for (const key of SEC_KEYS) r[key] = key === 'w' || key === 'f' || key === 'b' ? wide[key] * u : key === 'n' ? wide.n : tip[key] + (wide[key] - tip[key]) * v;
      } else for (const key of SEC_KEYS) r[key] = key === 'y' ? s1.y + (s2.y - s1.y) * t : cr(s0[key], s1[key], s2[key], s3[key], t);
      r.w = Math.max(0, r.w); r.f = Math.max(0, r.f); r.b = Math.max(0, r.b); r.n = Math.max(0.5, r.n);
      out.push(r);
    }
  }
  return out;
}
/** 角のある断面の輪（右半分 pts と、その鏡像。まわる向きは丸い断面と同じ：+x → 前 → −x → 後ろ） */
function polyRing(sec) {
  const h = sec.pts, x0 = sec.x ?? 0, z0 = sec.z ?? 0, out = [];
  for (let i = h.length - 1; i >= 0; i--) out.push([x0 + h[i][0], sec.y, z0 + h[i][1]]);                       // 後ろの中央 → 右の横 → 前の中央
  for (let i = 0; i < h.length; i++) if (Math.abs(h[i][0]) > 1e-9) out.push([x0 - h[i][0], sec.y, z0 + h[i][1]]);   // 前 → 左の横 → 後ろ（中央の点は入れない）
  return out;
}
export const loftPoly = pc => (pc.secs ?? []).length >= 2 && pc.secs.every(s => Array.isArray(s.pts) && s.pts.length === pc.secs[0].pts.length && s.pts.length >= 2);
function loftGeo(pc, lod) {
  const poly = loftPoly(pc);
  const rings = poly ? pc.secs.slice().sort((a, b) => a.y - b.y) : loftRings(pc, lod), seg0 = Math.max(3, Math.round(segsOf(pc, lod, 8)));
  const P = poly ? rings.map(polyRing) : rings.map(r => Array.from({ length: seg0 }, (_, k) => {
    const t = (k + 0.5) / seg0 * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), e = 2 / r.n;
    return [r.x + r.w * Math.sign(c) * Math.abs(c) ** e, r.y, r.z + (s >= 0 ? r.f : r.b) * Math.sign(s) * Math.abs(s) ** e];
  }));
  const seg = P[0]?.length ?? 0;
  if (poly && P.some(r => r.length !== seg)) return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3)).setAttribute('normal', new THREE.BufferAttribute(new Float32Array(0), 3));
  const tri = [];
  const put = (a, b, c) => {   // つぶれた三角形（幅 0 の断面）は入れない
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) > 1e-10) tri.push(...a, ...b, ...c);
  };
  for (let j = 0; j < P.length - 1; j++) for (let k = 0; k < seg; k++) {
    const a = P[j][k], b = P[j][(k + 1) % seg], c = P[j + 1][(k + 1) % seg], d = P[j + 1][k];
    put(a, d, c); put(a, c, b);
  }
  if (P.length) {
    const mid = R => { const c = [0, 0, 0]; for (const q of R) for (let k = 0; k < 3; k++) c[k] += q[k] / R.length; return c; };
    const cl = mid(P[0]), ch = mid(P[P.length - 1]);
    for (let k = 0; k < seg; k++) { put(cl, P[0][k], P[0][(k + 1) % seg]); put(ch, P[P.length - 1][(k + 1) % seg], P[P.length - 1][k]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tri), 3));
  g.computeVertexNormals();
  return tri.length ? toCreasedNormals(g, (poly ? 2 : 35) * D) : g;
}

// ---- 蛇腹 ----
/** 蛇腹の軸の上の点と向き：根元から長さ h 進んだ所の { o: 点, t: 進む向き, n: 曲がる側の向き, b: 横の向き } */
function bellowsFrame(pc) {
  const L = Math.max(1e-4, val(pc, 'len')), th = val(pc, 'bend') * D, ph = val(pc, 'bendDir') * D;
  const dir = [Math.sin(ph), 0, Math.cos(ph)], b = [dir[2], 0, -dir[0]];   // b = y × dir
  return h => {
    if (Math.abs(th) < 1e-6) return { o: [0, h, 0], t: [0, 1, 0], n: dir, b };
    const R = L / th, a = h / R, s = Math.sin(a), c = Math.cos(a);
    return { o: [R * (1 - c) * dir[0], R * s, R * (1 - c) * dir[2]], t: [dir[0] * s, c, dir[2] * s], n: [dir[0] * c, -s, dir[2] * c], b };
  };
}
/** 蛇腹の形：根元の受け → 輪 → 先の受けを、1 本のつながった管として軸に沿って回す（断面 [r, h] の並び）。両端だけをふさぐ */
function bellowsGeo(pc, lod) {
  const L = Math.max(1e-4, val(pc, 'len')), rOut = Math.max(1e-4, val(pc, 'rOut')), rIn = Math.min(rOut, Math.max(1e-4, val(pc, 'rIn')));
  const capA = Math.max(0, Math.min(val(pc, 'capA'), L * 0.45)), capB = Math.max(0, Math.min(val(pc, 'capB'), L * 0.45)), capR = rOut * Math.max(1, val(pc, 'capR'));
  const n = Math.max(1, Math.round(val(pc, 'rings'))), q = Math.max(0.6, val(pc, 'ringN'));
  // (書き出しでは、細い蛇腹（太さ 0.05 未満：18 m の XS で太さ数十 cm の管）は 6 角・輪の断面 2 つ：ネッカートの管 12 本で 1.2 万三角形だった [独自: 0.05])
  const thin = segCap() < Infinity && rOut * Math.max(...(pc.tf?.s ?? [1, 1, 1]).map(Math.abs)) < 0.05;
  const seg = Math.max(6, Math.round(thin ? 6 : segsOf(pc, lod, 6))), steps = Math.max(2, Math.round(lod || thin ? 2 : capOf(pc, 'ringSteps', 2)));
  const at = bellowsFrame(pc), p = (L - capA - capB) / n;
  // 受け：外の端は角を落とし、輪の側は谷の太さまで段で下りる
  const cap = (h0, dir, len) => { const c = Math.min(len * 0.25, capR * 0.15); return [[capR * 0.86, h0], [capR, h0 + dir * c], [capR, h0 + dir * (len - c * 0.5)], [Math.max(rIn, capR * 0.9), h0 + dir * len]]; };
  const prof = capA > 0 ? cap(0, 1, capA) : [];
  // 輪：谷 → 山 → 次の谷。1 つの輪を steps に分ける（輪の断面の形 ringN：1 = 山形、2 = 丸、大きいほど角ばる）
  for (let k = 0; k < n; k++) for (let i = 0; i < steps; i++) {
    const t = i / steps, u = Math.abs(2 * t - 1), f = Math.max(0, 1 - u ** q) ** (1 / q);
    prof.push([rIn + (rOut - rIn) * f, capA + (k + t) * p]);
  }
  prof.push([rIn, L - capB]);
  if (capB > 0) prof.push(...cap(L, -1, capB).reverse());
  const tri = [], put = (a, b, c) => tri.push(...a, ...b, ...c);
  const P = prof.map(([r, h]) => { const F = at(h); return Array.from({ length: seg }, (_, j) => { const w = (j + 0.5) / seg * Math.PI * 2, cu = Math.cos(w) * r, sv = Math.sin(w) * r; return [0, 1, 2].map(i => F.o[i] + cu * F.n[i] + sv * F.b[i]); }); });
  for (let j = 0; j < P.length - 1; j++) for (let k = 0; k < seg; k++) { const a = P[j][k], b = P[j][(k + 1) % seg], c = P[j + 1][(k + 1) % seg], d = P[j + 1][k]; put(a, c, d); put(a, b, c); }
  const lo = at(prof[0][1]).o, hi = at(prof[prof.length - 1][1]).o;
  for (let k = 0; k < seg; k++) { put(lo, P[0][(k + 1) % seg], P[0][k]); put(hi, P[P.length - 1][k], P[P.length - 1][(k + 1) % seg]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tri), 3));
  g.computeVertexNormals();
  return tri.length ? toCreasedNormals(g, 40 * D) : g;
}

/**
 * 曲がる蛇腹の骨の割合：{ to: 先の骨の組, a: 根元（割合 0）, b: 先（割合 1）, pivot: 先の骨が回る点 }（パーツの座標。pos を足したもの）。
 * 頂点の割合は、a → b の上へ落とした位置（0〜1）。曲がっていない蛇腹でなければ null
 */
export function blendOf(pc) {
  if (kindOf(pc) !== 'bellows' || !pc.blendTo) return null;
  const L = Math.max(1e-4, val(pc, 'len')), at = bellowsFrame(pc), m = tfMatrix(pc.tf), p = pc.pos ?? [0, 0, 0];
  const put = h => new THREE.Vector3(...at(h).o).applyMatrix4(m).add(new THREE.Vector3(...p)).toArray().map(v => Math.round(v * 1e6) / 1e6);
  return { to: pc.blendTo, a: put(Math.min(val(pc, 'capA'), L * 0.45)), b: put(L - Math.min(val(pc, 'capB'), L * 0.45)), pivot: put(L / 2) };
}

// ---- ブロック 1 個の形（ブロックの座標） ----
const SIDE_TURN = new THREE.Matrix4().makeRotationY(-Math.PI / 2);   // 横の断面：x → 奥行き z。x に押し出す
const TOP_TURN = new THREE.Matrix4().makeRotationX(Math.PI / 2);     // 上の断面：y → 奥行き z。y に押し出す
let evaluator = null;
const csg = () => (evaluator ??= Object.assign(new Evaluator(), { attributes: ['position', 'normal'], useGroups: false }));
const brushOf = g => { const b = new Brush(g); b.updateMatrixWorld(); return b; };
/** 押し出した形 g から、横・上の断面の内側だけを残す（3 面図の重なり） */
function carve(g, pc) {
  g.clearGroups(); g.computeBoundingBox();
  const reach = g.boundingBox.getSize(new THREE.Vector3()).length() + 1;
  let brush = brushOf(g);
  for (const [pts, turn] of [[pc.side, SIDE_TURN], [pc.top, TOP_TURN]]) {
    if (!Array.isArray(pts) || pts.length < 3) continue;
    const loop = roundCorners(pts, fine(pc, 'corner'), capOf(pc, 'cornerSegs', 4), true);
    const prism = new THREE.ExtrudeGeometry(new THREE.Shape(loop.map(([a, b]) => new THREE.Vector2(a, b))), { depth: 2 * reach, bevelEnabled: false, curveSegments: 1 });
    prism.translate(0, 0, -reach).applyMatrix4(turn);
    prism.deleteAttribute('uv'); prism.clearGroups();
    const next = csg().evaluate(brush, brushOf(prism), INTERSECTION);
    prism.dispose();
    if (!next.geometry.attributes.position?.count) { next.geometry.dispose(); continue; }   // 重ならない：そのまま
    if (brush.geometry !== g) brush.geometry.dispose();
    brush = next;
  }
  if (brush.geometry !== g) g.dispose();
  return brush.geometry;
}
function flipWinding(g) {
  for (const name of ['position', 'normal']) {
    const a = g.attributes[name].array;
    for (let i = 0; i < a.length; i += 9) for (let k = 0; k < 3; k++) { const t = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = t; }
  }
}
/**
 * つぶれた三角形（面積 0：回転体の軸の上の蓋の三角形など、2 つの頂点が同じ所にある物）を抜いた形。抜く物が無ければ g そのまま（抜いた時は g を捨てる）。
 * 削る計算（three-bvh-csg）は、つぶれた三角形が混ざると、三角形の中の頂点の並びによって、その隣の面（回転体の蓋 = 削った穴の底）を落とす事がある。
 * ミラーの写しは巻きを返す（flipWinding）ので頂点の並びが変わり、ミラーの側だけ穴の底が抜けて向こうが透けた
 * [テスター WonD さん 2026-12-09 #不具合報告用「ミラー化した引くはたらきブロックで削った先の奥側のポリゴンが抜けてしまう」、issue 1676]。
 * 面積 0 の三角形は絵にも陰（toCreasedNormals：向き 0 で足されない）にも出ないので、削る計算に渡す形（削られる側・削る側）からだけ抜く
 */
function dropFlat(g) {
  const a = g.attributes.position.array, n = g.attributes.normal.array, keep = [];
  for (let i = 0; i < a.length; i += 9) {
    const ux = a[i + 3] - a[i], uy = a[i + 4] - a[i + 1], uz = a[i + 5] - a[i + 2], vx = a[i + 6] - a[i], vy = a[i + 7] - a[i + 1], vz = a[i + 8] - a[i + 2];
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) > 1e-12) keep.push(i);
  }
  if (keep.length * 9 === a.length) return g;
  const pos = new Float32Array(keep.length * 9), nor = new Float32Array(keep.length * 9);
  keep.forEach((i, k) => { pos.set(a.subarray(i, i + 9), k * 9); nor.set(n.subarray(i, i + 9), k * 9); });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.dispose();
  return out;
}
/** 置き方 tf の行列（位置·回転·拡大·pre） */
export function tfMatrix(tf) {
  if (!tf) return new THREE.Matrix4();
  const r = tf.r ?? [0, 0, 0];
  const m = new THREE.Matrix4().compose(new THREE.Vector3(...(tf.p ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0] * D, r[1] * D, r[2] * D, 'XYZ')), new THREE.Vector3(...(tf.s ?? [1, 1, 1])));
  if (Array.isArray(tf.pre)) m.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tf.pre[0] * D, tf.pre[1] * D, tf.pre[2] * D, 'XYZ')));
  return m;
}
/** 3×3 の対称行列 A（行の並び）の固有値と固有ベクトル（ヤコビ法）：{ val: [λ0, λ1, λ2], vec: [v0, v1, v2]（列ベクトル） } */
function eigenSym3(A) {
  const a = A.map(r => r.slice()), V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    const off = Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]);
    if (off < 1e-15) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-18) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
      for (let k = 0; k < 3; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < 3; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
    }
  }
  return { val: [a[0][0], a[1][1], a[2][2]], vec: [0, 1, 2].map(j => [V[0][j], V[1][j], V[2][j]]) };
}
const det3 = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
/**
 * 行列 M（位置・回転・拡大と、斜めのつぶれ）を置き方 tf にする（issue 1493）。位置·回転·拡大で表せる時はそれだけ（pre を持たない）。
 * 表せない時は、線形の部分を 回転 U · 拡大 Σ · 回転 Vᵀ に分けて（特異値分解：極分解 L = R·P、P = V·Σ·Vᵀ）、r = U、s = Σ、pre = Vᵀ にする。
 * old：前の置き方。pre の軸の並び・向きは、前の pre（無ければ回さない向き）にいちばん近くなるように選ぶ（数値が跳ばない）。
 * opt.pre = false：pre を使わない（表せなければ、位置・回転・拡大に分けた近い物。取り込んだ形 mesh は pre を知らない）
 */
export function tfFromMatrix(M, old = null, opt = {}) {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  M.decompose(p, q, s);
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ'), plain = { p: p.toArray(), r: [e.x / D, e.y / D, e.z / D], s: s.toArray() };
  const same = (A, B) => A.elements.every((v, k) => Math.abs(v - B.elements[k]) <= 1e-7 * Math.max(1, Math.abs(v)));
  if (opt.pre === false || same(tfMatrix(plain), M)) return plain;
  const el = M.elements, L = [[el[0], el[4], el[8]], [el[1], el[5], el[9]], [el[2], el[6], el[10]]];
  if (Math.abs(det3(L)) < 1e-12) return plain;
  // 極分解：R ← (R + R⁻ᵀ) / 2 をくり返すと直交の R に寄る（鏡に映した置き方なら行列式 −1 の R）。P = Rᵀ·L（対称）
  const inv3 = m => { const v = new THREE.Matrix3().set(...m.flat()).invert().elements; return [[v[0], v[3], v[6]], [v[1], v[4], v[7]], [v[2], v[5], v[8]]]; };
  let R = L.map(r => r.slice());
  for (let it = 0; it < 100; it++) {
    const Ri = inv3(R), N = R.map((r, i) => r.map((v, j) => (v + Ri[j][i]) / 2));
    const d = Math.max(...N.flat().map((v, k) => Math.abs(v - R.flat()[k]))); R = N;
    if (d < 1e-14) break;
  }
  const P0 = [0, 1, 2].map(i => [0, 1, 2].map(j => R[0][i] * L[0][j] + R[1][i] * L[1][j] + R[2][i] * L[2][j]));
  const { val, vec } = eigenSym3(P0.map((r, i) => r.map((v, j) => (v + P0[j][i]) / 2)));
  // V の列の並び・向き：前の pre の軸（Vᵀ の行 = V の列）にいちばん近い物から
  const pm = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...(old?.pre ?? [0, 0, 0]).map(v => v * D), 'XYZ')).elements;
  const want = [0, 1, 2].map(i => [pm[i], pm[4 + i], pm[8 + i]]);   // 前の Vᵀ の行 i
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const free = [0, 1, 2], cols = [], lam = [];
  for (const w of want) {
    const j = free.reduce((b, k) => (Math.abs(dot(vec[k], w)) > Math.abs(dot(vec[b], w)) ? k : b));
    free.splice(free.indexOf(j), 1);
    const sg = dot(vec[j], w) < 0 ? -1 : 1; cols.push(vec[j].map(v => v * sg)); lam.push(val[j]);
  }
  const Vm = [0, 1, 2].map(i => [0, 1, 2].map(j => cols[j][i]));
  if (det3(Vm) < 0) { for (const r of Vm) r[2] = -r[2]; }   // 回転にする（固有ベクトルの向きは自由）
  const U = R.map(r => [0, 1, 2].map(j => r[0] * Vm[0][j] + r[1] * Vm[1][j] + r[2] * Vm[2][j]));
  if (det3(U) < 0) { for (const r of U) r[0] = -r[0]; lam[0] = -lam[0]; }   // 鏡に映した置き方：x の拡大を負に（今までの置き方と同じ持ち方）
  const m4 = m => new THREE.Matrix4().set(m[0][0], m[0][1], m[0][2], 0, m[1][0], m[1][1], m[1][2], 0, m[2][0], m[2][1], m[2][2], 0, 0, 0, 0, 1);
  const eu = new THREE.Euler().setFromRotationMatrix(m4(U), 'XYZ'), ep = new THREE.Euler().setFromRotationMatrix(m4(Vm).transpose(), 'XYZ');
  return { p: p.toArray(), r: [eu.x / D, eu.y / D, eu.z / D], s: lam, pre: [ep.x / D, ep.y / D, ep.z / D] };
}
/** 断面の辺を、横（x）の幅 dx ごとに点を足して分ける（円状に曲げる時、長い辺も弧に沿って曲がるように） */
function splitX(pts, dx) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], n = Math.max(1, Math.min(400, Math.ceil(Math.abs(b[0] - a[0]) / dx)));
    for (let k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}
/** ブロックの形（置き方 tf まで掛けたもの。繰り返し・ミラー・引くはまだ）。lod 1：面取りなし・粗い回転体（遠くの LOD 用）。
 *  raw：置き方 tf を掛けない、dx：押し出しの断面の辺を横の幅 dx ごとに分ける（どちらも円状に曲げる時。bentCopies） */
function baseGeo(pc, lod = 0, { raw = false, dx = 0 } = {}) {
  const kind = kindOf(pc);
  let g;
  if (kind === 'mesh') {   // 取り込んだ形：まだ Ver2 では形を持たない
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(0), 3));
    return g;
  }
  if (kind === 'fused') {   // 合体した形：作った時の三角形そのまま（遠くの LOD も同じ）
    g = new THREE.BufferGeometry();
    const t = pc.tris ?? [];
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(t), 3));
    if (pc.nors?.length === t.length) g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pc.nors), 3)); else g.computeVertexNormals();
  } else if (kind === 'hull') {
    // 滑らかな陰の印（smoothF・smoothE、issue 1750）：選んだ面・辺だけ法線をならす。角度でつなぐ smooth もある時は両方（印の辺と、角度より小さく折れる辺）。
    // smoothCut（パーツエディタの「つなぐ角度」で入れた形に付く）がある時は、smooth だけでもこちらで：面取りの前の面の折れで見て、面取りをまたいでつなぐ（issue 2133）。
    // 印の無い前からの形（出ている機体の兜など 7 個）は、見た目を変えないよう前のつなぎ方のまま
    const bevel = lod ? 0 : fine(pc, 'bevel'), marks = !lod && (hasSmoothMarks(pc) || (pc.smooth > 0 && pc.smoothCut && (bevel > 0 || (pc.planes ?? []).some(p => p[4] > 0)))) ? { smoothF: pc.smoothF, smoothE: pc.smoothE, angle: pc.smooth ?? 0 } : null;
    const h = buildHull(pc.planes ?? [], { bevel, bevelSegs: capOf(pc, 'bevelSegs', 4), reach: hullReach(pc.planes ?? []), marks });
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(h.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(h.normals, 3));
    // smooth（度）：隣り合う面の折れがこの角度より小さい所だけ陰をなめらかにつなぐ（細かい面で作った膨らみの格子を消す）。縁のように大きく折れる所は角のまま。省くと今までどおり面ごとに平ら
    if (!lod && !marks && pc.smooth > 0) g = toCreasedNormals(g, pc.smooth * D);
  } else if (kind === 'extrude') {
    const depth = Math.max(0.002, val(pc, 'depth'));
    let pts = roundCorners(pc.pts, lod ? 0 : fine(pc, 'corner'), capOf(pc, 'cornerSegs', 4), true);
    if (signedArea(pts) < 0) pts.reverse();
    if (dx > 0) pts = splitX(pts, dx);
    const b = lod ? 0 : Math.min(fine(pc, 'bevel'), depth * 0.45), inner = Math.max(0.001, depth - 2 * b);
    g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: inner, curveSegments: 1, bevelEnabled: b > 0.0002, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: capOf(pc, 'bevelSegs', 4) });
    g.translate(0, 0, -inner / 2);
    const taper = val(pc, 'taper'), tiltY = val(pc, 'tiltY'), ridge = val(pc, 'ridge'), pos = g.attributes.position, half = depth / 2;
    if (taper !== 1) for (let i = 0; i < pos.count; i++) { const s = 1 + (taper - 1) * (pos.getZ(i) + half) / depth; pos.setXY(i, pos.getX(i) * s, pos.getY(i) * s); }
    if (tiltY || ridge) for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) * Math.max(0.05, 1 + tiltY * pos.getY(i) - ridge * Math.abs(pos.getX(i))));
    g.deleteAttribute('uv');
    if (!lod && (pc.side || pc.top)) g = carve(g, pc);
    g = toCreasedNormals(g, 35 * D);
  } else if (kind === 'loft') {
    g = loftGeo(pc, lod);
  } else if (kind === 'bellows') {
    g = bellowsGeo(pc, lod);
  } else {
    g = new THREE.LatheGeometry(latheLoop(pc, lod).map(([x, y]) => new THREE.Vector2(x, y)), Math.max(3, Math.round(segsOf(pc, lod, 8))));
    g.deleteAttribute('uv');
    g = toCreasedNormals(g, 35 * D);
  }
  if (g.index) g = g.toNonIndexed();
  if (pc.tf && !raw) { const m = tfMatrix(pc.tf); g.applyMatrix4(m); if (m.determinant() < 0) flipWinding(g); }
  return g;
}
/**
 * 円状に曲げる前に、三角形を決まった縦の線 x = x0 + k dx（k は整数）で切り分ける。曲げは頂点だけを動かすので、横に長い三角形は
 * 弧にならず弦のまま残る：正面の面（押し出しの蓋）・面取り・上や横の断面で削った面が、曲がった縁から離れたり、はみ出したりしていた（issue 1489）。
 * 線は全部の三角形で同じで、辺と線の交わりは辺の 2 点を決まった順に並べてから求めるので、隣の三角形と同じ点で分かれ、すき間（T 字の継ぎ目）はできない。
 * 蓋の三角形分割は細長い三角形が多く、そのまま切ると数が膨らむので、同じ平面の切れ端を縦の帯ごとにまとめて、輪郭から三角形に分け直す
 * （帯の中の、上下とも同じ縦の線の上にある点は、隣の帯の同じ面でも同じく省かれるので、すき間はできない）
 */
function splitWideX(g, dx, x0) {
  const a = g.attributes.position.array, out = [];
  const cut = (p, q, c) => { if (p[0] > q[0] || (p[0] === q[0] && (p[1] > q[1] || (p[1] === q[1] && p[2] > q[2])))) [p, q] = [q, p]; const t = (c - p[0]) / (q[0] - p[0]); return [c, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]; };
  const fan = (poly, to) => { for (let k = 1; k + 1 < poly.length; k++) to.push(...poly[0], ...poly[k], ...poly[k + 1]); };
  const groups = new Map();   // 帯の番号と平面 → { n: 法線, tris: [] }
  for (let i = 0; i < a.length; i += 9) {
    let poly = [[a[i], a[i + 1], a[i + 2]], [a[i + 3], a[i + 4], a[i + 5]], [a[i + 6], a[i + 7], a[i + 8]]];
    const [p0, p1, p2] = poly, u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    const n0 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], nl = Math.hypot(...n0), n = n0.map(c => c / nl);
    const xs = poly.map(p => p[0]), lo = Math.min(...xs), hi = Math.max(...xs);
    let k = Math.floor((lo - x0) / dx + 1e-9);
    const put = piece => {
      if (piece.length < 3) return;
      if (!(nl > 1e-14)) { fan(piece, out); return; }
      const key = `${k}|${n.map(c => Math.round(c * 1e4)).join(',')}|${Math.round((n[0] * p0[0] + n[1] * p0[1] + n[2] * p0[2]) * 1e6)}`;
      let gr = groups.get(key); if (!gr) groups.set(key, gr = { n, k, tris: [] });
      fan(piece, gr.tris);
    };
    for (let c = x0 + (k + 1) * dx; c < hi - 1e-9; c = x0 + (k + 1) * dx) {
      if (c <= lo + 1e-9) { k++; continue; }
      const left = [], right = [];
      for (let j = 0; j < poly.length; j++) {
        const p = poly[j], q = poly[(j + 1) % poly.length];
        if (p[0] <= c) left.push(p); if (p[0] >= c) right.push(p);
        if ((p[0] < c && q[0] > c) || (p[0] > c && q[0] < c)) { const m = cut(p, q, c); left.push(m); right.push(m); }
      }
      put(left); k++;
      poly = right;
      if (poly.length < 3) break;
    }
    put(poly);
  }
  for (const gr of groups.values()) if (!retri(gr, dx, x0, out)) out.push(...gr.tris);
  const s = new THREE.BufferGeometry();
  s.setAttribute('position', new THREE.BufferAttribute(new Float32Array(out), 3));
  g.dispose();
  return s;
}
/** 同じ平面・同じ帯の三角形を、外の輪郭から分け直す（splitWideX）。できない形（輪郭が閉じない、枝分かれする）は false：切れ端のまま使う */
function retri(gr, dx, x0, out) {
  const t = gr.tris;
  if (t.length <= 9) return false;
  const keyOf = (i) => `${Math.round(t[i] * 1e7)},${Math.round(t[i + 1] * 1e7)},${Math.round(t[i + 2] * 1e7)}`;
  const pts = new Map(), edges = new Map();
  for (let i = 0; i < t.length; i += 9) for (let e = 0; e < 3; e++) {
    const ia = i + e * 3, ib = i + ((e + 1) % 3) * 3, ka = keyOf(ia), kb = keyOf(ib);
    if (ka === kb) continue;
    pts.set(ka, [t[ia], t[ia + 1], t[ia + 2]]); pts.set(kb, [t[ib], t[ib + 1], t[ib + 2]]);
    const back = `${kb}>${ka}`;
    if (edges.has(back)) edges.delete(back); else edges.set(`${ka}>${kb}`, [ka, kb]);
  }
  // 残った辺（向きのある外の輪郭）をつないで輪にする
  const next = new Map();
  for (const [ka, kb] of edges.values()) { if (next.has(ka)) return false; next.set(ka, kb); }
  const loops = [], seen = new Set();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop = []; let k = start;
    while (!seen.has(k)) { seen.add(k); loop.push(pts.get(k)); k = next.get(k); if (k === undefined) return false; }
    if (k !== start || loop.length < 3) return false;
    loops.push(loop);
  }
  // 平面の 2D（法線のいちばん大きい軸を落とす。向きは法線に合わせる）
  const n = gr.n, ax = [0, 1, 2].reduce((m, i) => (Math.abs(n[i]) > Math.abs(n[m]) ? i : m), 0), [ia, ib] = ax === 0 ? [1, 2] : ax === 1 ? [2, 0] : [0, 1], sg = Math.sign(n[ax]) || 1;
  const to2 = p => new THREE.Vector2(p[ia], p[ib] * sg);
  const area = l => { let s = 0; for (let i = 0; i < l.length; i++) { const p = to2(l[i]), q = to2(l[(i + 1) % l.length]); s += p.x * q.y - q.x * p.y; } return s / 2; };
  // 帯の両側の縦の線の上で、前後とも同じ線の上にある点を省く（隣の帯の同じ面でも同じ点が省かれる）
  const lines = [x0 + gr.k * dx, x0 + (gr.k + 1) * dx], onLine = p => lines.find(c => Math.abs(p[0] - c) < 1e-9);
  const slim = loops.map(l => l.filter((p, i) => { const c = onLine(p); if (c === undefined) return true; const q = l[(i - 1 + l.length) % l.length], r = l[(i + 1) % l.length]; return !(onLine(q) === c && onLine(r) === c); }));
  if (slim.some(l => l.length < 3)) return false;
  // 外の輪郭（左回り）ごとに、その中にある穴（右回り）を添えて分ける
  const outer = slim.filter(l => area(l) > 0), holes = slim.filter(l => area(l) < 0);
  if (!outer.length) return false;
  const inside = (p, l) => { const P = to2(p); let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) { const A = to2(l[i]), B = to2(l[j]); if ((A.y > P.y) !== (B.y > P.y) && P.x < (B.x - A.x) * (P.y - A.y) / (B.y - A.y) + A.x) c = !c; } return c; };
  const own = outer.map(() => []);
  for (const h of holes) { const i = outer.length === 1 ? 0 : outer.findIndex(o => inside(h[0], o)); if (i < 0) return false; own[i].push(h); }
  const tris = [];
  for (let o = 0; o < outer.length; o++) {
    const all = [outer[o], ...own[o]].flat(), faces = THREE.ShapeUtils.triangulateShape(outer[o].map(to2), own[o].map(h => h.map(to2)));
    if (!faces.length) return false;
    for (const f of faces) {
      let [p, q, r] = f.map(i => all[i]);
      const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      if ((u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2] < 0) [q, r] = [r, q];
      tris.push(...p, ...q, ...r);
    }
  }
  out.push(...tris);
  return true;
}
/** 円状に曲げる時の、自動の分割の数（弧の滑らかさ。円で 64：1 つの角が 5.6 度） */
export const arcAuto = pc => Math.max(Math.min(12, segCap()), Math.ceil(Math.min(1, val(pc, 'arc')) * Math.min(64, segCap())));
/** 作る人が入れた曲げの分割数 arcSegs（0・無しは自動）の範囲：円柱の分割数と同じ [匿名希望0907 さん 2027-01-01 #色々なツールへの要望、issue 2310; 範囲 独自] */
export const ARC_SEGS = [3, 64];
/** 円状に曲げる押し出しか（arc。上の説明） */
const bent = pc => kindOf(pc) === 'extrude' && val(pc, 'arc') > 1e-4;
/**
 * 入れた数（arcSegs）で分ける時の、縦の線の間隔を返す。線のすぐそば（float の丸めの差）の頂点は線の上へ寄せる：
 * 寄せないと、端や真ん中に幅がほぼ 0 の三角形ができて、減らした数より三角形が増える
 */
function snapX(g, segs, more) {
  const x0 = g.boundingBox.min.x, dx = Math.max(1e-4, (g.boundingBox.max.x - x0 + more) / segs), a = Float64Array.from(g.attributes.position.array);
  for (let i = 0; i < a.length; i += 3) { const c = x0 + Math.round((a[i] - x0) / dx) * dx; if (Math.abs(a[i] - c) < dx * 1e-5) a[i] = c; }
  g.setAttribute('position', new THREE.BufferAttribute(a, 3));
  return dx;
}
/**
 * 円状に曲げた押し出しの、繰り返しの写しごとの形（置き方 tf まで掛けたもの。ミラーはまだ）。
 * 写しを置き方の前の座標（断面の xy）に並べてから、まとめて 1 つの円の弧に沿わせる（写しの間隔 arrayStep はパーツの座標なので、置き方の向き・大きさを戻して並べる）
 */
function bentCopies(pc, lod, n, step) {
  const m = tfMatrix(pc.tf), back = new THREE.Matrix3().setFromMatrix4(m).invert(), s = new THREE.Vector3(...step).applyMatrix3(back);
  const arc = Math.min(1, val(pc, 'arc')), xs = pc.pts.map(q => q[0]);
  const span = (Math.max(...xs) - Math.min(...xs)) * Math.max(1, val(pc, 'taper')) + Math.abs(s.x) * (n - 1);
  const auto = lod ? Math.max(6, Math.ceil(arc * 24)) : arcAuto(pc), own = val(pc, 'arcSegs') > 0;   // 全体の横の長さを分ける数
  // 入れた数（arcSegs）：遠くの形（lod）は自動の数との小さい方、ゲームへの書き出しは円柱と同じ上限（segCap）まで
  const segs = own ? Math.max(ARC_SEGS[0], Math.min(Math.round(val(pc, 'arcSegs')), ARC_SEGS[1], lod ? auto : Infinity, segCap())) : auto;
  let dx = Math.max(1e-4, span / segs);
  let base = baseGeo(pc, lod, { raw: true, dx: own ? 0 : dx });
  if (base.index) base = base.toNonIndexed();
  base.computeBoundingBox();
  if (own) dx = snapX(base, segs, Math.abs(s.x) * (n - 1));
  base = splitWideX(base, dx, base.boundingBox.min.x);
  const copies = Array.from({ length: n }, (_, k) => (k ? base.clone().translate(s.x * k, s.y * k, s.z * k) : base));
  const box = new THREE.Box3();
  for (const g of copies) { g.computeBoundingBox(); box.union(g.boundingBox); }
  const L = Math.max(1e-4, box.max.x - box.min.x), th = arc * Math.PI * 2, R = L / th, xm = (box.min.x + box.max.x) / 2, yN = box.min.y + Math.min(val(pc, 'arcC'), R * 0.9);   // 長さを変えない線（中心から R）：いちばん下に、曲げの中心のずれを足す
  // （初めは真ん中の高さにしていたが、4 本のスリットは縦の幅が半径より大きく、曲げ 0.5 で内側のスリットが中心を越えて裏返った）
  return copies.map(g => {
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i++) {   // 中心 (xm, yN − R) の円：横の位置は角度へ、高さ yN からのずれは半径のずれへ
      const f = (a.getX(i) - xm) / R, r = R + (a.getY(i) - yN);
      a.setXY(i, xm + r * Math.sin(f), yN - R + r * Math.cos(f));
    }
    g = toCreasedNormals(g, 35 * D);
    if (pc.tf) { g.applyMatrix4(m); if (m.determinant() < 0) flipWinding(g); }
    return g;
  });
}
/** 繰り返し・ミラーで並ぶ 1 個ずつの形（パーツの座標から pos を引いたもの） */
function instances(pc, lod = 0) {
  const n = Math.max(1, Math.round(val(pc, 'arrayCount'))), st = val(pc, 'arrayStep'), p = pc.pos ?? [0, 0, 0];
  const bentGs = bent(pc) ? bentCopies(pc, lod, n, st) : null, base = bentGs ? null : baseGeo(pc, lod);
  if (n === 1 && !pc.mirror && !pc.mirrorZ) return bentGs ?? [base];
  const out = [], flips = flipsOf(pc);
  for (let k = 0; k < n; k++) {
    const g = bentGs ? bentGs[k] : k ? base.clone().translate(st[0] * k, st[1] * k, st[2] * k) : base;
    for (const f of flips) {   // パーツの x = 0（左右）・z = 0（前後）で反転（pos の分を戻してから）
      if (!f.x && !f.z) { out.push(g); continue; }
      const m = g.clone().translate(p[0], p[1], p[2]).scale(f.x ? -1 : 1, 1, f.z ? -1 : 1).translate(-p[0], -p[1], -p[2]);
      if (f.x !== f.z) flipWinding(m);   // （左右と前後の両方で返すと、向きは元に戻る）
      out.push(m);
    }
  }
  return out;
}
/** 1 個ずつの写しの並び（繰り返しの 1 個ごとに、この順）：元、左右ミラーの写し、前後ミラーの写し、左右・前後の両方の写し（持たない写しは抜く） */
const flipsOf = pc => [{ x: false, z: false }, ...(pc.mirror ? [{ x: true, z: false }] : []), ...(pc.mirrorZ ? [{ x: false, z: true }] : []), ...(pc.mirror && pc.mirrorZ ? [{ x: true, z: true }] : [])];
/** 1 個ずつの形の k 番め（instGeosOf・メッシュの userData.inst）が、左右・前後のどちらに返した写しか { x, z } */
/** ブロックの写しの返し方の全部（'' は元、'x' 左右・'z' 前後・'xz' 両方） */
export const flipNames = pc => flipsOf(pc).map(f => (f.x ? 'x' : '') + (f.z ? 'z' : ''));
export function instFlip(pc, k) { const f = flipsOf(pc); return f[(k ?? 0) % f.length]; }
function merge(geos, keep = false) {
  if (geos.length === 1) return geos[0];
  // （スジボリの溝の面は、墨の色ごとにまとめる）
  const ink = new Map(); for (const g of geos) for (const k of g.userData.ink ?? []) (ink.get(k.color) ?? ink.set(k.color, []).get(k.color)).push(k.geo);
  let n = 0; for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) { pos.set(g.attributes.position.array, o); nor.set(g.attributes.normal.array, o); o += g.attributes.position.count * 3; if (!keep) g.dispose(); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (ink.size) out.userData.ink = [...ink].map(([color, l]) => ({ color, geo: merge(l, true) }));
  return out;
}

// ---- できあがりの形（削った後）。ブロックごとに覚えておき、設定が変わったら作り直す ----
const shapeKey = pc => JSON.stringify([kindOf(pc), pc.planes, pc.pts, pc.depth, pc.bevel, pc.bevelSegs, pc.corner, pc.cornerSegs, pc.taper, pc.tiltY, pc.ridge, pc.arc, pc.arcC, pc.arcSegs, pc.segments, pc.secs, pc.steps, pc.rings, pc.rOut, pc.rIn, pc.len, pc.bend, pc.bendDir, pc.ringN, pc.ringSteps, pc.capA, pc.capB, pc.capR, pc.side, pc.top, pc.tf, pc.mirror, pc.mirrorZ, pc.arrayCount, pc.arrayStep, pc.pos, pc.smooth, pc.smoothCut, pc.smoothF, pc.smoothE, pc.fid]);   // （smooth・smoothF・smoothE：陰の付け方も形のうち。issue 1750。fid：合体した形の三角形の印、issue 1907）
const FINAL = new WeakMap();   // ブロック → { key, geo }
const STALE = new Set();       // 作り直して要らなくなった形（画面が付け替えた後で捨てる）
/** 作り直す前の形を捨てる（置いてあるメッシュを新しい形に付け替えた後で呼ぶ） */
export function disposeStale() { for (const g of STALE) { g.dispose(); for (const k of g.userData.ink ?? []) k.geo.dispose(); } STALE.clear(); }
const CUT = new WeakMap();     // 引くブロック → { key, geos: 1 個ずつの形（パーツの座標）, box }
function cutterOf(pc) {
  const key = shapeKey(pc), c = CUT.get(pc);
  if (c?.key === key) return c;
  const p = pc.pos ?? [0, 0, 0];
  // 円状に曲げた写しは 1 つの形にまとめて 1 回で削る（写しごとに続けて削ると、前に削った細い三角形をまた割って三角形の数が膨らみ、4 本のスリットで終わらなかった）
  const geos = (bent(pc) ? [merge(instances(pc))] : instances(pc)).map(g => { g = dropFlat(g); g.translate(p[0], p[1], p[2]); g.computeBoundingBox(); return g; });   // (dropFlat：つぶれた三角形を抜く。issue 1676)
  for (const g of c?.geos ?? []) g.dispose();
  const out = { key, geos }; CUT.set(pc, out);
  return out;
}
/**
 * 重なった 2 つ以上のブロックを 1 つの「引く」で抜くと、どのブロックにも同じ位置に穴の底・壁ができ、画面でもゲームでも色が混ざってちらついた
 * [依頼主 2027-01-01「－で抜いた穴がシャバシャバになる」]。下になるブロックほど、削る形を GROW × 段 だけ外へふくらませて抜き、面をずらす：
 * 見えるのは、並びでいちばん下（後から足した）ブロックの面だけになる。1 つだけを抜く時・重ならないブロックは、ふくらませない
 */
const GROW = 0.0004;   // [独自] パーツの長さ（機体の背丈 3.6 ほど）。v2.js のカメラ（近 0.01）の距離 5.6 で奥行きの 1 目盛りは 0.0002：0.0003 ではその距離でちらつきが残り、0.0006 は薄い筒・縁の減りが大きい（tools/v2holefighttest.ts）
const BOXES = new WeakMap();   // ブロック → { key, boxes: 1 個ずつの範囲（パーツの座標。削る前） }
function boxesOf(pc) {
  const key = shapeKey(pc), c = BOXES.get(pc);
  if (c?.key === key) return c.boxes;
  const p = new THREE.Vector3(...(pc.pos ?? [0, 0, 0]));
  const boxes = instances(pc).map(g => { g.computeBoundingBox(); const b = g.boundingBox.clone().translate(p); g.dispose(); return b; });
  BOXES.set(pc, { key, boxes });
  return boxes;
}
/** 削るブロック s が pc を抜く時の段：s で抜かれて pc と（s の中で）重なる、pc より後に並ぶブロックが無ければ 0、あればその段の最大 + 1 */
function cutRank(def, s, pc) {
  const from = def.pieces.indexOf(pc), on = def.pieces.slice(from, def.pieces.indexOf(s)).filter(q => q === pc || (drawn(q) && cutsOf(s, q)));
  if (on.length < 2) return 0;
  const subs = cutterOf(s).geos.map(g => g.boundingBox);
  // そのブロックの、s の形と重なる範囲
  const bits = on.map(q => boxesOf(q).flatMap(b => subs.filter(c => c.intersectsBox(b)).map(c => c.clone().intersect(b))));
  const rank = on.map(() => 0);
  for (let i = on.length - 2; i >= 0; i--) for (let j = i + 1; j < on.length; j++) if (rank[j] >= rank[i] && bits[i].some(a => bits[j].some(b => a.intersectsBox(b)))) rank[i] = rank[j] + 1;
  return rank[0];
}
/** 形 g（閉じた三角形）を、面ごとに d だけ外へふくらませた写し。同じ位置の頂点はいっしょに動かすので、閉じたまま */
function grow(g, d) {
  const out = g.clone(), a = out.attributes.position, at = new Map(), u = new THREE.Vector3(), v = new THREE.Vector3(), w = new THREE.Vector3(), keys = [];
  for (let i = 0; i < a.count; i += 3) {
    u.fromBufferAttribute(a, i); v.fromBufferAttribute(a, i + 1).sub(u); w.fromBufferAttribute(a, i + 2).sub(u);
    const n = v.clone().cross(w).normalize();
    for (let k = i; k < i + 3; k++) {
      const key = [a.getX(k), a.getY(k), a.getZ(k)].map(x => Math.round(x * 1e5)).join();
      const ns = at.get(key) ?? at.set(key, []).get(key);
      keys.push(key);
      if (n.lengthSq() > 0.5 && !ns.some(m => m.dot(n) > 0.9999)) ns.push(n);
    }
  }
  const move = new Map();
  for (const [key, ns] of at) {   // 面の向きの和を、どの面からも d 以上離れる長さに（とがった所・へこんだ所は 4 倍まで）
    const m = ns.reduce((t, n) => t.add(n), new THREE.Vector3());
    const least = Math.min(...ns.map(n => n.dot(m)));
    m.multiplyScalar(d / Math.max(least, 0.25));
    move.set(key, m.clampLength(0, 4 * d));
  }
  for (let i = 0; i < a.count; i++) { const m = move.get(keys[i]); a.setXYZ(i, a.getX(i) + m.x, a.getY(i) + m.y, a.getZ(i) + m.z); }
  out.computeBoundingBox();
  return out;
}
/**
 * パーツ def のブロック pc の、できあがりの形（1 個ずつ：繰り返し・ミラーの写しごと）。「引く」ブロックは、自分より上に並ぶブロックを削る。
 * カタログのパーツ（自分のパーツでないもの）も削られる。一度作ったらそのまま
 */
let held = false;
/**
 * f の間は「引く」の計算をしない [依頼主 2027-01-02「形が決まってから引けばいいのに」]：動かしている間に使う。
 * 引くブロックだけが変わったブロックは前の穴のまま、自分の形が変わったブロックは穴の無い形を返す。済んだら、f の外でもう一度求めると引いた形になる
 */
export function holdCuts(f) { held = true; try { return f(); } finally { held = false; } }
function finalOf(def, pc) {
  const c = FINAL.get(pc);
  if (c && !def.user) return c;   // カタログのパーツは、一度作ったらそのまま
  let cutters = cuttersOf(def, pc);
  const own = def.user ? shapeKey(pc) + (pc.formAt ? JSON.stringify(pc.formAt) : '') : '', wait = held && c && cutters.length > 0 && !isSub(pc);
  if (wait && c.own === own) return c;
  if (wait) cutters = [];
  const ranks = isSub(pc) ? [] : cutters.map(s => cutRank(def, s, pc));
  let solidKey = def.user ? shapeKey(pc) + cutters.map(shapeKey).join('') + ranks.join() + (pc.formAt ? JSON.stringify(pc.formAt) : '') : '';
  if (wait) solidKey = `引く前 ${solidKey}`;   // （離した後、引いた形と取り違えない）
  const key = solidKey + (def.user && hasSuji(pc) ? JSON.stringify(pc.suji) : '');
  if (c?.key === key) return c;
  let insts;
  if (c && c.solidKey === solidKey && !pc.formAt) insts = c.solid;   // （型を動かしただけ：彫る前の形はそのまま使う）
  else if (!cutters.length || isSub(pc)) insts = instances(pc);
  else {
    const p = pc.pos ?? [0, 0, 0], subs = cutters.flatMap((s, i) => (ranks[i] ? cutterOf(s).geos.map(g => grow(g, GROW * ranks[i])) : cutterOf(s).geos));
    insts = instances(pc).map(g => {
      g = dropFlat(g);   // （削られる側のつぶれた三角形も抜く。issue 1676）
      g.translate(p[0], p[1], p[2]); g.computeBoundingBox();
      let brush = brushOf(g);
      for (const s of subs) {
        if (!g.boundingBox.intersectsBox(s.boundingBox)) continue;
        const next = csg().evaluate(brush, brushOf(s), SUBTRACTION);
        if (brush.geometry !== g) brush.geometry.dispose();
        brush = next;
      }
      const out = brush.geometry;
      if (out !== g) g.dispose();
      const r = out.index ? out.toNonIndexed() : out;
      return r.translate(-p[0], -p[1], -p[2]);
    });
    cutters.forEach((s, i) => { if (ranks[i]) for (const g of subs.splice(0, cutterOf(s).geos.length)) g.dispose(); else subs.splice(0, cutterOf(s).geos.length); });   // （ふくらませた写しだけ捨てる）
  }
  // (形態で動かす印 pc.formAt：形態 1 で削った形を、写しごとに動かす。遠くの形（shapesOf・freeShapes の low）にも同じ行列 xf を掛ける)
  const solid = insts;
  if (hasSuji(pc) && !isSub(pc)) insts = solid.map((g, k) => engraved(g, pc, sujiMat(pc, k)));
  const xf = pc.formAt ? formXfs(pc, solid) : null;
  if (xf) insts.forEach((g, k) => { g.applyMatrix4(xf[k]); for (const q of g.userData.ink ?? []) q.geo.applyMatrix4(xf[k]); });
  if (c) for (const g of [...c.insts, ...c.solid, ...(c.geo ? [c.geo] : [])]) if (!insts.includes(g) && !solid.includes(g)) STALE.add(g);
  const out = { key, solidKey, own, solid, insts, geo: null, xf };
  FINAL.set(pc, out);
  return out;
}
/** できあがりの形（ブロックの座標 = パーツの座標から pos を引いたもの。置く側が pos を足す）。写しはまとめて 1 つ */
export function geoOf(def, pc) { const f = finalOf(def, pc); return (f.geo ??= merge(f.insts, true)); }
/** スジボリの型の座標（ブロックの、置き方 tf・写しを掛ける前）→ 写し k の座標（instances と同じ並び。円状に曲げた写しは、間隔を入れない） */
export function sujiMat(pc, k) {
  const fl = flipsOf(pc), f = fl[k % fl.length], i = bent(pc) ? 0 : Math.floor(k / fl.length), st = val(pc, 'arrayStep'), p = pc.pos ?? [0, 0, 0];
  return new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]).multiply(new THREE.Matrix4().makeScale(f.x ? -1 : 1, 1, f.z ? -1 : 1))
    .multiply(new THREE.Matrix4().makeTranslation(p[0] + st[0] * i, p[1] + st[1] * i, p[2] + st[2] * i)).multiply(tfMatrix(pc.tf));
}
/** 彫る前の形を、1 個ずつ（スジボリの型を置く所を探す。スジボリの無いブロックはできあがりと同じ） */
export const solidGeosOf = (def, pc) => finalOf(def, pc).solid;
/** 書き出すブロック pc と、その溝の面の部品（墨の色ごと）。shapesOf・freeShapes の並びと同じ順 */
const INKPC = new WeakMap();
export function inkPc(pc, color) {
  const m = INKPC.get(pc) ?? INKPC.set(pc, new Map()).get(pc), k = `${color}|${pc.color}|${pc.role}|${pc.opacity}`;
  if (!m.has(k)) {
    const { suji, mouth, mouthN, joint, team, keepGlow, planes, pts, secs, tris, nors, fusedFrom, ...rest } = pc;
    // （溝の面は当たり・関節の点・陣営の色を持たない。色は、選んだ墨の色か、自動ならブロックの塗りの色を暗くした色：paint.js colorOf の inkOf）
    m.set(k, { ...rest, inkOf: color ?? 'auto', ...(color ? { role: 'keep' } : {}), color: color ?? inkAuto(pc.color ?? '#c3c9d2'), base: pc.color, glow: false, team: false, noHit: true, noHeight: true, pivot: 'none', metal: 0.1, rough: 0.8 });
  }
  return m.get(k);
}
export const exportPcs = def => def.pieces.filter(drawn).flatMap(pc => [pc, ...(geoOf(def, pc).userData.ink ?? []).map(k => inkPc(pc, k.color))]);
const inkShapes = (pc, g) => (g.userData.ink ?? []).map(k => ({ pc: inkPc(pc, k.color), of: pc, shape: { kind: 'tri', planes: null, tris: Array.from(k.geo.attributes.position.array, r5), nors: Array.from(k.geo.attributes.normal.array, r5), trisLow: [],
  op: 'add', mirror: false, mirrorZ: false, arrayCount: 1, bevel: 0, corner: 0, side: null, top: null, blend: blendOf(pc), precut: true } }));   // （trisLow が空：遠くの形は彫る前の形で、溝の面は出さない）
/** できあがりの形を、1 個ずつ（自由な部品：写しごとに付く骨が違う） */
export const instGeosOf = (def, pc) => finalOf(def, pc).insts;
/** ブロックそのものの形（削る前。引くブロックを薄く見せる・大きさを測る） */
export const soloGeo = pc => merge(instances(pc));
/** ブロックの 1 個めの形（繰り返し・ミラーの写しは入れない。円状に曲げた形は、写しといっしょに曲げた 1 個め） */
function firstGeo(pc) {
  if (!bent(pc)) return baseGeo(pc);
  const gs = bentCopies(pc, 0, Math.max(1, Math.round(val(pc, 'arrayCount'))), val(pc, 'arrayStep'));
  for (const g of gs.slice(1)) g.dispose();
  return gs[0];
}
/** ブロックの範囲（パーツの座標。繰り返し・ミラーの写しは入れない） */
export function boxOf(pc) {
  const g = firstGeo(pc), p = pc.pos ?? [0, 0, 0];
  g.computeBoundingBox();
  const b = g.boundingBox.clone().translate(new THREE.Vector3(p[0], p[1], p[2]));
  g.dispose();
  return b;
}
/** 画面に出る形（「引く」で削った後）の 1 個めの範囲（パーツの座標）。形態の「回す」は、画面でも書き出しでもこの真ん中で回る（v2-forms.js showForms・上の formXfs）。
 *  削られないブロックは boxOf と同じ（issue 2013） */
export function drawBoxOf(def, pc) {
  if (isSub(pc) || !cuttersOf(def, pc).length) return boxOf(pc);
  const g = instGeosOf(def, pc)[0];
  if (!g?.attributes.position?.count) return boxOf(pc);   // （まるごと削られて形が無い）
  g.computeBoundingBox();
  return g.boundingBox.clone().translate(new THREE.Vector3(...(pc.pos ?? [0, 0, 0])));
}
/** ブロックの頂点（パーツの座標。同じ点は 1 つに。面で囲った形へ変えるとき用） */
export function pointsOf(pc) {
  const g = firstGeo(pc), a = g.attributes.position, p = pc.pos ?? [0, 0, 0], seen = new Map();
  for (let i = 0; i < a.count; i++) { const q = [a.getX(i) + p[0], a.getY(i) + p[1], a.getZ(i) + p[2]]; seen.set(q.map(v => Math.round(v * 1e4)).join(','), q); }
  g.dispose();
  return [...seen.values()];
}

// ---- ゲーム用の書き出し ----
const r5 = v => Math.round(v * 1e5) / 1e5;
/**
 * パーツ def → 書き出すブロックの並び [{ pc, shape }]（「引く」ブロックは入らない：削られた側の形に入っている）。
 * shape は機体エディタ（index.html）の部品の形の項目：
 *   そのままの凸の形   → { planes }（前と同じ。kind・bevel はブロックのもの）
 *   ほか（押し出し・回転体・削られた形・ミラー・繰り返し） → { kind: 'tri', tris, nors, trisLow }（三角形そのもの。trisLow は遠くの LOD 用：面取りなし・削らない）
 */
export function shapesOf(def) {
  return def.pieces.filter(drawn).flatMap(pc => {
    if (isPlain(pc) && !(pc.smooth > 0) && !hasSmoothMarks(pc) && !cuttersOf(def, pc).length && !pc.formAt) return { pc, shape: { planes: pc.planes.map(p => p.slice()) } };   // smooth のある凸の形は、陰をつないだ面の向きごと三角形で渡す（面の式だと書き出しが面ごとに平らに作り直す）
    const g = geoOf(def, pc), xf = finalOf(def, pc).xf, low = merge(instances(pc, 1).map((q, k) => (xf ? q.applyMatrix4(xf[k]) : q)));
    const shape = { kind: 'tri', planes: null, tris: Array.from(g.attributes.position.array, r5), nors: Array.from(g.attributes.normal.array, r5), trisLow: Array.from(low.attributes.position.array, r5),
      op: 'add', mirror: false, mirrorZ: false, arrayCount: 1, bevel: 0, corner: 0, side: null, top: null, blend: blendOf(pc), precut: true };   // (precut：この部品の削る形でもう削った三角形。書き出し（xsengine.js rebuild）がもう一度削ると、削った面が削る形の面に重なって欠ける [テスター WonD さん 2026-11-23「まだニャーノの口が少し欠けてました」])
    low.dispose();
    return [{ pc, shape }, ...inkShapes(pc, g)];
  });
}
/** 自由な部品（freeparts.js）を動かして置いたときの書き出し：1 個ずつ（写しごと）の三角形 [{ pc, shape }] */
export function freeShapes(def) {
  return def.pieces.filter(drawn).flatMap(pc => {
    const xf = finalOf(def, pc).xf, low = instances(pc, 1).map((q, k) => (xf ? q.applyMatrix4(xf[k]) : q));
    const out = instGeosOf(def, pc).flatMap((g, k) => [{ pc, shape: { kind: 'tri', tris: Array.from(g.attributes.position.array, r5), nors: Array.from(g.attributes.normal.array, r5), trisLow: Array.from((low[k] ?? g).attributes.position.array, r5),
      op: 'add', mirror: false, mirrorZ: false, arrayCount: 1, bevel: 0, corner: 0, blend: blendOf(pc), precut: true } }, ...inkShapes(pc, g)]);   // (precut：上の shapesOf と同じ)
    for (const g of low) g.dispose();
    return out;
  });
}
