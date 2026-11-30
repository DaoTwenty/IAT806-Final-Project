// City Score page: a city map plays itself. Streets give the rhythm, detected objects the notes,
// parks and trees a melodic line. Edit mode goes the other way: add objects (or notes), paint them
// into the image, detect again, and hear what changed.
// Data is static (data/cities/), so playback works from any web server. Painting needs the models:
// either this page is served by the local server (detect/server.py), or the page is the published one
// and finds that server on the visitor's computer at LOCAL (run-local.sh); without it, Edit is off.
import { PointsView } from './points-view.js';
import { LinearScanner } from './scanners/linear.js';
import { CircleScanner } from './scanners/circle.js';
import { buildCityNotes } from './music/city.js';
import { STYLES } from './music/styles.js';
import { noteName } from './music/notes.js';
import { Transport } from './music/transport.js';
import { CitySynth } from './outputs/city-synth.js';
import { PianoRoll } from './piano-roll.js';

const $ = id => document.getElementById(id);
const SCANS = { sweep: ['Sweep', LinearScanner], orbit: ['Orbit', CircleScanner] };
const css = getComputedStyle(document.documentElement);
const cssv = k => css.getPropertyValue(k).trim();
const COLORS = { melody: cssv('--melody'), bass: cssv('--bass'), color: cssv('--color'), contour: cssv('--contour'),
                 street: '#9aa7b8', 'main road': '#ffffff' };
// what Edit can add: size in metres (as painted), the part it plays, and whether it belongs on a street
const KINDS = {
  car: { label: 'Car', size: 12, role: 'melody', street: true },
  truck: { label: 'Truck', size: 16, role: 'bass', street: true },
  pool: { label: 'Pool', size: 14, role: 'color', street: false },
};
const LOCAL = 'http://localhost:8090';   // where run-local.sh serves the models
const SRV = { api: null, data: 'data/cities/' };   // api: '' = same server, LOCAL = this computer, null = none
const SEC_PER_EDIT = 100;   // rough painting time per object (one tile) on the laptop, for the progress line

// ---------- state (remembered per browser when storage works) ----------
const KEY = 'city-score-v1';
const S = Object.assign({ city: null, style: 'techno', scan: {}, ver: {}, streets: true, objects: true, regions: true, roll: true },
  (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })());
S.ver ||= {};
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };
{ // a link can pick the view: city.html?city=paris&style=gamelan&scan=orbit&version=edited
  const q = new URLSearchParams(location.search);
  if (q.get('city')) S.city = q.get('city');
  if (STYLES[q.get('style')]) S.style = q.get('style');
  if (SCANS[q.get('scan')] && S.city) S.scan = { ...S.scan, [S.city]: q.get('scan') };
  if (['original', 'edited'].includes(q.get('version')) && S.city) S.ver[S.city] = q.get('version');
}

const synth = new CitySynth();
const view = new PointsView($('view'));
const roll = new PianoRoll($('roll'), { colorFor: cls => COLORS[cls] || '#fff' });
let cities = [], city = null, img = null, data = null, scanner = null, built = { notes: [], hits: [], lanes: [] };
let shownAt = 0;                                   // when the current map appeared (for the fade-in)
const flashes = new Map();                         // note key -> perfTime it sounds
const edit = { on: false, kind: 'car', pending: [], api: false, busy: false, newAt: 0 };
const transport = new Transport({
  outputs: [synth], getNotes: () => built.notes,
  onNote: (n, when) => { flashes.set(n.key, when.perfTime); roll.flash(n, when.perfTime); },
});

// leave room for the title above, the controls below and the edit panel on the right
view.fit = function () {
  if (!this.img) return this.draw();
  const W = this.cv.clientWidth, H = this.cv.clientHeight, top = 64, bottom = (S.roll || edit.on ? 200 : 92);
  const right = edit.on && W > 900 ? 340 : 24;
  const s = Math.min((W - 24 - right) / this.img.width, (H - top - bottom) / this.img.height);
  this.view = { s, x: 24 + (W - 24 - right - this.img.width * s) / 2, y: top + (H - top - bottom - this.img.height * s) / 2 };
  this.draw();
};

