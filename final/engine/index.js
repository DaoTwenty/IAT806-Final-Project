// The backend of "Map to Music", behind one class. Everything visible (the map on screen, the playhead,
// the glow, the note strip, the buttons) is the sketch's job; this only loads data, reads the map,
// makes the sound and changes the land. See README.md.
//
// A "view" is a plain object: { lon, lat, zoom, width, height } (width and height in screen pixels).
// World coordinates go from 0 to 1 across the whole Earth (Web Mercator: x = 0 at 180° W, y = 0 at the top).

import { View } from './lib/view.js';
import { DATA } from './lib/tiles.js';
import { makeLayers } from './lib/sources.js';
import { findShapes } from './lib/shapes.js';
import { makeNotes, STREAMS, P } from './lib/notes.js';
import { LinearSweep } from './lib/sweeps.js';
import { noteName } from './lib/music.js';
import { edits, removeEdit, clearEdits, picture, addEdit } from './lib/edits.js';
import { addThing, addLine, kindsFor, WORDS, mask } from './lib/transplant.js';
import { measureFast, measureSlow, oscMessages } from './lib/global.js';
import { soundscape, AXES } from './lib/soundscape.js';
import { airGain } from './lib/focus.js';

const STEPS = 256;                       // 16ths in one loop (16 bars)

// ------------------------------------------------------------------ the sound engine
// The sound, in the page: the Pd patch pd/city-engine.pd, compiled by WebPd into an AudioWorklet
// (audio/city-worklet.js, made by pd/web/build.mjs). It takes the same messages as Pd or Max get over
// OSC: [address, type tags, ...values], e.g. ['/layer/surf', 'f', 0.5].
//
// A browser only allows sound after a click or a key, so unlock() is called on the first one.
function makeEngine() {
  let ctx = null, node = null, ready = null, analyser = null;
  let offset = null;             // audio clock minus page clock, in seconds, evened out
  const last = new Map();        // the newest value per address, for when the engine starts

  const words = ([address, , ...values]) => [...address.split('/').slice(1), ...values];

  async function start() {
    ctx = new AudioContext({ latencyHint: 'playback' });
    await ctx.audioWorklet.addModule(new URL('./audio/city-worklet.js', import.meta.url));
    node = new AudioWorkletNode(ctx, 'city', { numberOfInputs: 0, outputChannelCount: [2] });
    node.onprocessorerror = (e) => { console.error('the sound engine stopped', e); api.error = 'the sound engine stopped (reload the page)'; };
    analyser = new AnalyserNode(ctx, { fftSize: 2048, smoothingTimeConstant: 0.75 });
    node.connect(analyser).connect(ctx.destination);
    node.port.postMessage([...last.values()]);
  }

  const api = {
    error: '',
    get running() { return !!node && ctx.state === 'running'; },
    get analyser() { return analyser; },
    get context() { return ctx; },

    // call from a click or a key press
    unlock() {
      ready ||= start().catch((err) => { api.error = `no sound in this browser: ${err.message}`; console.error(err); });
      if (ctx && ctx.state === 'suspended') ctx.resume();
      return ready;
    },

    // when: the moment it is meant for (performance.now() time); it sounds a fixed 80 ms later, exactly
    send(messages, when) {
      const out = messages.map(words);
      for (let i = 0; i < out.length; i++) if (out[i][0] !== 'note') last.set(messages[i][0], out[i]);
      if (!node) return;
      if (when === undefined || ctx.state !== 'running') { if (when === undefined) node.port.postMessage(out); return; }
      const o = ctx.currentTime - performance.now() / 1000;
      offset = offset === null || Math.abs(o - offset) > 0.15 ? o : offset + (o - offset) * 0.03;
      node.port.postMessage({ at: when / 1000 + offset + 0.08, messages: out });
    },
  };
  return api;
}

