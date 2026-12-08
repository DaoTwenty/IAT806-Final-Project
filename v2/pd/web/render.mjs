// Run the built engine (audio/city-worklet.js: run build.mjs first) offline, without a browser:
// used to measure and to make recordings.

import { readFile, writeFile } from 'node:fs/promises';

export const RATE = 48000;
const BLOCK = 128;

let factory = null;
export async function engine() {
  factory ||= new Function(`${(await readFile(new URL('../../audio/city-worklet.js', import.meta.url), 'utf8')).split('\nregisterProcessor(')[0]}\nreturn makeCity`)();
  // each call needs its own state, so the function is evaluated again
  const city = factory();
  city.start(RATE, BLOCK);
  return city;
}

// play `seconds`; events: [[time in s, [words]], ...]
export function play(city, seconds, events = []) {
  const n = Math.ceil(seconds * RATE / BLOCK), L = new Float32Array(n * BLOCK), R = new Float32Array(n * BLOCK);
  const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  const evs = [...events].sort((a, b) => a[0] - b[0]);
  let k = 0;
  for (let b = 0; b < n; b++) {
    while (k < evs.length && evs[k][0] * RATE <= b * BLOCK) city.send([...evs[k++][1]]);
    city.run(out);
    L.set(out[0], b * BLOCK);
    R.set(out[1], b * BLOCK);
  }
  return [L, R];
}

// loudness as the ear weighs it (ITU-R BS.1770 at 48 kHz), in windows of 0.4 s
function kWeight(x) {
  const bi = (x, [b0, b1, b2, a1, a2]) => {
    const y = new Float64Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
    }
    return y;
  };
  return bi(bi(x, [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585]), [1, -2, 1, -1.99004745483398, 0.99007225036621]);
}

export function loudness([L, R]) {
  const l = kWeight(L), r = kWeight(R), w = RATE * 0.4, all = [];
  let peak = 0, bad = 0;
  for (let i = 0; i < L.length; i++) { const p = Math.max(Math.abs(L[i]), Math.abs(R[i])); if (p > peak) peak = p; if (!(p < 10)) bad++; }
  for (let s = 0; s + w <= l.length; s += w / 2) {
    let e = 0;
    for (let i = s; i < s + w; i++) e += l[i] * l[i] + r[i] * r[i];
    all.push(-0.691 + 10 * Math.log10(e / w + 1e-12));
  }
  all.sort((a, b) => a - b);
  const at = (q) => all[Math.min(all.length - 1, Math.floor(q * all.length))];
  return { loud: at(0.95), middle: at(0.5), peak, bad };
}

export async function saveWav(path, [L, R]) {
  const b = Buffer.alloc(44 + L.length * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + L.length * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(L.length * 4, 40);
  const s = (v) => Math.round(Math.max(-1, Math.min(1, v || 0)) * 32767);
  for (let i = 0; i < L.length; i++) { b.writeInt16LE(s(L[i]), 44 + i * 4); b.writeInt16LE(s(R[i]), 46 + i * 4); }
  await writeFile(path, b);
}
