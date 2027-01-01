// 「AI で作る」の中身のうち、画面を持たない所：AI の答え（文章）から機体の JSON を取り出す、その部品が作れる形かを調べる、
// 今の機体を AI に渡す形（仕様 ai.md の形）の JSON にする。機体エディタ 1（index.html）の同じ処理を取り出したもの。
import { DEFAULTS, PIVOT_CHOICES, MOUTH_NODE } from './xsengine.js';
import * as THREE from 'three';
import { BONE_CHOICES, blockOf, freeDef, freeParts, groupOfPart, isGlowPart, isTrackedSet } from './freeparts.js';
import { boxOf, freeShapes, instGeosOf } from './partgeo.js';
import { FORM_KIND, FORM_MAX, FORM_WHEN, bakeForm, formDelayOf, FORM_DELAY_MAX } from './v2-forms.js';
import { JOINT_KIND, JOINT_RANGE, jointAncestors, jointById, jointsOn, syncBlockJoints } from './v2-joints.js';
import { tire } from './parts/free/tires.js';

// パーツエディタの形のうち、xsengine.js の部品に無い項目（partgeo.js が形にする）の既定値。AI の仕様 ai.md・ai-part.md の表と同じ
const SHAPES = { mirrorZ: false, arc: 0, arcC: 0, arcSegs: 0, secs: null, steps: 4, rings: 10, rOut: 0.05, rIn: 0.04, len: 0.15, bend: 0, bendDir: 0, ringN: 2, ringSteps: 3, capA: 0, capB: 0, capR: 1.12 };
/** AI が書ける形の項目（パーツ 1 つを作るとき、ブロックへ写す項目） */
export const AI_SHAPE_KEYS = Object.keys(SHAPES);
// 変形（形態 2〜4 の見た目）とジョイント。形はエディタと同じ（v2-forms.js・v2-joints.js）。違うのは joint.at だけ：AI は機体（パーツ）の座標で書き、settleJoints がブロックの真ん中からの座標に直す
const MOVES = { forms: null, joint: null, jt: null };
export const AI_MOVE_KEYS = Object.keys(MOVES);
const FIELDS = { ...DEFAULTS, ...SHAPES, ...MOVES };
const KINDS = ['extrude', 'lathe', 'loft', 'bellows', 'hull'];
const BEND_TO = ['torso', 'hips', 'arm', 'fore', 'leg', 'shin', 'foot', 'head'];

