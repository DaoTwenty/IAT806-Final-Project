// Draw page wiring: sketch strokes (one ink per instrument) on a blank canvas or any snapshot
// -> scanner -> step-function notes -> outputs. Same scanners, transport, roll and outputs as
// the Player; only the source (strokes instead of detected points) is new.
import { api } from './api.js';
import { makeColorMap } from './colors.js';
import { PointsView } from './points-view.js';
import { SCANNERS, handleTool } from './scanners/index.js';
import { buildNotes, allowedPitches } from './music/notes.js';
import { strokesToNotes } from './music/strokes.js';
import { Transport } from './music/transport.js';
import { voiceName } from './outputs/synth.js';
import { PianoRoll } from './piano-roll.js';
import { drawShapes, shapeClasses, shapeColor, mergeShapeDocs, rankShapes, RANKINGS } from './shapes-layer.js';
import { DEFAULTS, transportPanel, notesPanel, outputsPanel, scannerPanel, animate } from './ui/panels.js';

const $ = id => document.getElementById(id);

// ---------- inks: one per instrument ----------
const INKS = [
  { name: 'red', color: '#ff5d5d', ch: 1 },
  { name: 'orange', color: '#ffa04a', ch: 2 },
  { name: 'yellow', color: '#ffe066', ch: 3 },
  { name: 'green', color: '#6be08a', ch: 4 },
  { name: 'cyan', color: '#4fd6ff', ch: 5 },
  { name: 'blue', color: '#6f8bff', ch: 6 },
  { name: 'violet', color: '#c48bff', ch: 7 },
  { name: 'white', color: '#f2f5f8', ch: 10 },
];
const inkBy = Object.fromEntries(INKS.map(i => [i.name, i]));

// ---------- settings (remembered per browser) ----------
const KEY = 'sketch-player-v1';
const S = Object.assign({
  bg: 'blank', tool: 'pen', ink: 'red', vel: 100, inkCh: {}, strokes: {}, showSteps: true,
  usePoints: false, pointsCh: 10, contours: {}, maxShapes: 3, ranking: 'largest',
  brush: 2, steps: 20, soft: 4, redetect: true, prompt: '', scanner: 'linear', shapes: {}, flip: false, ...DEFAULTS, grid: 4,
}, (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })());
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };
// map contour classes (Road, Water, Forest...) play like inks; defaults: roads are the bass line
const CONTOUR_DEFAULTS = {
  'Main road': { on: true, ch: 2, edge: 'top' }, River: { on: true, ch: 5, edge: 'top' },
  Shoreline: { on: true, ch: 5, edge: 'top' }, 'Water body': { on: true, ch: 5, edge: 'top' },
  Street: { on: false, ch: 1, edge: 'top' }, Path: { on: false, ch: 7, edge: 'top' },
  Rail: { on: false, ch: 10, edge: 'top' }, Track: { on: false, ch: 6, edge: 'top' },
  Road: { on: false, ch: 2, edge: 'top' }, Water: { on: false, ch: 5, edge: 'top' },
  Forest: { on: false, ch: 3, edge: 'top' }, Building: { on: false, ch: 1, edge: 'top' },
  Agricultural: { on: false, ch: 6, edge: 'top' }, Barren: { on: false, ch: 4, edge: 'top' },
};
const contour = cls => (S.contours[cls] ||= { ...(CONTOUR_DEFAULTS[cls] || { on: false, ch: 1, edge: 'top' }) });
const channelOf = ink => inkBy[ink] ? (S.inkCh[ink] || inkBy[ink].ch) : contour(ink).ch;

// ---------- modules ----------
const classColor = makeColorMap();
const colorFor = cls => inkBy[cls]?.color || (shapesDoc()?.classes?.[cls] ? shapeColor(shapesDoc(), cls) : classColor(cls));
// model segmentation + OpenStreetMap for the current background, merged (cached per snapshot)
let _doc = { snap: undefined, doc: null };
function shapesDoc() {
  if (_doc.snap !== state.snap) _doc = { snap: state.snap, doc: mergeShapeDocs(state.snap?.shapes, state.snap?.osm) };
  return _doc.doc;
}
const view = new PointsView($('view'), { colorFor, label: p => `${p.cls} · ${p.conf.toFixed(2)}` });
const roll = new PianoRoll($('roll'), { colorFor });
const outs = outputsPanel($('outputsPanel'), S, persist);
const flashes = new Map();   // note key -> perfTime it sounds

