// A land-cover layer from raster tiles whose pixels are class numbers (e.g. 80 = water).
// Each tile keeps its class numbers for hovering, and is coloured with the shared palette:
// filled, or only the edges between classes ("outline"). Hidden classes are left clear.

import { TileLayer, fetchBitmap, readPixels } from './tiles.js';
import { PALETTE, rgb } from './palette.js';

export class ClassTiles extends TileLayer {
  constructor(p, opts) {
    super(p, { smooth: false, style: 'fill', bias: -1, ...opts });   // 10 m data: one zoom coarser looks the same
    this.byValue = new Map(this.classes.map((c) => [c.value, c]));
    this.hidden = new Set();   // class keys turned off
  }

  async fetch(z, x, y, signal) {
    let bmp;
    try {
      bmp = await fetchBitmap(await this.url(z, x, y), signal);
    } catch (err) {
      // 410: the source's access has expired (Planetary Computer); renew it and try once more
      if (err.status !== 410 || !this.renew) throw err;
      await this.renew();
      bmp = await fetchBitmap(await this.url(z, x, y), signal);
    }
    const w = bmp.width, h = bmp.height;
    const px = readPixels(bmp);          // on a CPU canvas: no GPU read-back
    bmp.close();
    const n = w * h, cls = new Uint8Array(n);
    let any = false;
    for (let i = 0; i < n; i++) {
      // the class number is in the red channel; clear pixels have no data
      const v = px[i * 4 + 3] ? px[i * 4] : 0;
      if (this.byValue.has(v)) { cls[i] = v; any = true; }
    }
    if (!any) return null;
    const img = this.p.createImage(w, h);
    const e = { img, cls, w, h, rgba: new Uint8ClampedArray(n * 4) };
    this.restyle(e);
    return e;
  }

  // colour the tile from its class numbers, straight into the picture (nothing read back)
  restyle(e) {
    const { img, cls, w, h, rgba: px } = e;
    const lut = new Array(256).fill(null);
    for (const c of this.classes) if (!this.hidden.has(c.key)) lut[c.value] = rgb(PALETTE[c.key]);
    const outline = this.style === 'outline';
    for (let i = 0, y = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        const v = cls[i], col = lut[v];
        let a = col ? 255 : 0;
        if (col && outline) {
          const edge = (x > 0 && cls[i - 1] !== v) || (x < w - 1 && cls[i + 1] !== v)
                    || (y > 0 && cls[i - w] !== v) || (y < h - 1 && cls[i + w] !== v);
          a = edge ? 255 : 0;
        }
        const j = i * 4;
        if (col) { px[j] = col[0]; px[j + 1] = col[1]; px[j + 2] = col[2]; }
        px[j + 3] = a;
      }
    }
    img.drawingContext.putImageData(new ImageData(px, w, h), 0, 0);
  }

  pickEntry(e, u, v) {
    const w = e.w, h = e.h;
    const i = Math.min(h - 1, Math.floor(v * h)) * w + Math.min(w - 1, Math.floor(u * w));
    const c = this.byValue.get(e.cls[i]);
    return c && !this.hidden.has(c.key) ? { key: c.key, name: c.name } : null;
  }
}
