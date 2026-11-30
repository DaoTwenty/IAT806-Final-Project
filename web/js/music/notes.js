// Note mapping: scanner output {t, v} -> notes. Knows scales and grids, not geometry or sound.
// A note: { beat, pitch, vel, dur, channel, cls, point, t, v }   (beat and dur in quarter notes)

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = m => NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);

export const SCALES = {
  'chromatic': [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  'major': [0, 2, 4, 5, 7, 9, 11],
  'minor': [0, 2, 3, 5, 7, 8, 10],
  'dorian': [0, 2, 3, 5, 7, 9, 10],
  'phrygian': [0, 1, 3, 5, 7, 8, 10],
  'major pentatonic': [0, 2, 4, 7, 9],
  'minor pentatonic': [0, 3, 5, 7, 10],
  'whole tone': [0, 2, 4, 6, 8, 10],
  'lydian': [0, 2, 4, 6, 7, 9, 11],
  'pelog': [0, 1, 3, 7, 8],          // gamelan pelog (5-note selection), rounded to 12-TET
};

export function allowedPitches(lo, hi, root, scale) {
  const deg = SCALES[scale] || SCALES.chromatic, out = [];
  for (let m = lo; m <= hi; m++) if (deg.includes(((m - root) % 12 + 12) % 12)) out.push(m);
  return out.length ? out : [lo];
}

export function snap(m, allowed) {
  let best = allowed[0];
  for (const a of allowed) if (Math.abs(a - m) < Math.abs(best - m)) best = a;
  return best;
}

/**
 * points:  [{cls, conf, x, y}] in 0-1 image space
 * scanner: anything with map(px, py) -> {t, v} | null
 * o: { w, h, bars, grid (steps per beat, 0 = free), length (beats), lo, hi, root, scale, flip,
 *      channelFor(cls), visible(point) }
 */
export function buildNotes(points, scanner, o) {
  const total = o.bars * 4, allowed = allowedPitches(o.lo, o.hi, o.root, o.scale);
  const seen = new Map();
  for (const p of points) {
    if (!o.visible(p)) continue;
    const r = scanner.map(p.x * o.w, p.y * o.h);
    if (!r) continue;
    const v = o.flip ? 1 - r.v : r.v;
    let beat = r.t * total;
    if (o.grid) beat = Math.round(beat * o.grid) / o.grid;
    beat = ((beat % total) + total) % total;
    const pitch = snap(o.lo + v * (o.hi - o.lo), allowed);
    const channel = o.channelFor(p.cls);
    const vel = Math.round(50 + 77 * Math.min(1, Math.max(0, (p.conf - 0.05) / 0.9)));
    const key = `${beat.toFixed(4)}:${pitch}:${channel}`;   // two objects landing on one note = one note
    const prev = seen.get(key);
    if (!prev || prev.vel < vel) seen.set(key, { key, beat, pitch, vel, dur: o.length, channel, cls: p.cls, point: p, t: r.t, v });
  }
  return [...seen.values()].sort((a, b) => a.beat - b.beat || a.pitch - b.pitch);
}