let notes = [];
const transport = new Transport({
  outputs: outs.list,
  getNotes: () => notes,
  onNote: (n, when) => { flashes.set(n.key, when.perfTime); roll.flash(n, when.perfTime); },
});

const state = { snaps: [], snap: null, w: 0, h: 0, scanner: null, drawing: null, mask: [], painting: false };
const strokes = () => S.strokes[S.bg] || (S.strokes[S.bg] = []);
const POINT_CONF = 0.25;
const pointVisible = p => S.usePoints && p.conf >= POINT_CONF;

// ---------- undo ----------
const undoStack = [];
const checkpoint = () => { undoStack.push(JSON.stringify(strokes())); if (undoStack.length > 60) undoStack.shift(); };
function undo() {
  if (!undoStack.length) return;
  S.strokes[S.bg] = JSON.parse(undoStack.pop());
  persist(); rebuild();
}

// ---------- map contours -> strokes ----------
let _ranked = { key: '', list: [] };
function mapStrokes() {
  const doc = shapesDoc();
  if (!doc) return [];
  const key = `${S.bg}:${S.ranking}`;
  if (_ranked.key !== key) _ranked = { key, list: rankShapes(doc.shapes, S.ranking) };
  const out = [], taken = new Map();
  for (const sh of _ranked.list) {                       // best first, by the chosen ranking
    const c = contour(sh.cls);
    if (!c.on) continue;
    const k = taken.get(sh.cls) || 0;
    if (S.maxShapes && k >= S.maxShapes) continue;
    taken.set(sh.cls, k + 1);
    const edges = !sh.closed ? ['median'] : c.edge === 'both' ? ['top', 'bottom'] : [c.edge];
    for (const edge of edges) {
      out.push({ id: `map:${sh.cls}:${k}:${edge}`, ink: sh.cls, vel: 90, pts: sh.pts, closed: sh.closed, edge, map: true });
    }
  }
  return out;
}

function renderContours() {
  const doc = shapesDoc(), rows = shapeClasses(doc);
  $('contoursWrap').hidden = !rows.length;
  $('maxShapes').value = S.maxShapes;
  $('ranking').value = S.ranking;
  $('contours').innerHTML = rows.map(r => {
    const c = contour(r.cls);
    return `<li class="${c.on ? '' : 'off'}">
      <label><input type="checkbox" data-on="${r.cls}" ${c.on ? 'checked' : ''}>
      <span class="sw" style="background:${shapeColor(doc, r.cls)};border-radius:2px"></span>${r.cls}<span class="n">${r.n}</span></label>
      ${r.kind === 'area' ? `<select data-edge="${r.cls}" title="which edge of each outline plays">
        ${['top', 'bottom', 'both'].map(e => `<option ${e === c.edge ? 'selected' : ''}>${e}</option>`).join('')}</select>` : ''}
      <select data-ch="${r.cls}">${chOptions(c.ch)}</select>
    </li>`;
  }).join('');
}
$('contours').addEventListener('change', e => {
  const d = e.target.dataset;
  if (d.on) contour(d.on).on = e.target.checked;
  if (d.edge) contour(d.edge).edge = e.target.value;
  if (d.ch) contour(d.ch).ch = Number(e.target.value);
  persist(); renderContours(); rebuild();
});
$('maxShapes').onchange = e => { S.maxShapes = Number(e.target.value); persist(); rebuild(); };
$('ranking').innerHTML = Object.keys(RANKINGS).map(k => `<option>${k}</option>`).join('');
$('ranking').onchange = e => { S.ranking = e.target.value; persist(); rebuild(); };

