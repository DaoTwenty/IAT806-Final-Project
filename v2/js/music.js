// Map data -> musical data. The sweep gives a grid: T time steps × P pitch rows; each time step
// is a vector over pitch. Everything musical falls in four groups:
//
//   per pitch, over time    grids (a value in every cell) and notes (events with a pitch row,
//                           a start and a length): melodies, line crossings, points
//   all pitches, over time  curves: one value per time step (-> MIDI CC / automation)
//   per pitch, stationary   profiles: one value per pitch row for the whole loop (-> drones,
//                           chord, voicing)
//   global                  one value for the whole view (-> scale, root, tempo, presets)
//
// Nothing is sent anywhere yet: this only describes the music, for the score window to show.
// Every choice of mapping (which scale for which land, which MIDI channel, ...) is in the tables
// below, so they can be changed in one place.

import { PALETTE } from './palette.js';

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11], phrygian: [0, 1, 3, 5, 7, 8, 10], pentatonic: [0, 2, 4, 7, 9],
  'minor pentatonic': [0, 3, 5, 7, 10], 'whole tone': [0, 2, 4, 6, 8, 10],
};
// the most common land in view chooses the scale
const LAND_SCALE = {
  water: 'lydian', wetland: 'lydian', mangrove: 'lydian', trees: 'dorian', shrub: 'dorian',
  grass: 'pentatonic', park: 'pentatonic', moss: 'minor pentatonic', crops: 'major',
  built: 'minor', building: 'minor', aeroway: 'minor', bare: 'phrygian', snow: 'whole tone', cloud: 'whole tone',
};
const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const noteName = (m) => `${NOTE_NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;

// MIDI channels: one per kind of land for its melody; drums on 10; points on 11-13
const LAND_CHANNEL = { water: 1, trees: 2, grass: 3, park: 3, crops: 4, built: 5, building: 5, bare: 6, snow: 7, wetland: 8, shrub: 9, mangrove: 8, moss: 9, aeroway: 5, cloud: 7 };
const POINT_CHANNEL = { place: 11, poi: 12, peak: 13, aeroway: 13 };
// line crossings -> drum notes (General MIDI drum map) and strength
const LINE_DRUM = {
  motorway: [36, 'kick', 120], road: [38, 'snare', 90], path: [42, 'closed hat', 60], rail: [37, 'side stick', 85],
  ferry: [56, 'cowbell', 70], waterway: [49, 'crash', 80], boundary: [55, 'splash', 75], aeroway: [39, 'clap', 95],
};
const ROAD_STRENGTH = { motorway: 127, trunk: 120, primary: 110, secondary: 95, tertiary: 85, minor: 70, service: 55, path: 45, track: 45 };

const LAND_SOURCES = {
  esri: (c, ctx) => ctx.esri.byValue.get(c.esri)?.key || null,
  esa: (c, ctx) => ctx.esa.byValue.get(c.esa)?.key || null,
  osm: (c) => c.area?.key || null,
};

export function toMusic(raw, ctx) {
  const { T, P, cells } = raw;
  const at = (i, j) => cells[i * P + j];
  const land = (c) => LAND_SOURCES[ctx.landSource](c, ctx);

  // ---- grids: per pitch, over time ----
  const grid = (f) => { const g = new Array(T * P); for (let k = 0; k < T * P; k++) g[k] = f(cells[k]); return g; };
  const lum = (c) => c.rgb ? (0.2126 * c.rgb[0] + 0.7152 * c.rgb[1] + 0.0722 * c.rgb[2]) / 255 : null;
  const sat = (c) => { if (!c.rgb) return null; const mx = Math.max(...c.rgb), mn = Math.min(...c.rgb); return mx ? (mx - mn) / mx : 0; };
  const green = (c) => { if (!c.rgb) return null; const [r, g, b] = c.rgb, s = r + g + b || 1; return Math.max(0, Math.min(1, ((2 * g - r - b) / s) * 2 + 0.5)); };
  const grids = {
    'Land · ESA': { type: 'class', data: grid((c) => ctx.esa.byValue.get(c.esa)?.key || null) },
    'Land · Esri': { type: 'class', data: grid((c) => ctx.esri.byValue.get(c.esri)?.key || null) },
    'Land · OSM': { type: 'class', data: grid((c) => c.area?.key || null) },
    Brightness: { type: 'value', data: grid(lum) },
    Saturation: { type: 'value', data: grid(sat) },
    Greenness: { type: 'value', data: grid(green) },
    'Building height': { type: 'value', data: grid((c) => (c.area?.layer === 'building' ? Math.min(1, (c.area.height || 6) / 60) : 0)) },
    'ESA = Esri': { type: 'value', data: grid((c) => {
      const a = ctx.esa.byValue.get(c.esa)?.key, b = ctx.esri.byValue.get(c.esri)?.key;
      return a && b ? (a === b ? 1 : 0) : null;
    }) },
  };
  const landGrid = grid(land);

  // ---- global ----
  const count = {};
  for (const k of landGrid) if (k) count[k] = (count[k] || 0) + 1;
  const total = Object.values(count).reduce((a, b) => a + b, 0) || 1;
  const shares = Object.entries(count).map(([k, n]) => [k, n / total]).sort((a, b) => b[1] - a[1]);
  const dominant = shares[0]?.[0] || 'water';
  const scaleName = LAND_SCALE[dominant] || 'minor';
  const scale = SCALES[scaleName];
  const root = Math.floor(((ctx.lon + 180) / 360) * 12) % 12;   // every 30° of longitude moves the key a semitone
  const pitchOf = (j) => 36 + root + scale[j % scale.length] + 12 * Math.floor(j / scale.length);

  // ---- notes: per pitch, over time ----
  const notes = [];

  // 1. land melodies: for each kind of land, its top edge in each time step (a monophonic line)
  const melodyKeys = shares.filter(([, s]) => s >= 0.03).map(([k]) => k);
  for (const key of melodyKeys) {
    let cur = null;
    for (let i = 0; i <= T; i++) {
      let top = -1, n = 0;
      if (i < T) for (let j = 0; j < P; j++) if (landGrid[i * P + j] === key) { top = j; n++; }
      if (cur && (top !== cur.p || i === T)) { notes.push(cur); cur = null; }
      if (top >= 0 && !cur) {
        cur = { stream: 'melody', key, t: i, dur: 0, p: top, pitch: pitchOf(top), vel: Math.round(50 + 77 * (n / P)), ch: LAND_CHANNEL[key] || 16, label: ctx.names[key] || key };
      }
      if (cur) cur.dur++;
    }
  }

  // 2. lines crossing the sweep: in each pitch row, one note per kind of line (major road, road,
  //    rail, river, ...), held while a line of that kind is in the cell; the strongest line names it
  for (let j = 0; j < P; j++) {
    const open = new Map();
    for (let i = 0; i <= T; i++) {
      const here = new Map();
      if (i < T) for (const l of at(i, j).lines) {
        const [, , base] = LINE_DRUM[l.key] || [40, 'snare', 80];
        const v = l.layer === 'transportation' ? (ROAD_STRENGTH[(l.cls || '').replace(/_construction$/, '')] || base) : base;
        if (!here.has(l.key) || v > here.get(l.key).v) here.set(l.key, { l, v });
      }
      for (const [key, { l, v }] of here) {
        const nt = open.get(key);
        const label = [l.props.name, (l.cls || l.layer).replace(/_/g, ' '), l.props.brunnel].filter(Boolean).join(' · ');
        if (nt) { nt.dur++; if (v > nt.vel) { nt.vel = v; nt.label = label; } continue; }
        const [drum, drumName] = LINE_DRUM[key] || [40, 'snare'];
        open.set(key, { stream: 'line', key, t: i, dur: 1, p: j, pitch: drum, drumName, vel: v, ch: 10, label });
      }
      for (const [key, nt] of open) if (!here.has(key)) { notes.push(nt); open.delete(key); }
    }
  }

  // 3. points: places, peaks, points of interest, airports
  for (let i = 0; i < T; i++) for (let j = 0; j < P; j++) {
    const pt = at(i, j).point;
    if (!pt) continue;
    const pr = pt.props;
    const name = pr['name:en'] || pr.name || '';
    const what = pt.layer === 'mountain_peak' ? `peak${pr.ele ? ' ' + pr.ele + ' m' : ''}` : (pr.subclass || pr.class || pt.layer).replace(/_/g, ' ');
    notes.push({ stream: 'point', key: pt.key, t: i, dur: 1, p: j, pitch: pitchOf(j), vel: Math.round(127 - Math.min(87, (pt.rank - 1) * 3)),
      ch: POINT_CHANNEL[pt.key] || 12, label: [name, what].filter(Boolean).join(' · ') });
  }
  notes.sort((a, b) => a.t - b.t || a.p - b.p);

  // ---- curves: all pitches, over time (one value per step) ----
  const curves = [];
  const curve = (name, color, f) => {
    const d = new Float32Array(T);
    let any = false;
    for (let i = 0; i < T; i++) { const v = f(i); d[i] = v ?? NaN; if (v !== null && v !== undefined) any = true; }
    if (any) curves.push({ name, color, data: d });
  };
  const colMean = (g, i) => { let s = 0, n = 0; for (let j = 0; j < P; j++) { const v = g[i * P + j]; if (v !== null) { s += v; n++; } } return n ? s / n : null; };
  for (const [key, share] of shares) {
    if (share < 0.01) continue;
    curve(`${ctx.names[key] || key} %`, PALETTE[key], (i) => { let n = 0; for (let j = 0; j < P; j++) if (landGrid[i * P + j] === key) n++; return n / P; });
  }
  curve('Brightness', '#dddddd', (i) => colMean(grids.Brightness.data, i));
  curve('Saturation', '#c58cff', (i) => colMean(grids.Saturation.data, i));
  curve('Greenness', '#7bd389', (i) => colMean(grids.Greenness.data, i));
  curve('Diversity', '#ff9f68', (i) => {
    const c = {}; let n = 0;
    for (let j = 0; j < P; j++) { const k = landGrid[i * P + j]; if (k) { c[k] = (c[k] || 0) + 1; n++; } }
    if (!n) return null;
    let h = 0; for (const v of Object.values(c)) { const q = v / n; h -= q * Math.log(q); }
    return h / Math.log(Math.max(2, melodyKeys.length || 2));
  });
  curve('Edges', '#ff6ad5', (i) => { let e = 0; for (let j = 1; j < P; j++) if (landGrid[i * P + j] !== landGrid[i * P + j - 1]) e++; return e / (P - 1); });
  for (const key of ['motorway', 'road', 'path', 'rail', 'waterway']) {
    curve(`${ctx.names[key] || key} density`, PALETTE[key], (i) => { let n = 0; for (let j = 0; j < P; j++) if (at(i, j).lines.some((l) => l.key === key)) n++; return n / P; });
  }
  curve('Building height', PALETTE.building, (i) => colMean(grids['Building height'].data, i));
  curve('Points', PALETTE.poi, (i) => { let n = 0; for (let j = 0; j < P; j++) if (at(i, j).point) n++; return n / P; });
  curve('ESA = Esri', '#9fb0c3', (i) => colMean(grids['ESA = Esri'].data, i));
  // drop curves that never move off zero; give the rest a MIDI CC number
  const kept = curves.filter((c) => c.data.some((v) => v > 0));
  kept.forEach((c, i) => { c.cc = 20 + i; });

  // ---- profiles: per pitch, stationary (one value per row) ----
  const profiles = [];
  for (const [key, share] of shares) {
    if (share < 0.03) continue;
    const d = new Float32Array(P);
    for (let j = 0; j < P; j++) { let n = 0; for (let i = 0; i < T; i++) if (landGrid[i * P + j] === key) n++; d[j] = n / T; }
    profiles.push({ name: ctx.names[key] || key, key, color: PALETTE[key], data: d });
  }
  const rowMean = (g, j) => { let s = 0, n = 0; for (let i = 0; i < T; i++) { const v = g[i * P + j]; if (v !== null) { s += v; n++; } } return n ? s / n : 0; };
  profiles.push({ name: 'Brightness', color: '#dddddd', data: Float32Array.from({ length: P }, (_, j) => rowMean(grids.Brightness.data, j)) });
  profiles.push({ name: 'Lines', color: PALETTE.road, data: Float32Array.from({ length: P }, (_, j) => { let n = 0; for (let i = 0; i < T; i++) n += at(i, j).lines.length ? 1 : 0; return n / T; }) });

  // chord: for the three main kinds of land, the pitch row where each is strongest
  const chord = profiles.filter((pr) => pr.key).slice(0, 3).map((pr) => {
    let best = 0; pr.data.forEach((v, j) => { if (v > pr.data[best]) best = j; });
    return { key: pr.key, p: best, pitch: pitchOf(best), name: pr.name };
  });

  // ---- global ----
  let lines = 0, points = 0, peak = null, place = null, buildings = 0, bh = 0;
  for (const c of cells) {
    lines += c.lines.length ? 1 : 0;
    if (c.area?.layer === 'building') { buildings++; bh += c.area.height || 0; }
    if (c.point) {
      points++;
      if (c.point.layer === 'mountain_peak' && (!peak || (c.point.props.ele || 0) > (peak.ele || 0))) peak = c.point.props;
      if (c.point.layer === 'place' && (!place || c.point.rank < place.rank)) place = { ...c.point.props, rank: c.point.rank };
    }
  }
  // the share of cells a road passes through: a dense street grid plays faster
  const roadCells = cells.filter((c) => c.lines.some((l) => l.layer === 'transportation')).length / cells.length;
  const tempo = Math.round(Math.max(60, Math.min(150, 70 + 110 * Math.sqrt(roadCells) * 0.8)));
  const global = {
    state: [
      ['Scale', `${NOTE_NAMES[root]} ${scaleName}`, `from the most common land (${ctx.names[dominant] || dominant}) and the longitude`],
      ['Tempo', `${tempo} BPM`, `from how many cells a road passes through (${Math.round(roadCells * 100)}%)`],
      ['Chord', chord.map((c) => `${noteName(c.pitch)} (${c.name})`).join(' · ') || '—', 'the row where each main land is strongest'],
    ],
    values: [
      ['Place', place ? (place['name:en'] || place.name) : '—'],
      ['Centre', `${ctx.lat.toFixed(4)}°, ${ctx.lon.toFixed(4)}°`],
      ['Zoom', ctx.zoom.toFixed(1)],
      ['Cell size', raw.cellMetres >= 1000 ? `${(raw.cellMetres / 1000).toFixed(1)} km` : `${Math.round(raw.cellMetres)} m`],
      ['Land', shares.slice(0, 5).map(([k, s]) => `${ctx.names[k] || k} ${Math.round(s * 100)}%`).join(', ') || '—'],
      ['Diversity', shares.length ? (-shares.reduce((h, [, s]) => h + s * Math.log(s), 0) / Math.log(Math.max(2, shares.length))).toFixed(2) : '—'],
      ['Line crossings', notes.filter((n) => n.stream === 'line').length],
      ['Points', points],
      ['Highest peak', peak ? `${peak['name:en'] || peak.name || 'peak'} ${peak.ele ?? '?'} m` : '—'],
      ['Buildings', `${Math.round((buildings / cells.length) * 100)}% of cells${buildings ? `, ${Math.round(bh / buildings)} m high on average` : ''}`],
      ['ESA = Esri', (() => { const d = grids['ESA = Esri'].data.filter((v) => v !== null); return d.length ? `${Math.round((d.reduce((a, b) => a + b, 0) / d.length) * 100)}% of cells` : '—'; })()],
    ],
  };

  return { T, P, tempo, root, scaleName, pitchOf, grids, landGrid, notes, curves: kept, profiles, chord, global, shares };
}
