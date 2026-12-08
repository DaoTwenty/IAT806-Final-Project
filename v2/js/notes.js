// Notes from the map. The light crosses the view once per loop (16 bars unless chosen otherwise), and:
//   a road, a river, a coast or the edge of a forest is a phrase that follows its path: where it climbs on the screen the notes climb,
//     where it runs level one note is held. A steep one takes its time after the light has touched it.
//     When it is nearly vertical a river plays in the direction it flows, a road upwards.
//   a shape (a lake, an island, a round field...) is one note: the wider, the longer; the bigger, the lower
//     Runways, bridges and big roofs are bells.
// Height on the screen is always pitch, in the soundscape's key, without the notes a semitone apart.

import { SCALES } from './music.js';

// channel: MIDI out;  colour: the light on the map, and the roll
export const STREAMS = {
  water: { ch: 1, color: '#a8d4e0' }, trees: { ch: 2, color: '#b4d3a6' }, fields: { ch: 3, color: '#ecd79a' },
  town: { ch: 4, color: '#efb89b' }, bare: { ch: 5, color: '#e0c8ac' }, snow: { ch: 6, color: '#8fb8d8' },
  road: { ch: 7, color: '#ffd9a0', label: 'roads' }, flow: { ch: 8, color: '#9fdcf0', label: 'rivers and coasts' },
  edge: { ch: 9, color: '#d9cdf0', label: 'edges of snow, forest, desert' }, circle: { ch: 12, color: '#f3e7a6', label: 'circles' },
  place: { ch: 11, color: '#fff3d6', label: 'runways, bridges, roofs' },
};

export const P = 15;                    // notes of the scale from the bottom of the screen to the top
const GRID = { road: 2, flow: 4, edge: 4 }, HOLD = { road: 16, flow: 16, edge: 16 };   // 16ths: the finest step, the longest note
const CLIMB = 40;                       // 16ths a vertical line takes from bottom to top

// five notes of the scale, none a semitone from another
function open(scale) {
  const keep = [];
  for (const n of [0, 7, ...scale.filter((x) => x === 3 || x === 4), ...scale]) if (scale.includes(n) && keep.length < 5 && !keep.some((k) => [0, 1, 11].includes(Math.abs(k - n)))) keep.push(n);
  return keep.sort((a, b) => a - b);
}

export function makeNotes({ shapes, paths }, sc, sweep, focus = 8, T = 256) {
  const scale = open(SCALES[sc.modeName] || SCALES.minor), steps = Array.from({ length: T }, () => []), notes = [];
  const root = sc.root > 6 ? sc.root - 12 : sc.root, orbit = sweep.kind === 'orbit', rx = sweep.r / sweep.w, ry = sweep.r / sweep.h;
  const pitch = (p, base) => { let n = base + root + scale[p % scale.length] + 12 * Math.floor(p / scale.length); while (n > 88) n -= 12; while (n < 40) n += 12; return n; };
  const row = (v) => Math.max(0, Math.min(P - 1, Math.floor(v * P)));
  const inView = ([x, y]) => ({ x: (x - sweep.cx) / sweep.w + 0.5, y: (y - sweep.cy) / sweep.h + 0.5 });
  // a place on screen -> time and height (0-1)
  const place = (s) => {
    if (!orbit) return { t: s.left ?? s.x, v: 1 - s.y, span: s.right - s.left || 0 };
    const dx = (s.x - 0.5) / rx, dy = (s.y - 0.5) / ry, v = Math.hypot(dx, dy), span = Math.min(0.25, (s.right - s.left || 0) / rx / (2 * Math.PI * Math.max(0.2, v)));
    return { t: (Math.atan2(dx, -dy) / (2 * Math.PI) + 1 - span / 2) % 1, v, span };
  };
  const add = (e) => { steps[e.t].push(e); notes.push(e); };
  // one shape per 8th: the next free one within a beat
  const busy = new Set(), free = (t) => { for (let i = Math.floor(t * T / 2) * 2, n = 0; n < 3; n++, i += 2) if (i < T && !busy.has(i)) { busy.add(i); return i; } return -1; };

  let left = focus < 6 ? 16 : 30;
  for (const s of shapes) {
    if (!left) break;
    const { t, v, span } = place(s), i = v <= 1 ? free(t) : -1;
    if (i < 0) continue;
    left--;
    const p = row(v);
    add({ stream: s.kind, t: i, p, pitch: pitch(p, s.share > 0.03 ? 36 : 48), vel: Math.round(56 + Math.min(40, s.contrast * 0.7)), dur: Math.max(4, Math.min(32, Math.round(span * T))), loops: s.loops, name: s.name || '', src: s });
  }

  const playing = new Uint8Array(T);    // phrases at each step: three at most
  let phrases = 0;
  for (const l of paths) {
    if (phrases >= (focus < 6 ? 4 : 9)) break;
    const ph = phrase(l);
    if (!ph.length) continue;
    const all = [];
    for (const e of ph) for (let i = 0; i < e.dur; i++) all.push((e.t + i) % T);
    if (all.filter((i) => playing[i] >= 3).length > all.length * 0.25) continue;
    for (const i of all) playing[i]++;
    ph.forEach(add);
    phrases++;
  }
  return { T, P, steps, notes, count: notes.length, phrases, pitch: (p) => pitch(p, 48) };

  function phrase(l) {
    // each point's height, and its time without jumps around the circle
    const read = (path) => { let before = null; return path.map((pt) => { const q = place(inView(pt)); if (orbit && before !== null) q.t += Math.round(before - q.t); before = q.t; return q; }); };
    let path = l.path, at = read(path);
    const go = at.at(-1).t - at[0].t, rise = at.at(-1).v - at[0].v;
    if (Math.abs(go) < 0.06 ? l.kind !== 'flow' && rise < 0 : go < 0) { path = [...path].reverse(); at = read(path); }
    // time along the path: with the light, but never faster than a hand could play it
    const pace = Math.min(64, CLIMB * l.length / sweep.h) / (path.length - 1), when = [at[0].t * T];
    for (let i = 1; i < at.length; i++) when.push(Math.max(when[i - 1] + pace, at[i].t * T));
    const grid = GRID[l.kind], late = orbit ? 0 : Math.max(0, when.at(-1) - (T - 2)), from = Math.max(orbit ? -T : 0, Math.ceil((when[0] - late) / grid) * grid);
    const out = [];
    let k = 0, last = null;
    const close = (step, i) => { if (last) { last.dur = step - last.start; last.seg = path.slice(last.k, Math.max(last.k + 2, i + 1)); } };
    const stop = Math.min(when.at(-1) - late, from + T - grid);
    for (let step = from; step < stop; step += grid) {
      while (k < when.length - 1 && when[k] - late < step) k++;
      const { v } = at[k];
      if (v > 1 || v < 0) { close(step, k); last = null; continue; }
      // a new note when the path has clearly moved to another row, or the last one has been held long enough
      const p = last && Math.abs(v * P - last.p - 0.5) < 0.65 ? last.p : row(v);
      if (last && p === last.p && step - last.start < HOLD[l.kind]) continue;
      close(step, k);
      last = { stream: l.kind, line: l, start: step, t: ((step % T) + T) % T, p, k, pitch: pitch(p, 48), vel: out.length ? 54 + (step % 16 === 0 ? 10 : 0) : 72, dur: grid, name: out.length || l.kind !== 'flow' ? '' : l.name };
      out.push(last);
    }
    close(Math.ceil(stop / grid) * grid, path.length - 1);
    return out.filter((e) => e.dur > 0 && e.seg?.length > 1);
  }
}
