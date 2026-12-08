// Deleting a note takes its thing off the map: the hole is filled with what is around it (erase-worker.js). Something
// added before is simply taken away again. A road or a river is erased a stretch at a time. A coast can't be.

import { picture, addEdit, removeEdit } from './edits.js';
import { mask } from './transplant.js';

let worker = null, count = 0, progress = () => {};
const waiting = new Map();
function stop(why) {
  worker?.terminate();
  worker = null;
  clearTimeout(timer);
  for (const w of waiting.values()) w.reject(new Error(why));
  waiting.clear();
}
// give up after a minute without any news, instead of waiting forever
let timer = 0;
function alive() { clearTimeout(timer); timer = setTimeout(() => { if (waiting.size) stop('the eraser did not answer, try again'); }, 60000); }

function fill(image, hole) {
  if (!worker) {
    worker = new Worker(new URL('./erase-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { alive(); if (data.say !== undefined) { progress(data.say); return; } const w = waiting.get(data.id); waiting.delete(data.id); if (data.error) w.reject(new Error(data.error)); else w.resolve(data.image); };
    worker.onerror = (err) => stop(err.message || 'the eraser did not start');
  }
  return new Promise((resolve, reject) => { waiting.set(++count, { resolve, reject }); alive(); worker.postMessage({ id: count, image, hole }); });
}

// one 512 x 512 picture of `size` world units around (x, y), with draw(ctx, toPicture) marking what goes
async function patch(imagery, x, y, size, draw, soft) {
  const box = [x - size / 2, y - size / 2, x + size / 2, y + size / 2], ctx = await picture(imagery, box, 512, 512);
  if (!ctx) throw new Error('the image is not loaded here yet');
  const at = ([a, b]) => [(a - box[0]) / size * 512, (b - box[1]) / size * 512], hole = mask(512, 512, (c) => draw(c, at), 0), im = ctx.getImageData(0, 0, 512, 512);
  const out = await fill(im.data, Uint8Array.from(hole, (v) => (v > 0 ? 1 : 0))), a = mask(512, 512, (c) => draw(c, at), soft);
  for (let i = 0; i < 512 * 512; i++) out[i * 4 + 3] = 255 * Math.min(1, a[i] * 1.6);
  ctx.putImageData(new ImageData(out, 512, 512), 0, 0);
  return { box, canvas: ctx.canvas };
}

// note: from the plan. -> what happened: 'removed' (an added thing) or 'erased'
export async function eraseNote(layers, view, note, onProgress) {
  progress = onProgress;
  const px = 1 / view.scale, s = note.src, l = note.line, id = s?.edit || l?.edit;
  if (id) { removeEdit(id); return 'removed'; }
  if (s) {
    const loop = s.loops.reduce((a, b) => (b.length > a.length ? b : a)), xs = loop.map((p) => p[0]), ys = loop.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const size = Math.max(256 * px, 2.1 * Math.max(x1 - x0, y1 - y0) + 24 * px), grow = (s.city ? 10 : 7) * px / size * 512;
    const p = await patch(layers.imagery, (x0 + x1) / 2, (y0 + y1) / 2, size, (c, at) => { c.beginPath(); loop.forEach((q, i) => c[i ? 'lineTo' : 'moveTo'](...at(q))); c.closePath(); c.fill(); c.lineWidth = 2 * grow; c.stroke(); }, 2);
    addEdit({ type: 'erase', loop, island: s.island, box: p.box }, p.canvas);
    return 'erased';
  }
  if (!l || l.edge) throw new Error(l?.kind === 'flow' ? "a coast can't be erased" : "an edge between two kinds of land can't be erased");
  const path = l.whole || l.path, width = l.kind === 'road' ? 13 : 24, size = 440 * px;
  for (let i = 0, group = Date.now(); i < path.length;) {
    let j = i;
    const a = path[i];
    while (j < path.length - 1 && Math.abs(path[j + 1][0] - a[0]) < 340 * px && Math.abs(path[j + 1][1] - a[1]) < 340 * px) j++;
    const part = path.slice(i, j + 1), xs = part.map((p) => p[0]), ys = part.map((p) => p[1]);
    if (part.length > 1) {
      const p = await patch(layers.imagery, (Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, size, (c, at) => { c.lineWidth = width / 440 * 512; c.beginPath(); part.forEach((q, k) => c[k ? 'lineTo' : 'moveTo'](...at(q))); c.stroke(); }, 1.5);
      addEdit({ type: 'erase', path: part, width: width * px, box: p.box, group }, p.canvas);
    }
    i = j + 1 < path.length ? Math.max(j, i + 1) : path.length;
  }
  return 'erased';
}
