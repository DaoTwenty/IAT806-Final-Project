// A new note needs something on the map that plays it: the right kind of thing, at the right place, height and width.
//   what    fits the land there, and goes with the notes around it (lakes among lakes, round fields among round fields)
//   from    the view itself, or anywhere on Earth (library.js): the place whose surroundings look most alike
//   how     the real pixels, scaled; the land around it is tinted to match, and its edge is blended softly
//   check   the same test as everything else (visible.js); if it can't be seen, the next candidate is tried
// A line of notes is a road or a river, drawn in the colour of the ones around it.

import { picture, addEdit, removeEdit, keepEdit } from './edits.js';
import { shapeStands, lineStands, lookFar } from './visible.js';
import { even } from './paths.js';
import { LIBRARY } from './library.js';

export const WORDS = { island: 'an island', water: 'a lake', circle: 'a round field', trees: 'a wood', fields: 'a field', town: 'a town', bare: 'bare ground', snow: 'ice', place: 'a landmark', road: 'a road', flow: 'a river', edge: 'an edge' };
const FIELD = 800;                                    // metres: a round field, unless you drag a length
const RES = 2;                                        // picture pixels per screen pixel, so it stays sharp when you zoom in
const GROW = { island: [2, 1.3], circle: [3, 1.8], town: [0, 8] }, SOFT = [6, 4];      // pixels: past the outline, blur

// what could be there, best first. at: { x, y, w, h } in world units (centre, size)
export function kindsFor(at, seen, notes, view) {
  const under = {};
  for (let j = 0; j < 7; j++) for (let i = 0; i < 7; i++) { const k = seen.land(at.x + (i / 6 - 0.5) * at.w, at.y + (j / 6 - 0.5) * at.h) || 'none'; under[k] = (under[k] || 0) + 1 / 49; }
  const ground = (under.water || 0) > 0.8 ? 'water' : Object.entries(under).filter(([k]) => k !== 'water' && k !== 'none').sort((a, b) => b[1] - a[1])[0]?.[0] || 'water';
  const m = view.metresPerPixel(at.y), r = at.free ? FIELD / 2 : at.w * view.scale * m / 2, farm = r * 2 / m > 17 && r > 140 && r < 950 ? 1.3 : 0, high = view.zoom < 10.3 ? 1 : 0;
  const can = { water: { island: 1 }, trees: { water: 1, fields: 0.6, town: 0.5 * high }, fields: { circle: farm, water: 0.6, trees: 0.7, town: 0.8 * high },
    town: { trees: 0.8, water: 0.7, fields: 0.4 }, bare: { circle: 0.8 * farm, water: 0.7, town: 0.5 * high, fields: 0.3 }, snow: { bare: 0.8, water: 0.6 } }[ground];
  const near = {};
  let all = 0.3;
  for (const e of notes) if (e.src) { const k = e.src.island ? 'island' : e.stream, d = Math.abs((e.src.left + e.src.right) / 2 - at.t), n = Math.exp(-d * 6); near[k] = (near[k] || 0) + n; all += n; }
  return Object.entries(can).filter(([, v]) => v).map(([k, v]) => [k, v * (0.5 + 3 * (near[k] || 0) / all)]).sort((a, b) => b[1] - a[1]).map(([k]) => k);
}

const boxOf = (loop) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of loop) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };

// at: { x0: left, y: centre, w: width, maxH, t, free: no length was asked for } in world units. -> the new edit, or null
export async function addThing(layers, view, spot, seen, notes) {
  const px = 1 / view.scale, target = look(seen, spot), kinds = kindsFor({ ...spot, x: spot.x0 + spot.w / 2, h: Math.min(spot.w, spot.maxH) }, seen, notes, view);
  for (const kind of kinds) {
    const at = spot.free && kind === 'circle' ? { ...spot, w: FIELD / view.metresPerPixel(spot.y) * px } : spot;
    for (const ref of refs(kind, at, target, seen, notes, view).slice(0, 4)) {
      const b = boxOf(ref.loop), k = Math.min(at.w / (b[2] - b[0]), at.maxH / (b[3] - b[1])), flip = kind !== 'bare' && Math.random() < 0.5;
      const put = await copy(layers.imagery, ref, b, k, flip, at, kind, px);
      if (!put) continue;
      const e = addEdit({ type: 'add', kind: kind === 'island' ? ref.kind : kind, island: kind === 'island', city: kind === 'town', box: put.box, loop: put.loop, group: spot.group, from: ref.place || '' }, put.canvas, false);
      if (shapeStands(put.loop, seen.color, px, e.city).stands > 0) { keepEdit(e); return { ...e, word: WORDS[kind] }; }
      removeEdit(e.id);
    }
  }
  return null;
}