// ---------- controls ----------
function buttons(host, items, current, onPick) {
  host.innerHTML = '';
  for (const [id, label] of items) {
    const b = document.createElement('button');
    b.textContent = label; b.className = id === current ? 'on' : '';
    b.onclick = () => { for (const x of host.children) x.classList.toggle('on', x === b); onPick(id); };
    host.appendChild(b);
  }
}
function renderControls() {
  buttons($('cities'), cities.map(c => [c.id, c.label]), S.city, id => { S.city = id; persist(); loadCity(); });
  buttons($('styles'), Object.entries(STYLES).map(([k, s]) => [k, s.label]), S.style, id => { S.style = id; persist(); rebuild(); });
  buttons($('kinds'), Object.entries(KINDS).map(([k, v]) => [k, v.label]), edit.kind, id => { edit.kind = id; });
  renderScanners();
}
function renderScanners() {
  buttons($('scanners'), Object.entries(SCANS).map(([k, [l]]) => [k, l]), scanKind(), id => {
    S.scan[S.city] = id; persist(); makeScanner(); rebuild();
  });
}
function renderVersion() {
  $('version').hidden = !city?.edited;
  buttons($('version'), [['original', 'Original'], ['edited', 'Edited']], version(), id => { S.ver[city.id] = id; persist(); showVersion(); });
}
const scanKind = () => S.scan[S.city] || city?.scanner || 'sweep';
const version = () => (city?.edited && S.ver[city.id] === 'edited') ? 'edited' : 'original';

for (const b of document.querySelectorAll('[data-toggle]')) {
  const k = b.dataset.toggle;
  b.classList.toggle('on', !!S[k]);
  b.onclick = () => {
    S[k] = !S[k]; b.classList.toggle('on', S[k]); persist();
    if (k === 'roll') { $('roll').classList.toggle('hidden', !S.roll); view.fit(); }
  };
}
$('roll').classList.toggle('hidden', !S.roll);

async function togglePlay() {
  if (transport.playing) transport.stop(); else await transport.start();
  $('playIcon').setAttribute('d', transport.playing ? 'M6 5h4v14H6zM14 5h4v14h-4z' : 'M7 5v14l12-7z');
  $('play').setAttribute('aria-label', transport.playing ? 'Stop' : 'Play');
}
$('play').onclick = togglePlay;
addEventListener('keydown', e => {
  if (e.code === 'Space' && !e.repeat && !['INPUT', 'TEXTAREA'].includes(e.target.tagName)) { e.preventDefault(); togglePlay(); }
});

// ---------- city, version, scanner, notes ----------
const loadImage = src => new Promise((ok, err) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = err; i.src = src; });
async function loadVersion(c, which, bust = '') {
  const f = which === 'edited' ? 'edit' : 'image', j = which === 'edited' ? 'edit' : 'city';
  c.cache ||= {};
  if (!c.cache[which] || bust) {
    const [d, i] = await Promise.all([fetch(`${SRV.data}${c.id}/${j}.json${bust}`).then(r => r.json()),
                                      loadImage(`${SRV.data}${c.id}/${f}.jpg${bust}`)]);
    c.cache[which] = { data: d, img: i };
  }
  return c.cache[which];
}

async function loadCity() {
  city = cities.find(c => c.id === S.city) || cities[0];
  S.city = city.id;
  edit.pending = [];
  renderScanners(); renderVersion(); renderEdit();
  $('place').textContent = city.place;
  $('credit').textContent = city.credit;
  await showVersion(true);
}

async function showVersion(fresh = false, bust = '') {
  const c = city, v = await loadVersion(c, version(), bust);
  if (c !== city) return;                          // another city was picked meanwhile
  const sameSize = img && img.width === v.img.width && img.height === v.img.height;
  data = v.data; img = v.img;
  if (fresh || !sameSize) { view._fitted = true; view.setImage(img); makeScanner(); shownAt = performance.now(); }
  else { view.img = img; view.levels = [img]; view._buildLevels(img); }
  rebuild();
}

function makeScanner() {
  if (!img) return;
  const Cls = SCANS[scanKind()][1];
  scanner = new Cls(img.width, img.height);
  if (scanner instanceof CircleScanner) scanner.rx = scanner.ry = 0.47 * Math.min(img.width, img.height);
}

function rebuild() {
  if (!data || !scanner) return;
  const style = STYLES[S.style];
  built = buildCityNotes(data, scanner, style, { w: img.width, h: img.height });
  for (const n of built.notes) if (n.point?.new) n.selected = true;          // outlined in the roll
  synth.setReverb(style.reverb);
  transport.setTempo(style.bpm, style.bars);
  drawRoll();
  const count = k => built.notes.filter(n => n.kind === k).length;
  $('info').textContent = `${style.bpm} BPM · ${noteName(style.root).replace(/-?\d+$/, '')} ${style.scale}`;
  $('info').title = `${built.hits.length} street crossings · ${built.notes.length - built.hits.length - count('contour')} object notes · ` +
                    `${count('contour')} contour notes`;
}

