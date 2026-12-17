// Looks at the satellite image at full resolution, off the page's main thread, for things no map data has:
//   circles   fields watered by a turning arm, craters, round lakes: every edge pixel votes for the centres it
//             could belong to, at each radius (a Hough transform); a centre with enough votes is a circle
//   patches   areas of one even colour with a clean outline: a field, a salt pan, a clearing, a big roof
// in: { id, z, x, y, nx, ny, urls } (a block of tiles); out: { id, circles, patches }, in pixels of the block

const tiles = new Map();
async function load(url) {
  if (!tiles.has(url)) {
    tiles.set(url, fetch(url).then((r) => r.blob()).then(createImageBitmap).catch(() => { tiles.delete(url); return null; }));
    if (tiles.size > 120) tiles.delete(tiles.keys().next().value);
  }
  return tiles.get(url);
}

self.onmessage = async ({ data: { id, nx, ny, urls } }) => {
  try {
    const W = nx * 256, H = ny * 256, c = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
    (await Promise.all(urls.map(load))).forEach((b, i) => { if (b) c.drawImage(b, (i % nx) * 256, Math.floor(i / nx) * 256, 256, 256); });
    const t0 = performance.now(), im = planes(c.getImageData(0, 0, W, H).data, W, H), circles = allCircles(im, W, H), patches = findPatches(im, W, H, circles);
    self.postMessage({ id, circles, patches, ms: performance.now() - t0 });
  } catch (err) { self.postMessage({ id, circles: [], patches: [], error: String(err) }); }
};

// light, red-green, yellow-blue; a little smoothed
function planes(d, W, H) {
  const raw = [0, 1, 2].map(() => new Float32Array(W * H));
  for (let i = 0, j = 0; i < W * H; i++, j += 4) { const r = d[j], g = d[j + 1], b = d[j + 2]; raw[0][i] = 0.3 * r + 0.59 * g + 0.11 * b; raw[1][i] = r - g; raw[2][i] = (r + g) / 2 - b; }
  return raw.map((a) => {
    const t = new Float32Array(W * H), o = new Float32Array(W * H);
    for (let i = 1; i < W * H - 1; i++) t[i] = (a[i - 1] + 2 * a[i] + a[i + 1]) / 4;
    for (let i = W; i < W * H - W; i++) o[i] = (t[i - W] + 2 * t[i] + t[i + W]) / 4;
    return o;
  });
}
const far = (im, i, j) => Math.hypot(im[0][i] - im[0][j], im[1][i] - im[1][j], im[2][i] - im[2][j]);

// small and middling ones at full size, big ones in the image at a quarter
function allCircles(im, W, H) {
  const S = 4, w = Math.floor(W / S), h = Math.floor(H / S);
  const small = im.map((p) => { const o = new Float32Array(w * h); for (let y = 0; y < h * S; y++) for (let x = 0; x < w * S; x++) o[Math.floor(y / S) * w + Math.floor(x / S)] += p[y * W + x] / S / S; return o; });
  const big = findCircles(small, w, h, 15, 56).map((c) => ({ ...c, x: c.x * S, y: c.y * S, r: c.r * S }));
  return [...big, ...findCircles(im, W, H, 5, 62)];
}

function findCircles(im, W, H, from, to) {
  // the strongest change of colour at each pixel, and its direction
  const mag = new Float32Array(W * H), gx = new Float32Array(W * H), gy = new Float32Array(W * H);
  for (let y = 2; y < H - 2; y++) {
    for (let i = y * W + 2; i < y * W + W - 2; i++) {
      for (const a of im) { const dx = a[i + 1] - a[i - 1], dy = a[i + W] - a[i - W], m = dx * dx + dy * dy; if (m > mag[i]) { mag[i] = m; gx[i] = dx; gy[i] = dy; } }
      mag[i] = Math.sqrt(mag[i]);
    }
  }
  const ex = [], ey = [], ux = [], uy = [];
  for (let y = 3; y < H - 3; y++) {
    for (let x = 3; x < W - 3; x++) {
      const i = y * W + x, m = mag[i];
      if (m < 9) continue;
      const u = gx[i] / m, v = gy[i] / m, s = Math.round(u) + Math.round(v) * W;
      if (m >= mag[i + s] && m > mag[i - s]) { ex.push(x); ey.push(y); ux.push(u); uy.push(v); }
    }
  }
  const w = W >> 1, h = H >> 1, votes = new Uint16Array(w * h), found = [];
  for (let r = from; r <= to; r *= 1.07) {
    votes.fill(0);
    for (let k = 0; k < ex.length; k++) {
      for (const s of [r, -r]) { const x = (ex[k] + ux[k] * s) >> 1, y = (ey[k] + uy[k] * s) >> 1; if (x >= 0 && y >= 0 && x < w && y < h) votes[y * w + x]++; }
    }
    const round = 2 * Math.PI * r, enough = round * (r < 8 ? 0.8 : r < 12 ? 0.66 : r < 20 ? 0.52 : 0.42);   // a small one must be nearly perfect
    for (let y = 0; y < h - 1; y++) {
      for (let x = 0; x < w - 1; x++) {
        const i = y * w + x, n = votes[i] + votes[i + 1] + votes[i + w] + votes[i + w + 1];
        if (n > enough) found.push({ x: 2 * x + 2, y: 2 * y + 2, r, n: n / round });
      }
    }
  }
  const out = [];
  for (const c of found.sort((a, b) => b.n * Math.sqrt(b.r) - a.n * Math.sqrt(a.r)).slice(0, 4000)) {
    if (out.length >= 160) break;
    if (out.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < (o.r + c.r) * 0.8)) continue;
    const at = (a, k) => { const x = Math.round(c.x + Math.cos(a) * c.r * k), y = Math.round(c.y + Math.sin(a) * c.r * k); return x < 2 || y < 2 || x > W - 3 || y > H - 3 ? -1 : y * W + x; };
    // even inside, different outside (neighbouring circles touch, so not all the way round)
    const mid = [0, 0, 0], ins = [], outs = [];
    for (let k = 0; k < 36; k++) { const a = k * Math.PI / 18, i = at(a, 0.8), i2 = at(a, 0.45), o = at(a, 1 + Math.max(0.13, 2 / c.r)); if (i < 0 || o < 0) { ins.length = 0; break; } ins.push(i, i2); outs.push(o); }
    if (!ins.length) continue;
    for (const i of ins) for (let j = 0; j < 3; j++) mid[j] += im[j][i] / ins.length;
    const off = (i) => Math.hypot(im[0][i] - mid[0], im[1][i] - mid[1], im[2][i] - mid[2]);
    const rough = ins.reduce((s, i) => s + off(i), 0) / ins.length, diff = outs.map(off).sort((a, b) => a - b), contrast = diff[25];
    if (contrast < (c.r < 12 ? 24 : 15) || contrast < rough * (c.r < 12 ? 2.5 : 1.7) || diff.filter((d) => d > Math.max(10, rough)).length < (c.r < 12 ? 20 : 17)) continue;
    out.push({ x: c.x, y: c.y, r: c.r, contrast, stands: Math.min(1, contrast / 45) * Math.min(1, c.n * 1.3) });
  }
  return out;
}

