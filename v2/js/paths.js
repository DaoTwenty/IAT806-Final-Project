// The roads and rivers you can follow on the visible map, each as one continuous path,
// from OpenStreetMap. A named road or river is cut into pieces by the map tiles and by its own
// data: the pieces are cut exactly at the tile edges, joined end to end when they carry on in the same
// direction, and a second carriageway beside one already taken is left out.

const JOIN = 12, BESIDE = 26;         // pixels

// returns [{ kind: 'road' | 'flow', name, path: [[x, y], ...] (world), length }]
export function osmLines(tiles, view, frame) {
  const px = 1 / view.scale, need = 0.22 * Math.min(frame.w, frame.h), groups = new Map();
  const x0 = frame.cx - frame.w / 2, y0 = frame.cy - frame.h / 2, x1 = x0 + frame.w, y1 = y0 + frame.h;
  for (const [feats, N, tx, ty] of tiles) {
    const box = [Math.max(x0, tx / N), Math.max(y0, ty / N), Math.min(x1, (tx + 1) / N), Math.min(y1, (ty + 1) / N)];
    for (const f of feats) {
      if (f.type !== 2 || f.props.brunnel === 'tunnel') continue;
      const name = f.props.ref || f.props.name, c = f.props.class;
      let key = null;
      if (f.layer.startsWith('transportation') && view.zoom < 8.5) continue;         // from high up no road can be seen
      if (f.layer === 'transportation_name' && name && f.key === 'motorway') key = `road|${name}`;
      else if (f.layer === 'transportation' && (f.key === 'motorway' || f.key === 'road' || c === 'track') && c !== 'service') key = `road||${c}`;   // any road: the image decides
      else if (f.layer === 'waterway' && (c === 'river' || c === 'canal' || view.zoom >= 13)) key = `flow|${f.props.name || ''}`;
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      for (const part of f.parts) cut(part.map(([u, v]) => [(tx + u) / N, (ty + v) / N]), box, groups.get(key));
    }
  }
  const found = [];
  for (const [key, parts] of groups) {
    const [kind, name] = key.split('|'), chains = join(parts, px).filter((c) => c.length > need);
    for (const c of chains.slice(0, name ? 1 : 12)) found.push({ kind, name, ...c });
  }
  return found;
}

// the longest and clearest lines, a mix of kinds; stands(line) -> how clearly it can be seen, 0-1
export function choose(lines, view, frame, stands, most = 10) {
  const px = 1 / view.scale, need = 0.22 * Math.min(frame.w, frame.h), taken = [], count = {};
  const found = lines.filter((l) => l.edit || l.length > need).sort((a, b) => !!b.edit - !!a.edit || b.length - a.length).slice(0, 70);
  for (const l of found) { l.path = even(l.path, l.length, 5 * px); l.worth = stands(l) * Math.min(l.length, frame.w) * (l.edit ? 1000 : 1); }
  const rank = (p) => p.worth * (p.kind === 'flow' ? 1.4 : 1) / (1 + 0.35 * (count[p.kind] || 0));
  const left = found.filter((l) => l.worth > 0);
  while (taken.length < most && left.length) {
    left.sort((a, b) => rank(b) - rank(a));
    const p = left.shift(), beside = p.path.filter((a, i) => i % 5 === 0 && taken.some((q) => q.path.some((b) => Math.abs(a[0] - b[0]) < BESIDE * px && Math.abs(a[1] - b[1]) < BESIDE * px))).length;
    if (!p.edit && beside > p.path.length / 5 * 0.4) continue;
    taken.push(p);
    count[p.kind] = (count[p.kind] || 0) + 1;
  }
  return taken.flatMap((p) => (p.edit ? [p] : turns({ ...p, whole: p.path }, need * 0.6)));
}

