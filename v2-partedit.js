// 機体エディタ Ver2 のパーツエディタ：パーツ 1 つを、ブロックを足す・削る・直すで作る画面。
// 開くと画面ぜんたいがパーツ用に切り替わる：左＝ブロックの一覧と足す形、右＝選んだブロックの設定、3D はそのパーツに寄り、ほかのパーツは薄く（か隠す）。
// パーツ = いくつかのブロックの集まり。ブロックの種類と設定は partgeo.js（機体エディタ index.html の部品と同じ 3 種類）：
//   面で囲った形（凸）：角を動かす・辺と面を選んで動かす回す大きさを変える（issue #239）・Ctrl・Shift で角・辺・面をいくつも選んでまとめて（issue #242）・角を足す消す・辺を角にまとめる・辺の真ん中に角を足す（issue #313）・辺の面取り
//   押し出し          ：正面・側面・上面の断面を描く、厚み・テーパー・面取り・角の面取り・傾き・盛り上がり
//   回転体            ：断面（右半分）を描く、分割数・角の面取り
// どのブロックにも：足す／引く（上に並ぶブロックを削る）、左右ミラー、繰り返し、位置・大きさの数値、色の役、当たり判定なし、パージで外れる（pc.purge）、
// 形態の移る時の遅れ（pc.formDelay）。後の 2 つはポッチャさん 2026-11-20 #色々なツールへの要望（v2-forms.js purgedDoc・formSpanOf）。
// ブロックは Ctrl・Shift を押しながら押す（3D でも左の一覧でも）といくつも選べて、まとめて動かす・回す・大きさを変える（issue #313）。
// 元に戻す・やり直す（Ctrl+Z / Ctrl+Y）は、パーツエディタを開いてからの操作を 1 つずつ。
// 直すのはいつも「自分のパーツ」（id が u· で始まる。カタログのパーツを開くと、写しを作ってそれを直す。元は変わらない）。
// v2.js が ctx（3D の画面・つまみ・置いたパーツ・保存の出入り口）を渡す。
import * as THREE from 'three';
import { buildHull, hullReach, movePlanes, hasSmoothMarks, smoothSets, smoothFollow, markPlane, hullTris, hullPlanes } from './hull.js';
import { own as ownName } from './words.js';
import { hasSuji } from './suji.js';
import { moveSuji } from './suji-frame.js';
import { sujiEditor } from './v2-suji.js';
import { ROLE_LABEL, ROLE_COLOR, GLOW_ROLES, roleOf } from './paint.js';
import { KIND_LABEL, BLOCK0, kindOf, isSub, soloGeo, boxOf, drawBoxOf, pointsOf, roundCorners, latheLoop, tfMatrix, tfFromMatrix, loftSecs, cuttersOf, setOp, arcAuto, ARC_SEGS, geoOf, holdCuts } from './partgeo.js';
import { BONE_CHOICES, PIVOT_CHOICES, groupOfPart, pivotOfPart, isGlowPart, isTrackedSet, markTurret } from './freeparts.js';
import { profileEditor, symOk, symTwin, symInsert, symRemove, mirrorRight } from './v2-profile.js';
import { FORM_DELAY_MAX, FORM_MAX, formDelayOf, formOf, setForm, ownWhenHtml, wireOwnWhen, setOwnWhen, FORM_WHEN } from './v2-forms.js';
import { JOINT_KIND, isSlide, jointsOn, putJoints, jointById, jointRoot, jointKids, jointParent, jointCycle, makeJoint, clampJoint, jointValue, setJointType, syncBlockJoints, makeAxisMark, makeJointLinks, jointRowMarks } from './v2-joints.js';

/** 「見せ方 ▾」の選びをブラウザに覚える・読む（issue 2302、とりさん 2026-12-31「削る箱」の多いパーツを開くたびに消す手間）。置き場は xsv2.<名前>、見た目だけで作品には入らない。
 *  覚えた値が無い・読めない時は first（初めの値）。of を渡すと、その中に無い値も初めの値にする */
export const recallShow = (key, first, of) => {
  let v = null;
  try { v = localStorage.getItem('xsv2.' + key); } catch { /* storage blocked */ }
  if (typeof first === 'boolean') return v === '1' || (v !== '0' && first);
  return of.includes(v) ? v : first;
};
export const keepShow = (key, v) => { try { localStorage.setItem('xsv2.' + key, typeof v === 'boolean' ? (v ? '1' : '0') : v); } catch { /* storage blocked */ } return v; };
const OTHERS = [['faint', '薄く'], ['hide', '隠す'], ['show', 'そのまま']];   // ほかのパーツの見せ方

/** 「武器の口」（issue #144）：その武器の弾・ビームが、このブロックの真ん中から出る（ゲーム用に書き出した形で。xsengine.js MOUTH_NODE）。武器の種類と強さは機体の種別で決まる */
export const MOUTH_CHOICES = { '': 'なし（名前に「銃口」「ビームの口」があればそこ）', muzzle: '手に持つ武器の銃口', arm: '腕の武器の口（ビーム・腕の銃）', head: '頭の機関砲の口', chest: '胸の武器の口', belly: '腹の武器の口', shoulder: '肩の砲・ロケットの口', back: 'ミサイルの発射口（背中・肩当て）', shield: '盾の武器の口', leg: '脚の武器の口（左右）', anchor: 'ハンドアンカー・ヒート・ウィップを出す口（左右。右から出す）' };
const mouthRow = pc => `<div class="row"><label>武器の口</label><select id="peMouth">${Object.entries(MOUTH_CHOICES).map(([k, v]) => `<option value="${k}" ${(pc.mouth ?? '') === k ? 'selected' : ''}>${v}</option>`).join('')}</select><button id="peFire" class="small" title="選んだ口から、試しにビームを撃って見せる（このブロックの真ん中から機体の前へ）">試し撃ち</button></div>
  ${pc.mouth && pc.mouth !== 'anchor' ? `<div class="row"><label>撃つ順番</label><input type="number" id="peMouthN" min="1" max="99" step="1" value="${pc.mouthN ?? ''}" placeholder="なし" title="同じ種類の口を 2 つ以上置く時の番号。1 発ごとに、番号の小さい口から順に出る"></div>
  <div class="hint">同じ種類の口を 2 つ以上のブロックに付けて番号を入れると、1 発ごとに番号の順で次の口から出る（最後まで行ったら最初へ。同じ番号は 1 つの口）。番号が無ければ、全部をまとめた真ん中から出る</div>` : ''}
  <div class="hint">その種類の武器を撃つと、弾やビームがこのブロックの真ん中から出る（ゲーム用に書き出した形で）。決まるのは出る場所だけで、武器の種類と強さは機体の種別で決まる。左右のある口（腕・頭・肩・ミサイル）は、ブロックが機体のどちら側にあるかで左右が決まる</div>`;
/** 「パージで外れる」（ブロックの印 pc.purge。v2-forms.js purgedDoc）：check は右の欄のチェックの作り方 */
const purgeRow = check => check('パージで外れる（増加装甲の機体のスキンで、パージした後の姿から除く）', 'purge', 'ゲームでパージした時に、このブロックだけが外れる（増加装甲を付けて出る XS のスキンで使う。ほかの XS では何も起きない）。置いたパーツを丸ごと外すのは、右の「置いたパーツ」の「パージで外れる」。外れた後の姿は、パーツエディタを閉じて 3D の上の「見せ方 ▾」の「パージ後」で見られる');
/** 「特殊システムの発動で外れる」（ブロックの印 pc.sysPurge、issue 1546。v2-forms.js sysPurgedDoc・unitparts.js が頂点の印 roman の 8 にする） */
const sysPurgeRow = check => check('特殊システムの発動で外れる（AXIS の発動・飛行形態に入った時）', 'sysPurge', 'ゲームで特殊システムを発動した時に、このブロックだけが今の姿勢のまま外れて落ち、その出撃の間は戻らない（AXIS も飛行形態も無い XS では何も起きない）。置いたパーツを丸ごと外すのは、右の「置いたパーツ」の欄の「特殊システムの発動で外れる」。外れた後の姿は機体の画面の「見せ方 ▾」の「発動後」で見られる');
/** 「色の役」の選択肢。塗らないブロック（武器の飾りの役 keep・光って当たりの無いブロック・透けるブロック）は「塗らない」を選んだ形で出す。
 *  前はどの役も選ばれていない形で、画面には先頭の「主装甲」が出て、そこで「主装甲」を選んでも変わった事にならず色が変わらなかった
 *  （テスター アズキトギさん 2026-11-18「「武器の飾り」…だけ色が変わらない」、issue #949） */
const roleRows = (pc, d) => {
  const now = roleOf(pc) ?? 'keep', keep = now === 'keep' || 'role' in pc;
  return (keep ? `<option value="keep" ${now === 'keep' ? 'selected' : ''}>${d?.deco ? '塗らない（武器の色のまま）' : '塗らない（ブロックの色のまま）'}</option>` : '')
    + Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}" ${now === k ? 'selected' : ''}>${v}</option>`).join('');
};
/** 自由なパーツ（def.free）のブロックの「色の役」（issue 1021、WonD さん 2026-11-20「パーツエディタ上で追加したブロックに対して、主装甲や副装甲などの機体全体の塗りから触れる色は指定できないんでしょうか」）。
 *  役を書いたブロック（pc.role）は機体の塗りの色になる（paint.js roleOf・v2.js material・unitparts.js の自由な部品の塗り）。「塗らない」は今までどおりブロックの色と「陣営色で塗る」。
 *  役を選んだ間は、ブロックの色・陣営色・光るかどうかは役が決める（光る役なら光る）。「塗らない」に戻すと、役を選ぶ前の光るかどうかに戻る（pc.keepGlow に控える） */
const freeRoleOf = pc => (pc.role && pc.role !== 'keep' && ROLE_LABEL[pc.role] ? pc.role : 'keep');
const freeRoleRows = pc => { const now = freeRoleOf(pc); return `<option value="keep" ${now === 'keep' ? 'selected' : ''}>塗らない（ブロックの色のまま）</option>` + Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}" ${now === k ? 'selected' : ''}>${v}</option>`).join(''); };
export function setFreeRole(pc, r) {
  if (r === 'keep' || !ROLE_LABEL[r]) {
    if (freeRoleOf(pc) === 'keep') { delete pc.role; return; }
    delete pc.role;
    if ('keepGlow' in pc) { if (pc.keepGlow == null) delete pc.glow; else pc.glow = pc.keepGlow; delete pc.keepGlow; }
    return;
  }
  if (freeRoleOf(pc) === 'keep') pc.keepGlow = pc.glow ?? null;
  pc.role = r; pc.glow = GLOW_ROLES.has(r);
}
/** ブロックの今の「色の役」（右の欄の選択肢で選ばれている物）。d.free は自由なパーツ */
const roleNow = (pc, d) => (d?.free ? freeRoleOf(pc) : roleOf(pc) ?? 'keep');
const roleLabel = r => (r === 'keep' ? '塗らない' : ROLE_LABEL[r] ?? r);
/** 「塗らない」を選べるブロックか（roleRows の「塗らない」が出る物と同じ） */
const keepable = (pc, d) => !!d?.free || roleNow(pc, d) === 'keep' || 'role' in pc;
/** ブロック pc の「色の役」を r にする（右の欄の peRole・peFreeRole と、いくつも選んだ時の peRoles が使う） */
function applyRole(pc, r, d) {
  if (d?.free) { setFreeRole(pc, r); return; }
  // （役を書いたブロックは役も：武器の飾りの写しは役 keep のままで、選んだ役が塗りの色にならなかった。テスター 静流りおさん 2026-11-08）
  // （役を持つブロック＝武器の飾り：色は書き換えない。役が色を決め、「塗らない」に戻すと武器の色に戻る。issue #949）
  if (r === 'keep') { if ('role' in pc) pc.role = 'keep'; }
  else if ('role' in pc) { pc.role = r; pc.glow = GLOW_ROLES.has(r); }   // （飾りの光るかどうかは名前からも決まるので、消さずに false）
  else { pc.color = ROLE_COLOR[r]; if (GLOW_ROLES.has(r)) pc.glow = true; else delete pc.glow; }
}
/** いくつも選んだブロック pcs の「色の役」の選択肢（issue 1077、Wijick さん 2026-11-21 #色々なツールへの要望「ブースターの色の役などを 1 つずつ変えるのが大変」）。
 *  役がそろっていればその役、ばらばらなら「（いろいろ）」が選ばれた形。「塗らない」は、選べるブロックが 1 つでもあれば出す */
const rolesRows = (pcs, d) => {
  const now = new Set(pcs.map(p => roleNow(p, d))), one = now.size === 1 ? [...now][0] : null;
  return (one ? '' : `<option value="" selected disabled>（いろいろ）</option>`)
    + (pcs.some(p => keepable(p, d)) ? `<option value="keep" ${one === 'keep' ? 'selected' : ''}>${d?.deco ? '塗らない（武器の色のまま）' : '塗らない（ブロックの色のまま）'}</option>` : '')
    + Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}" ${one === k ? 'selected' : ''}>${v}</option>`).join('');
};
const r5 = v => Math.round(v * 1e5) / 1e5, r12 = v => Math.round(v * 1e12) / 1e12, r4 = v => Math.round(v * 1e4) / 1e4, r1 = v => Math.round(v * 10) / 10;
const fmt = v => String(+(+v).toFixed(4));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const $ = s => document.querySelector(s);
const val = (pc, k) => pc[k] ?? BLOCK0[k];

/** 平面の集まり → 角（頂点）の並び [[x, y, z], ...]。近い点（0.0002 以内）は 1 つに：4 枚以上の面が集まる角は、面の数値を丸めた分だけ
 *  ごく小さな面に割れて、ほぼ同じ所に点がいくつも出る */
export function cornersOf(planes) {
  // 角は面の切り口（faces、倍精度）から読む。3D の形（positions、float32）から読んでいた頃は、読み直すたびに 1e-7 ほどずれ、同じ面の上の点が
  // planesOf で別の面に割れ、回す・大きさを変える・大きく動かすたびに面と角が増えて、球（点 114）が面 660・角 302 になり、選ぶだけで数秒止まった
  // （テスター 匿名希望0907さん 2026-12-19「『球』を弄っている時にとてつもなく重くなる」、依頼主「頂点数が爆増して死ぬ」。tools/hullgrowtest.mjs）
  const h = buildHull(planes, { reach: hullReach(planes) }), out = [], T = 2e-4;
  for (const f of h.faces) for (const [x, y, z] of f.pts) {
    if (!out.some(q => Math.abs(q[0] - x) < T && Math.abs(q[1] - y) < T && Math.abs(q[2] - z) < T)) out.push([x, y, z]);
  }
  return out;
}
/** 角の並び → 平面の集まり。体積が無ければ（点が 1 つの面の上に並ぶ）null。
 *  直すたびに 面 → 角 → 面 と行き来する。角は 3D の形（float32）から読むので、同じ面の角も 1e-7 ほどずれる：0.000001 以内は同じ面の上とみなし、
 *  角がどれも 0.000001 以内に乗る 2 枚の面は外側の 1 枚にまとめる（割れると、辺の途中に要らない角が増えていく）。
 *  それより大きなずれは本当の折れ目として、面を分けたままにする。0.1° 未満の向きの差・0.0002 未満のずれまでまとめ、面の数値を 7 桁に丸めていた頃は、
 *  ほとんど平らな折れ目で面と面の交わりが遠くへずれ、元の角の無い所へ角が出て、角を動かすたびに角が増えていった（テスター 2026-11-04 「頂点が 4 桁」。
 *  tools/cornergrowtest.mjs）。
 *  面は凸包の三角形から作る（hull.js hullPlanes）。3 点の組をぜんぶ試して面にしていた頃は、角がほとんど平らに並ぶ薄い殻（肩アーマー（丸い）（F1 型））で、
 *  同じ所に少しずつ違う面が何枚もでき、角を動かすたびに面が 102 → 199 → 479 → 1462 と増えて止まった（issue 2123、tools/manycornertest.mjs） */
export function planesOf(pts) {
  if (pts.length < 4) return null;
  const tris = hullTris(pts); if (!tris) return null;
  // ほとんど平行な面が残ると、交わりが遠くへずれて元の角の無い所に角が出る。できた角を元の角と照らし、増えた・離れた時だけ、まとめる幅を変えて作り直す
  let best = null, bd = Infinity;
  for (const T of [1e-6, 1e-5, 1e-7, 1e-4]) {
    const pl = hullPlanes(pts, tris, T).map(q => q.map(r12)); if (pl.length < 4) continue;
    const cs = cornersOf(pl); if (cs.length < 4) continue;
    let d = 0; for (const c of cs) { let m = Infinity; for (const p of pts) m = Math.min(m, Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2])); d = Math.max(d, m); }
    if (cs.length > pts.length) d += 1;
    if (d < bd) { bd = d; best = pl; }
    if (d < 3e-4) break;
  }
  return best;
}
/** 平面の集まりと角の並び → 辺の並び [{ a, b, n }]（a, b：角の番号、n：となり合う 2 枚の面の向きの真ん中）。
 *  2 枚の面の両方に乗る角が 2 つ以上あれば、その 2 枚の境が辺（1 本の上に角が 3 つ以上並べば、となり合う 2 つずつ） */
export function edgesOf(planes, pts) {
  const unit = planes.map(q => { const l = Math.hypot(q[0], q[1], q[2]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; });
  const on = unit.map(q => pts.map((p, i) => i).filter(i => Math.abs(pts[i][0] * q[0] + pts[i][1] * q[1] + pts[i][2] * q[2] - q[3]) < 1e-3));
  const has = on.map(l => { const m = new Uint8Array(pts.length); for (const i of l) m[i] = 1; return m; });
  const out = [], seen = new Set();
  for (let j = 0; j < unit.length; j++) for (let k = j + 1; k < unit.length; k++) {
    const both = on[j].filter(i => has[k][i]);
    if (both.length < 2) continue;
    const a = unit[j], b = unit[k], d = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    if (Math.hypot(...d) < 1e-6) continue;
    const t = i => pts[i][0] * d[0] + pts[i][1] * d[1] + pts[i][2] * d[2];
    both.sort((x, y) => t(x) - t(y));
    const n = [a[0] + b[0], a[1] + b[1], a[2] + b[2]], nl = Math.hypot(...n) || 1;
    for (let m = 0; m + 1 < both.length; m++) {
      const key = Math.min(both[m], both[m + 1]) + ':' + Math.max(both[m], both[m + 1]);
      if (seen.has(key)) continue;
      seen.add(key); out.push({ a: both[m], b: both[m + 1], n: n.map(v => v / nl) });
    }
  }
  return out;
}
/** 面で囲った形の、足すときの形：中心 c・大きさ [w, h, d] の角の並び */
export const PRIMS = {
  箱: (c, [w, h, d]) => [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => [c[0] + x * w / 2, c[1] + y * h / 2, c[2] + z * d / 2]))),
  くさび: (c, [w, h, d]) => [...[-1, 1].flatMap(x => [-1, 1].map(z => [c[0] + x * w / 2, c[1] - h / 2, c[2] + z * d / 2])), ...[-1, 1].map(x => [c[0] + x * w / 2, c[1] + h / 2, c[2] - d / 2])],
  台形: (c, [w, h, d]) => [...[-1, 1].flatMap(x => [-1, 1].map(z => [c[0] + x * w / 2, c[1] - h / 2, c[2] + z * d / 2])), ...[-1, 1].flatMap(x => [-1, 1].map(z => [c[0] + x * w * 0.3, c[1] + h / 2, c[2] + z * d * 0.3]))],
  六角柱: (c, s) => prism(c, s, 6), 八角柱: (c, s) => prism(c, s, 8), 円柱: (c, s) => prism(c, s, 16),
  // 球と正三角錐 [テスター Wijick さん 2026-11-25 #色々なツールへの要望「四角とかくさび型とか追加できるところに｢球体｣と｢正三角錐｣を」]：
  // 球は緯度 8・経度 16 の点の囲い（凸）。正三角錐は底の正三角形と頂点の 4 点（大きさの箱に収める）
  球: (c, s) => sphere(c, s, 8, 16),
  正三角錐: (c, [w, h, d]) => [...[0, 1, 2].map(k => { const t = k / 3 * Math.PI * 2; return [c[0] + Math.sin(t) * w / 2, c[1] - h / 2, c[2] + Math.cos(t) * d / 2]; }), [c[0], c[1] + h / 2, c[2]]],
};
function sphere(c, [w, h, d], lat, lon) {
  const out = [[c[0], c[1] - h / 2, c[2]], [c[0], c[1] + h / 2, c[2]]];
  for (let i = 1; i < lat; i++) { const a = -Math.PI / 2 + i / lat * Math.PI, y = Math.sin(a), r = Math.cos(a); for (let j = 0; j < lon; j++) { const t = j / lon * Math.PI * 2; out.push([c[0] + Math.sin(t) * r * w / 2, c[1] + y * h / 2, c[2] + Math.cos(t) * r * d / 2]); } }
  return out;
}
function prism(c, [w, h, d], n) {
  return Array.from({ length: n }, (_, k) => { const t = (k + 0.5) / n * Math.PI * 2; return [-1, 1].map(y => [c[0] + Math.sin(t) * w / 2, c[1] + y * h / 2, c[2] + Math.cos(t) * d / 2]); }).flat();
}
/** 断面から作る形（機体エディタの「＋ 部品」と同じ顔ぶれ）。大きさは足すときにパーツに合わせて縮める。at：置き方（top = 選んだブロックの上、front = 前の面に埋める） */
const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
const SHAPES = {
  あたり箱: { kind: 'extrude', pts: rect(0.6, 0.6), depth: 0.6, bevel: 0, corner: 0, blockout: true },   // 下書き（書き出す形に入らない）。機体エディタの部品でできたパーツだけ
  面取り箱: { kind: 'extrude', pts: rect(0.8, 0.8), depth: 0.8, bevel: 0.05, bevelSegs: 1 },
  丸箱: { kind: 'extrude', pts: rect(0.8, 0.8), depth: 0.8, bevel: 0.1, bevelSegs: 4, corner: 0.15, cornerSegs: 4 },
  装甲板: { kind: 'extrude', pts: [[-0.8, -0.5], [0.5, -0.5], [0.8, -0.15], [0.8, 0.5], [-0.55, 0.5], [-0.8, 0.25]], depth: 0.2, bevel: 0.035, corner: 0.06 },
  先細り: { kind: 'extrude', pts: [[-0.6, -0.3], [0.6, -0.3], [0.3, 0.3], [-0.3, 0.3]], depth: 0.6, bevel: 0.04, corner: 0.05, taper: 0.6 },
  関節: { kind: 'lathe', pts: [[0.3, -0.2], [0.36, -0.13], [0.36, 0.13], [0.3, 0.2]], segments: 28 },
  スラスター: { kind: 'lathe', pts: [[0.12, 0.3], [0.15, 0.12], [0.28, -0.15], [0.33, -0.3]], segments: 24 },
  六角ナット: { kind: 'lathe', pts: [[0.12, -0.05], [0.12, 0.05]], segments: 6 },
  ピストン: { kind: 'lathe', pts: [[0.12, -0.6], [0.12, 0], [0.07, 0], [0.07, 0.6]], segments: 20 },
  自由な回転体: { kind: 'lathe', pts: [[0.4, -0.4], [0.4, 0.4]], segments: 32 },
  スリット: { kind: 'extrude', op: 'sub', pts: rect(0.5, 0.05), depth: 0.2, arrayCount: 4, arrayStep: [0, 0.1, 0], at: 'front', size: 0.35 },
  丸穴: { kind: 'lathe', op: 'sub', pts: [[0.1, -0.6], [0.1, 0.6]], segments: 20, at: 'front', size: 0.5, turn: [90, 0, 0] },
  パネルライン: { kind: 'extrude', op: 'sub', pts: rect(0.025, 0.8), depth: 0.06, at: 'front', size: 0.7 },
};
/** 断面をつないで作る形（流線形・つなぎの面）。大きさ 1 で書き、足すときにパーツに合わせて縮める */
const LOFTS = {
  卵形: { secs: [{ y: -0.5, w: 0 }, { y: 0, w: 0.35 }, { y: 0.5, w: 0 }], segments: 24, steps: 6 },
  カプセル: { secs: [{ y: -0.5, w: 0 }, { y: -0.25, w: 0.25 }, { y: 0.25, w: 0.25 }, { y: 0.5, w: 0 }], segments: 24, steps: 4 },
  砲弾形: { secs: [{ y: -0.5, w: 0.2, hard: true }, { y: -0.4, w: 0.25 }, { y: 0.1, w: 0.25 }, { y: 0.5, w: 0 }], segments: 24, steps: 5 },
  しずく形: { secs: [{ y: -0.5, w: 0 }, { y: -0.2, w: 0.3, f: 0.34, b: 0.24 }, { y: 0.15, w: 0.2, f: 0.22, b: 0.16 }, { y: 0.5, w: 0.03, hard: true }], segments: 24, steps: 5 },
  丸い胴: { secs: [{ y: -0.5, w: 0.3, f: 0.24, b: 0.2, n: 3, hard: true }, { y: -0.2, w: 0.38, f: 0.32, b: 0.24, n: 3 }, { y: 0.2, w: 0.44, f: 0.34, b: 0.26, n: 2.6 }, { y: 0.5, w: 0.3, f: 0.2, b: 0.2, n: 2.4, hard: true }], segments: 28, steps: 4 },
  丸から四角へ: { secs: [{ y: -0.5, w: 0.3, n: 2, hard: true }, { y: 0, w: 0.32, n: 3 }, { y: 0.5, w: 0.3, n: 8, hard: true }], segments: 28, steps: 4 },
  すぼまる筒: { secs: [{ y: -0.5, w: 0.35, hard: true }, { y: 0, w: 0.27 }, { y: 0.5, w: 0.2, hard: true }], segments: 24, steps: 4 },
};
/** 蛇腹（輪を曲線に沿って積む）。大きさ 1 で書き、足すときにパーツに合わせて縮める */
const BELLOWS = {
  まっすぐな蛇腹: { rings: 10, rOut: 0.25, rIn: 0.2, len: 1, bend: 0, bendDir: 0, ringN: 2, capA: 0, capB: 0 },
  曲がった蛇腹: { rings: 14, rOut: 0.2, rIn: 0.16, len: 1.2, bend: 40, bendDir: 0, ringN: 2, capA: 0, capB: 0 },
  受け付きの蛇腹: { rings: 10, rOut: 0.22, rIn: 0.17, len: 1, bend: 0, bendDir: 0, ringN: 2, capA: 0.12, capB: 0.12, capR: 1.15 },
};
const GROUPS = [
  ['角と面を動かせる形（凸）', Object.keys(PRIMS), 'prim'],
  ['断面を描いて押し出す形', ['面取り箱', '丸箱', '装甲板', '先細り'], 'shape'],
  ['断面を回して作る形（回転体）', ['関節', 'スラスター', '六角ナット', 'ピストン', '自由な回転体'], 'shape'],
  ['断面をつないで作る形（流線形・つなぎの面）', Object.keys(LOFTS), 'loft'],
  ['輪を積む形（蛇腹）', Object.keys(BELLOWS), 'bellows'],
  ['削る形（引く）', ['スリット', '丸穴', 'パネルライン', '箱で削る'], 'shape'],
];

const CSS = `
body.pe .asm { display: none !important; }
body:not(.pe) .peonly { display: none !important; }
/* 上の段（v2.html の header）：#peHead の中身は header の並びに直に入る（札・名前・部位 → 戻す・やり直す → 右端にやめる・完了） */
body.pe #peHead { display: contents; }
#peHead .pe-l { order: -3; }
body.pe #undoGrp { order: -2; }
#peHead .badge { background: var(--pe); white-space: nowrap; }
#peHead input { width: 240px; max-width: 30vw; background: #1c140a; border-color: #6a4c22; font-weight: 600; }
#peHead .hint { color: #d8b98a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 32vw; }
#peHead .hsp { flex: 1; }
#peHead button.done { background: var(--pe); color: #1a1205; border-color: #ffcf8a; font-weight: 700; }
#peHead button.done:hover { background: #ffc46e; }
#peLeft, #peRight { font-size: 12px; }
#peLeft { padding: 0 8px 12px; overflow: auto; flex: 1; }
.pelist { display: flex; flex-direction: column; gap: 1px; max-height: 38vh; overflow: auto; border: 1px solid var(--line); border-radius: 4px; padding: 2px; }
.pelist > div { display: flex; align-items: center; gap: 5px; padding: 2px 5px; border-radius: 3px; cursor: pointer; }
.pelist > div.sel { background: #2b4a6f; }
.pelist > div.flash { animation: flash .9s ease-in-out; }
.pelist > div span.nm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pelist .bd { width: 14px; height: 14px; border-radius: 3px; font-size: 10px; line-height: 14px; text-align: center; font-weight: 700; flex: none; color: #111; background: #7fd18b; }
.pelist .bd.sub { background: #ff8b8b; }
.pelist .cgk { flex: none; font-size: 10px; line-height: 14px; padding: 0 3px; margin-left: 2px; border-radius: 3px; color: #ffb3b3; border: 1px solid #ff8b8b; }   /* 統合の前からの「引く」（組の分だけ削る）：issue 1976 */
.pelist .sw { width: 10px; height: 10px; border-radius: 2px; border: 1px solid #0006; flex: none; }
.pelist .mk { color: var(--dim); font-size: 10.5px; flex: none; }
.pebar { display: flex; flex-wrap: wrap; gap: 3px; margin: 4px 0; align-items: center; }
.pebar button, .pegrid button, #peTools button { padding: 2px 7px; font-size: 12px; }
.pegrid { display: flex; flex-wrap: wrap; gap: 3px; margin: 2px 0 6px; }
.pegrid button.subp { border-color: #7a4545; }
button.on { border-color: var(--acc); background: #2b4a6f; }
#peRight h2 { margin: 10px 0 4px; }
#peRight .row label { width: 62px; }
#peRight .row3 input[type=number] { width: 68px; }
#peRight .pesec { display: grid; grid-template-columns: repeat(4, 1fr); gap: 2px 4px; margin: 2px 0; padding: 4px 0; border-top: 1px solid var(--line, #2a2f3a); }
#peRight .pesec label { display: flex; flex-direction: column; min-width: 0; }
#peRight .pesec label i { font-style: normal; color: var(--dim); font-size: 11px; }
#peRight .pesec input[type=number] { width: 100%; min-width: 0; }
#peRight .pesec > span { display: flex; align-items: end; gap: 3px; }
#peRight .pesec label.chk { flex-direction: row; align-items: center; gap: 2px; font-size: 11px; white-space: nowrap; }
#peRight .pesec button { padding: 0 6px; }
#pePts { display: flex; flex-direction: column; gap: 1px; max-height: 30vh; overflow: auto; margin: 4px 0; }
#pePts .ptrow { display: grid; grid-template-columns: 22px 1fr 1fr repeat(4, 22px); gap: 2px; align-items: center; padding: 1px 2px; border-radius: 3px; }
#pePts .ptrow.on { background: #2b4a6f; }
#pePts .ptrow.head { color: var(--dim); font-size: 11px; }
#pePts .ptrow > span:first-child { color: var(--dim); text-align: right; padding-right: 2px; }
#pePts .ptrow input[type=number] { width: 100%; min-width: 0; }
#pePts .ptrow button { padding: 0; font-size: 11px; height: 20px; }
#peRight .sl { display: grid; grid-template-columns: 78px 1fr 62px; gap: 6px; align-items: center; margin: 2px 0; }
#peRight .sl label { color: var(--dim); }
#peRight .sl input[type=number] { width: 62px; }
#peRight .seg { display: flex; gap: 3px; }
#peRight .seg button { flex: 1; }
#peProfile { width: 100%; aspect-ratio: 1; background: #0f1114; border: 1px solid var(--line); border-radius: 4px; display: block; touch-action: none; }
#peTools { position: absolute; left: 10px; top: calc(var(--viewsH, 26px) + 14px); display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: center; max-width: calc(100% - 20px); }
#peTools .g { display: flex; gap: 3px; align-items: center; }
html:not([lang="ja"]) #peTools .g { flex-wrap: wrap; }
#peTools .g > span { color: var(--dim); font-size: 11px; }
`;

