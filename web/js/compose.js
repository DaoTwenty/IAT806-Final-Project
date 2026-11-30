// Compose page wiring: notes (hand-made, imported or from MIDI-GPT) -> scanner run backwards ->
// places on the map -> painted in -> detected again -> compared with the notes. Same scanners,
// transport, roll and outputs as the other pages.
import { api } from './api.js';
import { PointsView } from './points-view.js';
import { SCANNERS, handleTool } from './scanners/index.js';
import { buildNotes, allowedPitches } from './music/notes.js';
import { Transport } from './music/transport.js';
import { voiceName } from './outputs/synth.js';
import { PianoRoll } from './piano-roll.js';
import { editRoll } from './roll-editor.js';
import { generate as gptGenerate, health as gptHealth } from './music/midigpt.js';
import { parseMidi, writeMidi } from './music/midi-file.js';
import { notesToLayers, compareNotes } from './reverse.js';
import { DEFAULTS, transportPanel, notesPanel, outputsPanel, scannerPanel, animate } from './ui/panels.js';

const $ = id => document.getElementById(id);
const CH_COLORS = { 1: '#ff5d5d', 2: '#ffa04a', 3: '#ffe066', 4: '#6be08a', 5: '#4fd6ff', 6: '#6f8bff', 7: '#c48bff', 8: '#ff7ad9', 9: '#9ad1d4', 10: '#f2f5f8' };
const chColor = ch => CH_COLORS[ch] || '#cfd8e3';
const DOTA = ['small vehicle', 'large vehicle', 'ship', 'plane', 'helicopter', 'storage tank', 'swimming pool',
  'tennis court', 'basketball court', 'baseball diamond', 'ground track field', 'soccer ball field',
  'roundabout', 'harbor', 'bridge'];

// what each channel becomes on the map (editable in the sidebar)
const ROW_DEFAULTS = {
  1: { kind: 'object', prompt: 'cars parked side by side in a parking lot', size: 5, finds: 'small vehicle' },
  2: { kind: 'line', prompt: 'a paved asphalt road', size: 8, finds: '' },
  3: { kind: 'object', prompt: 'a cluster of green trees', size: 8, finds: '' },
  4: { kind: 'object', prompt: 'trucks and buses parked', size: 12, finds: 'large vehicle' },
  5: { kind: 'line', prompt: 'a river with blue water', size: 12, finds: '' },
  6: { kind: 'object', prompt: 'small boats on water', size: 8, finds: 'ship' },
  7: { kind: 'object', prompt: 'a backyard swimming pool', size: 8, finds: 'swimming pool' },
  10: { kind: 'object', prompt: 'round white storage tanks', size: 10, finds: 'storage tank' },
};

// ---------- settings ----------
const KEY = 'compose-v1';
const S = Object.assign({
  snapshot: null, playMap: true, channel: 1, rows: ROW_DEFAULTS, comp: {}, mode: 'add', temperature: 1.0,
  amount: 0.5, showLayout: true, steps: 20, maxTiles: 24, soft: 4, scanner: 'linear', shapes: {}, flip: false, ...DEFAULTS,
}, (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })());
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };
const row = ch => (S.rows[ch] ||= { kind: 'object', prompt: '', size: 6, finds: '' });

// ---------- modules ----------
const view = new PointsView($('view'), { colorFor: cls => chColor(channelOfClass(cls) || 0), label: p => `${p.cls} · ${p.conf.toFixed(2)}` });
const roll = new PianoRoll($('roll'), { colorFor: ch => chColor(ch) });
const outs = outputsPanel($('outputsPanel'), S, persist);
let playing = [];
const transport = new Transport({
  outputs: outs.list,
  getNotes: () => playing,
  onNote: (n, when) => roll.flash(n, when.perfTime),
});

const state = { snaps: [], snap: null, w: 0, h: 0, scanner: null, mapNotes: [], history: [] };
let keySeq = 0;
const keyed = n => (n.key ||= `c${keySeq++}`, n);
// the composition is stored per snapshot name, so each map keeps its own piece
const comp = () => (S.comp[S.snapshot] ||= []).map(keyed);
const setComp = list => { S.comp[S.snapshot] = list.map(keyed); persist(); };

