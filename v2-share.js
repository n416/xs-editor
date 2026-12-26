// 「みんなの機体」：ゲームの中央サーバーに投稿された機体を見る・開く・イイネ・通報、自分の機体を投稿・上書き・削除する画面。
// ゲームのアカウントに Google か Discord でログインする（合言葉のトークンはこのブラウザに残る）。サーバーが返した文字は、ぜんぶ textContent で出す。
// 投稿するのは機体の JSON（Ver2 の形：置いたパーツ・寸法・色・作ったパーツ）と小さな絵。取り込んだ形（.glb）の入った機体と艦は投稿できない。
// 機体エディタ 1 から投稿された機体（部品の並び）は、「機体エディタの部品でできた機体」として開く。
// ctx（v2.js が渡す）：{ busy(), okToLeave(what), doc() 今の機体の JSON, name() 今の機体の名前, problem() 投稿できない理由（無ければ ''）,
//   badParts() その理由のパーツの番号, pickParts(番号の並び) それを選ぶ,
//   check(onStep) → Promise<{ ok, text }> つながりと関節（onStep(done, total)：進み具合）, role() 用途（raid など）, thumb() 小さな絵（JPEG の data URL）,
//   openUnit(doc, title) Ver2 の機体を開く, xsRole() 機体の種別の用途（武器だけの作品でも。前のサーバーへの出し直し用）, openScene(parts, title, role, ai) 機体エディタ 1 の機体を開く, kinds 用途の名前 }
const CENTRAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? (new URLSearchParams(location.search).get('central') || 'http://localhost:8787') : 'https://ex-online-central.tobira-sys.workers.dev';
const TOKEN_KEY = 'xs_token';
// ゲームの住所。ここのログインは、ゲームの住所の小さい窓（ゲームの client/src/motionstore.ts ?login&for=xs）で受け取る：住所のサイトが違い、
// ブラウザが保存を共にさせないので、同じ印を窓から postMessage でもらう。1 つのアカウントで使えるログインは一番新しい 1 つだけなので、
// 別に入るとゲームの方が切れる（issue 1989）
const GAME = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? CENTRAL : 'https://play.extendsuit.com';
// ゲームを開ける住所（このエディタを開いたゲームのタブが、印を渡してくる。client/src/xseditor.ts）
const GAMES = [GAME, CENTRAL, 'https://play.lagoonport.com', 'https://play.scrapstep.com'].map(u => new URL(u).origin);
import { LEVELS, PRESETS, permText, markEdited, safeText } from './v2-origin.js';
import { own as ownName } from './words.js';
import { paintHits } from './findhits.js';
const PROVIDER_NAMES = { google: 'Google', discord: 'Discord' };
// （Ver2 の機体を受け取れない前のサーバーは、unit を読まずにこう答える）
const OLD_SERVER = /部品は1〜|変更する内容がありません/;

