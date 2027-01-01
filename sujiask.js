// スジボリの「AI におまかせ」の、AI への頼み方（訳さない：AI が読む文章）と、答えの読み取り。絵と画面は v2-sujiai.js [依頼主 2027-01-01「AIを使うとサクっといけるように」]
import { lenientJson } from './aiparts.js';
import { STENCILS } from './suji-stencils.js';

/** 型の、実際に描かれる範囲（型の座標。lo〜hi） */
export const extentOf = s => { const p = [...(s.lines ?? []).flatMap(l => l.pts), ...(s.fills ?? []).flat()], f = (k, g) => g(...p.map(q => q[k])); return { lo: [f(0, Math.min), f(1, Math.min)], hi: [f(0, Math.max), f(1, Math.max)] }; };
export const LINES = { '細い': 0.003, '普通': 0.0045, '太い': 0.007 };   // [独自]
export const AMOUNT = { few: ['少なめ', '4〜6 個'], mid: ['ふつう', '8〜12 個'], many: ['多め', '14〜20 個'] };   // [独自]
export const VIEW_NAME = { front: '正面', back: '背面', left: '機体の左側面。絵の左が前', right: '機体の右側面。絵の右が前', top: '真上。絵の下が前' };
const WHAT = { line: 'まっすぐな 1 本線。面を割る基本の線。rot で向きを変える', line2: '並んだ 2 本の直線', dot: '塗った丸い穴', circle: '丸い溝', circle2: '二重丸', screwp: 'ねじの頭', rect: '四角い板の継ぎ目', slot: '両端の丸い細長い穴', step: '段のある 1 本線。装甲の継ぎ目', branch: '1 本が 2 本に分かれる線。広い面を 3 つに割る', twin: '並んだ 2 本の段。見せ場の継ぎ目', notch: '途中が凹む線。板の合わせ目', corner: '角を落とした L 字が 2 重。板の隅に沿わせる（開いた側は右上。rot で回す）',
  hatch: '点検用の四角い蓋', hexa: 'ねじ穴付きの長い六角の板', trap: '台形の板。胸や腰の真ん中', holes: '小さな丸穴が 4 × 2', vents: '斜めにずれた 4 本の放熱の溝', hazard: '線と、斜めの短い刻み', comb: '短い縦の刻みの並び。縁のそば' };
const typeText = () => STENCILS.map(s => { const e = extentOf(s); return `- "${s.id}"（${s.name}）：${WHAT[s.id] ?? '見本のとおり'}。${e.hi[1] - e.lo[1] < 0.05 ? '横だけの線（h は使わない）' : `横 : 縦 = ${((e.hi[0] - e.lo[0]) / (e.hi[1] - e.lo[1])).toFixed(1)} : 1`}`; }).join('\n');