// ---------- map notes (context): detected objects through the scanner, class -> channel by "finds as" ----------
function channelOfClass(cls) {
  for (const [ch, r] of Object.entries(S.rows)) if (r.kind === 'object' && r.finds === cls) return Number(ch);
  return 0;
}
const mapPoints = () => state.snap?.points?.points || [];
const visible = p => p.conf >= 0.25 && channelOfClass(p.cls) > 0;
function notesOfMap(points) {
  if (!state.scanner) return [];
  return buildNotes(points, state.scanner, {
    w: state.w, h: state.h, bars: S.bars, grid: S.grid, length: S.length, lo: S.lo, hi: S.hi,
    root: S.root, scale: S.scale, flip: S.flip, channelFor: channelOfClass, visible,
  });
}

// ---------- rebuild everything that depends on notes ----------
function rebuild() {
  state.mapNotes = notesOfMap(mapPoints());
  const c = comp().filter(n => n.beat < S.bars * 4);
  for (const n of c) n.cls = n.channel;                      // roll colours by channel
  const ghosts = state.mapNotes.map(n => ({ ...n, cls: n.channel, ghost: true, key: 'm' + n.key }));
  playing = S.playMap ? [...ghosts, ...c] : c;
  roll.set([...ghosts, ...c], { bars: S.bars, lo: S.lo, hi: S.hi, allowed: allowedPitches(S.lo, S.hi, S.root, S.scale),
    empty: 'Click to add notes, import a .mid, or let MIDI-GPT write a part.' });
  ui.status(`${c.length} composed notes · ${state.mapNotes.length} from the map`);
  view.draw();
  scheduleEstimate();
}

// ---------- layout preview (what would be painted where) ----------
const layers = () => state.scanner ? notesToLayers(comp(), state.scanner, {
  w: state.w, h: state.h, bars: S.bars, lo: S.lo, hi: S.hi, flip: S.flip,
  mpp: state.mpp, rows: S.rows, gap: 1,
}) : [];

view.overlay = (ctx, v) => {
  state.scanner?.draw(ctx, v, transport.phase, { playing: transport.playing, flip: S.flip });
  if (!S.showLayout) return;
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const L of layers()) {
    for (const s of L.strokes) {
      ctx.beginPath();
      s.pts.forEach(([x, y], i) => { const [a, b] = v.pxToScreen(x * state.w, y * state.h); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); });
      const w = Math.max(3, 2 * s.r * state.w * v.view.s);
      ctx.globalAlpha = 0.35; ctx.lineWidth = w; ctx.strokeStyle = chColor(L.channel); ctx.stroke();
      if (s.pts.length === 1) { const [a, b] = v.pxToScreen(s.pts[0][0] * state.w, s.pts[0][1] * state.h); ctx.arc(a, b, w / 2, 0, 7); ctx.fill(); }
      ctx.globalAlpha = 0.9; ctx.lineWidth = 1.5; ctx.stroke();
    }
  }
  ctx.restore();
};

// ---------- scanner ----------
const shapeKey = () => `${S.snapshot}:${S.scanner}`;
function makeScanner() {
  if (!state.w) return;
  const Cls = SCANNERS[S.scanner] || SCANNERS.linear;
  state.scanner = new Cls(state.w, state.h).load(S.shapes[shapeKey()]);
  showScanner(state.scanner);
  rebuild();
}
view.tool = handleTool(() => state.scanner, done => {
  rebuild();
  if (done) { S.shapes[shapeKey()] = state.scanner.toJSON(); persist(); }
});

// ---------- snapshots ----------
async function loadSnapshots(select) {
  state.snaps = await api.snapshots();
  $('snap').innerHTML = state.snaps.map(s => `<option value="${s.name}">${s.name}${s.points ? ' · points' : ''}</option>`).join('');
  $('empty').classList.toggle('show', !state.snaps.length);
  const name = [select, S.snapshot].find(n => state.snaps.some(s => s.name === n)) || state.snaps[0]?.name;
  if (name) await selectSnapshot(name);
}
async function selectSnapshot(name) {
  const s = state.snaps.find(x => x.name === name);
  S.snapshot = name; state.snap = s; persist();
  $('snap').value = name;
  const img = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error(`could not load ${s.url}`));
    im.src = s.url;
  });
  if (state.snap !== s) return;
  state.w = img.width; state.h = img.height;
  // metres per displayed pixel (the browser copy can be smaller than the snapshot)
  state.mpp = s.meta.metres_per_px ? s.meta.metres_per_px * (s.meta.width || img.width) / img.width : null;
  view.setImage(img);
  view.setPoints(mapPoints());
  view.setVisible(visible);
  const m = s.meta;
  $('mapMeta').textContent = [m.metres_per_px ? `${m.metres_per_px} m/px` : 'no scale (sizes are relative)',
    s.points ? `${mapPoints().filter(visible).length} mapped objects` : 'not detected yet',
    m.edits?.length ? `${m.edits.length} painted edits` : ''].filter(Boolean).join(' · ');
  makeScanner();
}

