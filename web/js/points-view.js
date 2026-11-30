// PointsView: an image with points drawn over it, with pan, zoom and hover.
// Knows nothing about detection or music: give it an image, points {x, y, ...} in 0-1 image
// space, a colour function and a visibility filter. Scanners can draw on top via `overlay`.

export class PointsView {
  constructor(canvas, { colorFor = () => '#fff', label = p => '' } = {}) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.colorFor = colorFor;
    this.label = label;
    this.img = null;
    this.points = [];
    this.visible = () => true;
    this.overlay = null;        // optional (ctx, view) => void, drawn after the points
    this.onHover = null;        // optional (point | null) => void
    // optional tool that gets first claim on drags (e.g. scanner handles), in image pixels:
    // { down(px, py, view) -> bool, move(px, py, view), up(), cursor(px, py, view) -> css cursor | null }
    this.tool = null;
    this.view = { s: 1, x: 0, y: 0 };
    this.hover = null;
    this.radius = 6;

    new ResizeObserver(() => this.resize()).observe(canvas);
    this._bind();
  }

  setImage(img) {
    this.img = img;
    this.levels = [img];
    this._buildLevels(img);
    this.fit();
  }

  // Pre-scaled copies (full, 1/2, 1/4 ... down to ~1024 px). Drawing a 4096 px image shrunk to
  // the screen every frame is what made zooming lag; each frame now uses the smallest copy that
  // still has enough pixels, and only the part that is on screen.
  async _buildLevels(img) {
    if (typeof createImageBitmap !== 'function') return;
    const levels = [];
    try {
      levels.push(await createImageBitmap(img));
      let w = img.width, h = img.height;
      while (w > 1024) {
        w = Math.round(w / 2); h = Math.round(h / 2);
        levels.push(await createImageBitmap(img, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }));
      }
    } catch { return; }
    if (this.img !== img) return;   // a different image was set meanwhile
    this.levels = levels;
    this.draw();
  }
  setPoints(points) { this.points = points || []; this.hover = null; this.draw(); }
  setVisible(fn) { this.visible = fn; this.draw(); }

  // image (0-1) -> screen px, and back
  toScreen(x, y) {
    const { s, x: ox, y: oy } = this.view;
    return [ox + x * this.img.width * s, oy + y * this.img.height * s];
  }
  toImage(sx, sy) {
    const { s, x: ox, y: oy } = this.view;
    return [(sx - ox) / (this.img.width * s), (sy - oy) / (this.img.height * s)];
  }
  // image pixels <-> screen px
  pxToScreen(px, py) { return [this.view.x + px * this.view.s, this.view.y + py * this.view.s]; }
  screenToPx(sx, sy) { return [(sx - this.view.x) / this.view.s, (sy - this.view.y) / this.view.s]; }

  fit() {
    if (!this.img) return this.draw();
    const W = this.cv.clientWidth, H = this.cv.clientHeight;
    const s = Math.min(W / this.img.width, H / this.img.height) * 0.94;
    this.view = { s, x: (W - this.img.width * s) / 2, y: (H - this.img.height * s) / 2 };
    this.draw();
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.cv.width = this.cv.clientWidth * dpr;
    this.cv.height = this.cv.clientHeight * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!this._fitted && this.img) { this._fitted = true; return this.fit(); }
    this.draw();
  }

  pick(sx, sy) {
    if (!this.img) return null;
    let best = null, bd = (this.radius + 4) ** 2;
    for (const p of this.points) {
      if (!this.visible(p)) continue;
      const [x, y] = this.toScreen(p.x, p.y);
      const d = (x - sx) ** 2 + (y - sy) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  draw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; this._draw(); });
  }

  _draw() {
    const c = this.ctx, W = this.cv.clientWidth, H = this.cv.clientHeight;
    c.clearRect(0, 0, W, H);
    if (!this.img) return;
    const { s, x, y } = this.view;
    this._drawImage(c, W, H);

    const r = this.radius;
    for (const p of this.points) {
      if (!this.visible(p) || p === this.hover) continue;
      const [px, py] = this.toScreen(p.x, p.y);
      c.beginPath(); c.arc(px, py, r, 0, Math.PI * 2);
      c.fillStyle = this.colorFor(p.cls); c.fill();
      c.lineWidth = 1.5; c.strokeStyle = 'rgba(0,0,0,0.85)'; c.stroke();
    }
    if (this.overlay) this.overlay(c, this);
    if (this.hover) {
      const p = this.hover, [px, py] = this.toScreen(p.x, p.y);
      c.beginPath(); c.arc(px, py, r + 3, 0, Math.PI * 2);
      c.fillStyle = this.colorFor(p.cls); c.fill();
      c.lineWidth = 2; c.strokeStyle = '#fff'; c.stroke();
      const text = this.label(p);
      if (text) {
        c.font = '12px ui-monospace, Menlo, monospace';
        const tw = c.measureText(text).width, bx = Math.min(px + 12, W - tw - 16), by = py - 30;
        c.fillStyle = 'rgba(8,10,16,0.9)'; c.fillRect(bx, by, tw + 12, 22);
        c.fillStyle = '#e8eef5'; c.fillText(text, bx + 6, by + 15);
      }
    }
  }

  _drawImage(c, W, H) {
    const { s, x, y } = this.view, iw = this.img.width, ih = this.img.height;
    // visible part of the image, in image pixels
    const x0 = Math.max(0, -x / s), y0 = Math.max(0, -y / s);
    const x1 = Math.min(iw, (W - x) / s), y1 = Math.min(ih, (H - y) / s);
    if (x1 <= x0 || y1 <= y0) return;
    // smallest copy with at least one image pixel per device pixel
    const need = s * Math.min(2, window.devicePixelRatio || 1);
    let lv = this.levels[0];
    for (const l of this.levels) if (l.width / iw >= need) lv = l;
    const k = lv.width / iw;
    c.imageSmoothingEnabled = s < 3;            // crisp pixels when zoomed far in
    c.imageSmoothingQuality = 'low';
    c.drawImage(lv, x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k,
      x + x0 * s, y + y0 * s, (x1 - x0) * s, (y1 - y0) * s);
  }

  _bind() {
    const cv = this.cv;
    let drag = null, toolDrag = false;
    const local = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener('pointerdown', e => {
      cv.setPointerCapture(e.pointerId);
      if (this.tool && this.img && this.tool.down(...this.screenToPx(...local(e)), this)) {
        toolDrag = true;
        return this.draw();
      }
      drag = { x: e.clientX, y: e.clientY, vx: this.view.x, vy: this.view.y };
      cv.style.cursor = 'grabbing';
    });
    cv.addEventListener('pointermove', e => {
      const [sx, sy] = local(e);
      if (toolDrag) { this.tool.move(...this.screenToPx(sx, sy), this); return this.draw(); }
      if (this.tool && this.img && !drag) {
        const c = this.tool.cursor(...this.screenToPx(sx, sy), this);
        if (c) { cv.style.cursor = c; if (this.hover) { this.hover = null; this.draw(); } return; }
      }
      if (drag) {
        this.view.x = drag.vx + e.clientX - drag.x;
        this.view.y = drag.vy + e.clientY - drag.y;
        return this.draw();
      }
      const h = this.pick(sx, sy);
      if (h !== this.hover) {
        this.hover = h;
        cv.style.cursor = h ? 'pointer' : 'grab';
        this.onHover && this.onHover(h);
        this.draw();
      }
    });
    const end = () => {
      if (toolDrag) { toolDrag = false; this.tool.up(); }
      drag = null;
      cv.style.cursor = this.hover ? 'pointer' : 'grab';
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('wheel', e => {
      if (!this.img) return;
      e.preventDefault();
      const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const s0 = this.view.s, s1 = Math.min(40, Math.max(0.02, s0 * Math.exp(-e.deltaY * 0.0015)));
      this.view.x = mx - (mx - this.view.x) * s1 / s0;
      this.view.y = my - (my - this.view.y) * s1 / s0;
      this.view.s = s1;
      this.draw();
    }, { passive: false });
    cv.addEventListener('dblclick', () => this.fit());
    cv.style.cursor = 'grab';
  }
}
