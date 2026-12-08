// The notes as light on the land. Nothing is drawn on a shape or a road until it sounds. Then light seeps
// into it from where the sweep touched it, spills a little over its edges, and slowly goes out; along a road or a
// river it travels. The sweep itself is a faint curtain, like an aurora. Everything is painted small and enlarged
// in steps, which blurs it: there are no lines or edges. (ctx.filter would be simpler, but Safari has none.)

import { STREAMS } from './notes.js';

const rgba = (hex, a) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${Math.max(0, a).toFixed(4)})`;
const CURTAIN = '#fff1d8';
const LIFE = { shape: 5200, line: 4200 };            // ms, at least

const sheet = () => document.createElement('canvas').getContext('2d');
const body = sheet(), halo = sheet(), half = sheet(), quarter = sheet();
const fit = (c, w, h) => { w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h)); if (c.canvas.width !== w || c.canvas.height !== h) { c.canvas.width = w; c.canvas.height = h; } c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); c.imageSmoothingQuality = 'high'; };
const copy = (from, to) => to.drawImage(from.canvas, 0, 0, to.canvas.width, to.canvas.height);

// t: where the light is, 0-1; recent: what sounded lately ({ note, at, durMs })
export function drawLight(ctx, view, w, h, sweep, t, recent) {
  const now = performance.now(), names = [];
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  fit(body, w / 3, h / 3);
  fit(halo, w / 6, h / 6);
  body.setTransform(1 / 3, 0, 0, 1 / 3, 0, 0);
  halo.setTransform(1 / 6, 0, 0, 1 / 6, 0, 0);
  for (const c of [body, halo]) { c.lineJoin = 'round'; c.lineCap = 'round'; }
  const near = (x) => x - Math.round((x - w / 2) / view.scale) * view.scale;
  const S = (pt) => { const [x, y] = view.toScreen(pt[0], pt[1], w, h); return [near(x), y]; };

  curtain(halo, S, sweep, t, view, now / 1000);
  for (const r of recent) {
    const e = r.note, kind = e.loops ? 'shape' : 'line', color = STREAMS[e.stream].color;
    const ms = now - r.at - 90, age = ms / Math.max(LIFE[kind], r.durMs * 1.8);
    if (age < 0 || age >= 1) continue;
    const rise = Math.min(1, ms / (kind === 'shape' ? 700 : 350)), lit = rise * rise * (3 - 2 * rise) * (1 - age) ** 2;

    const { path, box: [x0, y0, x1, y1] } = trace(e.loops || [e.seg], !!e.loops, view, w, h, near);
    if (kind === 'line') {
      for (const [c, width, a] of [[body, 5, 0.85], [halo, 22, 0.3]]) { c.strokeStyle = rgba(color, a * lit); c.lineWidth = width; c.stroke(path); }
      if (e.name) { const [x, y] = S(e.seg[e.seg.length >> 1]); names.push([e.name, x, y - 20, lit]); }
      continue;
    }
    // a shape: light spreads from its near side
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, R = Math.max(14, Math.hypot(x1 - x0, y1 - y0)), reach = R * (0.5 + 1.6 * Math.sqrt(age));
    const g = body.createRadialGradient(x0 + (x1 - x0) * 0.25, cy, 0, x0 + (x1 - x0) * 0.25, cy, reach);
    g.addColorStop(0, rgba(color, 0.95 * lit)); g.addColorStop(0.55, rgba(color, 0.6 * lit)); g.addColorStop(1, rgba(color, 0));
    body.fillStyle = g;
    body.fill(path, 'evenodd');
    if (R < 70) {                                          // a small one would be lost in the blur: a soft light on it
      const r2 = Math.max(13, R * 0.62), s = body.createRadialGradient(cx, cy, 0, cx, cy, r2);
      s.addColorStop(0, rgba(color, 0.9 * lit)); s.addColorStop(0.6, rgba(color, 0.55 * lit)); s.addColorStop(1, rgba(color, 0));
      body.fillStyle = s;
      body.fillRect(cx - r2, cy - r2, 2 * r2, 2 * r2);
    }
    if (e.name) names.push([e.name, cx, y0 - 10, lit]);
    const k = 1 + 0.1 * Math.sqrt(age);
    halo.save();
    halo.translate(cx, cy); halo.scale(k, k); halo.translate(-cx, -cy);
    halo.fillStyle = rgba(color, 0.42 * lit);
    halo.fill(path, 'evenodd');
    halo.restore();
  }

  // the halo is blurred more than the body
  fit(half, w / 12, h / 12); copy(halo, half);
  fit(quarter, w / 24, h / 24); copy(half, quarter);
  fit(half, w / 12, h / 12); copy(quarter, half);
  fit(halo, w / 6, h / 6); copy(half, halo);
  copy(halo, ctx);
  fit(half, w / 6, h / 6); copy(body, half);
  fit(body, w / 3, h / 3); copy(half, body);
  copy(body, ctx);

  // the names of rivers and cities, for as long as they ring
  ctx.font = 'italic 16px "Iowan Old Style", Palatino, Georgia, serif';
  ctx.textAlign = 'center';
  for (const [name, x, y, lit] of names) {
    ctx.shadowColor = `rgba(10,14,20,${(0.7 * lit).toFixed(3)})`; ctx.shadowBlur = 10;
    ctx.fillStyle = `rgba(255,250,238,${(0.85 * lit).toFixed(3)})`;
    ctx.fillText(name, x, y);
  }
  ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
}

// world points -> a path on screen, and its box
function trace(parts, closed, view, w, h, near) {
  const [fx] = view.toScreen(...parts[0][0], w, h), wrap = fx - near(fx), path = new Path2D(), box = [1e9, 1e9, -1e9, -1e9];
  for (const part of parts) {
    part.forEach((pt, i) => {
      const [sx, y] = view.toScreen(pt[0], pt[1], w, h), x = sx - wrap;
      if (i) path.lineTo(x, y); else path.moveTo(x, y);
      box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
    });
    if (closed) path.closePath();
  }
  return { path, box };
}

function curtain(c, S, sweep, t, view, s) {
  if (sweep.kind === 'orbit') {
    const [cx, cy] = S([sweep.cx, sweep.cy]), r = sweep.r * view.scale, a = t * 2 * Math.PI - Math.PI / 2;
    for (let i = 0; i < 14; i++) {                        // a fan of faint rays, the oldest faintest
      const b = a - i * 0.05, g = c.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, rgba(CURTAIN, 0)); g.addColorStop(0.35, rgba(CURTAIN, 0.2 * (1 - i / 14) ** 2)); g.addColorStop(1, rgba(CURTAIN, 0));
      c.fillStyle = g;
      c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, r, b - 0.05, b + 0.02); c.fill();
    }
    return;
  }
  const x = S(sweep.point(0.5, 0.5))[0] + (t - 0.5) * sweep.lt * view.scale, top = S(sweep.point(0.5, 1))[1], tall = sweep.lv * view.scale;
  const strength = Math.min(1, t * 25, (1 - t) * 25), back = 190, front = 60, g = c.createLinearGradient(-back, 0, front, 0), e = back / (back + front);
  g.addColorStop(0, rgba(CURTAIN, 0)); g.addColorStop(e * 0.7, rgba(CURTAIN, 0.25)); g.addColorStop(e, rgba(CURTAIN, 1)); g.addColorStop(1, rgba(CURTAIN, 0));
  c.save();
  c.fillStyle = g;
  for (let y = 0; y < tall; y += 12) {                    // folds that drift, stronger and weaker along its height
    const fold = 13 * Math.sin(y / 120 + s * 0.35) + 8 * Math.sin(y / 47 - s * 0.5), v = y / tall;
    c.globalAlpha = strength * 0.27 * Math.sin(Math.PI * v) * (0.7 + 0.3 * Math.sin(y / 85 - s * 0.6));
    c.setTransform(1 / 6, 0, 0, 1 / 6, (x + fold) / 6, (top + y) / 6);
    c.fillRect(-back, 0, back + front, 12);
  }
  c.restore();
}
