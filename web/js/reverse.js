// Notes -> places on the map: the reverse of scanner + notes. Each note's (time, pitch) goes
// through scanner.unmap to a position in the image; what gets painted there is decided per
// channel:
//   object channels - each note is a brush mark from its start to its end along the time
//                     axis (a long note = a row of objects), sized in metres
//   line channels   - a channel's notes, in time order, join into one step-shaped line
//                     (the same step function as a drawn stroke, run backwards); a gap longer
//                     than `gap` beats starts a new line
// Output layers are what the server's /api/paint takes: [{ channel, prompt, strokes: [{ r, pts }] }]
// with pts in 0-1 image space and r as a fraction of the image width.

/**
 * notes: [{ beat, dur, pitch, channel }]
 * scanner: anything with unmap(t, v) -> [px, py]
 * o: { w, h, bars, lo, hi, flip, mpp, rows: { [channel]: { kind: 'object'|'line', prompt, size } }, gap }
 */
export function notesToLayers(notes, scanner, o) {
  const total = o.bars * 4, span = Math.max(1, o.hi - o.lo);
  const vOf = p => { const v = Math.min(1, Math.max(0, (p - o.lo) / span)); return o.flip ? 1 - v : v; };
  const at = (beat, pitch) => {
    const [px, py] = scanner.unmap(((beat % total) + total) % total / total, vOf(pitch));
    return [+(px / o.w).toFixed(5), +(py / o.h).toFixed(5)];
  };
  // brush radius: size in metres when the image has a scale, else a fraction of the width
  const radius = size => o.mpp ? (size / 2) / o.mpp / o.w : size / 400;
  const samples = (b0, b1, pitch) => {
    const k = Math.max(1, Math.ceil((b1 - b0) / total * 48));      // curved scanners need a few points
    return Array.from({ length: k + 1 }, (_, i) => at(b0 + (b1 - b0) * i / k, pitch));
  };

  const layers = [];
  const byCh = new Map();
  for (const n of notes) (byCh.get(n.channel) || byCh.set(n.channel, []).get(n.channel)).push(n);
  for (const [ch, list] of byCh) {
    const row = o.rows[ch];
    if (!row || !row.prompt) continue;
    list.sort((a, b) => a.beat - b.beat || a.pitch - b.pitch);
    // a mask about one object wide is too thin: the model just continues the surrounding texture.
    // Objects get a brush ~2.5x their size (min 12 m), so there is room to paint whole objects.
    const size = row.size || (row.kind === 'line' ? 8 : 5);
    const r = radius(row.kind === 'line' ? size : Math.max(size * 2.5, o.mpp ? 12 : size));
    const strokes = [];
    if (row.kind === 'line') {
      let cur = null, lastEnd = -Infinity;
      for (const n of list) {
        const end = Math.min(total, n.beat + n.dur);
        if (!cur || n.beat - lastEnd > (o.gap ?? 1)) { cur = { r, pts: [] }; strokes.push(cur); }
        cur.pts.push(...samples(n.beat, end, n.pitch));          // the step; the jump to the next is implied
        lastEnd = end;
      }
    } else {
      for (const n of list) {
        const end = Math.min(total, n.beat + Math.max(n.dur, 0.25));
        strokes.push({ r, pts: samples(n.beat, end, n.pitch) });
      }
    }
    if (strokes.length) layers.push({ channel: ch, prompt: row.prompt, kind: row.kind, strokes });
  }
  return layers;
}

/** How much of `target` a played-back map reproduces: a target note counts as found when a
 *  note on the same channel starts within `dt` beats and `dp` semitones of it. */
export function compareNotes(target, played, { dt = 0.25, dp = 2 } = {}) {
  const used = new Set();
  let hit = 0;
  for (const t of target) {
    const m = played.find(p => !used.has(p) && p.channel === t.channel &&
      Math.abs(p.beat - t.beat) <= dt && Math.abs(p.pitch - t.pitch) <= dp);
    if (m) { used.add(m); hit++; }
  }
  return { hit, total: target.length, extra: played.length - used.size };
}