// the average look of the land where it will go
function look(seen, at) {
  const l = [];
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const c = seen.color(at.x0 + at.w * i / 7, at.y + (j / 7 - 0.5) * Math.min(at.w, at.maxH)); if (c) l.push(lookFar.look(c)); }
  return lookFar.mean(l);
}

// real ones to copy: cheapest first
function refs(kind, at, target, seen, notes, view) {
  const out = [], metres = at.w * view.scale * view.metresPerPixel(at.y), fits = (s) => (kind === 'island' ? s.island : s.kind === kind && !s.island);
  for (const e of notes) {
    const s = e.src;
    if (!s || !fits(s) || s.edit) continue;
    const loop = s.loops.reduce((a, b) => (b.length > a.length ? b : a)), { inside, outside, stands } = shapeStands(loop, seen.color, 1 / view.scale, s.city), b = boxOf(loop), ratio = at.w / (b[2] - b[0]);
    if (stands && ratio < 2.2 && ratio > 0.3) out.push({ loop, kind: s.kind, inside, cost: lookFar.far(outside, target) + 7 * Math.abs(Math.log2(ratio)) - 22, tall: (b[3] - b[1]) / (b[2] - b[0]) });
  }
  for (const s of LIBRARY) if (fits(s)) out.push({ ...s, loop: s.p.map(([x, y]) => [s.x + x * s.w / 999, s.y + y * s.w / 999]), cost: lookFar.far(s.outside, target) + 3 * Math.abs(Math.log2(metres / s.metres)), tall: s.h });
  for (const r of out) r.cost += Math.random() * 9 + 25 * Math.max(0, Math.log2(r.tall * at.w / at.maxH)) + (lookFar.far(r.inside, target) < 18 ? 60 : 0);
  return out.sort((a, b) => a.cost - b.cost);
}

async function copy(imagery, ref, b, k, flip, at, kind, px) {
  const bw = b[2] - b[0], bh = b[3] - b[1], pad = 22 * px / k, [grow, blur] = GROW[kind] || SOFT;
  const src = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad], W = Math.round((bw + 2 * pad) * k / px * RES), H = Math.round((bh + 2 * pad) * k / px * RES);
  const left = at.x0 + 0.15 * px, to = [left - pad * k, at.y - bh * k / 2 - pad * k, left + bw * k + pad * k, at.y + bh * k / 2 + pad * k];
  const [from, under] = await Promise.all([picture(imagery, src, W, H, false), picture(imagery, to, W, H)]);
  if (!from || !under) return null;
  const pts = ref.loop.map(([x, y]) => { const u = (x - src[0]) / (src[2] - src[0]); return [flip ? 1 - u : u, (y - src[1]) / (src[3] - src[1])]; });
  if (flip) { const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').drawImage(from.canvas, 0, 0); from.save(); from.scale(-1, 1); from.drawImage(c, -W, 0); from.restore(); }
  const inside = mask(W, H, (c) => { trace(c, pts, W, H); c.fill(); }, 5 * RES);
  const alpha = mask(W, H, (c) => { trace(c, pts, W, H); c.fill(); if (grow) { c.lineWidth = 2 * grow * RES; c.stroke(); } }, blur * RES);
  const im = from.getImageData(0, 0, W, H), bg = under.getImageData(0, 0, W, H).data, d = im.data, off = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < W * H; i++) if (inside[i] < 0.1 && (alpha[i] > 0.04 || kind === 'town')) { n++; for (let j = 0; j < 3; j++) off[j] += bg[i * 4 + j] - d[i * 4 + j]; }
  for (let i = 0; i < W * H; i++) {
    const tint = n ? (1 - inside[i] * (kind === 'town' ? 0.5 : 1)) / n : 0;
    for (let j = 0; j < 3; j++) d[i * 4 + j] += off[j] * tint;
    d[i * 4 + 3] = 255 * alpha[i];
  }
  from.putImageData(im, 0, 0);
  return { canvas: from.canvas, box: to, loop: pts.map(([u, v]) => [to[0] + u * (to[2] - to[0]), to[1] + v * (to[3] - to[1])]) };
}

function trace(c, pts, W, H) { c.beginPath(); pts.forEach(([u, v], i) => (i ? c.lineTo(u * W, v * H) : c.moveTo(u * W, v * H))); c.closePath(); }

