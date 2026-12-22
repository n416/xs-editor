// 言語の仕組み（i18n.js。<head> の <script>）を、部品のファイル（module）から使う入り口。i18n.js の無い所（検査・道具）では、日本語のまま通す。
const W = () => globalThis.XSI18N;
/** 人が付けた名前（機体・パーツ・ブロック・人の名前）：画面に出す時に包む。訳されない。保存・書き出し・比較には使わない */
export const own = s => (W() ? W().own(s) : s);
/** 画面の文を今の言語で（canvas に書く文。ふつうの画面は、日本語のまま入れれば i18n.js が訳す） */
export const t = s => (W() ? W().t(s) : s);
/** 画面の要素の、訳す前の日本語の文 */
export const jaText = el => (W() ? W().jaText(el) : el.textContent);