const CSS = `
#shareBox { position: fixed; inset: 0; background: rgba(10, 12, 15, .82); z-index: 22; display: flex; align-items: center; justify-content: center; }
#shareBox[hidden] { display: none; }
#shareBox .box { width: min(1040px, 94vw); max-height: 90vh; overflow: auto; background: var(--panel); border: 1px solid #3d6a9c; border-radius: 10px; padding: 14px 16px; }
#shareBox .top { display: flex; gap: 8px; align-items: center; }
#shareBox .top b { flex: 1; font-size: 14px; }
#shareBox .bar2 { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 8px 0; }
#shareBox .bar2 input { width: 200px; max-width: 100%; background: #12151a; color: var(--text); border: 1px solid #3a3f49; border-radius: 4px; padding: 3px 5px; font: inherit; }
#shareBox .who { color: var(--text); }
#shareBox select { width: auto; }
#shareBox .tabs2 button.on { border-color: var(--acc); color: var(--acc); }
#shareBox .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
#shareBox .card { border: 1px solid var(--line); border-radius: 8px; padding: 6px; display: flex; flex-direction: column; gap: 4px; background: #181b20; }
#shareBox .card .th { position: relative; aspect-ratio: 4 / 3; background: #0f1114; border-radius: 5px; overflow: hidden; }
#shareBox .card .th img { width: 100%; height: 100%; object-fit: contain; display: block; }
#shareBox .card .rank { position: absolute; left: 4px; top: 4px; background: #f0a93b; color: #1a1a1a; font-weight: 700; border-radius: 10px; padding: 0 7px; }
#shareBox .card .nm { font-weight: 600; overflow-wrap: anywhere; }
#shareBox .card .meta { color: var(--dim); font-size: 11px; overflow-wrap: anywhere; }
#shareBox .card .meta.warn { color: var(--warn); }
#shareBox .card .meta .au { all: unset; color: var(--acc); cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
#shareBox .card .meta .au:hover { color: var(--text); }
#shareBox .find input { width: 260px; }
#shareBox .bar2[hidden] { display: none; }
#shareBox #shWho b { font-size: 13px; }
#shareBox .card .btns { display: flex; flex-wrap: wrap; gap: 4px; margin-top: auto; }
#shareBox .card button.liked { color: #ff7a9a; border-color: #ff7a9a; }
#shareBox .sep { grid-column: 1 / -1; color: var(--dim); border-top: 1px solid var(--line); padding-top: 6px; }
/* 知らせ（投稿できない理由など）は、一覧が長くても窓の下の端にいつも見える：一覧の下に置いたままだと、上の「投稿」を押した人には見えない（issue 2016） */
#shareBox .foot { display: flex; gap: 8px; align-items: center; margin-top: 8px; position: sticky; bottom: -14px; z-index: 2; background: var(--panel); padding: 6px 0; }
#shareBox #shNote { flex: 1; }
#shareBox #shNote.warn { color: var(--warn); border: 1px solid var(--warn); border-radius: 6px; padding: 5px 8px; font-size: 13px; }
#shareBox #shCheck { white-space: pre-line; margin: 4px 0; }
#shareBox p.hint a { color: var(--acc); }
#shareBox .card .meta.perm { color: #9fd3a8; }
#shareBox #shPerm { margin: 8px 0; padding: 10px 12px; border: 1px solid var(--acc); border-radius: 8px; background: #181b20; }
#shareBox #shPerm[hidden], #shareBox #shPerm [hidden] { display: none; }
#shareBox #shPerm h3 { margin: 12px 0 4px; font-size: 13px; }
#shareBox #shPerm h3:first-child { margin-top: 0; }
#shareBox #shPerm .lv { display: flex; gap: 6px; align-items: baseline; margin: 3px 0; cursor: pointer; }
#shareBox #shPerm .lv small { color: var(--dim); }
#shareBox #shPerm .ln, #shareBox #shCheck .ln { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 5px 0; overflow-wrap: anywhere; }
#shareBox #shPerm .ln > span, #shareBox #shCheck .ln > span { flex: 1 1 260px; }
#shareBox #shPerm input[type=text] { width: 320px; max-width: 100%; box-sizing: border-box; background: #12151a; color: var(--text); border: 1px solid #3a3f49; border-radius: 4px; padding: 3px 5px; font: inherit; }
#shareBox .card .meta.memo { color: var(--text); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
#shareBox #shMemo { margin: 8px 0; padding: 10px 12px; border: 1px solid var(--acc); border-radius: 8px; background: #181b20; scroll-margin-bottom: 60px; }
#shareBox #shMemo[hidden] { display: none; }
#shareBox #shMemo h3 { margin: 0 0 6px; font-size: 13px; }
#shareBox #shMemo textarea { width: 100%; box-sizing: border-box; min-height: 52px; resize: vertical; background: #12151a; color: var(--text); border: 1px solid #3a3f49; border-radius: 4px; padding: 5px 6px; font: inherit; }
#shareBox #shMemo .ln { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 6px 0; }
#shareBox #shMemo .past { display: flex; gap: 8px; align-items: baseline; border-top: 1px solid var(--line); padding: 5px 0; }
#shareBox #shMemo .past time { color: var(--dim); white-space: nowrap; }
#shareBox #shMemo .past span { flex: 1; overflow-wrap: anywhere; }
#shareBox #shAuth .badge { background: #f0a93b; color: #1a1a1a; border-radius: 9px; padding: 0 6px; margin-left: 5px; font-weight: 700; }
#shareBox .rule { margin: 8px 0 4px; padding: 7px 10px; border: 1px solid #c9a227; border-radius: 6px; background: #2a2412; color: #f3dc8a; }
#shareBox .rule small { display: block; color: #cdbb7f; margin-top: 2px; }
`;
const HTML = `<div class="box">
  <div class="top"><b>みんなの機体</b><button id="shClose">閉じる（Esc）</button></div>
  <div class="rule" role="note"><b>著作権に違反する機体は、運営が削除することがあります。</b>ほかの作品のロボットをそのまま写した機体や、ほかの人が作った機体を自分の物として投稿するのはやめてください。<small lang="en">Machines that infringe copyright may be deleted by the operators. Please do not post a copy of a robot from another work, or a machine someone else made as your own.</small></div>
  <div class="bar2" id="shAuth"></div>
  <div id="shPerm" hidden></div>
  <div id="shMemo" hidden></div>
  <div class="bar2"><input type="text" id="shTitle" placeholder="機体名（40 文字まで）" maxlength="40"><input type="text" id="shAi" placeholder="使った AI（なければ空欄）" maxlength="40"><button id="shUpload" class="acc" title="今の機体を、だれでも見られる所に出す（つながりと関節を調べて、問題があれば知らせる。問題があっても投稿はできる）">今の機体を投稿</button></div>
  <div class="hint" id="shCheck" hidden></div>
  <div class="bar2 tabs2"><button data-tab="rank" class="on">月間ランキング</button><select id="shMonth"></select><button data-tab="new">新着</button><button data-tab="likes">イイネ順</button><button data-tab="weapon" title="武器だけの作品（「武器を作る」で作った手持ちの武器だけを投稿した物）。新しい順">武器</button><button data-tab="ship" title="艦（戦艦・強襲艦）。新しい順">艦</button><button data-tab="mine">自分の機体</button></div>
  <div class="bar2 find"><input type="search" id="shQ" placeholder="機体名・作者名で探す" maxlength="40"><button id="shFind">探す</button><button id="shFindClear" hidden>探すのをやめる</button></div>
  <div class="bar2" id="shWho" hidden><b id="shWhoName"></b><button id="shWhoBack">← 一覧に戻る</button></div>
  <div class="grid" id="shGrid"></div>
  <div class="foot"><span class="hint" id="shNote"></span><button id="shMore" hidden>もっと見る</button></div>
  <p class="hint">ほかの人のパーツを使える範囲は、作った人が決めます（札の緑の字）。使えるのは<b>エクオンワールドの中だけ</b>です。<a href="./share-rules.html" target="_blank" rel="noopener">みんなの機体の決まり</a></p>
  <p class="hint">投稿・イイネには XS オンラインのアカウントに Google か Discord でログインする。月間ランキングは、その月に集まったイイネの数で並べる（日本時間）。原作の固有名詞を使った機体名や、ふさわしくない機体は通報してください。ゲームでは、設定の「自分のスキン」→「みんなの機体から選ぶ」で、ここの機体をそのまま自分の XS のスキンにできる（ファイルの書き出しは要らない）。<br>手持ちの武器だけを置いた作品（「武器を作る」）は、投稿すると「武器」のタブに並ぶ（機体の一覧とゲームの XS のスキンの一覧には出ない）。開いて「持っている武器だけを書き出す」で .glb にすると、ゲームの設定の「自分の武器のスキン」に入れられる。<br>艦（「戦艦を箱から作る」など）は、投稿すると「艦」のタブに並ぶ（機体の一覧とゲームの XS のスキンの一覧には出ない）。</p>
</div>`;

