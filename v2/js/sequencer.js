// Plays the map's notes (notes.js) at the soundscape's tempo.
//   plan   what is on the visible map (shapes.js, paths.js) becomes notes whenever the view, the data or the key changes
//   clock  16th-note steps on their own timer (not tied to drawing), catching up if late
//   send   each step's notes to the sound engine, and as OSC if ticked (/note/water, trees, fields, town, bare,
//          snow: pitch velocity length-ms, each with a second voice, /note/water2...; also road, flow, edge, circle, place;
//          /note/step counts 16ths, for the engine's clock), and, if chosen, to a MIDI output straight from the browser (Web MIDI, with exact lengths)
//   draw   the sweep as a band of light, and what it touches glowing (light.js)

import { LinearSweep, OrbitSweep } from './sweeps.js';
import { drawLight } from './light.js';
import { findShapes } from './shapes.js';
import { makeNotes, STREAMS } from './notes.js';
import { DATA } from './tiles.js';

export function makeSequencer(layers, options, send) {
  const o = options.notes;   // { on, sweep, rhythm, midi }
  const st = { plan: null, sweep: null, key: '', lastPlan: 0, step: 0, count: 0, next: 0, recent: [], turn: {}, midi: null, outputs: [], view: null };
  const overlay = document.createElement('canvas');
  overlay.id = 'notesOverlay';
  document.getElementById('map').after(overlay);   // above the map, below the panels
  const ctx = overlay.getContext('2d');

  // the clock runs on its own timer
  setInterval(() => clock(performance.now()), 4);

  function clock(now) {
    if (!o.on || !options.playing || !st.plan || !st.sc) { st.next = now; return; }
    const stepMs = 60000 / Math.max(30, st.sc.tempo) / 4;
    if (now - st.next > 250) st.next = now;           // fell far behind (tab hidden): restart
    while (now >= st.next) {
      st.step %= st.plan.T;
      fire(st.step, stepMs, st.next);
      st.step = (st.step + 1) % st.plan.T;
      st.count = (st.count + 1) % 3360;
      st.next += stepMs;
    }
  }

  function fire(i, stepMs, when) {
    const evs = st.plan.steps[i] || [];
    const msgs = [['/note/step', 'i', st.count]];
    for (const e of evs) {
      const durMs = Math.round(e.dur * stepMs * 0.95);
      const two = (st.turn[e.stream] = !st.turn[e.stream]);   // two voices per kind take turns, so notes can overlap
      msgs.push([`/note/${e.stream}${two ? '2' : ''}`, 'fff', e.pitch, e.vel, Math.max(e.loops ? 600 : 900, Math.min(4200, durMs * 1.6))]);
      midiOut(e, durMs);
      st.recent.push({ ...e, note: e, at: performance.now(), durMs });
    }
    if (st.recent.length > 120) st.recent.splice(0, st.recent.length - 120);
    send(msgs, when);
  }

  function midiOut(e, durMs) {
    const out = st.outputs.find((x) => x.id === o.midi);
    if (!out) return;
    const ch = STREAMS[e.stream].ch - 1, now = performance.now();
    out.send([0x90 | ch, e.pitch, Math.max(1, Math.min(127, e.vel))], now);
    out.send([0x80 | ch, e.pitch, 0], now + Math.max(20, durMs));
  }

  window.cityNotes = st;      // for debugging
  return {
    get plan() { return st.plan; },
    get step() { return st.step; },
    get sweep() { return st.sweep; },
    get seen() { return st.seen; },
    get sc() { return st.sc; },
    pitch: (p) => st.plan.pitch(p),
    get recent() { return st.recent; },
    get outputs() { return st.outputs; },

    // ask the browser for MIDI outputs (Chrome, Edge, Opera; asks permission the first time)
    async enableMidi() {
      if (!navigator.requestMIDIAccess) throw new Error('This browser has no Web MIDI (use Chrome or Edge).');
      st.midi = await navigator.requestMIDIAccess();
      const list = () => { st.outputs = [...st.midi.outputs.values()].map((x) => ({ id: x.id, name: x.name, send: (d, t) => x.send(d, t) })); };
      list();
      st.midi.onstatechange = list;
      return st.outputs;
    },

    // called every frame: re-plan if the view, the data or the key changed (at most ~6 times a second)
    update(view, frame, sc) {
      st.sc = sc;
      if (!o.on || !sc) { overlay.style.display = 'none'; return; }
      overlay.style.display = '';
      const now = performance.now();
      const hash = view.toHash();
      if (hash !== st.hash) { st.hash = hash; st.moved = now; }
      // once the map rests, and never more than a small part of the time
      if (now - st.moved > 180 && now - st.lastPlan > Math.max(250, (st.plan?.ms || 0) * 8)) {
        st.lastPlan = now;
        const open = visible(view, frame);
        const key = `${view.toHash()}|${DATA.version}|${sc.root}|${sc.modeName}|${o.sweep}|${options.focus}|${open.w}|${open.cx}|${o.bars}`;
        if (key !== st.key) {
          st.key = key;
          st.sweep = o.sweep === 'orbit' ? new OrbitSweep(open) : new LinearSweep(open, 0);
          Object.assign(st.sweep, { w: open.w, h: open.h });
          const t0 = performance.now();
          st.plan = makeNotes(st.seen = findShapes(layers, view, open), sc, st.sweep, options.focus, (o.bars || 16) * 16);
          st.plan.ms = performance.now() - t0;
        }
      }
      st.view = view;
    },

    // the sweep and the notes sounding now, over the map
    draw(view, w, h, also = []) {
      if (!o.on || !st.plan) return;
      const T = st.plan.T;
      if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
      // the light moves smoothly between the steps, and arrives with the sound (80 ms after the clock)
      const stepMs = 60000 / Math.max(30, st.sc?.tempo || 60) / 4, t = (st.step - Math.max(0, Math.min(1.5, (st.next + 80 - performance.now()) / stepMs))) / T;
      drawLight(ctx, view, w, h, st.sweep, ((t % 1) + 1) % 1, [...st.recent, ...also.map((note) => ({ note, at: performance.now() - 700, durMs: 3000 }))]);
    },
  };
}

// the part of the map no panel covers: shapes under a panel can't be seen, so they don't play
function visible(view, frame) {
  const W = innerWidth, box = (id) => { const r = document.getElementById(id)?.getBoundingClientRect(); return r && r.width && r.width < W * 0.4 && r.height > 120 ? r : null; };
  const a = box('panel'), b = box('inspector'), x0 = a ? a.right + 8 : 0, x1 = b ? b.left - 8 : W;
  return { cx: frame.cx + ((x0 + x1) / 2 - W / 2) / view.scale, cy: frame.cy, w: (x1 - x0) / view.scale, h: frame.h };
}
