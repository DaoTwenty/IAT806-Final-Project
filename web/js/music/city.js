// City → notes. Streets set *when*, detected objects set *what*.
//
// Streets: a style has a few "lanes", lines along the sweep at a fixed pitch-axis position. Every
// place a street crosses a lane is a hit (a drum, or a pitched pulse), so a street grid gives a
// regular rhythm. Objects: each detected object becomes a note (pitch from the pitch axis) in the
// part its class belongs to, and its time snaps to the nearest street hit so it locks to the pulse.
// Works with any scanner (anything with map(px, py) -> {t, v}).
import { allowedPitches, snap } from './notes.js';
import { strokeRuns } from './strokes.js';

const DRUM_ROW = { kick: 36, rim: 37, snare: 38, brush: 39, clap: 39, hat: 42, shaker: 44, openhat: 46 };
const ROAD_RANK = { 'Main road': 2, 'Street': 1 };

// where streets cross the lanes: [{t, lane, cls, x, y}] with x, y in 0-1
export function crossings(streets, scanner, laneVs, w, h, stepPx = 6) {
  const hits = [];
  for (const s of streets) {
    let prev = null;
    const P = s.pts;
    for (let i = 0; i < P.length - 1; i++) {
      const ax = P[i][0] * w, ay = P[i][1] * h, bx = P[i + 1][0] * w, by = P[i + 1][1] * h;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / stepPx));
      for (let k = i === 0 ? 0 : 1; k <= n; k++) {
        const px = ax + (bx - ax) * k / n, py = ay + (by - ay) * k / n, r = scanner.map(px, py);
        const cur = r ? { t: r.t, v: r.v, px, py } : null;
        if (prev && cur && Math.abs(cur.t - prev.t) < 0.25) {      // skip the wrap of a circle
          laneVs.forEach((lv, li) => {
            const a = prev.v - lv, b = cur.v - lv;
            if (a === b || a * b > 0 || a === 0) return;
            const f = a / (a - b);
            hits.push({ t: prev.t + (cur.t - prev.t) * f, lane: li, cls: s.cls,
                        x: (prev.px + (cur.px - prev.px) * f) / w, y: (prev.py + (cur.py - prev.py) * f) / h });
          });
        }
        prev = cur;
      }
    }
  }
  return hits;
}

// lanes sit further out on a circle: the middle of a roundabout or square rarely has streets
export const laneV = (scanner, v) => scanner.constructor.label === 'Circle' ? 0.4 + 0.58 * v : v;

function swing(beat, style) {
  if (!style.swing) return beat;
  const unit = style.grid >= 4 ? 0.25 : 0.5, k = Math.round(beat / unit);
  return Math.abs(beat - k * unit) < 1e-6 && k % 2 === 1 ? beat + style.swing * unit * 2 : beat;
}

/**
 * data: { points: [{cls, conf, x, y}], streets: [{cls, pts: [[x, y]...]}] } in 0-1 image space
 * -> { notes, hits, lanes } ; notes follow the Transport contract plus {voice, kind, x, y}
 */
