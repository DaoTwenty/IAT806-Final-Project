// Asks the image worker (eyes-worker.js) what is in the tiles on screen, one question at a time, and keeps its
// last answer in world coordinates.

import { DATA } from './tiles.js';

let worker = null, busy = false, asked = '', answer = { z: -1, circles: [], patches: [] };
try { worker = new Worker(new URL('./eyes-worker.js', import.meta.url)); } catch { /* no circles, then */ }

export function seenIn(imagery, view, frame) {
  const z = imagery.level(view.zoom), N = 2 ** z;
  if (!worker || view.zoom < 7) return { circles: [], patches: [] };
  const x = Math.floor((frame.cx - frame.w / 2) * N), y = Math.max(0, Math.floor((frame.cy - frame.h / 2) * N));
  const nx = Math.ceil((frame.cx + frame.w / 2) * N) - x, ny = Math.min(N, Math.ceil((frame.cy + frame.h / 2) * N)) - y, key = [z, x, y, nx, ny].join('/');
  if (!busy && key !== asked && nx * ny <= 80 && ny > 0) {
    const urls = [];
    let ready = true;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const wx = (((x + i) % N) + N) % N; urls.push(imagery.url(z, wx, y + j)); if (imagery.cache.get(`${z}/${wx}/${y + j}`)?.state !== 'ready') ready = false; }
    if (ready) {                                           // then the browser has them all
      busy = true;
      asked = key;
      worker.onmessage = ({ data }) => {
        busy = false;
        if (data.error) console.warn('eyes:', data.error);
        const at = ([u, v]) => [(x + u / 256) / N, (y + v / 256) / N];
        answer = { z, ms: data.ms, circles: data.circles.map((c) => ({ ...c, at: at([c.x, c.y]), r: c.r / 256 / N })), patches: data.patches.map((p) => ({ ...p, loop: p.loop.map(at), area: p.n / 65536 / N / N })) };
        window.cityEyes = answer;                          // for debugging
        DATA.version++;
      };
      worker.onerror = () => { busy = false; worker = null; };
      worker.postMessage({ id: key, nx, ny, urls });
    }
  }
  return answer.z === z ? answer : { circles: [], patches: [] };
}
