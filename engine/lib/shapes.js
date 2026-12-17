// What you can point at on the visible map. Candidates come from
//   the land cover, on a fine grid (one cell = 8 pixels), cut into connected patches: whole islands, then
//     lakes, woods, towns, clearings
//   the satellite image itself (seenIn, below): circles, such as irrigated fields and craters, and clean patches of
//     one colour, such as a field, a salt pan or a clearing
//   OpenStreetMap: lakes and ponds, rock, sand, ice, city parks, sports grounds, airports, big roofs, runways, bridges over water - but not
//     protected areas or districts, which are drawn on maps, not on the land
//   cities seen from high up: the built-up land around each city's place on the map
//   lines: roads and rivers (paths.js), coasts, and the edges of snow, forest and desert
// A shape must be whole on screen (one cut off by the edge or hidden by a panel is background), neither tiny nor
// most of the view, and not a tangle. And everything must be clearly visible in the image (visible.js).

import { DATA } from './tiles.js';
import { osmLines, choose, even, size as lineLength } from './paths.js';
import { shapeStands, lineStands } from './visible.js';
import { edits, over } from './edits.js';

// Asks the image worker (eyes-worker.js) what is in the tiles on screen, one question at a time, and keeps its
// last answer in world coordinates.
let eyesWorker = null, eyesBusy = false, eyesAsked = '', eyesAnswer = { z: -1, circles: [], patches: [] };
try { eyesWorker = new Worker(new URL('./eyes-worker.js', import.meta.url)); } catch { /* no circles, then */ }

function seenIn(imagery, view, frame) {
  const z = imagery.level(view.zoom), N = 2 ** z;
  if (!eyesWorker || view.zoom < 7) return { circles: [], patches: [] };
  const x = Math.floor((frame.cx - frame.w / 2) * N), y = Math.max(0, Math.floor((frame.cy - frame.h / 2) * N));
  const nx = Math.ceil((frame.cx + frame.w / 2) * N) - x, ny = Math.min(N, Math.ceil((frame.cy + frame.h / 2) * N)) - y, key = [z, x, y, nx, ny].join('/');
  if (!eyesBusy && key !== eyesAsked && nx * ny <= 80 && ny > 0) {
    const urls = [];
    let ready = true;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const wx = (((x + i) % N) + N) % N; urls.push(imagery.url(z, wx, y + j)); if (imagery.cache.get(`${z}/${wx}/${y + j}`)?.state !== 'ready') ready = false; }
    if (ready) {                                           // then the browser has them all
      eyesBusy = true;
      eyesAsked = key;
      eyesWorker.onmessage = ({ data }) => {
        eyesBusy = false;
        if (data.error) console.warn('eyes:', data.error);
        const at = ([u, v]) => [(x + u / 256) / N, (y + v / 256) / N];
        eyesAnswer = { z, ms: data.ms, circles: data.circles.map((c) => ({ ...c, at: at([c.x, c.y]), r: c.r / 256 / N })), patches: data.patches.map((p) => ({ ...p, loop: p.loop.map(at), area: p.n / 65536 / N / N })) };
        window.cityEyes = eyesAnswer;                      // for debugging
        DATA.version++;
      };
      eyesWorker.onerror = () => { eyesBusy = false; eyesWorker = null; };
      eyesWorker.postMessage({ id: key, nx, ny, urls });
    }
  }
  return eyesAnswer.z === z ? eyesAnswer : { circles: [], patches: [] };
}

const CELL = 8;                       // pixels
const MIN_CELLS = 14, MAX_SHARE = 0.3, MIN_COMPACT = 0.09;
const KINDS = ['', 'water', 'trees', 'fields', 'town', 'bare', 'snow'];
const KIND = { water: 1, wetland: 1, mangrove: 1, trees: 2, shrub: 3, grass: 3, moss: 3, crops: 3, park: 3, built: 4, aeroway: 4, bare: 5, snow: 6 };