// The AI's answer, as pasted: the JSON may sit in a code block or between sentences, come in two messages
// (「続き」), be cut off, or carry what chat AIs like to add: comments, trailing commas, curly quotes, True/None.
export class AiTextError extends Error {}
// JS-ish text -> JSON text: strings are kept (single quotes become double), comments dropped, then outside
// strings: trailing commas, bare keys and Python literals fixed
export function lenientJson(src) {
  src = src.replace(/[“”＂]/g, '"').replace(/[‘’]/g, "'").replace(/ |　/g, ' ');
  const strs = [];
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'") {
      let j = i + 1, s = '';
      while (j < src.length && src[j] !== c) { if (src[j] === '\\') { s += src[j] + (src[j + 1] ?? ''); j += 2; } else s += src[j++]; }
      if (c === "'") s = s.replace(/\\'/g, "'").replace(/"/g, '\\"');
      out += `\u0000${strs.push('"' + s.replace(/\n/g, '\\n') + '"') - 1}\u0000`;
      i = j;
    } else if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; out += '\n'; }
    else if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 1; }
    else out += c;
  }
  out = out.replace(/,(\s*[}\]])/g, '$1')
    .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":')
    .replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null');
  return out.replace(/\u0000(\d+)\u0000/g, (_, k) => strs[k]);
}
// from `start` (a '{'), where its matching '}' is, or -1 when the text ends first (cut off)
function closingBrace(t, start) {
  let depth = 0, q = null;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === '“' || c === '”') q = c === '“' ? '”' : c;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') { if (--depth === 0) return i; }
  }
  return -1;
}
export function parseAiText(text) {
  // the request this screen copies (or the spec itself) pasted back here instead of the AI's answer
  if (/人型ロボット（XS）の(機体|パーツの)データを作ってください|# XS部品エディタ：AI向けの(機体|パーツ)データ仕様/.test(text))
    throw new AiTextError('貼り付けたのは、AI に渡す「頼み方」です。この文章を ChatGPT などの AI に貼り付けて送り、AI が返してきた答え（JSON）をここに貼ってください。');
  const blocks = [...text.matchAll(/```[a-zA-Z]*\s*\n?([\s\S]*?)(?:```|$)/g)].map(m => m[1]).filter(b => /[{[]/.test(b));
  const bare = text.replace(/```[a-zA-Z]*/g, '');
  const candidates = [...blocks];
  if (blocks.length > 1) candidates.push(blocks.join('\n'));   // one answer split over two messages
  // outside code blocks: every '{' that opens an object holding "parts", then a bare list of parts
  let cutOff = false;
  for (const m of bare.matchAll(/\{/g)) {
    const end = closingBrace(bare, m.index);
    if (end < 0) { if (/parts/.test(bare.slice(m.index))) cutOff = true; break; }
    const s = bare.slice(m.index, end + 1);
    if (/["']?parts["']?\s*:/.test(s)) { candidates.push(s); break; }
  }
  const a = bare.indexOf('['), z = bare.lastIndexOf(']');
  if (a >= 0 && z > a) candidates.push(bare.slice(a, z + 1));
  let firstError = null;
  for (const c of candidates) {
    for (const src of [c, lenientJson(c)]) {
      let data;
      try { data = JSON.parse(src); } catch (e) { firstError ??= { e, src }; continue; }
      const model = Array.isArray(data) ? { parts: data } : Array.isArray(data?.samples) ? data.samples[0] : data;
      if (Array.isArray(model?.parts)) return model;
    }
  }
  if (!candidates.length && !cutOff) throw new AiTextError('JSON が見つかりません。AI の答えの { から } までを、まるごと貼り付けてください。');
  if (cutOff || (firstError && /end of|Unterminated|Unexpected end/i.test(firstError.e.message)))
    throw new AiTextError('AI の答えが途中で切れています（最後の } まで届いていません）。AI の答えが長すぎて止まったときに起きます。AI に「部品の数を 80 個くらいに減らして、JSON 全体を 1 回で出して」と頼んでください。続きを出してもらった場合は、1 回目と 2 回目の答えを続けて貼り付けても読めます。');
  if (!firstError) throw new AiTextError('"parts"（部品の一覧）がありません。');
  // show where it broke, so it can be handed back to the AI
  const pos = Number(/position (\d+)/.exec(firstError.e.message)?.[1] ?? -1);
  const near = pos >= 0 ? `\n問題の場所の近く: …${firstError.src.slice(Math.max(0, pos - 60), pos + 40).replace(/\s+/g, ' ')}…` : '';
  throw new AiTextError(`JSON の書き方に誤りがあって読めません（${firstError.e.message}）。${near}`);
}
const RANGES = { depth: [0.001, 20], bevel: [0, 5], bevelSegs: [1, 8], corner: [0, 5], cornerSegs: [1, 8], taper: [0.05, 3],
  tiltY: [-10, 10], ridge: [0, 10], segments: [3, 64], arrayCount: [1, 16], metal: [0, 1], rough: [0, 1],
  arc: [0, 1], arcC: [-5, 5], arcSegs: [0, 64], steps: [1, 12], rings: [1, 40], rOut: [0.001, 5], rIn: [0.001, 5], len: [0.001, 10], bend: [-270, 270], bendDir: [-360, 360], ringN: [0.6, 12], ringSteps: [2, 8], capA: [0, 5], capB: [0, 5], capR: [1, 3] };
const LOFT_TRIS = 12000;   // 断面をつなぐ形 1 個の、まわり × 段の上限（ゲームの近距離の上限は機体ぜんぶで 30,000 三角形）[独自]
const num = v => Number.isFinite(v);
/** 断面をつなぐ形（loft）の断面の並び secs の、直す所（無ければ null） */
function badSecs(p) {
  const s = p.secs;
  if (!Array.isArray(s) || s.length < 2 || s.length > 24 || !s.every(q => q && typeof q === 'object' && num(q.y))) return 'secs は、高さ y を持つ断面 { y, ... } の 2〜24 個の一覧です';
  if (new Set(s.map(q => q.y)).size !== s.length) return 'secs の高さ y が同じ断面があります（1 つずつ違う高さにしてください）';
  for (const q of s) for (const k of ['x', 'z']) if (q[k] !== undefined && !num(q[k])) return `secs の ${k} は数値です`;
  const poly = s.filter(q => q.pts !== undefined).length;
  if (poly) {
    if (poly !== s.length) return 'secs は、どの断面も pts で書くか、どの断面も w・f・b で書くかのどちらかです（混ぜられません）';
    const n = s[0].pts?.length;
    if (!s.every(q => Array.isArray(q.pts) && q.pts.length >= 3 && q.pts.length <= 48 && q.pts.every(c => Array.isArray(c) && c.length === 2 && c.every(num)))) return 'secs の pts は [[x, z], ...] の 3〜48 個の数値の組です';
    if (!s.every(q => q.pts.length === n)) return `secs の pts の点の数が断面ごとに違います（${s.map(q => q.pts.length).join('・')} 個）。どの断面も同じ数にしてください`;
    if (!s.every(q => q.pts.every(c => c[0] >= -1e-6))) return 'secs の pts は輪郭の右半分（x が 0 以上）だけを書きます（左半分は自動で反転します）';
    if (!s.every(q => Math.abs(q.pts[0][0]) < 1e-6 && Math.abs(q.pts[n - 1][0]) < 1e-6)) return 'secs の pts は、前の中央（x = 0）から始めて、後ろの中央（x = 0）で終わってください';
    if (!s.every(q => q.pts[0][1] >= q.pts[n - 1][1])) return 'secs の pts は、前（z の大きい側）から後ろへ並べてください（逆向きです）';
    return null;
  }
  for (const q of s) for (const k of ['w', 'f', 'b', 'n']) if (q[k] !== undefined && !(num(q[k]) && q[k] >= 0)) return `secs の ${k} は 0 以上の数値です`;
  if ((p.segments ?? 24) * (p.steps ?? 4) * (s.length - 1) * 2 > LOFT_TRIS) return '断面をつなぐ形が細かすぎます。segments か steps を減らしてください';
  return null;
}
const vec = v => Array.isArray(v) && v.length === 3 && v.every(num);
/** 形態ごとの見た目 forms の、直す所（無ければ null） */
function badForms(f) {
  if (typeof f !== 'object' || Array.isArray(f)) return 'forms は { "2": { ... } } の形です';
  for (const [n, o] of Object.entries(f)) {
    if (!/^[1-9]$/.test(n) || +n > FORM_MAX) return `forms の形態の番号は 2〜${FORM_MAX} です（${JSON.stringify(n)}）`;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return `forms の "${n}" は { p, r, hide, color } のオブジェクトです`;
    const ng = Object.keys(o).find(k => !['p', 'r', 'hide', 'color'].includes(k)); if (ng) return `forms の "${n}" に書けるのは p・r・hide・color です（${ng}）`;
    if (n === '1' && (o.p || o.r || o.color)) return 'forms の "1" に書けるのは hide だけです（形態 1 の形は pos・rot で書きます）';
    for (const k of ['p', 'r']) if (o[k] != null && !vec(o[k])) return `forms の ${k} は [x, y, z] の 3 つの数値です`;
    if (o.hide != null && typeof o.hide !== 'boolean') return 'forms の hide は true か false です';
    if (o.color != null && !/^#[0-9a-fA-F]{6}$/.test(o.color)) return 'forms の color は "#rrggbb" の形です';
  }
  return null;
}
/** ジョイント joint（1 つか並び）の、直す所（無ければ null） */
function badJoint(v) {
  const list = Array.isArray(v) ? v : [v];
  if (!list.length || list.length > 8) return 'joint は 1〜8 個です';
  for (const j of list) {
    if (!j || typeof j !== 'object' || typeof j.id !== 'string' || !j.id) return 'joint には id（"j1" のような名前）が要ります';
    if (!(j.type in JOINT_KIND)) return `joint の type は ${Object.keys(JOINT_KIND).join(' / ')} のどれかです`;
    if (!vec(j.at)) return 'joint の at は軸の点 [x, y, z] です';
    if (!['x', 'y', 'z'].includes(j.axis)) return 'joint の axis は "x"・"y"・"z" のどれかです';
    if (!j.v || typeof j.v !== 'object' || Array.isArray(j.v) || !Object.entries(j.v).length || !Object.entries(j.v).every(([n, a]) => /^[2-9]$/.test(n) && +n <= FORM_MAX && num(a))) return 'joint の v は { "2": 形態 2 での角度（度）か距離 } の形です';
    for (const k of ['min', 'max']) if (j[k] != null && !num(j[k])) return `joint の ${k} は数値です`;
  }
  return null;
}
// keeps the parts the editor can build; every rejected one gets a reason the AI can fix
export function checkAiParts(list) {
  const ok = [], errors = [], unknown = new Set();
  list.forEach((p, i) => {
    const bad = m => { errors.push(`${i + 1} 番目の部品${typeof p?.name === 'string' ? `「${p.name}」` : ''}: ${m}`); };
    if (!p || typeof p !== 'object' || Array.isArray(p)) return bad('{ } のオブジェクトではありません');
    for (const k of Object.keys(p)) if (!(k in FIELDS)) unknown.add(k);
    const kind = p.kind ?? 'extrude';
    if (!KINDS.includes(kind)) return bad(`kind は "extrude" / "lathe" / "loft" / "bellows"（か、頭ジェネレーターの "hull"）です（${JSON.stringify(p.kind)}）`);
    if (p.op !== undefined && p.op !== 'add' && p.op !== 'sub') return bad(`op は "add" か "sub" です（${JSON.stringify(p.op)}）`);
    // 引く部品は、書き出し（xsengine.js）がそのまま使える形だけ
    if (p.op === 'sub' && (kind === 'loft' || kind === 'bellows' || p.arc || p.mirrorZ)) return bad('引く部品（op: "sub"）に使えるのは extrude と lathe だけで、arc と mirrorZ は使えません');
    if (kind === 'loft') {
      const why = badSecs(p); if (why) return bad(why);
    } else if (kind === 'bellows') {
      for (const k of ['rOut', 'rIn', 'len']) if (!num(p[k])) return bad(`蛇腹（bellows）には ${k} の数値が要ります`);
      if (p.rIn > p.rOut) return bad('rIn（谷の半径）は rOut（山の半径）以下です');
    } else if (kind === 'hull') {
      const pl = p.planes;
      if (!Array.isArray(pl) || pl.length < 4 || pl.length > 96 || !pl.every(q => Array.isArray(q) && (q.length === 4 || q.length === 5) && q.every(Number.isFinite))) return bad('planes は [[nx, ny, nz, d, 面取り?], ...] の 4〜96 個の数値の組です');
    } else {
    const pts = p.pts, need = kind === 'extrude' ? 3 : 2;
    if (!Array.isArray(pts) || !pts.every(q => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite))) return bad('pts は [[x, y], ...] の数値の組の一覧です');
    if (pts.length < need || pts.length > 128) return bad(`pts の点が ${pts.length} 個です（${need}〜128 個）`);
    }
    for (const [k, [lo, hi]] of Object.entries(RANGES))
      if (p[k] !== undefined && !(Number.isFinite(p[k]) && p[k] >= lo && p[k] <= hi)) return bad(`${k} は ${lo}〜${hi} の数値です（${JSON.stringify(p[k])}）`);
    for (const k of ['pos', 'rot', 'scl', 'arrayStep'])
      if (p[k] !== undefined && !(Array.isArray(p[k]) && p[k].length === 3 && p[k].every(Number.isFinite))) return bad(`${k} は [x, y, z] の 3 つの数値です`);
    if (p.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(p.color)) return bad(`color は "#rrggbb" の形です（${JSON.stringify(p.color)}）`);
    if (p.bone !== undefined && !(p.bone in BONE_CHOICES)) return bad(`bone は ${Object.keys(BONE_CHOICES).join(' / ')} のどれかです`);
    if (p.pivot !== undefined && !(p.pivot in PIVOT_CHOICES)) return bad(`pivot は ${Object.keys(PIVOT_CHOICES).join(' / ')} のどれかです`);
    for (const k of ['mirror', 'mirrorZ', 'blockout', 'team', 'gun', 'noHit', 'noHeight']) if (p[k] !== undefined && p[k] !== null && typeof p[k] !== 'boolean') return bad(`${k} は true か false です`);
    if (p.glow !== undefined && p.glow !== null && typeof p.glow !== 'boolean') return bad('glow は true か false です');
    if (p.arc && kind !== 'extrude') return bad('arc は押し出し（extrude）の部品だけに使えます');
    if (p.mouth !== undefined && p.mouth !== null && !(p.mouth in MOUTH_NODE)) return bad(`mouth は ${Object.keys(MOUTH_NODE).join(' / ')} のどれかです`);
    if (p.mouthN !== undefined && p.mouthN !== null && !(Number.isInteger(p.mouthN) && p.mouthN >= 1 && p.mouthN <= 99)) return bad('mouthN は 1〜99 の整数です');
    if (p.bendJoint !== undefined && p.bendJoint !== null && !(BEND_TO.includes(p.bendJoint.to) && num(p.bendJoint.w) && p.bendJoint.w > 0)) return bad(`bendJoint は { "to": ${BEND_TO.join(' / ')} のどれか, "w": 幅 } です`);
    if (p.op === 'sub' && (p.forms || p.joint || p.jt)) return bad('引く部品（op: "sub"）は、変形・ジョイントに使えません（削られる部品の方に書くと、穴も一緒に動きます）');
    if (p.forms != null) { const why = badForms(p.forms); if (why) return bad(why); }
    if (p.joint != null) { const why = badJoint(p.joint); if (why) return bad(why); }
    if (p.jt != null && typeof p.jt !== 'string') return bad('jt は、つながるジョイントの id です');
    for (const k of ['side', 'top']) {
      const v = p[k];
      if (v === undefined || v === null) continue;
      if (kind !== 'extrude') return bad(`${k} は押し出し（extrude）の部品だけに使えます`);
      if (!Array.isArray(v) || !v.every(q => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite)) || v.length < 3 || v.length > 128)
        return bad(`${k} は [[${k === 'side' ? 'z, y' : 'x, z'}], ...] の 3〜128 個の数値の組です`);
    }
    ok.push({ ...p, name: String(p.name ?? '部品').slice(0, 60) });
  });
  // ジョイントのつながり：id は 1 つずつ、つながる先があり、輪にならない
  const ids = ok.flatMap(p => jointsOn(p).map(j => j.id));
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) errors.push(`ジョイントの id「${id}」が 2 つ以上あります（1 つずつ違う名前に）`);
  for (const p of ok) {
    if (!p.jt) continue;
    const why = !jointById(ok, p.jt) ? `jt「${p.jt}」のジョイントがありません` : jointById(ok, p.jt).it === p ? '自分のジョイントにつながっています' : jointAncestors(ok, p) == null ? 'ジョイントのつながりが輪になっています' : null;
    if (why) { errors.push(`部品「${p.name}」: ${why}`); p.jt = null; }
  }
  return { ok, errors, unknown: [...unknown] };
}

// ---- 機体ぜんたいの決まり（部品のほかに、機体の JSON のいちばん外に書く物）：tires タイヤ・drive 足回り・forms 形態の使い方・decals 貼る文字 ----
export const DECALS_MAX = 32, TIRES_MAX = 8;
const DRIVE_KEYS = ['wheels', 'legs', 'track'];
/** AI の答え model から取り出す → { extra（無ければ null）, errors }。誤りのある物は外して、理由を付ける */
export function readExtra(model) {
  const errors = [], extra = {}, inRange = (v, lo, hi) => v === undefined || (num(v) && v >= lo && v <= hi);
  const listOf = (k, word) => { const v = model[k]; if (v == null) return []; if (!Array.isArray(v)) { errors.push(`${k} は ${word}の一覧です`); return []; } return v; };
  const tires = listOf('tires', 'タイヤ').filter((t, i) => {
    const why = !t || !vec(t.pos) ? 'pos（車輪の真ん中 [x, y, z]）が要ります' : !inRange(t.r, 0.05, 1) ? 'r（半径）は 0.05〜1 です' : !inRange(t.w, 0.03, 1) ? 'w（幅）は 0.03〜1 です'
      : !inRange(t.teeth, 5, 24) ? 'teeth（溝の山の数）は 5〜24 です' : !inRange(t.groove, 0.005, 0.2) || (t.groove ?? 0.032) > (t.r ?? 0.25) * 0.4 ? 'groove（溝の深さ）は 0.005〜0.2 で、半径の 4 割までです' : !inRange(t.rows, 1, 4) ? 'rows（幅の列の数）は 1〜4 です' : !inRange(t.spokes, 3, 10) ? 'spokes（ホイールの腕の数）は 3〜10 です'
      : ['rim', 'spoke'].some(k => t[k] !== undefined && !/^#[0-9a-fA-F]{6}$/.test(t[k])) ? 'rim・spoke は "#rrggbb" の色です' : null;
    if (why) errors.push(`${i + 1} 番目のタイヤ: ${why}`);
    return !why;
  });
  if (tires.length) extra.tires = tires.map(t => ({ ...t, mirror: t.mirror ?? Math.abs(t.pos[0]) > 1e-6 }));
  { const n = tires.reduce((a, t) => a + (extra.tires && (t.mirror ?? Math.abs(t.pos[0]) > 1e-6) ? 2 : 1), 0); if (n > TIRES_MAX) errors.push(`タイヤは左右を合わせて ${TIRES_MAX} 本までです（${n} 本あります）`); }
  if (model.drive != null) {
    const d = typeof model.drive === 'string' ? { 1: model.drive } : model.drive;
    if (typeof d !== 'object' || Array.isArray(d) || !Object.entries(d).length || !Object.entries(d).every(([n, v]) => /^[1-9]$/.test(n) && +n <= FORM_MAX && DRIVE_KEYS.includes(v))) errors.push(`drive は ${DRIVE_KEYS.join(' / ')} のどれか、または { "1": "wheels", "2": "legs" } のように形態ごとに書きます`);
    else extra.drive = d;
  } else if (tires.length) extra.drive = { 1: 'wheels' };
  if (model.forms != null) {
    const out = {};
    if (typeof model.forms !== 'object' || Array.isArray(model.forms)) errors.push('forms は { "2": { "when": [...], "kind": ... } } の形です');
    else for (const [n, f] of Object.entries(model.forms)) {
      if (!/^[2-9]$/.test(n) || +n > FORM_MAX || !f || typeof f !== 'object') { errors.push(`forms の形態の番号は 2〜${FORM_MAX} です（${n}）`); continue; }
      const when = f.when == null ? null : [f.when].flat(), ng = (when ?? []).filter(k => !(k in FORM_WHEN));
      if (ng.length) errors.push(`forms の "${n}" の when に知らない条件があります（${ng.join('・')}）。使えるのは ${Object.keys(FORM_WHEN).join(' / ')} です`);
      if (f.kind != null && !(f.kind in FORM_KIND)) errors.push(`forms の "${n}" の kind は ${Object.keys(FORM_KIND).join(' / ')} のどれかです`);
      out[n] = { ...(when ? { when: when.filter(k => k in FORM_WHEN) } : {}), ...(f.kind in FORM_KIND ? { kind: f.kind } : {}) };
    }
    if (Object.keys(out).length) extra.forms = out;
  }
  const decals = listOf('decals', '貼る文字').filter((d, i) => {
    const why = !d || typeof d.text !== 'string' || !d.text.trim() || d.text.length > 24 ? 'text（1〜24 文字）が要ります' : !vec(d.pos) ? 'pos（貼る場所 [x, y, z]）が要ります' : !vec(d.dir) || Math.hypot(...d.dir) < 1e-6 ? 'dir（面の向き [x, y, z]）が要ります'
      : !inRange(d.size, 0.01, 2) ? 'size（文字ぜんたいの幅）は 0.01〜2 です' : d.rot !== undefined && !num(d.rot) ? 'rot は角度（度）です' : d.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(d.color) ? 'color は "#rrggbb" の形です' : null;
    if (why) errors.push(`${i + 1} 番目の貼る文字: ${why}`);
    return !why;
  });
  if (decals.length > DECALS_MAX) errors.push(`貼る文字は ${DECALS_MAX} 個までです`);
  if (decals.length) extra.decals = decals.slice(0, DECALS_MAX);
  return { extra: Object.keys(extra).length ? extra : null, errors };
}
/** タイヤの指定 → 部品の並び（カタログのタイヤと同じ作り方：parts/free/tires.js。付く骨は「タイヤ」） */
export const tireParts = extra => (extra?.tires ?? []).flatMap(t => tire({ at: t.pos, r: t.r ?? 0.25, n: Math.round(t.teeth ?? 12), d: t.groove ?? (t.r ?? 0.25) * 0.13, w: 0.6, rows: Math.round(t.rows ?? 2), W: t.w ?? 0.22, spokes: Math.round(t.spokes ?? 5), more: { mirror: t.mirror !== false } })
  .map(p => ({ ...p, ...(p.name === 'ホイール' && t.rim ? { color: t.rim } : {}), ...(p.name === 'ホイールの腕' && t.spoke ? { color: t.spoke } : {}) })));
/** 部品・機体の決まりが使う形態の数（1〜FORM_MAX） */
export const formsOf = (list, extra = null) => Math.max(1, ...list.flatMap(p => [...Object.keys(p.forms ?? {}), ...jointsOn(p).flatMap(j => Object.keys(j.v ?? {}))]).map(Number), ...Object.keys(extra?.forms ?? {}).map(Number));

// ---- ジョイント：AI の書き方（at はパーツの座標）⇔ ブロックの持ち方（at は付け根のブロックの真ん中から。v2-joints.js） ----
const centerOf = pc => boxOf(pc).getCenter(new THREE.Vector3());
const r5 = v => Math.round(v * 1e5) / 1e5;
/** AI の書き方のブロック（blockOf の後）を、エディタの持ち方に直し、つながるブロックの形態のずれを出す（書き換える） */
export function settleJoints(pieces) {
  for (const pc of pieces) for (const j of jointsOn(pc)) {
    const c = centerOf(pc), vs = Object.values(j.v ?? {}), [lo, hi] = JOINT_RANGE[j.type];
    j.at = j.at.map((v, k) => r5(v - c.getComponent(k)));
    j.min ??= Math.min(lo, ...vs); j.max ??= Math.max(hi, ...vs);
  }
  for (const pc of pieces) for (const k of AI_MOVE_KEYS) if (pc[k] == null) delete pc[k];
  if (pieces.some(pc => pc.joint || pc.jt)) syncBlockJoints(pieces, formsOf(pieces), centerOf, formDelayOf, FORM_DELAY_MAX);
  return pieces;
}
/** 部品の並びの、変形・ジョイントをエディタの持ち方に直した写し（機体にする時） */
export function settledParts(list) {
  if (!list.some(p => p.joint || p.jt || p.forms)) return list;
  const pcs = settleJoints(list.map(blockOf));
  return list.map((p, i) => { const { joint, jt, forms, ...rest } = p, pc = pcs[i]; return { ...rest, ...(pc.joint ? { joint: pc.joint } : {}), ...(pc.jt ? { jt: pc.jt } : {}), ...(pc.forms ? { forms: pc.forms } : {}), ...(pc.formDelay ? { formDelay: pc.formDelay } : {}) }; });
}
/** settledParts の逆（機体のブロック pieces と、その部品の並び parts）：ジョイントの点をパーツの座標に戻し、ジョイントで決まる形態のずれを外す */
export const unsettledParts = (pieces, parts) => parts.map((p, i) => {
  const out = { ...p }, pc = pieces[i];
  if (pc.joint) { const c = centerOf(pc).toArray(), js = jointsOn(pc).map(j => ({ ...structuredClone(j), at: j.at.map((v, k) => r5(v + c[k])) })); out.joint = js.length === 1 ? js[0] : js; }
  if (pc.jt && pc.forms) { out.forms = Object.fromEntries(Object.entries(structuredClone(pc.forms)).map(([n, { p: _p, r: _r, ...f }]) => [n, f]).filter(([, f]) => Object.keys(f).length)); if (!Object.keys(out.forms).length) delete out.forms; }
  return out;
});

/** AI の部品の並び → xsengine.js が読む部品（書き出しと同じ変換：断面をつなぐ形・蛇腹・円状に曲げた形・前後ミラーは三角形にする）。
 *  extra：機体ぜんたいの決まり（タイヤ）、form：形態（2 からは、その形態の見た目にした物）。
 *  part.aiIdx = 元の並びの番号（三角形にしたミラー・繰り返しは写しごとに 1 個になる。タイヤは list.length から先） */
export function engineParts(list, extra = null, form = 1) {
  let def = freeDef('·ai·engine', 'AI', [...list, ...tireParts(extra)].map((p, aiIdx) => ({ ...p, aiIdx })));
  settleJoints(def.pieces);
  if (form > 1 || def.pieces.some(pc => pc.forms?.[1]?.hide)) def = bakeForm({ userParts: { x: def } }, form, boxOf).userParts.x;
  return freeParts(def, { mov: [0, 0, 0], rot: [0, 0, 0], scal: [1, 1, 1] }, freeShapes);
}
/** 平らな正面向きの面に作られた左右の目（光る部品）の名前。上から見て、いちばん広い前の面が耳の側へ EYE_YAW 度以上回っていない物
 *  （tools/eyeflattest.mjs と同じ決まり [依頼主 2026-10-05「二度と水平面に目を作るな」]）。headOnly：付く骨が頭の部品だけを見る */
const EYE_YAW = 15;
export function flatEyes(list, headOnly = true) {
  const def = freeDef('·ai·eyes', 'AI', list), tracked = isTrackedSet(def.pieces), out = new Set();
  for (const pc of def.pieces) {
    if ((pc.op ?? 'add') !== 'add' || !isGlowPart(pc) || (headOnly && groupOfPart(pc, tracked) !== 'head')) continue;
    for (const g of instGeosOf(def, pc)) {
      g.computeBoundingBox(); const b = g.boundingBox, cx = (b.min.x + b.max.x) / 2;
      if (b.min.x < 1e-4 && b.max.x > -1e-4) continue;   // 中心をまたぐ目（モノアイ・1 本のバイザー）
      const t = g.index ? g.toNonIndexed() : g, a = t.attributes.position, A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), faces = new Map();
      for (let i = 0; i < a.count; i += 3) {
        A.fromBufferAttribute(a, i); B.fromBufferAttribute(a, i + 1).sub(A); C.fromBufferAttribute(a, i + 2).sub(A); B.cross(C);
        const area = B.length(); if (area < 1e-12) continue; B.divideScalar(area);
        if (B.z < 0.5) continue;
        const k = B.toArray().map(v => v.toFixed(2)).join(), f = faces.get(k) ?? { area: 0, x: B.x, z: B.z }; f.area += area; faces.set(k, f);
      }
      const top = [...faces.values()].sort((x, y) => y.area - x.area)[0];
      if (top && Math.atan2(Math.sign(cx) * top.x, top.z) * 180 / Math.PI < EYE_YAW) out.add(pc.name);
    }
  }
  return [...out];
}
/** 貼る文字 d を貼る面を探す：pos の外（dir の側）から面へ向かって見て、pos にいちばん近い面。meshes：{ mesh, name }。{ 当たり（Raycaster）, 向き, 隠す部品 }、無ければ null */
const ray = new THREE.Raycaster();
export function aimDecal(d, meshes, flip = false) {
  const s = flip ? -1 : 1, at = new THREE.Vector3(d.pos[0] * s, d.pos[1], d.pos[2]), n = new THREE.Vector3(d.dir[0] * s, d.dir[1], d.dir[2]).normalize();
  ray.set(at.clone().addScaledVector(n, 3), n.clone().negate());
  const hits = ray.intersectObjects(meshes.filter(m => !d.part || m.name === d.part).map(m => m.mesh), false).filter(h => h.face);
  const best = hits.map(h => ({ h, far: h.point.distanceTo(at) })).sort((a, b) => a.far - b.far)[0];
  if (!best || best.far >= 0.25) return null;
  // cover：その面のすぐ前（0.15 以内）に重なっていて、貼った文字を隠す部品の名前
  const front = ray.intersectObjects(meshes.map(m => m.mesh), false).find(h => h.object !== best.h.object && best.h.distance - h.distance > 0.004 && best.h.distance - h.distance < 0.15);
  return { hit: best.h, dir: ray.ray.direction.clone(), cover: front ? meshes.find(m => m.mesh === front.object).name || '別の部品' : null };
}
/** 動かした後の部品（after：XS.doc().parts、before と同じ並び）の位置のずれを、元の並び list に写す */
export function movedList(list, before, after) {
  const out = list.map(p => ({ ...p })), seen = new Set();
  before.forEach((p, i) => {
    if (p.aiIdx >= list.length || seen.has(p.aiIdx)) return;   // （写しのうち 1 個め：元の部品その物）
    seen.add(p.aiIdx);
    const d = after[i].pos.map((v, k) => v - p.pos[k]);
    if (d.some(v => Math.abs(v) > 1e-9)) out[p.aiIdx].pos = (list[p.aiIdx].pos ?? [0, 0, 0]).map((v, k) => v + d[k]);
  });
  return out;
}

/** The model in the spec's format, for the AI to fix (parts: the engine's document). Values equal to the defaults are
 *  left out and numbers rounded, one part per line. */
export function modelJson(parts, ai = '', format = 'xs-editor-model', extra = null) {
  const round = v => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : Array.isArray(v) ? v.map(round) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v);
  const lines = parts.filter(p => p.kind !== 'mesh' && p.kind !== 'tri').map(d => {
    const out = { name: d.name };
    for (const k of Object.keys(FIELDS)) {
      if (k === 'name') continue;
      const v = round(d[k] ?? FIELDS[k]);
      if (k === 'pts' ? !['hull', 'loft', 'bellows'].includes(d.kind) : k === 'len' || k === 'rOut' || k === 'rIn' ? d.kind === 'bellows' : JSON.stringify(v) !== JSON.stringify(FIELDS[k])) out[k] = v;
    }
    return '    ' + JSON.stringify(out);
  });
  const head = { format, version: 1, ai: ai || undefined }, more = Object.entries(extra ?? {}).map(([k, v]) => `,\n  ${JSON.stringify(k)}: ${JSON.stringify(round(v))}`).join('');
  return JSON.stringify(head, null, 2).replace(/\n}$/, () => `${more},\n  "parts": [\n${lines.join(',\n')}\n  ]\n}`);
}
