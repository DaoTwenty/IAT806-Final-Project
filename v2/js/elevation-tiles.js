// Elevation (and ocean depth) for the whole world, from the open AWS Terrain Tiles (Terrarium
// encoding: metres = R × 256 + G + B / 256 − 32768). Each tile keeps a 128 × 128 grid of heights
// for the sampler and the inspector, and can be shown as a colour tint ("Fill") or as contour
// lines every so many metres ("Outline").

import { TileLayer, fetchBitmap, readPixels } from './tiles.js';

const RES = 128;
// tint: depth blues → lowland greens → browns → white peaks (metres)
const STOPS = [[-6000, [8, 24, 64]], [-200, [40, 90, 150]], [0, [70, 130, 90]], [500, [140, 160, 90]],
  [1500, [170, 130, 80]], [3000, [200, 190, 180]], [5000, [255, 255, 255]]];

function tint(m) {
  if (m <= STOPS[0][0]) return STOPS[0][1];
  for (let i = 1; i < STOPS.length; i++) {
    const [b, cb] = STOPS[i];
    if (m <= b) {
      const [a, ca] = STOPS[i - 1], k = (m - a) / (b - a);
      return [0, 1, 2].map((j) => ca[j] + (cb[j] - ca[j]) * k);
    }
  }
  return STOPS[STOPS.length - 1][1];
}

export class ElevationTiles extends TileLayer {
  constructor(p, opts) {
    super(p, { maxZoom: 13, bias: -1, smooth: true, style: 'fill', ...opts });
    this.hidden = new Set();
    this.classes = [];
  }

  async fetch(z, x, y, signal) {
    const bmp = await fetchBitmap(this.url(z, x, y), signal);
    const px = readPixels(bmp, RES, RES);
    bmp.close();
    const elev = new Float32Array(RES * RES);
    for (let i = 0; i < elev.length; i++) elev[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
    const img = this.p.createImage(RES, RES);
    const e = { img, elev, w: RES, h: RES, rgba: new Uint8ClampedArray(RES * RES * 4), z };
    this.restyle(e);
    return e;
  }

  restyle(e) {
    const { elev, rgba } = e;
    if (this.style === 'outline') {
      // contour lines: 50 m apart when zoomed in, up to 500 m zoomed out
      const step = e.z >= 11 ? 50 : e.z >= 8 ? 100 : e.z >= 6 ? 250 : 500;
      for (let i = 0, y = 0; y < RES; y++) {
        for (let x = 0; x < RES; x++, i++) {
          const b = Math.floor(elev[i] / step);
          const edge = (x < RES - 1 && Math.floor(elev[i + 1] / step) !== b) || (y < RES - 1 && Math.floor(elev[i + RES] / step) !== b);
          const j = i * 4, major = edge && b % 5 === 0;
          rgba[j] = rgba[j + 1] = rgba[j + 2] = elev[i] < 0 ? 140 : 235;
          rgba[j + 3] = edge ? (major ? 255 : 150) : 0;
        }
      }
    } else {
      for (let i = 0; i < elev.length; i++) {
        const [r, g, b] = tint(elev[i]), j = i * 4;
        rgba[j] = r; rgba[j + 1] = g; rgba[j + 2] = b; rgba[j + 3] = 255;
      }
    }
    e.img.drawingContext.putImageData(new ImageData(rgba, RES, RES), 0, 0);
  }

  pickEntry(e, u, v) {
    const m = elev(e, u, v);
    return { key: m < 0 ? 'water' : 'elev', name: m < 0 ? `${Math.round(-m)} m deep` : `${Math.round(m)} m` };
  }
}

// the height (metres) at (u, v) in a tile, 0-1
export function elev(e, u, v) {
  return e.elev[Math.min(RES - 1, Math.floor(v * RES)) * RES + Math.min(RES - 1, Math.floor(u * RES))];
}
