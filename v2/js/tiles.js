// A layer of map tiles: works out which tiles are on screen, loads them a few at a time
// (closest to the centre first), keeps recent ones, and draws a zoomed-in piece of a
// parent tile while a tile is still loading.
//
// A subclass provides:
//   fetch(z, x, y)          -> Promise of { img, ... } (img: p5.Image or p5.Graphics), or null if empty
//   restyle(entry)          redraw entry.img after a style change (optional)
//   pickEntry(entry, u, v, tol)  what is at (u, v) inside the tile, 0-1; tol = a few screen
//                           pixels in tile units, for points and lines (optional)
//   dispose(entry)          free an entry's memory (optional)

// bumped whenever any tile finishes loading, so the page knows to redraw and read again
export const DATA = { version: 0 };

export class TileLayer {
  constructor(p, opts) {
    this.p = p;
    Object.assign(this, {
      minZoom: 0,       // lowest zoom level this source has
      maxZoom: 14,      // highest zoom level to load; closer than that, tiles are scaled up
      concurrency: 6,   // tiles loading at once
      maxCache: 300,
      opacity: 1,
      on: true,
      smooth: true,     // false: scale up with sharp pixels (for class maps)
      bias: 0,          // -1: load one zoom level coarser than shown (fewer downloads)
      budgetMs: 6,      // time per frame for redrawing tiles after a style change or a load
      deferStyle: false,// true: a new tile's picture is drawn in draw(), within the budget
    }, opts);
    this.cache = new Map();
    this.inflight = 0;
    this.version = 0;   // bumped when the style changes, so tiles are redrawn
    this.frame = 0;
    this.loading = 0;
  }

  level(zoom) { return Math.max(this.minZoom, Math.min(this.maxZoom, Math.round(zoom + this.bias))); }

  // tiles covering the screen (and a margin, in pixels) at this layer's level, with where to draw them
  visible(view, margin = 0) {
    const { width: w, height: h } = this.p;
    const z = this.level(view.zoom), n = 2 ** z, size = view.scale / n;
    const [wx0, wy0] = view.toWorld(-margin, -margin, w, h);
    const [wx1, wy1] = view.toWorld(w + margin, h + margin, w, h);
    const tiles = [];
    for (let y = Math.max(0, Math.floor(wy0 * n)); y <= Math.min(n - 1, Math.floor(wy1 * n)); y++) {
      for (let x = Math.floor(wx0 * n); x <= Math.floor(wx1 * n); x++) {
        const xw = ((x % n) + n) % n;
        const [sx, sy] = view.toScreen(x / n, y / n, w, h);
        const dist = Math.hypot(sx + size / 2 - w / 2, sy + size / 2 - h / 2);
        tiles.push({ z, x: xw, y, key: `${z}/${xw}/${y}`, sx, sy, size, dist });
      }
    }
    return tiles;
  }

  draw(view) {
    const p = this.p;
    this.frame++;
    if (view.zoom < this.minZoom - 0.5) { this.loading = 0; return; }
    const tiles = this.visible(view);
    const want = [];
    this.pending = false;   // set again if some tiles still wait to be restyled
    const t0 = performance.now();
    let restyled = 0;

    p.push();
    p.drawingContext.globalAlpha = this.opacity;
    if (this.smooth) p.smooth(); else p.noSmooth();
    for (const t of tiles) {
      const e = this.cache.get(t.key);
      if (e) e.used = this.frame;
      if (e && e.state === 'ready') {
        // redraw its picture after a style change (or for the first time), while time allows
        if (e.version !== this.version && this.restyle) {
          if (restyled === 0 || performance.now() - t0 < this.budgetMs) {
            this.restyle(e);
            e.version = this.version;
            restyled++;
          } else this.pending = true;
        }
        if (e.version !== -1) { this.blit(e.img, t, 0, 0, 1); continue; }
      }
      if (e && e.state === 'empty') continue;
      if (!e || e.state === 'error') want.push(t);
      const a = this.ancestor(t);
      if (a) this.blit(a.e.img, t, a.u, a.v, a.s);
    }
    p.pop();

    this.loading = want.length + this.inflight;
    this.pump(want);
    this.cancelStale();
    // nothing left to load on screen: get the tiles just around it, so panning finds them ready
    if (!want.length && this.inflight < this.concurrency / 2 && this.frame % 10 === 0) {
      const ring = this.visible(view, 300).filter((t) => !this.cache.has(t.key));
      this.pump(ring.slice(0, 2));
    }
    this.evict();
  }

  // stop downloading tiles that left the screen a while ago (frees the connection for new ones)
  cancelStale() {
    for (const [key, e] of this.cache) {
      if (e.state === 'loading' && !e.keep && e.ctrl && e.used < this.frame - 40) {
        e.ctrl.abort();
        this.cache.delete(key);
      }
    }
  }

  // draw part (u, v, size s, all 0-1) of an image into tile t's place, on whole pixels
  blit(img, t, u, v, s) {
    const x0 = Math.round(t.sx), y0 = Math.round(t.sy);
    const x1 = Math.round(t.sx + t.size), y1 = Math.round(t.sy + t.size);
    const iw = img.width, ih = img.height;
    this.p.image(img, x0, y0, x1 - x0, y1 - y0, u * iw, v * ih, s * iw, s * ih);
  }

  // the closest loaded parent tile, and which part of it covers t
  ancestor(t) {
    for (let k = 1; k <= 8 && t.z - k >= this.minZoom; k++) {
      const px = t.x >> k, py = t.y >> k;
      const e = this.cache.get(`${t.z - k}/${px}/${py}`);
      if (e && e.state === 'ready' && e.version !== -1) {
        const s = 1 / 2 ** k;
        return { e, u: (t.x - (px << k)) * s, v: (t.y - (py << k)) * s, s };
      }
    }
    return null;
  }