// ---------- notes ----------
function rebuild() {
  if (!state.scanner) return;
  const o = {
    w: state.w, h: state.h, bars: S.bars, grid: S.grid, length: S.length,
    lo: S.lo, hi: S.hi, root: S.root, scale: S.scale, flip: S.flip,
  };
  const all = [...mapStrokes(), ...strokes(), ...(state.drawing ? [state.drawing] : [])];
  notes = strokesToNotes(all, state.scanner, { ...o, channelFor: channelOf, retrigger: ch => ch === 10 });
  const pts = state.snap?.points?.points || [];
  if (S.usePoints && pts.length) {
    notes = notes.concat(buildNotes(pts, state.scanner, { ...o, channelFor: () => S.pointsCh, visible: pointVisible }))
      .sort((a, b) => a.beat - b.beat || a.pitch - b.pitch);
  }
  roll.set(notes, { bars: S.bars, lo: S.lo, hi: S.hi, allowed: allowedPitches(S.lo, S.hi, S.root, S.scale) });
  const n = strokes().length, m = mapStrokes().length;
  ui.status(`${notes.length} notes from ${n} stroke${n === 1 ? '' : 's'}${m ? ` + ${m} contours` : ''}${S.usePoints ? ' + points' : ''}`);
  view.draw();
}

// ---------- scanner ----------
const shapeKey = () => `${S.bg}:${S.scanner}`;
function makeScanner() {
  if (!state.w) return;
  const Cls = SCANNERS[S.scanner] || SCANNERS.linear;
  state.scanner = new Cls(state.w, state.h).load(S.shapes[shapeKey()]);
  showScanner(state.scanner);
  rebuild();
}

// ---------- canvas tool: shape handles first, then pen / eraser / pan ----------
const keys = { alt: false };
const shapeTool = handleTool(() => state.scanner, done => {
  rebuild();
  if (done) { S.shapes[shapeKey()] = state.scanner.toJSON(); persist(); }
});
const panning = () => S.tool === 'hand' || keys.alt;
let active = null, lastScreen = null, strokeId = Date.now();

function eraseAt(px, py, v) {
  const [sx, sy] = v.pxToScreen(px, py), R2 = 12 * 12;
  const list = strokes(), keep = list.filter(s => !s.pts.some(([x, y]) => {
    const [qx, qy] = v.pxToScreen(x * state.w, y * state.h);
    return (qx - sx) ** 2 + (qy - sy) ** 2 < R2;
  }));
  if (keep.length !== list.length) { S.strokes[S.bg] = keep; rebuild(); }
}

view.tool = {
  down(px, py, v) {
    if (shapeTool.down(px, py, v)) { active = 'shape'; return true; }
    if (panning()) return false;
    if (S.tool === 'paint') {
      if (!state.snap || state.painting) return false;
      active = 'paint';
      state.mask.push({ r: S.brush / 100, pts: [[px / state.w, py / state.h]] });
      lastScreen = v.pxToScreen(px, py);
      return true;
    }
    checkpoint();
    if (S.tool === 'erase') { active = 'erase'; eraseAt(px, py, v); return true; }
    active = 'pen';
    lastScreen = v.pxToScreen(px, py);
    state.drawing = { id: (strokeId++).toString(36), ink: S.ink, vel: S.vel, pts: [[px / state.w, py / state.h]] };
    return true;
  },
  move(px, py, v) {
    if (active === 'shape') return shapeTool.move(px, py, v);
    if (active === 'erase') return eraseAt(px, py, v);
    if (active === 'paint') {
      const sc = v.pxToScreen(px, py);
      if (Math.hypot(sc[0] - lastScreen[0], sc[1] - lastScreen[1]) < 2) return;
      lastScreen = sc;
      state.mask[state.mask.length - 1].pts.push([px / state.w, py / state.h]);
      return view.draw();
    }
    if (active === 'pen') {
      const s = v.pxToScreen(px, py);
      if (Math.hypot(s[0] - lastScreen[0], s[1] - lastScreen[1]) < 2) return;
      lastScreen = s;
      state.drawing.pts.push([+(px / state.w).toFixed(5), +(py / state.h).toFixed(5)]);
      rebuild();
    }
  },
  up() {
    if (active === 'shape') shapeTool.up();
    if (active === 'pen' && state.drawing) {
      if (state.drawing.pts.length > 1) strokes().push(state.drawing); else undoStack.pop();
      state.drawing = null;
    }
    if (active === 'erase' || active === 'pen') { persist(); rebuild(); }
    if (active === 'paint') paintStatus(`${state.mask.length} brush stroke${state.mask.length === 1 ? '' : 's'} · write a prompt and press Paint it`);
    active = null;
  },
  cursor(px, py, v) { return shapeTool.cursor(px, py, v) || (panning() ? null : S.tool === 'erase' ? 'cell' : S.tool === 'paint' ? 'copy' : 'crosshair'); },
};

