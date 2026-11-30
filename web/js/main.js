// Page wiring for module 1 (sources -> points). The reusable parts live in points-view.js,
// colors.js and api.js; this file only connects them to the sidebar.
import { api } from './api.js';
import { makeColorMap } from './colors.js';
import { PointsView } from './points-view.js';
import { drawShapes, shapeClasses, shapeColor, mergeShapeDocs } from './shapes-layer.js';

const $ = id => document.getElementById(id);
const colorFor = makeColorMap();
const view = new PointsView($('view'), {
  colorFor,
  label: p => `${p.cls} · ${p.conf.toFixed(2)}`,
});

const DETECT_FLOOR = 0.05;   // detect once at a low threshold; the slider filters in the browser
const state = { snaps: [], current: null, conf: 0.25, hidden: new Set(), hiddenShapes: new Set() };
const shapesDoc = () => mergeShapeDocs(state.current?.shapes, state.current?.osm);
view.overlay = (ctx, v) => drawShapes(ctx, v, shapesDoc(), { show: s => !state.hiddenShapes.has(s.cls) });

const shown = p => p.conf >= state.conf && !state.hidden.has(p.cls);
const currentPoints = () => state.current?.points?.points || [];

// ---------- snapshots ----------
async function loadSnapshots(select) {
  state.snaps = await api.snapshots();
  $('snap').innerHTML = state.snaps.map(s => `<option value="${s.name}">${s.name}</option>`).join('');
  $('empty').classList.toggle('show', !state.snaps.length);
  const name = select && state.snaps.some(s => s.name === select) ? select : state.snaps[0]?.name;
  if (name) await selectSnapshot(name);
}

async function selectSnapshot(name) {
  const s = state.snaps.find(x => x.name === name);
  state.current = s;
  $('snap').value = name;
  const img = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error(`could not load ${s.url}`));
    im.src = s.url;
  });
  if (state.current !== s) return;   // another snapshot was picked while this one loaded
  view.setImage(img);
  view.setPoints(currentPoints());
  renderMeta();
  renderPoints();
  renderShapes();
  if (s.points?.model && [...$('model').options].some(o => o.value === s.points.model)) $('model').value = s.points.model;
}

function renderMeta() {
  const m = state.current?.meta || {}, p = state.current?.points;
  const bits = [`${m.width ?? '?'} × ${m.height ?? '?'} px`];
  if (m.metres_per_px) bits.push(`${m.metres_per_px} m/px`);
  bits.push(m.source === 'upload' ? 'uploaded image' : 'aerial snapshot');
  if (p) bits.push(`detected with ${p.model}${p.params?.tile ? `, ${p.params.tile} px tiles` : ''}`);
  else bits.push('not detected yet');
  $('snapMeta').textContent = bits.join(' · ');
  $('attr').textContent = m.attribution || m.license
    ? `Imagery: ${[m.attribution, m.license].filter(Boolean).join(' · ')}` : '';
}

// ---------- points panel ----------
function renderPoints() {
  const pts = currentPoints();
  const counts = new Map();
  for (const p of pts) if (p.conf >= state.conf) counts.set(p.cls, (counts.get(p.cls) || 0) + 1);
  const classes = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const visible = pts.filter(shown).length;

  $('count').textContent = state.current?.points ? `${visible} shown` : '';
  $('classes').innerHTML = !state.current?.points
    ? '<li class="empty">Run detection to get points.</li>'
    : classes.length ? classes.map(([cls, n]) => `
        <li class="${state.hidden.has(cls) ? 'off' : ''}">
          <label><input type="checkbox" data-cls="${cls}" ${state.hidden.has(cls) ? '' : 'checked'}>
          <span class="sw" style="background:${colorFor(cls)}"></span>${cls}<span class="n">${n}</span></label>
        </li>`).join('')
      : '<li class="empty">Nothing above this confidence.</li>';
  view.setVisible(shown);
}

$('classes').addEventListener('change', e => {
  const cls = e.target.dataset.cls;
  if (!cls) return;
  e.target.checked ? state.hidden.delete(cls) : state.hidden.add(cls);
  renderPoints();
});
$('all').onclick = () => { state.hidden.clear(); renderPoints(); };
$('none').onclick = () => { currentPoints().forEach(p => state.hidden.add(p.cls)); renderPoints(); };
$('conf').oninput = e => {
  state.conf = Number(e.target.value);
  $('confOut').textContent = state.conf.toFixed(2);
  renderPoints();
};

