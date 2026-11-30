// Any 4-point shape. The playhead sweeps from the chosen start side to the opposite side.
// Inside the quad, a point's position is found with an inverse bilinear map:
//   Q(u, v) = (1-u)·[(1-v)·A + v·B] + u·[(1-v)·D + v·C]
// A→B is the start side, so u (0 at the start side, 1 at the opposite side) is time and
// v (0 at A's end, 1 at B's end) is the pitch axis. Self-crossing ("bowtie") shapes are refused.
import { Scanner, INK, drawHandle, label } from './base.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

// p = a + u(b-a) + v(d-a) + uv(a-b+c-d)  ->  {u, v} or null (after Inigo Quilez)
function invBilinear(p, a, b, c, d) {
  const e = sub(b, a), f = sub(d, a), h = sub(p, a);
  const g = [a[0] - b[0] + c[0] - d[0], a[1] - b[1] + c[1] - d[1]];
  const k2 = cross(g, f), k1 = cross(e, f) + cross(h, g), k0 = cross(h, e);
  const uFor = v => {
    const dx = e[0] + g[0] * v, dy = e[1] + g[1] * v;
    return Math.abs(dx) > Math.abs(dy) ? (h[0] - f[0] * v) / dx : (h[1] - f[1] * v) / dy;
  };
  const ok = (u, v) => u >= -1e-6 && u <= 1 + 1e-6 && v >= -1e-6 && v <= 1 + 1e-6;
  if (Math.abs(k2) <= 1e-7 * Math.abs(k1)) {      // a pair of parallel sides: linear case
    if (!k1) return null;
    const v = -k0 / k1, u = uFor(v);
    return ok(u, v) ? { u, v } : null;
  }
  let w = k1 * k1 - 4 * k0 * k2;
  if (w < 0) return null;
  w = Math.sqrt(w);
  for (const v of [(-k1 - w) / (2 * k2), (-k1 + w) / (2 * k2)]) {
    const u = uFor(v);
    if (ok(u, v)) return { u, v };
  }
  return null;
}

function segmentsCross(p1, p2, p3, p4) {
  const o = (a, b, c) => Math.sign(cross(sub(b, a), sub(c, a)));
  return o(p1, p2, p3) * o(p1, p2, p4) < 0 && o(p3, p4, p1) * o(p3, p4, p2) < 0;
}

export class QuadScanner extends Scanner {
  static label = 'Quad';

  constructor(w, h) {
    super(w, h);
    const mx = w * 0.12, my = h * 0.12;
    this.p = [[mx, my], [w - mx, my], [w - mx, h - my], [mx, h - my]]; // corners, in order around the shape
    this.start = 3;   // side i runs from corner i to corner i+1; 3 = the left side of the default rectangle
  }

  // A, B = start side; D, C = the opposite side (D across from A, C across from B)
  corners() {
    const P = i => this.p[(this.start + i) % 4];
    return { A: P(0), B: P(1), C: P(2), D: P(3) };
  }

  unmap(t, v) { return this.at(t, v); }

  at(u, v) {
    const { A, B, C, D } = this.corners();
    return lerp(lerp(A, B, v), lerp(D, C, v), u);
  }

  map(px, py) {
    const { A, B, C, D } = this.corners();
    const r = invBilinear([px, py], A, D, C, B);   // first axis A→D = time, second A→B = pitch
    return r ? { t: Math.min(r.u, 1), v: Math.min(Math.max(r.v, 0), 1) } : null;
  }

  isBowtie(p = this.p) {
    return segmentsCross(p[0], p[1], p[2], p[3]) || segmentsCross(p[1], p[2], p[3], p[0]);
  }

  handles() { return this.p.map((c, i) => ({ id: i, x: c[0], y: c[1] })); }

  moveHandle(id, px, py) {
    const next = this.p.map(c => c.slice());
    next[id] = [px, py];
    if (!this.isBowtie(next)) this.p = next;   // refuse self-crossing shapes
  }

  draw(ctx, view, phase, { playing, flip } = {}) {
    const S = q => view.pxToScreen(q[0], q[1]);
    const path = pts => { ctx.beginPath(); pts.forEach((q, i) => { const [x, y] = S(q); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); };

    path(this.p);
    ctx.fillStyle = 'rgba(7,9,15,0.18)'; ctx.fill();
    ctx.lineWidth = 1.25; ctx.strokeStyle = INK.shape; ctx.stroke();

    const { A, B } = this.corners();
    ctx.lineWidth = 3; ctx.strokeStyle = INK.start;
    ctx.beginPath(); ctx.moveTo(...S(A)); ctx.lineTo(...S(B)); ctx.stroke();

    if (playing) {
      const u0 = Math.max(0, phase - 0.07);
      path([this.at(u0, 0), this.at(u0, 1), this.at(phase, 1), this.at(phase, 0)]);
      ctx.fillStyle = INK.trail; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = INK.head;
      ctx.beginPath(); ctx.moveTo(...S(this.at(phase, 0))); ctx.lineTo(...S(this.at(phase, 1))); ctx.stroke();
    }

    for (let i = 0; i < 4; i++) {   // side numbers, used by the "start side" menu
      const [x, y] = S(lerp(this.p[i], this.p[(i + 1) % 4], 0.5));
      label(ctx, i === this.start ? `${i + 1} start` : `${i + 1}`, x, y, i === this.start ? INK.start : INK.shape);
    }
    const [lo, hi] = flip ? [B, A] : [A, B];
    label(ctx, 'low', ...S(lerp(lo, hi, 0.12)), INK.start);
    label(ctx, 'high', ...S(lerp(lo, hi, 0.88)), INK.start);
    for (const c of this.p) drawHandle(ctx, ...S(c));
  }

  toJSON() { return { p: this.p, start: this.start }; }
  load(o) {
    if (o?.p?.length === 4 && !this.isBowtie(o.p)) this.p = o.p.map(c => [c[0], c[1]]);
    if (Number.isInteger(o?.start)) this.start = ((o.start % 4) + 4) % 4;
    return this;
  }
}
