// The note editor: a strip as wide as the map, so every note is right under the thing that plays it.
//   click, or drag sideways     a new note, as long as you drag: something appears on the map that plays it
//   draw a line up or down      a phrase: a road or a river
//   Continue                    a small model goes on from your notes, and the map makes room for its answer (melody.js)
//   click a note                select it (its thing glows); Delete takes it off the map
// While the map changes, a cloud passes over the place.

import { STREAMS, P } from './notes.js';
import { noteName } from './global.js';
import { addThing, addLine, kindsFor, WORDS } from './transplant.js';
import { eraseNote } from './erase.js';
import { continueNotes } from './melody.js';
import { edits, removeEdit, clearEdits } from './edits.js';
import { puffs } from './clouds.js';

const fixed = (n) => !!n.line?.edge;        // a coast, or the edge of a forest or a desert
const called = (n) => n.name || (fixed(n) ? (n.stream === 'flow' ? 'a coast' : 'an edge between two kinds of land') : n.src?.island ? WORDS.island : WORDS[n.stream]);

export function makeCompose(layers, seq, getView) {
  const win = document.createElement('section');
  win.id = 'composeWin';
  win.innerHTML = `<div class="cbar"><span class="csay" role="status"></span><button data-a="continue" title="A small model continues your notes, and the map changes to play them">Continue</button><button data-a="delete">Delete note</button><button data-a="undo">Undo</button><button data-a="restore">Restore the map</button></div><canvas class="croll"></canvas>`;
  document.body.append(win);
  const roll = win.querySelector('canvas'), ctx = roll.getContext('2d'), say = win.querySelector('.csay'), btn = (a) => win.querySelector(`[data-a=${a}]`);
  const HELP = 'Click to add a note. Draw a line for a road or a river. Click a note to select it.';
  let chosen = null, drag = null, hover = null, busy = 0, thinking = false, sayUntil = 0, sure = 0, waiting = [];

  const tell = (text, ms = 6000) => { say.textContent = text; sayUntil = performance.now() + ms; };
  const size = () => ({ w: roll.clientWidth, h: roll.clientHeight });
  // the strip <-> steps and rows (the part of the map no panel covers)
  function grid() {
    const view = getView(), s = seq.sweep, T = seq.plan?.T || 256, { w, h } = size(), left = w / 2 + (s.cx - s.w / 2 - view.cx - Math.round(s.cx - view.cx)) * view.scale, wide = s.w * view.scale;
    return { view, s, T, w, h, left, wide, step: (x) => (x - left) / wide * T, x: (t) => left + t / T * wide, row: (y) => Math.max(0, Math.min(P - 1, Math.floor((1 - y / h) * P))), y: (p) => h * (1 - (p + 1) / P) };
  }
  const world = (g, t, p) => [g.s.cx - g.s.w / 2 + t / g.T * g.s.w, g.s.cy + g.s.h / 2 - (p + 0.5) / P * g.s.h];
  const at = (e) => { const r = roll.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const hit = (g, x, y) => (seq.plan?.notes || []).findLast((n) => x >= g.x(n.t) - 2 && x <= Math.max(g.x(n.t + n.dur), g.x(n.t) + 8) && n.p === g.row(y));

  // where a new note's thing would go
  function spot(g, a, b) {
    const t = Math.max(0, Math.min(g.T - 6, Math.floor(Math.min(a[0], b[0]) / 2) * 2)), p = g.row(a[1] * g.h), [x0, y] = world(g, t, p), px = 1 / g.view.scale;
    const long = Math.max(Math.abs(b[0] - a[0]), 0), room = g.s.cx + g.s.w / 2 - x0 - 12 * px, w = Math.min(room, Math.max(34 * px, Math.min(0.35 * g.s.w, long > 3 ? long / g.T * g.s.w : 58 * px)));
    const edge = g.s.h / 2 - Math.abs(y - g.s.cy);
    return { t, p, x0, y, w, maxH: Math.max(20 * px, Math.min(0.5 * g.s.h, 2 * edge - 10 * px)), part: t / g.T, free: long <= 3 };
  }

  async function change(text, puffed, work) {
    busy++;
    tell(text, 600000);
    const mine = puffed.map(([x, y, r]) => ({ at: [x, y], r, on: true, c: 0 }));
    puffs.push(...mine);
    try {
      const [done] = await Promise.all([new Promise((r) => setTimeout(r, 800)).then(work), new Promise((r) => setTimeout(r, 1300))]);
      tell(done, 9000);
    } catch (err) { console.error(err); tell(`That didn't work: ${err.message}.`, 9000); }
    for (const m of mine) m.on = false;
    busy--;
  }

  const along = (path, r) => path.filter((_, i) => i % Math.max(1, Math.floor(path.length / 12)) === 0).map(([x, y]) => [x, y, r]);

  function addNote(g, a, b) {
    const s = spot(g, a, b), seen = seq.seen, notes = seq.plan.notes, name = noteName(seq.pitch(s.p));
    if (g.s.kind === 'orbit') { tell('Adding notes needs the linear sweep (in Sound).'); return; }
    waiting.push(s);
    change(`${name}…`, [[s.x0 + s.w / 2, s.y, s.w / 2]], async () => {
      const e = await addThing(layers, g.view, { ...s, t: s.part }, seen, notes).finally(() => { waiting = waiting.filter((x) => x !== s); });
      return e ? `${name} is now ${e.word}${e.from ? `, from ${e.from}` : ', copied from this view'}.` : `Nothing that could play ${name} fits there.`;
    });
  }
  // the model's answer: its notes show first, then the things that play them arrive one by one
  async function goOn() {
    if (thinking || !seq.plan) return;
    const g = grid(), where = g.view.toHash(), seen = seq.seen, notes = seq.plan.notes, group = Date.now();
    if (g.s.kind === 'orbit') { tell('Adding notes needs the linear sweep (in Sound).'); return; }
    thinking = true;
    tell('Thinking of what comes next…', 600000);
    let ghosts = [];
    try {
      const taken = notes.filter((n) => n.src).map((n) => n.src), put = [];
      for (const n of await continueNotes(seq.plan, seq.sc)) {
        // on something already there? then the same note an octave away, if that is free
        const at = (p) => { const v = 1 - (p + 0.5) / P; return { ...spot(g, [n.t, v], [n.t + n.dur, v]), free: true, group }; };
        const free = (s) => { const l = s.t / g.T, r = l + s.w / g.s.w, y = 1 - (s.p + 0.5) / P, h = Math.min(s.w, s.maxH) / g.s.h / 2; return !taken.some((o) => l < o.right && r > o.left && y - h < o.bottom && y + h > o.top); };
        const all = [n.p, n.p + 5, n.p - 5].filter((p) => p >= 0 && p < P).map(at), s = all.find(free) || all[0], y = 1 - (s.p + 0.5) / P, h = Math.min(s.w, s.maxH) / g.s.h / 2;
        taken.push({ left: s.t / g.T, right: s.t / g.T + s.w / g.s.w, top: y - h, bottom: y + h });
        put.push(s);
      }
      if (!put.length) { tell('The model had nothing to add. Try again.'); return; }
      ghosts = put;
      waiting.push(...put);
      tell(`It answers with ${put.map((s) => noteName(seq.pitch(s.p))).join(', ')}…`, 600000);
      const made = await Promise.all(put.map((s, i) => new Promise((r) => setTimeout(r, 300 + i * 600)).then(() => {
        if (g.view.toHash() !== where) return null;              // you moved on
        const cloud = { at: [s.x0 + s.w / 2, s.y], r: s.w / 2, on: true, c: 0 };
        puffs.push(cloud);
        return new Promise((r) => setTimeout(r, 700)).then(() => (g.view.toHash() === where ? addThing(layers, g.view, { ...s, t: s.part }, seen, notes) : null)).catch((err) => { console.error(err); return null; })
          .finally(() => { cloud.on = false; waiting = waiting.filter((x) => x !== s); });
      })));
      const many = {};
      for (const e of made) if (e) many[e.word] = (many[e.word] || 0) + 1;
      const words = Object.entries(many).map(([w, n]) => (n > 1 && /^an? /.test(w) ? `${n} ${w.replace(/^an? /, '')}s` : w));
      tell(words.length ? `It continued with ${words.join(' and ')}.` : 'Nothing that could play its answer fits there. Try again.', 10000);
    } catch (err) { console.error(err); tell(`That didn't work: ${err.message}.`, 9000); } finally { thinking = false; waiting = waiting.filter((x) => !ghosts.includes(x)); }
  }
  function addPhrase(g, pts) {
    const seen = seq.seen, notes = seq.plan.notes, path = pts.map(([t, v]) => world(g, t, (1 - v) * P - 0.5));
    if (g.s.kind === 'orbit') { tell('Adding notes needs the linear sweep (in Sound).'); return; }
    change('A phrase…', along(path, 20 / g.view.scale), async () => { const e = addLine(g.view, path, seen, notes); return e ? `The phrase is now ${e.word}.` : "A road or river can't be seen there."; });
  }
  function remove(n) {
    const view = getView(), loop = n.loops?.[0], pts = n.line?.whole || n.line?.path, word = called(n);
    if (fixed(n)) { tell(`That's ${word}: it can't be erased. Try a shape, a road or a river.`); return; }
    chosen = null;
    const xs = loop?.map((p) => p[0]), ys = loop?.map((p) => p[1]);
    const puffed = loop ? [[(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2]] : n.line?.edge ? [] : along(pts, 20 / view.scale);
    change(`Erasing ${word}…`, puffed, async () => {
      const how = await eraseNote(layers, view, n, (text) => tell(text ? `${text}…` : `Erasing ${word}…`, 600000));
      return how === 'removed' ? `Took away ${word}.` : `Erased ${word}.`;
    });
  }
  function undo() {
    const last = edits.at(-1);
    if (!last) return;
    for (const e of last.group ? edits.filter((x) => x.group === last.group) : [last]) removeEdit(e.id);
    tell('Undone.');
  }

  roll.addEventListener('pointerdown', (e) => { if (!seq.plan) return; const g = grid(), [x, y] = at(e); roll.setPointerCapture(e.pointerId); drag = { g, from: [x, y], note: hit(g, x, y), pts: [[Math.max(0, Math.min(g.T, g.step(x))), y / g.h]] }; });
  roll.addEventListener('pointermove', (e) => {
    const [x, y] = at(e);
    hover = [x, y];
    if (drag?.note && Math.hypot(x - drag.from[0], y - drag.from[1]) > 10) drag.note = null;      // drawing over a note
    if (drag && !drag.note) { const t = Math.max(0, Math.min(drag.g.T, drag.g.step(x))), v = Math.max(0.02, Math.min(0.98, y / drag.g.h)); if (t > drag.pts.at(-1)[0] + 1.5) drag.pts.push([t, v]); }
  });
  roll.addEventListener('pointerleave', () => { hover = null; });
  roll.addEventListener('pointercancel', () => { drag = null; });
  roll.addEventListener('pointerup', () => {
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.note) { chosen = chosen === d.note ? null : d.note; if (chosen) tell(`${noteName(chosen.pitch)}: ${called(chosen)}${fixed(chosen) ? " (can't be erased)" : ''}`); return; }
    chosen = null;
    const v = d.pts.map((p) => p[1]), tall = (Math.max(...v) - Math.min(...v)) * P, long = d.pts.at(-1)[0] - d.pts[0][0];
    if (tall > 1.6 && long > d.g.T * 0.05) addPhrase(d.g, d.pts); else addNote(d.g, d.pts[0], d.pts.at(-1));
  });
  win.addEventListener('click', (e) => {
    const a = e.target.dataset?.a;
    if (a) e.target.blur();
    if (a === 'delete' && chosen) remove(chosen);
    if (a === 'continue') goOn();
    if (a === 'undo') undo();
    if (a === 'restore' && edits.length) { if (performance.now() - sure < 4000) { clearEdits(); sure = 0; tell('The map is as it was.'); } else { sure = performance.now(); tell(`Click again to remove all ${edits.length} changes.`, 4000); } }
  });
  document.addEventListener('keydown', (e) => {
    if (!win.offsetHeight || ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if ((e.key === 'Backspace' || e.key === 'Delete') && chosen) { e.preventDefault(); remove(chosen); }
    if (e.key === 'z' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); undo(); }
  });

  return {
    // the thing of the note under the mouse, or the selected one, glows on the map
    get glowing() { return win.offsetHeight ? [chosen, hover && !drag && seq.plan ? hit(grid(), ...hover) : null].filter(Boolean) : []; },
    draw() {
      const { w, h } = size(), k = Math.min(2, devicePixelRatio || 1), now = performance.now();
      if (!h || !seq.plan) return;
      if (roll.width !== Math.round(w * k) || roll.height !== Math.round(h * k)) { roll.width = Math.round(w * k); roll.height = Math.round(h * k); }
      const g = grid(), rh = h / P;
      if (chosen && !seq.plan.notes.includes(chosen)) chosen = seq.plan.notes.find((n) => n.t === chosen.t && n.p === chosen.p && n.stream === chosen.stream) || null;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.clearRect(0, 0, w, h);
      for (let p = 0; p < P; p += 2) { ctx.fillStyle = 'rgba(255,255,255,0.025)'; ctx.fillRect(g.left, g.y(p), g.wide, rh); }
      for (let t = 0; t <= g.T; t += 16) { ctx.fillStyle = `rgba(255,255,255,${t % 64 ? 0.04 : 0.1})`; ctx.fillRect(g.x(t), 0, 1, h); }
      const light = ctx.createLinearGradient(g.x(seq.step) - 70, 0, g.x(seq.step) + 12, 0);
      light.addColorStop(0, 'rgba(255,241,216,0)'); light.addColorStop(0.85, 'rgba(255,241,216,0.22)'); light.addColorStop(1, 'rgba(255,241,216,0)');
      ctx.fillStyle = light;
      ctx.fillRect(g.x(seq.step) - 70, 0, 82, h);
      const lit = new Set(seq.recent.filter((r) => now - r.at < r.durMs + 400).map((r) => r.note));
      const bar = (t, p, dur, color, a) => { ctx.globalAlpha = a; ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(g.x(t) + 0.5, g.y(p) + 1.5, Math.max(5, dur / g.T * g.wide - 1.5), rh - 3, (rh - 3) / 2); ctx.fill(); ctx.globalAlpha = 1; };
      for (const n of seq.plan.notes) { bar(n.t, n.p, n.dur, STREAMS[n.stream].color, lit.has(n) || n === chosen ? 1 : 0.5); if (n === chosen) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke(); } }
      for (const s of waiting) bar(s.t, s.p, s.w / g.s.w * g.T, '#ffffff', 0.3 + 0.2 * Math.sin(now / 200));
      if (drag && !drag.note) {
        const v = drag.pts.map((p) => p[1]);
        if ((Math.max(...v) - Math.min(...v)) * P > 1.6) { ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 3; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); drag.pts.forEach(([t, y], i) => ctx[i ? 'lineTo' : 'moveTo'](g.x(t), y * h)); ctx.stroke(); }
        else { const s = spot(g, drag.pts[0], drag.pts.at(-1)); bar(s.t, s.p, s.w / g.s.w * g.T, '#ffffff', 0.6); }
      }
      if (hover && !drag && hover[0] > g.left && hover[0] < g.left + g.wide) {
        const n = hit(g, ...hover), q = [g.step(hover[0]), hover[1] / h];
        if (!n) { const s = spot(g, q, q); bar(s.t, s.p, s.w / g.s.w * g.T, '#ffffff', 0.16); if (now > sayUntil && seq.seen) say.textContent = `${noteName(seq.pitch(s.p))}: ${WORDS[kindsFor({ ...s, x: s.x0 + s.w / 2, h: Math.min(s.w, s.maxH), t: s.part }, seq.seen, seq.plan.notes, g.view)[0]]}?`; }
        else if (now > sayUntil) say.textContent = `${noteName(n.pitch)}: ${called(n)}`;
        roll.style.cursor = n ? 'pointer' : 'crosshair';
      } else if (now > sayUntil) say.textContent = HELP;
      btn('continue').disabled = thinking;
      btn('delete').disabled = !chosen || fixed(chosen);
      btn('undo').disabled = btn('restore').disabled = !edits.length;
    },
  };
}
