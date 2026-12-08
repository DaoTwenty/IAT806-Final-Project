// The score window (a second p5 sketch, at the bottom of the page): every piece of musical data
// the map gives, moving with the playhead.
//   left    the grid as a piano roll: time across, pitch rows up; one data grid as the background,
//           the notes on top (land melodies, line crossings, points), note names and the
//           per-row profiles in the margin, the chord on the right edge
//   middle  the curves (one value per time step), with their value at the playhead and CC number
//   right   (HTML) the musical state, what is sounding now, and the global values

import { PALETTE } from './palette.js';
import { noteName } from './music.js';

const STREAM_NAMES = { melody: 'Land melodies', line: 'Line crossings (drums)', point: 'Points' };

export function makeScore(host, getState) {
  const api = { music: null, gridName: 'Land · Esri', show: { melody: true, line: true, point: true } };

  new p5((p) => {
    p.setup = () => {
      const c = p.createCanvas(host.clientWidth, host.clientHeight);
      c.parent(host);
      p.textFont('Helvetica');
    };
    p.windowResized = () => p.resizeCanvas(host.clientWidth, host.clientHeight);

    p.draw = () => {
      if (p.width !== host.clientWidth || p.height !== host.clientHeight) p.resizeCanvas(host.clientWidth, host.clientHeight);
      p.clear();
      const m = api.music;
      const { step, analyzing } = getState();
      if (!m) {
        p.fill(127, 139, 156); p.noStroke(); p.textSize(12);
        p.text(analyzing ? 'Reading the map…' : 'No sweep yet.', 16, 24);
        return;
      }
      const rollW = Math.floor(p.width * 0.6);
      drawRoll(p, m, api, 12, 4, rollW - 12, p.height - 8, step);
      drawCurves(p, m, rollW + 14, 4, p.width - rollW - 28, p.height - 8, step);
    };
  }, host);

  return api;
}

function drawRoll(p, m, api, x, y, w, h, step) {
  const { T, P } = m;
  const names = 30, profW = 7, gut = names + m.profiles.length * profW + 6;
  const gx = x + gut, gw = w - gut - 10, gy = y + 4, gh = h - 8;
  const cw = gw / T, rh = gh / P;
  const X = (i) => gx + i * cw, Y = (j) => gy + gh - (j + 1) * rh;   // row 0 at the bottom

  // background grid
  const g = m.grids[api.gridName];
  p.noStroke();
  p.fill(255, 255, 255, 8);
  p.rect(gx, gy, gw, gh);
  if (g) {
    for (let i = 0; i < T; i++) for (let j = 0; j < P; j++) {
      const v = g.data[i * P + j];
      if (v === null || v === undefined) continue;
      if (g.type === 'class') { const c = p.color(PALETTE[v] || '#888'); c.setAlpha(110); p.fill(c); }
      else p.fill(255, 255, 255, 20 + 150 * v);
      p.rect(X(i), Y(j), cw + 0.5, rh + 0.5);
    }
  }
  // bar lines every 16 steps, beats every 4
  for (let i = 0; i <= T; i += 4) {
    p.stroke(255, 255, 255, i % 16 === 0 ? 60 : 22);
    p.strokeWeight(1);
    p.line(X(i), gy, X(i), gy + gh);
  }

  // note names and profiles in the margin
  p.noStroke();
  p.textSize(Math.min(9, rh * 0.9));
  p.textAlign(p.RIGHT, p.CENTER);
  const every = rh < 8 ? 2 : 1;
  for (let j = 0; j < P; j += every) {
    p.fill(127, 139, 156);
    p.text(noteName(m.pitchOf(j)), x + names - 3, Y(j) + rh / 2);
  }
  m.profiles.forEach((pr, k) => {
    const px = x + names + k * profW;
    const c = p.color(pr.color);
    for (let j = 0; j < P; j++) {
      c.setAlpha(40 + 215 * pr.data[j]);
      p.fill(c);
      p.rect(px, Y(j) + 0.5, profW - 1.5, rh - 1);
    }
  });

  // notes
  const active = [];
  const on = (n) => step >= n.t && step < n.t + n.dur;
  for (const n of m.notes) {
    if (!api.show[n.stream]) continue;
    const c = p.color(PALETTE[n.key] || '#fff');
    const isOn = on(n);
    if (isOn) active.push(n);
    if (n.stream === 'melody') {
      p.stroke(0, 0, 0, 160); p.strokeWeight(1);
      c.setAlpha(isOn ? 255 : 210); p.fill(c);
      p.rect(X(n.t) + 0.5, Y(n.p) + 0.5, n.dur * cw - 1, rh - 1, 2);
    } else if (n.stream === 'line') {
      p.noStroke(); c.setAlpha(isOn ? 255 : 170); p.fill(c);
      p.rect(X(n.t) + 0.5, Y(n.p) + rh * 0.3, Math.max(2, n.dur * cw - 1), rh * 0.4, 1);
    } else {
      p.stroke(0, 0, 0, 160); p.strokeWeight(1); c.setAlpha(255); p.fill(c);
      const cx = X(n.t) + cw / 2, cy = Y(n.p) + rh / 2, r = Math.min(cw, rh) * (isOn ? 0.75 : 0.5);
      p.quad(cx, cy - r, cx + r, cy, cx, cy + r, cx - r, cy);
    }
  }

  // chord, on the right edge
  for (const c of m.chord) {
    p.noStroke(); p.fill(PALETTE[c.key]);
    const cy = Y(c.p) + rh / 2;
    p.triangle(gx + gw + 2, cy, gx + gw + 9, cy - 4, gx + gw + 9, cy + 4);
  }

  // playhead, and names of the notes sounding now
  const ph = X(step + 0.5);
  p.stroke(79, 200, 255); p.strokeWeight(2);
  p.line(ph, gy, ph, gy + gh);
  p.textSize(10);
  p.textAlign(p.LEFT, p.CENTER);
  for (const n of active.filter((a) => a.stream !== 'line').slice(0, 10)) {
    const label = noteName(n.pitch);
    p.stroke(0, 0, 0, 200); p.strokeWeight(3); p.fill(255);
    p.text(label, ph + 5, Y(n.p) + rh / 2);
  }
}