// ---------- channel rows ----------
function renderRows() {
  const used = new Set([...comp().map(n => n.channel), S.channel, ...Object.keys(ROW_DEFAULTS).map(Number)]);
  $('rows').innerHTML = [...used].sort((a, b) => a - b).map(ch => {
    const r = row(ch);
    return `<li data-ch="${ch}">
      <div class="rowhead"><span class="sw" style="background:${chColor(ch)}"></span><b>ch ${ch}</b><span class="n">${voiceName(ch)}</span>
        <select data-f="kind"><option ${r.kind === 'object' ? 'selected' : ''}>object</option><option ${r.kind === 'line' ? 'selected' : ''}>line</option></select>
        <input data-f="size" type="number" min="1" max="200" step="1" value="${r.size}" title="${r.kind === 'line' ? 'width' : 'size'} in metres"><small>m</small></div>
      <input data-f="prompt" value="${(r.prompt || '').replace(/"/g, '&quot;')}" placeholder="what to paint (empty = skip)">
      ${r.kind === 'object' ? `<label class="inline">Finds as <select data-f="finds"><option value="">—</option>${DOTA.map(c => `<option ${c === r.finds ? 'selected' : ''}>${c}</option>`).join('')}</select></label>` : ''}
    </li>`;
  }).join('');
  $('channel').innerHTML = Array.from({ length: 16 }, (_, i) => i + 1)
    .map(ch => `<option value="${ch}" ${ch === S.channel ? 'selected' : ''}>ch ${ch} · ${voiceName(ch)}${row(ch).prompt ? ' · ' + row(ch).kind : ''}</option>`).join('');
}
$('rows').addEventListener('change', e => {
  const li = e.target.closest('li'), f = e.target.dataset.f;
  if (!li || !f) return;
  const r = row(Number(li.dataset.ch));
  r[f] = f === 'size' ? Math.max(1, Number(e.target.value) || 1) : e.target.value;
  persist();
  if (f === 'kind') renderRows();
  view.setVisible(visible); rebuild();
});
$('channel').onchange = e => { S.channel = Number(e.target.value); persist(); renderRows(); };

// ---------- composition: edit, import, export ----------
editRoll(roll, {
  getNotes: () => comp().filter(n => n.beat < S.bars * 4),
  setNotes: list => setComp([...list, ...comp().filter(n => n.beat >= S.bars * 4)]),
  channel: () => S.channel,
  grid: () => S.grid || 4,
  onChange: done => { if (done) { setComp(comp()); renderRows(); } rebuild(); },
});
$('copyMap').onclick = () => {
  pushHistory();
  const have = new Set(comp().map(n => `${n.beat}:${n.pitch}:${n.channel}`));
  const add = state.mapNotes.filter(n => !have.has(`${n.beat}:${n.pitch}:${n.channel}`))
    .map(n => ({ beat: n.beat, dur: n.dur, pitch: n.pitch, vel: n.vel, channel: n.channel, fromMap: true }));
  setComp([...comp(), ...add]); renderRows(); rebuild();
  genStatus(`Copied ${add.length} map notes in. Already-mapped objects are not painted again.`);
};
$('clearComp').onclick = () => { pushHistory(); setComp([]); rebuild(); };
$('midiFile').onchange = async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const { notes, bpm } = parseMidi(await f.arrayBuffer());
    const total = S.bars * 4, inLoop = notes.filter(n => n.beat < total);
    pushHistory();
    setComp(inLoop.map(n => ({ ...n, dur: Math.min(n.dur, total - n.beat) })));
    renderRows(); rebuild();
    genStatus(`Imported ${inLoop.length} of ${notes.length} notes (the first ${S.bars} bars) from ${f.name} · file tempo ${bpm} BPM`);
  } catch (err) { genStatus(err.message, 'err'); }
  e.target.value = '';
};
$('exportMidi').onclick = () => {
  const bytes = writeMidi(comp(), { bpm: S.bpm });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: 'audio/midi' }));
  a.download = `${S.snapshot || 'composition'}.mid`;
  a.click(); URL.revokeObjectURL(a.href);
};