  pump(want) {
    want.sort((a, b) => a.dist - b.dist);
    while (this.inflight < this.concurrency && want.length) {
      const t = want.shift();
      const e = this.cache.get(t.key);
      if (!e || e.state === 'error') this.start(t.z, t.x, t.y);
    }
  }

  // load one tile into the cache; the promise gives the entry, or null if empty or failed
  start(z, x, y, keep = false) {
    const key = `${z}/${x}/${y}`;
    const e = { state: 'loading', used: this.frame, keep, ctrl: new AbortController() };
    this.cache.set(key, e);
    this.inflight++;
    e.promise = this.fetch(z, x, y, e.ctrl.signal)
      .then((data) => {
        // a deferred tile has no picture yet (version -1): draw() makes it within its budget
        if (data) Object.assign(e, data, { state: 'ready', version: this.deferStyle ? -1 : this.version });
        else e.state = 'empty';
        e.ctrl = null;
        DATA.version++;
        return data ? e : null;
      })
      .catch(() => {
        e.state = 'error';
        e.ctrl = null;
        setTimeout(() => this.cache.get(key) === e && this.cache.delete(key), 15000);
        return null;
      })
      .finally(() => this.inflight--);
    return e.promise;
  }

  // a tile's entry, loading it if needed (used to read the data under a sweep)
  ensure(z, x, y) {
    const e = this.cache.get(`${z}/${x}/${y}`);
    if (e && e.state === 'ready') return Promise.resolve(e);
    if (e && e.state === 'empty') return Promise.resolve(null);
    if (e && e.promise && e.state === 'loading') { e.keep = true; return e.promise; }
    return this.start(z, x, y, true);
  }

  evict() {
    if (this.cache.size <= this.maxCache) return;
    const old = [...this.cache].filter(([, e]) => e.state !== 'loading' && e.used < this.frame)
      .sort((a, b) => a[1].used - b[1].used);
    for (const [key, e] of old.slice(0, this.cache.size - Math.floor(this.maxCache * 0.8))) {
      this.cache.delete(key);
      if (e.state === 'ready' && this.dispose) this.dispose(e);
    }
  }

  // what this layer has at world position (wx, wy): { item } or { loading: true } or null
  pick(view, wx, wy, px = 6) {
    if (!this.pickEntry || wy < 0 || wy >= 1) return null;
    if (view.zoom < this.minZoom - 0.5) return { zoomIn: true };
    const z0 = this.level(view.zoom);
    const x = ((wx % 1) + 1) % 1;
    for (let z = z0; z >= Math.max(this.minZoom, z0 - 8); z--) {
      const n = 2 ** z, tx = Math.floor(x * n), ty = Math.floor(wy * n);
      const e = this.cache.get(`${z}/${tx}/${ty}`);
      if (e && e.state === 'ready') return { item: this.pickEntry(e, x * n - tx, wy * n - ty, px * n / view.scale) };
      if (e && e.state === 'empty') return { item: null };
      // still loading: try the parent tile
    }
    return { loading: true };
  }

  // forget every tile (when the source itself changes)
  clear() {
    for (const e of this.cache.values()) if (e.state === 'ready' && this.dispose) this.dispose(e);
    this.cache.clear();
  }
}

// Load an image without the browser changing its colours (class maps store numbers in the pixels).
// Returns the decoded bitmap; the caller decides what to keep. Pixels are never read back from
// the drawn tiles (that stalls the GPU): readPixels() uses a small CPU-side canvas instead.
export async function fetchBitmap(url, signal) {
  const r = await fetch(url, { signal });
  if (!r.ok) throw Object.assign(new Error(`${r.status} ${url}`), { status: r.status });
  if (!(r.headers.get('content-type') || '').startsWith('image/')) throw new Error(`not an image: ${url}`);
  return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}

const scratch = { canvas: null, ctx: null };
export function readPixels(bmp, w = bmp.width, h = bmp.height) {
  if (!scratch.canvas || scratch.canvas.width !== w || scratch.canvas.height !== h) {
    scratch.canvas = new OffscreenCanvas(w, h);
    scratch.ctx = scratch.canvas.getContext('2d', { willReadFrequently: true });
  }
  scratch.ctx.clearRect(0, 0, w, h);
  scratch.ctx.drawImage(bmp, 0, 0, w, h);
  return scratch.ctx.getImageData(0, 0, w, h).data;
}

export function toP5Image(p, bmp) {
  const img = p.createImage(bmp.width, bmp.height);
  img.drawingContext.drawImage(bmp, 0, 0);
  return img;
}

export async function fetchImage(p, url, signal) {
  const bmp = await fetchBitmap(url, signal);
  const img = toP5Image(p, bmp);
  bmp.close();
  return img;
}

// A plain picture layer (the satellite imagery).
export class ImageTiles extends TileLayer {
  constructor(p, opts) {
    super(p, opts);
  }
  // the picture, plus a 128 × 128 colour sample (read on the CPU, once) for the sampler and inspector
  async fetch(z, x, y, signal) {
    const bmp = await fetchBitmap(this.url(z, x, y), signal);
    const img = toP5Image(this.p, bmp);
    const pix = readPixels(bmp, 128, 128);
    bmp.close();
    return { img, pix, pixW: 128, pixH: 128 };
  }

  // the pixel's colour (from the sample)
  pickEntry(e, u, v) {
    const i = (Math.min(e.pixH - 1, Math.floor(v * e.pixH)) * e.pixW + Math.min(e.pixW - 1, Math.floor(u * e.pixW))) * 4;
    return { rgb: [e.pix[i], e.pix[i + 1], e.pix[i + 2]] };
  }
}
