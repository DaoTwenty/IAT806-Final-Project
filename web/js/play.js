// Player page wiring: source points -> scanner -> notes -> outputs, plus the two views.
// Every piece is its own module; this file only connects them to the sidebar.
import { api } from './api.js';
import { makeColorMap } from './colors.js';
import { PointsView } from './points-view.js';
import { SCANNERS, handleTool } from './scanners/index.js';
import { buildNotes, allowedPitches } from './music/notes.js';
import { Transport } from './music/transport.js';
import { voiceName } from './outputs/synth.js';
import { PianoRoll } from './piano-roll.js';
import { DEFAULTS, transportPanel, notesPanel, outputsPanel, scannerPanel, animate } from './ui/panels.js';

const $ = id => document.getElementById(id);

// ---------- settings (remembered per browser) ----------
const KEY = 'points-player-v1';
const S = Object.assign({
  snapshot: null, conf: 0.25, hidden: [], channels: {}, scanner: 'linear', shapes: {}, flip: false, ...DEFAULTS,
}, (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })());
const hidden = new Set(S.hidden);
const persist = () => { S.hidden = [...hidden]; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };

// ---------- modules ----------
const colorFor = makeColorMap();
const view = new PointsView($('view'), { colorFor, label: p => `${p.cls} · ${p.conf.toFixed(2)}` });
const roll = new PianoRoll($('roll'), { colorFor });
const outs = outputsPanel($('outputsPanel'), S, persist);
const flashes = new Map();   // point -> perfTime its note sounds

let notes = [];
const transport = new Transport({
  outputs: outs.list,
  getNotes: () => notes,
  onNote: (n, when) => { flashes.set(n.point, when.perfTime); roll.flash(n, when.perfTime); },
});

const state = { snaps: [], current: null, img: null, scanner: null };
const points = () => state.current?.points?.points || [];
const visible = p => p.conf >= S.conf && !hidden.has(p.cls);

// ---------- class -> channel ----------
function classOrder() {
  const counts = new Map();
  for (const p of points()) counts.set(p.cls, (counts.get(p.cls) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}
function channelFor(cls) {
  if (S.channels[cls]) return S.channels[cls];
  const i = classOrder().findIndex(([c]) => c === cls);
  const ch = (Math.max(0, i) % 15) + 1;
  return ch >= 10 ? ch + 1 : ch;   // leave 10 (drums) to be chosen on purpose
}

// ---------- scanner ----------
const shapeKey = () => `${state.current?.name}:${S.scanner}`;
function makeScanner() {
  if (!state.img) return;
  const Cls = SCANNERS[S.scanner] || SCANNERS.linear;
  state.scanner = new Cls(state.img.width, state.img.height).load(S.shapes[shapeKey()]);
  showScanner(state.scanner);
  rebuild();
}
view.tool = handleTool(() => state.scanner, done => {
  rebuild();
  if (done) { S.shapes[shapeKey()] = state.scanner.toJSON(); persist(); }
});
view.overlay = (ctx, v) => {
  state.scanner?.draw(ctx, v, transport.phase, { playing: transport.playing, flip: S.flip });
  const now = performance.now();
  for (const [p, t] of flashes) {                        // rings on the objects as they sound
    const age = now - t;
    if (age < 0) continue;
    if (age > 450) { flashes.delete(p); continue; }
    const [x, y] = v.toScreen(p.x, p.y), k = age / 450;
    ctx.beginPath(); ctx.arc(x, y, 8 + 16 * k, 0, Math.PI * 2);
    ctx.lineWidth = 2.5 * (1 - k) + 0.5; ctx.strokeStyle = `rgba(255,255,255,${1 - k})`; ctx.stroke();
  }
};

// ---------- notes ----------
function rebuild() {
  if (!state.scanner) { notes = []; return; }
  notes = buildNotes(points(), state.scanner, {
    w: state.img.width, h: state.img.height, bars: S.bars, grid: S.grid, length: S.length,
    lo: S.lo, hi: S.hi, root: S.root, scale: S.scale, flip: S.flip, channelFor, visible,
  });
  roll.set(notes, { bars: S.bars, lo: S.lo, hi: S.hi, allowed: allowedPitches(S.lo, S.hi, S.root, S.scale) });
  const shown = points().filter(visible).length;
  ui.status(`${notes.length} notes from ${shown} visible points`);
  view.draw();
}

// ---------- source ----------
async function loadSnapshots() {
  state.snaps = (await api.snapshots()).filter(s => s.points);
  $('snap').innerHTML = state.snaps.map(s => `<option value="${s.name}">${s.name}</option>`).join('');
  $('empty').classList.toggle('show', !state.snaps.length);
  const name = state.snaps.some(s => s.name === S.snapshot) ? S.snapshot : state.snaps[0]?.name;
  if (name) await selectSnapshot(name);
}

async function selectSnapshot(name) {
  const s = state.snaps.find(x => x.name === name);
  state.current = s; S.snapshot = name; persist();
  $('snap').value = name;
  const img = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error(`could not load ${s.url}`));
    im.src = s.url;
  });
  if (state.current !== s) return;
  // shapes live in the snapshot's own pixel space; the browser copy may be smaller, so scale to it
  state.img = { width: s.meta.width || img.width, height: s.meta.height || img.height };
  view.setImage(img);
  view.setPoints(points());
  view.setVisible(visible);
  renderClasses();
  makeScanner();
}