export function initPartEdit(ctx) {
  const { camera, orbit, gizmo, canvas } = ctx;
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const E = { head: $('#peHead'), left: $('#peLeft'), right: $('#peRight'), tools: $('#peTools') };
  let st = null;   // 開いている間の状態
  let prof = null; // 断面を描く画面
  // 断面の画面の「倍率と位置を保つ」（issue 2333）[dousan さん 2027-01-02 #色々なツールへの要望; 初めは切・ブラウザに覚えるのは 独自]。
  // 入れている間は、右の欄を作り直しても（元に戻す・面の切り替え・ほかのブロックを選んで戻る）ブロックと面ごとの倍率と位置に戻す
  let profKeep = recallShow('profKeep', false), profAt = '';
  const profViews = new Map();   // 'ブロックの名前|面' → { cx, cy, span }
  const dropProf = () => { if (prof && profKeep) profViews.set(profAt, prof.view()); prof?.dispose(); prof = null; };
  // ブロックごと動かす時のつまみの軸（issue 1465）：'world' 世界の軸（左右・上下・前後、今までどおり）／'part' そのブロックの向きの軸。
  // パーツエディタを閉じて開き直しても、ページを開いている間は覚えておく
  let axis = 'world';
  // 回す・拡大する中心（Discord 2026-12-18 テスターの声「回転軸が物体中点限定」）：'center' 形の真ん中（今までどおり）／'point' 置いた点（st.pivot、パーツの座標）。
  // 点は「点を置く」で形の上を押す（角の近くなら角に吸い付く）か、角・辺・面を選んで「選んだ所を点に」。パーツエディタを開いている間だけ覚える
  let pivotMode = 'center';
  const pivotMat = new THREE.MeshBasicMaterial({ color: 0xff4fd8, depthTest: false }), pivotGeo = new THREE.OctahedronGeometry(1.6);
  const handleGeo = new THREE.SphereGeometry(1, 12, 8);
  const handleMat = new THREE.MeshBasicMaterial({ color: 0xffd257, depthTest: false }), handleSel = new THREE.MeshBasicMaterial({ color: 0xff5a4a, depthTest: false }), handleSym = new THREE.MeshBasicMaterial({ color: 0xff9a6a, depthTest: false });
  const outlineMat = new THREE.LineBasicMaterial({ color: 0x6fb3ff, depthTest: false });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0xffd257, depthTest: false }), edgeSel = new THREE.LineBasicMaterial({ color: 0xff5a4a, depthTest: false }), edgeSym = new THREE.LineBasicMaterial({ color: 0xff9a6a, depthTest: false });
  const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1), V = p => new THREE.Vector3(...p);
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0xff6b6b, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
  const ghostSelMat = new THREE.MeshBasicMaterial({ color: 0xff6b6b, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide });
  const ghostEdge = new THREE.LineBasicMaterial({ color: 0xff8b8b, transparent: true, opacity: 0.7 });
  const faintMat = new THREE.MeshStandardMaterial({ color: 0x8a94a3, metalness: 0, roughness: 0.9, transparent: true, opacity: 0.055, depthWrite: false, flatShading: true });
  const holder = new THREE.Group();   // つまみ・角の印・枠・引くブロックの影を入れる（直しているパーツの置いた 1 個と同じ置き方）
  const ray = new THREE.Raycaster();
  let outline = null;

  const block = () => (st && st.sel >= 0 ? st.def.pieces[st.sel] : null);
  /** 角・面を直せるブロックか：面で囲った形で、置き方（tf）を持たないもの。機体エディタ（1）から来た面の形は置き方を持つ（「置き方を形に焼き込む」で直せるようになる） */
  const hullEdit = pc => !!pc && kindOf(pc) === 'hull' && !pc.tf;
  /** 直しているパーツの、置いてある 1 個（+x の側を優先）とその Group */
  function instance() {
    const its = ctx.items(), ix = its.map((it, i) => i).filter(i => its[i].part === st.def.id);
    const i = ix.find(k => its[k].scal[0] > 0) ?? ix[0];
    return i == null ? null : { item: its[i], group: ctx.groups()[i], index: i };
  }
  /** holder を、置いた 1 個の置き方に合わせる（中の座標がパーツの座標になる） */
  function seat() {
    const ins = instance();
    if (!ins?.group) { holder.parent?.remove(holder); return false; }
    for (const h of ins.group.userData.hinges) h.sub.rotation.x = 0;   // スカートは閉じた姿勢で直す
    ins.group.parent.add(holder);
    holder.position.copy(ins.group.position); holder.quaternion.copy(ins.group.quaternion); holder.scale.copy(ins.group.scale);
    holder.updateMatrixWorld(true);
    return true;
  }
  /** 置いた 1 個が等倍か（伸び S が k·単位行列）：等倍なら、置き方を持つ形の回し方は前のまま（issue 1493） */
  function seatEven() {
    const { S } = seatStretch(), e = S.elements, k = (Math.abs(e[0]) + Math.abs(e[5]) + Math.abs(e[10])) / 3 || 1;
    return [0, 1, 2, 4, 5, 6, 8, 9, 10].every(i => Math.abs(e[i] - ([0, 5, 10].includes(i) ? Math.sign(e[i]) * k : 0)) < 1e-6 * k);
  }
  /** 置き方の数値を丸める（位置 1e-5・回転 0.1 度・拡大 1e-4。pre も回転と同じ） */
  const roundTf = tf => ({ p: tf.p.map(r5), r: tf.r.map(r1), s: tf.s.map(r4), ...(tf.pre ? { pre: tf.pre.map(r1) } : {}) });
  const worldScale = () => { const s = holder.getWorldScale(new THREE.Vector3()); return (Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3 || 1; };
  /** 置いた 1 個の伸び（issue 1407）：holder の世界の行列の線形の部分 L を極分解した L = R·S の S（対称、パーツの座標）。
   *  機体の画面でパーツを左右・上下・前後で違う倍率に拡大していると、パーツの座標で丸い形は画面でつぶれ、パーツの座標で回すと画面ではゆがむ。
   *  返す物：S・S⁻¹（Matrix4、平行移動なし）と fix = k·S⁻¹（k = S の行列式の 3 乗根：等倍の分は残す）。置いていなければ、どれも単位行列 */
  function seatStretch() {
    const I = () => new THREE.Matrix4();
    if (!holder.parent) return { S: I(), Si: I(), fix: I() };
    holder.updateMatrixWorld(true);
    const e = holder.matrixWorld.elements, L = [[e[0], e[4], e[8]], [e[1], e[5], e[9]], [e[2], e[6], e[10]]];
    // 極分解：R ← (R + R⁻ᵀ) / 2 をくり返すと、直交の R に寄る（鏡に映した置き方でも、行列式 −1 の R に寄る）
    const inv3 = m => { const v = new THREE.Matrix3().set(...m.flat()).invert().elements; return [[v[0], v[3], v[6]], [v[1], v[4], v[7]], [v[2], v[5], v[8]]]; };
    let R = L.map(r => r.slice());
    for (let it = 0; it < 60; it++) {
      const Ri = inv3(R), N = R.map((r, i) => r.map((v, j) => (v + Ri[j][i]) / 2));
      const d = Math.max(...N.flat().map((v, k) => Math.abs(v - R.flat()[k]))); R = N;
      if (d < 1e-13) break;
    }
    const S = [0, 1, 2].map(i => [0, 1, 2].map(j => R[0][i] * L[0][j] + R[1][i] * L[1][j] + R[2][i] * L[2][j]));
    const Ss = S.map((r, i) => r.map((v, j) => (v + S[j][i]) / 2));
    const m4 = m => new THREE.Matrix4().set(m[0][0], m[0][1], m[0][2], 0, m[1][0], m[1][1], m[1][2], 0, m[2][0], m[2][1], m[2][2], 0, 0, 0, 0, 1);
    const S4 = m4(Ss), Si = S4.clone().invert(), k = Math.cbrt(Math.abs(S4.determinant())) || 1;
    const fix = Si.clone(); for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) fix.elements[i] *= k;
    return { S: S4, Si, fix };
  }
  /** パーツの座標の動き M（つかんだ時の点 c のまわりの、回転・拡大＋移動）を、画面で見た動きに直す（issue 1407）：
   *  線形の部分を S⁻¹·A·S に。置いた 1 個が等倍・左右の拡大だけなら前と同じ。移動（M が c をどこへ運ぶか）はそのまま */
  function seenMove(M, c) {
    const { S, Si } = seatStretch(), A = M.clone().setPosition(0, 0, 0), to = c.clone().applyMatrix4(M);
    const B = Si.clone().multiply(A).multiply(S);
    return new THREE.Matrix4().makeTranslation(to.x, to.y, to.z).multiply(B).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
  }
  const posOf = pc => pc.pos ?? [0, 0, 0];

  // ---- ほかのパーツの見せ方・視点 ----
  /** 直しているパーツの置いた 1 個だけをふつうに描き、ほかは薄く（faint）・隠す（hide）・そのまま（show） */
  function dimOthers() {
    const ins = instance(), groups = ctx.groups();
    ctx.repaint();
    groups.forEach((g, i) => {
      const mine = ins && i === ins.index;
      for (const t of [g, ...g.userData.extra.values()]) {
        t.visible = mine || st.others !== 'hide';
        if (mine) t.traverse(o => { if (o.isMesh && o.userData.pc?.blockout) o.visible = st.showBlock; });   // あたり（下書き）を見せる・隠す
        if (!mine && st.others === 'faint') t.traverse(o => { if (o.isMesh) o.material = faintMat; });
      }
    });
  }
  /** 開いた時の視点：斜め前から、パーツが画面いっぱいに入るように（視点を初めに戻す「初めの視点」・Home キーもこれ） */
  function home() {
    if (!st) return;
    camera.position.copy(orbit.target).add(new THREE.Vector3(0.75, 0.35, 1).normalize().multiplyScalar(5));
    frame();
  }
  /** パーツが画面いっぱいに入るよう、視点を寄せる（向きは今のまま） */
  function frame() {
    const ins = instance(); if (!ins?.group) return;
    const b = new THREE.Box3();
    for (const t of [ins.group, ...ins.group.userData.extra.values()]) { t.updateMatrixWorld(true); b.expandByObject(t); }
    if (b.isEmpty()) return;
    const c = b.getCenter(new THREE.Vector3()), r = Math.max(0.02, b.getSize(new THREE.Vector3()).length() / 2), dist = r / Math.tan(15 * Math.PI / 180) * 1.6;
    const dir = camera.position.clone().sub(orbit.target).normalize();
    orbit.target.copy(c); camera.position.copy(c).addScaledVector(dir, dist); orbit.update();
    ctx.setFocus({ c, dist });
  }

  // ---- 枠・影・つまみ ----
  function clearHelpers() {
    gizmo.detach();
    dropOutline();
    for (const o of [...holder.children]) { holder.remove(o); if (o.userData.own) o.geometry?.dispose(); }
    if (st) { st.handles = []; st.helper = null; st.multi = null; st.ghosts = new Map(); st.pivotMark = null; st.selC = null; }
  }
  const moved = (g, p) => g.translate(p[0], p[1], p[2]);
  /** 選んだブロック（いくつも選んでいれば、そのどれも）の枠 */
  // 枠はブロックごとの線で、描かれたブロックの今の形態の置き方（placeNow）に付いて行く（issue 1904、もちゅなさん 2026-12-15「形態１でジョイントも初期値なのに
  // オブジェクトがずれて表示されています」：前は形態 1 の形の所に 1 本の線で描き、形態 2 のずらす・回す・ジョイントで開いた蓋を選ぶと、枠だけ閉じた所に残った）。
  // つまみ・角の印は前のまま形態 1 の形の所（形を直すのは形態 1 の形）
  function drawOutline() {
    dropOutline();
    const pcs = blocksOf().map(i => st.def.pieces[i]);
    if (!pcs.length || st.sj) return;   // （スジボリの間は、彫った所が見えるように枠を出さない）
    outline = new THREE.Group();
    for (const pc of pcs) {
      const g = moved(soloGeo(pc), posOf(pc)), e = new THREE.EdgesGeometry(g, 20); g.dispose();
      const l = new THREE.LineSegments(e, outlineMat); l.renderOrder = 9; l.matrixAutoUpdate = false; l.userData.pc = pc;
      outline.add(l);
    }
    holder.add(outline);
    outlineTick();
  }
  function dropOutline() {
    if (!outline) return;
    holder.remove(outline);
    for (const l of outline.children) l.geometry.dispose();
    outline = null;
  }
  /** 枠の線を、ブロックの今の形態の置き方へ（形態の移る途中・「変形の途中」のつまみでも付いて行く。毎コマ tick から） */
  function outlineTick() {
    if (!outline) return;
    for (const l of outline.children) { l.matrix.copy(placeNow(l.userData.pc)); l.matrixWorldNeedsUpdate = true; }
  }
  /** 引くブロックの影（赤く薄い形）。見せる設定のときと、選んでいるとき */
  function drawGhost(pc) {
    const old = st.ghosts.get(pc);
    if (old) for (const o of old) { holder.remove(o); o.geometry.dispose(); }
    st.ghosts.delete(pc);
    const sel = blocksOf().some(i => st.def.pieces[i] === pc);
    if (!isSub(pc) || !(st.showSubs || sel)) return;
    const g = moved(soloGeo(pc), posOf(pc));
    const m = new THREE.Mesh(g, sel ? ghostSelMat : ghostMat); m.userData.pc = pc; m.userData.own = true;
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), ghostEdge); e.userData.own = true;
    holder.add(m, e); st.ghosts.set(pc, [m, e]);
  }
  /** 選んだブロックの形が変わった（ドラッグ中・数値を打っている間）：形と枠だけ作り直す。「引く」の計算は、決まってから（settle） */
  function live() {
    holdCuts(() => ctx.regeo(st.def)); cutDue = true; settleSoon();
    drawOutline();
    for (const i of blocksOf()) if (isSub(st.def.pieces[i])) drawGhost(st.def.pieces[i]);
  }
  // ---- 引く計算は、形が決まってから 1 回だけ：離した時・数値を決めた時（commit・refresh）か、打つのが止まって 0.25 秒 [依頼主 2027-01-02「形が決まってから引けばいいのに」] ----
  let cutDue = false, cutTimer = 0, pressed = false;
  for (const [t, v] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false], ['blur', false]]) window.addEventListener(t, () => { pressed = v; }, true);
  function settle() { clearTimeout(cutTimer); if (!cutDue) return; cutDue = false; if (st) ctx.regeo(st.def); }
  function settleSoon() { clearTimeout(cutTimer); cutTimer = setTimeout(() => (pressed ? settleSoon() : settle()), 250); }
  /** いまの選び方に合わせて、画面（左右の欄・枠・影・つまみ・角の印）を作り直す */
  function refresh(panel = true) {
    if (!st) return;
    settle(); clearHelpers();
    { const pc = block(); if (pc && !hullEdit(pc)) st.mode = 'block'; st.pts = hullEdit(pc) ? cornersOf(pc.planes) : null; st.mk = st.pts ? smoothSets(pc, st.pts) : null; }   // （st.mk：滑らかな陰の印の面の角。つまみで動かす間、印を付いてこさせる。issue 1750）   // 角の並び（右の欄の「角の位置」も使う）
    renderHead(); renderLeft(); renderTools();
    if (panel) renderRight();   // （数値を打ち終えたときは右の欄を作り直さない：次の欄へ移った入力が消えないように）
    if (!seat()) return;
    dimOthers();
    for (const pc of st.def.pieces) drawGhost(pc);
    drawOutline();
    if (st.sj) { SUJI.drawMark(); return; }   // （スジボリの間は、つまみ・角の印を出さない）
    if (pivotPt()) { const m = new THREE.Mesh(pivotGeo, pivotMat); m.position.copy(st.pivot); m.renderOrder = 11; holder.add(m); st.pivotMark = m; sizeHandles(); }
    const pc = block();
    if (!pc) return;
    gizmo.showX = gizmo.showY = gizmo.showZ = true; gizmo.setSpace('world');
    const hull = hullEdit(pc);
    if (st.mode === 'block' && blocksOf().length > 1) {
      // ブロックをいくつも選んだ（issue #313）：つまみは選んだブロックぜんぶの範囲の真ん中に、向きは左右・上下・前後。
      // つかんだ時からの動き（移動・回転・拡大）を、どのブロックにもそのまま掛ける：面で囲った形は角に、置き方（tf）を持つ形は置き方に
      const pcs = blocksOf().map(i => st.def.pieces[i]), b = new THREE.Box3();
      for (const p of pcs) b.union(boxOf(p));
      // 軸が「パーツ」の時（issue 1465）：つまみの向きは、最後に選んだブロック（block()）の向き
      const h = new THREE.Object3D(); h.position.copy(pivotOr(b.getCenter(new THREE.Vector3()))); if (axis === 'part') h.quaternion.copy(blockQ(pc)); holder.add(h); h.updateMatrix();
      st.helper = h; st.H0i = h.matrix.clone().invert(); st.hq0 = h.quaternion.clone();
      st.multi = pcs.map(p => (hullEdit(p) ? (q => ({ pc: p, pts: q, mk: smoothSets(p, q), q0: hullQ(p) }))(cornersOf(p.planes)) : { pc: p, M: tfMatrix(p.tf), tf0: structuredClone(p.tf ?? null) }));
      gizmo.setSpace(axis === 'part' ? 'local' : 'world'); gizmo.attach(h);
    } else if (st.mode === 'corner' && selOf().length < 2) {
      const twin = symOn() && st.corner >= 0 ? mirrorIndex(st.pts, st.corner) : -1;
      st.handles = st.pts.map((p, i) => { const m = new THREE.Mesh(handleGeo, i === st.corner ? handleSel : i === twin ? handleSym : handleMat); m.position.set(...p); m.renderOrder = 10; m.userData.corner = i; holder.add(m); return m; });
      st.twin = twin;
      if (st.corner >= 0 && st.pts[st.corner]) st.selC = V(st.pts[st.corner]);   // （「選んだ所を点に」）
      if (st.corner >= 0 && st.handles[st.corner]) { gizmo.setMode('translate'); gizmo.attach(st.handles[st.corner]); }
      sizeHandles();
    } else if (st.mode === 'corner' || st.mode === 'face' || st.mode === 'edge') {
      // 辺・面（issue #239）：選んだ辺・面の角をまとめて、つまみで動かす（W）・回す（E）・大きさを変える（R）。つまみの向きは、面なら y が面の向き、
      // 辺なら x が辺の向き・y がとなり合う 2 枚の面の向きの真ん中。角を動かした後で凸の立体を作り直す（内側に入った角は消える）。
      // Ctrl・Shift を押しながら選んだ角・辺・面（issue #242）はまとめて：つまみは選んだ角の真ん中に、向きは左右・上下・前後
      st.edges = edgesOf(pc.planes, st.pts);
      const n0 = selOf().length, els = selElements(pc);
      if (panel && els.length !== n0) renderRight();   // 形に出ていない面・無い辺は選べない
      // 左右対称：反対側の角（選んだ中に無いもの）も、左右を返して一緒に動かす。左右の両方を選んでいれば、左（x < 0）の側は右の動きを左右に返して動く
      const sym = symOn(), on = new Set(), twin = new Set(), own = [];
      for (const g of els) {
        const m = sym ? mirrorSet(g.on) : null, key = s => [...s].sort((a, b) => a - b).join(',');
        const pair = m && key(m) !== key(g.on) && els.some(o => key(o.on) === key(m));
        if (pair && g.c.x < 0) { for (const i of g.on) twin.add(i); continue; }
        own.push(g); for (const i of g.on) on.add(i);
      }
      if (sym) for (const i of on) { const t = mirrorIndex(st.pts, i); if (t >= 0 && !on.has(t)) twin.add(t); }
      for (const i of on) twin.delete(i);
      drawParts(els.map(g => g.on), twin);
      if (own.length) {
        // つまみ：1 つだけ選べばその角・辺・面の向き（#239）。2 つ以上なら、選んだ角ぜんぶの真ん中に、左右・上下・前後の向きで（左右の両方を選べば x = 0 の上）
        const all = new Set(els.flatMap(g => [...g.on]));
        const c = els.length === 1 ? els[0].c : [...all].reduce((a, i) => a.add(V(st.pts[i])), new THREE.Vector3()).multiplyScalar(1 / all.size);
        st.selC = c.clone();   // （「選んだ所を点に」）
        const h = new THREE.Object3D(); h.position.copy(pivotOr(c)); h.quaternion.copy(els.length === 1 ? els[0].q : new THREE.Quaternion()); holder.add(h); h.updateMatrix();
        st.helper = h; st.H0i = h.matrix.clone().invert(); st.pts0 = st.pts; st.selIx = on; st.twinIx = twin; st.keep0 = twin.size > 0;
        st.selAt = els.map(g => [...g.on]);
        gizmo.setSpace('local'); gizmo.attach(h);
      }
    } else if (hull) {
      const pts = cornersOf(pc.planes), c = pts.reduce((a, p) => a.add(new THREE.Vector3(...p)), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, pts.length));
      // 軸が「パーツ」の時（issue 1465）：つまみをそのブロックの面の向き（hullQ）に回しておく。動きは、つかんだ時の置き方からの差（h.matrix·H0⁻¹）
      const h = new THREE.Object3D(); h.position.copy(pivotOr(c)); st.q0 = hullQ(pc); if (axis === 'part') h.quaternion.copy(st.q0); holder.add(h); h.updateMatrix();
      st.helper = h; st.pts0 = pts; st.c0 = h.position.clone(); st.H0i = h.matrix.clone().invert(); st.hq0 = h.quaternion.clone();
      if (axis === 'part') gizmo.setSpace('local');
      gizmo.attach(h);
    } else {
      // 押し出し・回転体：置き方（位置・回転・拡大）をそのままつまみで動かす
      const tf = pc.tf ?? { p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1] }, D = Math.PI / 180;
      const h = new THREE.Object3D(), at = pivotPt();
      // 置いた点のまわり（at）：つまみは点に、向きは軸が「パーツ」ならこの形の向き、大きさ 1。動きはつかんだ時の置き方に掛ける（onGizmoChange の st.pivoted）
      if (at) { h.position.copy(at); if (axis === 'part') h.quaternion.copy(blockQ(pc)); }
      else { h.position.set(...tf.p); h.rotation.set(tf.r[0] * D, tf.r[1] * D, tf.r[2] * D, 'XYZ'); h.scale.set(...tf.s); }
      holder.add(h); h.updateMatrix();
      // 回す時（issue 1493）：つかんだ時の置き方（pre まで）と、つまみの置き方の逆・回す中心
      st.helper = h; st.H0i = h.matrix.clone().invert(); st.c0 = h.position.clone(); st.T0 = tfMatrix(pc.tf); st.tf0 = structuredClone(pc.tf ?? null); st.pivoted = !!at;
      if (gizmo.mode === 'scale' || axis === 'part') gizmo.setSpace('local');
      gizmo.attach(h);
    }
  }
  /** 置いた点（回す中心が「点」で、点を置いてあれば。パーツの座標）／それが無ければ c */
  const pivotPt = () => (st && pivotMode === 'point' && st.pivot ? st.pivot : null);
  const pivotOr = c => (pivotPt() ?? c).clone();
  /** 回す中心を切り替える：'center' 真ん中／'point' 置いた点（まだ無ければ置く所を押してもらう） */
  function setPivot(m) {
    if (!st) return;
    pivotMode = m;
    if (m === 'point' && !st.pivot) { st.placing = true; ctx.note('回す中心：形の上を押すと、そこに点を置きます（角の近くなら角に吸い付く。Esc でやめる）'); }
    else ctx.note(m === 'point' ? '回す中心：置いた点（桃色の印）のまわりに回す・拡大する' : '回す中心：形の真ん中');
    refresh(false);
  }
  /** 点を置く：押した所（形の上）。角・形の真ん中に 14 px 以内なら、そこに吸い付く */
  function placePivot(ndc, hit) {
    const p = holder.worldToLocal(hit.point.clone()), pc = hit.object.userData.pc;
    const cand = [boxOf(pc).getCenter(new THREE.Vector3())];
    if (kindOf(pc) === 'hull' && !pc.tf) for (const q of cornersOf(pc.planes)) cand.push(V(q));
    const W = canvas.clientWidth || 1, H = canvas.clientHeight || 1, px = v => { const s = holder.localToWorld(v.clone()).project(camera); return [(s.x - ndc.x) * W / 2, (s.y - ndc.y) * H / 2]; };
    let best = null, bd = 14;
    for (const v of cand) { const [dx, dy] = px(v); const d = Math.hypot(dx, dy); if (d < bd) { bd = d; best = v; } }
    st.pivot = (best ?? p).clone(); st.placing = false; pivotMode = 'point';
    ctx.note(`回す中心：${best ? '角（か形の真ん中）に' : '押した所に'}点を置きました。つまみで回す・拡大すると、この点のまわりに動く`);
    refresh(false);
  }
  /** 面で囲った形の向き（issue 1465）：pc.ax に覚えた向き（無ければ面の向きから推す。下の hullQFaces）。y = いちばん上を向いた面の向き、
   *  x = それに直角な面のうち、いちばん右（+x）を向いた物（無ければ左右の向きを y に直角に直した物）、z = x × y。
   *  回した箱なら、箱の辺に沿った向きになる。向きの分からない形（面が無い等）は世界の向き */
  function hullQ(pc) {
    const all = cornersOf(pc.planes ?? []), ns = (pc.planes ?? []).map((_, k) => faceInfo(pc, k, all)?.n).filter(Boolean);   // （角は 1 回だけ求める。面ごとに求め直していた頃は、面 102 枚で 0.2 秒かかった。issue 2123）
    const own = pc.ax?.length === 4 ? new THREE.Quaternion(...pc.ax).normalize() : null;
    if (!ns.length) return own ?? new THREE.Quaternion();
    const q = hullQFaces(ns);
    // 覚えた向き（pc.ax）：つまみ・回転の欄で回した分を、回すたびに掛けて持つ（テスター 2026-12-18「傾けたものが正立方体でもやや軸がズレる」：
    // 前は向きを持たず、毎回面の向きから推し直していたので、45 度を越えると軸の組が入れ替わり、ページを開き直すと忘れた）。
    // 面に沿っていれば（3 つの軸のうち 2 つが面の向きと 1.8° 以内）覚えた方。沿っていなければ、ほかの道具で回された古い向きなので面から推す。
    // 面に沿う軸がどちらにも無い形（丸めた形など）は覚えた方
    if (own) {
      // 覚えた向きは画面で見た空間の向き（つまみで回した分。縦横で違う倍率に置いたパーツでは、パーツの座標の箱は斜めにつぶれる）：
      // 面の向きも画面で見た空間に直して比べる（法線は伸び S の逆 S⁻¹ で移る。等倍ならそのまま）
      const { Si } = seatStretch(), seen = ns.map(n => n.clone().applyMatrix4(Si).normalize());
      const fits = (r, nn) => [0, 1, 2].map(i => new THREE.Vector3().setFromMatrixColumn(new THREE.Matrix4().makeRotationFromQuaternion(r), i))
        .filter(a => nn.some(n => Math.abs(a.dot(n)) > 0.9995)).length;
      if (fits(own, seen) >= 2 || fits(q, ns) < 2) return own;
    }
    return q;
  }
  /** 面の向きから推した向き（向きを覚えていない形。hullQ） */
  function hullQFaces(ns) {
    const Y = ns.reduce((a, n) => (n.y > a.y ? n : a)).clone();
    const side = ns.filter(n => Math.abs(n.dot(Y)) < 1e-3);
    let X = side.length ? side.reduce((a, n) => (n.x > a.x ? n : a)).clone() : new THREE.Vector3(1, 0, 0).addScaledVector(Y, -Y.x);
    if (X.lengthSq() < 1e-8) X = new THREE.Vector3(0, 0, 1).addScaledVector(Y, -Y.z);
    X.normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, X.clone().cross(Y)));
  }
  /** 回した形の向きを覚える：前の向き q0 に、つまみで回した分 dq（つまみの空間の回転）を前から掛けて pc.ax に。
   *  形の角に掛けた行列（seenMove）からは取らない：縦横で違う倍率に置いたパーツでは、それは回転でなくなり、軸が 90° も跳んだ（tools/v2rotcentertest.ts） */
  function turnAx(pc, q0, dq) {
    const q = dq.clone().multiply(q0).normalize();
    if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    pc.ax = [q.x, q.y, q.z, q.w].map(v => Math.round(v * 1e9) / 1e9);
  }
  /** ブロックの向き（issue 1465）：面で囲った形は hullQ、置き方（tf）を持つ形はその回転 */
  function blockQ(pc) {
    if (!pc) return new THREE.Quaternion();
    if (hullEdit(pc)) return hullQ(pc);
    const r = pc.tf?.r ?? [0, 0, 0], D = Math.PI / 180;
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0] * D, r[1] * D, r[2] * D, 'XYZ'));
  }
  /** つまみの軸を切り替える（issue 1465。ボタンと X キー） */
  function setAxis(a) {
    if (!st) return;
    axis = a ?? (axis === 'world' ? 'part' : 'world');
    ctx.note(axis === 'part' ? 'つまみの軸：パーツ（ブロックの向きに沿って動かす・回す・拡大する）' : 'つまみの軸：世界（左右・上下・前後）');
    refresh(false);
  }
  /** 面 k の情報：{ n: 法線, c: 面の真ん中, all: 角ぜんぶ, on: 面の上の角の番号 }。形に出ていなければ null */
  function faceInfo(pc, k, all = cornersOf(pc.planes)) {
    const pl = pc.planes[k], n = new THREE.Vector3(pl[0], pl[1], pl[2]).normalize(), l = Math.hypot(pl[0], pl[1], pl[2]) || 1;
    const onIx = all.map((p, i) => i).filter(i => Math.abs((all[i][0] * pl[0] + all[i][1] * pl[1] + all[i][2] * pl[2] - pl[3]) / l) < 1e-3);
    if (onIx.length < 3) return null;
    const c = onIx.reduce((a, i) => a.add(new THREE.Vector3(...all[i])), new THREE.Vector3()).multiplyScalar(1 / onIx.length);
    return { n, c, all, on: new Set(onIx) };
  }
  /** 辺・面のつまみの向き：y = n（面の向き）。along があれば x = along（辺の向き）で、y はそれに直角に直す。無ければ x はなるべく左右（x）に */
  function frameQ(n, along) {
    const Y = n.clone().normalize();
    let X;
    if (along) { X = along.clone().normalize(); Y.addScaledVector(X, -Y.dot(X)); if (Y.lengthSq() < 1e-8) Y.set(0, 1, 0).addScaledVector(X, -X.y); Y.normalize(); }
    else X = (Math.abs(Y.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1)).cross(Y).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, X.clone().cross(Y)));
  }
  /** 辺・面を直すときの印：辺のときは辺ぜんぶ（黄）、選んだ辺・面は赤、左右対称で一緒に動く側はだいだい。選んだ角に丸。
   *  groups：選んだ角・辺・面ごとの角の番号の集まり。角を直すときは、ほかの角も黄色の丸で出して押して選び足せる */
  function drawParts(groups, twin) {
    const lines = { all: [], sel: [], sym: [] }, on = new Set(groups.flatMap(g => [...g]));
    for (const e of st.edges) {
      const k = groups.some(g => g.has(e.a) && g.has(e.b)) ? 'sel' : twin.has(e.a) && twin.has(e.b) ? 'sym' : st.mode === 'edge' ? 'all' : null;
      if (k) lines[k].push(...st.pts[e.a], ...st.pts[e.b]);
    }
    for (const [k, mat] of [['all', edgeMat], ['sym', edgeSym], ['sel', edgeSel]]) {
      if (!lines[k].length) continue;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(lines[k], 3));
      const l = new THREE.LineSegments(g, mat); l.renderOrder = 10; l.userData.own = true; holder.add(l);
    }
    st.pts.forEach((p, i) => {
      const mat = on.has(i) ? handleSel : twin.has(i) ? handleSym : st.mode === 'corner' ? handleMat : null;
      if (!mat) return;
      const m = new THREE.Mesh(handleGeo, mat); m.position.set(...p); m.renderOrder = 10; m.userData.corner = i; holder.add(m); st.handles.push(m);
      if (st.mode !== 'corner') m.raycast = () => {};
    });
    sizeHandles();
  }
  /** 選んだ角・辺・面の番号の並び（Ctrl・Shift で選び足したもの、いちばん後に選んだもの の順。issue #242） */
  function selOf() {
    const cur = st.mode === 'corner' ? st.corner : st.mode === 'edge' ? st.edge : st.mode === 'face' ? st.face : -1;
    return [...new Set([...(st.more ?? []), cur])].filter(k => k >= 0);
  }
  function clearSel() { st.corner = st.face = st.edge = -1; st.more = []; st.blocks = []; }
  /** 選んだブロックの番号（Ctrl・Shift で選び足したもの、いちばん後に選んだもの（st.sel） の順。issue #313） */
  function blocksOf() {
    if (!st || st.sel < 0) return [];
    return [...new Set([...(st.blocks ?? []), st.sel])].filter(i => i >= 0 && i < st.def.pieces.length);
  }
  /** ブロック i を選ぶ。add（Ctrl・Shift）なら選び足す。もう選んでいれば、選ぶのをやめる（角・辺・面の選び方 choose と同じ）。
   *  グループのブロックは、グループのぜんぶをまとめて選ぶ・外す（i が最後に選んだ物）。one（Alt を押しながら）：グループでも i だけ（issue 1907） */
  function chooseBlock(i, add, one = false) {
    const grp = one ? [i] : groupIx(i);
    if (!add && grp.length < 2) { selectBlock(i); return; }
    const list = add ? blocksOf() : [];
    if (add && list.includes(i)) { const rest = list.filter(x => !grp.includes(x)); st.sel = rest.length ? rest[rest.length - 1] : -1; st.blocks = rest.slice(0, -1); }
    else { st.blocks = [...new Set([...list, ...grp])].filter(x => x !== i); st.sel = i; }
    st.mode = 'block'; st.corner = st.face = st.edge = -1; st.more = [];
    refresh(); flashBlock();
  }
  // ---- グループ・合体（issue 1907、ポッチャさん 2026-12-15 #色々なツールへの要望「複数のブロックを結合できる機能が欲しい」
  //      「両方です、ジョイント付きのパーツを作ろうとすると今の状態だとめんどくさいので」）----
  // グループ：選んだブロックに同じ印 pc.grp（'g1' など）を付ける。グループのブロックを押すと、グループのぜんぶを選ぶ（まとめて動かす・回す・
  //   大きさを変える・ジョイントにつなぐ・消す）。Alt を押しながら押すと、その 1 つだけ。1 個だけになったグループは印を外す（tidyGroups、commit のたび）
  // 合体：選んだブロック（足す物）を 1 つのブロック（種類 fused、partgeo.js）にする。どのブロックも三角形にして（ミラー・繰り返しの写しも入れて）
  //   1 つに集めるだけで、重なった所の中の面は残す（消す所は issue に分けて書く）。まとめる前のブロックは fusedFrom に残し、「合体を解く」で戻す
  /** i と同じグループのブロックの番号（グループに入っていなければ i だけ） */
  function groupIx(i) {
    const ps = st.def.pieces, g = ps[i]?.grp;
    return g ? ps.map((p, k) => (p.grp === g ? k : -1)).filter(k => k >= 0) : [i];
  }
  /** 1 個だけになったグループの印を外す */
  function tidyGroups() {
    const n = new Map(); for (const p of st.def.pieces) if (p.grp) n.set(p.grp, (n.get(p.grp) ?? 0) + 1);
    for (const p of st.def.pieces) if (p.grp && n.get(p.grp) < 2) delete p.grp;
  }
  function makeGroup() {
    const ps = st.def.pieces, ix = blocksOf(); if (ix.length < 2) return;
    let k = 1; while (ps.some(p => p.grp === `g${k}`)) k++;
    for (const i of ix) ps[i].grp = `g${k}`;
    commit(); refresh();
    ctx.note(`ブロック ${ix.length} 個をグループ g${k} にしました。どれかを押すと、グループのぜんぶが選ばれます（Alt を押しながら押すと、その 1 つだけ）`);
  }
  function ungroup(ix, what) {
    for (const i of ix) delete st.def.pieces[i].grp;
    commit(); refresh(); ctx.note(what);
  }
  // 合体の時に、ブロックごとに違ってよい物（形・置き方・名前・グループ・形態のずれ）。ほかの設定（色・色の役・付く骨・はたらき・あたり など）はそろっている時だけ合体する
  const FUSE_OWN = new Set(['name', 'kind', 'planes', 'pts', 'depth', 'bevel', 'bevelSegs', 'corner', 'cornerSegs', 'taper', 'tiltY', 'ridge', 'arc', 'arcC', 'arcSegs', 'segments', 'secs', 'steps',
    'rings', 'rOut', 'rIn', 'len', 'bend', 'bendDir', 'ringN', 'ringSteps', 'capA', 'capB', 'capR', 'side', 'top', 'tf', 'pos', 'mirror', 'mirrorZ', 'arrayCount', 'arrayStep',
    'smooth', 'smoothCut', 'smoothF', 'smoothE', 'ax', 'grp', 'forms', 'tris', 'nors', 'fid', 'fusedFrom']);
  const fuseRest = p => Object.fromEntries(Object.entries(p).filter(([k]) => !FUSE_OWN.has(k)).sort(([a], [b]) => (a < b ? -1 : 1)));
  const FUSE_NAMES = { color: '色', role: '色の役', glow: '発光', keepGlow: '発光', bone: '付く骨', pivot: '回転の中心', op: 'はたらき（足す・引く）', blockout: 'あたり', jt: 'つながるジョイント',
    cg: '削る相手の組', hinge: '蝶番', bendJoint: '関節で曲げる', blendTo: '蛇腹の先の骨', formDelay: '形態の遅れ', team: '陣営の色', noHit: '当たり判定なし', metal: '金属感', rough: '粗さ' };
  const r5f = v => Math.round(v * 1e5) / 1e5, r4f = v => Math.round(v * 1e4) / 1e4;
  /** 選んだブロックを 1 つの形に合体する。できない時は理由を知らせて何もしない */
  function fuseBlocks() {
    const d = st.def, ps = d.pieces, ix = blocksOf().sort((a, b) => a - b), pcs = ix.map(i => ps[i]);
    const no = m => ctx.note(`合体できません：${m}`, true);
    if (pcs.length < 2) return no('ブロックを 2 個以上選んでください');
    if (pcs.some(isSub)) return no('引くブロックは合体できません（足すブロックだけを選んでください）');
    if (pcs.some(p => kindOf(p) === 'mesh')) return no('取り込んだ形は合体できません');
    if (pcs.some(hasSuji)) return no('スジボリのあるブロックは合体できません（スジボリを消してから合体し、合体した形に彫ってください）');
    if (pcs.some(p => jointsOn(p).length)) return no('ジョイントの付け根のブロックは合体できません（付け根は 1 つのブロックのまま、つなぐ側のブロックを合体してください）');
    // そろっているか：ブロックの設定（形・置き方のほか）と、名前から決まる付く骨・回転の中心・発光、色の役、削られる「引く」ブロック
    const tracked = isTrackedSet(ps), rest = pcs.map(fuseRest);
    const keys = [...new Set(rest.flatMap(r => Object.keys(r)))].filter(k => new Set(rest.map(r => JSON.stringify(r[k] ?? null))).size > 1);
    const derived = [['付く骨', p => groupOfPart(p, tracked)], ['回転の中心', p => pivotOfPart(p) ?? null], ['発光', p => !!isGlowPart(p)], ['色の役', p => roleNow(p, d)], ['削る「引く」ブロック', p => cuttersOf(d, p).map(c => ps.indexOf(c))]]
      .filter(([, f]) => new Set(pcs.map(p => JSON.stringify(f(p)))).size > 1).map(([t]) => t);
    const diff = [...new Set([...derived, ...keys.map(k => FUSE_NAMES[k] ?? k)])];
    if (diff.length) return no(`選んだブロックで ${diff.join('・')} が違います（そろえてから合体するか、グループにしてください）`);
    // 形態のずれ：ジョイントにつながっていれば計算し直すので捨てる。そうでなければ、どれも同じで回さない物（ずらすだけ）の時だけ残す
    const fk = new Set(pcs.map(p => JSON.stringify(p.forms ?? null)));
    const keepForms = !pcs[0].jt && pcs[0].forms ? pcs[0].forms : null;
    if (!pcs[0].jt && (fk.size > 1 || (keepForms && Object.values(keepForms).some(f => (f?.r ?? []).some(v => Math.abs(v) > 1e-9)))))
      return no('形態 2 からの「ずらす・回す」がブロックで違います（形態のずれを 0 にしてから合体し、合体した形に決め直してください）');
    // 三角形を 1 つに集める（パーツの座標。ミラー・繰り返しの写しも入る。引くブロックの削りは、合体した形をまた削る）
    const geos = pcs.map(p => soloGeo(p));
    let n = 0; for (const g of geos) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
    let o = 0;
    for (const g of geos) {
      if (!g.attributes.normal) g.computeVertexNormals();
      pos.set(g.attributes.position.array, o); nor.set(g.attributes.normal.array, o); o += g.attributes.position.count * 3; g.dispose();
    }
    const bb = new THREE.Box3().setFromArray(pos), c = bb.getCenter(new THREE.Vector3()).toArray().map(r5f);
    const tris = Array.from(pos, (v, k) => r5f(v - c[k % 3])), nors = Array.from(nor, r4f), tf = { p: c, r: [0, 0, 0], s: [1, 1, 1] };
    const g0 = pcs[0].grp, keepGrp = g0 && pcs.every(p => p.grp === g0) && ps.some(p => p.grp === g0 && !pcs.includes(p));
    const nb = { ...structuredClone(rest[0]), name: pcs[0].name, kind: 'fused', tris, nors, fid: `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, tf, pos: [0, 0, 0],
      ...(keepForms ? { forms: structuredClone(keepForms) } : {}), ...(keepGrp ? { grp: g0 } : {}), fusedFrom: { pieces: structuredClone(pcs), tf: structuredClone(tf) } };
    // 置く所：選んだブロックのいちばん下（その下の「引く」ブロックは、今までどおり合体した形を削る）
    const last = pcs[pcs.length - 1], next = ps.flatMap(p => (p === last ? [nb] : pcs.includes(p) ? [] : [p]));
    ps.splice(0, ps.length, ...next);
    st.sel = ps.indexOf(nb); clearSel();
    changed(true); flashBlock();
    const nt = tris.length / 9;
    ctx.note(`ブロック ${pcs.length} 個を 1 つの形「${nb.name}」に合体しました（三角形 ${nt.toLocaleString()} 個。重なった所の中の面は残っています）。右の欄の「合体を解く」か ↶ で戻せます${nt > 20000 ? '。三角形が多いので、機体ぜんぶの上限（30,000）に気を付けてください' : ''}`);
  }
  /** 合体した形 pc を、まとめる前のブロックに戻す（合体した後で変えた色の役・付く骨などは、戻したブロックにも入れる） */
  function unfuse(pc) {
    const F = pc.fusedFrom, ps = st.def.pieces, no = m => ctx.note(`合体を解けません：${m}`, true);
    if (!F?.pieces?.length) return no('まとめる前のブロックが残っていません');
    if (JSON.stringify(pc.tf) !== JSON.stringify(F.tf)) return no('合体した後で動かした・回した・大きさを変えた形は解けません（↶ 戻すで、合体の前に戻せます）');
    if (pc.mirror || pc.mirrorZ || val(pc, 'arrayCount') > 1 || isSub(pc)) return no('合体した後でミラー・繰り返し・引くにした形は解けません（外してから解いてください）');
    if (!pc.jt && JSON.stringify(pc.forms ?? null) !== JSON.stringify(F.pieces[0].forms ?? null)) return no('合体した後で形態の「ずらす・回す」を変えた形は解けません（元に戻してから解いてください）');
    const now = fuseRest(pc), back = structuredClone(F.pieces);
    back.forEach((b, k) => {
      for (const key of Object.keys(fuseRest(b))) delete b[key];
      Object.assign(b, structuredClone(now));
      if (k) delete b.joint;   // （合体した後で付け根にしていたら、そのジョイントは 1 個めに）
      if (pc.jt) delete b.forms;   // （つながっていれば、形態のずれは計算し直す）
      if (pc.grp) b.grp = pc.grp; else delete b.grp;
    });
    const at = ps.indexOf(pc);
    ps.splice(at, 1, ...back);
    for (const b of back) b.name = uniqueName(b.name, b);
    st.sel = at + back.length - 1; clearSel(); st.blocks = back.slice(0, -1).map(b => ps.indexOf(b));
    changed(true); flashBlock();
    ctx.note(`合体を解いて、ブロック ${back.length} 個に戻しました`);
  }
  /** いくつも選んだ時の「グループ・合体」の欄 */
  function groupFuseHtml() {
    const ps = st.def.pieces, ix = blocksOf(), g = ps[ix[0]]?.grp, whole = !!g && ix.every(i => ps[i].grp === g) && groupIx(ix[0]).length === ix.length;
    return `<h2>グループ・合体</h2>
      <div class="pebar">${whole ? `<button id="peUngroup" title="グループの印を外す（ブロックはそのまま）">グループ ${esc(g)} を解く</button>` : '<button id="peGroup" title="選んだブロックを 1 つのグループにする。どれかを押すと、グループのぜんぶが選ばれる（Alt を押しながら押すと、その 1 つだけ）">グループにする</button>'}<button id="peFuse" title="選んだブロック（足す物）を、1 つのブロック（合体した形）にする。重なった所の中の面は残る。「合体を解く」か ↶ で戻せる">1 つの形に合体</button></div>
      <div class="hint">グループ：押すとグループのぜんぶが選ばれ、まとめて動かす・回す・大きさを変える・ジョイントにつなぐ（Alt を押しながら押すと、その 1 つだけ。Ctrl か Shift も一緒なら、その 1 つを選び足す）。合体：選んだブロックの形（ミラー・繰り返しの写しも）を三角形にして、1 つのブロックにまとめる。重なった所の中の面は残る。合体した形は角・面・断面では直せなくなるが、位置・回転・拡大・色の役・ミラー・形態・ジョイントは今までどおり。色の役・付く骨・はたらきなどがそろっている足すブロックだけ合体できる</div>`;
  }
  function wireGroupFuse() {
    if ($('#peGroup')) $('#peGroup').onclick = makeGroup;
    if ($('#peUngroup')) $('#peUngroup').onclick = () => { const g = st.def.pieces[st.sel]?.grp; ungroup(groupIx(st.sel), `グループ ${g} を解きました（ブロックはそのまま）`); };
    if ($('#peFuse')) $('#peFuse').onclick = fuseBlocks;
  }
  /** pc と同じ「色の役」のブロック（足す物）をぜんぶ選ぶ（issue 1077）。add なら今の選びに足す。pc が最後に選んだ物（st.sel）になる */
  function selectSameRole(pc, add = false) {
    const d = st.def, r = roleNow(pc, d), at = d.pieces.indexOf(pc);
    const same = d.pieces.map((p, i) => i).filter(i => !isSub(d.pieces[i]) && kindOf(d.pieces[i]) !== 'mesh' && roleNow(d.pieces[i], d) === r);
    const keep = add ? blocksOf() : [];
    clearSel();
    st.blocks = [...new Set([...keep, ...same])].filter(i => i !== at); st.sel = at; st.mode = 'block';
    refresh(); flashBlock();
    ctx.note(`「${roleLabel(r)}」のブロック ${same.length} 個を選びました`);
  }
  /** 押した角・辺・面 k を選ぶ。add（Ctrl・Shift）なら選び足す。もう選んでいれば、選ぶのをやめる */
  function choose(k, add) {
    const f = st.mode, list = selOf();
    if (!add) { st[f] = k; st.more = []; }
    else if (list.includes(k)) { const rest = list.filter(x => x !== k); st[f] = rest.length ? rest[rest.length - 1] : -1; st.more = rest.slice(0, -1); }
    else { st.more = list; st[f] = k; }
    refresh();
  }
  /** 選んだ角・辺・面それぞれの { on: 角の番号, c: つまみの真ん中, q: つまみの向き }。形に出ていない面・無い辺は選ぶのをやめる */
  function selElements(pc) {
    const out = [], keep = [];
    for (const k of selOf()) {
      let g = null;
      if (st.mode === 'corner' && st.pts[k]) g = { on: new Set([k]), c: V(st.pts[k]), q: new THREE.Quaternion() };
      else if (st.mode === 'edge' && st.edges[k]) {
        const e = st.edges[k], A = V(st.pts[e.a]), B = V(st.pts[e.b]);
        g = { on: new Set([e.a, e.b]), c: A.clone().add(B).multiplyScalar(0.5), q: frameQ(V(e.n), B.clone().sub(A)) };
      } else if (st.mode === 'face' && pc.planes[k]) { const f = faceInfo(pc, k); if (f) g = { on: f.on, c: f.c, q: frameQ(f.n, null) }; }
      if (g) { out.push(g); keep.push(k); }
    }
    st[st.mode] = keep.length ? keep[keep.length - 1] : -1; st.more = keep.slice(0, -1);
    return out;
  }
  /** 角の集まりの、x = 0 をはさんだ反対側（どれかに反対側が無ければ null） */
  function mirrorSet(on) {
    const m = new Set();
    for (const i of on) { const t = mirrorIndex(st.pts, i); if (t < 0) return null; m.add(t); }
    return m;
  }
  /** 画面の点 ndc にいちばん近い辺（画面で 10 px 以内。重なっていれば手前の辺）。無ければ −1 */
  function pickEdge(ndc) {
    const w = canvas.clientWidth / 2, h = canvas.clientHeight / 2, M = holder.matrixWorld, px = ndc.x * w, py = ndc.y * h, cand = [];
    (st.edges ?? []).forEach((e, k) => {
      const A = V(st.pts[e.a]).applyMatrix4(M).project(camera), B = V(st.pts[e.b]).applyMatrix4(M).project(camera);
      if (A.z > 1 || B.z > 1) return;
      const ax = A.x * w, ay = A.y * h, vx = B.x * w - ax, vy = B.y * h - ay, L = vx * vx + vy * vy;
      const t = L > 0 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / L)) : 0, d = Math.hypot(ax + vx * t - px, ay + vy * t - py);
      if (d < 10) cand.push({ k, d, z: A.z + (B.z - A.z) * t });
    });
    if (!cand.length) return -1;
    cand.sort((a, b) => a.d - b.d);
    return cand.filter(c => c.d < cand[0].d + 3).sort((a, b) => a.z - b.z)[0].k;
  }
  /** 角・辺・面を動かした後、動いた角の位置から、選んでいた角・辺・面を選び直す（ats：選んだものごとの角の位置。内側に入って消えたら、選ばない） */
  function reselectParts(ats) {
    const pc = block(), pts = cornersOf(pc.planes), edges = edgesOf(pc.planes, pts), near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-3;
    const one = at => {
      if (st.mode === 'corner') return pts.findIndex(p => near(p, at[0]));
      if (st.mode === 'edge') return edges.findIndex(e => (near(pts[e.a], at[0]) && near(pts[e.b], at[1])) || (near(pts[e.a], at[1]) && near(pts[e.b], at[0])));
      let bi = -1, bn = 2;
      pc.planes.forEach((q, k) => { const l = Math.hypot(q[0], q[1], q[2]) || 1, n = at.filter(p => Math.abs((p[0] * q[0] + p[1] * q[1] + p[2] * q[2] - q[3]) / l) < 1e-3).length; if (n > bn) { bn = n; bi = k; } });
      return bi;
    };
    const ks = [...new Set(ats.map(one))].filter(k => k >= 0);
    st[st.mode] = ks.length ? ks[ks.length - 1] : -1; st.more = ks.slice(0, -1);
  }
  /** 角 i の、x = 0 をはさんだ反対側の角の番号（自分が x = 0 の上なら自分。無ければ −1） */
  function mirrorIndex(pts, i) {
    const p = pts[i];
    if (Math.abs(p[0]) < 1e-4) return i;
    return pts.findIndex((q, k) => k !== i && Math.abs(q[0] + p[0]) < 1e-3 && Math.abs(q[1] - p[1]) < 1e-3 && Math.abs(q[2] - p[2]) < 1e-3);
  }
  /** 左右対称に直すか：「左右対称に」が入っていて、選んだブロックがパーツの真ん中（x = 0）で左右対称のとき（片側だけのブロックでは効かせない） */
  const symOn = () => !!(st.sym && st.pts?.length && st.pts.every((p, i) => mirrorIndex(st.pts, i) >= 0));
  /** 角の印は、どれだけ寄っても同じ大きさに見えるようにする */
  const _w = new THREE.Vector3();
  function sizeHandles() {
    if (!st) return;
    const k = 1 / worldScale();
    for (const h of [...(st.handles ?? []), ...(st.pivotMark ? [st.pivotMark] : [])]) h.scale.setScalar(Math.max(1e-4, camera.position.distanceTo(h.getWorldPosition(_w)) * 0.007 * k));
  }

  // ---- 元に戻す・やり直す ----
  const snapshot = () => JSON.stringify({ name: st.def.name, pieces: st.def.pieces });
  /** 操作が 1 つ終わった：元に戻すの 1 区切りにして、このブラウザにも保存する（閉じても、直したところまで残る） */
  function commit() {
    settle();
    tidyGroups();   // （1 個だけになったグループの印を外す：issue 1907）
    jointsSync();
    const s = snapshot();
    if (st.hist[st.hpos]?.s === s) { st.hist[st.hpos].sel = st.sel; return; }
    st.hist.length = st.hpos + 1; st.hist.push({ s, sel: st.sel });
    if (st.hist.length > 300) st.hist.shift();
    st.hpos = st.hist.length - 1;
    ctx.saveUserPart(st.def); keepWork();
    renderHistory();
  }
  /** 直している途中の控えを書き直す（タブが閉じても続きから：v2-work.js、issue 2122） */
  const keepWork = () => ctx.work?.put({ def: st.def, backup: st.backup, replaced: st.replaced, isNew: st.isNew });
  function restore(pos) {
    if (pos < 0 || pos >= st.hist.length) { ctx.note(pos < 0 ? 'これより前には戻せません（パーツエディタを開いたときの形）' : 'やり直す操作はありません'); return; }
    st.hpos = pos;
    const d = JSON.parse(st.hist[pos].s);
    st.def.name = d.name; st.def.pieces.length = 0; st.def.pieces.push(...d.pieces); SUJI.restored();
    st.sel = Math.min(st.hist[pos].sel, st.def.pieces.length - 1); clearSel();
    ctx.saveUserPart(st.def); keepWork();
    ctx.rebuild();
    ctx.note(`${pos + 1} / ${st.hist.length}`);
  }
  const undo = () => restore(st.hpos - 1), redo = () => restore(st.hpos + 1);
  function renderHistory() { ctx.undoButtons(st.hpos > 0, st.hpos < st.hist.length - 1); }

  // ---- 画面：上（名前・完了）・左（ブロックの一覧・足す）・3D の上（見せ方）・右（選んだブロック） ----
  function renderHead() {
    const d = st.def;
    if (E.head.dataset.id !== d.id) {
      E.head.dataset.id = d.id;
      E.head.innerHTML = `<span class="badge pe-l">パーツエディタ</span><input class="pe-l" type="text" id="peName" title="パーツの名前"><span class="hint pe-l"></span>
        <span class="hsp"></span>
        <button id="peCancel" title="パーツエディタを開く前の形に戻して、機体の組み立てに戻る">やめる（開く前に戻す）</button>
        <button id="peDone" class="done" title="このパーツを保存して、機体の組み立てに戻る（カタログの同じ部位に ★ 付きで残る）">✓ 完了して機体へ戻る</button>`;
      $('#peName').oninput = e => { d.name = e.target.value || d.name; };
      $('#peName').onchange = () => commit();
      $('#peDone').onclick = () => finish(true);
      $('#peCancel').onclick = () => finish(false);
    }
    if (document.activeElement !== $('#peName')) $('#peName').value = d.name;
    E.head.querySelector('.hint').textContent = `部位：${d.cat}${d.base ? `（元：${ctx.byId[d.base]?.name ?? ctx.byId['h·' + d.base]?.name ?? d.base}）` : ''}`;
    renderHistory();
  }
  function renderLeft() {
    const d = st.def;
    // （ジョイントの親子：選んでいるブロックのジョイントの付け根・つながるブロック・親の付け根の行の左に、3D の線と同じ色の帯。issue 1360 の 3）
    const sb = block(), srt = sb && jointable(sb) ? jointRoot(d.pieces, sb) : null, rowMk = jointRowMarks(d.pieces, sb, srt ? shownJ(sb, srt) : null);
    E.left.innerHTML = `
      <h2>ブロック <i style="font-style:normal;font-weight:400">${d.pieces.length} 個</i></h2>
      <div class="pelist">${d.pieces.map((p, i) => `<div data-i="${i}" class="${blocksOf().includes(i) ? 'sel' : ''}"${rowMk.has(p) ? ` style="box-shadow:inset 4px 0 0 ${rowMk.get(p)}"` : ''}><span class="bd ${isSub(p) ? 'sub' : ''}" ${p.blockout ? 'style="background:#7fbfff" title="あたり（下書き）"' : ''}>${p.blockout ? 'あ' : isSub(p) ? '−' : '+'}</span>${isSub(p) && p.cg != null ? '<span class="cgk" title="統合の前から「引く」：元のパーツの分だけを削る（「足す」に替えて「引く」に戻すと、上に並ぶ全部を削る）">組</span>' : ''}${isSub(p) ? '' : `<span class="sw" style="background:${ctx.colorOf(p, d)}"></span>`}<span class="nm">${esc(p.name)}</span><span class="mk">${p.mirror ? '⇋' : ''}${val(p, 'arrayCount') > 1 ? ` ×${val(p, 'arrayCount')}` : ''}${jointsOn(p).length ? ` ⚙${jointsOn(p).map(j => esc(j.id)).join('・')}` : ''}${p.jt ? ` ↳${esc(p.jt)}` : ''}${p.grp ? ` ▣${esc(p.grp)}` : ''}${kindOf(p) === 'fused' ? ' ◆' : ''}</span></div>`).join('')}</div>
      <div class="pebar"><button id="peUp" title="一覧の上へ">↑</button><button id="peDown" title="一覧の下へ">↓</button><button id="peDup" title="同じブロックをもう 1 つ（Ctrl+D）">複製</button><button id="peMir" title="左右（x）を反転した写しを足す">反転の複製</button><button id="peDel" title="選んだブロックを消す（Delete）">消す</button></div>
      <div class="hint">「−」は引くブロック：自分より上に並ぶブロックを削る。「組」の付いた引くブロックは、統合の前からの物で、元のパーツの分だけを削る。Ctrl か Shift を押しながら押すと、いくつも選べる。▣ はグループ（押すとグループのぜんぶを選ぶ。Alt を押しながらで 1 つだけ）、◆ は合体した形</div>
      <h2>ブロックを足す</h2>
      ${GROUPS.map(([title, names, how]) => `<div class="hint">${title}</div><div class="pegrid">${(how === 'shape' && names[0] === '面取り箱' && st.def.free ? ['あたり箱', ...names] : names).map(k => `<button data-${how === 'prim' ? 'prim' : how === 'loft' ? 'loft' : how === 'bellows' ? 'bellows' : 'shape'}="${k}" class="${SHAPES[k]?.op === 'sub' || k === '箱で削る' ? 'subp' : ''}">${k}</button>`).join('')}</div>`).join('')}
      <div class="hint">足した形は、選んでいるブロックに合わせた大きさで出る。削る形は、選んでいるブロックの前の面に埋めて出る</div>
      ${catBox(d)}`;
    if ($('#peCat')) {
      $('#peCat').onchange = e => { st.catPick = e.target.value; };
      $('#peRecat').onclick = () => recat(false);
      $('#peSplit').onclick = () => recat(true);
    }
    for (const el of E.left.querySelectorAll('[data-i]')) el.onclick = e => chooseBlock(+el.dataset.i, e.ctrlKey || e.shiftKey || e.metaKey, e.altKey);
    for (const el of E.left.querySelectorAll('[data-prim]')) el.onclick = () => addPrim(el.dataset.prim);
    for (const el of E.left.querySelectorAll('[data-loft]')) el.onclick = () => addLoft(el.dataset.loft);
    for (const el of E.left.querySelectorAll('[data-bellows]')) el.onclick = () => addBellows(el.dataset.bellows);
    for (const el of E.left.querySelectorAll('[data-shape]')) el.onclick = () => (el.dataset.shape === '箱で削る' ? addPrim('箱', true) : addShape(el.dataset.shape));
    $('#peUp').onclick = () => moveBlock(-1); $('#peDown').onclick = () => moveBlock(1);
    $('#peDup').onclick = () => copyBlock(false); $('#peMir').onclick = () => copyBlock(true); $('#peDel').onclick = removeBlock;
    E.left.querySelector('.pelist .sel')?.scrollIntoView({ block: 'nearest' });
  }
  // ---- パーツの部位を変える・ブロックを分けて別のパーツにする（issue #870、テスター アズキトギさん 2026-11-18「パーツの種類を変更できる仕様に」）----
  // 部位を変える：このパーツを、選んだ部位の新しい自分のパーツ（★）にして、機体に置いてある所はそのまま（同じ位置・向き・大きさ）で付け替える。
  // 選んだブロックを分ける：選んだブロックを、選んだ部位の新しい自分のパーツへ移す（同じ所に置いて、元のパーツからは外す）。
  // どちらも元のパーツは消さない（部位を変えた時はカタログに残る）。保存した機体は自分の中にパーツの写しを持つので、開いても形は変わらない（unitparts.js registerUnit）
  function catBox(d) {
    if (d.free || d.deco || d.gen) return '';
    return `<h2>パーツの部位 <i style="font-style:normal;font-weight:400">今：${esc(d.cat)}</i></h2>
      <div class="row one"><select id="peCat" title="変える先・分ける先の部位">${ctx.catOptions(st.catPick ?? '')}</select></div>
      <div class="pebar"><button id="peRecat" title="このパーツを、選んだ部位のパーツにする。機体に置いてある所はそのまま">部位を変える</button><button id="peSplit" title="選んだブロック（Ctrl・Shift でいくつも）を、選んだ部位の新しいパーツへ分ける。置いてある所はそのまま">選んだブロックを分ける</button></div>
      <div class="hint">部位を変えると、付く骨・置き場所の決まりがその部位のものになる（頭の部品を胸や肩に付ける、など）。分けると、選んだブロックだけが別のパーツ（たとえば「飾り」）になり、元のパーツから外れる。どちらも機体の見た目は変わらず、新しいパーツはカタログのその部位に ★ 付きで入る</div>`;
  }
  function recat(split) {
    const def = st.def, tid = $('#peCat')?.value, tpl = ctx.byId[tid];
    if (!tpl) { ctx.note('先に、変える先の部位を選んでください', true); return; }
    const pick = split ? blocksOf() : null;
    if (split && !pick.length) { ctx.note('分けるブロックを選んでください（Ctrl・Shift でいくつも）', true); return; }
    if (!split && tpl.cat === def.cat) { ctx.note(`今も「${def.cat}」です`, true); return; }
    const whole = !split || pick.length >= def.pieces.length;   // （全部のブロックを分けるのは、部位を変えるのと同じ）
    finish(true);   // 今の形を保存してから
    const nd = ctx.recat(def, tid, whole ? null : pick);
    if (!nd) return;
    startDef(nd);
    ctx.note(!whole
      ? `ブロック ${pick.length} 個を、部位「${nd.cat}」の新しいパーツ「${ownName(nd.name)}」に分けました（カタログの「${nd.cat}」に ★ 付き）。今はそのパーツを開いています`
      : `「${ownName(nd.name)}」を部位「${nd.cat}」のパーツにしました（カタログの「${nd.cat}」に ★ 付き。前のパーツもカタログに残っています）。今はそのパーツを開いています`);
  }
  function renderTools() {
    const pc = block(), hull = hullEdit(pc);
    const nBlk = st.def.pieces.filter(p => p.blockout).length;
    // 3D の上の 1 段目（v2.html の #views。依頼主 2026-12-18 の見た目の案）：「パーツに寄る」は視点の隣、ほかのパーツ・引くブロック・あたりは「見せ方 ▾」の中。
    // 2 段目（#peTools）は形を直す道具だけ：直し方・軸・回す中心
    $('#peViewSlot').innerHTML = `<button class="small" id="peFrame" title="パーツが画面いっぱいに入るよう視点を寄せる（F）">パーツに寄る</button>`;
    $('#peShowSlot').innerHTML = `<div class="h">ほかのパーツ</div><div class="row">${OTHERS.map(([k, t]) => `<button data-others="${k}" class="small ${st.others === k ? 'on' : ''}">${t}</button>`).join('')}</div>
      <button id="peSubs" class="small tog ${st.showSubs ? 'on' : ''}" title="引くブロックを、赤く薄い形で見せる">引くブロックを見せる</button>
      ${nBlk ? `<button id="peBlk" class="small tog ${st.showBlock ? 'on' : ''}" title="あたり（下書きのブロック。書き出す形には入らない）を見せる">あたりを見せる</button><button id="peBlkDel" class="small" title="あたり（下書き）のブロックを、ぜんぶ消す（装甲を付け終わったら）">あたりを消す（${nBlk} 個）</button>` : ''}`;
    E.tools.innerHTML = `
      ${hull && !st.sj ? `<div class="g"><span>直し方</span>
        <button data-mode="block" class="${st.mode === 'block' ? 'on' : ''}" title="ブロックごと動かす・回す・拡大する（1）">ブロックごと</button>
        <button data-mode="corner" class="${st.mode === 'corner' ? 'on' : ''}" title="黄色の角を押してから、つまみで動かす（2）">角</button>
        <button data-mode="edge" class="${st.mode === 'edge' ? 'on' : ''}" title="黄色の辺を押してから、つまみで動かす・回す・大きさを変える（3。W 移動・E 回転・R 拡大）">辺</button>
        <button data-mode="face" class="${st.mode === 'face' ? 'on' : ''}" title="面を押してから、つまみで動かす・回す・大きさを変える（4。W 移動・E 回転・R 拡大。緑の矢印で出し入れ）">面</button>
        <button id="peSym" class="${st.sym ? 'on' : ''}" title="角・辺・面を動かすとき、パーツの真ん中（x = 0）をはさんだ反対側も同じだけ動かす">左右対称に</button></div>` : ''}
      <div class="g"><button id="peSuji" class="${st.sj ? 'on' : ''}" title="表面に、型を選んで溝を彫る">スジボリ</button></div>
      ${st.mode === 'block' && !st.sj ? `<div class="g"><span>軸</span>${[['world', '世界', '左右・上下・前後の軸で動かす・回す・拡大する'], ['part', 'パーツ', '選んだブロックの向きの軸で動かす・回す・拡大する']].map(([k, t, tip]) => `<button data-axis="${k}" class="${axis === k ? 'on' : ''}" title="つまみの軸：${tip}（X で切り替え）">${t}</button>`).join('')}</div>` : ''}
      ${pc && !st.sj ? `<div class="g"><span>回す中心</span><button data-pivot="center" class="${pivotMode === 'center' ? 'on' : ''}" title="形（選んだ角・辺・面）の真ん中のまわりに回す・拡大する">真ん中</button><button data-pivot="point" class="${pivotMode === 'point' ? 'on' : ''}" title="置いた点（桃色の印）のまわりに回す・拡大する">点</button><button id="pePivotPut" class="${st.placing ? 'on' : ''}" title="押してから形の上を押すと、そこに点を置く（角・形の真ん中の近くなら吸い付く）">点を置く</button>${st.mode !== 'block' ? '<button id="pePivotSel" title="選んでいる角・辺・面の真ん中に点を置く">選んだ所を点に</button>' : ''}</div>` : ''}`;
    $('#peFrame').onclick = frame;
    $('#peSuji').onclick = () => (st.sj ? SUJI.close() : SUJI.open());
    for (const el of document.querySelectorAll('#peShowSlot [data-others]')) el.onclick = () => { st.others = keepShow('others', el.dataset.others); refresh(); };
    for (const el of E.tools.querySelectorAll('[data-axis]')) el.onclick = () => setAxis(el.dataset.axis);
    for (const el of E.tools.querySelectorAll('[data-pivot]')) el.onclick = () => setPivot(el.dataset.pivot);
    if ($('#pePivotPut')) $('#pePivotPut').onclick = () => { st.placing = !st.placing; ctx.note(st.placing ? '形の上を押すと、そこに回す中心の点を置きます（角の近くなら角に吸い付く。Esc でやめる）' : '点を置くのをやめました'); renderTools(); };
    if ($('#pePivotSel')) $('#pePivotSel').onclick = () => { if (!st.selC) { ctx.note('先に角・辺・面を選んでください', true); return; } st.pivot = st.selC.clone(); pivotMode = 'point'; st.placing = false; ctx.note('回す中心：選んだ所の真ん中に点を置きました'); refresh(false); };
    $('#peSubs').onclick = () => { st.showSubs = keepShow('subs', !st.showSubs); refresh(); };
    if ($('#peBlk')) {
      $('#peBlk').onclick = () => { st.showBlock = keepShow('blockout', !st.showBlock); refresh(); };
      $('#peBlkDel').onclick = () => {
        const keep = st.def.pieces.filter(p => !p.blockout);
        if (!keep.some(p => !isSub(p))) { ctx.note('あたりを消すと、足すブロックが 1 個も残りません。先に装甲のブロックを付けてください', true); return; }
        if (!confirm(`あたり（下書き）のブロック ${nBlk} 個を消します。よろしいですか？（↶ 戻すで戻せます）`)) return;
        const cur = block();
        st.def.pieces.splice(0, st.def.pieces.length, ...keep);
        st.sel = Math.max(0, keep.indexOf(cur)); clearSel();
        changed(true);
      };
    }
    for (const el of E.tools.querySelectorAll('[data-mode]')) el.onclick = () => setEditMode(el.dataset.mode);
    if ($('#peSym')) $('#peSym').onclick = () => { st.sym = !st.sym; refresh(); };
  }
  function setEditMode(m) { if (!hullEdit(block())) return; st.mode = m; clearSel(); if (m === 'block') gizmo.setMode('translate'); refresh(); }

  // 右の欄の入力：id → { get, set }。打っている間は形だけ作り直し（live）、打ち終えたら元に戻すの 1 区切り（commit）
  let binds = {};
  const bind = (id, get, set) => { binds[id] = { get, set }; return id; };
  const num = (id, step, w = '') => `<input type="number" data-f="${id}" step="${step}" value="${fmt(binds[id].get())}" ${w}>`;
  const row3 = (label, ids, step) => `<div class="row row3"><label>${label}</label>${ids.map(id => num(id, step)).join('')}</div>`;
  const slider = (label, id, min, max, step) => `<div class="sl"><label>${label}</label><input type="range" data-f="${id}" min="${min}" max="${max}" step="${step}" value="${binds[id].get()}"><input type="number" data-f="${id}" step="${step}" value="${fmt(binds[id].get())}"></div>`;
  const check = (label, id, title = '') => `<label class="chk" title="${title}"><input type="checkbox" data-c="${id}" ${binds[id].get() ? 'checked' : ''}>${label}</label>`;
  /** 面で囲った形：角を中心 c のまわりに k 倍して、中心を to へ */
  function hullTo(pc, c, k, to) {
    const old = cornersOf(pc.planes), mk = smoothSets(pc, old), pts = old.map(p => [0, 1, 2].map(a => to[a] + (p[a] - c[a]) * k[a]));
    const pl = planesOf(pts);
    if (pl) { pc.planes = pl; smoothFollow(pc, mk, pts); }
    return !!pl;
  }
  // ---- ジョイント（issue 1293 の 1、テスター ポッチャさん 2026-11-28 #色々なツールへの要望「パーツエディタの方でもジョイントを足せるように」）：
  // 機体の画面のジョイント（置いたパーツどうし、v2.js fillJoint）と同じ形（pc.joint・pc.jt）を、パーツの中のブロックに持たせる。計算は v2-joints.js syncBlockJoints。
  // 操作が 1 つ終わるたび（commit）に計算し直すので、形態 1 でブロックを動かしても付いてくる。引くブロック・取り込んだ形はつながない
  const jointable = p => !!p && !isSub(p) && kindOf(p) !== 'mesh';
  const centerOf = p => boxOf(p).getCenter(new THREE.Vector3());
  /** つながるブロックの形態のずれを計算し直す（変わった物があれば見た目も直して true） */
  function jointsSync() {
    if (!st) return false;
    const d = st.def, ps = d.pieces;
    if (!ps.some(p => p.joint || p.jt)) return false;
    const had = ps.map(p => !!p.forms);
    const top = Math.min(FORM_MAX, Math.max(ctx.forms(), ...ps.flatMap(p => jointsOn(p).flatMap(j => Object.keys(j.v ?? {}).map(Number).filter(Number.isFinite)))));
    if (!syncBlockJoints(ps, top, centerOf, formDelayOf, FORM_DELAY_MAX, p => drawBoxOf(d, p).getCenter(new THREE.Vector3()))) return false;
    // （カタログ型のパーツは、形態を持つブロックだけ写しを 1 つずつのメッシュにするので、持つ・持たないが変わったら作り直す：wireForms と同じ）
    if (!d.free && ps.some((p, i) => had[i] !== !!p.forms)) ctx.rebuild(); else ctx.showForms();
    return true;
  }
  /** 欄に出すジョイント：つながっているだけのブロックなら、そのジョイント。付け根なら、選んでいる物（jCur）か最初の物 */
  let jCur = null;
  function shownJ(pc, rt) {
    if (!rt) return null;
    if (rt !== pc) return jointById(st.def.pieces, pc.jt)?.j ?? null;
    const l = jointsOn(rt);
    return l.find(j => j.id === jCur) ?? l[0] ?? null;
  }
  const JABOUT = '<div class="hint">ジョイント：付け根のブロックに軸（ヒンジ・回転・スライダー）を置き、ほかのブロックをつなぐ。形態 2 からで角度（スライダーは距離）を決めると、つないだブロックの、その形態のずらす・回すがまとめて入る（付け根を形態で動かすと、つないだブロックも付いて行く）。作るには、つなぐブロックを選び、最後に付け根を Ctrl か Shift を押しながら選んで「ジョイントを作る」。もうジョイントのある付け根で同じようにすると、別の軸を足せる。軸の点は付け根のブロックの真ん中から、向きはパーツの左右（x）・上下（y）・前後（z）。機体の画面のジョイントと同じ使い方で、ゲームには形態のずれとして入る。繰り返しの写しは写しごとに自分の真ん中で回るので、回るジョイントではずれる。形態の切り替えの途中も、つないだブロックは軸の回りに回る（値が 270 なら大回り、−90 なら反対の向き）。選ぶと、軸の線と点（橙）、子のブロックへ緑、親のジョイントの軸へ青の線が出て、左の一覧の行にも同じ色の帯が付く</div>';
  /** いくつも選んだ時の「ジョイントを作る・足す」（付け根：最後に選んだブロック） */
  function jointMakeHtml() {
    const ps = st.def.pieces, rt = block(), others = blocksOf().map(i => ps[i]).filter(p => p !== rt && jointable(p));
    if (!jointable(rt) || !others.length) return '';
    const has = jointsOn(rt).length > 0, cur = has ? shownJ(rt, rt) : null;
    const addable = cur ? others.filter(p => p.jt !== cur.id && !jointCycle(ps, rt, p)) : [];
    return '<h2>ジョイント</h2>'
      + `<div class="pebar"><button id="peJMake" title="最後に選んだブロックが付け根、ほかに選んだ物がつながるブロック${has ? '。今のジョイントはそのままで、別の軸を足す' : ''}">ジョイントを${has ? '足す' : '作る'}（付け根：${esc(rt.name)}、つなぐ：ほかの ${others.length} 個）</button>${addable.length ? `<button id="peJAdd" title="ほかに選んでいるブロックを、付け根の今のジョイントにつなぐ">${addable.length} 個を ${esc(cur.id)} につなぐ</button>` : ''}</div>`
      + JABOUT;
  }
  function wireJointMake() {
    const ps = st.def.pieces, rt = block(), others = blocksOf().map(i => ps[i]).filter(p => p !== rt && jointable(p));
    if ($('#peJMake')) $('#peJMake').onclick = () => {
      const kids = others.filter(p => !jointCycle(ps, rt, p));
      if (!kids.length) { ctx.note('つなぐブロックが、どれもこのブロックの親のジョイントの付け根です（輪になるつなぎ方はできません）', true); return; }
      const has = jointsOn(rt).length > 0, nj = makeJoint(ps);
      putJoints(rt, [...jointsOn(rt), nj]); jCur = nj.id;
      for (const p of kids) p.jt = nj.id;
      commit(); selectBlock(ps.indexOf(rt)); renderLeft();
      ctx.note(`ジョイント ${nj.id} を${has ? '足しました' : '作りました'}（付け根：${rt.name}、つなぐ：${kids.length} 個${kids.length < others.length ? '。親のジョイントの付け根は外しました' : ''}）。形態 2 からで角度を決めます`);
    };
    if ($('#peJAdd')) $('#peJAdd').onclick = () => {
      const cur = shownJ(rt, rt), add = others.filter(p => p.jt !== cur.id && !jointCycle(ps, rt, p));
      for (const p of add) p.jt = cur.id;
      commit(); selectBlock(ps.indexOf(rt)); renderLeft();
      ctx.note(`${add.length} 個をジョイント ${cur.id} につなぎました`);
    };
  }
  /** 1 つ選んだブロックの「ジョイント」の節 */
  function jointHtml(pc) {
    if (!jointable(pc)) return '';
    const ps = st.def.pieces, rt = jointRoot(ps, pc), j = shownJ(pc, rt);
    if (!j) return '<h2>ジョイント</h2>' + JABOUT;
    const kid = rt !== pc, kids = jointKids(ps, rt, j), all = jointsOn(rt), fN = ctx.form(), slide = isSlide(j), step = slide ? 0.01 : 5, v = jointValue(j, fN), up = !kid && jointParent(ps, rt);
    const at = j.at ?? [0, 0, 0];
    return ['<h2>ジョイント</h2>',
      `<div class="hint">${kid ? `このブロックは、ジョイント ${esc(j.id)}（付け根：${esc(rt.name)}）につながっています。形態 2 からのずらす・回すは、ジョイントで決まります` : `このブロックは、ジョイント ${all.map(x => esc(x.id)).join('・')} の付け根です${all.length > 1 ? `（${all.length} 個の軸）。下で選んだジョイント ${esc(j.id)} に` : '。'}つながっているブロック：${kids.length} 個`}</div>`,
      !kid && all.length > 1 ? `<div class="row"><label>ジョイント</label><select id="peJPick">${all.map(x => `<option value="${esc(x.id)}" ${x === j ? 'selected' : ''}>${esc(x.id)}（${JOINT_KIND[x.type] ?? esc(x.type)}・${esc(x.axis)}、${jointKids(ps, rt, x).length} 個）</option>`).join('')}</select></div>` : '',
      up ? `<div class="hint">この付け根も、ジョイント ${esc(rt.jt)}（付け根：${esc(up.name)}）につながっています。親のジョイントが回ると、このジョイントの軸とつないだブロックも一緒に付いて回ります</div><div class="pebar"><button id="peJUp" class="small">親の付け根を選ぶ</button></div>` : '',
      `<div class="row"><label>種類</label><select id="peJType">${Object.entries(JOINT_KIND).map(([k, t]) => `<option value="${k}" ${j.type === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`,
      `<div class="row"><label>${slide ? '向き' : '軸'}</label><select id="peJAxis">${[['x', '左右（x）'], ['y', '上下（y）'], ['z', '前後（z）']].map(([a, t]) => `<option value="${a}" ${j.axis === a ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`,
      slide ? '' : `<div class="row"><label>軸の点</label>${[0, 1, 2].map(a => `<input type="number" step="0.01" data-pejat="${a}" value="${at[a] ?? 0}">`).join('')}</div>
        <div class="pebar"><button id="peJAt0" class="small" title="軸の点を、付け根のブロックの真ん中に">付け根の真ん中に</button>${kid ? '<button id="peJAtKid" class="small" title="軸の点を、このブロック（つながっている方）の真ん中に">このブロックの真ん中に</button>' : ''}</div>
        <div class="hint">軸の点：付け根のブロックの真ん中からの 左右・上下・前後</div>`,
      `<label class="chk" title="値の向きを返す（ヒンジ・回転は回る向き、スライダーはずれる向き）"><input type="checkbox" id="peJRev" ${j.rev ? 'checked' : ''}>逆向きに${slide ? 'ずらす' : '回す'}</label>`,
      ctx.forms() > 1 ? `<div class="row"><label>遅れ（秒）</label><input type="number" id="peJDelay" min="0" max="${FORM_DELAY_MAX / 1000}" step="0.05" value="${(j.delay ?? 0) / 1000}" title="形態を切り替えた時、付け根が動き出してから、つないだブロックが動き出すまでの秒（0〜${FORM_DELAY_MAX / 1000}）"></div>
        <div class="hint">遅れ：付け根が動き出してから、つないだブロックが動き出すまでの秒。決めると、つないだブロックの「遅れ」はこれで決まる（付け根の遅れ ＋ この遅れ）</div>` : '',
      `<div class="row"><label>下限・上限</label><input type="number" step="${step}" id="peJMin" value="${j.min}"><input type="number" step="${step}" id="peJMax" value="${j.max}"></div>`,
      fN > 1
        ? `<div class="sl"><label>形態 ${fN}</label><input type="range" id="peJValR" min="${Math.min(j.min, j.max)}" max="${Math.max(j.min, j.max)}" step="${slide ? 0.005 : 1}" value="${v}"><input type="number" id="peJVal" step="${step}" value="${v}"></div><div class="hint">${slide ? '距離' : '角度（度）'}。下の「形態」で形態を選ぶと、その形態の値を決められる</div>`
        : '<div class="hint">形態 1 はいつもの形（ジョイントは 0）。下の「形態」で形態 2 からを選ぶと、その形態での角度（スライダーは距離）を決められる</div>',
      `<div class="pebar">${kid ? '<button id="peJOff" class="small" title="このブロックをジョイントから外す（今の形態のずれはそのまま残る）">このブロックを外す</button><button id="peJRoot" class="small">付け根を選ぶ</button>' : ''}<button id="peJDel" class="small" title="ジョイントを消す（つながっていたブロックの形態のずれはそのまま残る）">ジョイントを消す</button></div>`,
      JABOUT].join('');
  }
  function wireJoint(pc) {
    if (!jointable(pc)) return;
    const ps = st.def.pieces, rt = jointRoot(ps, pc), j = shownJ(pc, rt);
    if (!j) return;
    const all = jointsOn(rt), kids = jointKids(ps, rt, j), fN = ctx.form(), up = jointParent(ps, rt);
    const redo = () => { commit(); renderRight(); };
    const on = (id, ev, fn) => { const el = $(id); if (el) el[ev] = fn; };
    on('#peJPick', 'onchange', e => { jCur = e.target.value; renderRight(); renderLeft(); });
    on('#peJUp', 'onclick', () => selectBlock(ps.indexOf(up)));
    on('#peJType', 'onchange', e => { setJointType(j, e.target.value); redo(); });
    on('#peJAxis', 'onchange', e => { j.axis = e.target.value; redo(); });
    on('#peJRev', 'onchange', e => { if (e.target.checked) j.rev = true; else delete j.rev; commit(); });
    on('#peJDelay', 'onchange', e => { j.delay = formDelayOf({ formDelay: (+e.target.value || 0) * 1000 }); redo(); });
    for (const el of E.right.querySelectorAll('[data-pejat]')) {
      el.oninput = () => { j.at = [0, 1, 2].map(a => +E.right.querySelector(`[data-pejat="${a}"]`).value || 0); jointsSync(); };
      el.onchange = () => commit();
    }
    on('#peJAt0', 'onclick', () => { j.at = [0, 0, 0]; redo(); });
    on('#peJAtKid', 'onclick', () => { j.at = centerOf(pc).sub(centerOf(rt)).toArray().map(r4); redo(); });
    const lim = () => {
      const a = +$('#peJMin').value, b = +$('#peJMax').value;
      if (Number.isFinite(a)) j.min = a; if (Number.isFinite(b)) j.max = b;
      for (const n of Object.keys(j.v ?? {})) j.v[n] = clampJoint(j, j.v[n]);
      redo();
    };
    on('#peJMin', 'onchange', lim); on('#peJMax', 'onchange', lim);
    if (fN > 1 && $('#peJVal')) {
      const setV = (x, from) => {
        const c = clampJoint(j, +x); j.v = { ...(j.v ?? {}), [fN]: c }; if (!c) delete j.v[fN];
        if (from !== 'r') $('#peJValR').value = c; if (from !== 'n') $('#peJVal').value = c;
        jointsSync();
      };
      $('#peJValR').oninput = e => setV(e.target.value, 'r'); $('#peJValR').onchange = () => commit();
      $('#peJVal').oninput = e => setV(e.target.value, 'n'); $('#peJVal').onchange = e => { setV(e.target.value); commit(); };
    }
    on('#peJOff', 'onclick', () => { delete pc.jt; commit(); renderLeft(); renderRight(); ctx.note(`ジョイント ${j.id} から外しました（形態のずれはそのまま）`); });
    on('#peJRoot', 'onclick', () => selectBlock(ps.indexOf(rt)));
    on('#peJDel', 'onclick', () => { for (const k of kids) delete k.jt; putJoints(rt, all.filter(x => x !== j)); commit(); renderLeft(); renderRight(); ctx.note(`ジョイント ${j.id} を消しました（形態のずれはそのまま）`); });
  }
  /** 右の欄の「形態」の節。pc：値を見せるブロック、n：掛けるブロックの数（2 以上ならまとめて掛ける） */
  function formsHtml(pc, n, pcs = [pc]) {
    const fN = ctx.form(), fAll = ctx.forms(), fv = formOf(pc, fN) ?? {}, many = n > 1;
    const tie = !many && pc.jt ? jointById(st.def.pieces, pc.jt) : null, tieDelay = !!tie && tie.j.delay != null;   // （ジョイントにつながったブロック：issue 1293）
    const html = ['<h2>形態（変形の見た目）</h2>', `<div class="seg">${Array.from({ length: fAll }, (_, i) => `<button data-form="${i + 1}" class="${i + 1 === fN ? 'on' : ''}">形態 ${i + 1}</button>`).join('')}${fAll < FORM_MAX ? '<button id="peFormAdd" title="形態を 1 つ足す">＋</button>' : ''}</div>`];
    // 移る時の遅れ（pc.formDelay）：形態が 2 つからの時に出す。秒で見せ、ミリ秒で持つ。置いたパーツの「遅れ」の後に、さらにこの分待つ
    if (fAll > 1) html.push(`<div class="row"><label>遅れ（秒）</label><input type="number" id="peFDelay" ${tieDelay ? 'disabled' : ''} min="0" max="${FORM_DELAY_MAX / 1000}" step="0.05" value="${formDelayOf(pc) / 1000}" title="形態を切り替えた時、${many ? 'このブロックたち' : 'このブロック'}が動き出すまでの秒（0〜${FORM_DELAY_MAX / 1000}）"></div>`,
      `<div class="hint">遅れ：形態を切り替えた時、${many ? `選んだ ${n} 個のブロック` : 'このブロック'}がこの秒数だけ待ってから動く。ブロックごとに変えると、順に変形して見える。行きも帰りも同じ。置いたパーツの「遅れ」があれば、その後にさらに待つ</div>`);
    // ゲームで形態 2 になる時の、ブロックだけの決まり（issue 1377）：形態が 2 つからの時に出す。いくつも選んでいる時は、選んだ全部にまとめて
    if (fAll > 1) html.push(ownWhenHtml('peFWhen', pcs, pc, '置いたパーツ'));
    // （形態 1 も「出さない」だけは選べる：issue 1544、v2-forms.js「形態 1 の決まり」。色・ずらす・回すは形態 2 から）
    if (fN === 1) html.push(`<label class="chk"><input type="checkbox" id="peFHide" ${fv.hide ? 'checked' : ''}>形態 1 では出さない</label>`, `<div class="hint">形態 1 では出さないブロックは、ゲームでは形態 2 になる時に出てくる${many ? `（選んだ ${n} 個のブロックに、まとめて掛ける）` : ''}</div>`, `<div class="hint">形態 1 はいつもの形（ゲーム用に書き出す形）。形態 2 からを選ぶと、その形態での${many ? `選んだ ${n} 個のブロック` : 'このブロック'}の見た目（出す・消す、色、位置と向き）を決められる。戦場では、自分のスキンが機体の「形態」の「ゲームで形態 n になる時」（形態ごと）の間だけ、その形態になる</div>`);
    else {
      const p = fv.p ?? [0, 0, 0], r = fv.r ?? [0, 0, 0];
      if (many) html.push(`<div class="hint">選んだ ${n} 個のブロック（引くブロックは除く）に、まとめて掛ける。数字は「${esc(pc.name)}」の値。ずらす・回すは、変えた分だけどのブロックにも足す（ブロックどうしの違いはそのまま）</div>`);
      html.push(`<label class="chk"><input type="checkbox" id="peFHide" ${fv.hide ? 'checked' : ''}>形態 ${fN} では出さない</label>`,
        `<div class="row"><label class="chk" style="flex:1"><input type="checkbox" id="peFColorOn" ${fv.color ? 'checked' : ''}>色を変える</label><input type="color" id="peFColor" value="${esc(fv.color ?? ctx.colorOf(pc, st.def))}" style="width:48px"></div>`,
        ...(tie ? [`<div class="hint">このブロックは、ジョイント ${esc(tie.j.id)}（付け根：${esc(tie.it.name)}）につながっています。形態 ${fN} のずらす・回すは、ジョイントで決まります${tieDelay ? '。遅れも、付け根の遅れ ＋ ジョイントの遅れで決まります' : ''}</div>`] : [
        `<div class="row"><label>ずらす</label>${[0, 1, 2].map(a => `<input type="number" step="0.01" data-fp="${a}" value="${p[a]}">`).join('')}</div>`,
        `<div class="row"><label>回す（度）</label>${[0, 1, 2].map(a => `<input type="number" step="5" data-fr="${a}" value="${r[a]}">`).join('')}</div>`,
        '<div class="hint">ずらす：左右・上下・前後（パーツの向きで。左右ミラーの写しは逆へ）。回す：ブロックの真ん中で、x・y・z の軸の回り。枠線と角のつまみは形態 1 の所に出る</div>',
        `<div class="pebar"><button id="peFReset">${many ? `${n} 個とも` : ''}形態 1 と同じに戻す</button></div>`]));
    }
    return html.join('');
  }
  /** 「形態」の節をつなぐ。pcs：掛けるブロック、pc：値を見せるブロック（pcs の中） */
  function wireForms(pcs, pc) {
    // カタログ型のパーツは、形態を持ったブロックだけ写しを 1 つずつのメッシュにするので、持つ・持たないが変わったら作り直す
    const apply = fn => {
      const n = ctx.form(); let flip = false;
      for (const p of pcs) {
        const had = !!p.forms, change = fn(p);
        if (change) setForm(p, n, change); else { const all = { ...(p.forms ?? {}) }; delete all[n]; if (Object.keys(all).length) p.forms = all; else delete p.forms; }
        if (had !== !!p.forms) flip = true;
      }
      if (flip && !st.def.free) ctx.rebuild(); else ctx.showForms();
    };
    for (const el of E.right.querySelectorAll('[data-form]')) el.onclick = () => { ctx.setForm(+el.dataset.form); renderRight(); };
    if ($('#peFormAdd')) $('#peFormAdd').onclick = () => { ctx.addForm(); renderRight(); };
    if ($('#peFDelay')) $('#peFDelay').onchange = e => {
      const ms = formDelayOf({ formDelay: (+e.target.value || 0) * 1000 });
      for (const p of pcs) { if (ms) p.formDelay = ms; else delete p.formDelay; }
      e.target.value = ms / 1000; commit();
    };
    wireOwnWhen(E.right, 'peFWhen', list => {
      setOwnWhen(pcs, list); commit();
      ctx.note(list ? `${pcs.length > 1 ? `選んだ ${pcs.length} 個のブロック` : 'このブロック'}だけの、ゲームで形を変える時：${list.length ? list.map(k => FORM_WHEN[k]).join('・') : 'なし（ゲームでは形態 1 のまま）'}` : `${pcs.length > 1 ? `選んだ ${pcs.length} 個のブロック` : 'このブロック'}は、置いたパーツの決まりに従う`);
    });
    if (!$('#peFHide')) return;
    if ($('#peFReset')) $('#peFReset').onclick = () => { apply(() => null); commit(); renderRight(); };
    $('#peFHide').onchange = e => { apply(() => ({ hide: e.target.checked || null })); commit(); };
    if (!$('#peFColorOn')) return;   // （形態 1：出さないだけ。issue 1544）
    $('#peFColorOn').onchange = e => { apply(() => ({ color: e.target.checked ? $('#peFColor').value : null })); commit(); };
    $('#peFColor').oninput = e => { if ($('#peFColorOn').checked) apply(() => ({ color: e.target.value })); };
    $('#peFColor').onchange = () => commit();
    // ずらす・回す：欄の値の変わった分を、どのブロックの値にも足す（1 個だけなら、欄の値そのものになる）
    if (!E.right.querySelector('[data-fp]')) return;   // （ジョイントにつながったブロックは欄が無い：issue 1293）
    const vec = k => [0, 1, 2].map(a => +E.right.querySelector(`[data-${k}="${a}"]`).value || 0);
    let was = { p: vec('fp'), r: vec('fr') };
    for (const el of E.right.querySelectorAll('[data-fp],[data-fr]')) {
      el.oninput = () => {
        const now = { p: vec('fp'), r: vec('fr') }, dp = now.p.map((v, a) => v - was.p[a]), dr = now.r.map((v, a) => v - was.r[a]);
        const add = (v, dv) => v.map((x, a) => Math.round((x + dv[a]) * 1e6) / 1e6);
        // 回すを打ったら、その形態に「画面で見た回転」の印 seen を付ける（縦横で違う倍率のパーツの中でも形を変えずに回る。v2-forms.js look、
        // issue 1493 の再オープン [依頼主 2026-12-04「打ち直した物だけ画面の回転」]）。前に作った形態（印なし）は、回すを打ち直すまで前のまま
        const turned = dr.some(v => v);
        const mark = r => (turned ? { seen: r.some(v => v) || null } : {});
        apply(p => { const f = formOf(p, ctx.form()) ?? {}; if (p === pc) return { p: now.p, r: now.r, ...mark(now.r) }; const r = add(f.r ?? [0, 0, 0], dr); return { p: add(f.p ?? [0, 0, 0], dp), r, ...mark(r) }; });
        was = now;
      };
      el.onchange = () => commit();
    }
  }
  function renderRight() {
    dropProf(); binds = {};
    if (st.sj) { SUJI.panel(); return; }
    const d = st.def, pc = block();
    let skirtRef = null;   // （付く骨「スカート（蝶番）」にする時に写す蝶番・骨）
    let hingeRef = null;   // （蝶番の軸の位置を動かす蝶番）
    if (!pc) { E.right.innerHTML = '<h2>選んだブロック</h2><div class="hint">ブロックを 3D で押すか、左の一覧から選ぶ</div>'; return; }
    const nBlocks = blocksOf().length;
    if (nBlocks > 1) {
      E.right.innerHTML = `<h2>選んだブロック <i style="font-style:normal;font-weight:400">${nBlocks} 個</i></h2>
        <div class="hint">選んだブロック（青い枠）を、まとめてつまみで動かす（W）・回す（E）・大きさを変える（R）。つまみは選んだブロックぜんぶの真ん中、向きは左右・上下・前後。Ctrl か Shift を押しながら押す（3D でも左の一覧でも）と、選び足す・外す。1 つだけ押すと、そのブロックだけを選ぶ</div>
        <div class="pebar"><button id="peBlocksDel" title="選んだブロックをぜんぶ消す（Delete）">選んだ ${nBlocks} 個を消す</button></div>`;
      $('#peBlocksDel').onclick = removeBlock;
      // グループにする・合体（issue 1907）
      E.right.insertAdjacentHTML('beforeend', groupFuseHtml()); wireGroupFuse();
      // ジョイントを作る・足す（issue 1293）：最後に選んだブロックが付け根
      E.right.insertAdjacentHTML('beforeend', jointMakeHtml()); wireJointMake();
      // 形態：選んだブロック（足す物だけ）に、まとめて同じように掛ける（issue #811）
      const pcs = blocksOf().map(i => st.def.pieces[i]).filter(p => !isSub(p));
      if (pcs.length) {
        const show = pcs.includes(pc) ? pc : pcs[pcs.length - 1];
        // 色の役：選んだブロック（足す物だけ、取り込んだ形を除く）をまとめて同じ役に（issue 1077）。元に戻すは 1 回で全部戻る
        const rp = pcs.filter(p => kindOf(p) !== 'mesh'), rs = rp.includes(show) ? show : rp[rp.length - 1];
        if (rp.length) {
          E.right.insertAdjacentHTML('beforeend', `<h2>色の役</h2>
            <div class="row"><label>色の役</label><select id="peRoles">${rolesRows(rp, d)}</select></div>
            <div class="pebar"><button id="peSameRole" class="small" title="このパーツの中で、「${esc(roleLabel(roleNow(rs, d)))}」のブロック（足す物）をぜんぶ選ぶ。Ctrl か Shift を押しながら押すと、選び足す">「${esc(roleLabel(roleNow(rs, d)))}」をぜんぶ選ぶ</button></div>
            <div class="hint">選んだブロック ${rp.length} 個${rp.length < nBlocks ? '（引くブロック・取り込んだ形を除く）' : ''}を、まとめて選んだ役にする（↶ 1 回で戻る）</div>`);
          $('#peRoles').onchange = e => {
            const r = e.target.value; if (!r) return;
            for (const p of rp) if (r !== 'keep' || keepable(p, d)) applyRole(p, r, d);
            if (d.free) ctx.rebuild(); else ctx.repaint();
            dimOthers(); commit(); renderLeft(); renderRight();
          };
          $('#peSameRole').onclick = e => selectSameRole(rs, e.ctrlKey || e.shiftKey || e.metaKey);
        }
        E.right.insertAdjacentHTML('beforeend', formsHtml(show, pcs.length, pcs));
        wireForms(pcs, show);
      }
      return;
    }
    if (kindOf(pc) === 'mesh') {   // 取り込んだ形（GLB のスキン）
      const info = ctx.meshInfo(pc), tf = (pc.tf ??= { p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1] });
      for (const k of ['p', 'r', 's']) [0, 1, 2].forEach(a => bind(k + a, () => tf[k][a], v => { if (k === 's' && Math.abs(v) < 1e-4) return; pc.tf[k][a] = v; }));
      E.right.innerHTML = `<h2>選んだブロック <i style="font-style:normal;font-weight:400">取り込んだ形</i></h2>
        <div class="row"><label>名前</label><input type="text" id="peBlockName" value="${esc(pc.name)}"></div>
        <div class="hint">外から取り込んだ形（スキン）${info ? `。三角形 ${Math.round(info.tris).toLocaleString()} 個・${info.cut ? '関節で切り分け済み（部品が 1 本の骨にまるごと付く）' : '付いてきた骨の付け方のまま'}・${info.tex ? 'テクスチャあり' : 'テクスチャなし'}` : '（読み込み中）'}。形そのものは描き直せない</div>
        <div class="pebar"><button id="peJoints" class="acc" title="関節の球を置いて、どこで曲がるか・どの部品がどの骨に付くかを決める">関節と切り分け（3 面図）</button></div>
        <div class="pebar"><button id="peToBlocks" title="骨ごとに形を塊に分け、塊ごとにブロック（押し出し）に置き換える。頭（首の球より上）は元の形のまま残る。形の細かい所とテクスチャの模様はなくなる（↶ で戻せる）">ブロックの部品に変換（試作）</button></div>
        <h2>位置と大きさ</h2>${row3('位置', ['p0', 'p1', 'p2'], 0.01)}${row3('回転', ['r0', 'r1', 'r2'], 5)}${row3('拡大', ['s0', 's1', 's2'], 0.05)}`;
      $('#peBlockName').oninput = e => { if (e.target.value) pc.name = uniqueName(e.target.value, pc); };
      $('#peBlockName').onchange = () => { commit(); renderLeft(); };
      for (const el of E.right.querySelectorAll('[data-f]')) { el.oninput = () => { const v = parseFloat(el.value); if (Number.isFinite(v)) { binds[el.dataset.f].set(v); live(); } }; el.onchange = () => { commit(); refresh(false); }; }
      $('#peJoints').onclick = () => ctx.openJoints(pc);
      $('#peToBlocks').onclick = async () => {
        if (!confirm('この取り込んだ形を、ブロックの部品（約 100 個）に置き換えます。頭（首の球より上）は元の形のまま残します。ほかは、形の細かい所やテクスチャの模様がなくなります（↶ 戻すで戻せます）。')) return;
        ctx.note('ブロックに変えています…');
        const made = await ctx.toBlocks(pc); if (!made?.length) { ctx.note('変えられませんでした', true); return; }
        const used = new Set(st.def.pieces.map(p => p.name));
        for (const b of made) { let n = b.name; for (let k = 2; used.has(n); k++) n = `${b.name} ${k}`; b.name = n; used.add(n); }
        st.def.pieces.splice(st.sel, 1, ...made); st.sel = Math.min(st.sel, st.def.pieces.length - 1);
        changed(true); ctx.note(`ブロックの部品 ${made.length} 個に置き換えました`);
      };
      return;
    }
    const free = !!d.free;
    const kind = kindOf(pc), sub = isSub(pc), b = boxOf(pc), size = b.getSize(new THREE.Vector3()), S = Math.max(size.x, size.y, size.z, 0.01), step = S > 0.5 ? 0.01 : 0.001;
    const html = [];
    html.push(`<h2>選んだブロック <i style="font-style:normal;font-weight:400">${KIND_LABEL[kind]}</i></h2>
      <div class="row"><label>名前</label><input type="text" id="peBlockName" value="${esc(pc.name)}"></div>
      <div class="row"><label>はたらき</label><div class="seg" style="flex:1"><button data-op="add" class="${sub ? '' : 'on'}" title="形を足す">＋ 足す</button><button data-op="sub" class="${sub ? 'on' : ''}" title="自分より上に並ぶブロックを、この形で削る">− 引く</button></div></div>
      ${sub ? '' : free ? `<div class="row"><label>色の役</label><select id="peFreeRole">${freeRoleRows(pc)}</select></div>` + (freeRoleOf(pc) !== 'keep' ? `<div class="hint">色は機体の塗りの「${ROLE_LABEL[freeRoleOf(pc)]}」の色（塗りの欄で変えると、このブロックも変わる）。ブロックの色・陣営色で塗るは「塗らない」を選んだ時に使う</div>` : `<div class="row"><label>色</label><input type="color" id="peColor" value="${/^#[0-9a-f]{6}$/i.test(pc.color ?? '') ? pc.color : '#c3c9d2'}" style="width:48px;height:24px;padding:0"><label class="chk" style="width:auto;flex:1"><input type="checkbox" id="peTeam" ${pc.team ? 'checked' : ''}>陣営色で塗る</label></div><div class="hint">色の役（主装甲・副装甲など）を選ぶと、このブロックは機体の塗りの色になる（塗りの欄で変えると付いて変わる）</div>`)
        : `<div class="row"><label>色の役</label><select id="peRole">${roleRows(pc, d)}</select></div>`}
      ${sub ? '' : `<div class="pebar"><button id="peSameRole" class="small" title="このパーツの中で、「${esc(roleLabel(roleNow(pc, d)))}」のブロック（足す物）をぜんぶ選び、色の役をまとめて替えられるようにする。Ctrl か Shift を押しながら押すと、選び足す（issue 1077）">「${esc(roleLabel(roleNow(pc, d)))}」をぜんぶ選ぶ</button></div>`}`);
    // グループの 1 つ（issue 1907）：Alt を押しながら押して 1 つだけ選んだ時
    if (pc.grp) html.push(`<div class="pebar"><span class="hint" style="flex:1">グループ ${esc(pc.grp)}（${groupIx(st.sel).length} 個）の 1 つ</span><button id="peGrpAll" class="small" title="このグループのブロックをぜんぶ選ぶ">グループを選ぶ</button><button id="peGrpOut" class="small" title="このブロックだけ、グループの印を外す">グループから外す</button></div>`);
    // 位置と大きさ
    html.push('<h2>位置と大きさ</h2>');
    if (hullEdit(pc)) {
      const c = b.getCenter(new THREE.Vector3()).toArray(), sz = size.toArray();
      [0, 1, 2].forEach(a => bind('c' + a, () => c[a], v => { const b2 = boxOf(pc), c2 = b2.getCenter(new THREE.Vector3()).toArray(), to = c2.slice(); to[a] = v; hullTo(pc, c2, [1, 1, 1], to); }));
      [0, 1, 2].forEach(a => bind('z' + a, () => sz[a], v => { if (!(v > 1e-4)) return; const b2 = boxOf(pc), c2 = b2.getCenter(new THREE.Vector3()).toArray(), s2 = b2.getSize(new THREE.Vector3()).toArray(), k = [1, 1, 1]; k[a] = v / Math.max(1e-6, s2[a]); hullTo(pc, c2, k, c2); }));
      // 回転（issue 1035）：面で囲った形は向きを角に焼き込んで持つので、欄は「この欄を開いてから回した角度」。
      // 打つたびに、前の角度からの差だけを、いまの中心のまわりに掛ける（間に中心・大きさを変えても崩れない）
      const rot = [0, 0, 0], D2R = Math.PI / 180;
      [0, 1, 2].forEach(a => bind('t' + a, () => rot[a], v => {
        const next = rot.slice(); next[a] = v;
        const Ro = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R, 'XYZ'));
        const Rn = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(next[0] * D2R, next[1] * D2R, next[2] * D2R, 'XYZ'));
        // 画面で見た回転に直して（seenMove）角に掛ける：縦横で違う倍率に置いたパーツの中でも、回した形がゆがまない
        // （issue 1493 の再オープン、しゃりんさん「数値入力でも歪ませず、同じ形状を保ったままパーツを回転させられるように」。つまみは issue 1407 で直っていた）
        const c2 = boxOf(pc).getCenter(new THREE.Vector3());
        const M = seenMove(new THREE.Matrix4().makeTranslation(c2.x, c2.y, c2.z).multiply(Rn.multiply(Ro.invert())).multiply(new THREE.Matrix4().makeTranslation(-c2.x, -c2.y, -c2.z)), c2);   // （真ん中 c2 のまわりに）
        const old = cornersOf(pc.planes), mk = smoothSets(pc, old), pts = old.map(p => new THREE.Vector3(...p).applyMatrix4(M).toArray());
        const pl = planesOf(pts), q0 = hullQ(pc);
        if (pl) { pc.planes = pl; smoothFollow(pc, mk, pts); turnAx(pc, q0, new THREE.Quaternion().setFromRotationMatrix(Rn)); rot[a] = v; }
      }));
      html.push(row3('中心', ['c0', 'c1', 'c2'], step), row3('大きさ', ['z0', 'z1', 'z2'], step), row3('回転', ['t0', 't1', 't2'], 5),
        '<div class="hint">3 つの欄は 左右・上下・前後（パーツの座標）。回転は度で、x・y・z の軸の回りに、ブロックの真ん中で回す。この形は向きを角に焼き込んで持つので、回転の欄は今の向きからの角度（ほかのブロックを選ぶ・つまみで動かすと 0 に戻る）。3D のつまみ（E）でも回せる</div>');
    } else {
      const tf = (pc.tf ??= { p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1] });
      // 縦横で違う倍率に置いたパーツの中（issue 1493 の再オープン）：置き方の回転を直に変えると、パーツの座標で回ってから伸びが掛かり、画面でゆがむ。
      // そこでは回転の欄を、面で囲った形と同じ「この欄を開いてから回した角度」にし、打つたびに前の角度からの差を、画面で見た回転に直して（seenMove）
      // 置き方の原点のまわりに掛ける。位置・回転・拡大で表せないつぶれは pre に持つ（つまみの回し方と同じ） [依頼主 2026-12-04「今の向きからの角度」]
      const seen = !seatEven(), rot = [0, 0, 0], D2R = Math.PI / 180;
      for (const [k, n] of [['p', 'p'], ['r', 'r'], ['s', 's']]) [0, 1, 2].forEach(a => bind(n + a, () => (seen && k === 'r' ? rot[a] : tf[k][a]), v => {
        if (k === 's' && Math.abs(v) < 1e-4) return;
        if (!(seen && k === 'r')) { pc.tf[k][a] = v; return; }
        const next = rot.slice(); next[a] = v;
        const Ro = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R, 'XYZ'));
        const Rn = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(next[0] * D2R, next[1] * D2R, next[2] * D2R, 'XYZ'));
        const o = new THREE.Vector3(...pc.tf.p);
        const M = seenMove(new THREE.Matrix4().makeTranslation(o.x, o.y, o.z).multiply(Rn.multiply(Ro.invert())).multiply(new THREE.Matrix4().makeTranslation(-o.x, -o.y, -o.z)), o);
        pc.tf = roundTf(tfFromMatrix(M.multiply(tfMatrix(pc.tf)), pc.tf));
        rot[a] = v;
      }));
      html.push(row3('位置', ['p0', 'p1', 'p2'], step), row3('回転', ['r0', 'r1', 'r2'], 5), row3('拡大', ['s0', 's1', 's2'], 0.05),
        `<div class="hint">3 つの欄は 左右・上下・前後（パーツの座標）。回転は度${seen ? '。このパーツは縦横で違う倍率に置いてあるので、回転の欄は今の向きからの角度（画面で見た x・y・z の軸の回りに、形を変えずに回す。ほかのブロックを選ぶ・つまみで動かすと 0 に戻る）' : ''}</div>`);
    }
    // 種類ごとの形
    if (kind === 'hull') {
      bind('bevel', () => val(pc, 'bevel'), v => { pc.bevel = Math.max(0, v); });
      bind('bevelSegs', () => val(pc, 'bevelSegs'), v => { pc.bevelSegs = Math.max(1, Math.round(v)); });
      bind('smooth', () => pc.smooth ?? 0, v => { if (v > 0) { pc.smooth = Math.min(180, v); pc.smoothCut = true; } else { delete pc.smooth; delete pc.smoothCut; } });
      const nSel = hullEdit(pc) ? selOf().length : 0;
      if (!hullEdit(pc)) html.push('<h2>形を直す</h2><div class="hint">この面の形は、置き方（位置・回転・拡大）を別に持っています。つまみと上の数値で動かせます。角・面を直すには、置き方を形に焼き込みます（面取りの幅は、拡大した後の大きさで掛かり直す）</div><div class="pebar"><button id="peBake">置き方を形に焼き込む（角・面を直せるようにする）</button></div>');
      else html.push(`<h2>形を直す</h2><div class="seg">
          <button data-mode="block" class="${st.mode === 'block' ? 'on' : ''}">ブロックごと</button><button data-mode="corner" class="${st.mode === 'corner' ? 'on' : ''}">角</button><button data-mode="edge" class="${st.mode === 'edge' ? 'on' : ''}">辺</button><button data-mode="face" class="${st.mode === 'face' ? 'on' : ''}">面</button></div>
        <div class="hint">${nSel > 1 ? `${nSel} ${{ corner: '個の角', edge: '本の辺', face: '枚の面' }[st.mode]}を選んだ（赤）。まとめて、つまみで動かす（W）・回す（E）・大きさを変える（R）。つまみは選んだ角の真ん中、向きは左右・上下・前後。Ctrl か Shift を押しながら押すと、選び足す・外す`
          : st.mode === 'corner' ? (st.corner >= 0 ? '選んだ角（赤）をつまみで動かす。別の角は押して選ぶ' : '黄色の角を押して選ぶ')
          : st.mode === 'edge' ? (st.edge >= 0 ? '選んだ辺（赤）を、つまみで動かす（W）・回す（E）・大きさを変える（R）。赤の矢印は辺の向き、緑の矢印は辺を外へ出す向き。別の辺は押して選ぶ' : '黄色の辺を押して選ぶ')
          : st.mode === 'face' ? (st.face >= 0 ? '選んだ面（赤）を、つまみで動かす（W）・回す（E）・大きさを変える（R）。緑の矢印で出し入れする。別の面は押して選ぶ' : 'ブロックの面を押して選ぶ')
          : 'つまみで動かす（W 移動・E 回転・R 拡大）。Ctrl か Shift を押しながらほかのブロックを押すと、いくつも選んでまとめて動かせる'}${nSel === 1 ? '。Ctrl か Shift を押しながら押すと、まとめて選べる' : ''}。角は ${st.pts.length} 個・面は ${pc.planes.length} 枚${st.mode !== 'block' && st.sym ? (symOn() ? '。左右対称に直す（反対側も一緒に動く）' : '。このブロックは左右対称でないので、動かした側だけが変わる') : ''}${st.mode === 'edge' || st.mode === 'face' ? '。形はいつも凸なので、へこませた角は内側に入って消える' : ''}</div>`);
      if (st.mode === 'corner' && nSel > 1) html.push('<div class="pebar"><button id="peCornerDel" title="選んだ角をなくす（残りの角で形を作り直す）">選んだ角を消す</button></div>');
      else if (st.mode === 'corner' && st.corner >= 0 && st.pts?.[st.corner]) {
        [0, 1, 2].forEach(a => bind('k' + a, () => st.pts[st.corner][a], v => moveCorner(a, v)));
        html.push(row3('角の位置', ['k0', 'k1', 'k2'], step), '<div class="pebar"><button id="peCornerDel" title="この角をなくす（残りの角で形を作り直す）">この角を消す</button></div>');
      }
      if (st.mode === 'edge' && st.edge >= 0) html.push(`<div class="pebar"><button id="peEdgeMid" title="${nSel > 1 ? '選んだ辺それぞれ' : 'この辺'}の真ん中に角を 1 つ足す（左右対称なら反対側の辺にも）。形はいつも凸なので、角は辺から少し外へ出して置く：引き出すと、とがった形・屋根の形になる">辺の真ん中に角を足す</button>${nSel === 1 ? '<button id="peEdgeJoin" title="この辺の両端の角を、辺の真ん中の 1 つの角にまとめる（とがった形・屋根の形になる）">辺を 1 つの角にまとめる</button>' : ''}</div>`);
      // 滑らかな陰（issue 1750）：選んだ面・辺だけ陰をならす（角・面は増やさない）
      if ((st.mode === 'face' && st.face >= 0) || (st.mode === 'edge' && st.edge >= 0)) {
        const all = smoothTargets(pc).every(t => t.on), what = st.mode === 'face' ? (nSel > 1 ? '選んだ面' : 'この面') : (nSel > 1 ? '選んだ辺' : 'この辺');
        html.push(`<div class="pebar"><button id="peSmooth" data-on="${all ? 0 : 1}" title="${all ? `${what}の陰を、面ごとに平らな角ばった陰に戻す` : `${what}の陰を滑らかにする（角・面の数は変えず、陰だけをとなりの面となめらかにつなぐ${st.mode === 'face' ? '。となり合う滑らかな面どうしの辺がつながる' : '。その辺の両側の面の陰がつながる'}）`}${symOn() ? '。左右対称なら反対側も' : ''}">${all ? '角ばった陰に戻す' : '滑らかな陰にする'}</button></div>`);
      }
      if (hasSmoothMarks(pc) && st.mode !== 'block') html.push(`<div class="pebar"><span class="hint">滑らかな陰：面 ${pc.smoothF?.length ?? 0} 枚・辺 ${pc.smoothE?.length ?? 0} 本</span><button id="peSmoothOff" title="このブロックの滑らかな陰をぜんぶやめて、面ごとに平らな陰に戻す">ぜんぶ角ばった陰に戻す</button></div>`);
      if (st.mode === 'face' && st.face >= 0 && nSel === 1) html.push('<div class="pebar"><button id="peFaceCorner" title="この面の真ん中に角を 1 つ足す（引き出すと、とがった形・屋根の形になる）">面の真ん中に角を足す</button><button id="peFaceDel" title="この面をなくす（となりの面が伸びてふさぐ）">この面をなくす</button></div>');
      // 角度でつなぐ滑らかな陰（issue 2133、WonD さん 2026-12-26「スムージング基準になる角度を設定できる機能が欲しい」）
      html.push('<h2>滑らかな陰（ブロック全体）</h2>', slider('つなぐ角度', 'smooth', 0, 180, 1), '<div class="hint">となりの面との折れがこの角度（度）より小さい辺の陰を、ぜんぶ滑らかにつなぐ。0 は使わない。辺・面ごとの「滑らかな陰にする」も一緒に使える</div>');
      html.push('<h2>辺の面取り</h2>', slider('面取り幅', 'bevel', 0, +(S * 0.25).toFixed(4), +(S / 400).toPrecision(1)), slider('段数', 'bevelSegs', 1, 6, 1), '<div class="hint">段数 1 は斜めに落とす、2 以上は丸める</div>');
    } else if (kind === 'bellows') {
      const F = [['rings', '輪の数', 1, 60, 1], ['rOut', '外の半径（山）', 0, S, step], ['rIn', '内の半径（谷）', 0, S, step], ['len', '長さ', 0, S * 2, step], ['bend', '曲がり（度）', -180, 180, 1],
        ['bendDir', '曲がる向き（度）', -180, 180, 5], ['ringN', '輪の断面の形', 0.6, 8, 0.1], ['ringSteps', '1 つの輪の分割', 2, 12, 1], ['segments', 'まわりの分割数', 6, 48, 1], ['capA', '根元の受けの長さ', 0, S, step], ['capB', '先の受けの長さ', 0, S, step], ['capR', '受けの太さ（山に掛ける）', 1, 1.6, 0.01]];
      const fix = { rings: v => Math.max(1, Math.min(60, Math.round(v))), segments: v => Math.max(6, Math.min(48, Math.round(v))), ringSteps: v => Math.max(2, Math.min(12, Math.round(v))), ringN: v => Math.max(0.6, Math.min(8, v)), capR: v => Math.max(1, v) };
      for (const [k] of F) bind(k, () => val(pc, k), v => { if (!Number.isFinite(v)) return; if (['rOut', 'rIn', 'len', 'capA', 'capB'].includes(k) && v < 0) return; pc[k] = fix[k] ? fix[k](v) : v; });
      const L = val(pc, 'len') - val(pc, 'capA') - val(pc, 'capB'), n = Math.max(1, Math.round(val(pc, 'rings')));
      const BL = { '': 'なし（ブロックの骨 1 本に付く）', fore: '前腕（ひじをまたぐ）', shin: 'すね（ひざをまたぐ）', foot: '足（足首をまたぐ）' };
      html.push('<h2>蛇腹</h2>', ...F.map(([k, t, a, b, s2]) => slider(t, k, +(+a).toFixed(4), +(+b).toFixed(4), s2)),
        `<div class="row"><label>曲がる（先の骨）</label><select id="peBlend">${Object.entries(BL).map(([k, v]) => `<option value="${k}" ${(pc.blendTo ?? '') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`,
        '<div class="hint">曲がる蛇腹は、根元がブロックの骨、先がこの骨に付き、根元から先へ頂点ごとに割合を移す（書き出し）。その骨は蛇腹の真ん中で回る。三角形はおよそ 輪の数 × 1 つの輪の分割 × まわりの分割数 × 2（機体ぜんぶで近距離 30,000 まで）</div>',
        `<div class="hint">輪はどれも同じ形・同じ間隔（${fmt(L / n)}）。山と谷の差 ${fmt(val(pc, 'rOut') - val(pc, 'rIn'))}。根元は原点で、+y（上）へ伸びる。曲がる向き 0 は先が前（+z）、90 は +x。輪の断面の形：1 で山形、2 で丸、大きいほど角ばる。受けは端の谷を包む筒（0 で無し）。向きを変えるには上の「回転」で</div>`);
    } else if (kind === 'loft') {
      bind('segments', () => val(pc, 'segments'), v => { pc.segments = Math.max(3, Math.min(64, Math.round(v))); });
      bind('steps', () => val(pc, 'steps'), v => { pc.steps = Math.max(1, Math.min(12, Math.round(v))); });
      const shown = loftSecs(pc), SK = [['y', '高さ'], ['w', '横'], ['f', '前'], ['b', '後ろ'], ['n', '角ばり'], ['x', '左右'], ['z', '前後']];
      pc.secs.forEach((sec, i) => SK.forEach(([k]) => bind(`q${i}${k}`, () => sec[k] ?? (k === 'f' ? sec.w : k === 'b' ? sec.f ?? sec.w : k === 'n' ? 2 : 0), v => { sec[k] = k === 'n' ? Math.max(0.5, Math.min(20, v)) : k === 'w' || k === 'f' || k === 'b' ? Math.max(0, v) : v; })));
      html.push(`<h2>断面（下から上へつなぐ）</h2>
        <div class="hint">横 = 半分の幅、前・後ろ = 中心からの奥行き。角ばり 2 で楕円、大きいほど四角、1 でひし形。横・前・後ろを 0 にした端は丸く閉じる。「折る」を入れた断面は、そこで面が折れる</div>
        <div class="pesecs">
        ${pc.secs.map((sec, i) => `<div class="pesec">${SK.map(([k, t]) => `<label><i>${t}</i>${num(`q${i}${k}`, k === 'n' ? 0.1 : step)}</label>`).join('')}<span><label class="chk" title="この断面で面を折る"><input type="checkbox" data-sechard="${i}" ${sec.hard ? 'checked' : ''}>折る</label><button data-secadd="${i}" title="この断面と次の断面の間に、1 つ足す">＋</button><button data-secdel="${i}" title="この断面を消す" ${pc.secs.length <= 2 ? 'disabled' : ''}>×</button></span></div>`).join('')}</div>`,
        '<h2>分割</h2>', slider('まわり', 'segments', 3, 64, 1), slider('断面の間', 'steps', 1, 12, 1),
        `<div class="hint">高さの範囲 ${fmt(shown[0]?.y ?? 0)} 〜 ${fmt(shown[shown.length - 1]?.y ?? 0)}。向きを変えるには上の「回転」で</div>`,
        '<div class="pebar"><button id="peToHull" title="この形の外側を、角と面を動かせる形（凸）に変える。へこみは埋まり、断面の設定は使えなくなる">角と面を動かせる形に変える</button></div>');
    } else if (kind === 'fused') {   // 合体した形（issue 1907）
      const F = pc.fusedFrom;
      html.push(`<h2>合体した形</h2><div class="hint">ブロック ${F?.pieces?.length ?? '?'} 個を合体した形（三角形 ${((pc.tris?.length ?? 0) / 9).toLocaleString()} 個。重なった所の中の面は残っている）。形そのもの（角・面・断面）は直せない。位置・回転・拡大・色の役・ミラー・形態・ジョイントは、ほかのブロックと同じに使える</div>`,
        F?.pieces?.length ? `<div class="pebar"><button id="peUnfuse" title="まとめる前のブロックに戻す（合体した後で動かした・回した・大きさを変えた形は戻せない。その時は ↶ で）">合体を解く（${F.pieces.length} 個のブロックに戻す）</button></div>` : '');
    } else {
      const ex = kind === 'extrude';
      if (ex) {
        bind('depth', () => val(pc, 'depth'), v => { pc.depth = Math.max(0.002, v); });
        bind('taper', () => val(pc, 'taper'), v => { pc.taper = Math.max(0.05, v); });
        bind('bevel', () => val(pc, 'bevel'), v => { pc.bevel = Math.max(0, v); });
        bind('bevelSegs', () => val(pc, 'bevelSegs'), v => { pc.bevelSegs = Math.max(1, Math.round(v)); });
        bind('tiltY', () => val(pc, 'tiltY'), v => { pc.tiltY = v; });
        bind('ridge', () => val(pc, 'ridge'), v => { pc.ridge = Math.max(0, v); });
        // 円状に曲げる（partgeo.js の arc・arcC）[しゃりんさん 2026-11-27 #色々なツールへの要望「スリットを円状に曲げて調整できるスライダーと、円状に曲げる時の中心の位置を決めるスライダー」、issue 1234]
        bind('arc', () => val(pc, 'arc'), v => { if (Number.isFinite(v)) pc.arc = Math.max(0, Math.min(1, v)); });
        bind('arcC', () => val(pc, 'arcC'), v => { if (Number.isFinite(v)) pc.arcC = v; });
        // 曲げの分割数：空（か 0）は自動 [匿名希望0907 さん 2027-01-01 #色々なツールへの要望「円柱の曲面数の指定に近い方向」、issue 2310]
        bind('arcSegs', () => val(pc, 'arcSegs'), v => { if (v > 0) pc.arcSegs = Math.max(ARC_SEGS[0], Math.min(ARC_SEGS[1], Math.round(v))); else delete pc.arcSegs; });
        binds.arcSegs.blank = 0;
      } else bind('segments', () => val(pc, 'segments'), v => { pc.segments = Math.max(3, Math.min(64, Math.round(v))); });
      bind('corner', () => val(pc, 'corner'), v => { pc.corner = Math.max(0, v); });
      bind('cornerSegs', () => val(pc, 'cornerSegs'), v => { pc.cornerSegs = Math.max(1, Math.round(v)); });
      const xs = pc.pts.map(q => Math.abs(q[0])), ys = pc.pts.map(q => Math.abs(q[1])), P = Math.max(...xs, ...ys, 0.01), st3 = +(P / 200).toPrecision(1);
      const face = ex ? st.face2d : 'front';
      html.push(`<h2>断面${ex ? '（押し出し）' : '（回転体：右半分を描く）'}</h2>
        ${ex ? `<div class="seg">${[['front', '正面'], ['side', '側面'], ['top', '上面']].map(([k, t]) => `<button data-face2d="${k}" class="${face === k ? 'on' : ''}">${t}${k !== 'front' && pc[k] ? ' ●' : ''}</button>`).join('')}</div>
        <div class="hint">${face === 'front' ? '正面から見た形を押し出す。「側面」「上面」も描くと、3 つの形が重なる所だけが残る' : face === 'side' ? `横から見た形（右が前、上が上）。${pc.side ? '' : '点を動かすと使い始める。'}点線はブロックの範囲` : `上から見た形（下が前）。${pc.top ? '' : '点を動かすと使い始める。'}点線はブロックの範囲`}</div>` : ''}
        <canvas id="peProfile"></canvas>
        <div class="hint">点をドラッグ ・ 辺を押して点を足す ・ 点をダブルクリックで消す ・ 何もない所をドラッグで動かす ・ ホイールで拡大縮小</div>
        ${ex ? `<div class="pebar"><label class="chk" style="flex:1" title="点を動かす・足す・消すと、図の真ん中の縦の線をはさんだ反対側の点も同じように変わる"><input type="checkbox" id="peProfSym" ${st.profSym ? 'checked' : ''}><span>左右対称に描く</span></label><button id="peProfMirror" title="右半分（縦の線より右）を左へ写して、左右対称の形にする">右半分を左へ写す</button></div><div class="hint" id="peSymNote"></div>` : ''}
        <div id="pePts"></div>
        <div class="hint">点の数値（単位：1 cm = 0.01。ブロックの位置・大きさと同じ）。番号は図の点の順。＋：次の点との間に点を足す ・ ↑↓：並べ替える ・ ×：消す${ex ? '' : '。半径は 0 以上（両端は回転軸へつながる）'}</div>
        <div class="pebar"><label class="chk" style="flex:1"><input type="checkbox" id="peSnap" ${st.snap ? 'checked' : ''}><span id="peSnapLabel">グリッドに合わせる</span></label>${ex && face !== 'front' && pc[face] ? '<button id="peFaceClear">この向きの形を消す</button>' : ''}<button id="peFit">全体を見る</button></div>
        <div class="pebar"><label class="chk" style="flex:1" title="入れると、点を動かした後も拡大・縮小した倍率と見ている位置のまま（正面・側面・上面とも）。切ると、枠の外に点がある時は全体が入る倍率へ戻る。全体に戻すには「全体を見る」"><input type="checkbox" id="peProfKeep" ${profKeep ? 'checked' : ''}><span>倍率と位置を保つ</span></label></div>`);
      if (ex) html.push('<h2>押し出し</h2>', slider('厚み', 'depth', 0.002, +(Math.max(P * 4, val(pc, 'depth') * 2)).toFixed(3), st3), slider('テーパー', 'taper', 0.2, 1.6, 0.01),
        '<h2>厚みの方向の面取り</h2>', slider('面取り幅', 'bevel', 0, +(P * 0.4).toFixed(4), st3), slider('段数', 'bevelSegs', 1, 8, 1));
      else html.push('<h2>回転体</h2>', slider('分割数', 'segments', 3, 64, 1), '<div class="hint">分割数 4・6・8 で角柱になる</div>');
      html.push('<h2>断面の角</h2>', slider('面取り幅', 'corner', 0, +(P * 0.6).toFixed(4), st3), slider('段数', 'cornerSegs', 1, 8, 1));
      if (ex) html.push('<h2>正面を斜めにする</h2>', slider('厚みの傾き', 'tiltY', +(-1.5 / P).toFixed(2), +(1.5 / P).toFixed(2), +(0.02 / P).toPrecision(1)), slider('中央の盛り上がり', 'ridge', 0, +(2 / P).toFixed(2), +(0.02 / P).toPrecision(1)));
      if (ex) {
        // 曲げの中心の幅：断面の大きさの 4 倍か、繰り返しで並ぶ長さの 2 倍（打った値がはみ出す時はそれも入れる）
        const aSt = val(pc, 'arrayStep'), aLen = Math.hypot(...aSt) * (Math.max(1, Math.round(val(pc, 'arrayCount'))) - 1), CR = +Math.max(P * 4, aLen * 2, Math.abs(val(pc, 'arcC')) * 1.2).toFixed(3);
        html.push('<h2>円状に曲げる</h2>', slider('曲げ', 'arc', 0, 1, 0.01), slider('曲げの中心', 'arcC', -CR, CR, st3),
          `<div class="sl"><label>曲げの分割数</label><input type="range" data-f="arcSegs" min="${ARC_SEGS[0]}" max="${ARC_SEGS[1]}" step="1" value="${val(pc, 'arcSegs') || arcAuto(pc)}"><input type="number" data-f="arcSegs" step="1" placeholder="自動" value="${val(pc, 'arcSegs') || ''}"></div>`,
          '<div class="hint" id="peArcNote"></div><div class="hint">曲げの分割数：曲がる向きを分ける数。少ないほど角ばって、三角形が減る。数を消すと自動</div>',
          '<div class="hint">正面から見て、円の弧に沿って曲げる（繰り返しの写しもまとめて 1 つの円に沿う：縦に並べたスリットは同じ中心の弧になる）。曲げ 0 でまっすぐ、1 で端と端がつながって円。円の中心は下の側（向きを変えるには上の「回転」で）で、いちばん下の線が長さを変えない。曲げの中心：円の中心を上下にずらす。＋で中心が上へ寄って弧がきつく、−でゆるくなる（上へは、形が裏返らない所まで）</div>');
      }
      html.push('<div class="pebar"><button id="peToHull" title="この形の外側を、角と面を動かせる形（凸）に変える。へこみは埋まり、断面の設定は使えなくなる">角と面を動かせる形に変える</button></div>');
    }
    // ミラー・繰り返し
    bind('mirror', () => !!pc.mirror, v => { pc.mirror = v; });
    bind('mirrorZ', () => !!pc.mirrorZ, v => { pc.mirrorZ = v; });   // 前後ミラー（パーツの z = 0 で返す。partgeo.js instances）[みらさん 2026-12-06 #色々なツールへの要望]
    bind('n', () => val(pc, 'arrayCount'), v => { pc.arrayCount = Math.max(1, Math.min(16, Math.round(v))); if (!pc.arrayStep) pc.arrayStep = [0, +(S * 1.2).toFixed(3), 0]; });
    [0, 1, 2].forEach(a => bind('a' + a, () => val(pc, 'arrayStep')[a], v => { pc.arrayStep = val(pc, 'arrayStep').slice(); pc.arrayStep[a] = v; }));
    html.push('<h2>ミラー・繰り返し</h2>', check('左右ミラー（パーツの真ん中 x = 0 で反転した写しも作る）', 'mirror'), check('前後ミラー（パーツの真ん中 z = 0 で前後に反転した写しも作る。左右ミラーと両方なら斜め向かいにも）', 'mirrorZ'), slider('個数', 'n', 1, 16, 1), row3('間隔', ['a0', 'a1', 'a2'], step));
    if (!sub && free) {
      // 自由な部品（機体エディタの形式）：付く骨・回転の中心・光る・当たり判定・全高
      // （「自動」で何になるか：大砲のブロックは付け根から先がまるごと砲なので、その部品を「自動」にしたブロックで決め直して見る。freeparts.js markTurret）
      const probe = k => { const q = { ...pc, [k]: 'auto' }; markTurret({ ...d, pieces: d.pieces.map(x => (x === pc ? q : x)) }); return q; };
      const tracked = isTrackedSet(d.pieces), autoB = BONE_CHOICES[groupOfPart(probe('bone'), tracked)], autoP = PIVOT_CHOICES[pivotOfPart(probe('pivot')) ?? 'none'];
      markTurret(d);
      // 大砲のブロック（大砲の骨に付く・回転の中心が大砲の付け根）：砲がどこを中心に回るかの案内（issue 1246、Wijick さん 2026-11-27
      // 「付け根と砲身の位置によっては、武器を選んだ時に砲身が前へ行ってしまう」）。砲は付け根の部品の形の真ん中を中心に回るので、
      // 付け根が砲身の後ろの端に無いと、砲を上げた時に砲身が付け根から離れて前へずれ、後ろの端が体へ沈む（xsengine.js の at.cannon）
      const turretHint = (/^cannon(_[lr])?$/.test(groupOfPart(pc, tracked)) || pivotOfPart(pc) === 'cannon')   // （砲身1・砲身2 の骨も、issue 1743）
        ? '<div class="hint">大砲：砲は「回転の中心：大砲（付け根）」の部品の形の真ん中（2 つ以上ならその平均）を中心に上下に回る（無ければ砲身の後ろの端）。付け根は砲身の後ろの端に、砲身の真ん中と同じ高さか少し下に置く。砲身の真ん中の下・前の端・上に置くと、砲を選んだ時や迫撃で砲身が付け根から離れて前へずれたり、後ろの端が体へ沈んだりする。右の「動かして確かめる」の「片膝（迫撃）」（キャタピラの機体は「迫撃」）で見られる</div>'
        : '';
      bind('glow', () => !!isGlowPart(pc), v => { pc.glow = v; });
      bind('noHit', () => !!pc.noHit, v => { pc.noHit = v; });
      bind('noHeight', () => !!pc.noHeight, v => { pc.noHeight = v; });
      bind('blockout', () => !!pc.blockout, v => { pc.blockout = v; });
      bind('purge', () => !!pc.purge, v => { if (v) pc.purge = true; else delete pc.purge; });
      bind('sysPurge', () => !!pc.sysPurge, v => { if (v) pc.sysPurge = true; else delete pc.sysPurge; });
      // 質感（機体エディタの部品だけ。カタログ型のパーツは色の役で決まる）
      bind('metal', () => pc.metal ?? 0.55, v => { pc.metal = Math.max(0, Math.min(1, v)); });
      bind('rough', () => pc.rough ?? 0.38, v => { pc.rough = Math.max(0.02, Math.min(1, v)); });
      html.push('<h2>質感</h2>', slider('金属感', 'metal', 0, 1, 0.01), slider('粗さ', 'rough', 0.02, 1, 0.01));
      html.push('<h2>ゲーム用</h2>',
        `<div class="row"><label>付く骨</label><select id="peBone">${Object.entries(BONE_CHOICES).map(([k, v]) => `<option value="${k}" ${(pc.bone ?? 'auto') === k ? 'selected' : ''}>${v}${k === 'auto' ? ' → ' + autoB : ''}</option>`).join('')}</select></div>`,
        `<div class="row"><label>回転の中心</label><select id="pePivot">${Object.entries(PIVOT_CHOICES).map(([k, v]) => `<option value="${k}" ${(pc.pivot ?? 'auto') === k ? 'selected' : ''}>${v}${k === 'auto' ? ' → ' + autoP : ''}</option>`).join('')}</select></div>`,
        check('発光する（目・センサーなど）', 'glow'), check('当たり判定なし（関節チェックでめり込みを見ない）', 'noHit'), check('全高に数えない（頭より高い翼・背中の装備）', 'noHeight'), check('あたり（下書き。書き出さない）', 'blockout'), purgeRow(check), sysPurgeRow(check), mouthRow(pc),
        '<div class="hint">左右のある骨（腕・脚など）は、形の真ん中が機体のどちら側にあるかで左右が決まる</div>', turretHint);
    } else if (!sub) {
      bind('noHit', () => !!pc.noHit, v => { if (v) pc.noHit = true; else delete pc.noHit; });
      bind('purge', () => !!pc.purge, v => { if (v) pc.purge = true; else delete pc.purge; });
      bind('sysPurge', () => !!pc.sysPurge, v => { if (v) pc.sysPurge = true; else delete pc.sysPurge; });
      // 付く骨（WonD さん 2026-12-06 #色々なツールへの要望「スカートでは「既定の骨」と「スカート（蝶番）」の二種を、すねでは「すね」と「ひざの節」を
      // 選択できるように」）：部位の決まりで骨が決まるパーツのうち、スカートとすねは、ブロックごとに付く骨を選べる。
      // ・スカート（前・後ろ・横）：既定の骨（蝶番なし、パーツの骨＝腰に固定。受けなど）か、スカート（蝶番：板と一緒に脚に押されて開く。issue 1487）。
      //   蝶番は、このパーツの板の物（無ければ（横スカート・板の無いパーツ）このブロックの上の縁の、体の側：前なら前へ、後ろなら後ろへ開く）。
      //   軸（スカートの回転の中心）は腰に固定なので出さない
      // ・すね：すね（足と一緒に動く）か、ひざの節（2 重関節の節。上の軸で曲がる）
      // ・後ろ腰（お尻の板・真ん中の板など）もスカートと同じに選べる（WonD さん 2026-12-06 #色々なツールへの要望「スカートと同様に後ろスカートについても
      //   対応をお願いしたい」：部位「後ろスカート」は選べていて、名前に「スカート」の無い「後ろ腰」が選べなかった）
      const skirtCat = /スカート|後ろ腰/.test(d.cat ?? '') || !!hingeOf(d, pc) || !!pc.hinge;
      // 軸のブロック（回転の中心：スカート）にも出し、3 つ目の「軸」を選んだ形で見せる（WonD さん 2026-12-06 #色々なツールへの要望「後ろスカートで付く骨が
      // 選べません」：軸のブロックでは選びが出なかった。前の版で軸を選んで足したブロックも軸の扱い（回転の中心：スカート）のまま残る。issue 1487）
      const isAxis = pivotOfPart(pc) === 'skirt';
      const hr = !skirtCat && !isAxis ? null : hingeOf(d, pc) ?? (pc.hinge ? pc : { hinge: ownHinge(pc), bone: 'skirt' });
      const kneeCat = d.cat === 'すね';
      // 蝶番の軸の位置（WonD さん 2026-12-06「スカートの骨の軸の位置も調整できると大変助かります」）：蝶番で動くブロックと軸のブロックに出す。
      // 変えると、このパーツの同じ蝶番のブロックすべての蝶番と、その蝶番の上の軸のブロック（回転の中心：スカート。ゲームはその形の真ん中で回す：
      // xsengine.js jointPositions）を一緒に動かす。軸のブロックの無いパーツ（横スカート・後ろ腰）は、この画面の蝶番だけが動く
      hingeRef = pc.hinge ?? (pivotOfPart(pc) === 'skirt' ? hingeOf(d)?.hinge ?? null : null);
      const axisN = hingeRef ? axisBlocks(d, hingeRef).length : 0;
      html.push('<h2>ゲーム用</h2>',
        ...(hingeRef ? [`<div class="row"><label>蝶番の軸</label>高さ y <input type="number" id="peHingeY" step="0.005" value="${fmt(hingeRef.y)}"> 前後 z <input type="number" id="peHingeZ" step="0.005" value="${fmt(hingeRef.z)}"></div>`,
          `<div class="hint">${axisN ? `板と、軸のブロック（${axisN} 個）が一緒に動く。ゲームでは軸のブロックの形の真ん中を中心に回る`
            : 'このパーツには軸のブロック（回転の中心：スカート）が無いので、動くのはこの画面の蝶番だけ。ゲームでは、同じ側の前・後ろスカートの軸のブロックの真ん中（無ければ板の上の縁）を中心に回る'}。数値はパーツの座標（y 上、z 前）</div>`] : []),
        ...(hr ? [`<div class="row"><label>付く骨</label><select id="peSkirtBone" title="外すと腰に固定（受けなど）">${[['', '既定の骨（腰に固定）'], ['skirt', 'スカート（蝶番：板と一緒に動く）'], ...(isAxis ? [['axis', '軸（スカートの回転の中心。腰に固定）']] : [])].map(([k, v]) => `<option value="${k}" ${(isAxis ? 'axis' : pc.hinge ? 'skirt' : '') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`,
          ...(isAxis ? ['<div class="hint">このブロックは軸（スカートの回転の中心）：ゲームはこの形の真ん中を中心にスカートを回す。軸でないブロック（軸を選んで足した物など）は、「既定の骨」か「スカート（蝶番）」に</div>'] : [])] : []),
        ...(kneeCat ? [`<div class="row"><label>付く骨</label><select id="peKneeBone">${[['shin', 'すね（足と一緒に動く）'], ['knee', 'ひざの節（2 重関節。上の軸で曲がる）']].map(([k, v]) => `<option value="${k}" ${((pc.bone ?? 'shin') === 'knee' ? 'knee' : 'shin') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`] : []),
        check('当たり判定なし（関節チェックでめり込みを見ない。動力パイプ・光）', 'noHit'), purgeRow(check), sysPurgeRow(check), mouthRow(pc),
        `<div class="hint">付く骨：${pc.bone ?? '（部位の既定）'}${pc.hinge ? '・蝶番あり' : ''}。光らせるには、色の役を「発光」に</div>`);
      if (hr) skirtRef = hr;
    }
    // 関節で曲げる（issue 1384、オランゲさん 2026-12-02 #色々なツールへの要望「関節部のウェイトを微調整できればより自然に曲げられる」）：
    // 蛇腹のほかのブロックも、付く骨とその隣の骨（上腕と前腕、太ももとすね、すねと足、胴と腰、胴と頭）に頂点の重みを分ける。分け方は関節からの距離で、
    // 幅の間をなめらかに移す（書き出し：xsengine.js bendOfPiece。ゲームはその重みのまま骨で曲げる）
    if (!sub && kind !== 'bellows') {
      const BJ = { '': 'なし（付く骨 1 本の硬い部品）', arm: '上腕（ひじ）', fore: '前腕（ひじ）', leg: '太もも（ひざ）', shin: 'すね（ひざ・足首）', foot: '足（足首）', torso: '胴（腹・首）', hips: '腰（腹）', head: '頭（首）' };
      bind('bendW', () => pc.bendJoint?.w ?? 0.12, v => { if (pc.bendJoint && Number.isFinite(v) && v > 0) pc.bendJoint = { ...pc.bendJoint, w: v }; });
      html.push('<h2>関節で曲げる</h2>',
        `<div class="row"><label>隣の骨</label><select id="peBendTo">${Object.entries(BJ).map(([k, v]) => `<option value="${k}" ${(pc.bendJoint?.to ?? '') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`,
        ...(pc.bendJoint ? [slider('幅（重みを移す長さ）', 'bendW', 0.01, 0.6, 0.005)] : []),
        '<div class="hint">関節をまたぐブロック（切れ目の無い腕・脚など）を、付く骨と隣の骨の間の関節で曲げる。関節を中心に、幅の間で頂点の重みを付く骨から隣の骨へなめらかに移す（真ん中で半分ずつ）。幅は機体の長さ（全高はおよそ 3）。隣の骨は、付く骨の隣（上腕と前腕、太ももとすね、すねと足、胴と腰（腹の関節：胴の下の端）、胴と頭（首の関節：頭の下の端））の時だけ効く。書き出しとゲームで曲がる（この画面の「動かして確かめる」は曲げない）</div>');
    }
    // 形態（変形の見た目、v2-forms.js）：形態 2 からの、このブロックの見た目
    if (!sub) html.push(jointHtml(pc), formsHtml(pc, 1));
    E.right.innerHTML = html.join('');

    // ---- つなぐ ----
    $('#peBlockName').oninput = e => { if (e.target.value) pc.name = uniqueName(e.target.value, pc); };
    $('#peBlockName').onchange = () => { commit(); renderLeft(); };
    if ($('#peUnfuse')) $('#peUnfuse').onclick = () => unfuse(pc);
    if ($('#peGrpAll')) $('#peGrpAll').onclick = () => chooseBlock(st.sel, false);
    if ($('#peGrpOut')) $('#peGrpOut').onclick = () => ungroup([st.sel], `「${pc.name}」をグループから外しました`);
    for (const el of E.right.querySelectorAll('[data-op]')) el.onclick = () => { if ((el.dataset.op === 'sub') === sub) return; if (el.dataset.op === 'sub') { if (d.pieces.filter(p => !isSub(p)).length <= 1) { ctx.note('足すブロックが 1 個も残らなくなります', true); return; } setOp(pc, true); } else setOp(pc, false); changed(true); };   // （「引く」に替えると組を外す：issue 1976）
    if ($('#peColor')) { $('#peColor').oninput = e => { pc.color = e.target.value; ctx.repaint(); dimOthers(); }; $('#peColor').onchange = () => { commit(); renderLeft(); }; $('#peTeam').onchange = e => { pc.team = e.target.checked; commit(); }; }
    if ($('#peFreeRole')) $('#peFreeRole').onchange = e => { setFreeRole(pc, e.target.value); ctx.rebuild(); dimOthers(); commit(); renderLeft(); renderRight(); };
    if ($('#peBone')) { $('#peBone').onchange = e => { pc.bone = e.target.value; changed(true); }; $('#pePivot').onchange = e => { pc.pivot = e.target.value; changed(true); }; }
    if ($('#peSkirtBone')) $('#peSkirtBone').onchange = e => {
      const hr = skirtRef;
      if (e.target.value === 'axis') return;
      // 軸から外す：回転の中心を消す（名前で軸になるブロック「スカートの蝶番」は「なし」に）
      if (pivotOfPart(pc) === 'skirt') { delete pc.pivot; if (pivotOfPart(pc) === 'skirt') pc.pivot = 'none'; }
      if (e.target.value && hr) { pc.hinge = structuredClone(hr.hinge); if (hr.bone !== undefined) pc.bone = structuredClone(hr.bone); }
      else { delete pc.hinge; if (pc.bone === 'skirt') delete pc.bone; }
      ctx.rebuild(); commit(); renderRight();
    };
    for (const id of ['#peHingeY', '#peHingeZ']) if ($(id)) $(id).onchange = () => {
      const y = parseFloat($('#peHingeY').value), z = parseFloat($('#peHingeZ').value);
      if (!hingeRef || !Number.isFinite(y) || !Number.isFinite(z)) return;
      moveHinge(d, hingeRef, y, z); ctx.rebuild(); commit(); refresh();
    };
    if ($('#peKneeBone')) $('#peKneeBone').onchange = e => { pc.bone = e.target.value; ctx.rebuild(); commit(); renderRight(); };
    if ($('#peMouth')) { $('#peMouth').onchange = e => { if (e.target.value) pc.mouth = e.target.value; else delete pc.mouth; if (!pc.mouth || pc.mouth === 'anchor') delete pc.mouthN; commit(); renderRight(); };
      if ($('#peMouthN')) $('#peMouthN').onchange = e => { const n = Math.round(+e.target.value); if (e.target.value !== '' && n >= 1) pc.mouthN = Math.min(99, n); else delete pc.mouthN; e.target.value = pc.mouthN ?? ''; commit(); };
      $('#peFire').onclick = () => ctx.testFire(pc); }
    if ($('#peBake')) $('#peBake').onclick = bakeTf;
    if (!sub) { wireForms([pc], pc); wireJoint(pc); }
    if ($('#peBlend')) $('#peBlend').onchange = e => { if (e.target.value) pc.blendTo = e.target.value; else delete pc.blendTo; commit(); };
    if ($('#peBendTo')) $('#peBendTo').onchange = e => { if (e.target.value) pc.bendJoint = { w: pc.bendJoint?.w ?? 0.12, to: e.target.value }; else delete pc.bendJoint; commit(); renderRight(); };
    // （役の決め方は applyRole：武器の飾りの役・issue #949 の扱いもそこ）
    if ($('#peRole')) $('#peRole').onchange = e => {
      applyRole(pc, e.target.value, d);
      ctx.repaint(); dimOthers(); commit(); renderLeft();
    };
    if ($('#peSameRole')) $('#peSameRole').onclick = e => selectSameRole(pc, e.ctrlKey || e.shiftKey || e.metaKey);
    // 曲げの分割数の下の行：自動の数と、いまの三角形の数。自動の間は、つまみを自動の数の所に置く
    const arcNote = () => {
      const el = $('#peArcNote'); if (!el) return;
      const on = val(pc, 'arc') > 1e-4, auto = arcAuto(pc);
      if (!val(pc, 'arcSegs')) E.right.querySelector('input[type=range][data-f="arcSegs"]').value = auto;
      el.textContent = on ? `自動なら ${auto}。このブロックの三角形 ${(geoOf(st.def, pc).attributes.position.count / 3).toLocaleString()} 個` : '曲げが 0 の間は使わない';
    };
    arcNote();
    for (const el of E.right.querySelectorAll('[data-f]')) {
      el.oninput = () => { let v = parseFloat(el.value); if (!Number.isFinite(v)) { if (el.value !== '' || binds[el.dataset.f].blank === undefined) return; v = binds[el.dataset.f].blank; } binds[el.dataset.f].set(v); for (const o of E.right.querySelectorAll(`[data-f="${el.dataset.f}"]`)) if (o !== el) o.value = el.type === 'range' ? fmt(v) : v; live(); prof?.draw(); arcNote(); };
      el.onchange = () => { if (st.keepCorner) { reselectCorner(st.keepCorner); st.keepCorner = null; } commit(); refresh(false); };
    }
    for (const el of E.right.querySelectorAll('[data-c]')) el.onchange = () => { binds[el.dataset.c].set(el.checked); if (['glow', 'blockout'].includes(el.dataset.c)) ctx.rebuild(); else { ctx.regeo(st.def); refresh(false); } commit(); };
    for (const el of E.right.querySelectorAll('[data-mode]')) el.onclick = () => setEditMode(el.dataset.mode);
    if ($('#peCornerDel')) $('#peCornerDel').onclick = removeCorner;
    if ($('#peEdgeJoin')) $('#peEdgeJoin').onclick = joinEdge;
    if ($('#peEdgeMid')) $('#peEdgeMid').onclick = edgeMid;
    if ($('#peFaceCorner')) $('#peFaceCorner').onclick = addCornerOnFace;
    if ($('#peFaceDel')) $('#peFaceDel').onclick = removeFace;
    if ($('#peSmooth')) $('#peSmooth').onclick = () => setSmooth($('#peSmooth').dataset.on === '1');
    if ($('#peSmoothOff')) $('#peSmoothOff').onclick = () => { delete pc.smoothF; delete pc.smoothE; delete pc.smooth; delete pc.smoothCut; changed(false); };
    if ($('#peToHull')) $('#peToHull').onclick = toHull;
    for (const el of E.right.querySelectorAll('[data-sechard]')) el.onchange = () => { const sec = pc.secs[+el.dataset.sechard]; if (el.checked) sec.hard = true; else delete sec.hard; changed(false); };
    for (const el of E.right.querySelectorAll('[data-secadd]')) el.onclick = () => {
      const order = pc.secs.slice().sort((a, b) => a.y - b.y), a = pc.secs[+el.dataset.secadd], b = order[order.indexOf(a) + 1], full = s => loftSecs({ secs: [s] })[0];
      const A = full(a), B = b ? full(b) : { ...A, y: A.y + Math.max(0.02, A.y - (order[order.length - 2] ? full(order[order.length - 2]).y : A.y - 0.1)) };
      pc.secs.splice(+el.dataset.secadd + 1, 0, Object.fromEntries(['y', 'w', 'f', 'b', 'n', 'x', 'z'].map(k => [k, r5((A[k] + B[k]) / 2)])));
      changed(false);
    };
    for (const el of E.right.querySelectorAll('[data-secdel]')) el.onclick = () => { if (pc.secs.length > 2) { pc.secs.splice(+el.dataset.secdel, 1); changed(false); } };
    for (const el of E.right.querySelectorAll('[data-face2d]')) el.onclick = () => { st.face2d = el.dataset.face2d; renderRight(); };
    if ($('#peProfile')) setupProfile(pc, kind);
  }
  /** 断面を描く画面をつなぐ */
  function setupProfile(pc, kind) {
    const ex = kind === 'extrude', face = ex ? st.face2d : 'front', key = face === 'front' ? 'pts' : face;
    // ブロックの範囲（その向きから見た）：正面の断面と厚みから
    const faceBox = () => { const xs = pc.pts.map(q => q[0]), ys = pc.pts.map(q => q[1]), h = val(pc, 'depth') / 2, t = Math.max(val(pc, 'taper'), 1); return face === 'side' ? [-h, h, Math.min(...ys) * t, Math.max(...ys) * t] : [Math.min(...xs) * t, Math.max(...xs) * t, -h, h]; };
    let draft = null;
    if (face !== 'front' && !pc[key]) { const [x0, x1, y0, y1] = faceBox(), m = 0.02 * Math.max(x1 - x0, y1 - y0, 0.01); draft = [[x0 - m, y0 - m], [x1 + m, y0 - m], [x1 + m, y1 + m], [x0 - m, y1 + m]].map(q => q.map(r4)); }
    const pts = () => pc[key] ?? draft;
    let created = false;
    profAt = `${pc.name}|${face}`;
    prof = profileEditor($('#peProfile'), {
      keep: () => profKeep, view: profKeep ? profViews.get(profAt) : null,
      pts, closed: ex, flipY: face === 'top', sym: () => st.profSym, sub: isSub(pc), dim: !!draft && !pc[key], snap: () => st.snap,
      outline: () => (ex ? roundCorners(pts(), val(pc, 'corner'), val(pc, 'cornerSegs'), true) : latheLoop(pc)),
      box: face === 'front' ? null : faceBox,
      marks: face === 'side' ? [['前 →', 'tr'], ['← 後', 'tl']] : face === 'top' ? [['↓ 前', 'bl'], ['↑ 後', 'tl']] : [],
      onChange: () => { use(); live(); syncPts(); symNote(); },
      onCommit: () => { commit(); if (created) renderRight(); },
      onGrid: (snap, major) => { const el = $('#peSnapLabel'); if (el) el.textContent = `グリッドに合わせる（${snap}）・太線の間隔 ${major}`; },
      onSelect: i => { for (const r of box.querySelectorAll('[data-pi]')) r.classList.toggle('on', +r.dataset.pi === i); box.querySelector(`[data-pi="${i}"]`)?.scrollIntoView({ block: 'nearest' }); },
    });
    // ---- 点の数値の欄（issue 1011）：1 行に 1 点。打っている間は形だけ作り直し、打ち終えたら元に戻すの 1 区切り ----
    function use() { if (!pc[key] && draft) { pc[key] = draft; created = true; } }
    const box = $('#pePts'), minPts = ex ? 3 : 1;
    const P = Math.max(...pts().flat().map(Math.abs), 0.01), pstep = P > 0.5 ? 0.01 : 0.001;
    const axes = !ex ? ['半径', '高さ'] : face === 'side' ? ['x 前後', 'y 上下'] : face === 'top' ? ['x 左右', 'y 前後'] : ['x 左右', 'y 上下'];
    const v5 = v => String(r5(v));
    function renderPts() {
      const sel = prof.selected(), b = (k, i, t, title) => `<button data-${k}="${i}" title="${title}">${t}</button>`;
      box.innerHTML = `<div class="ptrow head"><span>#</span><span>${axes[0]}</span><span>${axes[1]}</span></div>` + pts().map((q, i) => `<div class="ptrow${i === sel ? ' on' : ''}" data-pi="${i}"><span>${i + 1}</span>`
        + `<input type="number" step="${pstep}" data-pa="0" value="${v5(q[0])}"${ex ? '' : ' min="0"'}><input type="number" step="${pstep}" data-pa="1" value="${v5(q[1])}">`
        + b('padd', i, '＋', 'この点の後ろに点を足す（次の点との真ん中）') + b('pup', i, '↑', '1 つ前と入れ替える') + b('pdown', i, '↓', '1 つ後と入れ替える') + b('pdel', i, '×', 'この点を消す') + '</div>').join('');
    }
    // 図で点を動かした・足した・消した：行の数が変われば作り直し、同じなら打っている欄のほかの値だけ書き換える
    function syncPts() {
      const rows = box.querySelectorAll('[data-pi]');
      if (rows.length !== pts().length) { renderPts(); return; }
      rows.forEach((r, i) => r.querySelectorAll('[data-pa]').forEach(el => { if (el !== document.activeElement) el.value = v5(pts()[i][+el.dataset.pa]); }));
    }
    const rowOf = el => +el.closest('[data-pi]').dataset.pi;
    const setPt = el => {
      const v = parseFloat(el.value); if (!Number.isFinite(v)) return false;
      use();
      const i = rowOf(el), a = +el.dataset.pa, q = pts()[i].slice(), mate = symOn2d() ? symTwin(pts(), i) : -1;
      q[a] = r5(a === 0 && !ex ? Math.max(0, v) : v);
      if (mate === i) q[0] = 0;   // （左右対称：縦の線の上の点は線の上のまま）
      pts()[i] = q;
      if (mate >= 0 && mate !== i) pts()[mate] = [r5(-q[0]), q[1]];
      if (mate >= 0) syncPts();
      return true;
    };
    box.oninput = e => { if (e.target.dataset.pa !== undefined && setPt(e.target)) { live(); prof.draw(); } };
    box.onchange = e => {
      if (e.target.dataset.pa === undefined) return;
      setPt(e.target); e.target.value = v5(pts()[rowOf(e.target)][+e.target.dataset.pa]);
      live(); prof.draw(); commit(); if (created) renderRight();
    };
    box.addEventListener('focusin', e => { const r = e.target.closest('[data-pi]'); if (!r) return; prof.select(+r.dataset.pi); for (const o of box.querySelectorAll('[data-pi]')) o.classList.toggle('on', o === r); });   // （onfocusin のプロパティは Chrome に無い）
    box.onclick = e => {
      const el = e.target.closest('button'); if (!el) return;
      const i = rowOf(el), list = () => pts();
      let to = i;
      if (el.dataset.padd !== undefined) {
        const a = list()[i], n = list().length, b = ex ? list()[(i + 1) % n] : list()[i + 1] ?? [0, a[1]];
        use(); const p = [r5((a[0] + b[0]) / 2), r5((a[1] + b[1]) / 2)];
        to = ex ? symInsert(list(), i, p, st.profSym) : (list().splice(i + 1, 0, p), i + 1);
      } else if (el.dataset.pup !== undefined || el.dataset.pdown !== undefined) {
        const j = el.dataset.pup !== undefined ? i - 1 : i + 1;
        if (j < 0 || j >= list().length) return;
        use(); const L = list(); [L[i], L[j]] = [L[j], L[i]]; to = j;
      } else if (el.dataset.pdel !== undefined) {
        if (list().length <= minPts) { ctx.note(`${ex ? '押し出しの断面は 3 点' : '回転体の断面は 1 点'}より少なくできません`, true); return; }
        use(); if (!symRemove(list(), i, minPts, ex && st.profSym)) { ctx.note('左右の 2 点を消すと 3 点より少なくなるので消せません', true); return; }
        to = Math.min(i, list().length - 1);
      } else return;
      prof.select(to); live(); prof.draw(); commit();
      if (created) renderRight(); else renderPts();
    };
    renderPts();
    // ---- 左右対称に描く（issue 1310）：図・数値の欄の ＋・×・打った値で、反対側の点も一緒に変わる。右半分を左へ写して形をそろえる ----
    function symOn2d() { return ex && st.profSym && symOk(pts()); }
    function symNote() {
      const el = $('#peSymNote'); if (!el) return;
      el.textContent = !st.profSym ? '' : symOk(pts()) ? '左右対称：反対側の点も一緒に動く（水色の線が真ん中、だいだいが選んだ点の相手）' : 'この形は左右対称でないので、点は 1 つずつ動く。「右半分を左へ写す」でそろえる';
    }
    symNote();
    if ($('#peProfSym')) $('#peProfSym').onchange = e => { st.profSym = e.target.checked; symNote(); prof.draw(); };
    if ($('#peProfMirror')) $('#peProfMirror').onclick = () => {
      const m = mirrorRight(pts());
      if (!m) { ctx.note('右半分を写せません：形が真ん中の縦の線を 2 か所でまたぐようにしてください', true); return; }
      use(); pts().splice(0, pts().length, ...m);
      prof.select(-1); live(); prof.draw(); commit(); symNote();
      if (created) renderRight(); else renderPts();
    };
    $('#peSnap').onchange = e => { st.snap = e.target.checked; };
    $('#peFit').onclick = () => prof.fit();
    $('#peProfKeep').onchange = e => { profKeep = keepShow('profKeep', e.target.checked); if (!profKeep) profViews.clear(); };
    if ($('#peFaceClear')) $('#peFaceClear').onclick = () => { pc[key] = null; changed(false); };
  }

  /** 形か並びが変わった。structure：ブロックの並び・足す引くが変わった（置いたパーツを作り直す） */
  function changed(structure) {
    if (structure || st.def.free) ctx.rebuild(); else { ctx.regeo(st.def); refresh(); }
    commit();
  }
  function uniqueName(name, skip = null) {
    const used = new Set(st.def.pieces.filter(p => p !== skip).map(p => p.name));
    if (!used.has(name)) return name;
    for (let k = 2; ; k++) if (!used.has(`${name} ${k}`)) return `${name} ${k}`;
  }
  function selectBlock(i) { st.sel = i; clearSel(); refresh(); flashBlock(); }
  // ---- 選んだブロックを光らせて知らせる（機体の画面と同じ）：3D のそのブロックと、左の一覧の行が 2 回点滅する。引くブロックは赤い影が光る
  const flashMat = new THREE.MeshBasicMaterial({ color: 0x6fb3ff, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
  let fl = null;
  function endFlash() { if (!fl) return; for (const m of fl.meshes) m.parent?.remove(m); fl = null; }
  function flashBlock() {
    endFlash();
    const pc = block(), ins = instance(); if (!pc || !ins?.group) return;
    const src = [];
    for (const t of [ins.group, ...ins.group.userData.extra.values()]) t.traverse(o => { if (o.isMesh && o.userData.pc === pc) src.push(o); });
    const ghost = st.ghosts.get(pc)?.[0]; if (ghost) src.push(ghost);
    fl = { t0: performance.now(), meshes: src.map(o => { const m = new THREE.Mesh(o.geometry, flashMat); m.renderOrder = 8; m.raycast = () => {}; o.add(m); return m; }) };
    E.left.querySelector(`.pelist [data-i="${st.sel}"]`)?.classList.add('flash');
  }
  // 軸の印と親子の線（issue 1360 の 1・3、ポッチャさん 2026-11-29「パーツエディタのジョイントに軸の表示が無く、調整しづらい」「どれが親でどれが子か分かりにくい」）：
  // 付け根かつながるブロックを選んでいる間、機体の画面と同じ橙の軸の線と軸の点を、付け根のブロックの今の形態の置き方に付けて出す。
  // 軸の点から、つながるブロックの真ん中へ緑、付け根が親のジョイントにつながっていれば その軸の点へ青の線。holder の中なので座標はパーツの座標
  const jMark = makeAxisMark(), jLinks = makeJointLinks();
  /** ブロック p の今の形態の置き方（パーツの座標の行列）：画面のメッシュ（写しの 0 番）の置き方 × 形態 1 の置き方の逆（v2-forms.js keepBase の fb） */
  function placeNow(p) {
    const ins = instance(); let m = null;
    if (ins?.group) for (const t of [ins.group, ...ins.group.userData.extra.values()]) t.traverse(o => { if (!m && o.isMesh && o.userData.pc === p && !(o.userData.inst > 0)) m = o; });
    if (!m?.userData.fb || !m.userData.formed) return new THREE.Matrix4();
    // （画面で見た回し方で置いたメッシュ（v2-forms.js showForms の formSeen）は行列をじかに持つ：位置・向き・拡大から作り直さない）
    const fb = m.userData.fb; if (m.matrixAutoUpdate) m.updateMatrix();
    return m.matrix.clone().multiply(new THREE.Matrix4().compose(fb.p, fb.q, fb.s).invert());
  }
  /** 付け根 rt のジョイント j の軸の点（パーツの座標、今の形態） */
  const jPoint = (rt, j) => centerOf(rt).add(new THREE.Vector3(...(isSlide(j) ? [0, 0, 0] : j.at ?? [0, 0, 0]))).applyMatrix4(placeNow(rt));
  function jointMarkTick() {
    const pc = block(), ps = st?.def.pieces ?? [], rt = pc && st.mode === 'block' ? jointRoot(ps, pc) : null, j = rt ? shownJ(pc, rt) : null;
    jMark.visible = !!j && !!holder.parent;
    if (!jMark.visible) { jLinks.visible = false; return; }
    if (jMark.parent !== holder) holder.add(jMark, jLinks);   // （枠・つまみを作り直す時に holder を空にする：clearHelpers）
    const T = placeNow(rt), at = jPoint(rt, j), q = new THREE.Quaternion().setFromRotationMatrix(T);
    const AXQ = { x: new THREE.Quaternion(), y: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)), z: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -Math.PI / 2, 0)) };
    const sz = boxOf(rt).getSize(new THREE.Vector3()), L = Math.max(0.05, Math.max(sz.x, sz.y, sz.z) * 0.9) / 0.25, k = 1 / worldScale();
    // （軸の線は付け根のブロックの大きさほど、点は画面で同じほどの大きさ：拡大は holder の分を外す）
    jMark.matrix.compose(at, q.multiply(AXQ[j.axis] ?? AXQ.x), new THREE.Vector3(L, 1, 1));
    jMark.matrixWorldNeedsUpdate = true;
    const dot = jMark.getObjectByName('dot'); dot.visible = !isSlide(j); dot.scale.set(k / L, k, k);
    const up = jointById(ps, rt.jt);
    jLinks.userData.set(at, jointKids(ps, rt, j).map(p => centerOf(p).applyMatrix4(placeNow(p))), up ? jPoint(up.it, up.j) : null);
  }
  function tick(now = performance.now()) {
    sizeHandles();
    if (st) { jointMarkTick(); outlineTick(); } else jMark.visible = jLinks.visible = false;
    if (!fl) return;
    const t = (now - fl.t0) / 900;
    if (t >= 1) endFlash(); else flashMat.opacity = 0.55 * Math.abs(Math.sin(t * Math.PI * 2));
  }

  // ---- ブロックを足す・複製・消す・並べ替え ----
  /** 板の無いスカートのパーツ（横スカートなど）のブロックを蝶番で動かす時の蝶番：ブロックの上の縁の、体の側（機体エディタの形式のスカートと同じ：
   *  xsengine.js jointPositions）。前（z ≥ 0）なら前へ、後ろなら後ろへ開く */
  function ownHinge(pc) {
    const b = boxOf(pc), c = b.getCenter(new THREE.Vector3()), front = c.z >= 0;
    return { y: +b.max.y.toFixed(4), z: +(front ? b.min.z : b.max.z).toFixed(4), dir: front ? 1 : -1 };
  }
  /** 蝶番 h の上の軸のブロック（回転の中心：スカート。形の真ん中が蝶番から 3 cm 以内） */
  function axisBlocks(def, h) {
    return def.pieces.filter(p => !isSub(p) && pivotOfPart(p) === 'skirt' && (c => Math.abs(c.y - h.y) < 0.03 && Math.abs(c.z - h.z) < 0.03)(boxOf(p).getCenter(new THREE.Vector3())));
  }
  /** 蝶番 h を (y, z) へ：同じ蝶番のブロックすべての蝶番と、その上の軸のブロックを一緒に動かす */
  function moveHinge(def, h, y, z) {
    const key = JSON.stringify(h), dy = y - h.y, dz = z - h.z, axes = axisBlocks(def, h);
    for (const p of def.pieces) if (p.hinge && JSON.stringify(p.hinge) === key) p.hinge = { ...p.hinge, y: r4(y), z: r4(z) };
    for (const a of axes) { const q = posOf(a); a.pos = [q[0], r5(q[1] + dy), r5(q[2] + dz)]; }
  }
  /** スカートのパーツの、蝶番で動くブロック（板）のうち最初の物（but：除くブロック）。無ければ null（issue 1487） */
  function hingeOf(def, but = null) {
    return def?.pieces?.find(p => p !== but && p.hinge && !isSub(p)) ?? null;
  }
  /** 足すブロックが引き継ぐもの：付く骨・蝶番・回転の中心（選んでいるブロックか、最初のブロックから）。
   *  スカートの、腰に固定の受け・軸（蝶番の無いブロック、軸はスカートの回転の中心）を選んで足した時は、足したブロックが板と一緒に
   *  動くように、板の付く骨・蝶番を引き継ぎ、回転の中心は引き継がない（軸を 2 つにしない）。issue 1487（Wijick さん「前スカートの
   *  パーツにブロックを追加した際、追加したブロックに前スカートの判定がなく」、WonD さん「軸の部品を選んだ状態でブロックを足すと、
   *  足したブロックは軸の部品の扱いになる」）。機体エディタの形式（蝶番が無く、付く骨「スカート」で動く）は、軸を選んでいれば付く骨をスカートに */
  function carry(ref, def = st?.def) {
    const out = {};
    for (const k of ['bone', 'pivot', 'hinge', 'metal', 'rough']) if (ref?.[k] !== undefined) out[k] = structuredClone(ref[k]);
    const skirtAxis = !!ref && pivotOfPart(ref) === 'skirt';
    const h = ref && !ref.hinge ? hingeOf(def) : null;
    if (h) {
      out.hinge = structuredClone(h.hinge);
      if (h.bone !== undefined) out.bone = structuredClone(h.bone); else delete out.bone;
      if (skirtAxis) delete out.pivot;
    } else if (skirtAxis && def?.free) { out.bone = 'skirt'; delete out.pivot; }
    return out;
  }
  /** 足す場所の目安：選んでいるブロック（無ければパーツぜんたい）の範囲 */
  function refBox() {
    const pc = block();
    if (pc) return boxOf(pc);
    const b = new THREE.Box3();
    for (const p of st.def.pieces) if (!isSub(p)) b.union(boxOf(p));
    return b;
  }
  function pushBlock(pc) {
    st.def.pieces.push(pc); st.sel = st.def.pieces.length - 1; st.mode = 'block'; clearSel(); gizmo.setMode('translate');
    changed(true); flashBlock();
  }
  /** 面で囲った形を足す：選んだブロックの上に、半分ほどの大きさで。cut：引くブロックとして、前の面に埋めて */
  function addPrim(kind, cut = false) {
    const ref = block() ?? st.def.pieces[0], b = refBox(), lo = b.min.toArray(), hi = b.max.toArray();
    let pts;
    if (cut) {
      // 削る箱：前の面に、選んだブロックの半分ほどの大きさで（前のまま）
      const s = [0, 1, 2].map(k => Math.max(0.01, (hi[k] - lo[k]) * 0.5));
      pts = PRIMS[kind]([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2]], s);
    } else {
      // 元の形のまま（issue 1407）：大きさは左右・上下・前後で同じ（選んだブロックのいちばん長い向きの半分。断面から作る形と同じ）にし、
      // 置いた 1 個の伸び（seatStretch）を打ち消して、画面で円は円・直角は直角に見えるようにする。底を選んだブロックの上に
      const a = Math.max(0.01, Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * 0.5), fix = seatStretch().fix;
      pts = PRIMS[kind]([0, 0, 0], [a, a, a]).map(p => V(p).applyMatrix4(fix));
      const bb = new THREE.Box3().setFromPoints(pts), mid = bb.getCenter(new THREE.Vector3());
      const to = new THREE.Vector3((lo[0] + hi[0]) / 2 - mid.x, hi[1] - bb.min.y, (lo[2] + hi[2]) / 2 - mid.z);
      pts = pts.map(p => p.add(to).toArray());
    }
    pushBlock({ ...carry(ref), kind: 'hull', bevel: 0, bevelSegs: 1, color: ROLE_COLOR.main, name: uniqueName(cut ? '削る箱' : kind), planes: planesOf(pts), pos: [0, 0, 0], ...(cut ? { op: 'sub' } : {}) });
  }
  /** 置き方（tf）を持つ形を足すときの拡大（issue 1407）：置いた 1 個の伸びを、向き turn の形の軸で打ち消す。
   *  伸びが形の軸に沿っていなければ（置いた 1 個を回してから拡大した等）、置き方では打ち消せないので [1, 1, 1] */
  function seenScale(turn = [0, 0, 0]) {
    const D = Math.PI / 180, Rt = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(turn[0] * D, turn[1] * D, turn[2] * D, 'XYZ'));
    const m = Rt.clone().transpose().multiply(seatStretch().fix).multiply(Rt).elements;
    const d = [m[0], m[5], m[10]], off = [m[1], m[2], m[4], m[6], m[8], m[9]];
    return off.every(v => Math.abs(v) < 1e-6 * Math.max(...d.map(Math.abs))) ? d.map(r4) : [1, 1, 1];
  }
  /** 断面から作る形を足す：大きさをパーツに合わせて縮めて、選んだブロックの上（削る形は前の面）に置く */
  function addShape(name) {
    const { at, size, turn, ...src } = SHAPES[name], ref = block() ?? st.def.pieces[0], b = refBox(), lo = b.min.toArray(), hi = b.max.toArray();
    const R = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 0.02);
    const xs = src.pts.map(q => q[0]), ys = src.pts.map(q => q[1]);
    const w = src.kind === 'lathe' ? 2 * Math.max(...xs) : Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), nat = Math.max(w, h, src.depth ?? 0, 0.01);
    const k = R * (size ?? 0.5) / nat, sc = v => r5(v * k);
    const pc = { ...carry(ref), ...structuredClone(src), color: ROLE_COLOR.main, name: uniqueName(name), pos: [0, 0, 0], pts: src.pts.map(q => q.map(sc)) };
    for (const f of ['depth', 'bevel', 'corner']) if (pc[f] != null) pc[f] = sc(pc[f]);
    if (pc.arrayStep) pc.arrayStep = pc.arrayStep.map(sc);
    const cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2;
    const s = seenScale(turn);   // 置いた 1 個の伸びを打ち消す（issue 1407）
    const p = at === 'front' ? [cx, (lo[1] + hi[1]) / 2 - (pc.arrayStep ? pc.arrayStep[1] * s[1] * ((pc.arrayCount ?? 1) - 1) / 2 : 0), hi[2]] : [cx, hi[1] + h * k * s[1] / 2, cz];
    pc.tf = { p: p.map(r5), r: turn ?? [0, 0, 0], s };
    pushBlock(pc);
  }
  /** 断面をつなぐ形を足す：大きさをパーツに合わせて縮めて、選んだブロックの上に置く */
  function addLoft(name) {
    const src = structuredClone(LOFTS[name]), ref = block() ?? st.def.pieces[0], b = refBox(), lo = b.min.toArray(), hi = b.max.toArray();
    const k = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 0.02) * 0.5;
    for (const sec of src.secs) for (const f of ['y', 'w', 'f', 'b', 'x', 'z']) if (sec[f] != null) sec[f] = r5(sec[f] * k);
    const s = seenScale();   // 置いた 1 個の伸びを打ち消す（issue 1407）
    pushBlock({ ...carry(ref), kind: 'loft', ...src, color: ROLE_COLOR.main, name: uniqueName(name), pos: [0, 0, 0],
      tf: { p: [(lo[0] + hi[0]) / 2, hi[1] + k * s[1] / 2, (lo[2] + hi[2]) / 2].map(r5), r: [0, 0, 0], s } });
  }
  /** 蛇腹を足す：大きさをパーツに合わせて縮めて、選んだブロックの上に置く */
  function addBellows(name) {
    const src = structuredClone(BELLOWS[name]), ref = block() ?? st.def.pieces[0], b = refBox(), lo = b.min.toArray(), hi = b.max.toArray();
    const k = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 0.02) * 0.5;
    for (const f of ['rOut', 'rIn', 'len', 'capA', 'capB']) if (src[f] != null) src[f] = r5(src[f] * k);
    pushBlock({ ...carry(ref), kind: 'bellows', segments: 12, ringSteps: 3, ...src, color: ROLE_COLOR.sub, name: uniqueName(name), pos: [0, 0, 0],
      tf: { p: [(lo[0] + hi[0]) / 2, hi[1], (lo[2] + hi[2]) / 2].map(r5), r: [0, 0, 0], s: seenScale() } });   // （伸びを打ち消す：issue 1407）
  }
  function copyBlock(mirror) {
    const pc = block(); if (!pc) return;
    // （複製は元と同じ位置・向き・大きさに重ねて置く。前は大きさの 15 % だけ右上へずらしていた［しゃりんさん 2026-12-07 #色々なツールへの要望
    //  「複製したブロックなどが元のブロックと位置がズレて配置されます」「位置をズレずに複製するようにしてほしい」］。選ばれるのは写しの方）
    const c = structuredClone(pc);
    delete c.joint; delete c.jt;   // （写しはジョイントを外し、形態のずれだけ残す：issue 1293。機体の「反対側にも」と同じ）
    delete c.grp;   // （写しはグループに入れない：issue 1907）
    c.name = uniqueName(pc.name + (mirror ? '（反転）' : '（写し）'));
    for (const s of c.suji?.stamps ?? []) for (const k of ['g', 'c', 'mir', 'all']) delete s[k];   // （写しの型は、元の型と別々に直せる）
    if (hullEdit(pc)) { if (mirror) { c.planes = pc.planes.map(p => [-p[0], p[1], p[2], p[3]]); if (c.suji) c.suji = moveSuji(c.suji, MIRROR.elements); if (c.ax) c.ax = [c.ax[0], -c.ax[1], -c.ax[2], c.ax[3]]; if (c.smoothF) c.smoothF = c.smoothF.map(n => [-n[0], n[1], n[2]]); if (c.smoothE) c.smoothE = c.smoothE.map(e => e.map(n => [-n[0], n[1], n[2]])); } }
    else if (mirror) c.tf = { p: [-pc.tf.p[0], pc.tf.p[1], pc.tf.p[2]], r: [pc.tf.r[0], -pc.tf.r[1], -pc.tf.r[2]], s: [-pc.tf.s[0], pc.tf.s[1], pc.tf.s[2]], ...(pc.tf.pre ? { pre: pc.tf.pre.slice() } : {}) };   // （左右の反転は左から掛かるので、pre はそのまま）
    st.def.pieces.splice(st.sel + 1, 0, c); st.sel += 1; clearSel();
    changed(true); flashBlock();
  }
  /** 選んだブロック（いくつも選んでいれば、ぜんぶ）を消す */
  function removeBlock() {
    const ix = blocksOf(), drop = new Set(ix.map(i => st.def.pieces[i])); if (!drop.size) return;
    const keep = st.def.pieces.filter(p => !drop.has(p));
    if (!keep.some(p => !isSub(p))) { ctx.note('足すブロックの最後の 1 個は消せません（パーツごと消すときは、機体の画面で「この自分のパーツをカタログから消す」）', true); return; }
    st.def.pieces.splice(0, st.def.pieces.length, ...keep); st.sel = Math.min(Math.min(...ix), st.def.pieces.length - 1); clearSel();
    changed(true);
  }
  function moveBlock(dir) {
    const i = st.sel, j = i + dir, ps = st.def.pieces;
    if (i < 0 || j < 0 || j >= ps.length) return;
    [ps[i], ps[j]] = [ps[j], ps[i]]; st.sel = j; st.blocks = [];
    changed(true);
  }

  // ---- 面で囲った形の、角と面 ----
  function moveCorner(axis, v) {
    const pc = block(), pts = st.pts.map(p => p.slice());
    pts[st.corner][axis] = v;
    if (st.twin >= 0) pts[st.twin] = st.twin === st.corner ? [0, pts[st.corner][1], pts[st.corner][2]] : [-pts[st.corner][0], pts[st.corner][1], pts[st.corner][2]];
    const pl = planesOf(pts), mk = smoothSets(pc, st.pts);
    if (pl) { pc.planes = pl; smoothFollow(pc, mk, pts); st.pts = pts; st.keepCorner = pts[st.corner]; }
  }
  /** 角の並びが作り直された後、動かした角（位置 at）を選び直す */
  function reselectCorner(at) {
    const pts = cornersOf(block().planes);
    let bi = -1, bd = 1e-3; pts.forEach((p, i) => { const d = Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]); if (d < bd) { bd = d; bi = i; } });
    st.corner = bi; st.more = [];   // 動かした角が立体の内側に入って消えたら、選びなおし
  }
  function removeCorner() {
    // 選んだ角ぜんぶ（左右対称なら反対側の角も）
    const pc = block(), all = cornersOf(pc.planes), drop = new Set(selOf());
    if (symOn()) for (const i of [...drop]) { const t = mirrorIndex(all, i); if (t >= 0) drop.add(t); }
    const pts = all.filter((_, i) => !drop.has(i)), mk = smoothSets(pc, all);
    const pl = planesOf(pts);
    if (!pl) { ctx.note('これ以上角を消すと、形がなくなります', true); return; }
    pc.planes = pl; smoothFollow(pc, mk, all.map((p, i) => (drop.has(i) ? null : p))); clearSel(); changed(false);
  }
  function addCornerOnFace() {
    const pc = block(), f = faceInfo(pc, st.face); if (!f) return;
    const s = boxOf(pc).getSize(new THREE.Vector3()), out = Math.max(s.x, s.y, s.z) * 0.12, at = f.c.clone().addScaledVector(f.n, out).toArray().map(r5);
    const pts = [...f.all, at];
    if (symOn() && Math.abs(at[0]) > 1e-3) pts.push([-at[0], at[1], at[2]]);
    const pl = planesOf(pts); if (!pl) return;
    const mk = smoothSets(pc, st.pts);
    pc.planes = pl; smoothFollow(pc, mk, st.pts); st.mode = 'corner'; st.face = -1; reselectCorner(at); changed(false);
  }
  /** 選んだ辺の両端の角を、辺の真ん中の 1 つの角にまとめる（左右対称なら反対側の辺も） */
  function joinEdge() {
    const pc = block(), e = edgesOf(pc.planes, st.pts)[st.edge]; if (!e) return;
    const pts = st.pts, mid = a => pts[a.a].map((v, k) => r5((v + pts[a.b][k]) / 2)), m = mid(e), drop = new Set([e.a, e.b]), add = [m];
    if (symOn()) { const ta = mirrorIndex(pts, e.a), tb = mirrorIndex(pts, e.b); if (ta >= 0 && tb >= 0 && !drop.has(ta)) { drop.add(ta); drop.add(tb); add.push([-m[0], m[1], m[2]]); } }
    const pl = planesOf([...pts.filter((_, i) => !drop.has(i)), ...add]);
    if (!pl) { ctx.note('この辺をまとめると、形がなくなります', true); return; }
    const mk = smoothSets(pc, pts);
    pc.planes = pl; smoothFollow(pc, mk, pts.map((p, i) => (drop.has(i) ? null : p))); st.mode = 'corner'; st.edge = -1; reselectCorner(m); changed(false);
  }
  /** 選んだ辺（いくつでも）の真ん中に角を 1 つずつ足す（左右対称なら反対側の辺にも。issue #313）。面で囲った形はいつも凸で、辺の上にちょうど置いた角は
   *  形の角にならずに消えるので、となり合う 2 枚の面の向きの真ん中（辺の n）へ、ブロックの大きさの 4 % だけ外へ出して置く。足した角を選んだまま「角」へ */
  function edgeMid() {
    const pc = block(), edges = edgesOf(pc.planes, st.pts), es = selOf().map(k => edges[k]).filter(Boolean); if (!es.length) return;
    const s = boxOf(pc).getSize(new THREE.Vector3()), out = Math.max(s.x, s.y, s.z) * 0.04, add = [];
    const put = q => { if (!add.some(a => Math.hypot(a[0] - q[0], a[1] - q[1], a[2] - q[2]) < 1e-4)) add.push(q); };
    for (const e of es) {
      const m = st.pts[e.a].map((v, k) => r5((v + st.pts[e.b][k]) / 2 + e.n[k] * out));
      put(m);
      if (symOn()) put([r5(-m[0]), m[1], m[2]]);
    }
    const pl = planesOf([...st.pts, ...add]);
    if (!pl) return;
    const mk = smoothSets(pc, st.pts);
    pc.planes = pl; smoothFollow(pc, mk, st.pts); st.mode = 'corner';
    const pts = cornersOf(pl), ks = add.map(a => pts.findIndex(p => Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]) < 1e-3)).filter(k => k >= 0);
    st.edge = -1; st.corner = ks.length ? ks[ks.length - 1] : -1; st.more = ks.slice(0, -1);
    changed(false);
  }
  // ---- 滑らかな陰（issue 1750、temu さん 2026-12-11「指定した辺もしくは面を形を変えずに(辺や面を増やさずに)滑らかにできるように」）----
  /** 平面 k の外向き（単位） */
  const planeDir = (pc, k) => { const q = pc.planes[k], l = Math.hypot(q[0], q[1], q[2]) || 1; return [q[0] / l, q[1] / l, q[2] / l].map(r => Math.round(r * 1e6) / 1e6); };
  const flipX = n => [-n[0], n[1], n[2]];
  /** 辺 e のとなり合う 2 枚の面の番号（角 a・b の両方が乗る面。2 枚無ければ null） */
  function edgePlanes(pc, e) {
    const on = (q, p) => { const l = Math.hypot(q[0], q[1], q[2]) || 1; return Math.abs((p[0] * q[0] + p[1] * q[1] + p[2] * q[2] - q[3]) / l) < 1e-3; };
    const ks = pc.planes.map((q, k) => k).filter(k => on(pc.planes[k], st.pts[e.a]) && on(pc.planes[k], st.pts[e.b]));
    return ks.length >= 2 ? ks.slice(0, 2) : null;
  }
  /** 選んだ面・辺ごとの { dirs：印の向き（面は 1 つ、辺は 2 つ）, on：もう滑らかの印があるか }。左右対称なら反対側も入れる */
  function smoothTargets(pc) {
    const out = [], face = st.mode === 'face';
    const has = dirs => (face ? (pc.smoothF ?? []).some(m => markPlane(pc.planes, m) === markPlane(pc.planes, dirs[0]))
      : (pc.smoothE ?? []).some(([a, b]) => { const x = [markPlane(pc.planes, a), markPlane(pc.planes, b)].sort(), y = [markPlane(pc.planes, dirs[0]), markPlane(pc.planes, dirs[1])].sort(); return x[0] === y[0] && x[1] === y[1]; }));
    const keyOf = dirs => dirs.map(d => markPlane(pc.planes, d)).sort((a, b) => a - b).join(':');   // （同じ面・同じ辺は 1 つ。x = 0 をまたぐ辺は、左右を返すと同じ辺）
    const push = dirs => { if (dirs.some(d => markPlane(pc.planes, d) < 0)) return; const k = keyOf(dirs); if (!out.some(o => o.key === k)) out.push({ dirs, key: k, on: has(dirs) }); };
    for (const k of selOf()) {
      let dirs = null;
      if (face && pc.planes[k]) dirs = [planeDir(pc, k)];
      else if (!face && st.edges?.[k]) { const ks = edgePlanes(pc, st.edges[k]); if (ks) dirs = ks.map(j => planeDir(pc, j)); }
      if (!dirs) continue;
      push(dirs);
      if (symOn() && dirs.some(d => Math.abs(d[0]) > 1e-4)) push(dirs.map(flipX));
    }
    return out;
  }
  /** 選んだ面・辺を滑らかな陰にする（on）／角ばった陰に戻す */
  function setSmooth(on) {
    const pc = block(), ts = smoothTargets(pc); if (!ts.length) return;
    const face = st.mode === 'face', key = face ? 'smoothF' : 'smoothE';
    const same = (m, t) => (face ? markPlane(pc.planes, m) === markPlane(pc.planes, t.dirs[0])
      : (x => x[0] === x[2] && x[1] === x[3])([...[m[0], m[1]].map(d => markPlane(pc.planes, d)).sort(), ...t.dirs.map(d => markPlane(pc.planes, d)).sort()]));
    let list = (pc[key] ?? []).filter(m => !ts.some(t => same(m, t)));   // （同じ面・辺の印は 1 つだけ）
    if (on) list = list.concat(ts.map(t => (face ? t.dirs[0] : t.dirs)));
    if (list.length) pc[key] = list; else delete pc[key];
    ctx.note(on ? `${ts.length} ${face ? '枚の面' : '本の辺'}を滑らかな陰にしました（角・面の数は同じ）` : `${ts.length} ${face ? '枚の面' : '本の辺'}を角ばった陰に戻しました`);
    changed(false);
  }
  function removeFace() {
    const pc = block(), pl = pc.planes.filter((_, i) => i !== st.face), reach = hullReach(pc.planes);
    // 面をなくして形が開いてしまわないか（角が遠くへ飛ばないか）を確かめる
    const pts = pl.length >= 4 ? cornersOf(pl) : [];
    if (pts.length < 4 || pts.some(p => Math.max(Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2])) > reach * 0.9)) { ctx.note('この面をなくすと、形が閉じなくなります', true); return; }
    const mk = smoothSets(pc, st.pts);
    pc.planes = pl; smoothFollow(pc, mk, st.pts); clearSel(); changed(false);
  }
  /** 面で囲った形の置き方（位置・回転・拡大）を、形に焼き込む（角・面を直せるようになる） */
  function bakeTf() {
    const pc = block(); if (!pc?.tf) return;
    const old = cornersOf(pc.planes), M = tfMatrix(pc.tf), pts = old.map(p => new THREE.Vector3(...p).applyMatrix4(M).toArray()), pl = planesOf(pts);
    if (!pl) { ctx.note('この形は焼き込めません', true); return; }
    const mk = smoothSets(pc, old);
    pc.planes = pl; smoothFollow(pc, mk, pts); delete pc.tf;
    changed(false);
  }
  /** 押し出し・回転体を、面で囲った形（凸）に変える */
  function toHull() {
    const pc = block();
    let pts = pointsOf(pc);
    if (pts.length > 140) { ctx.note(`角が ${pts.length} 個あって多すぎます。分割数・面取りの段数を減らしてから変えてください`, true); return; }
    const pl = planesOf(pts);
    if (!pl) { ctx.note('この形は変えられません', true); return; }
    if (pc.suji) pc.suji = moveSuji(pc.suji, tfMatrix(pc.tf).elements);
    for (const k of ['pts', 'depth', 'corner', 'cornerSegs', 'taper', 'tiltY', 'ridge', 'arc', 'arcC', 'arcSegs', 'segments', 'secs', 'steps', 'side', 'top', 'tf']) delete pc[k];
    pc.kind = 'hull'; pc.planes = pl; pc.bevel = 0; pc.bevelSegs = 1;
    changed(false);
  }

  // ---- 始める・終わる ----
  /** 置いてあるパーツ（items の i 番目）をパーツエディタで開く。カタログのパーツなら、写し（自分のパーツ）を作って置き換えてから */
  function start(i) {
    if (st) return;
    const it = ctx.items()[i], src = ctx.byId[it?.part];
    if (!src) return;
    if (src.gen || String(src.id).startsWith('pipegen')) { ctx.note('ランダムに作った動力パイプは、形を直せません（作り方から作り直す部品）', true); return; }
    let def = src, replaced = null;
    if (!src.user) { def = ctx.makeUserCopy(src); replaced = { from: src.id, to: def.id }; ctx.swapPart(src.id, def.id); }
    begin(def, replaced, false);
  }
  /** カタログの自分のパーツ def を開く。機体に置いていなければ、開いている間だけ仮に置く（終わると外す。機体は変えない） */
  function startDef(def) {
    if (st || !def?.user) return;
    const placed = ctx.items().some(it => it.part === def.id);
    if (!placed) ctx.placeDef(def);
    begin(def, null, false);
    st.tmp = !placed;
  }
  /** 新しいパーツを作る：部位 cat の最初のパーツをひな形（付く骨・置き場所）にして、箱 1 個から。機体は変えない（作っている間だけ仮に置く：ctx.placeDef） */
  function startNew(template) {
    if (st) return;
    const def = ctx.makeUserCopy(template, true);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const pc of template.pieces) for (const p of cornersOf(movePlanes(pc.planes, pc.pos ?? [0, 0, 0]))) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    const c = lo.map((v, k) => (v + hi[k]) / 2), s = lo.map((v, k) => Math.max(0.04, (hi[k] - v) * 0.6));
    def.pieces.length = 0;
    def.pieces.push({ ...carry(template.pieces[0], template), kind: 'hull', bevel: 0, bevelSegs: 1, color: ROLE_COLOR.main, name: '箱', planes: planesOf(PRIMS.箱(c, s)), pos: [0, 0, 0] });
    ctx.placeDef(def);
    begin(def, null, true);
  }
  /** 前のページが残した控え rec の続きから開く（issue 2122）：機体のパーツを直していた写しに替え、「戻す」「やめる」は控えの、開いた時の形へ戻る。
   *  def は rec.def を目次に入れた物。機体に元のパーツも写しも無ければ、startDef と同じに仮に置く */
  function resume(def, rec) {
    if (st) return;
    const on = id => ctx.items().some(it => it.part === id);
    if (!on(def.id) && rec.replaced && on(rec.replaced.from)) ctx.swapPart(rec.replaced.from, def.id);
    const placed = on(def.id);
    if (!placed) ctx.placeDef(def);
    begin(def, rec.replaced ?? null, !!rec.isNew);
    st.tmp = !placed;
    st.backup = structuredClone(rec.backup);
    const s = JSON.stringify({ name: st.backup.name, pieces: st.backup.pieces });
    if (s !== st.hist[0].s) { st.hist.unshift({ s, sel: 0 }); st.hpos = 1; }
    keepWork(); renderHistory();
    ctx.note('前回の続きから開きました。「やめる」で、直す前の形に戻せます');
  }
  function begin(def, replaced, isNew) {
    ctx.restPose();
    // ブロックの置き場所（pos）を形に焼き込んで、パーツの座標だけで扱う。名前はパーツの中で 1 つに
    for (const pc of def.pieces) { if (pc.pos && pc.pos.some(v => v)) { if (kindOf(pc) === 'hull') { pc.planes = movePlanes(pc.planes, pc.pos).map(p => p.map(r5)); if (pc.suji && !pc.tf) pc.suji = moveSuji(pc.suji, new THREE.Matrix4().makeTranslation(...pc.pos).elements); } else if (pc.tf) pc.tf.p = pc.tf.p.map((v, k) => r5(v + pc.pos[k])); } pc.pos = [0, 0, 0]; }
    const seen = new Set();
    for (const pc of def.pieces) { let n = pc.name; for (let k = 2; seen.has(n); k++) n = `${pc.name} ${k}`; pc.name = n; seen.add(n); }
    st = { def, replaced, isNew, sel: 0, mode: 'block', corner: -1, edge: -1, face: -1, more: [], blocks: [], handles: [], helper: null, ghosts: new Map(), others: recallShow('others', 'faint', OTHERS.map(([k]) => k)), showSubs: recallShow('subs', true), showBlock: recallShow('blockout', true), sym: true, profSym: false, snap: true, face2d: 'front',
      hist: [], hpos: -1, cam: { pos: camera.position.clone(), target: orbit.target.clone() } };
    st.backup = structuredClone({ name: def.name, pieces: def.pieces });
    st.hist.push({ s: snapshot(), sel: 0 }); st.hpos = 0;
    ctx.setMode(true);
    gizmo.setMode('translate');
    ctx.rebuild();
    home();
    ctx.note('パーツエディタ：終わったら、上の「完了して機体へ戻る」');
  }
  function finish(keep) {
    if (!st) return;
    const s = st;
    endFlash(); clearHelpers(); holder.parent?.remove(holder);
    dropProf(); profViews.clear();
    gizmo.showX = gizmo.showY = gizmo.showZ = true; gizmo.setSpace('world'); gizmo.setMode('translate');
    st = null; E.head.dataset.id = '';
    ctx.work?.clear();
    for (const g of ctx.groups()) for (const t of [g, ...g.userData.extra.values()]) t.visible = true;
    ctx.setMode(false); ctx.setFocus(null);
    camera.position.copy(s.cam.pos); orbit.target.copy(s.cam.target); orbit.update();
    if (s.isNew || s.tmp) ctx.dropTmp();   // 新しく作ったパーツ：位置合わせのために仮に置いたものを外す（機体は開く前と同じ）
    if (keep) { ctx.saveUserPart(s.def); ctx.note(s.isNew ? `「${ownName(s.def.name)}」をカタログの「${s.def.cat}」に ★ 付きで入れました。機体は変えていません（付けるには、カタログで押す）` : `「${ownName(s.def.name)}」を保存しました（カタログの「${s.def.cat}」に ★ 付きで入っています）`); }
    else {
      if (s.isNew || s.replaced) { if (s.replaced) ctx.swapPart(s.replaced.to, s.replaced.from); ctx.removeUserPart(s.def.id, !!s.isNew); }
      else { s.def.name = s.backup.name; s.def.pieces.length = 0; s.def.pieces.push(...s.backup.pieces); ctx.saveUserPart(s.def); }
      ctx.note('パーツエディタを開く前に戻しました');
    }
    ctx.repaint(); ctx.rebuild(); ctx.save(); ctx.refreshCatalog();
  }

  // ---- 3D の操作（v2.js から呼ばれる） ----
  /** クリック：角の印 → 角を選ぶ。面を選ぶ動きなら面。それ以外はブロックを選ぶ。add（Ctrl・Shift を押しながら）：角・辺・面を選び足す・外す（issue #242） */
  function pick(ndc, add = false, one = false) {
    if (st.sj) return;   // （スジボリの間は v2-suji.js が自分で受ける）
    ray.setFromCamera(ndc, camera);
    holder.updateMatrixWorld(true);   // （作り直したばかりの角の丸は、描くまで大きさが位置の行列に入っていない：続けて押すと、ほかの丸に当たる）
    if (st.mode === 'corner' && st.handles.length) {
      const h = ray.intersectObjects(st.handles, false)[0];
      if (h && st.placing) { st.pivot = h.object.position.clone(); st.placing = false; pivotMode = 'point'; ctx.note('回す中心：角に点を置きました'); refresh(false); return; }
      if (h) { choose(h.object.userData.corner, add); return; }
    }
    if (st.mode === 'edge' && !st.placing) {
      const k = pickEdge(ndc);
      if (k >= 0) { choose(k, add); return; }
    }
    const ins = instance(); if (!ins?.group) return;
    const meshes = [];
    for (const t of [ins.group, ...ins.group.userData.extra.values()]) t.traverse(o => { if (o.isMesh && (o.userData.pc || o.userData.ink)) meshes.push(o); });
    for (const [m] of st.ghosts.values()) meshes.push(m);
    const hit = ray.intersectObjects(meshes, false)[0];
    if (!hit) return;
    if (hit.object.userData.ink) hit.object = hit.object.parent;   // （スジボリの溝の面：彫ったブロックを押した事に）
    if (st.placing) { placePivot(ndc, hit); return; }   // 回す中心の点を置く
    const i = st.def.pieces.indexOf(hit.object.userData.pc);
    if (i < 0) return;
    if (st.mode === 'face' && i === st.sel) {
      // 当たった面：法線がいちばん近く、当たった点がその平面の上にある面
      const p = hit.object.worldToLocal(hit.point.clone()), n = hit.face.normal, pc = st.def.pieces[i];
      let best = -1, bd = 0.9;
      pc.planes.forEach((pl, k) => { const l = Math.hypot(pl[0], pl[1], pl[2]) || 1, dotn = (pl[0] * n.x + pl[1] * n.y + pl[2] * n.z) / l; if (dotn > bd && Math.abs((pl[0] * p.x + pl[1] * p.y + pl[2] * p.z - pl[3]) / l) < 2e-3) { bd = dotn; best = k; } });
      if (best >= 0) choose(best, add);
      return;
    }
    if (st.mode === 'block') chooseBlock(i, add, one); else selectBlock(i);
  }
  const SUJI = sujiEditor({ st: () => st, E, holder, canvas, camera, orbit, live: () => ctx.regeo(st.def), commit, refresh: () => refresh(),
    meshes: () => { const ins = instance(), out = []; if (ins?.group) for (const t of [ins.group, ...ins.group.userData.extra.values()]) t.traverse(o => { if (o.isMesh && o.visible && (o.userData.ink || (o.userData.pc && !o.userData.pc.blockout))) out.push(o); }); return out; } });
  /** つかんだ時からつまみを回した分（つまみの空間）：h.q · h.q0⁻¹ */
  const turned = () => st.helper.quaternion.clone().multiply(st.hq0.clone().invert());
  /** 移動のつまみを引いている間、つまみの位置を、描かれている矢印の向き（板ならその 2 本の面の中）へ動いた所に置き直す（issue 2104、WonD さん
   *  「実際にパーツが動く向きがおかしいです」）。TransformControls は動きをパーツの座標へ戻す時、親の回転と拡大を別々に割るので、左右反転に置いた 1 個や
   *  縦横で違う倍率に置いた 1 個の中で向きを持つつまみ（軸「パーツ」・辺・面）は、矢印と違う向きへ動いた（tools/v2pemoveaxistest.ts）。
   *  ここでは世界の座標で動かし、holder の行列の逆でそのまま戻す */
  function alongAxis() {
    const h = gizmo.object, ax = gizmo.axis;
    if (gizmo.mode !== 'translate' || !gizmo.dragging || !ax || h?.parent !== holder) return;
    const off = gizmo.pointEnd.clone().sub(gizmo.pointStart);
    if (ax !== 'XYZ') {
      const Q = new THREE.Matrix4(); if (gizmo.space === 'local') Q.makeRotationFromQuaternion(gizmo.worldQuaternion);
      const d = [...ax].map(k => new THREE.Vector3().setFromMatrixColumn(Q, 'XYZ'.indexOf(k)).normalize());
      if (d.length === 1) off.copy(d[0].multiplyScalar(off.dot(d[0])));
      else off.projectOnPlane(d[0].cross(d[1]).normalize());
    }
    holder.updateMatrixWorld(true);
    h.position.copy(holder.worldToLocal(off.add(gizmo.worldPositionStart)));
  }
  /** つまみを動かしている間 */
  function onGizmoChange() {
    const pc = block(); if (!pc) return;
    alongAxis();
    if (st.multi && st.helper) {
      // いくつも選んだブロック（issue #313）：つまみの動きを、面で囲った形は角に掛けて作り直し、置き方を持つ形は置き方に掛ける。
      // 回したブロックを左右・上下・前後で違う倍率に拡大した時の、位置・回転・拡大では表せないゆがみは、拡大の前の回転 pre に持つ（issue 1493。前は落ちていた）
      const h = st.helper; h.updateMatrix();
      const M = h.matrix.clone().multiply(st.H0i), D = 180 / Math.PI;
      const Mh = seenMove(M, new THREE.Vector3().applyMatrix4(st.H0i.clone().invert()));   // 面で囲った形は、画面で見た回転・拡大に直して角に掛ける（issue 1407）
      // 置き方を持つ形も、縦横で違う倍率のパーツの中で回す時は画面で見た動き（Mh）を掛け、表せないつぶれは pre に持つ（issue 1493。取り込んだ形 mesh は前のまま）
      const seen = gizmo.mode === 'rotate' && !seatEven();
      for (const b of st.multi) {
        if (b.pts) { const pts = b.pts.map(p => V(p).applyMatrix4(Mh).toArray()), pl = planesOf(pts); if (pl) { b.pc.planes = pl; smoothFollow(b.pc, b.mk, pts); if (gizmo.mode === 'rotate') turnAx(b.pc, b.q0, turned()); } continue; }
        const mesh = kindOf(b.pc) === 'mesh';
        b.pc.tf = roundTf(tfFromMatrix((seen && !mesh ? Mh : M).clone().multiply(b.M), b.tf0, { pre: !mesh }));
      }
      live();
    } else if (st.mode === 'corner' && st.corner >= 0 && !st.helper) {
      const h = st.handles[st.corner], at = h.position.toArray();
      const pts = st.pts.map((p, i) => (i === st.corner ? at : p));
      if (st.twin >= 0) { if (st.twin === st.corner) pts[st.corner] = [0, at[1], at[2]]; else pts[st.twin] = [-at[0], at[1], at[2]]; }
      const pl = planesOf(pts);
      if (pl) { pc.planes = pl; smoothFollow(pc, st.mk, pts); st.ptsNow = pts; live(); }
    } else if (st.mode !== 'block' && st.helper) {
      // 辺・面：つまみの動き（つかんだ時からの移動・回転・拡大）を、その辺・面の角にだけ掛けて、凸の立体を作り直す（となりの面が傾く）。
      // 平面だけを動かすと、丸めた形ではとなりの面にすぐ閉じられて、面が出てこない。反対側の角には左右を返した動きを掛ける。
      // 片側だけを選んで左右対称に直すとき、x = 0 の上の角は x = 0 に残す
      const h = st.helper; h.updateMatrix();
      const M = h.matrix.clone().multiply(st.H0i), Ms = MIRROR.clone().multiply(M).multiply(MIRROR), keep0 = st.keep0;
      const pts = st.pts0.map((p, i) => {
        if (st.selIx.has(i)) { const q = V(p).applyMatrix4(M).toArray(); if (keep0 && Math.abs(p[0]) < 1e-4) q[0] = 0; return q; }
        return st.twinIx.has(i) ? V(p).applyMatrix4(Ms).toArray() : p;
      });
      const pl = planesOf(pts);
      if (pl) { pc.planes = pl; smoothFollow(pc, st.mk, pts); st.ptsNow = pts; live(); }
    } else if (st.helper && hullEdit(pc)) {
      const h = st.helper; h.updateMatrix();
      // 画面で見た回転・拡大に直して角に掛ける：置いた 1 個を縦横で違う倍率に拡大していても、回した形がゆがまない（issue 1407）
      // （H0⁻¹：つかんだ時のつまみの置き方の逆。軸が世界なら c0 へ動かすだけ、パーツならその向きの回転も入る。issue 1465）
      const M = seenMove(h.matrix.clone().multiply(st.H0i), st.c0);
      const pts = st.pts0.map(p => new THREE.Vector3(...p).applyMatrix4(M).toArray()), pl = planesOf(pts);
      if (pl) { pc.planes = pl; smoothFollow(pc, st.mk, pts); if (gizmo.mode === 'rotate') turnAx(pc, st.q0, turned()); live(); }
    } else if (st.helper) {
      const h = st.helper, D = 180 / Math.PI;
      if (st.pivoted) {
        // 置いた点のまわり：つまみの動き（点のまわりの移動・回転・拡大）を、つかんだ時の置き方に掛ける。縦横で違う倍率に置いたパーツの中では画面で見た動きに直す
        h.updateMatrix();
        const mesh = kindOf(pc) === 'mesh', M = h.matrix.clone().multiply(st.H0i);
        pc.tf = roundTf(tfFromMatrix((mesh || seatEven() ? M : seenMove(M, st.c0)).multiply(st.T0), st.tf0, { pre: !mesh }));
      } else if (gizmo.mode === 'rotate' && st.T0 && kindOf(pc) !== 'mesh' && !seatEven()) {
        // 縦横で違う倍率に置いたパーツの中で回す（issue 1493、しゃりんさん「パーツを回転させた時、縦横の拡大率が変わってパーツが歪んでしまいます」）：
        // つまみの回転を、画面で見た回転に直して（seenMove）、つかんだ時の置き方に掛ける。位置・回転・拡大で表せないつぶれは pre に持つ
        h.updateMatrix();
        pc.tf = roundTf(tfFromMatrix(seenMove(h.matrix.clone().multiply(st.H0i), st.c0).multiply(st.T0), st.tf0));
      } else {
        const pre = pc.tf?.pre;   // （拡大の前の回転は、動かす・拡大する時はそのまま）
        pc.tf = { p: h.position.toArray().map(r5), r: [h.rotation.x * D, h.rotation.y * D, h.rotation.z * D].map(r1), s: h.scale.toArray().map(r4), ...(pre ? { pre: pre.slice() } : {}) };
      }
      live();
    }
  }
  /** つまみを離した：印を作り直す（角・面は、動かしたものを選んだまま）。元に戻すの 1 区切り */
  function onDragEnd() {
    if (!st) return;
    if (st.mode === 'corner' && st.corner >= 0 && !st.helper && st.ptsNow) { const at = st.ptsNow[st.corner]; st.ptsNow = null; reselectCorner(at); }
    // 動かした角・辺・面を選んだままにする（角・面・辺の並びは作り直されるので、動いた角の位置で探し直す）
    if (st.mode !== 'block' && st.helper && st.selAt && st.ptsNow) { const ats = st.selAt.map(g => g.map(i => st.ptsNow[i])); st.ptsNow = null; reselectParts(ats); }
    if (st.def.free) ctx.rebuild(); else refresh();
    commit();
  }
  function key(e) {
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return true; }
    if (mod && k === 'y') { e.preventDefault(); redo(); return true; }
    if (mod && st.sj && ['c', 'v', 'd'].includes(k)) { if (!SUJI.clipKey(k)) return false; e.preventDefault(); return true; }   // （スジボリの間は、型をコピーして貼る）
    if (mod && k === 'd') { e.preventDefault(); copyBlock(false); return true; }
    if (mod) return false;
    if (st.sj && SUJI.key(k)) return true;
    if (k === 'delete') { removeBlock(); return true; }
    if (k === 'escape') { if (st.placing) { st.placing = false; if (!st.pivot) pivotMode = 'center'; ctx.note('点を置くのをやめました'); refresh(false); return true; } // 角・辺・面を選んでいれば、まずそれだけを外す。ブロックだけなら、選んだブロックを全部外す [依頼主 2027-01-01「ESCキーを押下したら選択解除できるようにして」]
      const fine = st.mode !== 'block' && selOf().length > 0;
      clearSel(); if (!fine) { st.sel = -1; st.mode = 'block'; }
      refresh(); return true; }
    if (k === 'f') { frame(); return true; }
    if (['1', '2', '3', '4'].includes(k)) { setEditMode(['block', 'corner', 'edge', 'face'][+k - 1]); return true; }
    if (['w', 'e', 'r'].includes(k)) { setGizmoMode({ w: 'translate', e: 'rotate', r: 'scale' }[k]); return true; }
    if (k === 'x') { setAxis(); return true; }   // つまみの軸：世界 ⇄ パーツ（issue 1465）
    return false;
  }
  /** つまみの種類（移動・回転・拡大）。角を動かしている間は移動だけ。辺・面はその辺・面の向きのつまみ */
  function setGizmoMode(m) {
    if (!st || (st.mode === 'corner' && selOf().length < 2)) return;
    gizmo.setMode(m);
    gizmo.setSpace(st.mode !== 'block' || axis === 'part' || (m === 'scale' && block() && !hullEdit(block()) && blocksOf().length < 2) ? 'local' : 'world');
  }
  return { active: () => !!st, editing: () => st?.def.id ?? null, touch: () => { if (st) { commit(); refresh(); } }, start, startDef, startNew, resume, pick, onGizmoChange, onDragEnd, afterRebuild: refresh, key, home, undo, redo, setGizmoMode, setAxis, axis: () => axis, tick,
    debug: () => st, jointMarks: () => ({ mark: jMark, links: jLinks }),
    state: () => st && { sel: st.sel, mode: st.mode, corner: st.corner, edge: st.edge, face: st.face, hist: st.hist.length, hpos: st.hpos, blocks: st.def.pieces.length, chosen: blocksOf() } };
}
