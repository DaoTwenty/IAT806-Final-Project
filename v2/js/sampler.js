// Read every data source under a sweep, on a grid of T time steps × P pitch rows.
// Each cell gets: the imagery colour, the ESA and Esri land classes, the OpenStreetMap area it
// is in (and building height), the OSM lines passing through it (roads, rail, rivers, ...)
// and the most important OSM point in it (place, peak, point of interest, airport).
//
// Two ways to read:
//   readGrid()    right now, from whatever is already loaded (no waiting). A tile that is not
//                 there yet is read from a coarser one that is, and is asked for, so the next
//                 read has it. Fast enough to run many times a second while the map moves.
//   sampleGrid()  waits until every tile is loaded, then reads (used by the sweep).

import { AREA_RES, buildAreaRaster } from './osm-schema.js';
import { elev as elevAt } from './elevation-tiles.js';

const LINE_LAYERS = new Set(['transportation', 'waterway', 'boundary', 'aeroway']);
const POINT_LAYERS = new Set(['place', 'mountain_peak', 'poi', 'aerodrome_label']);
const EARTH = 40075016.686;

// cell centres, cell size, and the zoom each source is read at
function plan(layers, sweep, view, T, P) {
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

export async function sampleGrid(layers, sweep, view, T, P) {
  const pl = plan(layers, sweep, view, T, P);
  const [esa, esri, osm] = layers.regions;
  const jobs = [];
  const ask = (z, f) => { if (z !== null) for (const [x, y] of tilesAt(pl.pts, z)) jobs.push(f(z, x, y).catch(() => null)); };
  ask(pl.z.imagery, (z, x, y) => layers.imagery.ensure(z, x, y));
  ask(pl.z.esa, (z, x, y) => esa.ensure(z, x, y));
  ask(pl.z.esri, (z, x, y) => esri.ensure(z, x, y));
  ask(pl.z.osm, (z, x, y) => osm.tileData(z, x, y));
  await Promise.all(jobs);
  return read(layers, pl);
}

export function readGrid(layers, sweep, view, T, P) {
  return read(layers, plan(layers, sweep, view, T, P));
}

function read(layers, pl) {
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
    const index = indexFor(feats, tolTile, cellM);
    const areas = areaRaster(feats);
    for (const k of byTile.get(`${tx0}/${ty0}`) || []) {
      const [x, y] = pts[k];
      const wx = ((x % 1) + 1) % 1;
      const u = wx * N - tx, v = y * N - ty;
      const c = cells[k];
      const fi = areas[Math.min(AREA_RES - 1, Math.max(0, Math.floor(v * AREA_RES))) * AREA_RES + Math.min(AREA_RES - 1, Math.max(0, Math.floor(u * AREA_RES)))];
      if (fi >= 0) { const f = feats[fi]; c.area = { fi, key: f.key, layer: f.layer, cls: f.props.class, height: f.props.render_height }; }
      osmCell(c, feats, index.at(u, v), u, v, tolTile, cellM, `${z}/${tx}/${ty}`);
    }
  }

  return { T: pl.T, P: pl.P, cells, pts, cellMetres: cellM, zooms: pl.z };
}

// lines through the cell (segment by segment) and the most important point in it
function osmCell(c, feats, candidates, u, v, tolTile, cellM, tileKey) {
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
function areaRaster(feats) {
  return feats.areas ||= buildAreaRaster(feats);
}

// which lines and points might be near each part of a tile. Built once per tile, padding and
// scale, from only the lines and points that matter at that scale (so at a city-wide zoom the
// cells never look at the thousands of small streets).
const SCALE_STEPS = [1000, 400, 300, 150, 100, 60, 50, 40, 20];   // the thresholds in lineMatters / pointMatters
const INDEX = new WeakMap();
function indexFor(feats, pad, m) {
  const q = Math.ceil(pad * 64) / 64;   // round the padding up, so indexes are reused
  const key = `${q}|${SCALE_STEPS.filter((t) => m > t).length}`;
  let cache = INDEX.get(feats);
  if (!cache) INDEX.set(feats, (cache = new Map()));
  if (!cache.has(key)) cache.set(key, buildIndex(feats, q, m));
  return cache.get(key);
}

function buildIndex(feats, pad, m) {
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