// The viewer draws the browser copy, but scanners work in the snapshot's full pixel size.
// PointsView's px helpers use the displayed image, so give the scanner a view adapter with matching scale.
const baseOverlay = view.overlay;
view.overlay = (ctx, v) => baseOverlay(ctx, scaledView(v));
const baseTool = view.tool;
view.tool = {
  down: (px, py, v) => baseTool.down(...toFull(px, py), scaledView(v)),
  move: (px, py, v) => baseTool.move(...toFull(px, py), scaledView(v)),
  up: () => baseTool.up(),
  cursor: (px, py, v) => baseTool.cursor(...toFull(px, py), scaledView(v)),
};
const ratio = () => (state.img && view.img) ? view.img.width / state.img.width : 1;
const toFull = (px, py) => [px / ratio(), py / ratio()];
function scaledView(v) {
  const r = ratio();
  return {
    view: { ...v.view, s: v.view.s * r },
    toScreen: (x, y) => v.toScreen(x, y),
    pxToScreen: (px, py) => v.pxToScreen(px * r, py * r),
    screenToPx: (sx, sy) => { const [px, py] = v.screenToPx(sx, sy); return [px / r, py / r]; },
  };
}

function renderClasses() {
  const counts = new Map();
  for (const p of points()) if (p.conf >= S.conf) counts.set(p.cls, (counts.get(p.cls) || 0) + 1);
  const rows = classOrder().filter(([c]) => counts.has(c));
  const chOptions = sel => Array.from({ length: 16 }, (_, i) => i + 1)
    .map(ch => `<option value="${ch}" ${ch === sel ? 'selected' : ''}>ch ${ch} · ${voiceName(ch)}</option>`).join('');
  $('classes').innerHTML = rows.length ? rows.map(([cls]) => `
    <li class="${hidden.has(cls) ? 'off' : ''}">
      <label><input type="checkbox" data-cls="${cls}" ${hidden.has(cls) ? '' : 'checked'}>
      <span class="sw" style="background:${colorFor(cls)}"></span>${cls}<span class="n">${counts.get(cls)}</span></label>
      <select data-ch="${cls}">${chOptions(channelFor(cls))}</select>
    </li>`).join('') : '<li class="empty">Nothing above this confidence.</li>';
}

$('classes').addEventListener('change', e => {
  if (e.target.dataset.cls) {
    const c = e.target.dataset.cls;
    e.target.checked ? hidden.delete(c) : hidden.add(c);
    e.target.closest('li').classList.toggle('off', !e.target.checked);
  }
  if (e.target.dataset.ch) S.channels[e.target.dataset.ch] = Number(e.target.value);
  persist(); view.setVisible(visible); rebuild();
});
$('conf').oninput = e => {
  S.conf = Number(e.target.value); $('confOut').textContent = S.conf.toFixed(2);
  persist(); renderClasses(); view.setVisible(visible); rebuild();
};
$('snap').onchange = e => selectSnapshot(e.target.value).catch(err => ui.status(err.message));

// ---------- shared panels ----------
const ui = transportPanel($('transportPanel'), S, persist, transport, { onChange: rebuild, onToggle: () => view.draw() });
notesPanel($('notesPanel'), S, persist, rebuild);
const showScanner = scannerPanel($('scannerPanel'), S, persist, {
  onKind: makeScanner,
  onStart: i => { state.scanner.start = i; S.shapes[shapeKey()] = state.scanner.toJSON(); persist(); rebuild(); },
  onFlip: rebuild,
  onReset: () => { delete S.shapes[shapeKey()]; persist(); makeScanner(); },
});
animate(transport, outs.osc, () => { view.draw(); roll.draw(transport.phase, transport.playing); }, () => flashes.size > 0);

// ---------- boot ----------
$('conf').value = S.conf; $('confOut').textContent = S.conf.toFixed(2);
loadSnapshots().catch(e => ui.status(`Server not reachable: ${e.message}`));
