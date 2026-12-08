// Global values: one number per view, for the whole visible map (no sweep, no time).
//
// 1. Data: the view is read on a 40 × 26 grid (sampler.js) from whatever is loaded, many times a
//    second (measureFast); a few point queries at the centre run in the background when the view
//    stops (measureSlow). Every value is scaled to 0-1.
// 2. What the soundscape makes of them (axes, layer levels, controls): soundscape.js.
// Both are shown in the Global window and sent to Max as OSC (/map/<key> and /drone/<key>).

import { LinearSweep } from './sweeps.js';
import { readGrid } from './sampler.js';
import { worldcoverPoint, esriHistory } from './sources.js';
import { View } from './view.js';

const clamp = (v) => Math.max(0, Math.min(1, v));

// land kinds, merged across the three sources
const LAND = {
  water: ['water'], trees: ['trees'], grass: ['grass', 'park', 'shrub', 'moss'], crops: ['crops'],
  built: ['built', 'building', 'aeroway'], bare: ['bare'], snow: ['snow'], wetland: ['wetland', 'mangrove'],
};
const KIND_OF = Object.fromEntries(Object.entries(LAND).flatMap(([k, list]) => list.map((x) => [x, k])));

const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const noteName = (m) => `${NOTE_NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;

// every data value: group, key (OSC /map/<key>), label, and how it is measured
export const DATA = [
  ['Land', 'water', 'Water', 'share of the view (mean of ESA, Esri, OSM)'],
  ['Land', 'trees', 'Trees', 'share of the view'],
  ['Land', 'grass', 'Grass, parks, shrubs', 'share of the view'],
  ['Land', 'crops', 'Crops', 'share of the view'],
  ['Land', 'built', 'Built-up', 'share of the view'],
  ['Land', 'bare', 'Bare ground', 'share of the view'],
  ['Land', 'snow', 'Snow and ice', 'share of the view'],
  ['Land', 'wetland', 'Wetland', 'share of the view'],
  ['Image', 'brightness', 'Brightness', 'mean luminance of the imagery'],
  ['Image', 'contrast', 'Contrast', 'spread of luminance (×3)'],
  ['Image', 'saturation', 'Saturation', 'mean colour saturation'],
  ['Image', 'greenness', 'Greenness', 'green against red and blue'],
  ['Image', 'warmth', 'Warmth', 'red against blue'],
  ['Pattern', 'diversity', 'Diversity', 'how evenly the land kinds are mixed (entropy)'],
  ['Pattern', 'fragmentation', 'Fragmentation', 'share of neighbouring cells with different land'],
  ['Pattern', 'dominance', 'Dominance', 'share of the most common land'],
  ['Pattern', 'agreement', 'ESA = Esri', 'share of cells where the two land maps agree'],
  ['Streets & places', 'roads', 'Roads', 'share of cells a road passes through'],
  ['Streets & places', 'majorRoads', 'Major roads', 'share of cells with a motorway, trunk or primary road'],
  ['Streets & places', 'rail', 'Railways', 'share of cells with a railway'],
  ['Streets & places', 'rivers', 'Rivers', 'share of cells with a river or canal'],
  ['Streets & places', 'buildings', 'Buildings', 'share of cells inside a building (close zoom only)'],
  ['Streets & places', 'height', 'Building height', 'mean height of those buildings ÷ 60 m'],
  ['Streets & places', 'points', 'Points of interest', 'share of cells with a place, peak or point of interest'],
  ['Streets & places', 'elevation', 'Highest peak', 'elevation of the highest peak ÷ 5000 m'],
  ['Terrain', 'altitude', 'Altitude', 'mean height of the land in view ÷ 4000 m (AWS Terrain Tiles)'],
  ['Terrain', 'summit', 'Highest point', 'highest point in view ÷ 6000 m'],
  ['Terrain', 'relief', 'Relief', 'spread of heights (standard deviation) ÷ 800 m'],
  ['Terrain', 'slope', 'Steepness', 'mean slope between neighbouring cells (1 = 45°)'],
  ['Terrain', 'depth', 'Ocean depth', 'mean depth of the sea in view ÷ 5000 m'],
  ['Where', 'latitude', 'Latitude', 'south pole 0 … north pole 1'],
  ['Where', 'polar', 'Distance from equator', '|latitude| ÷ 90'],
  ['Where', 'longitude', 'Longitude', '180° W 0 … 180° E 1'],
  ['Where', 'zoom', 'Zoom', 'zoom 1 … 17'],
  ['Where', 'extent', 'Size of view', 'width of the view, log scale (10 m … 10,000 km)'],
  ['Data', 'observations', 'Satellite looks', 'Sentinel-2 observations behind ESA at the centre ÷ 150'],
  ['Data', 'cloudy', 'Cloudiness', 'share of those observations lost to clouds'],
  ['Data', 'change', 'Land change', 'how often the Esri class changed 2017–2025 (5 points)'],
];

export function measureFast(layers, view, frame, slow) {
  const sweep = new LinearSweep(frame, 0);
  const T = 40, P = 26;
  const raw = readGrid(layers, sweep, view, T, P);
  const [esa, esri] = layers.regions;
  const cells = raw.cells, n = cells.length;
  const d = {};

  // ---- land: share of each kind, per source, then the mean of the sources that have data ----
  const keyOf = {
    esa: (c) => KIND_OF[esa.byValue.get(c.esa)?.key],
    esri: (c) => KIND_OF[esri.byValue.get(c.esri)?.key],
    osm: (c) => KIND_OF[c.area?.key],
  };
  const perSource = {};
  for (const [src, f] of Object.entries(keyOf)) {
    const count = {}; let total = 0;
    for (const c of cells) { const k = f(c); if (k) { count[k] = (count[k] || 0) + 1; total++; } }
    if (total > n * 0.2) perSource[src] = Object.fromEntries(Object.keys(LAND).map((k) => [k, (count[k] || 0) / total]));
  }
  const sources = Object.values(perSource);
  for (const k of Object.keys(LAND)) d[k] = sources.length ? sources.reduce((s, x) => s + x[k], 0) / sources.length : 0;

  // ---- image ----
  const rgb = cells.map((c) => c.rgb).filter(Boolean);
  const lum = rgb.map(([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
  const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
  d.brightness = mean(lum);
  d.contrast = clamp(3 * Math.sqrt(mean(lum.map((v) => (v - d.brightness) ** 2))));
  d.saturation = mean(rgb.map((c) => { const mx = Math.max(...c), mn = Math.min(...c); return mx ? (mx - mn) / mx : 0; }));
  d.greenness = clamp(mean(rgb.map(([r, g, b]) => (2 * g - r - b) / (r + g + b || 1))) * 2 + 0.5);
  d.warmth = clamp(mean(rgb.map(([r, , b]) => (r - b) / 255)) * 2 + 0.5);

  // ---- pattern (on the Esri map, which covers every zoom) ----
  const land = cells.map((c) => keyOf.esri(c) || keyOf.osm(c) || null);
  const counts = {}; let known = 0;
  for (const k of land) if (k) { counts[k] = (counts[k] || 0) + 1; known++; }
  const shares = Object.values(counts).map((v) => v / (known || 1));
  d.diversity = shares.length > 1 ? -shares.reduce((h, s) => h + s * Math.log(s), 0) / Math.log(Object.keys(LAND).length) : 0;
  d.dominance = shares.length ? Math.max(...shares) : 0;
  let pairs = 0, diff = 0;
  for (let i = 0; i < T; i++) for (let j = 0; j < P; j++) {
    const a = land[i * P + j];
    if (!a) continue;
    if (i + 1 < T && land[(i + 1) * P + j]) { pairs++; if (land[(i + 1) * P + j] !== a) diff++; }
    if (j + 1 < P && land[i * P + j + 1]) { pairs++; if (land[i * P + j + 1] !== a) diff++; }
  }
  d.fragmentation = pairs ? diff / pairs : 0;
  let both = 0, same = 0;
  for (const c of cells) {
    const a = keyOf.esa(c), b = keyOf.esri(c);
    if (a && b) { both++; if (a === b) same++; }
  }
  d.agreement = both ? same / both : 1;

  // ---- streets and places ----
  // Big cells almost always contain some road; scale the line and point shares by the cell size
  // (full weight below ~300 m cells) so "dense" means the same thing at every zoom.
  const perCell = Math.min(1, Math.sqrt(300 / Math.max(300, raw.cellMetres)));
  const share = (f) => (cells.filter(f).length / n) * perCell;
  d.roads = share((c) => c.lines.some((l) => l.layer === 'transportation' && !['rail', 'transit', 'ferry'].includes(l.cls)));
  d.majorRoads = share((c) => c.lines.some((l) => l.key === 'motorway'));
  d.rail = share((c) => c.lines.some((l) => l.key === 'rail'));
  d.rivers = share((c) => c.lines.some((l) => l.key === 'waterway'));
  const inBuilding = cells.filter((c) => c.area?.layer === 'building');
  d.buildings = inBuilding.length / n;
  d.height = clamp(mean(inBuilding.map((c) => c.area.height || 6)) / 60);
  d.points = share((c) => c.point);
  const peaks = cells.map((c) => (c.point?.layer === 'mountain_peak' ? +c.point.props.ele || 0 : 0));
  d.elevation = clamp(Math.max(0, ...peaks) / 5000);
  let place = null;
  for (const c of cells) if (c.point?.layer === 'place' && (!place || c.point.rank < place.rank)) place = c.point;

  // ---- terrain: heights from the elevation tiles ----
  const hs = [];
  for (const c of cells) if (c.elev !== null) hs.push(c.elev);
  const landH = hs.filter((v) => v > 0), seaH = hs.filter((v) => v < 0);
  d.altitude = clamp(mean(landH) / 4000);
  d.summit = clamp(Math.max(0, ...hs) / 6000);
  const hm = mean(hs);
  d.relief = clamp(Math.sqrt(mean(hs.map((v) => (v - hm) ** 2))) / 800);
  let gs = 0, gn = 0;
  for (let i = 0; i < T; i++) for (let j = 0; j < P; j++) {
    const a = cells[i * P + j].elev;
    if (a === null) continue;
    const r = i + 1 < T ? cells[(i + 1) * P + j].elev : null, u = j + 1 < P ? cells[i * P + j + 1].elev : null;
    if (r !== null) { gs += Math.abs(r - a); gn++; }
    if (u !== null) { gs += Math.abs(u - a); gn++; }
  }
  d.slope = clamp(gn ? gs / gn / Math.max(1, raw.cellMetres) : 0);
  d.depth = clamp(seaH.length ? -mean(seaH) / 5000 : 0);

  // ---- where ----
  const lat = View.yToLat(frame.cy), lon = View.xToLon(frame.cx);
  d.latitude = (lat + 90) / 180;
  d.polar = Math.abs(lat) / 90;
  d.longitude = (lon + 180) / 360;
  d.zoom = clamp((view.zoom - 1) / 16);
  const widthM = frame.w * 40075016.686 * Math.cos(lat * Math.PI / 180);
  d.extent = clamp((Math.log10(Math.max(10, widthM)) - 1) / 6);

  // ---- data quality and change: from the last slow read (point queries) ----
  d.observations = slow?.observations ?? 0;
  d.cloudy = slow?.cloudy ?? 0;
  d.change = slow?.change ?? 0;

  for (const k of Object.keys(d)) d[k] = clamp(d[k]);
  return { data: d, perSource, place: place && (place.props['name:en'] || place.props.name), cellMetres: raw.cellMetres, lat, lon };
}

// the values that need the services' own answers: asked at the centre (and 4 points around it)
export async function measureSlow(view, frame) {
  const lat = View.yToLat(frame.cy), lon = View.xToLon(frame.cx);
  const d = { observations: 0, cloudy: 0, change: 0 };
  const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
  const around = [[0, 0], [-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]
    .map(([a, b]) => [View.xToLon(frame.cx + a * frame.w), View.yToLat(frame.cy + b * frame.h)]);
  const [wc, ...hist] = await Promise.all([
    view.zoom >= 5.5 ? worldcoverPoint(lon, lat).catch(() => null) : null,
    ...around.map(([x, y]) => esriHistory(x, y).catch(() => null)),
  ]);
  if (wc) { d.observations = clamp(wc.s2 / 150); d.cloudy = clamp(wc.invalid / 100); }
  const changes = hist.filter(Boolean).map((h) => h.filter((s, i) => i && s.value !== h[i - 1].value).length);
  d.change = changes.length ? clamp(mean(changes) / 8) : 0;
  return d;
}

// the messages for the sound engine (engine.js, or Pd / Max over OSC): raw values, axes, layer levels, controls, chord, key, tempo
export function oscMessages(m, sc) {
  const msgs = [];
  for (const [, key] of DATA) msgs.push([`/map/${key}`, 'f', m.data[key]]);
  for (const [key, v] of Object.entries(sc.axes)) msgs.push([`/axis/${key}`, 'f', v]);
  for (const [key, v] of Object.entries(sc.layers)) msgs.push([`/layer/${key}`, 'f', v]);
  for (const [key, v] of Object.entries(sc.controls)) msgs.push([`/drone/${key}`, 'f', v]);
  msgs.push(['/drone/notes', 'ffff', ...sc.notes]);
  msgs.push(['/drone/scale', 'fffffff', ...sc.scale]);
  for (const k of ['underwater', 'radio', 'crush', 'drift', 'chop', 'echo', 'shimmer']) msgs.push([`/fx/${k}`, 'f', sc.fx[k] || 0]);
  msgs.push(['/drone/root', 'i', sc.root]);
  msgs.push(['/drone/mode', 'i', sc.mode]);
  msgs.push(['/drone/tempo', 'f', sc.tempo]);
  return msgs;
}
