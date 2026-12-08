// Sweeps: how the map is read as music. A sweep turns (t, v) into a place on the map:
// t = time, 0 to 1 through the loop; v = pitch, 0 (low) to 1 (high).
//
//   Linear   a line crosses the view; time runs along one direction (any angle), pitch across it
//   Orbit    a radius turns around the centre; time = angle (from north, clockwise),
//            pitch = distance from the centre
//   Journey  follows a road, river or railway; time = distance along it, pitch = how far to
//            its left (high) or right (low)
//
// Linear and Orbit are made from the view when the map is read, so they follow the view.
// All positions are world coordinates (0-1, see view.js).

export class LinearSweep {
  // frame: the view's centre (cx, cy) and size (w, h) in world units; angle in degrees
  constructor(frame, angle = 0) {
    this.kind = 'linear';
    const a = angle * Math.PI / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    this.cx = frame.cx; this.cy = frame.cy;
    this.d = [Math.cos(a), Math.sin(a)];       // time direction (screen y points down)
    this.u = [Math.sin(a), -Math.cos(a)];      // pitch direction ("up" when angle = 0)
    // the smallest rectangle at this angle that covers the whole view
    this.lt = frame.w * c + frame.h * s;
    this.lv = frame.w * s + frame.h * c;
  }
  point(t, v) {
    const a = (t - 0.5) * this.lt, b = (v - 0.5) * this.lv;
    return [this.cx + a * this.d[0] + b * this.u[0], this.cy + a * this.d[1] + b * this.u[1]];
  }
  outline() { return [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]].map(([t, v]) => this.point(t, v)); }
}

export class OrbitSweep {
  constructor(frame) {
    this.kind = 'orbit';
    this.cx = frame.cx; this.cy = frame.cy;
    this.r = 0.46 * Math.min(frame.w, frame.h);
    this.r0 = 0.06 * this.r;                    // a small hole, so low notes are not all one point
  }
  point(t, v) {
    const a = t * 2 * Math.PI, r = this.r0 + (this.r - this.r0) * v;
    return [this.cx + r * Math.sin(a), this.cy - r * Math.cos(a)];
  }
  outline() {
    const out = [];
    for (let i = 0; i <= 96; i++) out.push(this.point(i / 96, 1));
    return out;
  }
}

export class JourneySweep {
  // path: world points along a road, river or railway; half: half the band's width (world)
  constructor(path, half, name = '') {
    this.kind = 'journey';
    this.name = name;
    this.half = half;
    this.path = path;
    this.cum = [0];
    for (let i = 1; i < path.length; i++) {
      this.cum.push(this.cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    }
    this.len = this.cum[this.cum.length - 1] || 1e-9;
  }
  at(s) {
    s = Math.max(0, Math.min(this.len, s));
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < s) i++;
    const a = this.path[i - 1], b = this.path[i] || a;
    const k = (s - this.cum[i - 1]) / ((this.cum[i] - this.cum[i - 1]) || 1);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  }
  point(t, v) {
    const s = t * this.len, ds = Math.max(this.half, this.len * 0.01);
    const [x, y] = this.at(s);
    // a smoothed direction, so the band does not jump at corners
    const [x0, y0] = this.at(s - ds), [x1, y1] = this.at(s + ds);
    const L = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = (y1 - y0) / L, ny = -(x1 - x0) / L;   // to the left of the direction of travel
    const o = (v - 0.5) * 2 * this.half;
    return [x + nx * o, y + ny * o];
  }
  outline() {
    const left = [], right = [];
    for (let i = 0; i <= 120; i++) { left.push(this.point(i / 120, 1)); right.push(this.point(i / 120, 0)); }
    return left.concat(right.reverse(), [left[0]]);
  }
}

// draw a sweep on the map: its outline, the path (journey), and the playhead at time t
export function drawSweep(p, view, sweep, t) {
  if (!sweep) return;
  const S = (pt) => {
    const [sx, sy] = view.toScreen(pt[0], pt[1], p.width, p.height);
    return [sx - Math.round((sx - p.width / 2) / view.scale) * view.scale, sy];
  };
  p.push();
  p.noFill();
  const ctx = p.drawingContext;

  // outline
  ctx.setLineDash([5, 5]);
  p.stroke(255, 255, 255, 120);
  p.strokeWeight(1);
  p.beginShape();
  for (const pt of sweep.outline()) p.vertex(...S(pt));
  p.endShape();
  ctx.setLineDash([]);

  if (sweep.kind === 'journey') {
    p.stroke(255, 255, 255, 170);
    p.strokeWeight(2);
    p.beginShape();
    for (const pt of sweep.path) p.vertex(...S(pt));
    p.endShape();
  }

  // playhead: the line of every pitch at time t, low (thin end) to high
  const a = S(sweep.point(t, 0)), b = S(sweep.point(t, 1));
  p.stroke(0, 0, 0, 150);
  p.strokeWeight(5);
  p.line(a[0], a[1], b[0], b[1]);
  p.stroke(79, 200, 255);
  p.strokeWeight(2.5);
  p.line(a[0], a[1], b[0], b[1]);
  p.noStroke();
  p.fill(79, 200, 255);
  p.circle(b[0], b[1], 8);
  p.pop();
}
