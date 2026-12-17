// Can you really see it? Map data knows many things the eye does not: a national park or a suburb usually looks
// like what is around it. So whatever the data proposes is checked in the satellite image, at its own edge.
// (Measured at twelve places: rock, sand, ice, lakes, runways and city parks often stand out; national parks,
// place names, peaks and railways almost never.)

// light, red-green, yellow-blue: closer to how different two colours look than r, g, b
const look = ([r, g, b]) => [0.3 * r + 0.59 * g + 0.11 * b, r - g, (r + g) / 2 - b];
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mean = (l) => { const m = [0, 0, 0]; for (const v of l) for (let i = 0; i < 3; i++) m[i] += v[i] / l.length; return m; };

export const lookFar = { look, far, mean };

// color(x, y) -> [r, g, b] or null, world units; px: one pixel.
// A closed outline: what is just inside against what is just outside, all the way round.
// -> how clearly it stands out, 0-1 (0: it does not), and its contrast
// (a city fades into its surroundings, so its edge may be softer)
export function shapeStands(loop, color, px, soft = false) {
  let area = 0;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) area += loop[j][0] * loop[i][1] - loop[i][0] * loop[j][1];
  const gap = soft ? 5 * px : Math.min(7, Math.sqrt(Math.abs(area) / 2) / px / 4) * px, side = Math.sign(area) * gap, every = Math.max(1, Math.floor(loop.length / 48)), A = [], B = [];
  for (let i = 0; i < loop.length; i += every) {
    const p = loop[i], q = loop[(i + Math.max(1, every >> 1)) % loop.length], d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (!d) continue;
    const nx = -(q[1] - p[1]) / d * side, ny = (q[0] - p[0]) / d * side, mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, a = color(mx + nx, my + ny), b = color(mx - nx, my - ny);
    if (a && b) { A.push(look(a)); B.push(look(b)); }
  }
  if (A.length < 4) return { stands: 0, contrast: 0, inside: [0, 0, 0], outside: [0, 0, 0] };
  const a = mean(A), b = mean(B), contrast = far(a, b), rough = Math.sqrt(B.reduce((s, v) => s + far(v, b) ** 2, 0) / B.length);
  const round = A.filter((v, i) => far(v, B[i]) > 12).length / A.length;        // how much of the edge can be seen
  return { contrast, inside: a, outside: b, stands: contrast < (soft ? 10 : 13) || contrast < rough * 0.4 || round < (soft ? 0.45 : 0.6) ? 0 : Math.min(1, contrast / 45) * round };
}

// A line: a ribbon unlike both its sides (a road, a river), or an edge between two sides (a coast).
// -> how clearly, 0-1 (0: less than half of it can be seen)
export function lineStands(path, color, px, edge = false, thin = false) {
  let best = 0;
  for (const gap of edge ? [9] : thin ? [5, 8] : [6, 14, 34]) {
    const here = [], n = Math.max(2, Math.round(path.length / 30));
    let seen = 0, all = 0, sum = 0;
    for (let i = 1; i < path.length; i++) {
      const [x, y] = path[i], dx = x - path[i - 1][0], dy = y - path[i - 1][1], d = Math.hypot(dx, dy);
      if (d) {
        const nx = -dy / d * gap * px, ny = dx / d * gap * px, l = color(x + nx, y + ny), r = color(x - nx, y - ny), m = edge ? l : color(x, y);
        if (l && r && m) here.push([look(m), look(l), look(r)]);
      }
      if ((i % Math.max(8, Math.floor(path.length / n)) === 0 || i === path.length - 1) && here.length > 3) {       // a stretch at a time, so texture averages out
        const [m, l, r] = [0, 1, 2].map((k) => mean(here.map((h) => h[k])));
        all++;
        const d = edge ? far(l, r) * 0.6 : Math.min(far(m, l), far(m, r));
        sum += Math.min(40, d);
        if (d > 9) seen++;
        here.length = 0;
      }
    }
    if (all && seen > all * 0.55) best = Math.max(best, seen / all * Math.min(1, sum / all / 25));
  }
  return best;
}
