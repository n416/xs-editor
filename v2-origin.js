// 自分のパーツの出どころ（だれの、どの機体から来たか）と、使い方の許可の言葉。
// [依頼主 2026-12-14 #機体モデラーの工場「このパーツはシェア可能、どこまで可能か 設定できるようにする」; 記録の形 独自]
//
// 出どころは自分のパーツ def.by に持つ：by = [鎖, …]。鎖 = [だれかの手, …]（古い順。統合したパーツは鎖が 2 本以上）。1 つの手：
//   m：取った機体の id（みんなの機体）、p：その機体の中のパーツの id、u：その機体の作者の id、n：作者名、t：機体名、
//   h：取った時の形の印（shapeMark）、k: 1 ＝ この人は形を変えずに通しただけ（元の作者の鎖がその前にある）、
//   ed: 1 ＝ 取った後で形を変えた（投稿する時に書く。鎖の最後の手だけ今の形と比べる）、
//   l: 1 ＝ このブラウザにもう同じ形の物があった所へ後から付けた記録（自分が作った物なら「出どころを外す」で外せる）
// 形の無い記録（pieces が無く、ref と by だけ）：投稿する時に付ける、カタログの武器の元の作者（v2.js postDoc）。
// by の無い自分のパーツは、自分で作った物か、この記録ができる前に取った物。
// 使ってよいかは server/central/partperm.ts が投稿の時に決める。ここは記録と見せ方だけ。

/** 使い方の許可の 4 段（番号は server/central/partperm.ts と同じ） */
import { own as ownName } from './words.js';

export const LEVELS = {
  1: { name: '見るだけ', hint: '開いて見るだけ。自分の機体には使えない' },
  2: { name: 'そのままなら使っていい', hint: '形を変えずに自分の機体に付けて、投稿できる（位置・角度・大きさ・色・左右反転は変えてよい）' },
  3: { name: '改変していい', hint: '形を直して自分の機体に付けて、投稿できる' },
  4: { name: '改変した物を配ってもいい', hint: '使った機体や直したパーツから、ほかの人がさらに取って使える' },
};
/** よく使う組み合わせ */
export const PRESETS = [
  { name: 'どうぞご自由に', level: 4, ask: false },
  { name: '使うなら一言ください', level: 3, ask: true },
  { name: '見るだけにしてね', level: 1, ask: false },
];
/** 許可を短い言葉で。p = { level, ask, note, set } */
export const permText = p => `${LEVELS[p.level]?.name ?? ''}${p.ask && p.level > 1 ? '・使う前に一言ほしい' : ''}`;

// 形だけの印：色・質感・名前は入れない（色を変えるのは「そのまま」のうち）。数は 0.0001 に丸め、鍵は並べ替える（同じ形なら、開き直しても同じ印）
const NOT_SHAPE = new Set(['name', 'color', 'metal', 'rough', 'glow', 'team', 'decals']);
const plain = v => {
  if (typeof v === 'number') return Math.round(v * 1e4) / 1e4 || 0;
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).filter(k => !NOT_SHAPE.has(k) && v[k] !== undefined && v[k] !== null && v[k] !== false).sort().map(k => [k, plain(v[k])]));
  return v;
};
export function shapeMark(def) {
  const s = JSON.stringify(plain(def?.pieces ?? []));
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const chainsOf = def => (Array.isArray(def?.by) ? def.by.filter(c => Array.isArray(c) && c.length) : []);
const MAX_HANDS = 8, MAX_CHAINS = 12;
/** サーバーが受け取らない字（models.ts BAD_TEXT）を除いた文字 */
export const safeText = (s, n = 40) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>"'`]/g, '').trim().slice(0, n);

/** みんなの機体 m（{ id, title, user_id, author }）から取ったパーツ def に、出どころを足す。legacy：同じ形の物がもうこのブラウザにあった */
export function stampFrom(def, m, legacy = false) {
  if (typeof m?.user_id !== 'number') return;   // （作者の id を返さない前のサーバー）
  const hand = { m: m.id, p: safeText(def.id, 60), u: m.user_id, n: safeText(m.author), t: safeText(m.title), h: shapeMark(def), ...(legacy ? { l: 1 } : {}) };
  const old = chainsOf(def);
  def.by = old.length ? old.map(c => {
    const last = c[c.length - 1];
    if (last.u === hand.u) return [...c.slice(0, -1), { ...hand, ...(last.k ? { k: 1 } : {}) }];
    const next = [...c, { ...hand, ...(last.ed ? {} : { k: 1 }) }];
    return next.length > MAX_HANDS ? [next[0], ...next.slice(1 - MAX_HANDS)] : next;   // （いちばん元の作者は必ず残す）
  }) : [[hand]];
}
/** 投稿する機体の JSON（写し）の自分のパーツに、取った後で形を変えたかを書く */
export function markEdited(doc) {
  for (const [id, def] of Object.entries(doc.userParts ?? {})) {
    const cs = chainsOf(def); if (!cs.length || !Array.isArray(def.pieces)) continue;   // （形の無い記録は、直していない武器の物）
    const now = shapeMark(def);
    doc.userParts[id] = { ...def, by: cs.map(c => c.map((h, i) => { const { ed, l, ...rest } = h; return (i < c.length - 1 ? ed : h.h !== now) ? { ...rest, ed: 1 } : rest; })) };
  }
  return doc;
}
/** いくつかのパーツを 1 つにまとめた時の出どころ：全部の鎖（同じ物は 1 つ） */
export function joinOrigins(defs) {
  const out = new Map();
  for (const d of defs) for (const c of chainsOf(d)) { const key = c.map(h => `${h.m}/${h.p}`).join('>'); if (!out.has(key)) out.set(key, structuredClone(c)); }
  return [...out.values()].slice(0, MAX_CHAINS);
}
export const setOrigins = (def, by) => { if (by?.length) def.by = by; else delete def.by; };
/** いちばん元の作者（重なりなし）：[{ u, n }] */
export const makersOf = def => [...new Map(chainsOf(def).map(c => [c[0].u, { u: c[0].u, n: c[0].n || '名前なし' }])).values()];
/** 出どころの文：1 本の鎖を 1 行に */
export function originLines(def) {
  const now = chainsOf(def).length ? shapeMark(def) : '';
  return chainsOf(def).map(c => c.map((h, i) => `${h.n ? ownName(h.n) : '名前なし'} さんの「${h.t ? ownName(h.t) : '名前なし'}」${h.k ? '（形はそのまま）' : ''}`).join(' → ') + (c[c.length - 1].h !== now ? ' → 自分で形を変えた' : ''));
}
export const isLegacy = def => chainsOf(def).length > 0 && chainsOf(def).every(c => c.length === 1 && c[0].l);
