// Scanner contract (all coordinates in image pixels):
//   map(px, py)            -> { t, v } | null   t = time 0-1 through the loop, v = pitch axis 0 (low) - 1 (high)
//   unmap(t, v)            -> [px, py]          the inverse, for drawing results back on the image
//   handles()              -> [{ id, x, y }]     draggable control points
//   moveHandle(id, px, py) -> void
//   draw(ctx, view, phase, opts)               shape + playhead, on the PointsView overlay
//   toJSON() / load(obj)                       shape persistence
// A scanner knows nothing about notes, scales or outputs.

export class Scanner {
  constructor(w, h) { this.w = w; this.h = h; }
  map() { return null; }
  unmap() { return [0, 0]; }
  handles() { return []; }
  moveHandle() {}
  draw() {}
  toJSON() { return {}; }
  load() { return this; }
}

export const INK = {
  shape: 'rgba(235,242,250,0.75)',
  faint: 'rgba(235,242,250,0.18)',
  head: '#4fc8ff',
  trail: 'rgba(79,200,255,0.16)',
  start: '#ffb450',
};

export function drawHandle(ctx, sx, sy, kind = 'corner') {
  ctx.beginPath();
  if (kind === 'center') ctx.arc(sx, sy, 6, 0, Math.PI * 2);
  else ctx.rect(sx - 5, sy - 5, 10, 10);
  ctx.fillStyle = '#07090f'; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = INK.shape; ctx.stroke();
}

export function label(ctx, text, sx, sy, color = INK.shape) {
  ctx.font = '11px ui-monospace, Menlo, monospace';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 8;
  ctx.fillStyle = 'rgba(7,9,15,0.75)'; ctx.fillRect(sx - w / 2, sy - 8, w, 16);
  ctx.fillStyle = color; ctx.fillText(text, sx, sy);
  ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
}

// Turns a scanner's handles into a PointsView tool (drag to reshape).
export function handleTool(getScanner, onChange) {
  const R = 11;
  let active = null;
  const hit = (px, py, view) => {
    const s = getScanner();
    if (!s) return null;
    const [sx, sy] = view.pxToScreen(px, py);
    for (const h of s.handles()) {
      const [hx, hy] = view.pxToScreen(h.x, h.y);
      if ((hx - sx) ** 2 + (hy - sy) ** 2 <= R * R) return h;
    }
    return null;
  };
  return {
    down(px, py, view) {
      active = hit(px, py, view);
      if (active) { active.dx = px - active.x; active.dy = py - active.y; }
      return !!active;
    },
    move(px, py) {
      if (!active) return;
      getScanner().moveHandle(active.id, px - active.dx, py - active.dy);
      onChange && onChange(false);
    },
    up() { if (active) { active = null; onChange && onChange(true); } },
    cursor(px, py, view) { return hit(px, py, view) ? 'move' : null; },
  };
}