// frame: the visible part of the map (world units); returns { shapes, paths }, and to ask about
// any place: land(x, y) -> its kind, color(x, y) -> [r, g, b]
export function findShapes(layers, view, frame) {
  const [esa, esri, osm] = layers.regions;
  const W = Math.max(8, Math.round(frame.w * view.scale / CELL)), H = Math.max(8, Math.round(frame.h * view.scale / CELL));
  const x0 = frame.cx - frame.w / 2, y0 = frame.cy - frame.h / 2, sx = frame.w / W, sy = frame.h / H;
  const land = view.zoom >= 6 ? esa : esri, px = 1 / view.scale, close = view.zoom >= 15.5, far = view.zoom < 5;
  const readLand = reader(land, land.level(view.zoom)), readImage = reader(layers.imagery, layers.imagery.level(view.zoom));
  const code = new Map(land.classes.map((c) => [c.value, KIND[c.key] || 0]));

  const color = (x, y) => {
    const b = y < 0 || y >= 1 ? null : readImage(x, y);
    if (!b) return null;
    const i = (Math.min(b.e.pixH - 1, Math.floor(b.v * b.e.pixH)) * b.e.pixW + Math.min(b.e.pixW - 1, Math.floor(b.u * b.e.pixW))) * 4;
    return over([b.e.pix[i], b.e.pix[i + 1], b.e.pix[i + 2]], x, y);
  };

  // the kind of land and the colour of each cell
  let grid = new Uint8Array(W * H);
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const x = x0 + (c + 0.5) * sx, y = y0 + (r + 0.5) * sy, k = r * W + c;
      if (y < 0 || y >= 1) continue;
      const a = readLand(x, y);
      if (a) grid[k] = code.get(a.e.cls[Math.min(a.e.h - 1, Math.floor(a.v * a.e.h)) * a.e.w + Math.min(a.e.w - 1, Math.floor(a.u * a.e.w))]) || 0;
      if (close && grid[k] === 4) grid[k] = 0;            // up close the buildings are the shapes, not the town
    }
  }
  // an erased island is sea
  for (const e of edits) {
    if (e.type !== 'erase' || !e.island) continue;
    const k = Math.round(e.loop[0][0] - frame.cx), q = e.loop.map(([x, y]) => [(x - k - x0) / sx, (y - y0) / sy]), xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
    for (let r = Math.max(0, Math.floor(Math.min(...ys)) - 1); r < Math.min(H, Math.max(...ys) + 1); r++) for (let c = Math.max(0, Math.floor(Math.min(...xs)) - 1); c < Math.min(W, Math.max(...xs) + 1); c++) {
      let on = false, near = false;
      for (let i = 0, j = q.length - 1; i < q.length; j = i++) { if ((q[i][1] > r + 0.5) !== (q[j][1] > r + 0.5) && c + 0.5 < (q[j][0] - q[i][0]) * (r + 0.5 - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) on = !on; if (Math.hypot(q[i][0] - c - 0.5, q[i][1] - r - 0.5) < 1.5) near = true; }
      if (on || near) grid[r * W + c] = 1;
    }
  }
  grid = clean(grid, W, H);

  // connected patches. First whole islands: all land counts as one, with water around it; then each kind of land
  // by itself, outside those islands (from far away there is only land and water)
  const landWater = (n, s) => grid[n] > 0 && grid[s] > 0 && (grid[n] === 1) === (grid[s] === 1), kind = (n, s) => grid[n] === grid[s];
  const island = new Uint8Array(W * H), whole = new Uint8Array(W * H), found = [];
  let seen, id = 0;
  for (const [same, first] of far ? [[landWater, false]] : [[landWater, true], [kind, false]]) {
  seen = new Int32Array(W * H);
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || !grid[s] || island[s] || (first && grid[s] === 1)) continue;
    seen[s] = ++id;
    const cells = [s], count = new Array(7).fill(0);
    let edge = false, perimeter = 0, l = W, r = 0, t = H, b = 0, mx = 0, my = 0, ring = 0, wet = 0;
    for (let q = 0; q < cells.length; q++) {
      const k = cells[q], cx = k % W, cy = (k - cx) / W;
      count[grid[k]]++;
      l = Math.min(l, cx); r = Math.max(r, cx); t = Math.min(t, cy); b = Math.max(b, cy); mx += cx; my += cy;
      if (cx === 0 || cy === 0 || cx === W - 1 || cy === H - 1) edge = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy, n = ny * W + nx;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        if (same(n, s)) { if (!seen[n]) { seen[n] = id; cells.push(n); } continue; }
        perimeter++; ring++;
        if (grid[n] === 1) wet++;
      }
    }
    const n = cells.length, compact = 4 * Math.PI * n / (perimeter * perimeter || 1);
    if (edge || n < MIN_CELLS || n > W * H * MAX_SHARE || compact < MIN_COMPACT) continue;
    if (first) { if (wet < ring * 0.8) continue; for (const k of cells) island[k] = 1; }
    const loops = outline(seen, id, W, H, l, r, t, b).map((loop) => loop.map(([cx, cy]) => [x0 + cx * sx, y0 + cy * sy]));
    if (!loops.length) continue;
    for (const k of cells) whole[k] = 1;
    found.push({ kind: KINDS[count.indexOf(Math.max(...count))] || 'bare', share: n / (W * H), compact, x: (mx / n + 0.5) / W, y: (my / n + 0.5) / H, left: l / W, right: (r + 1) / W, top: t / H, bottom: (b + 1) / H, loops, island: first });
  }
  }

  const feats = osmTiles(osm, view, frame);
  const wet = (x, y) => grid[Math.floor((y - y0) / sy) * W + Math.floor((x - x0) / sx)] === 1;
  found.push(...areas(feats, view, frame, x0, y0), ...strips(feats, view, frame, wet).map((loop) => boxed('place', loop, 0.3)));

  // what the image itself shows; the land cover says what it is made of
  const eyes = seenIn(layers.imagery, view, frame);
  for (const c of eyes.circles) {
    const loop = Array.from({ length: 40 }, (_, i) => [c.at[0] + c.r * Math.cos(i * Math.PI / 20), c.at[1] + c.r * Math.sin(i * Math.PI / 20)]);
    const s = boxed('circle', loop, 1), on = grid[Math.floor(s.y * H) * W + Math.floor(s.x * W)];
    // a field watered by a turning arm is 150 to 900 m in radius, on farmland or desert; anything else round (a
    // crater, a lake, a volcano's forest) must be big on screen and very clear
    const m = c.r * view.scale * view.metresPerPixel(), field = m > 150 && m < 900 && (on === 3 || on === 5) && view.zoom > 9;
    if (field || (c.r > 24 * px && c.contrast > 30 && on !== 4)) found.push({ ...s, known: c });
  }
  for (const p of eyes.patches) {
    const s = boxed('fields', p.loop, p.fill), k = grid[Math.floor(s.y * H) * W + Math.floor(s.x * W)];
    found.push({ ...s, kind: KINDS[k] || 'fields', known: p });
  }
  if (view.zoom >= 3.5 && view.zoom < 10.5) for (const c of cities(feats, view, frame, readLand, code)) found.push({ ...boxed('town', c.loops[0], 0.8), loops: c.loops, name: c.name, city: true });
  function boxed(kind, loop, compact) {
    let l = 1e9, r = -1e9, t = 1e9, b = -1e9, area = 0;
    loop.forEach(([x, y], i) => { const [px0, py0] = loop[(i || loop.length) - 1]; area += (px0 * y - x * py0) / 2; l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); });
    const left = (l - x0) / frame.w, right = (r - x0) / frame.w, top = (t - y0) / frame.h, bottom = (b - y0) / frame.h;
    return { kind, share: Math.abs(area) / frame.w / frame.h, compact, exact: true, left, right, top, bottom, x: (left + right) / 2, y: (top + bottom) / 2, loops: [loop], out: left < 0.004 || top < 0.004 || right > 0.996 || bottom > 0.996 };
  }

  // what was erased is no longer there; what was added is (edits.js)
  const near = (pts) => { const k = Math.round(pts[0][0] - frame.cx); return k ? pts.map(([x, y]) => [x - k, y]) : pts; };
  const gone = edits.filter((e) => e.type === 'erase' && e.loop).map((e) => boxed('', near(e.loop), 1)), room = (a) => (a.right - a.left) * (a.bottom - a.top);
  const meet = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  if (gone.length) found.splice(0, found.length, ...found.filter((s) => !gone.some((g) => meet(s, g) > 0.8 * room(s) || meet(s, g) > 0.45 * Math.max(room(s), room(g)))));
  for (const e of edits) if (e.type === 'add' && e.loop) { const s = boxed(e.kind, near(e.loop), 0.9); if (s.share < MAX_SHARE && (s.right - s.left) * frame.w > 14 * px) found.push({ ...s, island: e.island, city: e.city, edit: e.id }); }

  // keep what can be seen, the clearest first, once
  for (const s of found) {
    const { stands, contrast } = s.out ? { stands: 0, contrast: 0 } : s.known || shapeStands(s.loops.reduce((a, b) => (b.length > a.length ? b : a)), color, px, s.city);
    Object.assign(s, { contrast, score: stands * (0.35 + Math.min(1, Math.sqrt(s.share) * 6)) * (0.5 + Math.min(1, s.compact)) * (s.edit ? 99 : s.city ? 2 : s.kind === 'circle' ? 1.4 : s.exact ? 1.15 : 1) });
  }
  const shapes = [], cover = (a, b) => { const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); return w > 0 && h > 0 ? w * h / Math.max((a.right - a.left) * (a.bottom - a.top), (b.right - b.left) * (b.bottom - b.top)) : 0; };
  // (each further one of a kind counts a little less, so a view full of circles still has its lake)
  const left = found.filter((x) => x.score > 0), count = {};
  while (shapes.length < 45 && left.length) {
    let best = 0;
    const worth = (s) => s.score / (1 + 0.07 * (count[s.kind] || 0));
    left.forEach((s, i) => { if (worth(s) > worth(left[best])) best = i; });
    const [s] = left.splice(best, 1);
    if (shapes.some((o) => cover(s, o) > 0.45)) continue;
    shapes.push(s);
    count[s.kind] = (count[s.kind] || 0) + 1;
  }

  const near2 = (p, q, d) => Math.abs(p[0] - q[0]) < d && Math.abs(p[1] - q[1]) < d, wiped = edits.filter((e) => e.type === 'erase' && e.path).map((e) => ({ pts: near(e.path), d: Math.max(10 * px, e.width) }));
  const left2 = (l) => l.edge || !wiped.length || l.path.filter((p) => wiped.some((w) => w.pts.some((q) => near2(p, q, w.d)))).length < l.path.length * 0.5;
  const own = edits.filter((e) => e.type === 'add' && e.path).map((e) => ({ kind: e.kind, name: '', path: near(e.path), edit: e.id, length: lineLength(e.path) }));
  const inside = (l) => l.path.every(([x, y]) => x >= x0 && y >= y0 && x <= x0 + frame.w && y <= y0 + frame.h);
  const lines = [...own.filter(inside), ...osmLines(feats, view, frame), ...edges(grid, whole, W, H).map((e) => ({ ...e, path: e.path.map(([cx, cy]) => [x0 + cx * sx, y0 + cy * sy]), length: e.cells * sx }))];
  if (wiped.length) for (const l of lines) if (!l.edit && !l.edge) l.path = even(l.path, l.length, 5 * px);
  const paths = choose(lines.filter((l) => l.edit || left2(l)), view, frame, (l) => lineStands(l.path, color, px, l.edge, l.kind === 'road'));
  const landAt = (x, y) => KINDS[grid[Math.floor((y - y0) / sy) * W + Math.floor((x - x0) / sx)]] || '';
  return { shapes, paths, land: landAt, color };
}

