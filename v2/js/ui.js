// The side panel (built with p5's DOM functions): the imagery switch, each region source
// with its on/off switch, fill or outline, opacity and a legend whose classes can be
// turned off one by one, and what every visible source says is under the cursor.

import { PALETTE } from './palette.js';
import { View } from './view.js';

export function buildPanel(p, { imagery, regions }) {
  const panel = p.select('#panel');

  const top = p.createDiv().parent(panel).class('row');
  switchBox(p, top, imagery.name, imagery.on, (on) => { imagery.on = on; });
  p.createSpan(imagery.detail).parent(top).class('detail');

  p.createElement('h2', 'Regions').parent(panel);
  const notes = new Map();
  for (const L of regions) {
    const box = p.createDiv().parent(panel).class('source');
    if (!L.on) box.addClass('off');

    const head = p.createDiv().parent(box).class('row');
    switchBox(p, head, L.name, L.on, (on) => { L.on = on; box.toggleClass('off'); });
    p.createSpan(L.detail).parent(head).class('detail');

    const controls = p.createDiv().parent(box).class('controls');
    const seg = p.createDiv().parent(controls).class('seg');
    const buttons = ['fill', 'outline'].map((style) => {
      const b = p.createButton(style === 'fill' ? 'Fill' : 'Outline').parent(seg);
      if (L.style === style) b.addClass('on');
      b.mouseClicked(() => {
        L.style = style;
        L.version++;
        buttons.forEach((x) => x.removeClass('on'));
        b.addClass('on');
      });
      return b;
    });
    const slider = p.createSlider(0, 100, Math.round(L.opacity * 100), 1).parent(controls).class('opacity');
    slider.input(() => { L.opacity = slider.value() / 100; });

    const legend = p.createDiv().parent(box).class('legend');
    for (const c of L.classes) {
      const chip = p.createSpan(c.name).parent(legend).class('chip');
      chip.style('--c', PALETTE[c.key]);
      chip.attribute('title', 'Click to hide or show');
      if (L.hidden.has(c.key)) chip.addClass('hidden');
      chip.mouseClicked(() => {
        if (L.hidden.has(c.key)) L.hidden.delete(c.key); else L.hidden.add(c.key);
        chip.toggleClass('hidden');
        L.version++;
      });
    }
    notes.set(L, p.createDiv('').parent(box).class('note'));
  }

  p.createElement('h2', 'Under the cursor').parent(panel);
  p.createP('Click the map to inspect a point: everything every source knows about it.').parent(panel).class('hint');
  const hover = p.createDiv('').parent(panel).id('hover');
  const status = p.select('#status');
  const shown = new Map();
  const set = (el, html) => { if (shown.get(el) !== html) { shown.set(el, html); el.html(html); } };

  return {
    // called every frame with the view, the cursor's world position (or null) and each layer's pick
    update(view, cursor, picks) {
      for (const L of regions) {
        let note = '';
        if (L.on && view.zoom < L.minZoom - 0.5) note = `Zoom in to see this source (zoom ${L.minZoom}+).`;
        else if (L.on && L.loading) note = 'Loading…';
        set(notes.get(L), note);
      }

      const rows = regions.filter((L) => L.on).map((L) => {
        const r = picks.get(L);
        let what = '<span class="dim">nothing</span>';
        if (!cursor || !r) what = '<span class="dim">—</span>';
        else if (r.zoomIn) what = '<span class="dim">zoom in to see</span>';
        else if (r.loading) what = '<span class="dim">loading…</span>';
        else if (Array.isArray(r.item)) {
          // OpenStreetMap: every feature under the cursor, top first
          what = r.item.slice(0, 4).map((f) => `<span class="line"><i style="--c:${PALETTE[f.key]}"></i>${escapeHtml(f.title)}`
            + (f.name ? ` <span class="dim">· ${escapeHtml(f.name)}</span>` : '') + '</span>').join('')
            + (r.item.length > 4 ? `<span class="dim">+ ${r.item.length - 4} more (click to inspect)</span>` : '');
        } else if (r.item) {
          what = `<i style="--c:${PALETTE[r.item.key]}"></i>${escapeHtml(r.item.name)}`;
        }
        return `<div><b>${L.name}</b><span>${what}</span></div>`;
      });
      set(hover, rows.join('') || '<span class="dim">Turn on a region source.</span>');

      const wy = cursor ? cursor[1] : view.cy, wx = cursor ? cursor[0] : view.cx;
      const lat = View.yToLat(wy), lon = View.xToLon(wx);
      const mpp = view.metresPerPixel(wy);
      set(status, `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? 'E' : 'W'}`
        + ` · zoom ${view.zoom.toFixed(1)} · ${mpp >= 1000 ? (mpp / 1000).toFixed(1) + ' km' : Math.round(mpp) + ' m'} per pixel`);
    },
  };
}

// a checkbox styled as a switch
function switchBox(p, parent, label, on, changed) {
  const cb = p.createCheckbox(label, on).parent(parent).class('switch');
  cb.changed(() => changed(cb.checked()));
  return cb;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
