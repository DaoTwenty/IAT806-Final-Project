// Strokes -> step functions -> notes. Knows scales and grids, not drawing UI or sound.
//
// A stroke is one continuous line in one ink: { id, ink, vel, pts: [[x, y], ...] } with x, y in
// 0-1 image space. It is resampled densely, every sample goes through the scanner (any shape:
// linear, quad, circle), and the samples are binned into grid cells along the loop. Each cell
// takes the median pitch of its samples, snapped to the scale. Neighbouring cells with the same
// pitch merge into one note, so the line becomes the closest step function and every step start
// is an onset. Cells the line never crosses are rests. One stroke is monophonic.
//
// Closed outlines (map areas) set closed: true, and edge picks which part of the outline sings:
// 'top' (highest pitch in each cell), 'bottom' (lowest), or the default 'median' for open lines.
import { allowedPitches, snap } from './notes.js';

const FREE_RES = 8;   // with grid "free", resolve strokes at 1/32 notes

function resample(pts, w, h, spacing) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const x1 = pts[i][0] * w, y1 = pts[i][1] * h;
    if (!i) { out.push([x1, y1]); continue; }
    const x0 = pts[i - 1][0] * w, y0 = pts[i - 1][1] * h;
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / spacing));
    for (let k = 1; k <= n; k++) out.push([x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n]);
  }
  return out;
}

const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

/**
 * One stroke -> runs [{ i0, i1, pitch }] (cell indices, inclusive) on a grid of `cells` steps.
 * o: { w, h, bars, grid, lo, hi, root, scale, flip }
 */
export function strokeRuns(stroke, scanner, o) {
  const res = o.grid || FREE_RES, cells = o.bars * 4 * res;
  const allowed = allowedPitches(o.lo, o.hi, o.root, o.scale);
  const bins = new Map();
  const pts = stroke.closed ? [...stroke.pts, stroke.pts[0]] : stroke.pts;
  const pick = { top: a => Math.max(...a), bottom: a => Math.min(...a) }[stroke.edge] || median;
  for (const [px, py] of resample(pts, o.w, o.h, Math.min(o.w, o.h) / 500)) {
    const r = scanner.map(px, py);
    if (!r) continue;
    const i = Math.min(cells - 1, Math.max(0, Math.floor(r.t * cells)));
    const v = o.flip ? 1 - r.v : r.v;
    (bins.get(i) || bins.set(i, []).get(i)).push(v);
  }
  const runs = [];
  for (const i of [...bins.keys()].sort((a, b) => a - b)) {
    const pitch = snap(o.lo + pick(bins.get(i)) * (o.hi - o.lo), allowed);
    const last = runs[runs.length - 1];
    if (last && last.i1 === i - 1 && last.pitch === pitch) last.i1 = i;
    else runs.push({ i0: i, i1: i, pitch });
  }
  return { runs, res, cells };
}

/** All strokes -> notes in the same shape buildNotes() makes, so every output and the roll work as-is.
 *  o adds channelFor(ink) and optional retrigger(channel) -> bool (one note per step instead of held). */
export function strokesToNotes(strokes, scanner, o) {
  const notes = [];
  for (const s of strokes) {
    const { runs: merged, res, cells } = strokeRuns(s, scanner, o);
    const channel = o.channelFor(s.ink);
    // percussion can't hold a note: a flat line on a drum channel is a roll, one hit per step
    const runs = o.retrigger?.(channel)
      ? merged.flatMap(r => Array.from({ length: r.i1 - r.i0 + 1 }, (_, k) => ({ i0: r.i0 + k, i1: r.i0 + k, pitch: r.pitch })))
      : merged;
    for (const r of runs) {
      const t = r.i0 / cells, v = o.hi > o.lo ? (r.pitch - o.lo) / (o.hi - o.lo) : 0.5;
      const [px, py] = scanner.unmap(t, o.flip ? 1 - v : v);
      notes.push({
        key: `${s.id}:${r.i0}`, beat: r.i0 / res, dur: (r.i1 - r.i0 + 1) / res,
        pitch: r.pitch, vel: s.vel ?? 100, channel, cls: s.ink, t, v,
        stroke: s.id, point: { cls: s.ink, x: px / o.w, y: py / o.h, conf: 1 },
      });
    }
  }
  return notes.sort((a, b) => a.beat - b.beat || a.pitch - b.pitch);
}