// ---------- overlay: scanner, strokes, their steps ----------
view.overlay = (ctx, v) => {
  const sc = state.scanner;
  if (!sc) return;
  sc.draw(ctx, v, transport.phase, { playing: transport.playing, flip: S.flip });
  const toS = (x, y) => v.pxToScreen(x * state.w, y * state.h);
  drawShapes(ctx, v, shapesDoc(), { show: sh => contour(sh.cls).on, fill: 0.12, width: 1.5 });
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const s of state.drawing ? [...strokes(), state.drawing] : strokes()) {
    ctx.beginPath();
    s.pts.forEach(([x, y], i) => { const [a, b] = toS(x, y); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); });
    ctx.globalAlpha = S.showSteps ? 0.45 : 0.95;
    ctx.lineWidth = S.showSteps ? 2 : 3; ctx.strokeStyle = inkBy[s.ink]?.color || '#fff'; ctx.stroke();
  }
  ctx.globalAlpha = 1;
  drawMask(ctx, v);
  if (!S.showSteps) return;
  const total = S.bars * 4, now = performance.now();
  for (const n of notes) {
    if (!n.stroke) continue;
    const t0 = n.t, t1 = n.t + n.dur / total, vv = S.flip ? 1 - n.v : n.v;
    const k = Math.max(1, Math.ceil((t1 - t0) * 96));          // curved scanners need a few samples
    ctx.beginPath();
    for (let i = 0; i <= k; i++) {
      const [px, py] = sc.unmap(t0 + (t1 - t0) * i / k, vv), [a, b] = v.pxToScreen(px, py);
      i ? ctx.lineTo(a, b) : ctx.moveTo(a, b);
    }
    const ft = flashes.get(n.key), age = ft === undefined ? Infinity : now - ft, lit = age >= 0 && age < 300;
    ctx.lineWidth = lit ? 7 : 4; ctx.strokeStyle = lit ? '#fff' : colorFor(n.cls); ctx.stroke();
    const [ox, oy] = v.pxToScreen(...sc.unmap(t0, vv));            // onset
    ctx.beginPath(); ctx.arc(ox, oy, lit ? 5 : 3.5, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  }
  for (const [k, t] of flashes) if (now - t > 600) flashes.delete(k);
};

