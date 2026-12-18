// デカール（機体エディタ Ver2。issue 1751 [テスター ポッチャさん 2026-12-11 #色々なツールへの要望「文字やエンブレムなどの画像を機体表面に貼り付けられるデカール機能」]）
// 文字・透過 PNG を、置いたパーツの面に貼る。今はエディタの中だけの見た目：ゲーム用の書き出し・みんなの機体への投稿（とその小さな絵）には入らない
// （人の上げた画像がほかのプレイヤーの画面に出るので、出してよい物の決めを依頼主に聞いてから載せる。issue 1751 の「やること」3）。
// 置いたパーツに item.decals = [デカール…] として持つ（パーツと一緒に保存・元に戻す・複製・外す。左右の反転の写しには写さない）。
//   デカール = { on: 'main' | 骨の入れ物の名前, p: [x, y, z] 貼った点, n: [x, y, z] 面の向き（どちらもパーツの入れ物の座標）,
//               size: 幅（エディタの単位）, rot: 角度（度）, kind: 'text' | 'img',
//               text, font, bold, color（文字）／ img: PNG の data URL, w, h（画像。長い辺は DECAL_PX まで） }
// 形は three の DecalGeometry（面へ投影した薄い形）を、貼った点の近くの部品の形から作る。光らない・当たり判定なし・押せない（押すと下のパーツ）。
import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const DECAL_PX = 256;          // 画像の長い辺の上限（px）[独自：要望「画像の解像度に上限を設ける」]
export const DECAL_MAX = 32;          // 1 つの機体に貼れる数 [独自]
export const DECAL_BYTES = 1.5e6;     // 1 つの機体の画像の合計（data URL の文字数）。ブラウザの保存（localStorage）が溢れないように [独自]
export const DECAL_TEXT_MAX = 24;     // 文字の長さ [独自]
export const FONTS = [
  ['sans-serif', 'ゴシック'], ['serif', '明朝'], ['monospace', '等幅'],
  ['Impact, "Arial Black", sans-serif', '太い英字'], ['"Courier New", monospace', 'タイプライター'], ['"Segoe Script", cursive', '筆記体'],
];
const DEPTH = 0.6;   // 投影の奥行き（幅に対する比）。薄い板の裏まで届かないように、面の向きの逆の三角形は捨てる

/** 新しい文字のデカール（貼る前の値） */
export const newText = () => ({ kind: 'text', text: '01', font: FONTS[0][0], bold: true, color: '#f2f2f2', size: 0.12, rot: 0 });

// ---- 絵（テクスチャ） ----
const TEX = new Map();
function textCanvas(d) {
  const fs = 96, cv = document.createElement('canvas'), c = cv.getContext('2d');
  const font = `${d.bold ? 'bold ' : ''}${fs}px ${d.font || 'sans-serif'}`;
  c.font = font;
  const w = Math.max(8, Math.ceil(c.measureText(d.text || ' ').width) + 16), h = Math.round(fs * 1.25);
  cv.width = w; cv.height = h;
  c.font = font; c.fillStyle = d.color || '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(d.text || ' ', w / 2, h / 2 + fs * 0.04);
  return cv;
}
/** デカールの絵と縦横比 { tex, aspect }（縦横比 = 幅 / 高さ） */
export function texOf(d) {
  const key = d.kind === 'img' ? d.img : `t|${d.text}|${d.font}|${d.bold ? 1 : 0}|${d.color}`;
  let e = TEX.get(key);
  if (!e) {
    if (d.kind === 'img') {
      const img = new Image(), tex = new THREE.Texture(img);
      img.onload = () => { tex.needsUpdate = true; };
      img.src = d.img;
      e = { tex, aspect: (d.w || 1) / (d.h || 1) };
    } else {
      const cv = textCanvas(d);
      e = { tex: new THREE.CanvasTexture(cv), aspect: cv.width / cv.height };
    }
    e.tex.colorSpace = THREE.SRGBColorSpace; e.tex.anisotropy = 4;
    if (TEX.size > 200) { for (const v of TEX.values()) v.tex.dispose(); TEX.clear(); }
    TEX.set(key, e);
  }
  return e;
}
const MAT = new Map();
function matOf(tex) {
  let m = MAT.get(tex);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.02, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, metalness: 0.2, roughness: 0.6, side: THREE.DoubleSide });
    MAT.set(tex, m);
  }
  return m;
}