function drawRoll() {
  const style = STYLES[S.style], ghosts = edit.pending.filter(e => e.note).map(e => e.note);
  const ps = [...built.notes, ...ghosts].map(n => n.pitch);
  roll.set([...built.notes, ...ghosts], { bars: style.bars, lo: Math.min(...ps, 36) - 1, hi: Math.max(...ps, 72) + 1,
                                          allowed: [], empty: 'No notes for this map and scanner.' });
}

// ---------- edit mode ----------
function renderEdit() {
  document.body.classList.toggle('editing', edit.on);
  $('editBtn').classList.toggle('on', edit.on);
  $('editPanel').hidden = !edit.on;
  edit.api = SRV.api !== null;
  $('paintBtn').disabled = !edit.api || edit.busy || !edit.pending.length;
  $('clearEdits').disabled = edit.busy || !edit.pending.length;
  $('resetEdits').disabled = !edit.api || edit.busy || !city?.edited;
  $('paintBtn').textContent = edit.pending.length ? `Paint ${edit.pending.length}` : 'Paint';
  // a note about where the models are, unless the line shows something more useful (progress, a result)
  const cur = $('editStatus').textContent;
  if (!edit.busy && (!cur || /^(Connected|Painting needs)/.test(cur))) {
    status(SRV.api === LOCAL ? 'Connected to the models on this computer (localhost:8090).'
         : SRV.api === null ? 'Painting needs the models running on your computer: see "Run it locally" on the project page, then reload.' +
                              (city?.edited ? ' Meanwhile, switch Original / Edited to hear a prepared edit.' : '')
         : '');
  }
}
$('editBtn').onclick = () => { edit.on = !edit.on; renderEdit(); view.fit(); };
$('clearEdits').onclick = () => { edit.pending = []; renderEdit(); drawRoll(); status(''); };
function status(text, busy = false) { $('editStatus').textContent = text; $('editStatus').classList.toggle('busy', busy); }

// cars and trucks go on the nearest street (within ~30 m), so the model paints them on asphalt
function snapToStreet(x, y) {
  const W = img.width, H = img.height, max = 30 / data.metres_per_px * (img.width / data.w);
  let best = null, bd = max * max;
  for (const s of data.streets) for (let i = 0; i < s.pts.length - 1; i++) {
    const [ax, ay] = s.pts[i], [bx, by] = s.pts[i + 1];
    const dx = (bx - ax) * W, dy = (by - ay) * H, L = dx * dx + dy * dy || 1;
    const k = Math.max(0, Math.min(1, ((x - ax) * W * dx + (y - ay) * H * dy) / L));
    const px = ax + (bx - ax) * k, py = ay + (by - ay) * k, d = ((px - x) * W) ** 2 + ((py - y) * H) ** 2;
    if (d < bd) { bd = d; best = [px, py]; }
  }
  return best || [x, y];
}

function addEdit(x, y, note = null) {
  if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return;
  if (!edit.api) return status('Painting needs the models running on your computer: see "Run it locally" on the project page, then reload.');
  const k = KINDS[edit.kind], m = 0.03;                  // keep the brush inside the image
  x = Math.min(1 - m, Math.max(m, x)); y = Math.min(1 - m, Math.max(m, y));
  [x, y] = k.street ? snapToStreet(x, y) : [x, y];
  edit.pending.push({ kind: edit.kind, x, y, note });
  renderEdit(); drawRoll();
  status(`${edit.pending.length} to paint · about ${Math.ceil(edit.pending.length * SEC_PER_EDIT / 60)} min`);
}

// click on the map: place the object there (a drag still pans)
{
  let down = null;
  $('view').addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  $('view').addEventListener('pointerup', e => {
    if (!down || !edit.on || edit.busy || !img) return;
    const moved = Math.hypot(e.clientX - down[0], e.clientY - down[1]); down = null;
    if (moved > 4) return;
    const r = $('view').getBoundingClientRect(), [px, py] = view.screenToPx(e.clientX - r.left, e.clientY - r.top);
    addEdit(px / img.width, py / img.height);
  });
}

// click on the roll: a note for the chosen object's part, placed where the scanner would play it
$('roll').addEventListener('pointerdown', e => {
  if (!edit.on || edit.busy || !scanner) return;
  const r = $('roll').getBoundingClientRect(), g = roll.geom(), style = STYLES[S.style];
  const R = style.roles[KINDS[edit.kind].role], grid = style.grid;
  const beat = Math.round(g.beatAt(e.clientX - r.left) * grid) / grid, pitch = Math.max(R.lo, Math.min(R.hi, g.pitchAt(e.clientY - r.top)));
  if (beat < 0 || beat >= g.total) return;
  const [px, py] = scanner.unmap(beat / g.total, (pitch - R.lo) / (R.hi - R.lo || 1));
  addEdit(px / img.width, py / img.height,
          { key: `ghost:${beat}:${pitch}`, beat, pitch, dur: R.dur, vel: 90, cls: KINDS[edit.kind].role, ghost: true });
});

