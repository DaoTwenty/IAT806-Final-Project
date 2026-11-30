// Default scanner: a vertical playhead sweeps the whole image left -> right.
// time = x, pitch = height (top = high).
import { Scanner, INK } from './base.js';

export class LinearScanner extends Scanner {
  static label = 'Linear';

  map(px, py) {
    if (px < 0 || px > this.w || py < 0 || py > this.h) return null;
    return { t: px / this.w, v: 1 - py / this.h };
  }

  unmap(t, v) { return [t * this.w, (1 - v) * this.h]; }

  draw(ctx, view, phase, { playing } = {}) {
    const [x0, y0] = view.pxToScreen(0, 0), [x1, y1] = view.pxToScreen(this.w, this.h);
    ctx.lineWidth = 1; ctx.strokeStyle = INK.faint; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    if (!playing) return;
    const x = x0 + phase * (x1 - x0), trail = Math.min(80, (x1 - x0) * 0.08);
    const g = ctx.createLinearGradient(x - trail, 0, x, 0);
    g.addColorStop(0, 'rgba(79,200,255,0)'); g.addColorStop(1, INK.trail);
    ctx.fillStyle = g; ctx.fillRect(x - trail, y0, trail, y1 - y0);
    ctx.lineWidth = 2; ctx.strokeStyle = INK.head;
    ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke();
  }
}