// (x, y) -> the loaded tile there (or a coarser one) and the place in it; missing tiles are asked for
function reader(layer, z) {
  const N = 2 ** z, asked = new Set();
  return (x, y) => {
    const wx = ((x % 1) + 1) % 1;
    for (let k = 0; k <= 6 && z - k >= layer.minZoom; k++) {
      const M = N / 2 ** k, tx = Math.floor(wx * M), ty = Math.floor(y * M), key = `${z - k}/${tx}/${ty}`, e = layer.cache.get(key);
      if (e && e.state === 'ready') return { e, u: wx * M - tx, v: y * M - ty };
      if (k === 0 && !e && !asked.has(key)) { asked.add(key); layer.ensure(z, tx, ty); }
    }
    return null;
  };
}

// each cell becomes the most common kind around it: no speckles, smoother edges
function clean(g, W, H) {
  const out = g.slice(), n = new Uint8Array(7);
  for (let r = 1; r < H - 1; r++) {
    for (let c = 1; c < W - 1; c++) {
      n.fill(0);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) n[g[(r + dy) * W + c + dx]]++;
      let best = g[r * W + c];
      for (let k = 0; k < 7; k++) if (n[k] > n[best]) best = k;
      out[r * W + c] = best;
    }
  }
  return out;
}

