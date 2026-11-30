// Sidebar panels shared by every page that plays music (Player, Draw): transport, note mapping
// and outputs. Each panel renders its own markup into a host element and wires it to a shared
// settings object S (plain JSON, persisted by the page).
import { SCALES, NOTE_NAMES, noteName } from '../music/notes.js';
import { SynthOutput } from '../outputs/synth.js';
import { MidiOutput } from '../outputs/midi.js';
import { OscOutput } from '../outputs/osc.js';

const $ = id => document.getElementById(id);

export const DEFAULTS = {
  bpm: 110, bars: 4, scale: 'minor pentatonic', root: 9, lo: 45, hi: 81, grid: 4, length: 0.5,
  synth: true, volume: 0.8, midi: false, midiPort: null, osc: false, oscHost: '127.0.0.1', oscPort: 9000,
};

// ---------- transport ----------
export function transportPanel(host, S, persist, transport, { onChange, onToggle } = {}) {
  host.innerHTML = `
    <div class="row transport">
      <button id="play" class="btn primary" type="button">▶ Play</button>
      <label class="inline">BPM <input id="bpm" type="number" min="30" max="300"></label>
      <label class="inline">Bars
        <select id="bars"><option>1</option><option>2</option><option>4</option><option>8</option></select>
      </label>
    </div>
    <div class="meta" id="noteCount"></div>`;
  const set = on => {
    if (on) transport.start(); else transport.stop();
    $('play').textContent = on ? '■ Stop' : '▶ Play';
    onToggle && onToggle(on);
  };
  $('play').onclick = () => set(!transport.playing);
  document.addEventListener('keydown', e => {
    if (e.code !== 'Space' || ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    e.preventDefault(); set(!transport.playing);
  });
  const tempo = () => {
    S.bpm = Math.max(30, Math.min(300, Number($('bpm').value) || 110));
    S.bars = Number($('bars').value);
    transport.setTempo(S.bpm, S.bars); persist(); onChange && onChange();
  };
  $('bpm').onchange = tempo; $('bars').onchange = tempo;
  $('bpm').value = S.bpm; $('bars').value = S.bars; transport.setTempo(S.bpm, S.bars);
  return { setPlaying: set, status: text => { $('noteCount').textContent = text; } };
}

// ---------- notes: scale, range, grid, length ----------
export function notesPanel(host, S, persist, onChange, { length = true } = {}) {
  host.innerHTML = `
    <h2>Notes</h2>
    <div class="grid2b">
      <label>Scale <select id="scale">${Object.keys(SCALES).map(k => `<option>${k}</option>`).join('')}</select></label>
      <label>Root <select id="root">${NOTE_NAMES.map((n, i) => `<option value="${i}">${n}</option>`).join('')}</select></label>
      <label>Low <input id="lo" type="number" min="0" max="127"><small id="loName"></small></label>
      <label>High <input id="hi" type="number" min="0" max="127"><small id="hiName"></small></label>
      <label>Grid
        <select id="grid">
          <option value="0">free</option><option value="1">1/4</option><option value="2">1/8</option>
          <option value="4">1/16</option><option value="8">1/32</option>
        </select>
      </label>
      <label ${length ? '' : 'hidden'}>Length
        <select id="length">
          <option value="0.25">1/16</option><option value="0.5">1/8</option><option value="1">1/4</option>
          <option value="2">1/2</option><option value="4">1 bar</option>
        </select>
      </label>
    </div>`;
  const sync = () => {
    $('scale').value = S.scale; $('root').value = S.root; $('lo').value = S.lo; $('hi').value = S.hi;
    $('grid').value = S.grid; $('length').value = S.length;
    $('loName').textContent = noteName(S.lo); $('hiName').textContent = noteName(S.hi);
  };
  for (const id of ['scale', 'root', 'lo', 'hi', 'grid', 'length']) {
    $(id).onchange = () => {
      S.scale = $('scale').value; S.root = Number($('root').value);
      S.grid = Number($('grid').value); S.length = Number($('length').value);
      let lo = Math.max(0, Math.min(127, Number($('lo').value) || 0));
      let hi = Math.max(0, Math.min(127, Number($('hi').value) || 0));
      if (hi < lo) [lo, hi] = [hi, lo];
      S.lo = lo; S.hi = hi;
      sync(); persist(); onChange();
    };
  }
  sync();
}

// ---------- outputs: built-in synth, MIDI, OSC ----------
export function outputsPanel(host, S, persist) {
  host.innerHTML = `
    <h2>Outputs</h2>
    <div class="out">
      <label class="check"><input type="checkbox" id="synthOn"> Built-in synth</label>
      <input type="range" id="volume" min="0" max="1" step="0.01" title="volume">
    </div>
    <div class="out">
      <label class="check"><input type="checkbox" id="midiOn"> MIDI out</label>
      <select id="midiPort" disabled><option>—</option></select>
      <div class="status" id="midiStatus"></div>
    </div>
    <div class="out">
      <label class="check"><input type="checkbox" id="oscOn"> OSC out</label>
      <div class="grid2c">
        <input id="oscHost" title="OSC host" placeholder="127.0.0.1">
        <input id="oscPort" type="number" title="OSC port" placeholder="9000">
      </div>
      <div class="row"><button id="oscTest" class="btn ghost small" type="button">Send test note</button></div>
      <div class="status" id="oscStatus"></div>
    </div>`;

  const statusText = s => ({
    off: '',
    connecting: 'Connecting to bridge…',
    connected: `Bridge connected → OSC ${S.oscHost}:${S.oscPort}`,
    'bridge not running': 'Bridge not running. Start bridge/osc_bridge.py (see README).',
  }[s] || s);
  const synth = new SynthOutput(), midi = new MidiOutput();
  const osc = new OscOutput({ onStatus: s => { $('oscStatus').textContent = statusText(s); } });

  $('synthOn').onchange = e => { synth.enabled = S.synth = e.target.checked; persist(); };
  $('volume').oninput = e => { S.volume = Number(e.target.value); synth.setVolume(S.volume); persist(); };

  async function enableMidi(on) {
    midi.enabled = S.midi = on; persist();
    $('midiPort').disabled = !on;
    if (!on) { $('midiStatus').textContent = ''; return; }
    try {
      const ports = await midi.init();
      $('midiPort').innerHTML = ports.length
        ? ports.map(p => `<option value="${p.id}">${p.name}</option>`).join('')
        : '<option value="">no MIDI outputs found</option>';
      const pick = ports.find(p => p.id === S.midiPort) || ports[0];
      if (pick) { $('midiPort').value = pick.id; midi.select(pick.id); }
      $('midiStatus').textContent = ports.length ? 'Ready.' : 'No outputs. On a Mac, enable the IAC Driver in Audio MIDI Setup.';
    } catch (err) {
      $('midiStatus').textContent = err.message;
      $('midiStatus').className = 'status err';
    }
  }
  $('midiOn').onchange = e => enableMidi(e.target.checked);
  $('midiPort').onchange = e => { midi.select(e.target.value); S.midiPort = e.target.value; persist(); };

  const retarget = () => {
    S.oscHost = $('oscHost').value.trim() || '127.0.0.1';
    S.oscPort = Number($('oscPort').value) || 9000;
    persist();
    osc.configure({ host: S.oscHost, port: S.oscPort });
    if (osc.connected) $('oscStatus').textContent = statusText('connected');
  };
  $('oscOn').onchange = e => { S.osc = e.target.checked; persist(); osc.target = { host: S.oscHost, port: S.oscPort }; osc.setEnabled(S.osc); };
  $('oscHost').onchange = retarget; $('oscPort').onchange = retarget;
  $('oscTest').onclick = () => {
    if (!osc.connected) { $('oscStatus').textContent = 'Turn on OSC out and start the bridge first.'; return; }
    osc.msg('/note', 60, 100, 300, 1);
    $('oscStatus').textContent = `Sent /note 60 100 300 1 → ${S.oscHost}:${S.oscPort}`;
  };

  $('synthOn').checked = synth.enabled = S.synth; $('volume').value = S.volume; synth.setVolume(S.volume);
  $('oscHost').value = S.oscHost; $('oscPort').value = S.oscPort;
  if (S.midi) { $('midiOn').checked = true; enableMidi(true); }
  if (S.osc) { $('oscOn').checked = true; osc.target = { host: S.oscHost, port: S.oscPort }; osc.setEnabled(true); }
  return { synth, midi, osc, list: [synth, midi, osc] };
}

// ---------- animation loop: redraw while playing, stream /phase over OSC ----------
export function animate(transport, osc, redraw, busy = () => false) {
  let lastPhase = 0;
  (function frame() {
    if (transport.playing || busy()) {
      redraw();
      const now = performance.now();
      if (transport.playing && osc.enabled && now - lastPhase > 50) {
        osc.msg('/phase', +transport.phase.toFixed(4)); lastPhase = now;
      }
    }
    requestAnimationFrame(frame);
  })();
}

// ---------- scanner: kind, start side, flip, reset ----------
const HINTS = {
  linear: 'Playhead sweeps left → right. Time = x, pitch = height.',
  quad: 'Drag the 4 corners. The playhead runs from the start side (orange) to the opposite side.',
  circle: 'Drag the centre to move, the side handles to stretch. Time = angle from 12 o\'clock, pitch = distance from the centre.',
};
export function scannerPanel(host, S, persist, { onKind, onStart, onFlip, onReset }) {
  host.innerHTML = `
    <h2>Scanner</h2>
    <div class="seg" id="scanner">
      <button type="button" data-k="linear">Linear</button>
      <button type="button" data-k="quad">Quad</button>
      <button type="button" data-k="circle">Circle</button>
    </div>
    <label id="startWrap">Start side
      <select id="start"><option value="0">1</option><option value="1">2</option><option value="2">3</option><option value="3">4</option></select>
    </label>
    <div class="row">
      <label class="check"><input type="checkbox" id="flip"> Flip pitch</label>
      <button id="resetShape" class="btn ghost small" type="button">Reset shape</button>
    </div>
    <p class="hint" id="scannerHint"></p>`;
  host.querySelectorAll('#scanner button').forEach(b => b.onclick = () => { S.scanner = b.dataset.k; persist(); onKind(); });
  $('start').onchange = e => onStart(Number(e.target.value));
  $('flip').onchange = e => { S.flip = e.target.checked; persist(); onFlip(); };
  $('resetShape').onclick = onReset;
  $('flip').checked = S.flip;
  // call after a scanner is (re)made
  return function show(scanner) {
    if (S.scanner === 'quad') $('start').value = scanner.start;
    $('startWrap').hidden = S.scanner !== 'quad';
    $('scannerHint').textContent = HINTS[S.scanner] || '';
    host.querySelectorAll('#scanner button').forEach(b => b.classList.toggle('on', b.dataset.k === S.scanner));
  };
}
