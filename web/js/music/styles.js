// Styles for the city player. A style decides how the same map sounds: tempo, scale, sounds,
// which street crossings become which hits, and which objects play which part.
//
// lanes:  lines along the sweep at pitch-axis position v (0-1). Every place a street crosses a
//         lane is a hit. `by` picks the voice per street class; `pitch` is for pitched voices.
// contour: regions (parks, water, trees) -> one melodic line traced along their top edges.
// roles:  detected objects -> parts. `classes` lists the detector classes that play the part
//         ('*' = any class not taken by another role). Notes snap to the street hits.
export const STYLES = {
  techno: {
    label: 'Techno',
    bpm: 124, bars: 4, grid: 4, swing: 0, root: 45, scale: 'minor pentatonic', reverb: 0.12,
    lanes: [
      { v: 0.22, by: { 'Main road': 'kick', 'Street': 'kick' } },
      { v: 0.5, by: { 'Main road': 'clap', 'Street': 'rim' } },
      { v: 0.78, by: { 'Main road': 'openhat', 'Street': 'hat' } },
    ],
    roles: {
      melody: { classes: ['small vehicle'], voice: 'pluck', lo: 57, hi: 81, dur: 0.25, max: 28 },
      bass: { classes: ['large vehicle'], voice: 'acid', lo: 33, hi: 45, dur: 0.5, max: 14 },
      color: { classes: ['*'], voice: 'stab', lo: 60, hi: 72, dur: 0.25, max: 8, chord: [0, 7] },
    },
    contour: { voice: 'lead', lo: 64, hi: 88, every: 0.5, legato: 0.8 },
  },

  ambient: {
    label: 'Ambient',
    bpm: 70, bars: 8, grid: 2, swing: 0, root: 50, scale: 'lydian', reverb: 0.65,
    lanes: [
      { v: 0.35, by: { 'Main road': 'glass', 'Street': 'glass' }, pitch: 74 },
      { v: 0.7, by: { 'Main road': 'glass', 'Street': 'glass' }, pitch: 81 },
    ],
    roles: {
      melody: { classes: ['small vehicle'], voice: 'pad', lo: 62, hi: 79, dur: 3, max: 18 },
      bass: { classes: ['large vehicle'], voice: 'sub', lo: 38, hi: 50, dur: 6, max: 6 },
      color: { classes: ['*'], voice: 'shimmer', lo: 74, hi: 91, dur: 2, max: 8 },
    },
    contour: { voice: 'flute', lo: 62, hi: 86, every: 2, legato: 1 },
  },

  gamelan: {
    label: 'Gamelan',
    bpm: 96, bars: 4, grid: 4, swing: 0, root: 52, scale: 'pelog', reverb: 0.35,
    lanes: [
      { v: 0.25, by: { 'Main road': 'gong', 'Street': 'kempul' }, pitch: 40 },
      { v: 0.6, by: { 'Main road': 'bonang', 'Street': 'bonang' }, pitch: 64 },
    ],
    roles: {
      melody: { classes: ['small vehicle'], voice: 'saron', lo: 64, hi: 83, dur: 0.5, max: 32 },
      bass: { classes: ['large vehicle'], voice: 'kempul', lo: 40, hi: 52, dur: 1, max: 10 },
      color: { classes: ['*'], voice: 'bonang', lo: 76, hi: 88, dur: 0.25, max: 10 },
    },
    contour: { voice: 'flute', lo: 64, hi: 88, every: 1, legato: 0.95 },
  },

  lofi: {
    label: 'Lo-fi',
    bpm: 84, bars: 4, grid: 2, swing: 0.16, root: 50, scale: 'dorian', reverb: 0.25,
    lanes: [
      { v: 0.25, by: { 'Main road': 'kick', 'Street': 'kick' } },
      { v: 0.55, by: { 'Main road': 'snare', 'Street': 'brush' } },
      { v: 0.82, by: { 'Main road': 'shaker', 'Street': 'shaker' } },
    ],
    roles: {
      melody: { classes: ['small vehicle'], voice: 'keys', lo: 62, hi: 79, dur: 0.75, max: 20 },
      bass: { classes: ['large vehicle'], voice: 'upright', lo: 38, hi: 50, dur: 1, max: 10 },
      color: { classes: ['*'], voice: 'keys', lo: 55, hi: 67, dur: 2, max: 6, chord: [0, 3, 7, 10] },
    },
    contour: { voice: 'lead', lo: 62, hi: 84, every: 1, legato: 0.7 },
  },
};