// ------------------------------------------------------------------ live global values
// Live global values: read, smooth, show and send, continuously — also while the map moves.
//
//   read    up to ~12 times a second, from whatever map data is already loaded (no waiting),
//           and only when the view or the loaded data changed
//   slow    the point queries (satellite looks, clouds, land change) run in the background once
//           the view has rested for half a second; their result joins the next reads
//   smooth  every value glides toward its newest reading (the "response" time), every frame
//   show    the bars, ~20 times a second while anything still moves
//   send    to the sound engine in this page (above), ~30 times a second, only values that
//           changed; and, if ticked, the same as OSC through serve.py to Pd, Max or anything else
//           (plus everything every 2 s, so it can be opened at any time)
//
// The Sound options act here: freeze, response, scene solo and trims, tempo and density
// multipliers, the palettes, and the mix levels (/mix/*).

const READ_MS = 80, UI_MS = 50, OSC_MS = 33, FULL_MS = 2000, SETTLE_MS = 500;

// the instruments come forward (the noise sounds in these groups are lowered to match: focus.js)
const BODY = { drone: 2, swells: 2, ambience: 2, events: 2, rhythm: 2, notes: 2 };

const MIX = [
  ['master', 'Master', 0.7], ['drone', 'Drone', 1], ['swells', 'Swells', 1], ['ambience', 'Ambience (wind, surf, insects)', 1],
  ['events', 'Events (birds, cars, whales…)', 1], ['rhythm', 'City rhythm', 1], ['texture', 'Textures (crackle, glitch…)', 1],
  ['weather', 'Weather (rain, thunder)', 1], ['notes', 'Notes (melody, bass, arp, hits)', 0.7], ['reverb', 'Reverb', 1], ['wobble', 'Tape wobble', 0],
];
const DEFAULT_OPTIONS = {
  playing: true,          // play / stop (the engine fades out)
  notes: { on: true, rhythm: 'map', bars: 16, midi: '', maxMidi: false },   // notes from the map
  blend: 'map',           // which palettes (soundscape.js): 'map', 'mine' (blendMix) or one palette
  blendMix: {},
  blendTime: 4000,        // ms to merge into another palette
  rev: 3,                 // raise it when the defaults for focus and air change: older saved ones are dropped
  focus: 8,               // how many layers play at once (focus.js)
  air: 0.4,               // room between the long sounds (focus.js)
  response: 250,          // ms
  freeze: false,
  solo: '',               // '' = follow the map, or a biome preset (soundscape.js PRESETS)
  trims: Object.fromEntries(AXES.map(([k]) => [k, 1])),   // a multiplier per axis
  tempoMul: 1,
  density: 1,
  mix: Object.fromEntries(MIX.map(([k, , v]) => [k, v])),
};