function findPatches(im, W, H, circles) {
  const w = W >> 1, h = H >> 1, N = w * h, a = im.map((p) => { const o = new Float32Array(N); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = 2 * y * W + 2 * x; o[y * w + x] = (p[i] + p[i + 1] + p[i + W] + p[i + W + 1]) / 4; } return o; });
  const seen = new Int32Array(N), out = [], stack = new Int32Array(N);
  for (const c of circles) for (let y = Math.max(0, (c.y - c.r) >> 1); y < Math.min(h, (c.y + c.r) / 2); y++) for (let x = Math.max(0, (c.x - c.r) >> 1); x < Math.min(w, (c.x + c.r) / 2); x++) if (Math.hypot(2 * x - c.x, 2 * y - c.y) < c.r) seen[y * w + x] = -1;
  let id = 0;
  for (let s = w + 1; s < N - w - 1; s++) {
    if (seen[s] || far(a, s, s + 1) > 6 || far(a, s, s + w) > 6) continue;
    // grow from an even spot, as long as the colour stays close to the average so far
    seen[s] = ++id;
    let n = 0, top = 0, l = w, r = 0, t = h, b = 0, edge = false;
    const m = a.map((p) => p[s]), cells = [];
    stack[top++] = s;
    while (top) {
      const k = stack[--top], x = k % w, y = (k - x) / w;
      n++;
      cells.push(k);
      for (let j = 0; j < 3; j++) m[j] += (a[j][k] - m[j]) / Math.min(n, 400);
      if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) { edge = true; continue; }
      for (const q of [k + 1, k - 1, k + w, k - w]) if (!seen[q] && Math.hypot(a[0][q] - m[0], a[1][q] - m[1], a[2][q] - m[2]) < 11) { seen[q] = id; stack[top++] = q; }
    }
    if (edge || n < 70 || n > N * 0.1 || r - l < 6 || b - t < 6) continue;
    // a clean outline: it fills the smallest box around it, at some angle
    let fill = 0;
    for (let k = 0; k < 9; k++) {
      const cs = Math.cos(k * Math.PI / 18), sn = Math.sin(k * Math.PI / 18);
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (let q = 0; q < cells.length; q += 2) { const x = cells[q] % w, y = (cells[q] - x) / w, u = x * cs + y * sn, v = y * cs - x * sn; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
      fill = Math.max(fill, n / ((u1 - u0 + 1) * (v1 - v0 + 1)));
    }
    if (fill < 0.68) continue;
    // and different from what is around it, nearly all the way round
    let around = 0, clear = 0, sum = 0;
    for (const k of cells) {
      const x = k % w, y = (k - x) / w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (seen[k + dx + dy * w] === id) continue;
        const X = x + 3 * dx, Y = y + 3 * dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h || seen[Y * w + X] === id) continue;
        const q = Y * w + X, d = Math.hypot(a[0][q] - m[0], a[1][q] - m[1], a[2][q] - m[2]);
        around++; sum += d;
        if (d > 13) clear++;
      }
    }
    const contrast = sum / (around || 1);
    if (contrast < 17 || clear < around * 0.7) continue;
    out.push({ loop: hull(cells, seen, id, w, l, r, t, b).map(([x, y]) => [x * 2, y * 2]), n: n * 4, fill, contrast, stands: Math.min(1, contrast / 50) * fill });
  }
  return out.sort((p, q) => q.stands * Math.sqrt(q.n) - p.stands * Math.sqrt(p.n)).slice(0, 80);
}

// the outside edge of patch id: as seen from its middle row by row (these patches are nearly convex)
function hull(cells, seen, id, w, l, r, t, b) {
  const left = [], right = [];
  for (let y = t; y <= b; y++) {
    let x0 = -1, x1 = -1;
    for (let x = l; x <= r; x++) if (seen[y * w + x] === id) { if (x0 < 0) x0 = x; x1 = x; }
    if (x0 >= 0) { left.unshift([x0, y + 0.5]); right.push([x1 + 1, y + 0.5]); }
  }
  return [...right, ...left];
}
