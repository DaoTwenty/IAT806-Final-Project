// Live global values: read, smooth, show and send, continuously — also while the map moves.
//
//   read    up to ~12 times a second, from whatever map data is already loaded (no waiting),
//           and only when the view or the loaded data changed
//   slow    the point queries (satellite looks, clouds, land change) run in the background once
//           the view has rested for half a second; their result joins the next reads
//   smooth  every value glides toward its newest reading (the "response" time), every frame
//   show    the bars, ~20 times a second while anything still moves
//   send    to the sound engine in this page (engine.js), ~30 times a second, only values that
//           changed; and, if ticked, the same as OSC through serve.py to Pd, Max or anything else
//           (plus everything every 2 s, so it can be opened at any time)
//
// The Sound options (global-view.js) act here: freeze, response, scene solo and trims, tempo and
// density multipliers, the palettes, and the mix levels (/mix/*).

import { measureFast, measureSlow, oscMessages } from './global.js';
import { soundscape, AXES } from './soundscape.js';
import { airGain } from './focus.js';
import { DATA } from './tiles.js';

const READ_MS = 80, UI_MS = 50, OSC_MS = 33, FULL_MS = 2000, SETTLE_MS = 500;

// the instruments come forward (the noise sounds in these groups are lowered to match: focus.js)
const BODY = { drone: 2, swells: 2, ambience: 2, events: 2, rhythm: 2, notes: 2 };

export const MIX = [
  ['master', 'Master', 0.7], ['drone', 'Drone', 1], ['swells', 'Swells', 1], ['ambience', 'Ambience (wind, surf, insects)', 1],
  ['events', 'Events (birds, cars, whales…)', 1], ['rhythm', 'City rhythm', 1], ['texture', 'Textures (crackle, glitch…)', 1],
  ['weather', 'Weather (rain, thunder)', 1], ['notes', 'Notes (melody, bass, arp, hits)', 0.7], ['reverb', 'Reverb', 1], ['wobble', 'Tape wobble', 0],
];
export const DEFAULT_OPTIONS = {
  playing: true,          // play / stop (the engine fades out)
  notes: { on: true, sweep: 'linear', rhythm: 'map', bars: 16, midi: '', maxMidi: false },   // notes from the map (notes-view.js)
  blend: 'map',           // which palettes (palettes.js): 'map', 'mine' (blendMix) or one palette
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

export function makeLive(layers, globalView, options, engine) {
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