/** PNG などの画像ファイル → { img: data URL, w, h }（長い辺を DECAL_PX までに縮める。透けはそのまま PNG で） */
export function readImage(file) {
  return new Promise((ok, ng) => {
    const r = new FileReader();
    r.onerror = () => ng(new Error('ファイルを読めませんでした'));
    r.onload = () => {
      const img = new Image();
      img.onerror = () => ng(new Error('画像として読めませんでした（PNG を選んでください）'));
      img.onload = () => {
        const k = Math.min(1, DECAL_PX / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        ok({ img: cv.toDataURL('image/png'), w, h });
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}

/** 機体ぜんたいのデカールの数と画像の大きさ */
export function decalLoad(items) {
  let n = 0, bytes = 0;
  for (const it of items) for (const d of it.decals ?? []) { n++; if (d.kind === 'img') bytes += d.img?.length ?? 0; }
  return { n, bytes };
}

/** 置いたパーツの入れ物（'main' はパーツの Group、ほかは骨ごとの入れ物）。押した部品から上へたどって見つける */
export function holderOfHit(obj, g) {
  for (let o = obj; o; o = o.parent) {
    if (o === g) return { key: 'main', h: g };
    for (const [k, e] of g.userData.extra) if (o === e) return { key: k, h: e };
  }
  return null;
}

/** 押した所（Raycaster の当たり）から、貼る点と向き（入れ物の座標）。面は両面に見えるので、見ている側を向ける */
export function spotOf(hit, holder, rayDir) {
  const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : rayDir.clone().negate();
  if (n.dot(rayDir) > 0) n.negate();
  const inv = new THREE.Matrix4().copy(holder.matrixWorld).invert();
  const p = hit.point.clone().applyMatrix4(inv), nl = n.clone().transformDirection(inv);
  const r = v => Math.round(v * 1e5) / 1e5;
  return { p: [p.x, p.y, p.z].map(r), n: [nl.x, nl.y, nl.z].map(r) };
}

// ---- 形を作る ----
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _e = new THREE.Euler();
let made = [];   // 作ったデカールのメッシュ（作り直す時に外して捨てる）
let hidden = false;
export function clearDecals() {
  for (const m of made) { m.parent?.remove(m); m.geometry.dispose(); }
  made = [];
}
/** 世界の座標の形から、面の向きの逆を向く三角形（板の裏・投影の箱の奥）を捨てる */
function frontOnly(geo, nW) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv, keep = [];
  for (let t = 0; t < pos.count; t += 3) {
    let dot = 0;
    for (let k = 0; k < 3; k++) dot += nor.getX(t + k) * nW.x + nor.getY(t + k) * nW.y + nor.getZ(t + k) * nW.z;
    if (dot / 3 > 0.15) keep.push(t);
  }
  if (keep.length * 3 === pos.count) return geo;
  const out = new THREE.BufferGeometry(), P = new Float32Array(keep.length * 9), N = new Float32Array(keep.length * 9), U = new Float32Array(keep.length * 6);
  keep.forEach((t, i) => { for (let k = 0; k < 3; k++) { for (let c = 0; c < 3; c++) { P[i * 9 + k * 3 + c] = pos.array[(t + k) * 3 + c]; N[i * 9 + k * 3 + c] = nor.array[(t + k) * 3 + c]; } U[i * 6 + k * 2] = uv.array[(t + k) * 2]; U[i * 6 + k * 2 + 1] = uv.array[(t + k) * 2 + 1]; } });
  out.setAttribute('position', new THREE.BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.BufferAttribute(N, 3)); out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  geo.dispose();
  return out;
}
/** 1 枚のデカールを、その入れ物の中の部品の面に作る。部品の入れ物（蝶番など）ごとに 1 つのメッシュ（部品ごとの形はつないで 1 回で描く）。作れた数を返す */
function buildOne(d, holder) {
  const W = holder.matrixWorld;
  const pW = new THREE.Vector3(...d.p).applyMatrix4(W), nW = new THREE.Vector3(...d.n).transformDirection(W);
  const upW = new THREE.Vector3(0, 1, 0).transformDirection(W);
  if (Math.abs(upW.dot(nW)) > 0.98) upW.set(0, 0, -1).transformDirection(W);   // （上・下を向いた面：前後を上にする）
  _m.lookAt(pW.clone().add(nW), pW, upW);
  _q.setFromRotationMatrix(_m).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (d.rot ?? 0) * Math.PI / 180));
  _e.setFromQuaternion(_q);
  holder.getWorldScale(_s);
  const sc = (Math.abs(_s.x) + Math.abs(_s.y) + Math.abs(_s.z)) / 3, { tex, aspect } = texOf(d);
  const w = Math.max(0.005, d.size ?? 0.12) * sc, size = new THREE.Vector3(w, w / aspect, Math.max(w, w / aspect) * DEPTH);
  const reach = size.length() / 2;
  const byParent = new Map();
  holder.traverse(o => {
    if (!o.isMesh || !o.userData.pc || o.userData.decal || o.userData.pc.blockout || !o.visible) return;
    const geo = o.geometry; if (!geo.attributes.position || !geo.attributes.normal) return;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    const c = geo.boundingSphere.center.clone().applyMatrix4(o.matrixWorld), r = geo.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis();
    if (c.distanceTo(pW) > r + reach) return;
    let g = new DecalGeometry(o, pW, _e, size);
    if (!g.attributes.position?.count) { g.dispose(); return; }
    g = frontOnly(g, nW);
    if (!g.attributes.position.count) { g.dispose(); return; }
    const par = o.parent;
    if (!byParent.has(par)) byParent.set(par, []);
    byParent.get(par).push(g);
  });
  let n = 0;
  for (const [par, gs] of byParent) {
    const inv = new THREE.Matrix4().copy(par.matrixWorld).invert();
    for (const g0 of gs) g0.applyMatrix4(inv);
    const one = gs.length > 1 ? mergeGeometries(gs) : gs[0];
    if (one !== gs[0] && one) for (const g0 of gs) g0.dispose();
    for (const g of one ? [one] : gs) {
      const m = new THREE.Mesh(g, matOf(tex));
      m.raycast = () => {};   // （押すと下のパーツ）
      Object.assign(m.userData, { decal: true, noHit: true, decalOf: d });
      m.renderOrder = 2; m.visible = !hidden;
      par.add(m); made.push(m); n++;
    }
  }
  return n;
}
/** 全部のデカールを作り直す（パーツの形・置き方を作り直した後に）。groups は items と同じ並び */
export function buildDecals(items, groups, root) {
  clearDecals();
  if (!items.some(it => it?.decals?.length)) return;
  root.updateMatrixWorld(true);
  items.forEach((it, i) => {
    const g = groups[i]; if (!g || !it.decals?.length) return;
    for (const d of it.decals) {
      const h = d.on === 'main' || !d.on ? g : g.userData.extra.get(d.on);
      if (h && h.parent && Array.isArray(d?.p) && Array.isArray(d?.n)) buildOne(d, h);   // （貼った点・向きの無い物は描かない：issue 1973）
    }
  });
}
/** 見せる・隠す（みんなの機体の小さな絵には写さない） */
export function hideDecals(on) { hidden = !!on; for (const m of made) m.visible = !hidden; }

// ---- まとめる（依頼主 2026-12-16「ゲームに出せるのは4枚にしなよ」「複数を1枚にまとめる機能は、エディタ自体に実装すべきでしょ」）----
// エディタでは何枚でも貼れる（DECAL_MAX）。ゲームに出せるのは 1 機体 GAME_DECAL_MAX 枚まで：多い時は、同じパーツに貼った何枚かを、
// その並びのまま 1 枚の画像デカールに描き直す（1 枚 = ゲームで 1 回の描画・1 つの絵）。
export const GAME_DECAL_MAX = 4;      // ゲームに出せる数（1 つの機体）[依頼主 2026-12-16]
export const MERGE_PX = 1024;         // まとめた画像の長い辺の上限（px）[独自：元の細かさを保ち、保存の大きさに収まる所]
const MERGE_TILT = 60;                // まとめられる面の向きの開き（度）：これより違う向きの面どうしは、1 枚の投影では写らない [独自]

/** 面の向き n（入れ物の座標）と角度 rot の時の、デカールの横（x）と縦（y）：buildOne の lookAt と同じ決め方 */
function axesOf(n, rot) {
  const z = n.clone().normalize(), up = new THREE.Vector3(0, 1, 0);
  if (Math.abs(up.dot(z)) > 0.98) up.set(0, 0, -1);
  const x = new THREE.Vector3().crossVectors(up, z).normalize(), y = new THREE.Vector3().crossVectors(z, x);
  const a = (rot ?? 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: x.clone().multiplyScalar(c).addScaledVector(y, s), y: x.multiplyScalar(-s).addScaledVector(y, c) };
}
/** デカールの元の絵（canvas か読み終えた Image）と縦横の px */
async function sourceOf(d) {
  if (d.kind !== 'img') { const cv = textCanvas(d); return { src: cv, iw: cv.width, ih: cv.height }; }
  const img = new Image();
  await new Promise((ok, ng) => { img.onload = ok; img.onerror = () => ng(new Error('画像を読めませんでした')); img.src = d.img; });
  return { src: img, iw: img.naturalWidth, ih: img.naturalHeight };
}
/** 同じパーツ・同じ入れ物に貼った何枚か（並びの順に下から上へ重ねる）を、見た目のまま 1 枚の画像デカールにする → { d } か { error } */
export async function mergeDecals(list) {
  if (list.length < 2) return { error: '2 枚以上選んでください' };
  const on = list[0].on ?? 'main';
  if (list.some(d => (d.on ?? 'main') !== on || !d.p || !d.n)) return { error: '同じパーツの、同じ動く所（骨）に貼ったものだけまとめられます' };
  const nAvg = new THREE.Vector3(), c = new THREE.Vector3();
  for (const d of list) { nAvg.add(new THREE.Vector3(...d.n).normalize()); c.add(new THREE.Vector3(...d.p)); }
  if (nAvg.lengthSq() < 1e-6) return { error: '向きが逆の面どうしはまとめられません' };
  nAvg.normalize(); c.multiplyScalar(1 / list.length);
  const cosMax = Math.cos(MERGE_TILT * Math.PI / 180);
  if (list.some(d => new THREE.Vector3(...d.n).normalize().dot(nAvg) < cosMax)) return { error: `向きが ${MERGE_TILT}° より違う面のデカールは、1 枚にまとめられません（同じ向きの面のものを選んでください）` };
  const { x: U, y: V } = axesOf(nAvg, 0);
  // 1 枚ずつ：元の絵・平面の上の中心と横・縦の向き・幅と高さ
  const parts = [];
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity, dens = 0;
  for (const d of list) {
    const s = await sourceOf(d), ax = axesOf(new THREE.Vector3(...d.n), d.rot ?? 0);
    const w = Math.max(0.005, d.size ?? 0.12), aspect = d.kind === 'img' ? (d.w || 1) / (d.h || 1) : s.iw / s.ih, h = w / aspect;
    const q = new THREE.Vector3(...d.p).sub(c);
    const P = [q.dot(U), q.dot(V)], X = [ax.x.dot(U), ax.x.dot(V)], Y = [ax.y.dot(U), ax.y.dot(V)];
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const u = P[0] + sx * w / 2 * X[0] + sy * h / 2 * Y[0], v = P[1] + sx * w / 2 * X[1] + sy * h / 2 * Y[1];
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    dens = Math.max(dens, s.iw / w);
    parts.push({ ...s, w, h, P, X, Y });
  }
  const spanU = maxU - minU, spanV = maxV - minV, k = Math.min(dens, MERGE_PX / Math.max(spanU, spanV));
  const cw = Math.max(1, Math.round(spanU * k)), ch = Math.max(1, Math.round(spanV * k));
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const g = cv.getContext('2d'), sx = cw / spanU, sy = ch / spanV;
  g.imageSmoothingQuality = 'high';
  for (const p of parts) {
    // 絵の px (ix, iy) → デカールの上の (x, y) = (-w/2 + ix·w/iw, h/2 - iy·h/ih) → 平面 (u, v) → まとめた絵の px (cx, cy) = ((u - minU)·sx, (maxV - v)·sy)
    const kx = p.w / p.iw, ky = p.h / p.ih, x0 = -p.w / 2, y0 = p.h / 2;
    g.setTransform(sx * kx * p.X[0], -sy * kx * p.X[1], -sx * ky * p.Y[0], sy * ky * p.Y[1],
      sx * (p.P[0] + x0 * p.X[0] + y0 * p.Y[0] - minU), sy * (maxV - (p.P[1] + x0 * p.X[1] + y0 * p.Y[1])));
    g.drawImage(p.src, 0, 0);
  }
  const mid = c.clone().addScaledVector(U, (minU + maxU) / 2).addScaledVector(V, (minV + maxV) / 2);
  const r = v => Math.round(v * 1e5) / 1e5;
  return { d: { kind: 'img', img: cv.toDataURL('image/png'), w: cw, h: ch, size: r(spanU), rot: 0, on, p: mid.toArray().map(r), n: nAvg.toArray().map(r), merged: list.length } };
}

/** ゲームに焼くデカール（置いたパーツの順で先の GAME_DECAL_MAX 枚）の形と絵（v2-decalglb.js bakeDecals へ）。
 *  形は root の座標（機体の座標。ゲーム用の書き出しと同じ）の三角形の並び → { shapes: [{ pos, uv, k（絵の番号） }], srcs: [canvas・Image] } */
export async function gameDecals(items, root) {
  const list = items.flatMap(it => it?.decals ?? []).slice(0, GAME_DECAL_MAX);
  if (!list.length) return { shapes: [], srcs: [] };
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), shapes = [], srcs = [];
  for (const d of list) {
    const ms = made.filter(m => m.userData.decalOf === d);
    if (!ms.length) continue;
    const img = texOf(d).tex.image;
    if (img instanceof HTMLImageElement && !img.complete) await img.decode().catch(() => {});
    const k = srcs.push(img) - 1;
    for (const m of ms) {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, M = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
      const pos = new Float32Array(g.attributes.position.count * 3), v = new THREE.Vector3();
      for (let i = 0; i < g.attributes.position.count; i++) { v.fromBufferAttribute(g.attributes.position, i).applyMatrix4(M); pos.set([v.x, v.y, v.z], i * 3); }
      shapes.push({ pos, uv: Float32Array.from(g.attributes.uv.array), k });
    }
  }
  return { shapes, srcs };
}