/** 頼み方。o：{ name パーツの名前, cat 部位, views [{ id, name, areas }], symmetric, wish, amount, now 今ある型 } */
export function sujiAsk(o) {
  return `添えた絵は、人型ロボットの装甲パーツ「${o.name}」（部位：${o.cat}）です。この表面に「スジボリ」（プラモデルの装甲に彫る、細い溝のもよう）を入れて、のっぺりした面を、作り込まれた機械に見せたいです。どこに、どの型を、どの大きさで置くかを決めて、JSON だけで答えてください。

## 絵の見方
- 同じパーツを ${o.views.length} 方向から見た絵です：${o.views.map(v => `"${v.id}"（${v.name}）`).join('、')}。
- どの絵にも同じ目盛りの方眼があります。x は右へ、y は上へ増え、絵の真ん中が (0, 0) です。
- 下の段に、使える型の見本が並んでいます。

## 使える型（type）
${typeText()}

## 平らな面（ここに置くと、きれいに入ります）
${o.views.map(v => `"${v.id}"\n${v.areas.map(a => `- x ${a.x0}〜${a.x1}、y ${a.y0}〜${a.y1}、真ん中 (${a.cx}, ${a.cy})：${a.name}${a.slant ? '（斜めの面）' : ''}`).join('\n') || '- （広い面なし）'}`).join('\n')}

## 答えの形
\`\`\`json
{ "stamps": [
  { "view": "${o.views[0].id}", "x": 18, "y": 12, "type": "corner", "w": 16, "h": 14, "rot": 0, "line": "普通" }
] }
\`\`\`
- view：どの絵か。x・y：型の真ん中（その絵の目盛り）。w・h：溝の横と縦の幅（目盛り。h を書かなければ元の形のまま）。
- rot：回す角度（度。絵の上で反時計回りがプラス）。line："細い"・"普通"・"太い"。
- 書いてもよい物：cut "box"（垂直。ふつうはこれ）・"trap"・"v"、ink 墨の色 "#rrggbb"（書かなければパーツの色を暗くした色）、through true（裏まで抜く穴。頼まれた時だけ）。
${o.symmetric ? '- 左右対称に彫ります：front・back・top では x がプラスの側だけを書いてください。反対側はエディタが写します。left に書いた物は、右側面にも写ります。片側だけにしたい型には "mirror": false を付けます。' : '- このパーツは左右対称ではありません。見えている所に、そのまま書いてください。'}

## 良いスジボリにする決まり
- 型は ${AMOUNT[o.amount][1]}${o.symmetric ? '（写す前の数）' : ''}。いちばん広い面と、正面から見える所を先に。
- 型どうしを重ねない。間を目盛り 2 以上あける。
- まず大きな線（step・branch・twin・notch）で、広い面を 2〜3 枚の板に割る。線は面の端から端まで届く長さ（w を面の幅と同じか、少し大きく）にする。面からはみ出した所は、エディタが自動で切ります。途中で終わる線は、継ぎ目に見えません。
- 次に、割った板の隅や真ん中に、小さな物（corner・hatch・holes・vents・comb など）を添える。大きさは、置く板の 3〜5 割。同じ面に 2 つまで。
- 全部の面を埋めず、何も無い広い所も残す。
- 線は、面の縁に沿わせるか、隣の面の線とつながる高さに置く。同じ型を同じ向きで並べすぎない。
${o.wish ? `\n## 頼んだ人の希望（上の決まりより大事）\n${o.wish}\n` : ''}${o.now?.length ? `\n## 今入っている型（絵にも出ています）\n${JSON.stringify(o.now)}\n新しい答えは、この一覧と入れ替わります。残したい物も全部書いてください。一覧に無い溝が絵に出ていたら、それは人が彫った物で、そのまま残ります（重ねない）。\n` : ''}`;
}

export class SujiAnswerError extends Error {}
/** 答えの文章 → 型の並び */
export function readSujiAnswer(text) {
  if (/添えた絵は、人型ロボットの装甲パーツ/.test(text)) throw new SujiAnswerError('貼り付けたのは「頼み方」です。これを AI に送り、返ってきた答えをここに貼ってください');
  const tries = [...text.matchAll(/```[a-zA-Z]*\s*\n?([\s\S]*?)```/g)].map(m => m[1]), cut = (a, z) => { const i = text.indexOf(a), j = text.lastIndexOf(z); if (i >= 0 && j > i) tries.push(text.slice(i, j + 1)); };
  cut('{', '}'); cut('[', ']');
  for (const t of tries) for (const s of [t, lenientJson(t)]) { let d; try { d = JSON.parse(s); } catch { continue; } const l = Array.isArray(d) ? d : d?.stamps; if (Array.isArray(l) && l.some(x => x && typeof x === 'object' && 'type' in x)) return l.filter(x => x && typeof x === 'object'); }
  throw new SujiAnswerError(/stamps|"type"/.test(text) ? '答えを読めません。途中で切れていないか確かめて、AI の答えをまるごと貼ってください' : '答えが見つかりません。AI の答えを { から } までまるごと貼ってください');
}
