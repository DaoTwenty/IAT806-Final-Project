// The sound atlas page: every scene of scenes.js as a plate to click, played live by the same engine
// as the map (engine.js). Scenes are only numbers, so one turns into the next by gliding, two can be
// blended with a slider, and a journey is a scene whose numbers move by themselves.

import { makeEngine } from './engine.js';
import { SERIES, SCENES, FX, settings, messages, sceneNotes } from './scenes.js';

const LOUD = await import('../atlas/loudness.js').then((m) => m.LOUD).catch(() => ({}));   // measured; optional
const COLORS = ['#4fc8ff', '#ff8f6b', '#7fe0a8', '#f2c14e', '#b9a2ff', '#ff86b3', '#9fb0c3'];
const $ = (id) => document.getElementById(id);
const engine = makeEngine();

let now = null, prev = null, blend = 1, playing = false, drift = false, driftAt = 0, step = 0, nextStep = 0;
const shown = {}, sent = new Map(), extra = Object.fromEntries(FX.map((k) => [k, 0]));
let volume = 0.8, trim = 1;

// ---------------------------------------------------------------- the plates
SERIES.forEach((series, i) => {
  const color = COLORS[i % COLORS.length], sec = document.createElement('section'), solo = series.list[0].solo;
  series.color = color;
  sec.className = 'series';
  sec.id = `s${i}`;
  sec.style.setProperty('--c', color);
  sec.innerHTML = `<h2></h2><p></p><div class="plates${solo ? ' small' : ''}"></div>`;
  sec.querySelector('h2').textContent = series.name;
  sec.querySelector('p').textContent = series.about;
  let family = '';
  for (const sc of series.list) {
    const box = sec.querySelector('.plates');
    if (sc.family && sc.family !== family) { family = sc.family; const h = document.createElement('h3'); h.textContent = family; box.append(h); }
    const b = document.createElement('button');
    b.className = 'plate';
    b.innerHTML = '<span class="pic"></span><b></b>';
    b.style.setProperty('--pic', `url("${new URL(`../atlas/${sc.id}.webp`, import.meta.url)}")`);
    b.querySelector('b').textContent = sc.title;
    if (!solo) { const s = document.createElement('small'); s.textContent = sc.line; b.append(s); }
    b.addEventListener('click', () => { if (sc === now && playing) stop(); else { setDrift(false); go(sc); } });
    sc.el = b;
    sc.color = color;
    box.append(b);
  }
  $('list').append(sec);
  const a = document.createElement('a');
  a.href = `#s${i}`;
  a.style.setProperty('--c', color);
  a.append(series.name, Object.assign(document.createElement('span'), { textContent: series.list.length }));
  $('nav').append(a);
});

// ---------------------------------------------------------------- playing
function go(sc) {
  engine.unlock();
  prev = now && now !== sc ? now : prev;
  now?.el.classList.remove('on');
  now = sc;
  now.el.classList.add('on');
  now.t0 = performance.now();
  playing = true;
  blend = 1;
  $('blend').value = 1;
  $('blend').disabled = !prev;
  $('from').textContent = prev ? prev.title : 'Previous';
  $('title').textContent = sc.title;
  $('line').textContent = sc.line;
  $('stop').disabled = false;
  document.documentElement.style.setProperty('--c', sc.color);
  $('onMap').hidden = !sc.at;
  if (sc.at) $('onMap').href = `index.html#${sc.at[2]}/${sc.at[1]}/${sc.at[0]}`;
  driftAt = performance.now() + (sc.path ? settings(sc).seconds * 1000 : 24000);
}

function stop() {
  playing = false;
  setDrift(false);
  now?.el.classList.remove('on');
  $('stop').disabled = true;
  $('title').textContent = 'Stopped';
  $('line').textContent = 'Pick a plate, or let it drift.';
}

function setDrift(on) { drift = on; $('drift').classList.toggle('on', on); }
function wander() {
  const pool = SCENES.filter((s) => !s.solo && s !== now && s !== prev);
  go(pool[Math.floor(Math.random() * pool.length)]);
}

