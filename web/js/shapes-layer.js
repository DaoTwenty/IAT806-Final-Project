// Draws land-cover shapes (from <snapshot>.shapes.json) on a PointsView overlay.
// Areas are filled outlines, lines (road centre lines) are thick strokes. Coordinates are 0-1.
// Knows nothing about music.

export const shapeColor = (doc, cls) => doc?.classes?.[cls]?.color || '#ffffff';

export function drawShapes(ctx, view, doc, { show = () => true, fill = 0.22, width = 2 } = {}) {
  if (!doc?.shapes) return;
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const s of doc.shapes) {
    if (!show(s)) continue;
    ctx.beginPath();
    s.pts.forEach(([x, y], i) => { const [a, b] = view.toScreen(x, y); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); });
    const col = shapeColor(doc, s.cls);
    if (s.closed) {
      ctx.closePath();
      if (fill) { ctx.globalAlpha = fill; ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = 1; }
      ctx.lineWidth = width; ctx.strokeStyle = col; ctx.stroke();
    } else {
      ctx.lineWidth = width + 3; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.stroke();
      ctx.lineWidth = width + 1; ctx.strokeStyle = col; ctx.stroke();
    }
  }
}

// shapes per class, largest first (shapes.json is already sorted by size)
export function shapeClasses(doc) {
  const m = new Map();
  for (const s of doc?.shapes || []) {
    if (!m.has(s.cls)) m.set(s.cls, { cls: s.cls, kind: s.kind, n: 0, cover: doc.classes?.[s.cls]?.cover || 0 });
    m.get(s.cls).n++;
  }
  return [...m.values()];
}

// Several shape docs (model segmentation, OpenStreetMap...) -> one doc with all classes and shapes.
export function mergeShapeDocs(...docs) {
  docs = docs.filter(Boolean);
  if (!docs.length) return null;
  return {
    classes: Object.assign({}, ...docs.map(d => d.classes || {})),
    shapes: docs.flatMap(d => d.shapes || []),
  };
}

// Ranking for "keep the N best per class". Each returns a score; higher is kept first.
const centroid = s => {
  let x = 0, y = 0;
  for (const p of s.pts) { x += p[0]; y += p[1]; }
  return [x / s.pts.length, y / s.pts.length];
};
export const RANKINGS = {
  'largest': s => s.size,
  'smallest': s => -s.size,
  'nearest centre': s => { const [x, y] = centroid(s); return -Math.hypot(x - 0.5, y - 0.5); },
  'most detailed': s => s.pts.length,
  'leftmost': s => -Math.min(...s.pts.map(p => p[0])),
  'topmost': s => -Math.min(...s.pts.map(p => p[1])),
};
export function rankShapes(shapes, ranking = 'largest') {
  const f = RANKINGS[ranking] || RANKINGS.largest;
  return shapes.map(s => [f(s), s]).sort((a, b) => b[0] - a[0]).map(([, s]) => s);
}