// ---------- paint (inpainting on nino) ----------
function drawMask(ctx, v) {
  if (!state.mask.length) return;
  ctx.save();
  ctx.globalAlpha = state.painting ? 0.25 + 0.15 * Math.sin(performance.now() / 250) : 0.4;
  ctx.strokeStyle = ctx.fillStyle = '#ff3df2';
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const m of state.mask) {
    const w = 2 * m.r * state.w * v.view.s;
    ctx.lineWidth = w;
    ctx.beginPath();
    m.pts.forEach(([x, y], i) => { const [a, b] = v.pxToScreen(x * state.w, y * state.h); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); });
    if (m.pts.length === 1) { const [a, b] = v.pxToScreen(m.pts[0][0] * state.w, m.pts[0][1] * state.h); ctx.arc(a, b, w / 2, 0, Math.PI * 2); ctx.fill(); }
    else ctx.stroke();
  }
  ctx.restore();
}
function paintStatus(t, k = '') { $('paintStatus').textContent = t; $('paintStatus').className = `status ${k}`; }
let paintReady = null;
function warmPaint() {   // opens the tunnel to nino in the background the first time Paint is picked
  if (paintReady) return paintReady;
  paintStatus('Connecting to the inpainting server…', 'busy');
  paintReady = api.paintHealth()
    .then(h => { paintStatus(`Ready · ${h.model || 'inpainting'} on ${h.device || 'nino'}`); return h; })
    .catch(e => { paintReady = null; paintStatus(e.message, 'err'); });
  return paintReady;
}
async function generate() {
  if (!state.snap || state.painting) return;
  if (!state.mask.length) return paintStatus('Pick the Paint tool and brush over the area to change first.', 'err');
  const prompt = $('prompt').value.trim();
  if (!prompt) return paintStatus('Write what to paint first.', 'err');
  const from = state.snap.name, t0 = performance.now();
  const tick = what => setInterval(() => paintStatus(`${what}… ${((performance.now() - t0) / 1000).toFixed(0)} s`, 'busy'), 500);
  state.painting = true; $('generate').disabled = true;
  let timer = tick('Painting on nino');
  try {
    const seed = $('seed').value === '' ? undefined : Number($('seed').value);
    const r = await api.paint({ name: from, strokes: state.mask, prompt, steps: S.steps, seed, soft_m: S.soft });
    state.mask = [];
    // carry the sketch and scanner shapes over to the painted copy
    if (!S.strokes[r.name] && S.strokes[from]) S.strokes[r.name] = JSON.parse(JSON.stringify(S.strokes[from]));
    for (const k of Object.keys(SCANNERS)) {
      const a = `${from}:${k}`, b = `${r.name}:${k}`;
      if (S.shapes[a] && !S.shapes[b]) S.shapes[b] = S.shapes[a];
    }
    persist();
    if (S.redetect) {
      clearInterval(timer); timer = tick(`Painted (seed ${r.seed}). Detecting objects`);
      await api.detect({ name: r.name, model: state.snap.points?.model || 'yolo11s-obb.pt', tile: 1024, conf: 0.05 });
      S.usePoints = true; $('usePoints').checked = true;
    }
    S.bg = r.name;
    await loadBackgrounds();
    paintStatus(`Done in ${((performance.now() - t0) / 1000).toFixed(0)} s · saved as ${r.name} · seed ${r.seed}`);
  } catch (e) {
    paintStatus(e.message, 'err');
  } finally {
    clearInterval(timer); state.painting = false; $('generate').disabled = false; view.draw();
  }
}
$('generate').onclick = generate;
$('clearMask').onclick = () => { state.mask = []; paintStatus(''); view.draw(); };
$('prompt').oninput = e => { S.prompt = e.target.value; persist(); };
$('brush').oninput = e => { S.brush = Number(e.target.value); $('brushOut').textContent = `${S.brush}%`; persist(); };
$('steps').onchange = e => { S.steps = Number(e.target.value); persist(); };
$('soft').onchange = e => { S.soft = Number(e.target.value); persist(); };
$('redetect').onchange = e => { S.redetect = e.target.checked; persist(); };

// ---------- backgrounds ----------
function blankCanvas() {
  const c = document.createElement('canvas'); c.width = 1600; c.height = 1000;
  const g = c.getContext('2d');
  g.fillStyle = '#0d121b'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#1c2636';
  for (let x = 25; x < c.width; x += 50) for (let y = 25; y < c.height; y += 50) g.fillRect(x - 1, y - 1, 2, 2);
  return c;
}

async function selectBg(name) {
  S.bg = name; persist(); $('bg').value = name;
  undoStack.length = 0;
  const snap = state.snaps.find(s => s.name === name) || null;
  state.snap = snap;
  let img;
  if (!snap) img = blankCanvas();
  else img = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error(`could not load ${snap.url}`));
    im.src = snap.url;
  });
  if (S.bg !== name) return;
  state.w = img.width; state.h = img.height;
  view.setImage(img);
  view.setPoints(snap?.points?.points || []);
  view.setVisible(pointVisible);
  $('pointsWrap').hidden = !snap?.points;
  $('paintWrap').hidden = !snap;
  if (!snap && S.tool === 'paint') setTool('pen');
  state.mask = [];
  renderContours();
  makeScanner();
}

async function loadBackgrounds() {
  try { state.snaps = await api.snapshots(); } catch { state.snaps = []; }
  $('bg').innerHTML = '<option value="blank">Blank paper</option>' +
    state.snaps.map(s => `<option value="${s.name}">${s.name}${s.points ? ' · points' : ''}</option>`).join('');
  await selectBg(state.snaps.some(s => s.name === S.bg) ? S.bg : 'blank');
}

// ---------- sidebar ----------
const chOptions = sel => Array.from({ length: 16 }, (_, i) => i + 1)
  .map(ch => `<option value="${ch}" ${ch === sel ? 'selected' : ''}>ch ${ch} · ${voiceName(ch)}</option>`).join('');