const at = (sc) => settings(sc, sc.path ? ((performance.now() - (sc.t0 || 0)) / 1000) % settings(sc).seconds : 0);

function tick() {
  if (engine.error) $('line').textContent = engine.error;
  if (drift && performance.now() > driftAt) wander();
  const msgs = [], put = (k, v) => { if (!sent.has(k) || Math.abs(sent.get(k) - v) > 0.001) { sent.set(k, v); msgs.push([k, 'f', v]); } };
  if (now) {
    const a = at(now), b = prev && blend < 1 ? at(prev) : null;
    const goal = { ...a.values };
    if (b) for (const k in goal) goal[k] = a.values[k] * blend + b.values[k] * (1 - blend);
    for (const k of FX) goal[`fx/${k}`] = Math.min(1, goal[`fx/${k}`] + extra[k]);
    for (const k in goal) {
      shown[k] = k in shown ? shown[k] + (goal[k] - shown[k]) * 0.045 : goal[k];       // about a second to arrive
      if (Math.abs(goal[k] - shown[k]) < 0.002) shown[k] = goal[k];
      put(`/${k}`, shown[k]);
    }
    const tune = b && blend < 0.5 ? b : a, rest = messages({ ...tune, values: goal }).filter((m) => /notes|scale|source/.test(m[0]));
    const key = JSON.stringify(rest);
    if (sent.get('rest') !== key) { sent.set('rest', key); msgs.push(...rest); }
    const loud = LOUD[now.id] ?? -21, want = 10 ** (Math.max(-6, Math.min(9, -20 - loud)) / 20);
    trim += (want - trim) * 0.045;
  }
  put('/transport/play', playing ? 1 : 0);
  put('/mix/master', 0.7 * volume * trim / 0.8);
  // the few scenes with a part of their own
  const sc = now && blend < 0.5 && prev ? prev : now;
  if (playing && sc?.notes.length) {
    if (nextStep < performance.now() - 300) nextStep = performance.now();
    while (nextStep <= performance.now()) { engine.send([['/note/step', 'i', step % 3360], ...sceneNotes(sc, step++)], nextStep); nextStep += 15000 / sc.tempo; }
  }
  if (msgs.length) engine.send(msgs);
}
setInterval(tick, 33);

// ---------------------------------------------------------------- controls
$('stop').addEventListener('click', stop);
$('drift').addEventListener('click', () => { if (drift) setDrift(false); else { setDrift(true); wander(); } });
$('blend').addEventListener('input', (e) => { blend = +e.target.value; });
addEventListener('keydown', (e) => { if (e.key === 'Escape') stop(); });
const slider = (label, value, set) => {
  const l = document.createElement('label'), i = Object.assign(document.createElement('input'), { type: 'range', min: 0, max: 1, step: 0.01, value });
  l.append(label, i);
  i.addEventListener('input', () => set(+i.value));
  $('fx').append(l);
};
slider('Volume', volume, (v) => { volume = v; });
for (const k of FX) slider({ crush: 'Crush', drift: 'Tape drift', echo: 'Echo', chop: 'Chop' }[k] || k[0].toUpperCase() + k.slice(1), 0, (v) => { extra[k] = v; });

// the live spectrum above the player
const cv = $('scope'), g = cv.getContext('2d'), bins = new Uint8Array(1024);
(function draw() {
  requestAnimationFrame(draw);
  if (!engine.analyser) return;
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== w) { cv.width = w; cv.height = h; }
  engine.analyser.getByteFrequencyData(bins);
  g.clearRect(0, 0, w, h);
  g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--c');
  const n = Math.floor(w / 4), nyq = engine.context.sampleRate / 2;
  for (let i = 0; i < n; i++) {
    const f = 40 * (12000 / 40) ** (i / n), v = bins[Math.min(1023, Math.round(f / nyq * 1024))] / 255;
    g.globalAlpha = 0.25 + 0.75 * v;
    g.fillRect(i * 4, h - v * h, 2, v * h);
  }
})();

window.atlas = { engine, go, SCENES, get now() { return now; } };   // for the browser console
