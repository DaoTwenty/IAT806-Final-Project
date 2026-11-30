// A circle or oval with a rotating playhead.
// time = angle (starts at 12 o'clock, runs clockwise), pitch = distance from the centre (centre = low).
import { Scanner, INK, drawHandle, label } from './base.js';

const TAU = Math.PI * 2;

export class CircleScanner extends Scanner {
  static label = 'Circle';

  constructor(w, h) {
    super(w, h);
    this.cx = w / 2; this.cy = h / 2;
    this.rx = this.ry = 0.42 * Math.min(w, h);
  }

  // point on the oval at angle a (0 = up, clockwise) and radius fraction r
  at(a, r = 1) { return [this.cx + this.rx * r * Math.sin(a), this.cy - this.ry * r * Math.cos(a)]; }

  unmap(t, v) {
    const a = t * TAU;
    return [this.cx + v * this.rx * Math.sin(a), this.cy - v * this.ry * Math.cos(a)];
  }

  map(px, py) {
    const nx = (px - this.cx) / this.rx, ny = (py - this.cy) / this.ry;
    const r = Math.hypot(nx, ny);
    if (r > 1) return null;
    let a = Math.atan2(nx, -ny);
    if (a < 0) a += TAU;
    return { t: a / TAU, v: r };
  }

  handles() {
    return [
      { id: 'c', x: this.cx, y: this.cy, kind: 'center' },
      { id: 'rx', x: this.cx + this.rx, y: this.cy },
      { id: 'ry', x: this.cx, y: this.cy + this.ry },
    ];
  }

  moveHandle(id, px, py) {
    if (id === 'c') { this.cx = px; this.cy = py; }
    if (id === 'rx') this.rx = Math.max(12, Math.abs(px - this.cx));
    if (id === 'ry') this.ry = Math.max(12, Math.abs(py - this.cy));
  }

  draw(ctx, view, phase, { playing, flip } = {}) {
    const S = q => view.pxToScreen(q[0], q[1]);
    const [cx, cy] = S([this.cx, this.cy]), s = view.view.s, rx = this.rx * s, ry = this.ry * s;

    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
    ctx.fillStyle = 'rgba(7,9,15,0.18)'; ctx.fill();
    ctx.lineWidth = 1.25; ctx.strokeStyle = INK.shape; ctx.stroke();
    ctx.lineWidth = 1; ctx.strokeStyle = INK.faint;              // pitch guide rings
    for (const f of [0.25, 0.5, 0.75]) { ctx.beginPath(); ctx.ellipse(cx, cy, rx * f, ry * f, 0, 0, TAU); ctx.stroke(); }

    ctx.lineWidth = 3; ctx.strokeStyle = INK.start;               // 12 o'clock start mark
    ctx.beginPath(); ctx.moveTo(...S(this.at(0, 0.9))); ctx.lineTo(...S(this.at(0, 1.08))); ctx.stroke();

    if (playing) {
      const a = phase * TAU, a0 = a - 0.45;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      for (let k = 0; k <= 24; k++) ctx.lineTo(...S(this.at(a0 + (a - a0) * k / 24)));
      ctx.closePath(); ctx.fillStyle = INK.trail; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = INK.head;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(...S(this.at(a))); ctx.stroke();
    }

    label(ctx, flip ? 'high' : 'low', cx, cy - 16, INK.start);
    label(ctx, flip ? 'low' : 'high', ...S(this.at(0, 0.82)), INK.start);
    for (const h of this.handles()) drawHandle(ctx, ...S([h.x, h.y]), h.kind);
  }

  toJSON() { return { cx: this.cx, cy: this.cy, rx: this.rx, ry: this.ry }; }
  load(o) {
    if (o && ['cx', 'cy', 'rx', 'ry'].every(k => Number.isFinite(o[k]))) Object.assign(this, o);
    return this;
  }
}