function renderInks() {
  $('inks').innerHTML = INKS.map((ink, i) => `
    <li class="ink ${ink.name === S.ink ? 'on' : ''}" data-ink="${ink.name}">
      <button type="button" class="sw big" style="background:${ink.color}" title="${i + 1}"></button>
      <span class="k">${i + 1}</span>
      <select data-ch="${ink.name}">${chOptions(channelOf(ink.name))}</select>
    </li>`).join('');
}
const pickInk = name => { S.ink = name; if (S.tool !== 'pen') setTool('pen'); persist(); renderInks(); };
$('inks').addEventListener('click', e => { const li = e.target.closest('li'); if (li && e.target.tagName !== 'SELECT') pickInk(li.dataset.ink); });
$('inks').addEventListener('change', e => {
  if (!e.target.dataset.ch) return;
  S.inkCh[e.target.dataset.ch] = Number(e.target.value); persist(); rebuild();
});
function setTool(k) {
  if (k === 'paint' && !state.snap) { k = 'pen'; ui.status('Paint needs a map snapshot as the canvas.'); }
  if (k === 'paint') warmPaint();
  S.tool = k; persist();
  document.querySelectorAll('#tool button').forEach(b => b.classList.toggle('on', b.dataset.k === k));
}
document.querySelectorAll('#tool button').forEach(b => b.onclick = () => setTool(b.dataset.k));
$('vel').oninput = e => { S.vel = Number(e.target.value); $('velOut').textContent = S.vel; persist(); };
$('undo').onclick = undo;
$('clear').onclick = () => { if (!strokes().length) return; checkpoint(); S.strokes[S.bg] = []; persist(); rebuild(); };
$('showSteps').onchange = e => { S.showSteps = e.target.checked; persist(); view.draw(); };
$('bg').onchange = e => selectBg(e.target.value).catch(err => ui.status(err.message));
$('usePoints').onchange = e => { S.usePoints = e.target.checked; persist(); view.setVisible(pointVisible); rebuild(); };
$('pointsCh').onchange = e => { S.pointsCh = Number(e.target.value); persist(); rebuild(); };

document.addEventListener('keydown', e => {
  if (e.key === 'Alt') keys.alt = true;
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); }
  if (e.metaKey || e.ctrlKey) return;
  const n = Number(e.key);
  if (n >= 1 && n <= INKS.length) return pickInk(INKS[n - 1].name);
  const t = { p: 'pen', e: 'erase', h: 'hand', b: 'paint' }[e.key.toLowerCase()];
  if (t) setTool(t);
});
document.addEventListener('keyup', e => { if (e.key === 'Alt') keys.alt = false; });
window.addEventListener('blur', () => { keys.alt = false; });

// ---------- shared panels ----------
const ui = transportPanel($('transportPanel'), S, persist, transport, { onChange: rebuild, onToggle: () => view.draw() });
notesPanel($('notesPanel'), S, persist, rebuild, { length: true });
const showScanner = scannerPanel($('scannerPanel'), S, persist, {
  onKind: makeScanner,
  onStart: i => { state.scanner.start = i; S.shapes[shapeKey()] = state.scanner.toJSON(); persist(); rebuild(); },
  onFlip: rebuild,
  onReset: () => { delete S.shapes[shapeKey()]; persist(); makeScanner(); },
});
animate(transport, outs.osc, () => { view.draw(); roll.draw(transport.phase, transport.playing); }, () => flashes.size > 0 || state.painting);

// ---------- boot ----------
renderInks(); if (S.tool === 'paint') S.tool = 'pen'; setTool(S.tool);
$('prompt').value = S.prompt; $('brush').value = S.brush; $('brushOut').textContent = `${S.brush}%`;
$('steps').value = S.steps; $('soft').value = S.soft; $('redetect').checked = S.redetect;
$('vel').value = S.vel; $('velOut').textContent = S.vel;
$('showSteps').checked = S.showSteps;
$('usePoints').checked = S.usePoints;
$('pointsCh').innerHTML = chOptions(S.pointsCh);
loadBackgrounds().catch(e => ui.status(e.message));