export function buildCityNotes(data, scanner, style, { w, h, minConf = 0.2 } = {}) {
  const total = style.bars * 4, grid = style.grid;
  const q = b => (((Math.round(b * grid) / grid) % total) + total) % total;
  const allowed = (lo, hi) => allowedPitches(lo, hi, style.root % 12, style.scale);
  const notes = [];

  // ---- streets -> hits
  const lanes = style.lanes.map(l => laneV(scanner, l.v));
  const streets = data.streets.filter(s => ROAD_RANK[s.cls]);
  const raw = crossings(streets, scanner, lanes, w, h);
  const byKey = new Map();
  for (const c of raw) {
    const beat = q(c.t * total), key = `${beat}:${c.lane}`, old = byKey.get(key);
    if (!old || ROAD_RANK[c.cls] > ROAD_RANK[old.cls]) byKey.set(key, { ...c, beat });
  }
  const hits = [...byKey.values()];
  for (const c of hits) {
    const lane = style.lanes[c.lane], voice = lane.by[c.cls], main = c.cls === 'Main road';
    const pitch = lane.pitch != null ? snap(lane.pitch, allowed(lane.pitch - 12, lane.pitch + 12)) : (DRUM_ROW[voice] ?? 40);
    notes.push({ key: `h:${c.beat}:${c.lane}`, kind: 'street', cls: main ? 'main road' : 'street', voice,
                 beat: swing(c.beat, style), pitch, vel: main ? 118 : 88, dur: lane.pitch != null ? 0.5 : 0.25,
                 channel: lane.pitch != null ? 4 : 10, x: c.x, y: c.y, t: c.t });
  }
  const pulse = [...new Set(hits.map(c => c.beat))].sort((a, b) => a - b);

  // ---- objects -> parts, snapped to the street pulse
  const roleOf = cls => {
    for (const [name, r] of Object.entries(style.roles)) if (r.classes.includes(cls)) return name;
    return Object.keys(style.roles).find(n => style.roles[n].classes.includes('*'));
  };
  const near = b => {
    let best = null, bd = Infinity;
    for (const p of pulse) {
      const d = Math.min(Math.abs(p - b), total - Math.abs(p - b));
      if (d < bd) { bd = d; best = p; }
    }
    return bd <= 1 ? best : q(b);
  };
  const perRole = {};
  for (const p of data.points) {
    if (p.conf < minConf) continue;
    const role = roleOf(p.cls);
    if (!role) continue;
    const r = scanner.map(p.x * w, p.y * h);
    if (!r) continue;
    (perRole[role] ||= []).push({ p, r });
  }
  for (const [role, items] of Object.entries(perRole)) {
    const R = style.roles[role], al = allowed(R.lo, R.hi), seen = new Map(), perBeat = new Map();
    items.sort((a, b) => b.p.conf - a.p.conf);
    for (const { p, r } of items) {
      if (seen.size >= R.max) break;
      const beat = near(r.t * total);
      const pitch = snap(R.lo + r.v * (R.hi - R.lo), al), key = `${beat}:${pitch}`;
      const nb = perBeat.get(beat) || 0;
      if (seen.has(key) || nb >= (role === 'melody' ? 2 : 1)) continue;
      perBeat.set(beat, nb + 1);
      seen.set(key, true);
      const vel = Math.round(70 + 50 * Math.min(1, (p.conf - minConf) / (0.9 - minConf)));
      for (const iv of R.chord || [0]) {
        const m = iv ? snap(pitch + iv, allowed(R.lo, R.hi + 12)) : pitch;
        notes.push({ key: `${role}:${beat}:${m}`, kind: role, cls: role, voice: R.voice, beat: swing(beat, style),
                     pitch: m, vel, dur: R.dur, channel: { melody: 1, bass: 2, color: 3 }[role], point: p, x: p.x, y: p.y, t: r.t });
      }
    }
  }
  // ---- regions -> one melodic line: the top edge of each park / water / tree area, as a step
  // function. Bigger regions win where two overlap in time, so the line stays monophonic.
  const C = style.contour;
  if (C && data.regions?.length) {
    const taken = new Set();
    data.regions.forEach((reg, ri) => {
      const { runs, res, cells } = strokeRuns({ pts: reg.pts, closed: true, edge: 'top' }, scanner,
        { w, h, bars: style.bars, grid: style.grid, lo: C.lo, hi: C.hi, root: style.root, scale: style.scale });
      for (const r of runs) {
        // long runs re-strike every beat, so a long flat edge still sounds as a line
        const step = Math.max(1, Math.round(res * (C.every || 1)));
        for (let i = r.i0; i <= r.i1; i += step) {
          const len = Math.min(step, r.i1 - i + 1);
          if ([...Array(len).keys()].some(k => taken.has(i + k))) continue;
          for (let k = 0; k < len; k++) taken.add(i + k);
          const t = i / cells, v = (r.pitch - C.lo) / (C.hi - C.lo || 1), [px, py] = scanner.unmap(t, v);
          notes.push({ key: `c:${ri}:${i}`, kind: 'contour', cls: 'contour', voice: C.voice, region: ri,
                       beat: swing(i / res, style), pitch: r.pitch, vel: 92, dur: len / res * (C.legato ?? 0.9),
                       channel: 5, x: px / w, y: py / h, t });
        }
      }
    });
  }

  notes.sort((a, b) => a.beat - b.beat || a.pitch - b.pitch);
  return { notes, hits, lanes };
}