// the outline of patch id as smooth closed loops, in cells
function outline(seen, id, W, H, l, r, t, b) {
  const next = new Map(), is = (c, y) => c >= 0 && y >= 0 && c < W && y < H && seen[y * W + c] === id;
  const add = (ax, ay, bx, by) => { const k = ay * (W + 1) + ax; if (!next.has(k)) next.set(k, []); next.get(k).push([bx, by]); };
  for (let y = t; y <= b; y++) {
    for (let c = l; c <= r; c++) {
      if (!is(c, y)) continue;
      if (!is(c, y - 1)) add(c, y, c + 1, y);
      if (!is(c + 1, y)) add(c + 1, y, c + 1, y + 1);
      if (!is(c, y + 1)) add(c + 1, y + 1, c, y + 1);
      if (!is(c - 1, y)) add(c, y + 1, c, y);
    }
  }
  const loops = [];
  for (const [k, ends] of next) {
    while (ends.length) {
      const loop = [[k % (W + 1), Math.floor(k / (W + 1))]];
      for (let p = ends.pop(); p; p = next.get(p[1] * (W + 1) + p[0])?.pop()) loop.push(p);
      if (loop.length < 9) continue;
      let s = loop.slice(1).map((p, i) => [(p[0] + loop[i][0]) / 2, (p[1] + loop[i][1]) / 2]);
      s = s.flatMap((p, i) => { const q = s[(i + 1) % s.length]; return [[p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25], [p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75]]; });
      loops.push(s);
    }
  }
  return loops;
}

