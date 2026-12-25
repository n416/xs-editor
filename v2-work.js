// 機体エディタ Ver2：パーツエディタで直している途中の控え（issue 2122 [匿名希望0907 さん 2026-12-25 #色々なツールへの要望; 作り 独自]）。
// 直したパーツの中身は前から操作のたびに自分のパーツへ残していたが、「どのパーツを、どの機体の上で直していたか」は残らず、タブを閉じると機体は元の
// パーツのまま・「やめる」で戻す形も消えていた。操作が 1 つ終わるたびに { at, def, backup, replaced, isNew } をここに置き、終わったら消す。
//   at 時刻、def 直しているパーツ、backup 開いた時の { name, pieces }、replaced 入れ替えたカタログのパーツ { from, to }、isNew 新しく作ったパーツ
// 控えはページ（タブ）ごとに 1 つ。直している間は同じ名前の Web Locks を持つ：持たれている控えは、ほかのタブで今直している物なので尋ねない
// （タブを閉じる・ブラウザが落ちると、ブラウザが錠を放す）。
import { Store, WORK_PRE } from './v2-store.js';

export function workKeep(place) {
  const pre = `${WORK_PRE}${place}:`, mine = pre + Math.random().toString(36).slice(2, 10);
  let letGo = null, last = 0;
  const hold = () => {
    if (letGo || !navigator.locks) return;
    const done = new Promise(ok => { letGo = ok; });
    navigator.locks.request(mine, () => done).catch(() => { /* 錠の使えないページ：控えはそのまま使う */ });
  };
  return {
    /** 控えを今の中身に書き直す */
    put(rec) { hold(); last = Math.max(Date.now(), last + 1); return Store.set(mine, JSON.stringify({ at: last, ...rec })); },
    /** このページの控えを消す（パーツエディタを閉じた） */
    clear() { letGo?.(); letGo = null; return Store.del(mine); },
    has: () => Store.get(mine) != null,
    /** 前のページが残した控えの、一番新しい物 { key, rec }。無ければ null */
    async left() {
      let held = new Set();
      try { held = new Set((await navigator.locks.query()).held.map(l => l.name)); } catch { /* 錠の使えないページ */ }
      const all = [];
      for (const key of Store.keys(pre)) {
        if (key === mine || held.has(key)) continue;
        let rec = null; try { rec = JSON.parse(Store.get(key)); } catch { /* 壊れた控え */ }
        if (rec?.def?.id && Array.isArray(rec.def.pieces) && Array.isArray(rec.backup?.pieces)) all.push({ key, rec }); else void Store.del(key);
      }
      return all.sort((a, b) => b.rec.at - a.rec.at)[0] ?? null;
    },
    drop: key => Store.del(key),
  };
}