$('export').onclick = () => {
  if (!state.current?.points) return;
  const doc = { ...state.current.points, filter: { min_conf: state.conf, hidden: [...state.hidden] },
                points: currentPoints().filter(shown) };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 1)], { type: 'application/json' }));
  a.download = `${state.current.name}.points.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};

// ---------- shapes panel ----------
function renderShapes() {
  const doc = shapesDoc(), rows = shapeClasses(doc);
  $('osmBtn').disabled = !state.current?.meta?.bbox;
  $('shapeCount').textContent = doc ? `${doc.shapes.length} shapes` : '';
  $('shapeClasses').innerHTML = !doc ? '<li class="empty">Not detected yet.</li>'
    : rows.map(r => `
      <li class="${state.hiddenShapes.has(r.cls) ? 'off' : ''}">
        <label><input type="checkbox" data-shape="${r.cls}" ${state.hiddenShapes.has(r.cls) ? '' : 'checked'}>
        <span class="sw" style="background:${shapeColor(doc, r.cls)};border-radius:2px"></span>${r.cls}
        <span class="n">${r.n} ${r.kind === 'line' ? 'lines' : 'areas'} · ${Math.round(r.cover * 100)}%</span></label>
      </li>`).join('') || '<li class="empty">No shapes found.</li>';
  view.draw();
}
$('shapeClasses').addEventListener('change', e => {
  const c = e.target.dataset.shape;
  if (!c) return;
  e.target.checked ? state.hiddenShapes.delete(c) : state.hiddenShapes.add(c);
  renderShapes();
});
$('osmBtn').onclick = async () => {
  if (!state.current) return;
  const btn = $('osmBtn'), cur = state.current;
  const say = (t, k = '') => { $('shapeStatus').textContent = t; $('shapeStatus').className = `status ${k}`; };
  btn.disabled = true; say('Asking OpenStreetMap…', 'busy');
  try {
    cur.osm = await api.osm(cur.name);
    if (state.current === cur) renderShapes();
    say(`${cur.osm.shapes.length} map shapes · ${cur.osm.attribution}`);
  } catch (e) { say(e.message, 'err'); }
  finally { btn.disabled = false; }
};
$('runShapes').onclick = async () => {
  if (!state.current) return;
  const btn = $('runShapes'), t0 = performance.now(), cur = state.current;
  const say = (t, k = '') => { $('shapeStatus').textContent = t; $('shapeStatus').className = `status ${k}`; };
  btn.disabled = true;
  const tick = setInterval(() => say(`Segmenting… ${((performance.now() - t0) / 1000).toFixed(0)} s (CPU)`, 'busy'), 500);
  try {
    cur.shapes = await api.shapes(cur.name);
    if (state.current === cur) renderShapes();
    say(`${cur.shapes.shapes.length} shapes in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  } catch (e) { say(e.message, 'err'); }
  finally { clearInterval(tick); btn.disabled = false; }
};

// ---------- detection ----------
function status(text, kind = '') { $('status').textContent = text; $('status').className = `status ${kind}`; }

$('run').onclick = async () => {
  if (!state.current) return;
  const btn = $('run'), t0 = performance.now();
  btn.disabled = true;
  const tick = setInterval(() => status(`Detecting… ${((performance.now() - t0) / 1000).toFixed(0)} s (CPU, first run also downloads the model)`, 'busy'), 500);
  try {
    const doc = await api.detect({ name: state.current.name, model: $('model').value,
                                   tile: Number($('tile').value), conf: DETECT_FLOOR });
    state.current.points = doc;
    view.setPoints(doc.points);
    renderMeta();
    renderPoints();
    status(`${doc.points.length} detections in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  } catch (e) {
    status(e.message, 'err');
  } finally {
    clearInterval(tick);
    btn.disabled = false;
  }
};

// ---------- upload ----------
$('file').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const name = f.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60) || 'image';
  status(`Uploading ${f.name}…`, 'busy');
  try {
    await api.upload(name, f);
    await loadSnapshots(name);
    $('model').value = 'yolo11s.pt';   // an uploaded photo is usually not aerial
    status(`Uploaded as "${name}". Pick a model and run detection.`);
  } catch (err) { status(err.message, 'err'); }
};

// ---------- fetch aerial ----------
$('toggleFetch').onclick = () => { $('fetchForm').hidden = !$('fetchForm').hidden; };
$('preset').onclick = () => {
  const f = $('fetchForm').elements;
  f.name.value = 'valenzuela_example';
  f.tms.value = 'https://tiles.openaerialmap.org/6aea86f4b382180109597089/1/6aea86f4b38218010959708c/{z}/{x}/{y}';
  [f.w.value, f.s.value, f.e.value, f.n.value] = [121.000658, 14.705032, 121.005616, 14.708329];
  f.zoom.value = 20;
  f.attribution.value = 'OMM/PACSII/@geoleighyers via OpenAerialMap';
};
$('fetchForm').onsubmit = async e => {
  e.preventDefault();
  const f = e.target.elements, btn = e.submitter;
  btn.disabled = true;
  status('Fetching tiles…', 'busy');
  try {
    const { name } = await api.fetchSnapshot({
      name: f.name.value, tms: f.tms.value.trim(), zoom: Number(f.zoom.value), attribution: f.attribution.value,
      bbox: [f.w.value, f.s.value, f.e.value, f.n.value].map(Number),
    });
    await loadSnapshots(name);
    $('model').value = 'yolo11s-obb.pt';
    $('fetchForm').hidden = true;
    status(`Fetched "${name}". Run detection next.`);
  } catch (err) { status(err.message, 'err'); }
  finally { btn.disabled = false; }
};

$('snap').onchange = e => selectSnapshot(e.target.value).catch(err => status(err.message, 'err'));

// ---------- boot ----------
(async () => {
  const models = await api.models();
  $('model').innerHTML = models.map(m => `<option value="${m.file}" title="${m.label}">${m.file} · ${m.label}</option>`).join('');
  await loadSnapshots();
})().catch(e => status(`Server not reachable: ${e.message}`, 'err'));
