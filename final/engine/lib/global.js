// Global values: one number per view, for the whole visible map (no sweep, no time).
//
// 1. Data: the view is read on a 40 × 26 grid (sampler.js) from whatever is loaded, many times a
//    second (measureFast); a few point queries at the centre run in the background when the view
//    stops (measureSlow). Every value is scaled to 0-1.
// 2. What the soundscape makes of them (axes, layer levels, controls): soundscape.js.
// Both are shown in the Global window and sent to Max as OSC (/map/<key> and /drone/<key>).

import { LinearSweep } from './sweeps.js';
import { worldcoverPoint, esriHistory } from './sources.js';
import { View } from './view.js';
import { AREA_RES, buildAreaRaster } from './osm-schema.js';
import { elev as elevAt } from './elevation-tiles.js';

// Read every data source under a sweep, on a grid of T time steps × P pitch rows, from whatever
// is already loaded (no waiting). A tile that is not there yet is read from a coarser one that
// is, and is asked for, so the next read has it. Fast enough to run many times a second while the
// map moves. Each cell gets: the imagery colour, the ESA and Esri land classes, the OpenStreetMap
// area it is in (and building height), the OSM lines passing through it (roads, rail, rivers, ...)
// and the most important OSM point in it (place, peak, point of interest, airport).

const LINE_LAYERS = new Set(['transportation', 'waterway', 'boundary', 'aeroway']);
const POINT_LAYERS = new Set(['place', 'mountain_peak', 'poi', 'aerodrome_label']);
const EARTH = 40075016.686;

// cell centres, cell size, and the zoom each source is read at
function samplerPlan(layers, sweep, view, T, P) {
  const [esa, esri, osm] = layers.regions;
  const n = T * P;
  const pts = new Array(n);
  for (let i = 0; i < T; i++) for (let j = 0; j < P; j++) pts[i * P + j] = sweep.point((i + 0.5) / T, (j + 0.5) / P);
  const mid = Math.floor(T / 2) * P + Math.floor(P / 2);
  const a = pts[mid], b = pts[Math.min(n - 1, mid + P)], c = pts[Math.min(n - 1, mid + 1)];
  const cell = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - a[0], c[1] - a[1]));
  const cellM = cell * EARTH * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * view.cy))));
  return {
    T, P, n, pts, cell, cellM,
    z: {
      imagery: layers.imagery.level(view.zoom),
      esa: view.zoom >= esa.minZoom - 0.5 ? esa.level(view.zoom) : null,
      esri: esri.level(view.zoom),
      elev: layers.elevation ? layers.elevation.level(view.zoom) : null,
      osm: Math.max(0, Math.min(osm.dataZoom, Math.round(view.zoom + (osm.bias || 0)))),
    },
  };
}

// the tiles a plan touches at zoom z: "x/y" -> [tx, ty]
function tilesAt(pts, z) {
  const need = new Map(), N = 2 ** z;
  for (const [x, y] of pts) {
    if (y < 0 || y >= 1) continue;
    const tx = Math.floor((((x % 1) + 1) % 1) * N), ty = Math.floor(y * N);
    need.set(`${tx}/${ty}`, [tx, ty]);
  }
  return [...need.values()];
}

function readGrid(layers, sweep, view, T, P) {
  return samplerRead(layers, samplerPlan(layers, sweep, view, T, P));
}