// ---------- MIDI-GPT ----------
function genStatus(t, k = '') { $('genStatus').textContent = t; $('genStatus').className = `status ${k}`; }
function pushHistory() { state.history.push(JSON.stringify(comp())); if (state.history.length > 30) state.history.shift(); }
$('undoGen').onclick = () => { if (!state.history.length) return; setComp(JSON.parse(state.history.pop())); renderRows(); rebuild(); genStatus('Undone.'); };
function setMode(m) {
  S.mode = m; persist();
  document.querySelectorAll('#genMode button').forEach(b => b.classList.toggle('on', b.dataset.k === m));
  $('amountWrap').hidden = m !== 'vary';
}
document.querySelectorAll('#genMode button').forEach(b => b.onclick = () => setMode(b.dataset.k));
$('temp').oninput = e => { S.temperature = Number(e.target.value); $('tempOut').textContent = S.temperature.toFixed(2); persist(); };
$('amount').oninput = e => { S.amount = Number(e.target.value); $('amountOut').textContent = S.amount.toFixed(2); persist(); };
$('gen').onclick = async () => {
  const ch = S.channel, mine = comp().filter(n => n.channel === ch);
  if (S.mode === 'vary' && !mine.length) return genStatus(`Channel ${ch} has no notes to vary. Add some, or use "Add a part".`, 'err');
  const context = [...comp(), ...state.mapNotes.filter(m => !comp().some(n => n.channel === m.channel && n.beat === m.beat && n.pitch === m.pitch))];
  const btn = $('gen'), t0 = performance.now();
  btn.disabled = true;
  const tick = setInterval(() => genStatus(`MIDI-GPT is writing channel ${ch}… ${((performance.now() - t0) / 1000).toFixed(0)} s`, 'busy'), 300);
  try {
    const r = await gptGenerate({
      notes: context.filter(n => n.beat < S.bars * 4), bars: S.bars, channel: ch, mode: S.mode,
      temperature: S.temperature, amount: S.amount, scale: S.scale, root: S.root, lo: S.lo, hi: S.hi,
      mono: row(ch).kind === 'line',
    });
    pushHistory();
    setComp([...comp().filter(n => n.channel !== ch), ...r.notes]);
    renderRows(); rebuild();
    genStatus(`${S.mode === 'vary' ? 'Varied' : 'Wrote'} ${r.notes.length} notes on ch ${ch} in ${(r.ms / 1000).toFixed(1)} s · Undo to go back`);
  } catch (e) { genStatus(e.message, 'err'); }
  finally { clearInterval(tick); btn.disabled = false; }
};

// ---------- paint: estimate, paint, re-detect, compare ----------
let estTimer = 0;
function scheduleEstimate() {
  clearTimeout(estTimer);
  estTimer = setTimeout(async () => {
    const L = toPaint();
    if (!L.length || !state.snap) { $('estimate').textContent = 'Nothing to paint yet (only notes on channels with a prompt are painted).'; return; }
    try {
      const r = await api.paint({ name: state.snap.name, layers: L, dry_run: true, soft_m: S.soft });
      $('estimate').textContent = `${L.length} layer${L.length > 1 ? 's' : ''} · ${r.total} tiles of ~${r.tile_m} m · about ${Math.max(1, Math.round(r.total * 38 / 60))} min on nino`;
    } catch (e) { $('estimate').textContent = e.message; }
  }, 600);
}
// notes copied from the map are already there: paint only the new ones
const toPaint = () => notesToLayers(comp().filter(n => !n.fromMap && n.beat < S.bars * 4), state.scanner, {
  w: state.w, h: state.h, bars: S.bars, lo: S.lo, hi: S.hi, flip: S.flip, mpp: state.mpp, rows: S.rows, gap: 1,
}).map(({ channel, prompt, strokes }) => ({ channel, prompt, strokes }));