async function api(path, body) {
  const r = await fetch(SRV.api + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

$('paintBtn').onclick = async () => {
  if (!edit.pending.length || edit.busy) return;
  const c = city, todo = edit.pending.map(({ kind, x, y }) => ({ kind, x, y })), t0 = performance.now();
  const est = todo.length * SEC_PER_EDIT;
  edit.busy = true; renderEdit();
  const tick = setInterval(() => {
    const s = Math.round((performance.now() - t0) / 1000);
    status(`Painting ${todo.length} object${todo.length > 1 ? 's' : ''}, then detecting again… ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} (about ${Math.ceil(est / 60)} min)`, true);
  }, 500);
  try {
    const r = await api('/api/city/edit', { city: c.id, edits: todo });
    c.edited = true; S.ver[c.id] = 'edited'; persist();
    edit.pending = [];
    if (c === city) {
      renderVersion();
      await showVersion(false, `?v=${Date.now()}`);
      edit.newAt = performance.now();
    }
    const found = r.found.length ? r.found.map(p => p.cls).join(', ') : 'nothing new (the detector did not recognise it)';
    status(`Done in ${Math.round(r.ms / 1000)} s. The detector found: ${found}.`);
  } catch (e) {
    status(`Painting failed: ${e.message}`);
  } finally {
    clearInterval(tick); edit.busy = false; renderEdit(); drawRoll();
  }
};

$('resetEdits').onclick = async () => {
  if (edit.busy || !city?.edited) return;
  try {
    await api('/api/city/reset', { city: city.id });
  } catch (e) { return status(`Reset failed: ${e.message}`); }
  city.edited = false;
  if (city.cache) delete city.cache.edited;
  S.ver[city.id] = 'original'; persist();
  renderVersion(); renderEdit();
  await showVersion();
  status('Map reset to the original.');
};

// ---------- drawing ----------
const ease = x => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
function curve(ctx, v, fn, n = 120) {               // a scanner curve: fn(k) -> [t, v] for k in 0..1
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const [t, vv] = fn(i / n), [px, py] = scanner.unmap(t, vv), [sx, sy] = v.pxToScreen(px, py);
    i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy);
  }
}
const roleOfCls = cls => {
  for (const [k, r] of Object.entries(STYLES[S.style].roles)) if (r.classes.includes(cls)) return k;
  return 'color';
};