// a drawing as numbers 0-1, blurred (three box blurs: Safari has no canvas blur)
export function mask(W, H, draw, blur) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = ctx.strokeStyle = '#fff';
  ctx.lineJoin = ctx.lineCap = 'round';
  draw(ctx);
  const d = ctx.getImageData(0, 0, W, H).data, r = Math.max(0, Math.round(blur));
  let a = new Float32Array(W * H), b = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) a[i] = d[i * 4 + 3] / 255;
  for (let pass = 0; pass < (r ? 6 : 0); pass++) {
    const along = pass % 2 ? [H, W, W, 1] : [W, H, 1, W];
    const [n, lines, step, next] = along;
    for (let l = 0; l < lines; l++) {
      let sum = 0;
      const at = (k) => (k < 0 || k >= n ? 0 : a[l * next + k * step]);
      for (let k = -r; k < r; k++) sum += at(k);
      for (let k = 0; k < n; k++) { sum += at(k + r); b[l * next + k * step] = sum / (2 * r + 1); sum -= at(k - r); }
    }
    [a, b] = [b, a];
  }
  return a;
}

// points: the phrase, in world units, left to right. -> the new edit, or null
export function addLine(view, points, seen, notes) {
  const px = 1 / view.scale;
  let path = points;
  for (let k = 0; k < 3; k++) path = [path[0], ...path.slice(1).flatMap((b, i) => { const a = path[i]; return [[a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]]; }), path.at(-1)];
  path = even(path, 0, 4 * px);
  if (path.filter(([x, y]) => seen.land(x, y) === 'water').length > path.length * 0.25) return null;
  const count = (k) => notes.filter((e) => e.stream === k && e.line && !e.line.edge).length, river = { kind: 'flow', width: 4.6 }, road = { kind: 'road', width: 2.5 };
  for (const how of view.zoom < 8.5 ? [river] : count('flow') > count('road') ? [river, road] : [road, river]) {
    const wave = how.kind === 'flow' ? 8 : 0.8, p0 = Math.random() * 9;
    const line = even(path.map(([x, y], i) => {          // a river winds, a road hardly
      const [ax, ay] = path[Math.max(0, i - 4)], [bx, by] = path[Math.min(path.length - 1, i + 4)], d = Math.hypot(bx - ax, by - ay) || 1;
      const off = px * wave * Math.min(1, i / 8, (path.length - 1 - i) / 8) * (0.65 + 0.35 * Math.sin(i / 23 + p0)) * (Math.sin(i / 5.5 + p0 + 1.4 * Math.sin(i / 17)) + 0.35 * Math.sin(i / 2.6));
      return [x - (by - ay) / d * off, y + (bx - ax) / d * off];
    }), 0, 3 * px);
    const known = notes.filter((e) => e.stream === how.kind && e.line && !e.line.edge && !e.line.edit)[0]?.line.path.filter((_, i) => i % 5 === 0).map(([x, y]) => seen.color(x, y)).filter(Boolean);
    const own = known?.length ? [0, 1, 2].map((k) => known.map((c) => c[k]).sort((a, b) => a - b)[Math.floor(known.length * (how.kind === 'road' ? 0.75 : 0.5))]) : null;
    for (const rgb of [own, ...(how.kind === 'road' ? [[168, 152, 122], [206, 196, 172], [84, 80, 76]] : [[34, 56, 62], [84, 116, 112], [18, 30, 38]])].filter(Boolean)) {
      const b = boxOf(line), pad = 8 * px, box = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad], res = Math.min(RES, 2400 * px / (box[2] - box[0])), s = res / px, W = Math.ceil((box[2] - box[0]) * s), H = Math.ceil((box[3] - box[1]) * s);
      const a = mask(W, H, (c) => { c.lineWidth = how.width * res; c.beginPath(); line.forEach(([x, y], i) => (i ? c.lineTo((x - box[0]) * s, (y - box[1]) * s) : c.moveTo((x - box[0]) * s, (y - box[1]) * s))); c.stroke(); }, 0.6 * res);
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const ctx = c.getContext('2d', { willReadFrequently: true }), im = ctx.createImageData(W, H);
      for (let i = 0; i < W * H; i++) if (a[i]) { const x = i % W, y = (i - x) / W, worn = 0.82 + 0.12 * Math.sin(x / 23 + y / 31) + 0.1 * (Math.random() - 0.5); for (let j = 0; j < 3; j++) im.data[i * 4 + j] = rgb[j] + 10 * (Math.random() - 0.5); im.data[i * 4 + 3] = 255 * Math.min(1, a[i] * 1.1) * worn; }
      ctx.putImageData(im, 0, 0);
      const e = addEdit({ type: 'add', kind: how.kind, box, path: line }, c, false);
      if (lineStands(even(line, 0, 5 * px), seen.color, px, false, how.kind === 'road') > 0) { keepEdit(e); return { ...e, word: WORDS[how.kind] }; }
      removeEdit(e.id);
    }
  }
  return null;
}
