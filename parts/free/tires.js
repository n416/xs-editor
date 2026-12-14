// 装輪式（タイヤで走る機体）のタイヤのパーツ（issue 1785 [テスター 赤味噌さん 2026-12-13 #色々なツールへの要望「脚のパーツにタイヤの溝が三人称視点でも
// 回っているのがわかりやすいタイヤパーツをいくつか追加してほしいです」]）。機体エディタ 1 の形式の部品の並び。体の座標（1 = 6 m、足の裏が y 0）。形と数値は全部 [独自]。
// 溝は、色の模様でなく接地面の山の形（横から見た輪郭の凹凸）で作り、山は溝の底より明るく、幅の列ごとに半分ずらす：後ろ上から見ても、回ると山が流れて見える。
// ホイールには色の違う腕（スポーク）を入れ、横からも回るのが見える。付く骨は「タイヤ」（freeparts.js：装輪式の時だけ自分の骨になる。ほかの時は腰）。
const r4 = v => Math.round(v * 1e4) / 1e4;
/** 山 n 個の歯車の形の輪郭（半径 r、溝の深さ d、山の幅の割合 w、ずらし off（山の間隔を 1 とした割合）） */
function gear(n, r, d, w, off = 0) {
  const pts = [], a = Math.PI * 2 / n;
  for (let i = 0; i < n; i++) for (const [t, q] of [[-w / 2, r - d], [-w / 2 + 0.06, r], [w / 2 - 0.06, r], [w / 2, r - d]]) {
    const th = (i + off + t) * a;
    pts.push([r4(Math.cos(th) * q), r4(Math.sin(th) * q)]);
  }
  return pts;
}
const R = 0.25, RUBBER = '#24262b', TREAD = ['#6a707c', '#50555f'], RIM = '#8b93a3', SPOKE = '#d0a23a';
const side = [0, Math.PI / 2, 0];   // （押し出しの向き z を、車軸の向き x へ）
const base = { op: 'add', bevel: 0, corner: 0, metal: 0.1, rough: 0.85, mirror: true, bone: 'tire', team: false };
/** タイヤ 1 本ぶん（左。mirror で右も）。at：真ん中、n：山の数、d：溝の深さ、w：山の幅の割合、rows：幅の列の数、W：幅、spokes：腕の数、more：全部の部品に足す物（繰り返し） */
export function tire({ at, r = R, n, d, w, rows, W, spokes, more = {} }) {
  const [x, y, z] = at, rw = W / rows, out = [];
  for (let i = 0; i < rows; i++) out.push({ ...base, kind: 'extrude', name: `タイヤの溝 ${i + 1}`, pts: gear(n, r, d, w, i % 2 ? 0.5 : 0), depth: r4(rw * 0.96), pos: [r4(x - W / 2 + rw * (i + 0.5)), y, z], rot: side, color: TREAD[i % 2], ...more });
  // （ゴムの側面：山の付け根より少し小さい筒を、幅いっぱいに）
  const s = r - d - 0.004, h = W / 2 + 0.006;
  out.push({ ...base, kind: 'lathe', name: 'タイヤの側面', pts: [[r4(s * 0.86), -h], [s, r4(-h + 0.02)], [s, r4(h - 0.02)], [r4(s * 0.86), h]], segments: 20, pos: [x, y, z], rot: [0, 0, Math.PI / 2], color: RUBBER, ...more });
  out.push({ ...base, kind: 'lathe', name: 'ホイール', metal: 0.5, rough: 0.5, pts: [[r4(s * 0.6), r4(-h - 0.006)], [r4(s * 0.66), r4(-h)], [r4(s * 0.66), r4(h)], [r4(s * 0.6), r4(h + 0.006)]], segments: 20, pos: [x, y, z], rot: [0, 0, Math.PI / 2], color: RIM, ...more });
  out.push({ ...base, kind: 'extrude', name: 'ホイールの腕', metal: 0.5, rough: 0.5, pts: gear(spokes, s * 0.56, s * 0.36, 0.5), depth: r4(W + 0.036), pos: [x, y, z], rot: side, color: SPOKE, ...more });
  return out;
}
const X = 0.52;
const BLOCK = { n: 12, d: 0.032, w: 0.6, rows: 2, W: 0.22, spokes: 5 };
const LUG = { n: 9, d: 0.048, w: 0.5, rows: 3, W: 0.27, spokes: 4 };
const ROAD = { n: 18, d: 0.02, w: 0.66, rows: 2, W: 0.16, spokes: 6 };
const one = t => tire({ ...t, at: [X, R, 0] });
const hull = { op: 'add', bevel: 0.015, corner: 0.02, metal: 0.4, rough: 0.5, bone: 'hips', team: false };
// 真ん中の 1 本（三輪車の前輪など、issue 1787 [テスター 赤味噌さん 2026-12-13「3輪 自動車のようにタイヤ1本をつけれる脚のパーツ」]。形は [独自]）：左右ミラーにせず x = 0 に置く
const midTire = (t, z = 0) => tire({ ...t, at: [0, R, z], more: { mirror: false } });
/** タイヤ 1 本をはさむフォーク（車軸・左右の腕・つなぎ・上への柱）。z：前後の場所、top：柱の上の高さ */
const fork = (z, top) => [
  { ...hull, bevel: 0, kind: 'lathe', name: 'フォークの車軸', pts: [[0.04, -0.215], [0.04, 0.215]], segments: 10, pos: [0, R, z], rot: [0, 0, Math.PI / 2], color: '#5a6272' },
  { ...hull, kind: 'extrude', name: 'フォークの腕', mirror: true, pts: [[-0.06, 0.18], [0.06, 0.18], [0.08, 0.62], [-0.08, 0.62]], depth: 0.05, pos: [0.175, 0, z], rot: side, color: '#c9ced6' },
  { ...hull, kind: 'extrude', name: 'フォークのつなぎ', pts: [[-0.21, 0.56], [0.21, 0.56], [0.15, 0.7], [-0.15, 0.7]], depth: 0.2, pos: [0, 0, z], color: '#5a6272' },
  { ...hull, kind: 'extrude', name: 'フォークの柱', pts: [[-0.09, 0.66], [0.09, 0.66], [0.09, top], [-0.09, top]], depth: 0.18, pos: [0, 0, z], color: '#2e3442' },
];
const PITCH = 0.54;   // （車軸の間隔：タイヤの直径 0.5 と少し）
export const FREE_SETS = [
  { id: 'f·tireblock', name: 'タイヤ（ブロック・溝が深い）', cat: 'タイヤ', tab: 'leg', parts: one(BLOCK) },
  { id: 'f·tirelug', name: 'タイヤ（幅広・大きな山）', cat: 'タイヤ', tab: 'leg', parts: one(LUG) },
  { id: 'f·tireroad', name: 'タイヤ（細身・細かい溝）', cat: 'タイヤ', tab: 'leg', parts: one(ROAD) },
  { id: 'f·tire1', name: 'タイヤ 1 本の脚（真ん中・フォークつき）', cat: 'タイヤ', tab: 'leg', parts: [...midTire(BLOCK), ...fork(0, 1.24)] },
  { id: 'f·tirefork', name: 'フォークだけ（自分のタイヤを 1 本付ける脚）', cat: 'タイヤ', tab: 'leg', parts: fork(0, 1.24) },
  // 三輪：前の真ん中に 1 本、後ろに左右 1 本ずつ。台の上に腰が載る
  { id: 'f·tire3', name: 'タイヤ 3 輪の足回り（前 1 本・後ろ 2 本）', cat: 'タイヤ', tab: 'leg', parts: [
    ...midTire(BLOCK, 0.72), ...fork(0.72, 0.8),
    ...tire({ ...BLOCK, at: [X, R, -0.5] }),
    { ...hull, bevel: 0, kind: 'lathe', name: '車軸', pts: [[0.045, -0.46], [0.045, 0.46]], segments: 10, pos: [0, R, -0.5], rot: [0, 0, Math.PI / 2], color: '#5a6272' },
    { ...hull, kind: 'extrude', name: '車体の足回り', pts: [[-0.34, 0.16], [0.34, 0.16], [0.36, 0.5], [0.3, 0.78], [-0.3, 0.78], [-0.36, 0.5]], depth: 0.9, pos: [0, 0, -0.35], color: '#c9ced6' },
    { ...hull, kind: 'extrude', name: '車体の前の梁', pts: [[-0.14, 0.66], [0.14, 0.66], [0.12, 0.82], [-0.12, 0.82]], depth: 0.8, pos: [0, 0, 0.42], color: '#5a6272' },
    { ...hull, kind: 'extrude', name: '車体の腰の台', pts: [[-0.24, 0.74], [0.24, 0.74], [0.2, 1.24], [-0.2, 1.24]], depth: 0.42, pos: [0, 0, 0], color: '#2e3442' },
  ] },
  // 装輪戦車の 8 輪（左右 4 本ずつ）：車軸と足回りの台つき。台の上に腰が載る
  { id: 'f·tire8', name: 'タイヤ 8 輪の足回り（車軸・台つき）', cat: 'タイヤ', tab: 'leg', parts: [
    ...tire({ ...BLOCK, at: [X, R, r4(-1.5 * PITCH)], more: { arrayCount: 4, arrayStep: [0, 0, PITCH] } }),
    { ...hull, bevel: 0, kind: 'lathe', name: '車軸', pts: [[0.045, -0.46], [0.045, 0.46]], segments: 10, pos: [0, R, r4(-1.5 * PITCH)], rot: [0, 0, Math.PI / 2], color: '#5a6272', arrayCount: 4, arrayStep: [0, 0, PITCH] },
    { ...hull, kind: 'extrude', name: '車体の足回り', pts: [[-0.34, 0.16], [0.34, 0.16], [0.38, 0.5], [0.34, 0.78], [-0.34, 0.78], [-0.38, 0.5]], depth: 2.0, pos: [0, 0, 0], color: '#c9ced6' },
    { ...hull, kind: 'extrude', name: '車体の上の張り出し', pts: [[-0.64, 0.56], [0.64, 0.56], [0.6, 0.68], [-0.6, 0.68]], depth: 2.1, pos: [0, 0, 0], color: '#5a6272' },
    { ...hull, kind: 'extrude', name: '車体の腰の台', pts: [[-0.24, 0.74], [0.24, 0.74], [0.2, 1.24], [-0.2, 1.24]], depth: 0.42, pos: [0, 0, 0], color: '#2e3442' },
  ] },
];