/** 例外の起きた所（スタックの最初の、エディタのファイルの行）：「（xsengine.js:1234）」。分からなければ空 */
export function errWhere(e) {
  const m = String(e?.stack ?? '').match(/\/([\w.-]+\.js)(?:\?[^:\s)]*)?:(\d+):\d+/);
  return m ? `（${m[1]}:${m[2]}）` : '';
}
export function initShare(ctx) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const box = document.createElement('div'); box.id = 'shareBox'; box.hidden = true; box.innerHTML = HTML; document.body.appendChild(box);
  const $ = s => box.querySelector(s);
  // q：探す言葉（機体名・作者名の部分一致）、author：作者名を押して開いた「○○さんの機体」の { id, name }（issue 1464）
  const share = { tab: 'rank', page: 0, me: null, ranked: new Set(), restShown: false, seq: 0, q: '', author: null };
  const getTok = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
  const setTok = t => { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* storage unavailable */ } };
  async function central(path, method = 'GET', body) {
    const headers = { 'Content-Type': 'application/json' }, tok = getTok();
    if (tok) headers.Authorization = `Bearer ${tok}`;
    let res;
    try { res = await fetch(CENTRAL + path, { method, headers, body: body ? JSON.stringify(body) : undefined }); }
    catch { throw new Error('サーバーに接続できません。ネットワークを確認してください。'); }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && tok) { setTok(null); share.me = null; renderAuth(); }
    if (!res.ok) throw Object.assign(new Error(data.error ?? `エラー (${res.status})`), { status: res.status, blocked: data.blocked });
    return data;
  }
  // 投稿・上書き：用途 weapon（武器だけの作品、issue 1102）を知らない前のサーバーが断ったら、機体の種別の用途で出し直す（前と同じ扱い）
  async function sendModel(path, method, body) {
    try { return await central(path, method, body); }
    catch (e) {
      // 艦の用途を知らない前のサーバー：機体の用途で出し直すと XS の一覧に混ざるので、出さずに知らせる
      if (group(body.role) === 'ship' && /用途が正しくありません/.test(e.message)) throw new Error('サーバーが、艦の投稿にまだ対応していません（サーバーの更新待ち）。');
      if (body.role !== 'weapon' || !/用途が正しくありません/.test(e.message)) throw e;
      return central(path, method, { ...body, role: ctx.xsRole() });
    }
  }
  // そのタブに出す物か（?kind を知らない前のサーバーは全部を返すので、ここでも分ける）：「武器」は武器だけ、機体のタブは機体だけ、自分の機体は両方
  // （作者の一覧は機体も武器も両方。?q・?author を知らない前のサーバーは絞らずに返すので、ここでも絞る）
  const found = m => !share.q || [m.title, m.author].some(t => String(t ?? '').toLowerCase().includes(share.q.toLowerCase()));
  // 作品の組：weapon＝武器だけの作品、ship＝艦（戦艦・強襲艦）、xs＝機体。タブ「武器」「艦」はその組だけ、機体のタブは機体だけ
  const group = r => r === 'weapon' ? 'weapon' : (ctx.ships ?? []).includes(r) ? 'ship' : 'xs';
  const tabGroup = () => share.tab === 'weapon' || share.tab === 'ship' ? share.tab : 'xs';
  const fits = m => (share.author ? m.user_id === share.author.id : share.tab === 'mine' || tabGroup() === group(m.role)) && found(m);
  const sNote = (t, warn) => { const n = $('#shNote'); n.textContent = t; n.classList.toggle('warn', !!warn && !!t); };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const close = () => { box.hidden = true; };

  function renderAuth() {
    const a = $('#shAuth'); a.innerHTML = '';
    if (share.me) {
      const out = el('button', '', 'ログアウト');
      // （中央でも印を無効にする：同じ印のゲーム・モーションエディタも出る。/api/logout を知らない前の中央では、ここだけ出る）
      out.onclick = () => { central('/api/logout', 'POST').catch(() => { /* つながらない・前の中央 */ }); setTok(null); share.me = null; share.perms = null; $('#shPerm').hidden = true; renderAuth(); loadShare(); };
      a.append(el('span', 'who', `ログイン中：${ownName(share.me.name)}`), out);
      if (share.perms) {   // （許可をまだ知らないサーバーでは出さない）
        const b = el('button', 'acc', '使い方の許可'), n = share.perms.asks_in.filter(x => !x.state).length;
        b.id = 'shPermOpen'; b.title = '自分が投稿した機体のパーツを、ほかの人がどこまで使ってよいか。届いた「使いたい」への返事も';
        if (n) b.appendChild(el('span', 'badge', String(n)));
        b.onclick = () => { if ($('#shPerm').hidden) openPerm(); else $('#shPerm').hidden = true; };
        a.append(b, el('span', 'hint', share.perms.prefs ? `今：${permText(share.perms.prefs)}` : 'まだ決めていません（決めるまでは「見るだけ」）'));
      }
      return;
    }
    const btns = el('span'), reg = el('a', 'hint', 'アカウントはゲームのページで作る'); reg.href = CENTRAL + '/'; reg.target = '_blank'; reg.rel = 'noopener';
    btns.style.display = 'contents';
    a.append(btns, reg);
    providers().then(ok => {
      const list = ['google', 'discord'].filter(p => ok[p]);
      if (ok.xsedit) {   // （ゲームの窓を知らない前の中央では、下の今までの入り方）
        const b = el('button', 'acc', 'ログイン'); b.title = 'ゲームと同じログインを使う。ゲームで入っていれば、押すだけで入る';
        b.onclick = async () => {
          b.disabled = true;
          try { const t = await gameLogin(); if (t) await answered({ kind: 'login', token: t }); } catch (e) { sNote(e.message, true); }
          b.disabled = false;
        };
        btns.appendChild(b); return;
      }
      if (!list.length) { btns.textContent = 'いまログインに使える入口がありません。'; return; }
      for (const p of list) {
        const b = el('button', 'acc', `${PROVIDER_NAMES[p]} でログイン`);
        b.onclick = async () => {
          btns.querySelectorAll('button').forEach(x => { x.disabled = true; });
          try { const ans = await trip(p); if (ans) await answered(ans); }
          catch (e) { sNote(e.message, true); }
          btns.querySelectorAll('button').forEach(x => { x.disabled = false; });
        };
        btns.appendChild(b);
      }
    });
  }
  /** ゲームの住所の小さい窓から、ログインの印をもらう。答えなしに閉じられたら null。 */
  function gameLogin() {
    const w = open(`${GAME}/motionstore.html?login&for=xs&at=${encodeURIComponent(location.origin)}`, 'xs-auth', 'popup,width=520,height=700');
    if (!w) throw new Error('窓を開けませんでした。ブラウザのポップアップを許してください。');
    return new Promise(done => {
      const finish = t => { removeEventListener('message', onMsg); clearInterval(watch); done(t); };
      const onMsg = e => { if (e.source === w && e.origin === new URL(GAME).origin && typeof e.data?.xsToken === 'string') finish(e.data.xsToken); };
      addEventListener('message', onMsg);
      const watch = setInterval(() => { if (w.closed) setTimeout(() => finish(null), 800); }, 500);
    });
  }
  // ゲームから開かれた時：開いたゲームのタブに聞き、ゲームで入っていればそのままここも入る
  if (window.opener) {
    addEventListener('message', async e => {
      if (e.source !== window.opener || !GAMES.includes(e.origin) || typeof e.data?.xsToken !== 'string' || e.data.xsToken === getTok()) return;
      setTok(e.data.xsToken);
      if (!box.hidden) { await loadMe(); await loadShare(); }
    });
    window.opener.postMessage({ xsedit: 'hello' }, '*');   // （中身の無い呼びかけ。印は、ゲームがこの住所あてに送る）
  }
  // Google・Discord のログイン（中央の server/central/oauth.ts）。小さな別窓で入口へ行き、答えは auth.html が同じ住所の
  // BroadcastChannel で渡す（手元の中央なら、中央のページが postMessage で）。別窓が開けない時は、このページごと行って戻る（#auth=）。
  let shown = null;
  const providers = () => (shown ??= fetch(CENTRAL + '/api/auth/providers').then(r => r.json()).catch(() => { shown = null; return {}; }));
  async function trip(p) {
    // （クリックの中ですぐ開く：待ってから開く窓はブラウザに止められる）
    const w = open('about:blank', 'xs-auth', 'popup,width=520,height=700');
    const begin = (popup, back) => central(`/api/auth/${p}/begin`, 'POST', { mode: 'login', back, popup });
    if (!w) {
      if (!ctx.okToLeave('ログインのページへ移ります')) return null;
      location.href = (await begin(false, location.pathname + location.search)).url;
      return new Promise(() => { /* このページは移る */ });
    }
    let url;
    try { url = (await begin(true, new URL('auth.html', location.href).pathname)).url; } catch (e) { w.close(); throw e; }
    w.location.href = url;
    return new Promise(done => {
      let ch = null;
      const finish = a => { removeEventListener('message', onMsg); ch?.close(); clearInterval(watch); done(a); };
      const onMsg = e => { if (e.origin === new URL(CENTRAL).origin && e.data?.exoAuth) finish(e.data.exoAuth); };
      addEventListener('message', onMsg);
      try { ch = new BroadcastChannel('xs-auth'); ch.onmessage = e => { if (e.data?.exoAuth) finish(e.data.exoAuth); }; } catch { /* none */ }
      // （答えなしに閉じられた：少し待って、来なければ何もしない）
      const watch = setInterval(() => { if (w.closed) setTimeout(() => finish(null), 800); }, 500);
    });
  }
  async function answered(a) {
    if (a.kind === 'login') { setTok(a.token); await loadMe(); await loadShare(); sNote('ログインしました。'); return; }
    if (a.kind === 'signup') { sNote(`この ${PROVIDER_NAMES[a.provider] ?? ''} は、まだゲームのアカウントにつながっていません。ゲームのページ（下の「アカウントはゲームのページで作る」）でアカウントを作ってから、もう一度ログインしてください。`, true); return; }
    sNote(a.error ?? 'ログインできませんでした。', true);
  }
  async function loadMe() {
    if (!getTok()) { share.me = null; renderAuth(); return; }
    try { share.me = (await central('/api/me')).user; } catch { share.me = null; }
    await loadPerms();
    renderAuth();
  }
  // ---- 使い方の許可（server/central/partperm.ts）：個人設定・機体ごと・パーツごと、「使いたい」の一言とその返事 ----
  async function loadPerms() {
    try { const p = share.me ? await central('/api/models/perms') : null; share.perms = Array.isArray(p?.asks_in) && p.unset ? p : null; } catch { share.perms = null; }   // （まだ対応していないサーバー：許可の欄を出さない）
  }
  /** 4 段と一言の選び。get() で { level, ask } */
  let permNo = 0;
  function chooser(to, now, presets) {
    const name = `shLv${++permNo}`, rows = [], ask = el('input'), askRow = el('label', 'lv');
    ask.type = 'checkbox'; ask.checked = now.ask;
    const level = () => Number(rows.find(r => r.checked)?.value ?? 3), sync = () => { askRow.hidden = level() === 1; };
    if (presets) {
      const bar = el('div', 'ln');
      for (const p of PRESETS) { const b = el('button', '', p.name); b.onclick = () => { rows.forEach(r => { r.checked = Number(r.value) === p.level; }); ask.checked = p.ask; sync(); }; bar.appendChild(b); }
      to.appendChild(bar);
    }
    for (const [k, v] of Object.entries(LEVELS)) {
      const l = el('label', 'lv'), r = el('input'); r.type = 'radio'; r.name = name; r.value = k; r.checked = Number(k) === now.level; r.onchange = sync; rows.push(r);
      const t = el('span', '', v.name); t.append(el('small', '', `　${v.hint}`)); l.append(r, t); to.appendChild(l);
    }
    askRow.append(ask, el('span', '', '使う前に一言ほしい（「使いたい」が届き、OK を押すと使えるようになる）'));
    to.appendChild(askRow); sync();
    return () => ({ level: level(), ask: ask.checked && level() > 1 });
  }
  const STATE = ['返事待ち', 'OK', 'だめ'];
  /** 許可の欄。first：初めて投稿する時に開いた */
  function openPerm(first = false) {
    const at = $('#shPerm'), P = share.perms; at.innerHTML = ''; at.hidden = false;
    at.appendChild(el('h3', '', first ? '投稿する前に：自分のパーツを、ほかの人にどこまで使ってもらいますか？' : '個人設定：自分が作る物すべて'));
    at.appendChild(el('div', 'hint', '1 回決めれば、投稿済みの機体にもこれから投稿する機体にも効く。機体ごと・パーツごとに変える時は、「自分の機体」の札の「許可」で。使えるのはエクオンワールドの中だけ。'));
    const get = chooser(at, P.prefs ?? P.unset, true);
    const row = el('div', 'ln'), note = el('input'), save = el('button', 'acc', 'この設定にする');
    note.type = 'text'; note.maxLength = 40; note.placeholder = 'ひとこと（任意。「使ったら見せてね」など）'; note.value = P.prefs?.note ?? '';
    save.id = 'shPermSave';
    save.onclick = async () => {
      try {
        P.prefs = (await central('/api/models/perms', 'PUT', { ...get(), note: note.value.trim() })).prefs;
        at.hidden = true; renderAuth(); await loadShare();
        sNote(`使い方の許可を決めました：${permText(P.prefs)}${first ? '。もう一度「投稿」を押してください。' : ''}`);
      } catch (e) { sNote(e.message, true); }
    };
    row.append(note, save); at.appendChild(row);
    if (first) { at.scrollIntoView({ block: 'nearest' }); return; }
    const list = (title, rows, mine) => {
      if (!rows.length) return;
      at.appendChild(el('h3', '', title));
      for (const a of rows) {
        const ln = el('div', 'ln'), who = mine ? `${ownName(a.name)} さんが「${ownName(a.title)}」のパーツを使いたい` : `${ownName(a.name)} さんの「${ownName(a.title)}」`;
        const text = el('span', '', who + (a.note ? `：${ownName(a.note)}` : '')), st = el('b', '', STATE[a.state] ?? '');
        ln.append(text, st);
        if (mine) for (const [label, ok, s] of [['OK', true, 1], ['だめ', false, 2]]) {
          const b = el('button', ok ? 'acc' : '', label); b.disabled = a.state === s;
          b.onclick = async () => { try { await central(`/api/models/asks/${a.id}`, 'PUT', { ok }); a.state = s; openPerm(); renderAuth(); } catch (e) { sNote(e.message, true); } };
          ln.appendChild(b);
        }
        at.appendChild(ln);
      }
    };
    list('届いた「使いたい」', P.asks_in, true);
    list('自分が伝えた「使いたい」', P.asks_out, false);
  }
  /** 自分の機体 1 つの許可：機体ごとと、作ったパーツごと。触らなければ上の設定のまま */
  async function openModelPerm(m) {
    const at = $('#shPerm');
    try {
      const [now, r] = [await central(`/api/models/${m.id}/perm`), await central(`/api/models/${m.id}`)];
      at.innerHTML = ''; at.hidden = false;
      at.appendChild(el('h3', '', `「${ownName(m.title)}」の許可`));
      const base = share.perms?.prefs ?? share.perms?.unset, same = el('label', 'lv'), own = el('input'), box2 = el('div');
      own.type = 'checkbox'; own.checked = !!now.perm; own.id = 'shOwnPerm'; same.append(own, el('span', '', `この機体だけ変える（入れなければ個人設定のまま：${permText(base)}）`));
      at.append(same, box2);
      const get = chooser(box2, now.perm ?? base, false); box2.hidden = !own.checked; own.onchange = () => { box2.hidden = !own.checked; };
      const parts = Object.values(r.unit?.userParts ?? {}).filter(d => d?.id), sels = [];
      if (parts.length) {
        at.appendChild(el('h3', '', 'パーツごと（変えたい物だけ）'));
        for (const d of parts) {
          const ln = el('div', 'ln'), s = el('select'), rule = now.parts[d.id];
          const makers = [...new Set((d.by ?? []).map(c => c[0]?.n).filter(Boolean))];
          s.add(new Option('機体の設定のまま', ''));
          for (const k of Object.keys(LEVELS)) for (const ask of k === '1' ? [false] : [false, true]) s.add(new Option(permText({ level: Number(k), ask }), `${k}/${ask ? 1 : 0}`));
          s.value = rule ? `${rule.level}/${rule.ask ? 1 : 0}` : '';
          sels.push([d.id, s]);
          ln.append(el('span', '', ownName(d.name) + (makers.length ? `（元は ${ownName(makers.join('・'))} さん。その人の設定も効く）` : '')), s); at.appendChild(ln);
        }
      }
      const row = el('div', 'ln'), save = el('button', 'acc', '許可を保存'), no = el('button', '', 'やめる'); save.id = 'shModelPermSave';
      no.onclick = () => { at.hidden = true; };
      save.onclick = async () => {
        const set = Object.fromEntries(sels.filter(([, s]) => s.value).map(([id, s]) => { const [k, a] = s.value.split('/'); return [id, { level: Number(k), ask: a === '1' }]; }));
        try { await central(`/api/models/${m.id}/perm`, 'PUT', { perm: own.checked ? get() : null, parts: set }); at.hidden = true; await loadShare(); sNote(`「${ownName(m.title)}」の許可を保存しました。`); }
        catch (e) { sNote(e.message, true); }
      };
      row.append(save, no); at.appendChild(row); at.scrollIntoView({ block: 'nearest' });
    } catch (e) { sNote(e.message, true); }
  }
  /** 使えないパーツで断られた：だれのどのパーツがなぜかと、「使いたいと伝える」 */
  function showBlocked(list) {
    const at = $('#shCheck'); at.hidden = false; at.style.color = ''; at.textContent = '';
    at.appendChild(el('b', '', 'ほかの人のパーツのうち、まだ使えない物が入っています。外すか、使えるようになってから投稿してください。'));
    const groups = new Map();
    for (const b of list) { const k = `${b.user}/${b.model}/${b.why}/${b.via}`; if (!groups.has(k)) groups.set(k, { ...b, parts: [] }); groups.get(k).parts.push(b.part); }
    for (const b of groups.values()) {
      const why = { view: '「見るだけ」のパーツです', edit: 'そのままの形なら使えますが、形が変わっています',
        share: `${ownName(b.via)} さんの機体から取った物です。配り直しはできない設定なので、${ownName(b.author)} さんの機体から取ってください`,
        ask: b.state === 0 ? '「使いたい」と伝えて、返事を待っています' : b.state === 2 ? '作者の返事が「だめ」でした' : '使う前に一言ほしいパーツです' }[b.why];
      const ln = el('div', 'ln'); ln.appendChild(el('span', '', `${b.parts.map(p => `「${ownName(p)}」`).join('')}（${ownName(b.author)} さんの「${ownName(b.title)}」）：${why}`));
      if (b.why === 'ask' && b.state === null) {
        const go = el('button', 'acc', '使いたいと伝える');
        go.onclick = async () => {
          const note = prompt(`${ownName(b.author)} さんに「${ownName(b.title)}」のパーツを使いたいと伝えます。ひとこと（40 文字まで、空でもよい）`, '');
          if (note === null) return;
          try { await central('/api/models/asks', 'POST', { model: b.model, user: b.user, title: safeText(b.title), note: safeText(note) }); go.disabled = true; go.textContent = '伝えました（返事待ち）'; await loadPerms(); renderAuth(); }
          catch (e) { sNote(e.message, true); }
        };
        ln.appendChild(go);
      }
      at.appendChild(ln);
    }
    at.scrollIntoView({ block: 'nearest' });
  }
  const refused = e => { if (!e.blocked) return false; showBlocked(e.blocked); sNote('投稿していません：まだ使えないパーツがあります（上の欄）。', true); return true; };

  // この 12 か月（日本時間。サーバーのランキングと同じ区切り）
  function fillMonths() {
    const sel = $('#shMonth');
    if (sel.options.length) return;
    const now = new Date(Date.now() + 9 * 3600_000);
    for (let i = 0; i < 12; i++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      sel.add(new Option(i === 0 ? `今月（${d.getUTCMonth() + 1}月）` : `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月`, `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`));
    }
    sel.onchange = () => setTab('rank');
  }
  function setTab(tab) {
    share.tab = tab; share.author = null; $('#shMemo').hidden = true;
    box.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    return loadShare();
  }
  box.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => setTab(b.dataset.tab); });

  // 一覧を読んで、探した言葉に当たった機体名・作者名に色を付ける
  async function loadShare(append = false) {
    const ok = await loadCards(append);
    paintHits('share', $('#shGrid').querySelectorAll('.card :is(.nm, .au)'), share.q, t => t.toLowerCase());
    return ok;
  }
  async function loadCards(append) {
    const grid = $('#shGrid');
    if (!append) { share.page = 0; grid.innerHTML = ''; }
    $('#shMore').hidden = true;
    // 「○○さんの機体」の間はタブを消し、見出しと戻るを出す
    $('#shWho').hidden = !share.author;
    box.querySelector('.tabs2').hidden = !!share.author;
    if (share.author) $('#shWhoName').textContent = `${ownName(share.author.name)} さんの機体（新しい順）`;
    $('#shFindClear').hidden = !share.q;
    if (share.tab === 'mine' && !share.me && !share.author) { sNote('自分の機体を見るにはログインしてください。'); return; }
    sNote('読み込み中…');
    // （読み込みの途中でタブを替えたら、前の読み込みの結果は捨てる：同じ機体が 2 回並ばない）
    const seq = ++share.seq, late = () => seq !== share.seq;
    try {
      const qs = share.q ? `&q=${encodeURIComponent(share.q)}` : '';
      if (share.author || (share.q && share.tab === 'rank')) {
        // 作者の一覧（公開している物だけ。機体も武器も）／月間ランキングのタブで探した時は、機体を新しい順で
        const r = await central(`/api/models?sort=new&page=${share.page}${share.author ? `&author=${share.author.id}` : '&kind=xs'}${qs}`);
        if (late()) return;
        const shown = r.models.filter(fits);
        for (const m of shown) grid.appendChild(card(m));
        $('#shMore').hidden = !r.more;
        sNote(shown.length || append ? '' : share.q ? `「${share.q}」に合う機体はありません。` : 'まだ機体がありません。');
        return;
      }
      if (share.tab === 'rank') {
        // ランキングに出るのは、その月にイイネの付いた機体だけ。今月は、その後ろにほかの機体を新しい順で続ける（イイネの無い機体も見つけられる）
        const thisMonth = $('#shMonth').selectedIndex === 0;
        if (!append) {
          const r = await central(`/api/models/ranking?month=${$('#shMonth').value}&kind=xs`);
          if (late()) return;
          for (const m of r.models.filter(fits)) grid.appendChild(card(m));
          share.ranked = new Set(r.models.map(m => m.id)); share.restShown = false;
          if (!thisMonth) { sNote(r.models.length ? '' : 'この月のイイネはありません。'); return; }
        }
        const n = await central(`/api/models?sort=new&page=${share.page}&kind=xs`);
        if (late()) return;
        const rest = n.models.filter(m => !share.ranked.has(m.id) && fits(m));
        if (rest.length && !share.restShown) { grid.appendChild(el('div', 'sep', share.ranked.size ? 'ランキング外の機体（新しい順）' : '今月はまだイイネがありません。新しい順に並べています')); share.restShown = true; }
        for (const m of rest) grid.appendChild(card(m));
        $('#shMore').hidden = !n.more;
        sNote(grid.children.length ? '' : 'まだ機体がありません。');
        return;
      }
      // （機体のタブは機体だけ、「武器」のタブは武器だけの作品だけ、「自分の機体」は両方：issue 1102。?kind を知らない前のサーバーは全部を返す）
      // （「艦」のタブは艦だけ。?kind=ship を知らない前のサーバーは全部を返すので、上の fits で分ける）
      const kind = share.tab === 'mine' ? '' : `&kind=${tabGroup()}`;
      const r = await central(`/api/models?sort=${share.tab === 'likes' ? 'likes' : 'new'}&page=${share.page}${share.tab === 'mine' ? '&mine=1' : ''}${kind}${qs}`);
      if (late()) return;
      const shown = r.models.filter(fits);
      for (const m of shown) grid.appendChild(card(m));
      $('#shMore').hidden = !r.more;
      sNote(shown.length || append ? '' : share.q ? `「${share.q}」に合う物はありません。` : share.tab === 'weapon' ? 'まだ武器がありません。' : share.tab === 'ship' ? 'まだ艦がありません。' : 'まだ機体がありません。');
    } catch (e) { if (late()) return; sNote(e.message === '見つかりません。' ? 'みんなの機体は準備中です（サーバーがまだ対応していません）。' : e.message, true); return false; }   // （false：一覧を読めなかった）
  }
  $('#shMore').onclick = () => { share.page++; loadShare(true); };
  const find = () => { share.q = $('#shQ').value.trim().slice(0, 40); return loadShare(); };
  $('#shFind').onclick = find;
  $('#shQ').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); find(); } });
  $('#shFindClear').onclick = () => { $('#shQ').value = ''; find(); };
  $('#shWhoBack').onclick = () => { share.author = null; loadShare(); };
  // 作者名を押す：その人の公開している機体の一覧（issue 1464）
  const showAuthor = m => { share.author = { id: m.user_id, name: m.author }; box.querySelector('.box').scrollTop = 0; loadShare(); };

  /** 今の機体を投稿できるか調べる：できなければ理由を出して null、できれば送る中身 */
  async function ready(what) {
    if (!share.me) { sNote(`${what}するにはログインしてください。`, true); return null; }
    if (ctx.busy()) { sNote('パーツエディタを閉じてから、もう一度押してください。', true); return null; }
    const why = ctx.problem();
    if (why) {
      // 理由は一覧の下でなく、押したボタンのすぐ下に出す。どのパーツかが分かる時は、閉じてそれを選ぶボタンも（issue 1772）
      const at = $('#shCheck'), bad = ctx.badParts?.() ?? [];
      sNote(''); at.hidden = false; at.style.color = 'var(--warn)'; at.textContent = why;
      if (bad.length) { const b = el('button', '', 'そのパーツを選ぶ'); b.id = 'shPickBad'; b.style.marginLeft = '8px'; b.onclick = () => { $('#shClose').click(); ctx.pickParts(bad); }; at.appendChild(b); }
      at.scrollIntoView({ block: 'nearest' });   // （「上書き」は下の方のカードから押す）
      return null;
    }
    const out = $('#shCheck'); out.hidden = false; out.style.color = ''; out.textContent = 'つながりと関節を調べています…';
    await new Promise(r => setTimeout(r, 30));
    let c;
    // （調べている間もページは動く。進み具合を出す）
    // 調べる途中で例外が出ても投稿は止めない（下の「問題が出ても止めない」と同じ。2026-12-06 Wijick さん「調べられませんでした：Cannot read
    // properties of undefined (reading '0')」で投稿できなかった）。例外の場所（ファイル:行）を出し、全文はコンソールへ：次の報告で場所が分かるように
    try { c = await ctx.check((done, total) => { out.textContent = `つながりと関節を調べています…（姿勢 ${done} / ${total}）`; }); }
    catch (e) { console.error('投稿の前のチェックで例外', e); c = { ok: false, thrown: true, text: '調べられませんでした：' + (e?.message ?? e) + errWhere(e) + '\n（チェックをせずに出します）' }; }
    out.textContent = c.text; out.style.color = c.ok ? '' : 'var(--warn)';
    // チェックで問題が出ても止めない（依頼主：チェックだめでも登録出来た方が良い）。出た問題は上の欄に残し、投稿の知らせに一言足す
    share.checkNote = c.ok ? '' : c.thrown ? 'つながり・関節のチェックができませんでした（上の欄）。そのまま出しました。' : 'つながり・関節のチェックで問題が出ています（上の一覧）。そのまま出しました。';
    return { unit: markEdited(ctx.doc()), ai: $('#shAi').value.trim().slice(0, 40), role: ctx.role(), thumb: ctx.thumb() };
  }
  // 「投稿」「上書き」は、どの道で終わっても知らせを出す（issue 2016）。送っている間にもう一度押しても 1 回だけ
  let sendingNow = false;
  const notSent = (what, why) => sNote(`${what}していません：${why}`, true);
  /** what（投稿・上書き）を送る：調べる → ask で確かめる（null なら画面の中でもう確かめた）→ 送る。送れたらサーバーの答え、送らなかったら（知らせを出して）null */
  async function send(what, ask, path, method, more = {}) {
    if (sendingNow) return null;
    sendingNow = true;
    try {
      const body = await ready(what);
      if (!body) return null;
      if (ask && !confirm(ask)) { notSent(what, '確認の窓で「キャンセル」になりました。窓が出なかった時は、このページを開き直してください。'); return null; }
      sNote(`${what}する機体を送っています…`);
      return await sendModel(path, method, { ...more, ...body });
    } catch (e) {
      if (refused(e)) return null;
      if (!e.status) console.error(what + 'の途中で例外', e);
      notSent(what, OLD_SERVER.test(e.message) ? 'サーバーが、機体エディタ Ver2 の機体の投稿にまだ対応していません（サーバーの更新待ち）。' : e.message + (e.status ? '' : errWhere(e)));
      return null;
    } finally { sendingNow = false; }
  }
  // ---- 更新メモ（server/central/modelnotes.ts）：いつ・何を直したか。上書きの時に書くか、後から足す ----
  // （一覧の答えに notes の無い、まだ対応していないサーバーでは、札にも出さず、上書きは今までの確認の窓だけ）
  const day = ms => new Date(ms).toLocaleDateString('ja-JP');
  const NOTE_MAX = 200;
  /** メモの欄を開く。overwrite：「上書き」から開いた（書いて、そのまま上書きする） */
  async function openMemo(m, overwrite) {
    const at = $('#shMemo'), name = ownName(m.title); at.innerHTML = ''; at.hidden = false;
    at.appendChild(el('h3', '', overwrite ? `「${name}」を今の機体で上書きします` : `「${name}」の更新メモ`));
    const row = el('div', 'ln'), shut = el('button', '', overwrite ? 'やめる' : '閉じる');
    shut.onclick = () => { at.hidden = true; };
    if (m.mine) {
      const t = el('textarea'); t.id = 'shMemoText'; t.maxLength = NOTE_MAX;
      t.placeholder = overwrite ? 'どこを直したかのメモ（200 文字まで。空でもよい）。だれでも読めます' : '後から足すメモ（200 文字まで）。だれでも読めます';
      const go = el('button', 'acc', overwrite ? '上書きする' : 'メモを足す'); go.id = 'shMemoGo';
      go.onclick = async () => {
        const note = t.value.trim();
        if (overwrite) { if (await overwriteWith(m, note)) at.hidden = true; return; }
        if (!note) { sNote('更新メモを書いてください。', true); return; }
        go.disabled = true;
        try { await central(`/api/models/${m.id}/notes`, 'POST', { note }); await loadShare(); await openMemo(m, false); sNote('更新メモを足しました。'); }
        catch (e) { go.disabled = false; sNote(e.message, true); }
      };
      at.appendChild(t); row.append(go);
    }
    row.append(shut); at.append(row);
    const list = el('div'); at.append(list);
    at.scrollIntoView({ block: 'nearest' }); $('#shMemoText')?.focus();
    try {
      const { notes } = await central(`/api/models/${m.id}/notes`);
      if (!notes.length && !overwrite) list.appendChild(el('div', 'hint', 'まだメモがありません。'));
      for (const n of notes) {
        const ln = el('div', 'past'); ln.append(el('time', '', day(n.at)), el('span', '', ownName(n.note)));
        if (m.mine && !overwrite) {
          const x = el('button', '', '削除');
          x.onclick = async () => {
            if (!confirm('この更新メモを削除しますか？元に戻せません。')) return;
            try { await central(`/api/models/${m.id}/notes/${n.id}`, 'DELETE'); await loadShare(); await openMemo(m, false); sNote('更新メモを削除しました。'); }
            catch (e) { sNote(e.message, true); }
          };
          ln.append(x);
        }
        list.appendChild(ln);
      }
    } catch (e) { sNote(e.message, true); }
  }
  /** 自分の機体 m を今の機体で上書きする。note：更新メモ（undefined：メモに対応していないサーバー。確認の窓で確かめる）。できたら true */
  async function overwriteWith(m, note) {
    const r = await send('上書き', note === undefined ? `「${ownName(m.title)}」を今の機体で上書きしますか？` : null, `/api/models/${m.id}`, 'PUT', note ? { note } : {});
    if (!r) return false;
    await loadShare();
    const at = m.hidden ? '（通報により非表示中なので、ほかの人の一覧には出ません）' : '「新着」での並びは、最初に投稿した時のままです。';
    const lost = note && !r.noted ? '更新メモは残せませんでした。' : '';
    sNote(`「${ownName(m.title)}」を上書きしました。${at}${lost}${share.checkNote ?? ''}`, !!lost || !!share.checkNote);
    return true;
  }

  /** 投稿した物がどのタブに出るか */
  const whereShown = role => ({ weapon: '「武器」のタブ', ship: '「艦」のタブ' })[group(role)] ?? '「新着」のタブ';

  function card(m) {
    const c = el('div', 'card'), th = el('div', 'th'), img = el('img');
    img.alt = ''; img.loading = 'lazy'; img.src = `${CENTRAL}/api/models/${encodeURIComponent(m.id)}/thumb?v=${m.updated_at}`;
    th.appendChild(img);
    if (m.rank) th.appendChild(el('span', 'rank', String(m.rank)));
    const nm = el('div', 'nm', m.title); nm.translate = false; c.append(th, nm);
    // （作者名は押せる：その人の機体の一覧。user_id を返さない前のサーバーでは押せない文字のまま）
    const meta = el('div', 'meta');
    if (typeof m.user_id === 'number') { const au = el('button', 'au', m.author); au.translate = false; au.title = `${ownName(m.author)} さんの機体の一覧`; au.onclick = () => showAuthor(m); meta.appendChild(au); }
    else meta.append(ownName(m.author ?? ''));
    meta.append(` ・ ${new Date(m.created_at).toLocaleDateString('ja-JP')} ・ ${m.part_count} 部品` + (ctx.kinds[m.role] ? ` ・ ${ctx.kinds[m.role]}` : '') + (m.month_likes ? ` ・ この月 ${m.month_likes} イイネ` : ''));
    c.appendChild(meta);
    const hasNotes = typeof m.notes === 'number';
    if (m.updated_at - m.created_at > 60_000) c.appendChild(el('div', 'meta', `更新：${day(m.updated_at)}`));
    if (m.last_note) { const l = el('div', 'meta memo', `${day(m.last_note.at)}　${ownName(m.last_note.note)}`); l.title = '一番新しい更新メモ'; c.appendChild(l); }
    // the accounts wearing it as their own skin in the game (issue #259 の 3; a central before it sends none, and nothing is shown)
    // （武器だけの作品は XS のスキンにならないので出さない、issue 1102）
    if (typeof m.use_count === 'number' && group(m.role) === 'xs') c.appendChild(el('div', 'meta uses', `スキンに使っている人：${m.use_count}人`));
    if (m.ai) c.appendChild(el('div', 'meta', `AI: ${ownName(m.ai)}`));
    if (m.perm) c.appendChild(el('div', 'meta perm', `パーツ：${permText(m.perm)}${m.perm.note ? `　「${ownName(m.perm.note)}」` : ''}`));
    if (m.hidden) c.appendChild(el('div', 'meta warn', '通報により非表示中（管理者が確認します）'));
    const btns = el('div', 'btns');
    const button = (label, fn, cls) => { const b = el('button', cls || '', label); b.onclick = fn; btns.appendChild(b); return b; };
    button('開く', () => openShared(m), 'acc');
    const heart = button(`♥ ${m.like_count}`, async () => {
      if (!share.me) { sNote('イイネするにはログインしてください。', true); return; }
      try {
        const r = await central(`/api/models/${m.id}/like`, m.liked ? 'DELETE' : 'POST');
        m.liked = r.liked; m.like_count = r.likes;
        heart.textContent = `♥ ${m.like_count}`; heart.classList.toggle('liked', m.liked);
      } catch (e) { sNote(e.message, true); }
    }, m.liked ? 'liked' : '');
    if (m.mine) {
      heart.disabled = true; heart.title = '自分の機体にはイイネできません';
      button('上書き', () => hasNotes ? openMemo(m, true) : overwriteWith(m));
      if (m.perm) button('許可', () => openModelPerm(m)).title = 'この機体のパーツを、ほかの人がどこまで使ってよいか';
      button('削除', async () => {
        if (!confirm(`「${ownName(m.title)}」を削除しますか？\n集まったイイネも消えます。元に戻せません。`)) return;
        try { await central(`/api/models/${m.id}`, 'DELETE'); c.remove(); sNote(`「${ownName(m.title)}」を削除しました。`); }
        catch (e) { sNote(e.message, true); }
      });
    } else button('通報', async () => {
      if (!share.me) { sNote('通報するにはログインしてください。', true); return; }
      const reason = prompt(`「${ownName(m.title)}」を通報します。理由を書いてください（原作の固有名詞、ふさわしくない形 など）`);
      if (reason === null) return;
      try { await central(`/api/models/${m.id}/report`, 'POST', { reason }); sNote('通報しました。ありがとうございます。'); }
      catch (e) { sNote(e.message, true); }
    });
    if (hasNotes && (m.notes || m.mine)) button(`更新メモ（${m.notes}）`, () => openMemo(m, false)).title = '作者が、いつ・何を直したか';
    c.appendChild(btns);
    return c;
  }

  async function openShared(m) {
    if (ctx.busy()) { sNote('パーツエディタを閉じてから、もう一度押してください。', true); return; }
    try {
      const r = await central(`/api/models/${m.id}`);
      if (!ctx.okToLeave(`「${ownName(m.title)}」を開きます`)) return;
      const from = r.model?.mine || m.mine ? null : { id: m.id, title: m.title, user_id: r.model?.user_id ?? m.user_id, author: r.model?.author ?? m.author };
      if (r.unit) ctx.openUnit(r.unit, m.title, from);
      else if (Array.isArray(r.scene)) ctx.openScene(r.scene, m.title, r.model?.role ?? '', r.model?.ai ?? '', from);
      else throw new Error('この機体は開けません（形が分かりません）。');
      close();
    } catch (e) { sNote(e.message, true); }
  }

  $('#shUpload').onclick = async () => {
    const title = $('#shTitle').value.trim();
    if (!title) { sNote('機体名を入れてください。', true); return; }
    if (share.me && share.perms && !share.perms.prefs) { openPerm(true); sNote('先に、使い方の許可を決めてください（1 回だけ）。', true); return; }
    const role = ctx.role();
    const r = await send('投稿', `「${ownName(title)}」を公開します。\nだれでも見られるようになります。よろしいですか？`, '/api/models', 'POST', { title });
    if (!r) return;
    $('#shTitle').value = '';
    share.q = $('#shQ').value = '';   // （探す言葉が残っていると、投稿した機体が一覧から外れて見えない。issue 2016）
    const listed = await setTab('mine');
    sNote(`「${ownName(title)}」を投稿しました。${listed === false ? '一覧を読めませんでした。少し待って「自分の機体」を押してください。' : `「自分の機体」と${whereShown(role)}に出ます。`}${share.checkNote ?? ''}`, listed === false || !!share.checkNote);
  };
  $('#shClose').onclick = close;
  box.addEventListener('pointerdown', e => { if (e.target === box) close(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !box.hidden) { e.stopPropagation(); close(); } }, true);

  // 別窓が開けずにこのページごと行って戻った時：答えは #auth= の後ろ（サーバーには送られない）
  if (location.hash.startsWith('#auth=')) {
    const raw = location.hash.slice(6);
    history.replaceState(null, '', location.pathname + location.search);
    let ans;
    try { ans = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))); }
    catch { ans = { kind: 'error', error: 'ログインの答えを読めませんでした。もう一度お試しください。' }; }
    box.hidden = false; fillMonths();
    answered(ans).then(() => { if (ans.kind !== 'login') loadShare(); });
  }

  return {
    async open() {
      box.hidden = false; fillMonths(); sNote(''); $('#shCheck').hidden = true; $('#shMemo').hidden = true;
      if (!$('#shTitle').value) $('#shTitle').value = ctx.name().slice(0, 40);
      await loadMe();
      await loadShare();
    },
    active: () => !box.hidden,
    /** 作品 id の作者（openUnit の from と同じ形。自分の作品なら null）。確かめられない時は投げる */
    async originOf(id) {
      let m;
      try { m = (await central(`/api/models/${id}`)).model; }
      catch (e) { throw new Error(e.status === 404 ? '元の作品が「みんなの機体」に無いので、作者の許可を確かめられません。' : e.message); }
      if (typeof m?.user_id !== 'number') throw new Error('作者の許可を確かめられません。');
      return m.mine ? null : { id: m.id, title: m.title, user_id: m.user_id, author: m.author };
    },
    central: CENTRAL,
  };
}