// the decoded OpenStreetMap tiles in the frame: [features, zoom, x, y]
function osmTiles(osm, view, frame) {
  const z = Math.max(0, Math.min(osm.dataZoom, Math.round(view.zoom + (osm.bias || 0)))), N = 2 ** z, out = [];
  for (let ty = Math.max(0, Math.floor((frame.cy - frame.h / 2) * N)); ty < Math.min(N, (frame.cy + frame.h / 2) * N); ty++) {
    for (let tx = Math.floor((frame.cx - frame.w / 2) * N); tx < (frame.cx + frame.w / 2) * N; tx++) {
      const wx = ((tx % N) + N) % N, f = osm.ready.get(`${z}/${wx}/${ty}`);
      if (f) out.push([f, N, tx, ty]); else osm.tileData(z, wx, ty).catch(() => {});
    }
  }
  return out;
}

// areas from OpenStreetMap that are something on the ground, whole in their tile and in the view
const GROUND = { water: () => true, landcover: () => true, aeroway: () => true, building: () => true,
  landuse: (c) => ['pitch', 'stadium', 'track', 'quarry', 'industrial', 'commercial', 'retail', 'cemetery', 'theme_park', 'zoo'].includes(c) };
const MADE = ['pitch', 'stadium', 'track'];
function areas(tiles, view, frame, x0, y0) {
  const out = [], total = frame.w * frame.h;
  for (const [feats, N, tx, ty] of tiles) {
    for (const f of feats) {
      if (f.type !== 3 || !GROUND[f.layer]?.(f.props.class) || (f.layer === 'building' && view.zoom < 14)) continue;
      const [a, b, c, d] = f.box;
      if (a <= 0 || b <= 0 || c >= 1 || d >= 1) continue;                 // cut by its tile
      const left = ((tx + a) / N - x0) / frame.w, right = ((tx + c) / N - x0) / frame.w, top = ((ty + b) / N - y0) / frame.h, bottom = ((ty + d) / N - y0) / frame.h;
      if (left < 0.005 || top < 0.005 || right > 0.995 || bottom > 0.995 || (right - left) * (bottom - top) * total * view.scale ** 2 < 500) continue;
      let area = 0, around = 0;
      for (const ring of f.parts) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { area += (ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]) / 2; around += Math.hypot(ring[i][0] - ring[j][0], ring[i][1] - ring[j][1]); }
      area = Math.abs(area);
      const share = area / N / N / total, compact = 4 * Math.PI * area / (around * around || 1);
      if (share * total * view.scale ** 2 < 450 || share > MAX_SHARE || compact < 0.06) continue;
      const kind = f.layer === 'aeroway' || f.layer === 'building' || MADE.includes(f.props.class) ? 'place' : KINDS[KIND[f.key]] || 'town';
      out.push({ kind, share, compact, exact: true, x: (left + right) / 2, y: (top + bottom) / 2, left, right, top, bottom, loops: f.parts.map((ring) => even(ring.map(([u, v]) => [(tx + u) / N, (ty + v) / N]), 0, 6 / view.scale)) });
    }
  }
  return out.sort((a, b) => b.share - a.share).slice(0, 250);
}