function samplerRead(layers, pl) {
  const [esa, esri, osm] = layers.regions;
  const { n, pts, cell, cellM } = pl;
  const cells = new Array(n);
  for (let k = 0; k < n; k++) cells[k] = { rgb: null, esa: 0, esri: 0, elev: null, area: null, lines: [], point: null };

  // a loaded raster tile covering (x, y) at zoom z, or a parent of it; asks for the missing one
  const raster = (layer, z, x, y, missing) => {
    const N = 2 ** z, wx = ((x % 1) + 1) % 1;
    for (let k = 0; k <= 6 && z - k >= layer.minZoom; k++) {
      const M = N / 2 ** k, tx = Math.floor(wx * M), ty = Math.floor(y * M);
      const e = layer.cache.get(`${z - k}/${tx}/${ty}`);
      if (e && e.state === 'ready') return [e, wx * M - tx, y * M - ty];
      if (k === 0 && !e) missing.add(`${tx}/${ty}`);
    }
    return null;
  };
  const px = (e, u, v) => {
    const w = e.w, h = e.h;
    return Math.min(h - 1, Math.floor(v * h)) * w + Math.min(w - 1, Math.floor(u * w));
  };

  const want = { imagery: new Set(), esa: new Set(), esri: new Set(), elev: new Set() };
  for (let k = 0; k < n; k++) {
    const [x, y] = pts[k];
    if (y < 0 || y >= 1) continue;
    const c = cells[k];
    const im = raster(layers.imagery, pl.z.imagery, x, y, want.imagery);
    if (im) {
      const [e, u, v] = im;   // the tile's 64 × 64 colour sample (tiles.js)
      const i = (Math.min(e.pixH - 1, Math.floor(v * e.pixH)) * e.pixW + Math.min(e.pixW - 1, Math.floor(u * e.pixW))) * 4;
      c.rgb = [e.pix[i], e.pix[i + 1], e.pix[i + 2]];
    }
    if (pl.z.esa !== null) { const r = raster(esa, pl.z.esa, x, y, want.esa); if (r) c.esa = r[0].cls[px(r[0], r[1], r[2])]; }
    const r = raster(esri, pl.z.esri, x, y, want.esri);
    if (r) c.esri = r[0].cls[px(r[0], r[1], r[2])];
    if (pl.z.elev !== null) { const t = raster(layers.elevation, pl.z.elev, x, y, want.elev); if (t) c.elev = elevAt(t[0], t[1], t[2]); }
  }
  // ask for what was missing (loads in the background; the next read will have it)
  const fetchMissing = (layer, z, set) => { for (const key of set) { const [tx, ty] = key.split('/').map(Number); layer.ensure(z, tx, ty); } };
  fetchMissing(layers.imagery, pl.z.imagery, want.imagery);
  if (pl.z.esa !== null) fetchMissing(esa, pl.z.esa, want.esa);
  fetchMissing(esri, pl.z.esri, want.esri);
  if (pl.z.elev !== null) fetchMissing(layers.elevation, pl.z.elev, want.elev);

  // OpenStreetMap: decoded tiles (or a parent), each indexed once in a 16 × 16 grid
  const tol = cell * 0.5;
  const N0 = 2 ** pl.z.osm, byTile = new Map();
  for (let k = 0; k < n; k++) {
    const [x, y] = pts[k];
    if (y < 0 || y >= 1) continue;
    const key = `${Math.floor((((x % 1) + 1) % 1) * N0)}/${Math.floor(y * N0)}`;
    if (!byTile.has(key)) byTile.set(key, []);
    byTile.get(key).push(k);
  }
  for (const [tx0, ty0] of tilesAt(pts, pl.z.osm)) {
    let feats = null, z = pl.z.osm, tx = tx0, ty = ty0;
    for (let k = 0; k <= 4 && !feats && z - k >= 0; k++) {
      feats = osm.ready.get(`${z - k}/${tx0 >> k}/${ty0 >> k}`) || null;
      if (feats) { z -= k; tx = tx0 >> k; ty = ty0 >> k; }
    }
    osm.tileData(pl.z.osm, tx0, ty0).catch(() => {});   // load it if it is not there yet
    if (!feats || !feats.length) continue;
    const N = 2 ** z, tolTile = tol * N;
    const index = samplerIndexFor(feats, tolTile, cellM);
    const areas = samplerAreaRaster(feats);
    for (const k of byTile.get(`${tx0}/${ty0}`) || []) {
      const [x, y] = pts[k];
      const wx = ((x % 1) + 1) % 1;
      const u = wx * N - tx, v = y * N - ty;
      const c = cells[k];
      const fi = areas[Math.min(AREA_RES - 1, Math.max(0, Math.floor(v * AREA_RES))) * AREA_RES + Math.min(AREA_RES - 1, Math.max(0, Math.floor(u * AREA_RES)))];
      if (fi >= 0) { const f = feats[fi]; c.area = { fi, key: f.key, layer: f.layer, cls: f.props.class, height: f.props.render_height }; }
      samplerOsmCell(c, feats, index.at(u, v), u, v, tolTile, cellM, `${z}/${tx}/${ty}`);
    }
  }

  return { T: pl.T, P: pl.P, cells, pts, cellMetres: cellM, zooms: pl.z };
}

// lines through the cell (segment by segment) and the most important point in it
function samplerOsmCell(c, feats, candidates, u, v, tolTile, cellM, tileKey) {
  let hit = null;
  for (const e of candidates) {
    if (e.length === 5) {                              // a line segment [fi, ax, ay, bx, by]
      const fi = e[0];
      if (hit && hit.has(fi)) continue;
      const ax = e[1], ay = e[2], dx = e[3] - ax, dy = e[4] - ay, L = dx * dx + dy * dy || 1;
      const k = Math.max(0, Math.min(1, ((u - ax) * dx + (v - ay) * dy) / L));
      const ex = ax + k * dx - u, ey = ay + k * dy - v;
      if (ex * ex + ey * ey >= tolTile * tolTile) continue;
      (hit ||= new Set()).add(fi);
      const f = feats[fi];
      c.lines.push({ id: `${tileKey}/${fi}`, key: f.key, layer: f.layer, cls: f.props.class, props: f.props });
    } else {                                           // a point [fi, x, y]
      if (Math.abs(e[1] - u) >= tolTile || Math.abs(e[2] - v) >= tolTile) continue;
      const f = feats[e[0]], rank = f.props.rank ?? 30;
      if (!c.point || rank < c.point.rank || (f.layer === 'place' && c.point.layer !== 'place')) {
        c.point = { key: f.key, layer: f.layer, rank, props: f.props };
      }
    }
  }
}