function drawCurves(p, m, x, y, w, h, step) {
  const list = m.curves;
  if (!list.length) return;
  const lab = 104, val = 58;
  const rowH = Math.min(30, (h - 8) / list.length);
  const sx = x + lab, sw = w - lab - val;
  p.textSize(Math.min(10, rowH * 0.75));
  list.forEach((c, k) => {
    const ry = y + 4 + k * rowH;
    p.noStroke();
    p.fill(127, 139, 156);
    p.textAlign(p.LEFT, p.CENTER);
    p.text(c.name, x, ry + rowH / 2);
    // the curve
    p.fill(255, 255, 255, 8);
    p.rect(sx, ry + 1, sw, rowH - 2);
    p.noFill();
    p.stroke(c.color); p.strokeWeight(1.3);
    p.beginShape();
    for (let i = 0; i < m.T; i++) {
      const v = c.data[i];
      if (Number.isNaN(v)) continue;
      p.vertex(sx + ((i + 0.5) / m.T) * sw, ry + rowH - 2 - v * (rowH - 4));
    }
    p.endShape();
    // the value now
    const v = c.data[Math.min(m.T - 1, Math.floor(step))];
    const px = sx + ((Math.floor(step) + 0.5) / m.T) * sw;
    p.stroke(79, 200, 255); p.strokeWeight(1);
    p.line(px, ry + 1, px, ry + rowH - 1);
    p.noStroke(); p.fill(c.color);
    if (!Number.isNaN(v)) p.circle(px, ry + rowH - 2 - v * (rowH - 4), 5);
    p.fill(233, 238, 245);
    p.textAlign(p.RIGHT, p.CENTER);
    p.text(Number.isNaN(v) ? '—' : v.toFixed(2), x + w - 26, ry + rowH / 2);
    p.fill(127, 139, 156);
    p.text(`CC${c.cc}`, x + w, ry + rowH / 2);
  });
}

// the HTML side: musical state, what is sounding now, and the global values
export function renderInfo(el, m, step, cache) {
  if (!m) { if (cache.html !== '') { el.innerHTML = ''; cache.html = ''; } return; }
  const i = Math.floor(step);
  const now = m.notes.filter((n) => i >= n.t && i < n.t + n.dur);
  const by = (s) => now.filter((n) => n.stream === s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sw = (key) => `<i style="--c:${PALETTE[key] || '#fff'}"></i>`;
  let h = '<h4>State</h4>' + m.global.state.map(([k, v, why]) => `<div title="${esc(why)}"><b>${k}</b> ${esc(v)}</div>`).join('');
  h += `<h4>Now · step ${i + 1} / ${m.T}</h4>`;
  for (const s of ['melody', 'point', 'line']) {
    const list = by(s);
    if (!list.length) continue;
    h += `<div class="now"><b>${STREAM_NAMES[s]}</b>` + list.slice(0, 8).map((n) => (s === 'line'
      ? `<span>${sw(n.key)}${esc(n.drumName)} <em>${n.pitch} · ch ${n.ch} · vel ${n.vel}</em> <span class="dim">${esc(n.label)}</span></span>`
      : `<span>${sw(n.key)}${noteName(n.pitch)} <em>ch ${n.ch} · vel ${n.vel}</em> <span class="dim">${esc(n.label)}</span></span>`)).join('')
      + (list.length > 8 ? `<span class="dim">+ ${list.length - 8} more</span>` : '') + '</div>';
  }
  if (!now.length) h += '<div class="dim">silence</div>';
  h += '<h4>Global</h4>' + m.global.values.map(([k, v]) => `<div><b>${k}</b> ${esc(v)}</div>`).join('');
  if (h !== cache.html) { el.innerHTML = h; cache.html = h; }
}

