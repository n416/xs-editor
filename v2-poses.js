// 「動かして確かめる」の、保存した姿勢（issue 2294 [テスター とりさん 2026-12-31 #色々なツールへの要望「編集のたびにスライダーを操作するのが面倒」]）
// 関節のつまみの値に名前を付けて、このブラウザ（localStorage）に置く。機体ごとではなくエディタ全体で 1 つの一覧で、別の機体にも当てられる。
// 確かめるための物なので、機体のデータ・書き出し・投稿には入れない。
import { own, t } from './words.js';

export const POSES_KEY = 'xsv2.poses';
export const POSE_MAX = 20;   // [独自]（issue 2294）
const NAME_MAX = 24;          // [独自]（右の欄の幅に入る長さ）

/** 保存してある姿勢 [{ name, v: { つまみの id: 度 } }]。壊れた物は飛ばす */
function read() {
  try {
    const a = JSON.parse(localStorage.getItem(POSES_KEY) ?? '[]');
    return Array.isArray(a) ? a.filter(p => p && typeof p.name === 'string' && p.v && typeof p.v === 'object') : [];
  } catch { return []; }
}
const write = a => { try { localStorage.setItem(POSES_KEY, JSON.stringify(a)); return true; } catch { return false; } };

/**
 * 欄を動かす。
 *   sliders：つまみの id の並び、usable(id)：今の機体にその関節があるか、get(id)：今の値、apply(値の並び)：つまみへ入れて姿勢にする
 *   moving()：ゲームの動きを選んでいるか（その間の上半身・腕はつまみの値ではないので、保存しない）、note(文, 注意か)
 */
export function initPoses({ sliders, usable, get, apply, moving, note }) {
  const nameEl = document.getElementById('poseName'), listEl = document.getElementById('poseList');
  function render() {
    listEl.replaceChildren(...read().map(p => {
      const row = document.createElement('div'), go = document.createElement('button'), del = document.createElement('button');
      row.className = 'saved';
      go.className = del.className = 'small';
      go.textContent = own(p.name); go.title = '押すと、この姿勢にする';
      del.textContent = '×'; del.title = 'この姿勢を一覧から消す';
      // 今の機体に無い関節の値は当てない（0 のまま）
      go.onclick = () => apply(sliders.map(k => (usable(k) && Number.isFinite(p.v[k]) ? p.v[k] : 0)));
      del.onclick = () => {
        if (!confirm(`保存した姿勢「${own(p.name)}」を消しますか？`)) return;
        if (!write(read().filter(q => q.name !== p.name))) note('姿勢の一覧を書き換えられませんでした（ブラウザの保存が止められています）', true);
        render();
      };
      row.append(go, del);
      return row;
    }));
  }
  function save() {
    if (moving()) { note('ゲームの動きを選んでいる間は、姿勢を保存できません。「（つまみで動かす）」にしてから、つまみで姿勢を作ってください', true); return; }
    const all = read();   // （別のタブで足した分も消さないよう、書く直前に読み直す）
    let name = nameEl.value.trim();
    if (!name) { let n = 1; while (all.some(p => p.name === t(`姿勢 ${n}`))) n++; name = t(`姿勢 ${n}`); }
    const at = all.findIndex(p => p.name === name);
    if (at < 0 && all.length >= POSE_MAX) { note(`保存できる姿勢は ${POSE_MAX} 個までです。古い物を × で消してから保存してください`, true); return; }
    if (at >= 0 && !confirm(`同じ名前の姿勢「${own(name)}」があります。今の姿勢で置き換えますか？`)) return;
    const rec = { name, v: Object.fromEntries(sliders.filter(usable).map(k => [k, get(k)])) };
    if (at >= 0) all[at] = rec; else all.push(rec);
    if (!write(all)) { note('姿勢を保存できませんでした（ブラウザの保存がいっぱいか、止められています）', true); return; }
    nameEl.value = ''; render(); note(`姿勢「${own(name)}」を保存しました`);
  }
  nameEl.maxLength = NAME_MAX;
  document.getElementById('bPoseSave').onclick = save;
  nameEl.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) save(); });
  addEventListener('storage', e => { if (e.key === POSES_KEY || e.key === null) render(); });
  render();
}
