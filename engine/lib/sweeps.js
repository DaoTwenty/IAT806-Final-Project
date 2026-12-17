// A sweep turns (t, v) into a place on the map: t = time, 0 to 1 through the loop; v = pitch,
// 0 (low) to 1 (high). A line crosses the view at any angle; time runs along it, pitch across it.
// Made from the view when the map is read, so it follows the view. All positions are world
// coordinates (0-1, see view.js).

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