// the light only moves one way, so a line that turns back (a ring road, a bend in a river) becomes two voices or
// three, parting where it is furthest left and meeting where it is furthest right
function turns(p, need) {
  let path = p.path, a = 0, b = 0;
  const n = path.length, ends = Math.hypot(path[0][0] - path[n - 1][0], path[0][1] - path[n - 1][1]);
  path.forEach((q, i) => { if (q[0] < path[a][0]) a = i; if (q[0] > path[b][0]) b = i; });
  if (ends < p.length * 0.05) { path = [...path.slice(a), ...path.slice(0, a + 1)]; b = (b - a + n) % n; a = 0; }
  const cuts = [...new Set([0, Math.min(a, b), Math.max(a, b), path.length - 1])], out = [];
  for (let i = 1; i < cuts.length; i++) { const part = path.slice(cuts[i - 1], cuts[i] + 1), length = size(part); if (part.length > 7 && length > need) out.push({ ...p, path: part, length }); }
  return out;
}

// the pieces of a line inside a box
function cut(line, [x0, y0, x1, y1], out) {
  let run = [];
  const end = () => { if (run.length > 1) out.push(run); run = []; };
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], dx = line[i][0] - ax, dy = line[i][1] - ay;
    let a = 0, b = 1;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
      if (p === 0) { if (q < 0) b = -1; } else if (p < 0) a = Math.max(a, q / p); else b = Math.min(b, q / p);
    }
    if (a >= b) { end(); continue; }
    if (a > 0 || !run.length) { end(); run.push([ax + a * dx, ay + a * dy]); }
    run.push([ax + b * dx, ay + b * dy]);
    if (b < 1) end();
  }
  end();
}

export const size = (l) => { let s = 0; for (let i = 1; i < l.length; i++) s += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); return s; };

// join pieces end to end, longest first: [{ path, length }]
function join(parts, px) {
  const left = parts.map((path) => ({ path, length: size(path) })).filter((p) => p.length > px).sort((a, b) => b.length - a.length).slice(0, 220), out = [];
  // the direction in which a line leaves its last point
  const way = (l) => { const e = l[l.length - 1]; let i = l.length - 2; while (i > 0 && Math.hypot(e[0] - l[i][0], e[1] - l[i][1]) < 14 * px) i--; const d = Math.hypot(e[0] - l[i][0], e[1] - l[i][1]) || 1; return [(e[0] - l[i][0]) / d, (e[1] - l[i][1]) / d]; };
  while (left.length && out.length < 40) {
    let { path } = left.shift(), turned = 0;
    while (turned < 2) {
      const e = path[path.length - 1], d = way(path);
      let best = null, score = 0.2;
      left.forEach((p, i) => {
        for (const back of [false, true]) {
          const s = back ? p.path[p.path.length - 1] : p.path[0], gap = Math.hypot(s[0] - e[0], s[1] - e[1]) / px;
          if (gap > JOIN) continue;
          const w = way(back ? p.path : [...p.path].reverse()), straight = -(d[0] * w[0] + d[1] * w[1]) - gap / JOIN / 2;
          if (straight > score) { score = straight; best = { i, back }; }
        }
      });
      if (!best) { path = [...path].reverse(); turned++; continue; }
      const [p] = left.splice(best.i, 1);
      path = path.concat(best.back ? [...p.path].reverse() : p.path);
    }
    out.push({ path, length: size(path) });             // turned twice: in the direction of its longest piece
  }
  return out.sort((a, b) => b.length - a.length);
}

// the same line with evenly spaced points
export function even(path, length, step) {
  length ||= size(path);
  const n = Math.max(8, Math.min(500, Math.round(length / step))), out = [path[0]];
  let i = 1, done = 0;
  for (let k = 1; k <= n; k++) {
    const goal = length * k / n;
    for (;;) {
      const a = path[i - 1], b = path[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (done + d >= goal || i === path.length - 1) { const f = d ? Math.min(1, (goal - done) / d) : 1; out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); break; }
      done += d; i++;
    }
  }
  return out;
}
