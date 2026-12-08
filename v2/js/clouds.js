// Clouds over the parts of the map that have not loaded yet (and beyond the poles). They part when the
// land below arrives, drift slowly, and move with the map. Drawn by a small shader, only while needed.

// small clouds over places where the map is changing: { at: [x, y], r } in world units, on, c: how thick now
export const puffs = [];

const VERT = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }';
const FRAG = `precision highp float;
uniform sampler2D mask; uniform vec2 size, shift; uniform float time;
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.7; a *= 0.5; } return s; }
void main() {
  vec2 px = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y), uv = px / size;
  // the mask, pushed around by slow noise and softened, so no tile edge shows
  vec2 s = (px + shift) / 70.0, bend = (vec2(noise(s + time * 0.03), noise(s + 9.1)) + 0.6 * vec2(noise(s * 2.3 + 3.0), noise(s * 2.3 + 17.0)) - 0.8) * 38.0;
  float m = 0.0, n = 0.0;
  for (int i = -3; i <= 3; i++) for (int j = -3; j <= 3; j++) { float k = exp(-float(i * i + j * j) * 0.16); m += k * texture2D(mask, uv + (bend + vec2(i, j) * 20.0) / size).r; n += k; }
  m /= n;
  if (m < 0.004) { gl_FragColor = vec4(0.0); return; }
  vec2 q = (px + shift) / 210.0 + vec2(time * 0.012, time * 0.004);
  vec2 warp = vec2(fbm(q + time * 0.01), fbm(q + 5.2));
  float d = fbm(q + 1.3 * warp), above = fbm(q + 1.3 * warp + vec2(-0.16, -0.2));
  float edge = 0.95 - 1.45 * m, a = smoothstep(edge, edge + 0.42, d);
  float light = clamp(0.5 + (d - above) * 2.2 + (d - 0.45) * 0.7, 0.0, 1.0);
  vec3 c = mix(vec3(0.43, 0.49, 0.56), vec3(0.90, 0.90, 0.88), light);
  gl_FragColor = vec4(c * a, a);
}`;

export function makeClouds(imagery) {
  const canvas = document.createElement('canvas'), small = document.createElement('canvas'), m = small.getContext('2d');
  canvas.id = 'clouds';
  document.getElementById('map').after(canvas);
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false });
  if (!gl) return { draw() {} };                       // no WebGL: the plain cloud-grey background stays
  const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
  gl.bindAttribLocation(prog, 0, 'p');
  gl.linkProgram(prog);
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const at = Object.fromEntries(['size', 'shift', 'time'].map((n) => [n, gl.getUniformLocation(prog, n)]));

  const cover = new Map();                             // cloud over each tile now, 0-1
  let shift = [0, 0], last = null, before = 0, clear = false;

  return {
    draw(view, w, h) {
      const now = performance.now();
      if (now - before < 30) return;
      const fade = 1 - Math.exp(-Math.min(200, now - before) / 500);
      before = now;
      // move with the map (zooming leaves them in place)
      if (last && last.zoom === view.zoom) { shift[0] += (view.cx - last.cx - Math.round(view.cx - last.cx)) * view.scale; shift[1] += (view.cy - last.cy) * view.scale; }
      last = { cx: view.cx, cy: view.cy, zoom: view.zoom };

      // how much cloud over each tile: none once loaded, thin over a very coarse stand-in, full over nothing
      const tiles = imagery.visible(view), keys = new Set();
      let most = 0;
      for (const t of tiles) {
        const e = imagery.cache.get(t.key), a = e?.state === 'ready' ? null : imagery.ancestor(t);
        const goal = e?.state === 'ready' ? 0 : a ? Math.max(0, Math.min(0.7, (Math.log2(1 / a.s) - 2) * 0.2)) : 1;
        const c = cover.has(t.key) ? cover.get(t.key) + (goal - cover.get(t.key)) * fade : goal;
        t.c = c < 0.01 ? 0 : c;
        cover.set(t.key, t.c);
        keys.add(t.key);
        most = Math.max(most, t.c);
      }
      for (const k of cover.keys()) if (!keys.has(k)) cover.delete(k);
      const top = (0 - view.cy) * view.scale + h / 2, bottom = top + view.scale;
      if (top > 0 || bottom < h) most = 1;
      for (const q of puffs) { q.c += ((q.on ? 1 : 0) - q.c) * (1 - (1 - fade) ** (q.on ? 2.2 : 1.1)); if (q.c > 0.02) most = 1; }
      for (let i = puffs.length - 1; i >= 0; i--) if (!puffs[i].on && puffs[i].c < 0.02) puffs.splice(i, 1);
      if (most === 0) { if (!clear) { canvas.style.display = 'none'; clear = true; } return; }
      if (clear) { canvas.style.display = ''; clear = false; }

      const W = Math.ceil(w / 2), H = Math.ceil(h / 2), S = 12, over = 50;   // clouds reach past the gap, so it never shows
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; gl.viewport(0, 0, W, H); }
      if (small.width !== Math.ceil(w / S) || small.height !== Math.ceil(h / S)) { small.width = Math.ceil(w / S); small.height = Math.ceil(h / S); }
      m.fillStyle = '#000';
      m.fillRect(0, 0, small.width, small.height);
      m.globalCompositeOperation = 'lighten';
      for (const t of tiles) if (t.c) { const v = Math.round(t.c * 255), r = 60 * t.c; m.fillStyle = `rgb(${v},${v},${v})`; m.fillRect((t.sx - r) / S, (t.sy - r) / S, (t.size + 2 * r) / S, (t.size + 2 * r) / S); }
      for (const q of puffs) { const v = Math.round(q.c * 255), x = (q.at[0] - view.cx - Math.round(q.at[0] - view.cx)) * view.scale + w / 2, y = (q.at[1] - view.cy) * view.scale + h / 2; m.fillStyle = `rgb(${v},${v},${v})`; m.beginPath(); m.arc(x / S, y / S, (q.r * view.scale * 1.15 + 45) / S, 0, 7); m.fill(); }
      m.fillStyle = '#fff';
      if (top > 0) m.fillRect(0, 0, small.width, (top + over) / S);
      if (bottom < h) m.fillRect(0, (bottom - over) / S, small.width, small.height);
      m.globalCompositeOperation = 'source-over';
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, small);
      gl.uniform2f(at.size, W, H);
      gl.uniform2f(at.shift, shift[0] / 2, shift[1] / 2);
      gl.uniform1f(at.time, now / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
