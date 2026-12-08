// OpenStreetMap from vector tiles (OpenMapTiles schema, served by OpenFreeMap): every layer the
// tiles carry — land use and cover, water, parks, buildings, airports, roads, railways, paths,
// ferries, rivers, boundaries, places, points of interest, peaks and house numbers.
//
// Tiles are fetched and decoded by Web Workers (osm-worker.js), off the page's main thread. Each
// tile is drawn with canvas paths into an off-screen graphic, within a small time budget per
// frame: areas first, then lines, then points. Names (places, peaks, parks, water, airports) are
// drawn afterwards on the map itself, so they are never cut at tile edges. Tiles are fetched one
// zoom level coarser than shown and drawn at 512 px, which looks the same with a quarter of the
// downloads. Tiles exist up to zoom 14; closer than that, the zoom-14 data is redrawn sharply.

import { TileLayer, DATA } from './tiles.js';
import { decodeTile } from './osm-schema.js';
import { PALETTE } from './palette.js';

const TYPES = ['', 'point', 'line', 'area'];

// the decoding workers (fall back to decoding on the page if workers can't start)
const WORKERS = [];
const jobs = new Map();
let jobId = 0;
try {
  for (let i = 0; i < 2; i++) {
    const w = new Worker(new URL('./osm-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => {
      const job = jobs.get(data.id);
      if (!job) return;
      jobs.delete(data.id);
      if (data.error) job.reject(new Error(data.error)); else job.resolve(data);
    };
    WORKERS.push(w);
  }
} catch { WORKERS.length = 0; }

export class VectorTiles extends TileLayer {
  constructor(p, opts) {
    super(p, { maxZoom: 16, bias: -1, dataZoom: 14, res: 512, style: 'outline', maxCache: 150, deferStyle: true, ...opts });
    this.hidden = new Set(this.classes.filter((c) => c.off).map((c) => c.key));
    this.data = new Map();   // decoded zoom <= 14 tiles, shared by their zoomed-in children
    this.ready = new Map();  // the same, once decoded: readable without waiting
    this.labels = [];
  }

  template() {
    return this._template ||= fetch(this.tilejson).then((r) => r.json()).then((j) => j.tiles[0]);
  }

  tileData(z, x, y) {
    const key = `${z}/${x}/${y}`;
    if (!this.data.has(key)) {
      this.data.set(key, this.decode(z, x, y)
        .then((feats) => {
          this.ready.set(key, feats);
          DATA.version++;
          if (this.ready.size > 160) this.ready.delete(this.ready.keys().next().value);
          return feats;
        })
        .catch((err) => { this.data.delete(key); throw err; }));
      if (this.data.size > 120) this.data.delete(this.data.keys().next().value);
    }
    return this.data.get(key);
  }

  // fetch and decode in a worker (two of them, taking turns); without workers, on the page
  async decode(z, x, y) {
    const url = (await this.template()).replace('{z}', z).replace('{x}', x).replace('{y}', y);
    let out;
    if (WORKERS.length) {
      out = await new Promise((resolve, reject) => {
        const id = ++jobId;
        jobs.set(id, { resolve, reject });
        WORKERS[id % WORKERS.length].postMessage({ id, url });
      });
    } else {
      const r = await fetch(url);
      if (r.status === 204 || r.status === 404) return [];
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      out = decodeTile(await r.arrayBuffer());
    }
    const feats = out.feats;
    feats.areas = out.areas;     // the area grid (sampler.js) and the named features (labels)
    feats.labels = out.labels;
    return feats;
  }

  // the tile's picture is drawn later, within the frame's time budget (tiles.js: deferStyle)
  async fetch(z, x, y) {
    const k = Math.max(0, z - this.dataZoom);
    const feats = await this.tileData(z - k, x >> k, y >> k);
    if (!feats.length) return null;
    const g = this.p.createGraphics(this.res, this.res);
    g.pixelDensity(1);
    return { img: g, feats, s: 2 ** k, ox: x - ((x >> k) << k), oy: y - ((y >> k) << k) };
  }

  // draw a tile with plain canvas paths (much faster than p5 shapes for thousands of features)
  restyle(e) {
    const { img: g, feats, s, ox, oy } = e, R = this.res;
    const ctx = g.drawingContext;
    const outline = this.style === 'outline';
    // the part of the zoom-14 tile this tile shows, in its units (0-1)
    const u0 = ox / s, v0 = oy / s, u1 = (ox + 1) / s, v1 = (oy + 1) / s, pad = 0.02 / s;
    const k = s * R, dx = -ox * R, dy = -oy * R;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, R, R);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const f of feats) {
      if (f.pickOnly || this.hidden.has(f.key)) continue;
      const [bx0, by0, bx1, by1] = f.box;
      if (bx1 < u0 - pad || bx0 > u1 + pad || by1 < v0 - pad || by0 > v1 + pad) continue;
      const col = PALETTE[f.key];
      ctx.setLineDash(f.dash ? [6, 4] : []);
      ctx.beginPath();
      if (f.type === 1) {                                     // points
        const r = (f.key === 'place' ? 6 : f.key === 'housenumber' ? 2.5 : f.key === 'poi' ? 4 : 5) / 2;
        for (const [[u, v]] of f.parts) { const x = u * k + dx, y = v * k + dy; ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 6.2832); }
        ctx.fillStyle = col;
        ctx.fill();
        continue;
      }
      for (const part of f.parts) {
        for (let i = 0; i < part.length; i++) {
          const x = part[i][0] * k + dx, y = part[i][1] * k + dy;
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        if (f.type === 3) ctx.closePath();
      }
      if (f.type === 3 && !(outline || f.outlineOnly)) {     // filled area (holes stay empty)
        ctx.fillStyle = col;
        ctx.fill('evenodd');
      } else {
        ctx.strokeStyle = col;
        ctx.lineWidth = f.w || (f.type === 3 ? 1.6 : 1.4);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  }

  draw(view) {
    super.draw(view);
    this.collectLabels(view);
  }

  // names of places, peaks, parks, water and airports for the visible tiles, most important first
  collectLabels(view) {
    this.labels = [];
    if (view.zoom < this.minZoom - 0.5) return;
    const seen = new Set();
    for (const t of this.visible(view)) {
      const e = this.cache.get(t.key);
      if (!e || e.state !== 'ready') continue;
      const u0 = e.ox / e.s, v0 = e.oy / e.s, u1 = (e.ox + 1) / e.s, v1 = (e.oy + 1) / e.s;
      for (const i of e.feats.labels || []) {
        const f = e.feats[i];
        if (this.hidden.has(f.key)) continue;
        const name = f.props['name:en'] || f.props.name;
        if (!name) continue;
        const [u, v] = f.parts[0][0];
        if (u < u0 || u >= u1 || v < v0 || v >= v1) continue;
        const id = `${f.key}:${name}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const x = t.sx + (u * e.s - e.ox) * t.size, y = t.sy + (v * e.s - e.oy) * t.size;
        const rank = f.props.rank ?? 10;
        const big = f.key === 'place' && ['country', 'state', 'city'].includes(f.props.class);
        const text = f.key === 'peak' && f.props.ele ? `${name} ${f.props.ele} m` : name;
        this.labels.push({ x, y, text, key: f.key, size: big ? 13 : 11, rank: (f.key === 'place' ? 0 : 20) + rank });
      }
    }
    this.labels.sort((a, b) => a.rank - b.rank);
  }

  // draw the names on top of everything, skipping any that would overlap one already drawn
  drawLabels() {
    const p = this.p, placed = [];
    p.push();
    p.drawingContext.globalAlpha = Math.max(0.35, this.opacity);
    p.textFont('Helvetica');
    p.textAlign(p.CENTER, p.BOTTOM);
    p.stroke(0, 0, 0, 170);
    p.strokeWeight(3);
    p.strokeJoin(p.ROUND);
    for (const l of this.labels) {
      if (placed.length > 150) break;
      p.textSize(l.size);
      p.textStyle(l.key === 'place' ? p.BOLD : p.NORMAL);
      const w = p.textWidth(l.text), h = l.size;
      const box = [l.x - w / 2 - 2, l.y - h - 6, l.x + w / 2 + 2, l.y - 2];
      if (placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      placed.push(box);
      p.fill(l.key === 'place' ? '#ffffff' : PALETTE[l.key]);
      p.text(l.text, l.x, l.y - 5);
    }
    p.pop();
  }

  // every visible feature at (u, v), within tol (tile units) for points and lines: top first
  pickEntry(e, u, v, tol, all = false, max = 25) {
    const pu = (e.ox + u) / e.s, pv = (e.oy + v) / e.s, t = tol / e.s;
    const found = [], seen = new Set();
    for (let i = e.feats.length - 1; i >= 0; i--) {
      const f = e.feats[i];
      if (!all && this.hidden.has(f.key)) continue;
      const [x0, y0, x1, y1] = f.box;
      if (pu < x0 - t || pu > x1 + t || pv < y0 - t || pv > y1 + t) continue;
      const hit = f.type === 3 ? inside(f.parts, pu, pv)
        : f.type === 2 ? f.parts.some((line) => nearLine(line, pu, pv, t))
        : f.parts.some(([[x, y]]) => Math.hypot(x - pu, y - pv) < t * 1.5);
      if (!hit) continue;
      const item = describe(f);
      const id = item.title + '|' + (item.name || '');
      if (seen.has(id)) continue;
      seen.add(id);
      found.push(item);
      if (found.length >= max) break;
    }
    return found.length ? found : null;
  }

  // every feature at a world position, hidden or not, straight from the data (for the inspector,
  // which works even when this layer is off); px = how close lines and points must be, in pixels
  async featuresAt(view, wx, wy, px = 8) {
    const z = Math.max(0, Math.min(this.dataZoom, Math.round(view.zoom))), n = 2 ** z;
    const x = ((wx % 1) + 1) % 1, tx = Math.floor(x * n), ty = Math.floor(wy * n);
    const feats = await this.tileData(z, tx, ty);
    return this.pickEntry({ feats, s: 1, ox: 0, oy: 0 }, x * n - tx, wy * n - ty, px * n / view.scale, true, 80) || [];
  }

  // A path to follow (Journey sweep): the road, river or railway nearest to a world position,
  // joined across tiles by its name. Returns { path: world points, name } or null.
  async pathAt(view, wx, wy, px = 12) {
    const z = Math.max(0, Math.min(this.dataZoom, Math.round(view.zoom))), n = 2 ** z;
    const x = ((wx % 1) + 1) % 1, tx = Math.floor(x * n), ty = Math.floor(wy * n);
    const feats = await this.tileData(z, tx, ty);
    const u = x * n - tx, v = wy * n - ty, tol = px * n / view.scale;
    let best = null, bestD = tol;
    for (const f of feats) {
      if (f.type !== 2 || !['transportation', 'transportation_name', 'waterway'].includes(f.layer)) continue;
      const named = f.layer !== 'transportation' && f.props.name;
      for (const line of f.parts) {
        const d = distLine(line, u, v) - (named ? tol * 0.3 : 0);   // prefer named lines
        if (d < bestD) { bestD = d; best = f; }
      }
    }
    if (!best) return null;
    const toWorld = (tile) => (pt) => [(tile[0] + pt[0]) / n, (tile[1] + pt[1]) / n];
    const name = best.props.name;
    let segs = best.parts.map((line) => line.map(toWorld([tx, ty])));
    if (name) {
      // the same name and layer in the tiles around (up to 4 tiles away), joined end to end
      const R = 4, jobs = [];
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const yy = ty + dy;
        if (yy < 0 || yy >= n) continue;
        const xx = (((tx + dx) % n) + n) % n;
        jobs.push(this.tileData(z, xx, yy).then((fs) => fs.filter((f) => f.layer === best.layer && f.props.name === name)
          .flatMap((f) => f.parts.map((pt) => pt.map(toWorld([tx + dx, yy]))))).catch(() => []));
      }
      segs = (await Promise.all(jobs)).flat();
    }
    const start = segs.reduce((a, s) => (distLine(s.map(([sx, sy]) => [sx * n - tx, sy * n - ty]), u, v) < distLine(a.map(([sx, sy]) => [sx * n - tx, sy * n - ty]), u, v) ? s : a), segs[0]);
    const path = chain(segs, start, 0.03 / n);
    return { path, name: name || (best.props.class || best.layer).replace(/_/g, ' ') };
  }

  dispose(e) { e.img.remove(); }
}

// join line pieces end to end, starting from one piece, in both directions
function chain(segs, start, eps) {
  const left = new Set(segs.filter((s) => s !== start));
  const path = start.slice();
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  for (let grown = true; grown && left.size;) {
    grown = false;
    const head = path[0], tail = path[path.length - 1];
    let best = null, bestD = eps, how = null;
    for (const s of left) {
      const a = s[0], b = s[s.length - 1];
      for (const [dist, kind] of [[d(tail, a), 'tail-a'], [d(tail, b), 'tail-b'], [d(head, b), 'head-b'], [d(head, a), 'head-a']]) {
        if (dist < bestD) { bestD = dist; best = s; how = kind; }
      }
    }
    if (!best) break;
    left.delete(best);
    const s = how === 'tail-b' || how === 'head-a' ? best.slice().reverse() : best;
    if (how.startsWith('tail')) path.push(...s.slice(1)); else path.unshift(...s.slice(0, -1));
    grown = true;
  }
  return path;
}

function distLine(line, x, y) {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    const k = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
    best = Math.min(best, Math.hypot(ax + k * dx - x, ay + k * dy - y));
  }
  return best;
}

// a readable title and every property of a feature
function describe(f) {
  const pr = f.props, clean = (s) => String(s).replace(/_/g, ' ');
  const kind = [pr.class, pr.subclass && pr.subclass !== pr.class ? pr.subclass : null].filter(Boolean).map(clean).join(', ');
  const name = pr['name:en'] || pr.name || (pr.housenumber ? `No. ${pr.housenumber}` : pr.ref || '');
  const title = `${LAYER_NAMES[f.layer] || clean(f.layer)}${kind ? ' · ' + kind : ''}`;
  const props = Object.entries(pr)
    .filter(([k]) => !(k.startsWith('name:') || k.startsWith('name_')) || k === 'name:en')
    .map(([k, val]) => [k, val]);
  return { key: f.key, title, name, props, layer: f.layer, geometry: TYPES[f.type] };
}

const LAYER_NAMES = {
  water: 'Water', waterway: 'Waterway', landcover: 'Land cover', landuse: 'Land use', park: 'Park',
  building: 'Building', aeroway: 'Airport', aerodrome_label: 'Airport', boundary: 'Boundary',
  transportation: 'Road / rail', transportation_name: 'Road name', water_name: 'Water name',
  place: 'Place', poi: 'Point of interest', mountain_peak: 'Peak', housenumber: 'Address',
};

// even-odd point-in-polygon over all rings (holes included)
function inside(rings, x, y) {
  let c = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
  }
  return c;
}

function nearLine(line, x, y, tol) {
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    const k = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
    if (Math.hypot(ax + k * dx - x, ay + k * dy - y) < tol) return true;
  }
  return false;
}
