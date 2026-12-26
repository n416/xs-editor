// 検索欄の言葉が一覧のどこに当たったかを見せる、1 つの部品：画面に出ている言葉には色、出ていない物（別の言語の名前・設計者・作品の作者など）で当たった行には、その訳を小さく添える
// [依頼主 2026-12-26「検索ワードを入れて出て来たワードにハイライトなり点線矩形なりつかないと、どこでヒットしたのかも分からない」; 色と訳の形 独自]
// 色は CSS Custom Highlight で塗る：DOM を変えないので、行の押す・ドラッグ・折り返しに触らない。塗れない古いブラウザでは色が出ないだけ。
// 機体エディタは単体で公開される（.github/workflows/xs-editor-publish.yml）のでここに置き、ゲームと管理サイトもここを読む（bonenames.js と同じ）。何も読み込まない。
const NAME = "find-hit";
const CSS_TEXT = `::highlight(${NAME}) { background-color: #ffd54a; color: #14181f; }
.find-why.find-why.find-why { display: block; box-sizing: border-box; max-width: 100%; margin: 2px 0 0; padding: 0; font-size: 12px; font-style: normal; font-weight: 400; line-height: 1.45; letter-spacing: 0; text-align: left; white-space: normal; overflow-wrap: anywhere; color: color-mix(in srgb, currentColor 85%, transparent); }`;
/** 言葉と名前を同じ形に：全角の英数字・半角カナ・ローマ数字の 1 文字、大文字小文字（client/src/searchkey.ts と同じ） */
export const foldText = (s) => s.normalize("NFKC").toLowerCase();
const byKey = new Map();
let styled = false;
function style() {
  if (styled) return; styled = true;
  const s = new CSSStyleSheet(); s.replaceSync(CSS_TEXT); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s];
}
const wordsOf = (words, fold) => (Array.isArray(words) ? words : [words]).map((w) => fold(w.trim())).filter(Boolean);
/** 要素（か字の節）1 つの中の、言葉に当たった所。名前が <span> などで割れていても当たる */
function rangesIn(root, words, fold) {
  const at = []; let flat = "";
  const add = (n) => {
    // (濁点の付いた半角カナ「ｶﾞ」は 2 文字で 1 文字「ガ」になるので、一緒にならす)
    for (const m of n.data.matchAll(/[\s\S][\u0300-\u036f\u3099\u309a\uff9e\uff9f]*/gu)) for (const c of fold(m[0]).split("")) { flat += c; at.push([n, m.index, m.index + m[0].length]); }
  };
  if (root.nodeType === 3) add(root);
  else {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (!n.parentElement.closest("select, script, style")) add(n);
  }
  const out = [];
  for (const w of words) for (let i = flat.indexOf(w); i >= 0; i = flat.indexOf(w, i + w.length)) {
    const r = new Range(), a = at[i], b = at[i + w.length - 1];
    r.setStart(a[0], a[1]); r.setEnd(b[0], b[2]); out.push(r);
  }
  return out;
}
/** 色を付け直す。key：一覧ごとの名前か、その一覧の要素（同じ画面に 2 つあってもぶつからない）、els：言葉を探した所だけ（行全体を渡すと、当てていない字まで光る）、
 *  words：言葉（いくつでも。空なら色を消す）、fold：その検索欄が比べる時のならし方 */
export function paintHits(key, els, words, fold = foldText) {
  style();
  if (typeof Highlight === "undefined" || !CSS.highlights) return;
  const ws = wordsOf(words, fold), l = [];
  for (const [k, r] of byKey) if (!r[0].startContainer.isConnected) byKey.delete(k); // (閉じた窓・別のページの一覧)
  if (ws.length) for (const e of els) if (e) l.push(...rangesIn(e, ws, fold));
  if (l.length) byKey.set(key, l); else byKey.delete(key);
  CSS.highlights.set(NAME, new Highlight(...[...byKey.values()].flat()));
}
/** 言葉が、その行の画面に出ている字（shown）に当たらなければ、当たった隠れた字を返す（訳に書く物）。hidden：[字, 訳] の並び */
export function hiddenHit(word, shown, hidden, fold = foldText) {
  const w = fold(word.trim());
  if (!w || shown.some((s) => s && fold(s).includes(w))) return "";
  return hidden.find(([s]) => s && fold(s).includes(w))?.[1] ?? "";
}
/** 出てきた訳の小さな字。中の言葉にも、paintHits に渡せば色が付く */
export function whyHit(text) { style(); const e = document.createElement("span"); e.className = "find-why"; e.textContent = text; return e; }
/** 前の言葉の訳を外す（行を作り直さない一覧で、探し直す前に呼ぶ） */
export const clearWhy = (root) => root.querySelectorAll(".find-why").forEach((e) => e.remove());