function makeLive(layers, globalView, options, engine) {
  const st = {
    send: false, m: null, target: null, shown: null, drone: null, slow: null, slowVersion: 0,
    viewKey: '', settleAt: 0, slowKey: '', slowBusy: false, readKey: '',
    lastRead: -1e9, lastSmooth: 0, lastUi: 0, lastOsc: 0, lastFull: -1e9, lastStatus: 0,
    sent: new Map(), inflight: false, count: 0, moving: true, opt: options,
  };

  function tick(now, view, frame, vkey) {
    if (vkey !== st.viewKey) { st.viewKey = vkey; st.settleAt = now + SETTLE_MS; }

    // read (only if the view, the loaded data or the slow values changed)
    const readKey = `${vkey}|${DATA.version}|${st.slowVersion}`;
    // at most ~1/6 of the time goes to reading, however slow a read is on this machine
    if (now - st.lastRead > Math.max(READ_MS, (st.readMs || 0) * 6) && readKey !== st.readKey && !st.opt.freeze) {
      st.lastRead = now;
      st.readKey = readKey;
      try {
        const t0 = performance.now();
        st.m = measureFast(layers, view, frame, st.slow);
        st.readMs = performance.now() - t0;
        st.target = st.m.data;
      } catch (err) { console.error(err); }
    }

    // slow point queries, once the view rests
    if (!st.slowBusy && now > st.settleAt && st.slowKey !== vkey && !st.opt.freeze) {
      st.slowKey = vkey;
      st.slowBusy = true;
      measureSlow(view, frame).then((s) => { st.slow = s; st.slowVersion++; }).catch(() => {}).finally(() => { st.slowBusy = false; });
    }

    if (!st.target) return;

    // smooth
    const dt = st.lastSmooth ? now - st.lastSmooth : 1e9;
    st.lastSmooth = now;
    const k = 1 - Math.exp(-dt / Math.max(10, st.opt.response));
    if (!st.shown) st.shown = { ...st.target };
    let moving = false;
    for (const key in st.target) {
      const d = st.target[key] - st.shown[key];
      if (Math.abs(d) > 1e-4) moving = true;
      st.shown[key] += d * k;
    }
    const m = { ...st.m, data: st.shown };
    const before = st.drone;
    st.drone = soundscape(st.shown, st.drone, st.opt, dt);
    const differ = (a, b) => Object.keys(a).some((n) => a[n] !== b[n]);
    if (before && (differ(before.mix, st.drone.mix) || differ(before.gains, st.drone.gains))) moving = true;   // merging, fading
    st.moving = moving;

    // show (while anything moves, or the options changed)
    if (now - st.lastUi > UI_MS && (moving || st.dirty)) {
      st.lastUi = now;
      st.dirty = false;
      globalView.show(m, st.drone);
    }

    // send
    if (now - st.lastOsc > OSC_MS) {
      st.lastOsc = now;
      const full = now - st.lastFull > FULL_MS;
      if (full) st.lastFull = now;
      const mixv = (key) => (key === 'master' && st.opt.muted ? 0 : st.opt.mix[key] * (BODY[key] || 1));
      const air = st.opt.air, c = st.drone.controls;
      const aired = { ...st.drone, layers: Object.fromEntries(Object.entries(st.drone.layers).map(([key, v]) => [key, v * airGain(key, air, now / 1000)])),
        controls: { ...c, reverb: c.reverb * (1 - 0.5 * air), movement: c.movement * (1 - 0.6 * air) } };
      const all = oscMessages(m, aired).concat(MIX.map(([key]) => [`/mix/${key}`, 'f', mixv(key)]),
        [['/transport/play', 'i', st.opt.playing ? 1 : 0],
         ['/rhythm/source', 'i', { map: 0, random: 1, both: 2 }[st.opt.notes?.rhythm || 'map']],
         ['/notes/on', 'i', st.opt.notes?.on ? 1 : 0],
         ['/midi/max', 'i', st.opt.notes?.maxMidi ? 1 : 0]]);
      const msgs = all.filter(([addr, , ...vals]) => {
        const before = st.sent.get(addr);
        const changed = full || !before || vals.some((v, i) => Math.abs(v - before[i]) > 0.002);
        if (changed) st.sent.set(addr, vals);
        return changed;
      });
      if (msgs.length) {
        engine.send(msgs);
        if (st.send && !st.inflight) post(msgs, now);
      }
      if (!st.send && now - st.lastStatus > 500) {
        st.lastStatus = now;
        globalView.osc(engine.error || (engine.running ? 'playing in this page' : 'click anywhere to start the sound'));
      }
    }
  }

  async function post(messages, now) {
    st.inflight = true;
    try {
      const r = await fetch('osc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }) });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      st.count += j.sent;
      if (now - st.lastStatus > 1000) {
        globalView.osc(`→ streaming to ${j.to} · ${st.count} messages/s`);
        st.lastStatus = now;
        st.count = 0;
      }
    } catch {
      globalView.osc('→ not sent: start the page with "python3 serve.py" to send OSC');
      st.sent.clear();
    } finally {
      st.inflight = false;
    }
  }

  window.cityLive = st;   // for checking timings in the browser console
  return {
    tick,
    setSend(on) { st.send = on; st.sent.clear(); },
    resetRanges() { st.sent.clear(); st.dirty = true; },
    changed() { st.dirty = true; },    // an option changed: show and send again
    get busy() { return st.moving || st.dirty; },
    get soundscape() { return st.drone; },
  };
}

// ------------------------------------------------------------------ erasing a note
// Deleting a note takes its thing off the map: the hole is filled with what is around it (erase-worker.js). Something
// added before is simply taken away again. A road or a river is erased a stretch at a time. A coast can't be.

let eraseWorker = null, eraseCount = 0, eraseProgress = () => {};
const eraseWaiting = new Map();
function eraseStop(why) {
  eraseWorker?.terminate();
  eraseWorker = null;
  clearTimeout(eraseTimer);
  for (const w of eraseWaiting.values()) w.reject(new Error(why));
  eraseWaiting.clear();
}
// give up after a minute without any news, instead of waiting forever
let eraseTimer = 0;
function eraseAlive() { clearTimeout(eraseTimer); eraseTimer = setTimeout(() => { if (eraseWaiting.size) eraseStop('the eraser did not answer, try again'); }, 60000); }

function eraseFill(image, hole) {
  if (!eraseWorker) {
    eraseWorker = new Worker(new URL('./lib/erase-worker.js', import.meta.url), { type: 'module' });
    eraseWorker.onmessage = ({ data }) => { eraseAlive(); if (data.say !== undefined) { eraseProgress(data.say); return; } const w = eraseWaiting.get(data.id); eraseWaiting.delete(data.id); if (data.error) w.reject(new Error(data.error)); else w.resolve(data.image); };
    eraseWorker.onerror = (err) => eraseStop(err.message || 'the eraser did not start');
  }
  return new Promise((resolve, reject) => { eraseWaiting.set(++eraseCount, { resolve, reject }); eraseAlive(); eraseWorker.postMessage({ id: eraseCount, image, hole }); });
}

// one 512 x 512 picture of `size` world units around (x, y), with draw(ctx, toPicture) marking what goes
async function erasePatch(imagery, x, y, size, draw, soft) {
  const box = [x - size / 2, y - size / 2, x + size / 2, y + size / 2], ctx = await picture(imagery, box, 512, 512);
  if (!ctx) throw new Error('the image is not loaded here yet');
  const at = ([a, b]) => [(a - box[0]) / size * 512, (b - box[1]) / size * 512], hole = mask(512, 512, (c) => draw(c, at), 0), im = ctx.getImageData(0, 0, 512, 512);
  const out = await eraseFill(im.data, Uint8Array.from(hole, (v) => (v > 0 ? 1 : 0))), a = mask(512, 512, (c) => draw(c, at), soft);
  for (let i = 0; i < 512 * 512; i++) out[i * 4 + 3] = 255 * Math.min(1, a[i] * 1.6);
  ctx.putImageData(new ImageData(out, 512, 512), 0, 0);
  return { box, canvas: ctx.canvas };
}

// note: from the plan. -> what happened: 'removed' (an added thing) or 'erased'
async function eraseNote(layers, view, note, onProgress) {
  eraseProgress = onProgress;
  const px = 1 / view.scale, s = note.src, l = note.line, id = s?.edit || l?.edit;
  if (id) { removeEdit(id); return 'removed'; }
  if (s) {
    const loop = s.loops.reduce((a, b) => (b.length > a.length ? b : a)), xs = loop.map((p) => p[0]), ys = loop.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const size = Math.max(256 * px, 2.1 * Math.max(x1 - x0, y1 - y0) + 24 * px), grow = (s.city ? 10 : 7) * px / size * 512;
    const p = await erasePatch(layers.imagery, (x0 + x1) / 2, (y0 + y1) / 2, size, (c, at) => { c.beginPath(); loop.forEach((q, i) => c[i ? 'lineTo' : 'moveTo'](...at(q))); c.closePath(); c.fill(); c.lineWidth = 2 * grow; c.stroke(); }, 2);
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
      const p = await erasePatch(layers.imagery, (Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, size, (c, at) => { c.lineWidth = width / 440 * 512; c.beginPath(); part.forEach((q, k) => c[k ? 'lineTo' : 'moveTo'](...at(q))); c.stroke(); }, 1.5);
      addEdit({ type: 'erase', path: part, width: width * px, box: p.box, group }, p.canvas);
    }
    i = j + 1 < path.length ? Math.max(j, i + 1) : path.length;
  }
  return 'erased';
}

// ------------------------------------------------------------------ continuing the melody
// What comes next? Your notes (or, without any, the map's own) are a melody; a small model continues it in the map's key
// (melody-worker.js). One 16th for the model is SLOW 16ths on the map, so the answer stays as calm as the rest.

const MELODY_SLOW = 4, MELODY_MORE = 24, MELODY_MOST = 6, MELODY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
let melodyWorker = null, melodyCount = 0;

function melodyAsk(job) {
  melodyWorker ||= new Worker(new URL('./lib/melody-worker.js', import.meta.url));
  const w = melodyWorker, id = ++melodyCount;
  return new Promise((resolve, reject) => {
    const end = (f, v) => { clearTimeout(timer); w.removeEventListener('message', got); w.removeEventListener('error', bad); f(v); };
    const got = ({ data }) => { if (data.id === id) { if (data.error) end(reject, new Error(data.error)); else end(resolve, data.notes); } };
    const bad = (err) => { w.terminate(); melodyWorker = null; end(reject, new Error(err.message || 'the model did not start')); };
    const timer = setTimeout(() => bad({ message: 'the model did not answer, try again' }), 60000);
    w.addEventListener('message', got);
    w.addEventListener('error', bad);
    w.postMessage({ id, ...job });
  });
}

// plan: from makeNotes. -> [{ t, p, dur }], or [] if it has nothing to say
async function continueNotes(plan, sc) {
  const T = plan.T, rows = Array.from({ length: plan.P }, (_, p) => plan.pitch(p)), things = plan.notes.filter((n) => n.src), own = things.filter((n) => n.src.edit);
  const line = own.length ? own : things.length ? things : plan.notes;
  // after your last note, or where it is quietest
  const end = own.length ? Math.ceil(Math.max(...own.map((n) => n.t + n.dur)) / MELODY_SLOW) * MELODY_SLOW : T, room = Math.min(T, MELODY_MORE * MELODY_SLOW);
  let start = end;
  if (end > T - 48) {
    const crowd = (a) => plan.notes.reduce((s, n) => s + (n.t >= a && n.t < a + room ? (n.src ? 3 : 1) : 0), 0);
    start = 0;
    for (let a = 0; a <= T - room; a += 16) if (crowd(a) < crowd(start)) start = a;
  }
  // the notes before it (around the loop), one at a time
  const before = line.map((n) => ({ n, ago: ((start - n.t - 1 + 2 * T) % T) + 1 })).sort((a, b) => b.ago - a.ago).slice(-6);
  const near = before.filter((b) => b.ago <= 32 * MELODY_SLOW), seeds = near.length ? near : before.slice(-1).map((b) => ({ ...b, ago: 4 * MELODY_SLOW }));
  const steps = Math.max(4, Math.ceil((seeds[0]?.ago || 0) / MELODY_SLOW)), fold = (n) => { while (n > 83) n -= 12; while (n < 48) n += 12; return n; };
  const notes = [];
  for (const { n, ago } of seeds) {
    const from = Math.max(0, steps - Math.ceil(ago / MELODY_SLOW)), last = notes.at(-1);
    if (last?.from === from) continue;
    if (last) last.to = Math.min(last.to, from);
    notes.push({ pitch: fold(rows[n.p]), from, to: Math.min(steps, from + Math.max(1, Math.round(n.dur / MELODY_SLOW))) });
  }
  if (!notes.length) notes.push({ pitch: fold(rows[5]), from: 0, to: 2 });
  const third = new Set(rows.map((r) => (r - sc.root + 120) % 12)), job = { notes, steps, chord: MELODY_NAMES[sc.root % 12] + (third.has(3) ? 'm' : ''), more: MELODY_MORE };
  let spare = [];
  for (let i = 0; i < 6; i++) {                      // it sometimes stays silent, or on one note: ask again, a little bolder
    const out = (await melodyAsk({ ...job, heat: 1 + i * 0.12 })).map((n) => ({
      t: start + n.from * MELODY_SLOW, dur: Math.max(6, Math.min(16, (n.to - n.from) * MELODY_SLOW)),
      p: rows.reduce((best, r, p) => (Math.abs(r - n.pitch) < Math.abs(rows[best] - n.pitch) ? p : best), 0),
    })).filter((n) => n.t < T - 8);
    // room for each on the map: two that would sit on each other are one
    const apart = out.filter((n, k) => !out.slice(0, k).some((o) => Math.abs(o.t - n.t) < 14 && Math.abs(o.p - n.p) < 2));
    const answer = apart.slice(0, MELODY_MOST), same = Math.max(0, ...answer.map((n) => answer.filter((o) => o.p === n.p).length));
    if (answer.length > 2 && same <= answer.length / 2) return answer;
    if (answer.length > spare.length) spare = answer;
  }
  return spare;
}

// the old modules make their tile pictures with p5's createImage / createGraphics: plain canvases are enough
const canvasMaker = (w, h) => {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  return { canvas, width: w, height: h, drawingContext: canvas.getContext('2d', { willReadFrequently: true }), pixelDensity() {} };
};
const P5ISH = { createImage: canvasMaker, createGraphics: canvasMaker };

export class Engine {
  constructor() {
    this.layers = makeLayers(P5ISH);
    this.options = structuredClone(DEFAULT_OPTIONS);
    this.audio = makeEngine();
    this.live = makeLive(this.layers, { show() {}, osc() {} }, this.options, this.audio);
    this.plan = null;          // the last reading of the map (makeNotes)
    this.seen = null;          // what was found in it (findShapes)
    this.turn = {};            // two voices per kind take turns
    this.count = 0;
    setInterval(() => this.#clock(), 25);
  }

  // ------------------------------------------------------------------ sound

  // call from a click or a key press (browsers only allow sound after one)
  start() { return this.audio.unlock(); }

  get playing() { return this.audio.running; }

  // the soundscape (drones, textures, tempo) follows the map: call every frame
  follow(view) {
    const v = this.#view(view);
    this.live.tick(performance.now(), v, this.#frame(v, view), `${v.toHash()}|${view.width}x${view.height}`);
  }

  // sound one note now (a note from read() or continue())
  play(note) {
    const n = note.raw || note, two = (this.turn[n.stream] = !this.turn[n.stream]), stepMs = this.#stepMs();
    const ms = Math.max(n.loops ? 600 : 900, Math.min(4200, n.dur * stepMs * 0.95 * 1.6));
    this.audio.send([[`/note/${n.stream}${two ? '2' : ''}`, 'fff', n.pitch, n.vel, ms]]);
  }

  // ------------------------------------------------------------------ the map

  // the pictures to draw, back to front: satellite tiles, then the changes made to the land.
  // Draw each with drawingContext.drawImage(t.img, t.sx, t.sy, t.sw, t.sh, t.x, t.y, t.w, t.h)
  tiles(view) {
    const v = this.#view(view), L = this.layers.imagery, { width: w, height: h } = view, out = [];
    L.frame++;
    const z = L.level(v.zoom), n = 2 ** z, size = v.scale / n, want = [];
    const [wx0, wy0] = v.toWorld(0, 0, w, h), [wx1, wy1] = v.toWorld(w, h, w, h);
    for (let y = Math.max(0, Math.floor(wy0 * n)); y <= Math.min(n - 1, Math.floor(wy1 * n)); y++) {
      for (let x = Math.floor(wx0 * n); x <= Math.floor(wx1 * n); x++) {
        const xw = ((x % n) + n) % n, key = `${z}/${xw}/${y}`, e = L.cache.get(key), [sx, sy] = v.toScreen(x / n, y / n, w, h);
        const box = { x: Math.round(sx), y: Math.round(sy), w: Math.round(sx + size) - Math.round(sx), h: Math.round(sy + size) - Math.round(sy) };
        if (e) e.used = L.frame;
        if (e?.state === 'ready') { const c = e.img.canvas; out.push({ img: c, sx: 0, sy: 0, sw: c.width, sh: c.height, ...box }); continue; }
        if (e?.state === 'empty') continue;
        if (!e || e.state === 'error') want.push({ z, x: xw, y, key, dist: Math.hypot(sx + size / 2 - w / 2, sy + size / 2 - h / 2) });
        const a = L.ancestor({ z, x: xw, y });                   // a zoomed-in piece of a coarser tile meanwhile
        if (a) { const c = a.e.img.canvas; out.push({ img: c, sx: a.u * c.width, sy: a.v * c.height, sw: a.s * c.width, sh: a.s * c.height, ...box }); }
      }
    }
    L.pump(want);
    L.cancelStale();
    L.evict();
    for (const e of edits) {
      const [x0, y0, x1, y1] = e.box, k = Math.round(x0 - v.cx);             // the copy of the world nearest the view
      const [sx, sy] = v.toScreen(x0 - k, y0, w, h), ew = (x1 - x0) * v.scale, eh = (y1 - y0) * v.scale;
      if (ew > 2 && sx < w && sy < h && sx + ew > 0 && sy + eh > 0) out.push({ img: e.canvas, sx: 0, sy: 0, sw: e.canvas.width, sh: e.canvas.height, x: sx, y: sy, w: ew, h: eh });
    }
    return out;
  }

  // read the map: what can be seen, as notes. Waits (up to `wait` ms) for the data to arrive.
  // -> { notes, tempo, key, loopSeconds, steps }
  async read(view, wait = 5000) {
    const v = this.#view(view), fr = this.#frame(v, view), t0 = performance.now();
    let version = -1;
    while (performance.now() - t0 < wait) {
      if (DATA.version !== version) {
        version = DATA.version;
        this.follow(view);
        const sc = this.live.soundscape;
        if (sc) {
          const sweep = Object.assign(new LinearSweep(fr, 0), { w: fr.w, h: fr.h });
          this.seen = findShapes(this.layers, v, fr);
          this.plan = makeNotes(this.seen, sc, sweep, this.options.focus, STEPS);
          Object.assign(this.plan, { sc, frame: fr, sweep });
        }
      }
      await new Promise((r) => setTimeout(r, 350));
      if (this.plan && DATA.version === version) break;    // nothing new arrived
    }
    return this.#reading();
  }

  // ------------------------------------------------------------------ changing the land with notes
  // spot: { t: 0-1 across the screen, row: 0-14 from the bottom, length: 0-1 (0: let the map choose) }

  // what a new note there would become, e.g. "a lake" (or '' if the map was not read yet)
  guess(view, spot) {
    if (!this.plan) return '';
    const s = this.#spot(this.#view(view), spot);
    return WORDS[kindsFor({ ...s, x: s.x0 + s.w / 2, h: Math.min(s.w, s.maxH), t: s.part }, this.seen, this.plan.notes, this.#view(view))[0]] || '';
  }

  // add a note: something that plays it appears on the map. -> { word, from } or null if nothing fits.
  // Read the map again afterwards to get the new note.
  async addNote(view, spot) {
    if (!this.plan) await this.read(view);
    const v = this.#view(view), s = this.#spot(v, spot), e = await addThing(this.layers, v, { ...s, t: s.part }, this.seen, this.plan.notes);
    return e ? { word: e.word, from: e.from || '' } : null;
  }

  // a phrase: points [{ t, row }] left to right (row may be fractional) become a road or a river. -> { word } or null
  async addPhrase(view, points) {
    if (!this.plan) await this.read(view);
    const fr = this.plan.frame, path = points.map(({ t, row }) => [fr.cx - fr.w / 2 + t * fr.w, fr.cy + fr.h / 2 - (row + 0.5) / P * fr.h]);
    const e = addLine(this.#view(view), path, this.seen, this.plan.notes);
    return e ? { word: e.word } : null;
  }

  // take a note off the map (note.canErase must be true). onStatus(text) tells how it goes, e.g. while the
  // eraser downloads the first time. -> 'removed' (something added before) or 'erased'
  deleteNote(view, note, onStatus = () => {}) {
    return eraseNote(this.layers, this.#view(view), note.raw, onStatus);
  }

  // a small model continues the melody, and the map changes to play its answer.
  // onPlan([{ t, row, length }]) is called with its notes before they arrive on the map.
  // -> [{ t, row, length, word } or null (nothing could play it there)]
  async continue(view, onPlan = () => {}) {
    if (!this.plan) await this.read(view);
    const v = this.#view(view), T = this.plan.T, group = Date.now(), seen = this.seen, notes = this.plan.notes;
    const answer = (await continueNotes(this.plan, this.plan.sc)).map((n) => ({ t: n.t / T, row: n.p, length: n.dur / T }));
    onPlan(answer);
    const out = [];
    for (const a of answer) {
      const s = this.#spot(v, a, group, true), e = await addThing(this.layers, v, { ...s, t: s.part }, seen, notes).catch(() => null);
      out.push(e ? { ...a, word: e.word } : null);
    }
    return out;
  }

  // take back the last change (a whole answer from continue() at once); and all of them
  undo() {
    const last = edits.at(-1);
    if (!last) return false;
    for (const e of last.group ? edits.filter((x) => x.group === last.group) : [last]) removeEdit(e.id);
    return true;
  }
  restore() { clearEdits(); }
  get changes() { return edits.length; }

  // ------------------------------------------------------------------ inside

  #reading() {
    const p = this.plan;
    if (!p) return { notes: [], tempo: 60, key: '', loopSeconds: STEPS * this.#stepMs() / 1000, steps: STEPS };
    const notes = p.notes.map((n, id) => ({
      id, t: n.t / p.T, row: n.p, length: n.dur / p.T, pitch: n.pitch, velocity: n.vel, name: noteName(n.pitch),
      kind: n.stream, color: STREAMS[n.stream].color, label: n.name || (n.src?.island ? WORDS.island : WORDS[n.stream]) || n.stream,
      line: !!n.line, canErase: !n.line?.edge, added: !!(n.src?.edit || n.line?.edit),
      outline: n.loops ? n.loops.reduce((a, b) => (b.length > a.length ? b : a)) : n.seg || [],
      raw: n,
    }));
    return { notes, tempo: p.sc.tempo, key: `${noteName(p.sc.root + 60).replace(/\d+$/, '')} ${p.sc.modeName}`, loopSeconds: p.T * this.#stepMs() / 1000, steps: p.T };
  }

  #stepMs() { return 60000 / Math.max(30, this.live.soundscape?.tempo || 60) / 4; }

  // the sound engine's clock: it counts 16ths
  #clock() {
    const now = performance.now();
    this.next ??= now;
    if (now - this.next > 250) this.next = now;
    while (now >= this.next) { this.audio.send([['/note/step', 'i', this.count]], this.next); this.count = (this.count + 1) % 3360; this.next += this.#stepMs(); }
  }

  #view({ lon, lat, zoom, height }) {
    const key = `${lon}|${lat}|${zoom}|${height}`;
    if (this.viewKey !== key) { this.viewKey = key; this.v = new View(lon, lat, zoom); this.v.clamp(height); }
    return this.v;
  }
  #frame(v, { width, height }) { return { cx: v.cx, cy: v.cy, w: width / v.scale, h: height / v.scale }; }

  // a spot on the strip -> where its thing goes on the map (as in the prototype's note editor)
  #spot(v, { t, row, length = 0 }, group, free) {
    const fr = this.plan.frame, T = this.plan.T, px = 1 / v.scale, steps = Math.max(0, Math.min(T - 6, Math.floor(t * T / 2) * 2));
    const x0 = fr.cx - fr.w / 2 + steps / T * fr.w, y = fr.cy + fr.h / 2 - (row + 0.5) / P * fr.h, long = length * T;
    const w = Math.min(fr.cx + fr.w / 2 - x0 - 12 * px, Math.max(34 * px, Math.min(0.35 * fr.w, long > 3 ? long / T * fr.w : 58 * px)));
    const edge = fr.h / 2 - Math.abs(y - fr.cy);
    return { t: steps, p: row, x0, y, w, maxH: Math.max(20 * px, Math.min(0.5 * fr.h, 2 * edge - 10 * px)), part: steps / T, free: free || long <= 3, group };
  }
}

export { STREAMS, P as ROWS };
