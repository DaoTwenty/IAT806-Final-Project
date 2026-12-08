// The inspector: click a point on the map to see everything every source knows about it.
//   Imagery        the pixel's colour
//   ESA WorldCover the class, and how many Sentinel-1 / Sentinel-2 observations it was made from
//   Esri / IO      the class in every year from 2017 on
//   OpenStreetMap  every feature there (areas it is inside, nearby lines and points), all properties
// Each source is asked directly, so this works even when its layer is switched off.

import { View } from './view.js';
import { PALETTE } from './palette.js';
import { worldcoverPoint, esriHistory } from './sources.js';

export function makeInspector(p, layers) {
  const box = p.select('#inspector');
  const [esa, esri, osm] = layers.regions;
  let token = 0, state = null;

  box.elt.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });

  function close() {
    token++;
    state = null;
    box.addClass('hidden');
  }

  function render() {
    if (!state) return;
    const { lat, lon, view } = state;
    const mpp = view.metresPerPixel(state.wy);
    let h = `<header><b>${fmt(lat, 'N', 'S')}, ${fmt(lon, 'E', 'W')}</b><button data-close title="Close">×</button></header>`;
    h += `<div class="meta">zoom ${view.zoom.toFixed(1)} · ${mpp >= 1000 ? (mpp / 1000).toFixed(1) + ' km' : Math.round(mpp) + ' m'} per pixel · `
      + `<a href="https://www.openstreetmap.org/#map=18/${lat.toFixed(6)}/${lon.toFixed(6)}" target="_blank" rel="noopener">OpenStreetMap ↗</a></div>`;

    // imagery
    h += `<section><h3>${esc(layers.imagery.name)}</h3>`;
    const im = state.imagery;
    h += im?.rgb ? `<div><i style="--c:rgb(${im.rgb.join(',')})"></i>RGB ${im.rgb.join(', ')}</div>` : '<div class="dim">not loaded here (turn the imagery on)</div>';
    h += '</section>';

    // elevation (or depth)
    const el = state.elev;
    h += `<section><h3>Elevation (AWS Terrain Tiles)</h3><div>${el?.name ? esc(el.name) : '<span class="dim">not loaded here yet</span>'}</div></section>`;

    // ESA WorldCover
    h += '<section><h3>ESA WorldCover 2021</h3>';
    const w = state.esa;
    if (w === 'loading') h += '<div class="dim">asking…</div>';
    else if (w instanceof Error) h += `<div class="dim">${esc(w.message)}</div>`;
    else if (!w) h += '<div class="dim">no data here</div>';
    else {
      const c = esa.byValue.get(w.cls);
      h += `<div>${swatch(c?.key)}${esc(c?.name || 'class ' + w.cls)}</div>`
        + table([
          ['Sentinel-1 observations', w.s1],
          ['Sentinel-2 observations', w.s2],
          ['Sentinel-2 observations lost to clouds', `${w.invalid} %`],
          ['Tile', w.tile],
        ]);
    }
    h += '</section>';

    // Esri / Impact Observatory, every year
    h += `<section><h3>${esc(esri.name)}, every year</h3>`;
    const hist = state.esri;
    if (hist === 'loading') h += '<div class="dim">asking…</div>';
    else if (hist instanceof Error) h += `<div class="dim">${esc(hist.message)}</div>`;
    else if (!hist.length) h += '<div class="dim">no data here</div>';
    else {
      h += '<div class="years">' + hist.map(({ year, value }) => {
        const c = esri.byValue.get(value);
        return `<span title="${year}: ${esc(c?.name || 'no data')}"><i style="--c:${c ? PALETTE[c.key] : 'transparent'}"></i>${String(year).slice(2)}</span>`;
      }).join('') + '</div>';
      h += '<div class="runs">' + runs(hist).map(({ from, to, value }) => {
        const c = esri.byValue.get(value);
        return `<div>${from === to ? from : `${from}–${to}`}: ${swatch(c?.key)}${esc(c?.name || 'no data')}</div>`;
      }).join('') + '</div>';
    }
    h += '</section>';

    // OpenStreetMap
    const feats = state.osm;
    h += `<section><h3>OpenStreetMap${Array.isArray(feats) ? ` · ${feats.length} feature${feats.length === 1 ? '' : 's'}` : ''}</h3>`;
    if (feats === 'loading') h += '<div class="dim">loading…</div>';
    else if (feats instanceof Error) h += `<div class="dim">${esc(feats.message)}</div>`;
    else if (!feats.length) h += '<div class="dim">nothing here</div>';
    else {
      h += feats.map((f, i) => `<details${i < 3 ? ' open' : ''}><summary>${swatch(f.key)}${esc(f.title)}`
        + `${f.name ? ` <span class="dim">· ${esc(f.name)}</span>` : ''}</summary>`
        + table([['geometry', f.geometry], ['layer', f.layer], ...f.props]) + '</details>').join('');
    }
    h += '</section>';

    box.html(h);
  }

  return {
    get point() { return state && [state.wx, state.wy]; },
    close,
    open(view, wx, wy) {
      const my = ++token;
      const at = { zoom: view.zoom, cx: view.cx, cy: view.cy };   // the view at the time of the click
      const v = Object.assign(Object.create(Object.getPrototypeOf(view)), view, at);
      const lat = View.yToLat(wy), lon = View.xToLon(wx);
      const pick = layers.imagery.pick(view, wx, wy);
      const elevPick = layers.elevation ? layers.elevation.pick(view, wx, wy) : null;
      state = { wx, wy, lat, lon, view: v, imagery: pick?.item, elev: elevPick?.item, esa: 'loading', esri: 'loading', osm: 'loading' };
      box.removeClass('hidden');
      render();
      const set = (k) => (val) => { if (my === token) { state[k] = val; render(); } };
      const fail = (k) => (err) => set(k)(err instanceof Error ? err : new Error(String(err)));
      worldcoverPoint(lon, lat).then(set('esa'), fail('esa'));
      esriHistory(lon, lat).then(set('esri'), fail('esri'));
      osm.featuresAt(v, wx, wy).then(set('osm'), fail('osm'));
    },
  };
}

// consecutive years with the same class
function runs(hist) {
  const out = [];
  for (const { year, value } of hist) {
    const last = out[out.length - 1];
    if (last && last.value === value && last.to === year - 1) last.to = year;
    else out.push({ from: year, to: year, value });
  }
  return out;
}

function table(rows) {
  return '<table>' + rows.filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('') + '</table>';
}

function swatch(key) { return key ? `<i style="--c:${PALETTE[key]}"></i>` : ''; }
function fmt(v, pos, neg) { return `${Math.abs(v).toFixed(5)}° ${v >= 0 ? pos : neg}`; }
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
