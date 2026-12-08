// Play every scene of the sound atlas offline (js/scenes.js): draws its spectrogram (atlas/<id>.webp,
// needs ffmpeg) and measures its loudness, so the page can play them all equally loud (atlas/loudness.js).
//
//   node atlas.mjs            all scenes (a few minutes)
//   node atlas.mjs --wav dir  also keep the recordings

import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { cpus } from 'node:os';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { engine, play, loudness, saveWav, RATE } from './render.mjs';
import { SCENES, settings, messages, sceneNotes } from '../../js/scenes.js';

const out = fileURLToPath(new URL('../../atlas/', import.meta.url));
const words = ([a, , ...v]) => [...a.split('/').slice(1), ...v];
const W = 360, H = 120;

// low notes at the bottom, time to the right; brightness = level
function picture([L, R]) {
  const N = 4096, px = Buffer.alloc(W * H), re = new Float64Array(N), im = new Float64Array(N), x = L.map((v, i) => v + R[i]);
  for (let c = 0; c < W; c++) {
    const at = Math.floor(c / W * (x.length - N));
    for (let i = 0; i < N; i++) { re[i] = x[at + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0; }
    fft(re, im);
    for (let r = 0; r < H; r++) {
      const f0 = 45 * (11000 / 45) ** (r / H), f1 = 45 * (11000 / 45) ** ((r + 1) / H), a = f0 * N / RATE, b = Math.max(a + 1, f1 * N / RATE);
      let m = 0;
      for (let k = Math.floor(a); k < b; k++) m = Math.max(m, re[k] ** 2 + im[k] ** 2);
      const db = 10 * Math.log10(m / N + 1e-12) + 4 * r / H * 3;       // a little more light for the highs
      px[(H - 1 - r) * W + c] = Math.max(0, Math.min(255, (db + 42) * 4.6));
    }
  }
  return px;
}
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len;
    for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(a * k), wi = Math.sin(a * k);
      for (let i = k; i < n; i += len) { const j = i + len / 2, tr = re[j] * wr - im[j] * wi, ti = re[j] * wi + im[j] * wr; re[j] = re[i] - tr; im[j] = im[i] - ti; re[i] += tr; im[i] += ti; }
    }
  }
}

async function one(i, wavDir) {
  const sc = SCENES[i], events = [], secs = sc.path ? settings(sc).seconds : 26, lead = 0;
  if (sc.path) for (let t = 0; t < secs; t += 0.25) for (const m of messages(settings(sc, t))) events.push([lead + t, words(m)]);
  for (const m of messages(settings(sc, 0))) events.push([0, words(m)]);
  events.push([0, ['mix', 'master', 0.7]]);
  for (let k = 0, t = lead; t < lead + secs; k++, t += 15 / sc.tempo) for (const m of sceneNotes(sc, k)) events.push([t, words(m)]);
  const audio = play(await engine(), lead + secs, events).map((ch) => ch.subarray(lead * RATE));
  const m = loudness(audio);
  if (wavDir) await saveWav(`${wavDir}/${sc.id}.wav`, audio);
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${W}x${H}`, '-i', '-', '-quality', '62', `${out}${sc.id}.webp`]);
  ff.stdin.end(picture(audio));
  await new Promise((ok, no) => ff.on('close', (c) => (c ? no(new Error('ffmpeg')) : ok())));
  console.log(JSON.stringify(m));
}

const a = process.argv;
if (a[2] === '--one') {
  await one(+a[3], a[4]);
} else {
  await mkdir(out, { recursive: true });
  const queue = SCENES.map((_, i) => i), res = {}, wav = a.indexOf('--wav') > 0 ? a[a.indexOf('--wav') + 1] : null;
  if (wav) await mkdir(wav, { recursive: true });
  await Promise.all(Array.from({ length: Math.max(1, cpus().length - 2) }, async () => {
    for (let i; (i = queue.shift()) !== undefined;) res[SCENES[i].id] = JSON.parse((await promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), '--one', String(i), ...(wav ? [wav] : [])])).stdout);
  }));
  for (const s of SCENES) { const m = res[s.id]; console.log(`${s.title.slice(0, 34).padEnd(35)} loud ${m.loud.toFixed(1)}  middle ${m.middle.toFixed(1)}  peak ${m.peak.toFixed(2)}${m.bad ? ' BAD' : ''}`); }
  await writeFile(`${out}loudness.js`, `// made by pd/web/atlas.mjs: how loud each scene is (LUFS, its loudest moments)\nexport const LOUD = ${JSON.stringify(Object.fromEntries(SCENES.map((s) => [s.id, +res[s.id].loud.toFixed(1)])))};\n`);
}