function paintStatus(t, k = '') { $('paintStatus').textContent = t; $('paintStatus').className = `status ${k}`; }
$('paint').onclick = async () => {
  const L = toPaint();
  if (!L.length) return paintStatus('Nothing to paint: add notes on channels that have a prompt.', 'err');
  const from = state.snap.name, t0 = performance.now(), btn = $('paint');
  btn.disabled = true;
  let what = 'Painting on nino';
  const tick = setInterval(() => paintStatus(`${what}… ${((performance.now() - t0) / 1000).toFixed(0)} s`, 'busy'), 500);
  try {
    const target = comp().filter(n => !n.fromMap && n.beat < S.bars * 4);
    const r = await api.paint({ name: from, layers: L, steps: S.steps, max_tiles: S.maxTiles, soft_m: S.soft });
    what = `Painted ${r.tiles} tiles. Detecting objects on ${r.name}`;
    await api.detect({ name: r.name, model: state.snap.points?.model || 'yolo11s-obb.pt', tile: 1024, conf: 0.05 });
    // the piece moves with the map: same notes, same scanner shape on the painted copy
    S.comp[r.name] = comp().map(n => ({ ...n, fromMap: false }));
    for (const k of Object.keys(SCANNERS)) if (S.shapes[`${from}:${k}`]) S.shapes[`${r.name}:${k}`] = S.shapes[`${from}:${k}`];
    persist();
    await loadSnapshots(r.name);
    // loop back: does the painted map play the notes that made it?
    const checkable = target.filter(n => row(n.channel).kind === 'object' && row(n.channel).finds);
    const res = compareNotes(checkable, state.mapNotes);
    $('loopback').textContent = checkable.length
      ? `Played back: ${res.hit} of ${res.total} painted object notes found again (${Math.round(100 * res.hit / res.total)}%).`
      : 'Painted. (No object channels with a "finds as" class, so nothing to check automatically.)';
    paintStatus(`Done in ${((performance.now() - t0) / 1000).toFixed(0)} s · saved as ${r.name}`);
  } catch (e) { paintStatus(e.message, 'err'); }
  finally { clearInterval(tick); btn.disabled = false; }
};
$('showLayout').onchange = e => { S.showLayout = e.target.checked; persist(); view.draw(); };
$('steps').onchange = e => { S.steps = Number(e.target.value); persist(); };
$('soft').onchange = e => { S.soft = Number(e.target.value); persist(); scheduleEstimate(); };
$('maxTiles').onchange = e => { S.maxTiles = Number(e.target.value); persist(); };
$('playMap').onchange = e => { S.playMap = e.target.checked; persist(); rebuild(); };
$('snap').onchange = e => selectSnapshot(e.target.value).then(() => { renderRows(); }).catch(err => ui.status(err.message));

// ---------- shared panels ----------
const ui = transportPanel($('transportPanel'), S, persist, transport, { onChange: rebuild, onToggle: () => view.draw() });
notesPanel($('notesPanel'), S, persist, rebuild);
const showScanner = scannerPanel($('scannerPanel'), S, persist, {
  onKind: makeScanner,
  onStart: i => { state.scanner.start = i; S.shapes[shapeKey()] = state.scanner.toJSON(); persist(); rebuild(); },
  onFlip: rebuild,
  onReset: () => { delete S.shapes[shapeKey()]; persist(); makeScanner(); },
});
animate(transport, outs.osc, () => { view.draw(); roll.draw(transport.phase, transport.playing); });

// ---------- boot ----------
setMode(S.mode);
$('temp').value = S.temperature; $('tempOut').textContent = S.temperature.toFixed(2);
$('amount').value = S.amount; $('amountOut').textContent = S.amount.toFixed(2);
$('showLayout').checked = S.showLayout; $('playMap').checked = S.playMap;
$('steps').value = S.steps; $('maxTiles').value = S.maxTiles; $('soft').value = S.soft;
loadSnapshots().then(renderRows).catch(e => ui.status(`Server not reachable: ${e.message}`));
gptHealth().then(() => genStatus('MIDI-GPT ready.')).catch(e => genStatus(e.message, 'err'));
