// 「AI で作る」の中身のうち、画面を持たない所：AI の答え（文章）から機体の JSON を取り出す、その部品が作れる形かを調べる、
// 今の機体を AI に渡す形（仕様 ai.md の形）の JSON にする。機体エディタ 1（index.html）の同じ処理を取り出したもの。
import { DEFAULTS, PIVOT_CHOICES, MOUTH_NODE } from './xsengine.js';
import { BONE_CHOICES, freeDef, freeParts } from './freeparts.js';
import { freeShapes } from './partgeo.js';

// パーツエディタの形のうち、xsengine.js の部品に無い項目（partgeo.js が形にする）の既定値。AI の仕様 ai.md・ai-part.md の表と同じ
const SHAPES = { mirrorZ: false, arc: 0, arcC: 0, secs: null, steps: 4, rings: 10, rOut: 0.05, rIn: 0.04, len: 0.15, bend: 0, bendDir: 0, ringN: 2, ringSteps: 3, capA: 0, capB: 0, capR: 1.12 };
/** AI が書ける形の項目（パーツ 1 つを作るとき、ブロックへ写す項目） */
export const AI_SHAPE_KEYS = Object.keys(SHAPES);
const FIELDS = { ...DEFAULTS, ...SHAPES };
const KINDS = ['extrude', 'lathe', 'loft', 'bellows', 'hull'];
const BEND_TO = ['torso', 'hips', 'arm', 'fore', 'leg', 'shin', 'foot'];

// The AI's answer, as pasted: the JSON may sit in a code block or between sentences, come in two messages
// (「続き」), be cut off, or carry what chat AIs like to add: comments, trailing commas, curly quotes, True/None.
export class AiTextError extends Error {}
// JS-ish text -> JSON text: strings are kept (single quotes become double), comments dropped, then outside
// strings: trailing commas, bare keys and Python literals fixed
function lenientJson(src) {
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
  arc: [0, 1], arcC: [-5, 5], steps: [1, 12], rings: [1, 40], rOut: [0.001, 5], rIn: [0.001, 5], len: [0.001, 10], bend: [-270, 270], bendDir: [-360, 360], ringN: [0.6, 12], ringSteps: [2, 8], capA: [0, 5], capB: [0, 5], capR: [1, 3] };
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
    if (p.bendJoint !== undefined && p.bendJoint !== null && !(BEND_TO.includes(p.bendJoint.to) && num(p.bendJoint.w) && p.bendJoint.w > 0)) return bad(`bendJoint は { "to": ${BEND_TO.join(' / ')} のどれか, "w": 幅 } です`);
    for (const k of ['side', 'top']) {
      const v = p[k];
      if (v === undefined || v === null) continue;
      if (kind !== 'extrude') return bad(`${k} は押し出し（extrude）の部品だけに使えます`);
      if (!Array.isArray(v) || !v.every(q => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite)) || v.length < 3 || v.length > 128)
        return bad(`${k} は [[${k === 'side' ? 'z, y' : 'x, z'}], ...] の 3〜128 個の数値の組です`);
    }
    ok.push({ ...p, name: String(p.name ?? '部品').slice(0, 60) });
  });
  return { ok, errors, unknown: [...unknown] };
}

/** AI の部品の並び → xsengine.js が読む部品（書き出しと同じ変換：断面をつなぐ形・蛇腹・円状に曲げた形・前後ミラーは三角形にする）。
 *  part.aiIdx = 元の並びの番号（三角形にしたミラー・繰り返しは写しごとに 1 個になる） */
export function engineParts(list) {
  return freeParts(freeDef('·ai·engine', 'AI', list.map((p, aiIdx) => ({ ...p, aiIdx }))), { mov: [0, 0, 0], rot: [0, 0, 0], scal: [1, 1, 1] }, freeShapes);
}
/** 動かした後の部品（after：XS.doc().parts、before と同じ並び）の位置のずれを、元の並び list に写す */
export function movedList(list, before, after) {
  const out = list.map(p => ({ ...p })), seen = new Set();
  before.forEach((p, i) => {
    if (seen.has(p.aiIdx)) return;   // （写しのうち 1 個め：元の部品その物）
    seen.add(p.aiIdx);
    const d = after[i].pos.map((v, k) => v - p.pos[k]);
    if (d.some(v => Math.abs(v) > 1e-9)) out[p.aiIdx].pos = (list[p.aiIdx].pos ?? [0, 0, 0]).map((v, k) => v + d[k]);
  });
  return out;
}

/** The model in the spec's format, for the AI to fix (parts: the engine's document). Values equal to the defaults are
 *  left out and numbers rounded, one part per line. */
export function modelJson(parts, ai = '', format = 'xs-editor-model') {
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
  const head = { format, version: 1, ai: ai || undefined };
  return JSON.stringify(head, null, 2).replace(/\n}$/, `,\n  "parts": [\n${lines.join(',\n')}\n  ]\n}`);
}