// the built-up land around each city's point, on a grid of 3 pixels, closed up a little: its shape from above
function cities(tiles, view, frame, readLand, code) {
  const C = 3 / view.scale, R = 42, D = 2 * R + 1, all = [], out = [];
  for (const [feats, N, tx, ty] of tiles) {
    for (const f of feats) {
      if (f.type !== 1 || f.layer !== 'place' || !(f.props.class === 'city' || (f.props.class === 'town' && view.zoom > 7))) continue;
      const [u, v] = f.parts[0][0];
      if (u >= 0 && v >= 0 && u < 1 && v < 1) all.push({ x: (tx + u) / N, y: (ty + v) / N, rank: f.props.rank || 20, name: f.props['name:en'] || f.props.name });
    }
  }
  for (const p of all.sort((a, b) => a.rank - b.rank).slice(0, 45)) {
    if (Math.abs(p.x - frame.cx) > frame.w / 2 || Math.abs(p.y - frame.cy) > frame.h / 2) continue;
    const built = new Uint8Array(D * D);
    for (let j = 0; j < D; j++) {
      for (let i = 0; i < D; i++) {
        const y = p.y + (j - R) * C, a = y >= 0 && y < 1 ? readLand(p.x + (i - R) * C, y) : null;
        if (a && code.get(a.e.cls[Math.min(a.e.h - 1, Math.floor(a.v * a.e.h)) * a.e.w + Math.min(a.e.w - 1, Math.floor(a.u * a.e.w))]) === 4) built[j * D + i] = 1;
      }
    }
    for (const need of [4, 7, 9]) {                        // if it runs on into its neighbours, only its dense part
    const dense = new Uint8Array(D * D), seen = new Int32Array(D * D);
    for (let j = 1; j < D - 1; j++) for (let i = 1; i < D - 1; i++) { let n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) n += built[(j + b) * D + i + a]; dense[j * D + i] = n >= need ? 1 : 0; }
    let s = -1, near = 5;
    for (let k = 0; k < D * D; k++) { const d = Math.hypot(k % D - R, Math.floor(k / D) - R); if (dense[k] && d < near) { near = d; s = k; } }
    if (s < 0) break;
    const cells = [s];
    let edge = false;
    seen[s] = 1;
    for (let q = 0; q < cells.length; q++) { const k = cells[q], i = k % D, j = (k - i) / D; if (i < 2 || j < 2 || i > D - 3 || j > D - 3) { edge = true; break; } for (const n of [k + 1, k - 1, k + D, k - D]) if (dense[n] && !seen[n]) { seen[n] = 1; cells.push(n); } }
    if (edge) continue;
    if (cells.length < 9) break;
    const loops = outline(seen, 1, D, D, 0, D - 1, 0, D - 1).sort((a, b) => b.length - a.length).map((l) => l.map(([i, j]) => [p.x + (i - R - 0.5) * C, p.y + (j - R - 0.5) * C]));
    if (loops.length) out.push({ name: p.name, loops });
    break;
    }
  }
  return out;
}

