// Changes to the map made by changing its notes. An edit is a small picture with soft edges, laid over the satellite
// image at its place in the world, so it stays there at every zoom and between visits (IndexedDB).
//   add     something real, copied from elsewhere (transplant.js): { type, kind, loop } or a drawn line { type, kind, path }
//   erase   the land painted over what was there (erase.js): { type, loop } or { type, path, width }
// The map is then read as always: an edit is a candidate like any other, and must be visible in the changed image.

import { DATA } from './tiles.js';

export const edits = [];
const middle = (e) => (e.box[0] + e.box[2]) / 2;
const same = (x, e) => x - Math.round(x - middle(e));             // the world wraps left to right

// the edits over an image's colour at (x, y)
export function over(rgb, x, y) {
  if (!rgb || !edits.length) return rgb;
  let out = rgb;
  for (const e of edits) {
    const [x0, y0, x1, y1] = e.box, u = (same(x, e) - x0) / (x1 - x0), v = (y - y0) / (y1 - y0);
    if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
    const i = (Math.floor(v * e.pix.height) * e.pix.width + Math.floor(u * e.pix.width)) * 4, a = e.pix.data[i + 3] / 255;
    if (a) out = [0, 1, 2].map((k) => out[k] * (1 - a) + e.pix.data[i + k] * a);
  }
  return out;
}

// on the map, or any canvas showing the world box (bx0, by0) at `scale` pixels per world
export function drawEdits(ctx, bx0, by0, scale, w, h) {
  for (const e of edits) {
    const [x0, y0, x1, y1] = e.box, ew = (x1 - x0) * scale, eh = (y1 - y0) * scale;
    if (ew < 2 || eh < 1) continue;
    const mid = bx0 + w / scale / 2, sx = (x0 - Math.round(middle(e) - mid) - bx0) * scale, sy = (y0 - by0) * scale;
    if (sx < w && sy < h && sx + ew > 0 && sy + eh > 0) ctx.drawImage(e.canvas, sx, sy, ew, eh);
  }
}

// the image of a world box, w x h pixels, at full quality (loads the tiles it needs); null if it can't be had
export async function picture(imagery, [x0, y0, x1], w, h, withEdits = true) {
  const scale = w / (x1 - x0), z = Math.max(0, Math.min(imagery.maxZoom, Math.round(Math.log2(scale / 256)))), N = 2 ** z, jobs = [];
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  if ((w / scale * N + 2) * (h / scale * N + 2) > 80) return null;
  for (let ty = Math.max(0, Math.floor(y0 * N)); ty < Math.min(N, (y0 + h / scale) * N); ty++) {
    for (let tx = Math.floor(x0 * N); tx < x1 * N; tx++) {
      jobs.push(imagery.ensure(z, ((tx % N) + N) % N, ty).then((e) => {
        if (!e) return false;
        const a = Math.round((tx / N - x0) * scale), b = Math.round((ty / N - y0) * scale);
        ctx.drawImage(e.img.canvas, a, b, Math.round(((tx + 1) / N - x0) * scale) - a, Math.round(((ty + 1) / N - y0) * scale) - b);
        return true;
      }));
    }
  }
  if (!(await Promise.all(jobs)).every(Boolean)) return null;
  if (withEdits) drawEdits(ctx, x0, y0, scale, w, h);
  return ctx;
}

// ------------------------------------------------------------------ the list, kept in this browser
const open = new Promise((done) => {
  try {
    const r = indexedDB.open('cityscape', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('edits', { keyPath: 'id' });
    r.onsuccess = () => done(r.result);
    r.onerror = () => done(null);
  } catch { done(null); }
});
const store = async (what) => { const db = await open; if (db) what(db.transaction('edits', 'readwrite').objectStore('edits')); };

const ready = (e, canvas) => Object.assign(e, { canvas, pix: canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height) });

export function addEdit(meta, canvas, keep = true) {
  const e = ready({ id: Date.now() + Math.random(), ...meta }, canvas);
  edits.push(e);
  DATA.version++;
  if (keep) keepEdit(e);
  return e;
}
export function keepEdit(e) {
  const { canvas, pix, ...meta } = e;
  canvas.toBlob((blob) => store((s) => s.put({ ...meta, blob })));
}
export function removeEdit(id) {
  const i = edits.findIndex((e) => e.id === id);
  if (i < 0) return;
  edits.splice(i, 1);
  DATA.version++;
  store((s) => s.delete(id));
}
export function clearEdits() { edits.length = 0; DATA.version++; store((s) => s.clear()); }

store((s) => {
  s.getAll().onsuccess = async ({ target }) => {
    for (const { blob, ...meta } of target.result.sort((a, b) => a.id - b.id)) {
      const bmp = await createImageBitmap(blob), c = document.createElement('canvas');
      c.width = bmp.width; c.height = bmp.height;
      c.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0);
      edits.push(ready(meta, c));
    }
    DATA.version++;
  };
});
