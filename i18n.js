// 機体エディタの言語（日本語・English・繁體中文・한국어）。ビルド無しの素のページなので、ゲームの辞書（client/src/langs.ts・i18nwords.ts・side/）は
// 読めない。考え方だけ同じにする：日本語の原文がキー、差し込みは {0} {1}、辞書に無い文は日本語のまま。
//
// 作り：プログラムの中の値は、名前も文もぜんぶ日本語のまま。**画面（DOM）に入った文だけを、描かれる前に訳す**（MutationObserver）。
// だから、キー・比較・保存・書き出し・投稿・AI への文には、訳した文が混ざらない。日本語で開いた時は、言語の選びを足すほかは何もしない。
//   ・<head> で <script src="./i18n.js"></script>（type="module" ではない）。選んだ言語の辞書（i18n-<言語>.js）を 1 つだけ読む
//   ・言語の選び：<span data-lang-pick></span> の所に出る
//   ・訳さない所：translate="no" の中、textarea と入力欄の中身
//   ・人が付けた名前は、words.js の own(name) で包んで画面に出す（文の途中でもよい）。辞書の言葉と同じ名前でも訳さない
//   ・画面の文を読み戻す時は words.js の jaText(el)（元の日本語）。canvas に書く文は t(文)
// 1 つの文の途中に <b> や <input> がある時は、文ぜんぶを 1 つのキーにする：「<1/> から <2/> まで」（番号は並びの順。訳で順を変えてよい）。
// 抜けの検査：npx tsx tools/xseditorlangtest.ts（docs/tests.md）
(() => {
  const LANGS = [['ja', '日本語', 'ja'], ['en', 'English', 'en'], ['zh', '繁體中文', 'zh-Hant'], ['ko', '한국어', 'ko']];
  const KEY = 'xs.lang', isLang = v => LANGS.some(l => l[0] === v);
  const store = { get() { try { return localStorage.getItem(KEY); } catch { return null; } }, set(v) { try { localStorage.setItem(KEY, v); } catch { /* 残せない */ } } };
  // 1) アドレスの ?lang=（選びとして覚え、アドレスからは外す）、2) 前に選んだ言語、3) ブラウザの言語（日本語・中文・한국어のほかは英語）
  let chosen = null, once = null;
  try {
    const u = new URL(location.href), q = u.searchParams.get('lang');
    if (u.searchParams.has('lang')) {
      if (isLang(q)) { once = q; store.set(q); }
      // （ほかの引数の書き方は変えない：lang の所だけ抜く）
      const rest = location.search.slice(1).split('&').filter(p => p && p.split('=')[0] !== 'lang').join('&');
      history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
    }
  } catch { /* アドレスを書き換えられない */ }
  chosen = once ?? (isLang(store.get()) ? store.get() : null);
  const nav = (navigator.languages?.[0] ?? navigator.language ?? 'ja').toLowerCase();
  // （道具が動かすブラウザ（navigator.webdriver：tools/ の検査・書き出し）は、選ばない限り日本語のまま：画面の日本語の文を見る道具が多い）
  const lang = chosen ?? (navigator.webdriver ? 'ja' : null) ?? (LANGS.find(l => l[0] !== 'en' && new RegExp(`^${l[0]}\\b`).test(nav))?.[0] ?? 'en');

  const OPEN = '\uFFF9', SHUT = '\uFFFB', MARKS = /[\uFFF9\uFFFB]/g;
  const JP = /[\u3040-\u30FA\u30FC-\u30FE\u4E00-\u9FFF々〆]/;
  // エディタが自分で付ける名前（人が付けた名前ではない）：訳してよい
  const AUTO = /(（改）|（統合）|（分けた）|（写し( \d+)?）)$|^新しい|^AI の/;
  const api = globalThis.XSI18N = {
    lang, langs: LANGS, missed: new Set(),
    /** 人が付けた名前（訳さない） */
    own: s => (lang === 'ja' || s == null || AUTO.test(s) ? s : OPEN + s + SHUT),
    /** 文を今の言語で（canvas・小窓） */
    t: s => (lang === 'ja' ? s : lines(String(s))),
    /** 画面の要素の、訳す前の文 */
    jaText: el => { if (lang === 'ja') return el.textContent; if (el.nodeType === 3) return now(el); let s = ''; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) s += now(n); return s; },
    /** 言語を替える時に、前に呼ぶ（false を返すと替えない）：v2.js が今の機体を残す */
    leave: null,
    /** 辞書の訳の一覧（検査の道具が使う） */
    values: () => (lang === 'ja' ? [] : Object.values(D)),
    /** 訳しても原文のままの言葉（中文・한국어の XS・武器の名前） */
    same: () => (lang === 'ja' ? [] : Object.keys(D).filter(k => D[k] === k)),
    setLang(v) { if (api.leave && api.leave() === false) return false; store.set(v); location.reload(); return true; },
  };
  document.documentElement.lang = LANGS.find(l => l[0] === lang)[2];
  // 言語の選び：今の言語のボタン 1 つにたたみ、押すと 4 つの言語が下に開く。隣のボタンと押し間違えて、読み直しが挟まらないように
  // [テスター Wijick さん 2027-01-02 #色々なツールへの要望、issue 2316]。色と字は LP（extendsuit.com）と同じ [依頼主 2026-12-22「LPのトンマナに合わせて」]
  const SHORT = { ja: '日本語', en: 'EN', zh: '中文', ko: '한국어' };
  const pickCss = () => {
    if (document.getElementById('xs-langpick-css')) return;
    const st = document.createElement('style'); st.id = 'xs-langpick-css';
    st.textContent = '.xs-langpick,.xs-langpop{font:500 13px/1 "Saira Extra Condensed","Chakra Petch","Zen Kaku Gothic New",system-ui,sans-serif;letter-spacing:.08em}'
      + '.xs-langpick{display:inline-flex;vertical-align:middle}'
      + '.xs-langpick button,.xs-langpop button{font:inherit;letter-spacing:inherit;margin:0;border:1px solid #3a4658;box-shadow:none;background:transparent;color:#c2ccd9;cursor:pointer;white-space:nowrap;border-radius:0}'
      + '.xs-langpick button{display:inline-flex;align-items:center;gap:6px;padding:6px 10px}'
      + '.xs-langpick svg{display:block;flex:none;fill:none;stroke:currentColor}'
      + '.xs-langpick button:hover,.xs-langpick button[aria-expanded="true"]{color:#eef2f7;border-color:#7f8b9c}'
      + '.xs-langpop{position:fixed;z-index:60;display:flex;flex-direction:column;min-width:132px;padding:4px;background:#151b25;border:1px solid #3a4658;box-shadow:0 8px 24px rgba(0,0,0,.5)}'
      + '.xs-langpop button{padding:10px 12px;border-color:transparent;text-align:left}'
      + '.xs-langpop button:hover,.xs-langpop button:focus-visible{color:#eef2f7;border-color:#7f8b9c;outline:none}'
      + '.xs-langpop button[aria-checked="true"]{background:#f0b43c;border-color:#f0b43c;color:#12161d;font-weight:800}';
    document.head.append(st);
  };
  // 開いた一覧（1 つだけ）。body の下に fixed で出す：横に送る上の段（overflow）や、ぼかした帯（backdrop-filter）の中でも、切れたりずれたりしない
  let shut = null;
  const openPick = btn => {
    const pop = document.createElement('div');
    pop.className = 'xs-langpop'; pop.setAttribute('role', 'menu'); pop.setAttribute('aria-label', 'Language / 言語'); pop.setAttribute('translate', 'no');
    for (const [id, name, tag] of LANGS) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = name; b.lang = tag; b.dataset.lang = id;
      b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(id === lang));
      b.onclick = () => { shut?.(); btn.focus(); if (id !== lang) api.setLang(id); };   // （今の言語なら閉じるだけ。読み直さない）
      pop.append(b);
    }
    document.body.append(pop);
    const r = btn.getBoundingClientRect();
    pop.style.left = Math.max(4, Math.min(r.right - pop.offsetWidth, innerWidth - pop.offsetWidth - 4)) + 'px';
    pop.style.top = Math.max(4, Math.min(r.bottom + 4, innerHeight - pop.offsetHeight - 4)) + 'px';
    btn.setAttribute('aria-expanded', 'true');
    const down = e => { if (!pop.contains(e.target) && !btn.contains(e.target)) shut?.(); };
    const scroll = e => { if (e.target.contains?.(btn)) shut?.(); };
    // 開いている間のキーは一覧だけが使う（エディタの ↑↓ でパーツが動いたり、Esc で選んだ物が外れたりしない）
    const key = e => {
      if (e.key === 'Escape') { shut?.(); btn.focus(); e.preventDefault(); e.stopPropagation(); return; }
      if (e.key === 'Tab') { shut?.(); btn.focus(); return; }
      if (!pop.contains(e.target)) return;
      e.stopPropagation();
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!step) return;
      e.preventDefault();
      const all = [...pop.children]; all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus();
    };
    shut = () => {
      shut = null; pop.remove(); btn.setAttribute('aria-expanded', 'false');
      removeEventListener('pointerdown', down, true); removeEventListener('keydown', key, true); removeEventListener('scroll', scroll, true); removeEventListener('resize', shutNow);
    };
    addEventListener('pointerdown', down, true); addEventListener('keydown', key, true); addEventListener('scroll', scroll, true); addEventListener('resize', shutNow);
    pop.querySelector('[aria-checked="true"]').focus({ preventScroll: true });
  };
  const shutNow = () => shut?.();
  const pickers = root => {
    for (const box of root.querySelectorAll('[data-lang-pick]')) {
      if (box.firstChild) continue;
      pickCss();
      const g = document.createElement('span'), b = document.createElement('button'), now = document.createElement('span');
      g.className = 'xs-langpick';
      b.type = 'button'; b.title = '言語を替える（ページを読み直します）';   // （title は辞書で訳す）
      b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false');
      now.textContent = SHORT[lang]; now.setAttribute('translate', 'no');
      b.innerHTML = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6"/><ellipse cx="7" cy="7" rx="2.6" ry="6"/><path d="M1 7h12"/></svg><svg width="8" height="6" viewBox="0 0 8 6" stroke-width="1.5" aria-hidden="true"><path d="M1 1l3 3 3-3"/></svg>';
      b.firstChild.after(now);
      b.onclick = () => { if (shut) shut(); else openPick(b); };
      g.append(b); box.append(g);
    }
  };
  const ready = f => (document.readyState === 'loading' ? document.addEventListener('readystatechange', f, { once: true }) : f());
  if (lang === 'ja') { ready(() => pickers(document)); return; }

  // ---- 辞書：この下のタグの前に読み終わる（body を読む前なので、日本語の画面は一度も出ない） ----
  let D = {}, pats = [], tails = [];
  const cache = new Map();
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  api.dict = d => {
    D = d; cache.clear();
    pats = Object.keys(d).filter(k => k.includes('{0}')).map(k => {
      const lits = k.split(/\{\d+\}/), at = [...k.matchAll(/\{(\d+)\}/g)].map(m => +m[1]);
      return { re: new RegExp('^' + lits.map(esc).join('([\\s\\S]*?)') + '$'), at, key: lits.reduce((a, b) => (b.length > a.length ? b : a)), n: lits.join('').length, to: d[k] };
    }).sort((a, b) => b.n - a.n);
    // 後ろに付く切れ（「（元：{0}）」「（{0} の側）」）：「腰（元：…）」のように、前の文に続けて 1 つの文字の節に入る
    tails = Object.keys(d).filter(k => k.includes('{0}') && /^[（、。：]/.test(k)).map(k => {
      const lits = k.split(/\{\d+\}/);
      return { re: new RegExp(lits.map(esc).join('([\\s\\S]*?)') + '$'), at: [...k.matchAll(/\{(\d+)\}/g)].map(m => +m[1]), n: lits.join('').length, to: d[k] };
    }).sort((a, b) => b.n - a.n);
  };
  document.write(`<script src="./i18n-${lang}.js"><\/script><style>html:not([data-worded]) body{visibility:hidden}</style>`);

  // {0} と、数で形が変わる語 {0#part#parts}（0 番の数が 1 なら前、ほかは後ろ）
  const fill = (s, v) => s.replace(/\{(\d+)(?:#([^#}]*)#([^}]*))?\}/g, (_, i, one, many) => (one === undefined ? v[+i] ?? '' : /^[−-]?1$/.test(String(v[+i]).replace(MARKS, '').trim()) ? one : many));
  const SEP = lang === 'zh' ? { '「': '「', '」': '」', '・': '・', '、': '、', '。': '。', '：': '：', '（': '（', '）': '）', '／': '／', '　': '　', '→': '→', '！': '！', '？': '？' }
    : { '「': '“', '」': '”', '・': ' / ', '、': ', ', '。': '. ', '：': ': ', '（': ' (', '）': ')', '／': ' / ', '　': '  ', '→': '→', '！': '!', '？': '?' };
  const tidy = s => (lang === 'zh' ? s : s.replace(/ {2,}\(/g, ' (').replace(/\) ?([.,:])/g, ')$1').replace(/ {3,}/g, '  '));
  const flat = s => s.replace(/「/g, SEP['「']).replace(/」/g, SEP['」']);
  /** 1 つの文（行）を訳す。訳せない時は null */
  function look(s, deep = 0) {
    const m = /^([\s\u3000]*)([\s\S]*?)([\s\u3000]*)$/.exec(s), core = m[2];
    if (!core || !(JP.test(core))) return s;
    const c = cache.get(core); if (c !== undefined) return c === null ? null : m[1] + c + m[3];
    let r = find(core, deep);
    if (cache.size > 6000) cache.clear();
    if (r !== null || deep === 0) cache.set(core, r);
    return r === null ? null : m[1] + r + m[3];
  }
  function find(s, deep) {
    if (Object.prototype.hasOwnProperty.call(D, s)) return D[s];
    if (deep > 5) return null;
    // 人が付けた名前だけの所（ほかに日本語が無い）
    const bare = s.replace(/\uFFF9[\s\S]*?\uFFFB/g, '');
    if (bare !== s && !JP.test(bare)) return lang === 'zh' ? s : flat(s);
    let loose = null;
    for (const p of pats) {
      if (!s.includes(p.key)) continue;
      const m = p.re.exec(s); if (!m) continue;
      const v = []; let ok = true;
      p.at.forEach((i, k) => { const g = m[k + 1]; const t = look(g, deep + 1); if (t === null) ok = false; v[i] = t ?? g; });
      if (ok) return fill(p.to, v);
      if (!loose && p.n >= 5) loose = fill(p.to, v);
    }
    for (const p of tails) {
      const m = p.re.exec(s); if (!m || m.index === 0) continue;
      const h = look(s.slice(0, m.index), deep + 1); if (h === null) continue;
      const v = []; let ok = true;
      p.at.forEach((i, k) => { const t = look(m[k + 1], deep + 1); if (t === null) ok = false; v[i] = t; });
      if (ok) return tidy(h + fill(p.to, v));
    }
    const sp = split(s, deep); if (sp !== null) return sp;
    // 名前の「A の B」（部品・ブロックの名前）：どちらの切れも辞書にある時だけ、その言語の並べ方でつなぐ
    if (s.length <= 40 && !/[。、]/.test(s)) for (let i = s.indexOf('の', 1); i > 0 && i < s.length - 1; i = s.indexOf('の', i + 1)) {
      const a = look(s.slice(0, i), deep + 1); if (a === null) continue;
      const b = look(s.slice(i + 1), deep + 1); if (b === null) continue;
      const A = a.trim(), B = b.trim();
      return lang === 'zh' ? A + B : lang === 'ko' ? A + ' ' + B : A + ' ' + (/^[A-Z][a-z]/.test(B) ? B[0].toLowerCase() + B.slice(1) : B);
    }
    return loose;
  }
  // 区切り（、・（）など）で分けて、どの切れも訳せる時だけ、つなぎ直す（部品の名前の並び・文の並び）
  function split(s, deep) {
    const x = /^([+−-]x )([\s\S]+)$/.exec(s);   // 「+x 上の箱」
    if (x) { const a = look(x[2], deep + 1); if (a !== null) return x[1] + a; }
    const pre = /^(\d+\.\s*)([\s\S]+)$/.exec(s);   // 「1. 頭の殻」
    if (pre) { const a = look(pre[2], deep + 1); if (a !== null) return pre[1] + a; }
    const n = /^([\s\S]*?[^\d.\s°])(\s*[\d.−-]+°?)$/.exec(s);   // 「指 2」「板3」「八の字 18°」
    if (n && JP.test(n[1])) { const a = look(n[1], deep + 1); if (a !== null) return a + (/^\s/.test(n[2]) || lang === 'zh' ? '' : ' ') + n[2]; }
    for (const re of [/((?:\uFFF9[\s\S]*?\uFFFB)|。|　)/, /((?:\uFFF9[\s\S]*?\uFFFB)|[「」、・。：:（）()／/　→＋！？!?★●✓✗◎○×…]|\+(?![xyz] )| [-–|] )/]) {
      const parts = s.split(re); if (parts.length < 2) continue;
      let out = '', ok = true;
      for (const p of parts) {
        if (!p) continue;
        if (p[0] === OPEN) { out += p; continue; }
        if (p in SEP) { out += SEP[p]; continue; }
        const t = look(p, deep + 1); if (t === null) { ok = false; break; }
        out += t;
      }
      if (ok) return tidy(out).trim();
    }
    return null;
  }
  const strip = s => s.replace(MARKS, '');
  function lines(s, miss = true) {
    if (!JP.test(s) && !s.includes(OPEN)) return s;
    return s.split('\n').map(l => { const t = look(l); if (t === null && miss) api.missed.add(strip(l.trim())); return strip(t ?? l); }).join('\n');
  }

  // ---- 画面 ----
  const rec = new WeakMap();    // 文字の節 → { src, out }
  const recA = new WeakMap();   // 要素 → { 属性: { src, out } }
  const ATTR = ['title', 'placeholder', 'aria-label', 'label', 'alt', 'data-drop'];
  const SKIP = 'script,style,textarea,[translate="no"],[contenteditable="true"]';
  const BLOCK = /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|BR|CANVAS|DETAILS|DIALOG|DIV|DL|DT|DD|FIELDSET|FOOTER|FORM|H[1-6]|HEADER|HR|LI|MAIN|NAV|OL|P|PRE|SECTION|SUMMARY|TABLE|TBODY|TD|TH|TR|UL|OPTION|OPTGROUP|SCRIPT|STYLE)$/;
  const now = n => { const r = rec.get(n); return r && r.out === n.data ? r.src : n.data; };
  const put = (n, src, out) => { if (n.data !== out) n.data = out; rec.set(n, { src, out }); };
  const one = n => { const src = now(n); put(n, src, lines(src)); };
  /** 続いている 1 かたまり（文字と、途中の <b>・<input> など） */
  function run(nodes) {
    const texts = nodes.filter(n => n.nodeType === 3 && n.data.trim());
    if (!texts.length || texts.every(n => rec.get(n)?.out === n.data)) return;
    if (!texts.some(n => JP.test(now(n)) || n.data.includes(OPEN))) return;
    if (texts.length < nodes.filter(n => n.nodeType === 1 || (n.nodeType === 3 && n.data.trim())).length && !texts.some(n => now(n).trim().includes('\n'))) {
      // 文ぜんぶで引く。両端の要素は、入れたまま → 外して の順に試す
      const list = nodes.filter(n => n.nodeType === 1 || (n.nodeType === 3 && n.data));
      const tryRun = l => {
        let i = 0; const els = [], key = l.map(n => (n.nodeType === 1 ? (els.push(n), `<${++i}/>`) : now(n).replace(/[ \t\r\n]+/g, ' '))).join('').trim();
        const out = Object.prototype.hasOwnProperty.call(D, key) ? D[key] : key.includes(OPEN) || /\d/.test(key) ? runPat(key) : null;
        if (out === null) return false;
        lay(l, els, out); return true;
      };
      if (tryRun(list)) return;
      let a = 0, b = list.length; while (a < b && list[a].nodeType === 1) a++; while (b > a && list[b - 1].nodeType === 1) b--;
      if ((a || b < list.length) && list.slice(a, b).some(n => n.nodeType === 1) && tryRun(list.slice(a, b))) return;
    }
    for (const n of texts) one(n);
  }
  function runPat(key) {
    for (const p of pats) { if (!p.key || !/<\d+\/>/.test(p.to) || !key.includes(p.key)) continue; const m = p.re.exec(key); if (!m) continue; const v = []; let ok = true; p.at.forEach((i, k) => { const g = m[k + 1]; if (/<\d+\/>/.test(g)) ok = false; const t = look(g, 1); if (t === null) ok = false; v[i] = t ?? g; }); if (ok) return fill(p.to, v); }
    return null;
  }
  function lay(l, els, out) {
    // 訳の順に並べる：文字の節は前からのものを使い回し、足りなければ作る
    const old = l.filter(n => n.nodeType === 3), src = old.map(now), par = l[0].parentNode, end = l[l.length - 1].nextSibling;
    const seq = strip(out).split(/(<\d+\/>)/).filter(Boolean), want = []; let k = 0;
    for (const p of seq) { const m = /^<(\d+)\/>$/.exec(p); if (m) { if (els[m[1] - 1]) want.push(els[m[1] - 1]); } else { const t = old[k] ?? document.createTextNode(''); put(t, src[k] ?? '', p); k++; want.push(t); } }
    for (; k < old.length; k++) { put(old[k], src[k], ''); want.push(old[k]); }
    for (const e of els) if (!want.includes(e)) want.push(e);
    if (want.length !== l.length || want.some((n, i) => n !== l[i])) for (const n of want) par.insertBefore(n, end);
  }
  function attrs(el) {
    for (const a of ATTR) {
      const v = el.getAttribute(a); if (!v || (!JP.test(v) && !v.includes(OPEN))) continue;
      let r = recA.get(el); if (!r) recA.set(el, r = {});
      if (r[a]?.out === v) continue;
      const out = lines(v); r[a] = { src: v, out }; if (out !== v) el.setAttribute(a, out);
    }
  }
  function box(el) {
    if (!el.firstChild || /^(SCRIPT|STYLE|TEXTAREA)$/.test(el.tagName)) return;
    // <option> に value が無い時、値は文字そのもの：訳しても値は日本語のまま
    if (el.tagName === 'OPTION' && !el.hasAttribute('value')) el.setAttribute('value', strip(api.jaText(el)).replace(/[ \t\r\n]+/g, ' ').trim());
    let cur = [];
    for (const n of [...el.childNodes]) {
      if (n.nodeType === 1 && BLOCK.test(n.tagName)) { run(cur); cur = []; } else if (n.nodeType === 1 || n.nodeType === 3) cur.push(n);
    }
    run(cur);
  }
  function tree(root) {
    if (root.closest?.(SKIP)) { if (root.matches('textarea,[contenteditable="true"]')) attrs(root); return; }
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, { acceptNode: e => (e !== root && e.matches('script,style,[translate="no"]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    for (let e = root.nodeType === 1 ? root : w.nextNode(); e; e = w.nextNode()) { attrs(e); if (!e.matches('textarea,[contenteditable="true"]')) box(e); }
  }
  const mo = new MutationObserver(ms => {
    const boxes = new Set(), trees = new Set();
    for (const m of ms) {
      if (m.type === 'attributes') { if (!m.target.closest('[translate="no"]')) attrs(m.target); continue; }
      const p = m.type === 'characterData' ? m.target.parentElement : m.target;
      if (p?.nodeType === 1) boxes.add(p);
      if (m.type === 'childList') for (const n of m.addedNodes) if (n.nodeType === 1 && n.isConnected) trees.add(n);
    }
    for (const t of trees) tree(t);
    for (const b of boxes) if (b.isConnected && !b.closest(SKIP)) box(b);
    mo.takeRecords();   // 自分が書き換えた分は見ない
  });
  ready(() => {
    pickers(document); tree(document.documentElement);
    document.documentElement.dataset.worded = '';
    mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR });
  });
  for (const f of ['alert', 'confirm', 'prompt']) { const was = window[f].bind(window); window[f] = (s, ...a) => was(lines(String(s ?? '')), ...a); }
})();