view.overlay = (ctx, v) => {
  if (!img || !data) return;
  const now = performance.now(), age = now - shownAt, W = img.width, H = img.height;
  const P = (x, y) => v.pxToScreen(x * W, y * H);
  const [x0, y0] = v.pxToScreen(0, 0), [x1, y1] = v.pxToScreen(W, H);
  ctx.fillStyle = 'rgba(7,9,14,0.38)'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);      // calm the photo down
  const lit = n => { const t = flashes.get(n.key); return t !== undefined && now - t >= 0 && now - t < 420 ? 1 - (now - t) / 420 : 0; };

  // regions: parks, trees, water. They glow while their contour sings.
  if (S.regions) {
    const a = ease((age - 200) / 900), glow = new Map();
    for (const n of built.notes) if (n.kind === 'contour') { const f = lit(n); if (f) glow.set(n.region, Math.max(glow.get(n.region) || 0, f)); }
    data.regions.forEach((r, i) => {
      ctx.beginPath();
      r.pts.forEach(([x, y], k) => { const [sx, sy] = P(x, y); k ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
      ctx.closePath();
      const g = glow.get(i) || 0;
      ctx.fillStyle = `rgba(94,230,160,${(0.08 + 0.25 * g) * a})`; ctx.fill();
      ctx.lineWidth = 1 + g; ctx.strokeStyle = `rgba(94,230,160,${(0.5 + 0.5 * g) * a})`; ctx.stroke();
    });
  }

  // streets draw in, then the lanes where they become hits
  if (S.streets) {
    const a = ease(age / 900);
    for (const s of data.streets) {
      const main = s.cls === 'Main road';
      ctx.beginPath();
      s.pts.forEach(([x, y], i) => { const [sx, sy] = P(x, y); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
      ctx.lineWidth = main ? 2 : 1.2;
      ctx.strokeStyle = `rgba(233,238,245,${(main ? 0.7 : 0.45) * a})`; ctx.stroke();
    }
    ctx.setLineDash([3, 5]); ctx.lineWidth = 1.2; ctx.strokeStyle = `rgba(79,200,255,${0.6 * a})`;
    for (const lv of built.lanes) { curve(ctx, v, k => [k, lv]); ctx.stroke(); }
    ctx.setLineDash([]);
  }

  // every detection, faint, popping up in scan order (the ones that play are drawn below)
  if (S.objects) {
    for (const p of data.points) {
      if (p.conf < 0.2) continue;
      const m = scanner.map(p.x * W, p.y * H), k = ease((age - 400 - (m ? m.t : 0.5) * 1400) / 500);
      if (k <= 0) continue;
      const [sx, sy] = P(p.x, p.y);
      ctx.globalAlpha = 0.45 * k * (m ? 1 : 0.4);
      ctx.fillStyle = COLORS[roleOfCls(p.cls)];
      ctx.fillRect(sx - 1.2, sy - 1.2, 2.4, 2.4);
      if (p.new) {                                   // found again after painting
        const pulse = 0.5 + 0.5 * Math.sin((now - edit.newAt) / 300);
        ctx.globalAlpha = 0.6 + 0.4 * pulse;
        ctx.beginPath(); ctx.arc(sx, sy, 9 + 3 * pulse, 0, Math.PI * 2);
        ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  // the notes: street crossings, contour steps and the objects that play
  for (const n of built.notes) {
    const street = n.kind === 'street', contour = n.kind === 'contour';
    if (street ? !S.streets : contour ? !S.regions : !S.objects) continue;
    const k = ease((age - 600 - n.t * 1400) / 500);
    if (k <= 0) continue;
    const [sx, sy] = P(n.x, n.y), f = lit(n), col = COLORS[n.kind] || '#fff';
    if (contour && !f) continue;                     // the line itself is the region outline
    const r = (street ? 2.4 : 3.6) * k;
    ctx.globalAlpha = Math.min(1, k);
    ctx.beginPath(); ctx.arc(sx, sy, r + f * 3, 0, Math.PI * 2);
    ctx.fillStyle = street ? (n.cls === 'main road' ? '#fff' : '#b9c4d3') : col; ctx.fill();
    if (f > 0) {
      ctx.beginPath(); ctx.arc(sx, sy, r + 4 + (1 - f) * 16, 0, Math.PI * 2);
      ctx.lineWidth = 2 * f + 0.5; ctx.strokeStyle = street ? `rgba(255,255,255,${f})` : col; ctx.globalAlpha = f; ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // edits waiting to be painted
  for (const e of edit.pending) {
    const K = KINDS[e.kind], [sx, sy] = P(e.x, e.y);
    const rad = K.size / 2 / data.metres_per_px * (W / data.w) * v.view.s;
    ctx.setLineDash([4, 4]); ctx.lineWidth = 2; ctx.strokeStyle = COLORS[K.role];
    ctx.beginPath(); ctx.arc(sx, sy, Math.max(6, rad), 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }

  // playhead
  if (scanner instanceof CircleScanner) {
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(233,238,245,0.25)'; curve(ctx, v, k => [k, 1]); ctx.stroke();
  }
  if (transport.playing) {
    const ph = transport.phase;
    ctx.lineWidth = 2; ctx.strokeStyle = '#4fc8ff'; curve(ctx, v, k => [ph, k], 2); ctx.stroke();
  }
};

addEventListener('resize', () => view.fit());

(function frame() {
  view.draw();
  roll.draw(transport.phase, transport.playing);
  for (const [k, t] of flashes) if (performance.now() - t > 600) flashes.delete(k);
  requestAnimationFrame(frame);
})();

// ---------- start ----------
// find the models: this page's own server first (the local version), then this computer (published page)
async function findServer() {
  const up = async base => {
    try {
      const r = await fetch(`${base}/api/paint/health`, { signal: AbortSignal.timeout(base ? 3000 : 15000) });
      return r.ok && !!(await r.json()).ok;
    } catch { return false; }
  };
  if (await up('')) return { api: '', data: 'data/cities/' };
  if (!['localhost', '127.0.0.1'].includes(location.hostname) && await up(LOCAL)) return { api: LOCAL, data: `${LOCAL}/web/data/cities/` };
  return { api: null, data: 'data/cities/' };
}

findServer().then(srv => Object.assign(SRV, srv)).then(() => fetch(`${SRV.data}index.json`)).then(r => r.json()).then(list => {
  cities = list;
  if (!cities.some(c => c.id === S.city)) S.city = cities[0].id;
  renderControls();
  loadCity();
}).catch(() => { $('place').textContent = 'No city data found (data/cities/index.json).'; });