// Only what matters at this scale, like a map that shows fewer roads when zoomed out:
// m = the size of one cell in metres.
const ROAD_RANK = { motorway: 0, trunk: 0, primary: 1, rail: 1, ferry: 1, secondary: 2, tertiary: 2, transit: 2,
  minor: 3, raceway: 3, busway: 3, bus_guideway: 3, service: 4, path: 5, track: 5 };
function lineMatters(f, m) {
  const c = (f.props.class || '').replace(/_construction$/, '');
  if (f.layer === 'boundary') return (f.props.admin_level ?? 10) <= (m > 300 ? 4 : m > 60 ? 6 : 8);
  if (f.layer === 'waterway') return c === 'river' || c === 'canal' || m < 60;
  if (f.layer === 'aeroway') return c === 'runway' || m < 100;
  if (f.props.brunnel === 'tunnel' && m > 50) return false;
  const most = m > 400 ? 1 : m > 150 ? 2 : m > 50 ? 3 : m > 20 ? 4 : 5;
  return (ROAD_RANK[c] ?? 4) <= most;
}
const PLACE_SIZE = { continent: 0, country: 0, state: 1, province: 1, city: 1, town: 2, suburb: 2, island: 2, village: 3,
  quarter: 3, neighbourhood: 4, hamlet: 4, isolated_dwelling: 5 };
function pointMatters(f, m) {
  const c = f.props.class, rank = f.props.rank ?? 30;
  if (f.layer === 'place') return (PLACE_SIZE[c] ?? 4) <= (m > 1000 ? 1 : m > 300 ? 2 : m > 100 ? 3 : 5);
  if (f.layer === 'aerodrome_label') return true;
  if (f.layer === 'mountain_peak') return rank <= (m > 300 ? 2 : 5);
  return rank <= (m > 300 ? 2 : m > 100 ? 6 : m > 40 ? 15 : 99);   // points of interest
}

// Areas: each decoded tile carries a grid of which area is where (built once, in the decoding
// worker: osm-schema.js), so each cell is one lookup.
function samplerAreaRaster(feats) {
  return feats.areas ||= buildAreaRaster(feats);
}

// which lines and points might be near each part of a tile. Built once per tile, padding and
// scale, from only the lines and points that matter at that scale (so at a city-wide zoom the
// cells never look at the thousands of small streets).
const SCALE_STEPS = [1000, 400, 300, 150, 100, 60, 50, 40, 20];   // the thresholds in lineMatters / pointMatters
const SAMPLER_INDEX = new WeakMap();
function samplerIndexFor(feats, pad, m) {
  const q = Math.ceil(pad * 64) / 64;   // round the padding up, so indexes are reused
  const key = `${q}|${SCALE_STEPS.filter((t) => m > t).length}`;
  let cache = SAMPLER_INDEX.get(feats);
  if (!cache) SAMPLER_INDEX.set(feats, (cache = new Map()));
  if (!cache.has(key)) cache.set(key, samplerBuildIndex(feats, q, m));
  return cache.get(key);
}

function samplerBuildIndex(feats, pad, m) {
  const G = 32, buckets = Array.from({ length: G * G }, () => []);
  const cl = (x) => Math.max(0, Math.min(G - 1, Math.floor(x * G)));
  const put = (x0, y0, x1, y1, entry) => {
    for (let gy = cl(y0 - pad); gy <= cl(y1 + pad); gy++) {
      for (let gx = cl(x0 - pad); gx <= cl(x1 + pad); gx++) buckets[gy * G + gx].push(entry);
    }
  };
  feats.forEach((f, fi) => {
    if (f.type === 3 || f.pickOnly) return;   // areas are looked up in areaRaster
    if (f.type === 2) {
      if (!(LINE_LAYERS.has(f.layer) && lineMatters(f, m))) return;
      for (const line of f.parts) {
        for (let i = 1; i < line.length; i++) {
          const [ax, ay] = line[i - 1], [bx, by] = line[i];
          put(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), [fi, ax, ay, bx, by]);
        }
      }
    } else if (POINT_LAYERS.has(f.layer) && pointMatters(f, m)) {
      for (const [[x, y]] of f.parts) put(x, y, x, y, [fi, x, y]);
    }
  });
  return { at: (u, v) => buckets[cl(v) * G + cl(u)] };
}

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
