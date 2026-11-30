// Piano roll view: time across, pitch up. Knows notes only, not where they came from.
import { noteName } from './music/notes.js';

const GUTTER = 40;

export class PianoRoll {
  constructor(canvas, { colorFor = () => '#fff' } = {}) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.colorFor = colorFor;
    this.notes = [];
    this.opts = { bars: 4, lo: 48, hi: 84, allowed: [] };
    this.flashes = new Map();   // note key -> perfTime it sounds
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  set(notes, opts) { this.notes = notes; this.opts = { ...this.opts, ...opts }; this.draw(0, false); }

  // geometry, for editors: screen <-> (beat, pitch)
  geom() {
    const W = this.cv.clientWidth, H = this.cv.clientHeight, { bars, lo, hi } = this.opts;
    const total = bars * 4, rh = H / (hi - lo + 1), gw = W - GUTTER;
    return { W, H, total, rh, gw, X: b => GUTTER + b / total * gw, Y: m => H - (m - lo + 1) * rh,
             beatAt: x => (x - GUTTER) / gw * total, pitchAt: y => Math.floor(lo + (H - y) / rh) };
  }
  flash(note, perfTime) { this.flashes.set(note.key, perfTime); }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.cv.width = this.cv.clientWidth * dpr; this.cv.height = this.cv.clientHeight * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw(0, false);
  }

  draw(phase, playing) {
    const c = this.ctx, W = this.cv.clientWidth, H = this.cv.clientHeight;
    const { bars, lo, hi, allowed } = this.opts, total = bars * 4;
    const rows = hi - lo + 1, rh = H / rows, gw = W - GUTTER, inScale = new Set(allowed);
    const X = beat => GUTTER + beat / total * gw, Y = m => H - (m - lo + 1) * rh;
    const now = performance.now();

    c.fillStyle = '#080b12'; c.fillRect(0, 0, W, H);
    for (let m = lo; m <= hi; m++) {                         // pitch rows
      c.fillStyle = inScale.has(m) ? '#0e1420' : '#090c13';
      c.fillRect(GUTTER, Y(m), gw, rh - (rh > 4 ? 1 : 0));
      if (m % 12 === 0 && rh * 12 > 40) {
        c.fillStyle = '#7d90a6'; c.font = '10px ui-monospace, Menlo, monospace';
        c.fillText(noteName(m), 6, Y(m) + rh / 2 + 3);
      }
    }
    for (let b = 0; b <= total; b++) {                       // beat and bar lines
      c.fillStyle = b % 4 === 0 ? '#2a3a50' : '#151e2b';
      c.fillRect(Math.round(X(b)), 0, 1, H);
    }

    for (const n of this.notes) {
      const x = X(n.beat), w = Math.max(3, n.dur / total * gw - 1), y = Y(n.pitch), h = Math.max(2, rh - 1);
      const ft = this.flashes.get(n.key), age = ft === undefined ? Infinity : now - ft;
      const lit = age >= 0 && age < 250;
      c.globalAlpha = n.ghost ? 0.22 : 0.45 + 0.55 * (n.vel / 127);
      c.fillStyle = this.colorFor(n.cls);
      c.fillRect(x, y, w, h);
      if (x + w > GUTTER + gw) c.fillRect(GUTTER, y, x + w - (GUTTER + gw), h);   // wrap past the loop end
      c.globalAlpha = 1;
      if (lit) { c.lineWidth = 2; c.strokeStyle = '#fff'; c.strokeRect(x - 1, y - 1, w + 2, h + 2); }
      else if (n.selected) { c.lineWidth = 1.5; c.strokeStyle = '#fff'; c.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1); }
    }
    for (const [k, t] of this.flashes) if (now - t > 400) this.flashes.delete(k);

    if (playing) {
      c.fillStyle = '#4fc8ff';
      c.fillRect(Math.round(X(phase * total)) - 1, 0, 2, H);
    }
    if (!this.notes.length) {
      c.fillStyle = '#7d90a6'; c.font = '12px ui-sans-serif, system-ui, sans-serif';
      c.fillText(this.opts.empty || 'No notes: no visible points fall inside the scanner shape.', GUTTER + 12, 22);
    }
  }
}
