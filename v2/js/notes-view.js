// The Notes column of the Global window: the notes the sweep reads from the map, as a small piano
// roll moving with the playhead, and their options: on / off, sweep, rhythm source, MIDI output.

import { STREAMS } from './notes.js';
import { noteName } from './global.js';

export function buildNotesView(parent, options, seq, changed) {
  const o = options.notes;
  const col = document.createElement('div');
  col.className = 'gcol notes';
  col.innerHTML = `
    <h4>Notes from the map</h4>
    <div class="nctl">
      <label><input type="checkbox" class="non"> Notes</label>
      <select class="nsweep"><option value="linear">Linear sweep</option><option value="orbit">Orbit sweep</option></select>
      <select class="nrhythm" title="Soft random hits under the notes">
        <option value="map">No drums</option><option value="both">Random drums</option>
      </select>
      <select class="nbars" title="How long the light takes to cross the map"><option value="8">8 bars</option><option value="16">16 bars</option><option value="32">32 bars</option><option value="64">64 bars</option></select>
    </div>
    <div class="nctl">
      <button class="nmidi" title="Send the notes as MIDI from this browser (to Ableton, a synth, …)">MIDI out from the browser…</button>
      <select class="nport" hidden></select>
      <label title="Only for the old Max patch, with Send OSC ticked" hidden><input type="checkbox" class="nmaxmidi"> Also MIDI from Max</label>
    </div>
    <canvas class="nroll" width="300" height="150"></canvas>
    <div class="nlegend">${Object.entries(STREAMS).map(([k, s]) => `<span><i style="--c:${s.color}"></i>${s.label || k} (ch ${s.ch})</span>`).join('')}</div>
    <div class="nnow dim"></div>`;
  parent.appendChild(col);

  const on = col.querySelector('.non'), sweep = col.querySelector('.nsweep'), rhythm = col.querySelector('.nrhythm');
  const midiBtn = col.querySelector('.nmidi'), port = col.querySelector('.nport');
  const roll = col.querySelector('.nroll'), ctx = roll.getContext('2d'), now = col.querySelector('.nnow');
  on.checked = o.on; sweep.value = o.sweep; rhythm.value = o.rhythm === 'map' ? 'map' : 'both';
  const bars = col.querySelector('.nbars');
  bars.value = o.bars;
  bars.addEventListener('change', () => { o.bars = Number(bars.value); changed(); });
  const maxMidi = col.querySelector('.nmaxmidi');
  maxMidi.checked = !!o.maxMidi;
  maxMidi.addEventListener('change', () => { o.maxMidi = maxMidi.checked; changed(); });
  on.addEventListener('change', () => { o.on = on.checked; changed(); });
  sweep.addEventListener('change', () => { o.sweep = sweep.value; changed(); });
  rhythm.addEventListener('change', () => { o.rhythm = rhythm.value; changed(); });

  const fillPorts = () => {
    port.innerHTML = '<option value="">No MIDI output</option>' + seq.outputs.map((x) => `<option value="${x.id}">${x.name}</option>`).join('');
    port.value = seq.outputs.some((x) => x.id === o.midi) ? o.midi : '';
    port.hidden = false;
    midiBtn.hidden = true;
  };
  midiBtn.addEventListener('click', async () => {
    try { await seq.enableMidi(); fillPorts(); } catch (err) { now.textContent = err.message; }
  });
  port.addEventListener('change', () => { o.midi = port.value; changed(); });
  if (o.midi) seq.enableMidi().then(fillPorts).catch(() => {});

  let lastKey = '';
  return {
    // redraw the roll when the plan or the step changed
    draw() {
      const plan = seq.plan;
      const key = `${plan ? plan.count : 0}|${seq.step}|${o.on}`;
      if (key === lastKey) return;
      lastKey = key;
      const W = roll.width, H = roll.height;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fillRect(0, 0, W, H);
      if (!plan || !o.on) return;
      const cw = W / plan.T, rh = (H - 16) / plan.P;
      for (let i = 0; i <= plan.T; i += 16) {
        ctx.fillStyle = i % 64 === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.07)';
        ctx.fillRect(Math.round(i * cw), 0, 1, H);
      }
      for (const evs of plan.steps) {
        for (const e of evs) {
          const x = e.t * cw;
          ctx.fillStyle = STREAMS[e.stream].color;
          ctx.fillRect(x, H - 8 - (e.p + 1) * rh + 1, Math.max(1.5, e.dur * cw - 0.5), Math.max(2, rh - 2));
        }
      }
      ctx.fillStyle = '#fff1d8';
      ctx.fillRect(Math.round((seq.step + 0.5) * cw), 0, 2, H);
      const sounding = seq.recent.filter((e) => performance.now() - e.at < e.durMs + 60).slice(-5);
      now.textContent = sounding.length ? sounding.map((e) => noteName(e.pitch)).join(' · ') : plan.count ? `${plan.count} notes, ${plan.phrases} lines` : 'nothing stands out here: no notes';
    },
  };
}
