// The Sound column of the Global window: options for how the map plays, saved in this browser.
//   Follow     freeze (hold the sound while you look around), response (how fast values follow)
//   Biomes     follow the map, or solo a biome preset (a point in axis space); a trim per axis
//   Time       tempo ×½ / ×1 / ×2, event density
//   Palettes   which instruments play (palettes.js): follow the map, one palette, or your own mix;
//              the sliders show the mix as it merges, and dragging one makes the mix yours
//   Mix        a level per group of sounds (sent as /mix/*), and tape wobble

import { AXES, PRESETS } from './soundscape.js';
import { MIX, DEFAULT_OPTIONS } from './live.js';
import { PALETTES } from './palettes.js';
import { ALL } from './focus.js';

const KEY = 'cityscape.sound';

// called with the palettes' shares whenever the Global window updates
export let showMix = () => {};

export function loadOptions() {
  const o = structuredClone(DEFAULT_OPTIONS);
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (saved.rev !== o.rev) { delete saved.focus; delete saved.air; saved.rev = o.rev; }
    Object.assign(o, saved, { trims: { ...o.trims, ...saved.trims }, mix: { ...o.mix, ...saved.mix }, notes: { ...o.notes, ...saved.notes } });
  } catch { /* private window or blocked storage: defaults */ }
  return o;
}

export function saveOptions(o) {
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* not kept, that's fine */ }
}

export function buildSoundPanel(parent, o, changed) {
  const col = document.createElement('div');
  col.className = 'gcol sound';
  parent.prepend(col);
  const done = () => { saveOptions(o); changed(); };

  const h = (text) => { const e = document.createElement('h4'); e.textContent = text; col.appendChild(e); };
  const row = (label, input, out) => {
    const r = document.createElement('label');
    r.className = 'srow';
    r.innerHTML = `<span class="glab">${label}</span>`;
    r.appendChild(input);
    if (out) r.appendChild(out);
    col.appendChild(r);
    return r;
  };
  const slider = (label, min, max, step, get, set, fmt = (v) => v.toFixed(2), color) => {
    const i = document.createElement('input');
    Object.assign(i, { type: 'range', min, max, step, value: get() });
    if (color) i.style.accentColor = color;
    const out = document.createElement('span');
    out.className = 'gval';
    out.textContent = fmt(get());
    i.addEventListener('input', () => { set(+i.value); out.textContent = fmt(+i.value); done(); });
    row(label, i, out);
    return i;
  };

  h('Sound');
  const pal = document.createElement('select');
  pal.className = 'blend';
  pal.innerHTML = `<option value="map">Follow the map</option><option value="mine">My mix</option>${Object.entries(PALETTES).map(([k, p]) => `<option value="${k}">Go to: ${p.label}</option>`).join('')}`;
  pal.value = o.blend;
  let mix = {};                    // the shares playing now
  const bars = {};
  const mine = () => { o.blend = pal.value = 'mine'; o.blendMix = { ...mix }; };
  pal.addEventListener('change', () => { if (pal.value === 'mine') mine(); else o.blend = pal.value; done(); });
  row('Palettes', pal);
  for (const [k, p] of Object.entries(PALETTES)) {
    const i = Object.assign(document.createElement('input'), { type: 'range', min: 0, max: 1, step: 0.01, value: o.blend === 'mine' ? o.blendMix[k] || 0 : 0 });
    i.style.accentColor = '#a6bd9f';
    const out = document.createElement('span');
    out.className = 'gval';
    i.addEventListener('input', () => { if (o.blend !== 'mine') mine(); o.blendMix[k] = +i.value; done(); });
    row(p.label, i, out).title = `On the map: ${p.where}. Drag to make your own mix.`;
    bars[k] = { i, out };
  }
  showMix = (m) => {
    mix = m;
    for (const k in bars) {
      if (o.blend !== 'mine') bars[k].i.value = m[k];
      const t = `${Math.round(m[k] * 100)}%`;
      if (bars[k].out.textContent !== t) bars[k].out.textContent = t;
    }
  };
  slider('Merge time', 500, 30000, 500, () => o.blendTime, (v) => { o.blendTime = v; }, (v) => `${(v / 1000).toFixed(1)} s`);
  slider('Layers at once', 3, ALL, 1, () => o.focus, (v) => { o.focus = v; }, (v) => (v >= ALL ? 'all' : String(v)));
  slider('Air', 0, 1, 0.05, () => o.air, (v) => { o.air = v; });
  slider('Response', 50, 3000, 10, () => o.response, (v) => { o.response = v; }, (v) => `${(v / 1000).toFixed(2)} s`);

  const solo = document.createElement('select');
  solo.innerHTML = '<option value="">Follow the map</option>' + Object.entries(PRESETS).map(([k, p]) => `<option value="${k}">Solo: ${p.label}</option>`).join('');
  solo.value = o.solo;
  solo.addEventListener('change', () => { o.solo = solo.value; done(); });
  row('Biome', solo);
  h('Axis trims (push the map one way)');
  for (const [k, label] of AXES) {
    slider(label, 0, 2, 0.05, () => o.trims[k] ?? 1, (v) => { o.trims[k] = v; }, (v) => `×${v.toFixed(2)}`, '#b5a9c9');
  }

  const tm = document.createElement('select');
  tm.innerHTML = [[0.5, '×½ (half time)'], [1, '×1'], [2, '×2 (double time)']].map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
  tm.value = String(o.tempoMul);
  tm.addEventListener('change', () => { o.tempoMul = +tm.value; done(); });
  row('Tempo', tm);
  slider('Event density', 0.25, 2, 0.05, () => o.density, (v) => { o.density = v; }, (v) => `×${v.toFixed(2)}`);

  h('Mix');
  for (const [k, label] of MIX.filter(([k]) => k !== 'master')) {   // master: the volume at the top
    slider(label, 0, k === 'master' ? 1 : 1.5, 0.01, () => o.mix[k], (v) => { o.mix[k] = v; });
  }

  const reset = document.createElement('button');
  reset.className = 'greset';
  reset.textContent = 'Reset sound options';
  reset.addEventListener('click', () => {
    const d = structuredClone(DEFAULT_OPTIONS);
    for (const k of Object.keys(o)) delete o[k];
    Object.assign(o, d);
    saveOptions(o);
    col.remove();
    buildSoundPanel(parent, o, changed);
    changed();
  });
  col.appendChild(reset);
  return col;
}