// runways, and bridges with water on both sides, as thin shapes
function strips(tiles, view, frame, wet) {
  const out = [], px = 1 / view.scale;
  for (const [feats, N, tx, ty] of tiles) {
    for (const f of feats) {
      const runway = f.layer === 'aeroway' && f.props.class === 'runway', bridge = f.layer === 'transportation' && f.props.brunnel === 'bridge' && f.w >= 2.4;
      if (f.type !== 2 || (!runway && !bridge)) continue;
      for (const part of f.parts) {
        const a = [(tx + part[0][0]) / N, (ty + part[0][1]) / N], b = [(tx + part.at(-1)[0]) / N, (ty + part.at(-1)[1]) / N], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
        if (d < 32 * px) continue;
        const nx = -dy / d * px, ny = dx / d * px, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, half = runway ? Math.max(2.5, 28 / view.metresPerPixel()) : 3;
        if (bridge && !(wet(mx + nx * 16, my + ny * 16) && wet(mx - nx * 16, my - ny * 16))) continue;
        out.push(even([[a[0] + nx * half, a[1] + ny * half], [b[0] + nx * half, b[1] + ny * half], [b[0] - nx * half, b[1] - ny * half], [a[0] - nx * half, a[1] - ny * half], [a[0] + nx * half, a[1] + ny * half]], 0, 5 * px));
      }
    }
  }
  return out.slice(0, 60);
}

// coasts, and the edges of snow, forest (against open land) and desert (against green), that cross the view (not those around a whole lake or island), smoothed, in cells
function edges(grid, whole, W, H) {
  const out = [];
  for (const [values, others, kind] of [[[1], [2, 3, 4, 5, 6], 'flow'], [[6], [2, 3, 5], 'edge'], [[5], [2, 3], 'edge'], [[2], [3, 4], 'edge']]) {
    const next = new Map(), into = new Set(), V = W + 1;
    const add = (ax, ay, bx, by) => { const k = ay * V + ax; if (!next.has(k)) next.set(k, []); next.get(k).push(by * V + bx); into.add(by * V + bx); };
    const is = (k) => values.includes(grid[k]);
    for (let y = 1; y < H - 1; y++) {
      for (let c = 1; c < W - 1; c++) {
        const k = y * W + c;
        if (!is(k) || whole[k]) continue;
        const open = (n) => others.includes(grid[n]) && !whole[n];
        if (open(k - W)) add(c, y, c + 1, y);
        if (open(k + 1)) add(c + 1, y, c + 1, y + 1);
        if (open(k + W)) add(c + 1, y + 1, c, y + 1);
        if (open(k - 1)) add(c, y + 1, c, y);
      }
    }
    for (const k of [...[...next.keys()].filter((x) => !into.has(x)), ...next.keys()]) {
      while (next.get(k)?.length) {
        const line = [k];
        for (let p = next.get(k).pop(); p !== undefined; p = next.get(p)?.pop()) line.push(p);
        if (line.length < 30) continue;
        const pts = line.map((p) => [p % V, Math.floor(p / V)]), R = 4;
        const path = pts.map((_, i) => { const r = Math.min(R, i, pts.length - 1 - i); let x = 0, y = 0; for (let j = i - r; j <= i + r; j++) { x += pts[j][0]; y += pts[j][1]; } return [x / (2 * r + 1), y / (2 * r + 1)]; });
        let cells = 0;
        for (let i = 1; i < path.length; i++) cells += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
        const [a, b] = [path[0], path.at(-1)];
        if (cells > 2.6 * Math.max(12, Math.hypot(a[0] - b[0], a[1] - b[1])) && cells > (kind === 'flow' ? 2.2 : 1) * W / 3) continue;   // a tangle, not a line
        out.push({ kind, name: '', edge: true, path, cells });
      }
    }
  }
  return out;
}
