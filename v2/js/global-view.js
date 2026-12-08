// The Global window: every global value as a bar (0-1) for the current view, with a band showing
// the range it has taken so far while you move around; then what the soundscape makes of them:
// the axes, the level of every sound layer, and the controls (soundscape.js). Land bars also show
// a tick per source (ESA, Esri, OSM). Hover a bar for how it is measured or made.
// The bar at the top has the simple audio controls: play / stop, volume, mute, freeze.

import { DATA, noteName } from './global.js';
import { AXES, LAYERS, CONTROLS } from './soundscape.js';
import { PALETTE } from './palette.js';
import { offIn } from './palettes.js';
import { showMix } from './sound-panel.js';

const LAND_COLOR = { water: PALETTE.water, trees: PALETTE.trees, grass: PALETTE.grass, crops: PALETTE.crops, built: PALETTE.built, bare: PALETTE.bare, snow: PALETTE.snow, wetland: PALETTE.wetland };
const SRC = { esa: 'E', esri: 'R', osm: 'O' };

export function buildGlobalView(root, { onSend, onReset, options, onOption }) {
  const ranges = new Map();
  const rows = new Map();
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  root.innerHTML = `
    <div class="gbar">
      <b class="gtitle">Global</b>
      <span class="transport">
        <button class="tplay" title="Play / stop the soundscape (space)"></button>
        <label title="Volume">🔈<input class="tvol" type="range" min="0" max="1" step="0.01"></label>
        <button class="tmute" title="Mute">Mute</button>
        <label class="tfreeze" title="Hold the sound while you look around"><input type="checkbox"> Freeze</label>
      </span>
      <span class="gplace"></span>
      <label class="gsend" title="Also send everything as OSC (needs serve.py) to city.pd, Max, Ableton…"><input type="checkbox"> Send OSC</label>
      <span class="gosc dim"></span>
      <button class="greset" title="Forget the ranges seen so far">Reset ranges</button>
      <span class="gstatus dim"></span>
    </div>
    <div class="gbody"></div>`;
  const body = root.querySelector('.gbody');
  const placeEl = root.querySelector('.gplace');

  // the soundscape: axes (and what it sounds like), layer levels, controls (and the key)
  const col = (title, cls) => {
    const c = document.createElement('div');
    c.className = `gcol drone ${cls || ''}`;
    c.innerHTML = `<h4>${title}</h4>`;
    body.appendChild(c);
    return c;
  };
  const axesCol = col('Axes', 'axes');
  const like = document.createElement('div');
  like.className = 'gmusic like';
  axesCol.appendChild(like);
  for (const [key, label, formula] of AXES) axesCol.appendChild(row(`axis:${key}`, label, `= ${formula}`, '#b5a9c9'));
  const layerCol = col('Sound layers', 'layers');
  for (const [key, label, formula] of LAYERS) layerCol.appendChild(row(`layer:${key}`, label, `= ${formula}`, '#a6bd9f'));
  const ctrlCol = col('Controls', 'ctrls');
  for (const [key, label, formula] of CONTROLS) ctrlCol.appendChild(row(`drone:${key}`, label, `= ${formula}`, '#9fbac6'));
  const music = document.createElement('div');
  music.className = 'gmusic';
  ctrlCol.appendChild(music);

  const groups = {};
  for (const [group, key, label, how] of DATA) {
    if (!groups[group]) {
      groups[group] = document.createElement('div');
      groups[group].className = 'gcol';
      groups[group].innerHTML = `<h4>${group}</h4>`;
      body.appendChild(groups[group]);
    }
    groups[group].appendChild(row(`map:${key}`, label, how, LAND_COLOR[key] || '#9fb0c3'));
  }
  function row(id, label, how, color) {
    const r = document.createElement('div');
    r.className = 'grow';
    r.title = how;
    r.innerHTML = `<span class="glab">${esc(label)}</span><span class="gtrack"><span class="grange"></span><span class="gfill" style="background:${color}"></span><span class="gticks"></span></span><span class="gval">—</span>`;
    rows.set(id, { row: r, how, range: r.querySelector('.grange'), fill: r.querySelector('.gfill'), ticks: r.querySelector('.gticks'), val: r.querySelector('.gval') });
    return r;
  }

  function set(id, v, ticks) {
    const el = rows.get(id);
    if (!el) return;
    const [lo, hi] = ranges.get(id) || [v, v];
    const r = [Math.min(lo, v), Math.max(hi, v)];
    ranges.set(id, r);
    // write to the page only what changed (this runs ~20 times a second)
    const w = `${(v * 100).toFixed(1)}%`;
    if (el.w !== w) { el.fill.style.width = w; el.w = w; }
    const rr = `${(r[0] * 100).toFixed(1)}|${((r[1] - r[0]) * 100).toFixed(1)}`;
    if (el.rr !== rr) { el.range.style.left = `${(r[0] * 100).toFixed(1)}%`; el.range.style.width = `${((r[1] - r[0]) * 100).toFixed(1)}%`; el.rr = rr; }
    const t = el.off ? 'off' : v.toFixed(2);
    if (el.t !== t) { el.val.textContent = t; el.t = t; }
    const tk = ticks && Math.max(...Object.values(ticks)) > 0.01 ? Object.entries(ticks).map(([s, x]) => `<i style="left:${(x * 100).toFixed(1)}%" title="${s}: ${x.toFixed(2)}">${SRC[s]}</i>`).join('') : '';
    if (el.tk !== tk) { el.ticks.innerHTML = tk; el.tk = tk; }
  }

  // layers the chosen palettes leave out: dimmed, "off" instead of a number, and where they do play
  let palette = null;
  function showPalette() {
    const off = LAYERS.map(([key]) => offIn(key, options)), now = `${options.blend}|${off.map((x) => +!!x).join('')}`;
    if (now === palette) return;
    palette = now;
    for (const [i, [key]] of LAYERS.entries()) {
      const el = rows.get(`layer:${key}`), on = off[i];
      ranges.delete(`layer:${key}`);       // the range seen with another palette no longer applies
      el.off = !!on;
      el.t = null;
      el.row.classList.toggle('off', el.off);
      el.row.title = on ? `${el.how}\nOff in the palettes you chose. Plays in: ${on.join(', ')}` : el.how;
    }
  }

  root.querySelector('.gsend input').addEventListener('change', (e) => onSend(e.target.checked));

  // transport: play / stop, volume, mute, freeze (all saved with the Sound options)
  const play = root.querySelector('.tplay'), vol = root.querySelector('.tvol'), mute = root.querySelector('.tmute');
  const freeze = root.querySelector('.tfreeze input');
  const showTransport = () => {
    play.textContent = options.playing ? '■ Stop' : '▶ Play';
    play.classList.toggle('on', options.playing);
    vol.value = options.muted ? 0 : options.mix.master;
    mute.classList.toggle('on', !!options.muted);
    freeze.checked = options.freeze;
  };
  play.addEventListener('click', () => { options.playing = !options.playing; onOption(); showTransport(); });
  vol.addEventListener('input', () => { options.mix.master = +vol.value; options.muted = false; onOption(); showTransport(); });
  mute.addEventListener('click', () => { options.muted = !options.muted; onOption(); showTransport(); });
  freeze.addEventListener('change', () => { options.freeze = freeze.checked; onOption(); });
  showTransport();
  root.querySelector('.greset').addEventListener('click', () => { ranges.clear(); onReset(); });

  return {
    status(text) { root.querySelector('.gstatus').textContent = text; },
    osc(text) { root.querySelector('.gosc').textContent = text; },
    showTransport,
    show(m, dr) {
      showPalette();
      showMix(dr.mix);
      for (const [, key] of DATA) {
        const ticks = key in LAND_COLOR ? Object.fromEntries(Object.entries(m.perSource).map(([s, x]) => [s, x[key]])) : null;
        set(`map:${key}`, m.data[key], ticks);
      }
      for (const [key] of AXES) set(`axis:${key}`, dr.axes[key]);
      for (const [key] of LAYERS) set(`layer:${key}`, dr.layers[key]);
      for (const [key] of CONTROLS) set(`drone:${key}`, dr.controls[key]);
      const likeHtml = `<b>Sounds like</b> ${dr.near.slice(0, 3).map(([, label, dist], i) => `${i ? '<span class="dim">' : ''}${label}${i ? '</span>' : ''}`).join(' · ')}`;
      if (like.dataset.html !== likeHtml) { like.innerHTML = likeHtml; like.dataset.html = likeHtml; }
      const place = `${m.place ? m.place + ' · ' : ''}${m.lat.toFixed(3)}°, ${m.lon.toFixed(3)}°`;
      if (placeEl.textContent !== place) placeEl.textContent = place;
      root.querySelector('.gstatus').textContent = m.cellMetres ? `cell ${m.cellMetres >= 1000 ? (m.cellMetres / 1000).toFixed(1) + ' km' : Math.round(m.cellMetres) + ' m'}` : '';
      const html = `
        <div><b>Key</b> ${noteName(60 + dr.root).replace(/\d+$/, '')} ${dr.modeName} <span class="dim">(root from longitude; mode by a vote of the axes)</span></div>
        <div><b>Chord</b> ${dr.notes.map(noteName).join(' · ')} <span class="dim">(root, fifth, third and colour tone; octave from register)</span></div>
        <div><b>Tempo</b> ${Math.round(dr.tempo)} BPM <span class="dim">(55 + 85 × energy)</span></div>`;
      if (music.dataset.html !== html) { music.innerHTML = html; music.dataset.html = html; }
    },
  };
}
