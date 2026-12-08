// The map sketch (p5.js, instance mode).
//   Map:    drag to move, scroll or pinch to zoom, double-click to zoom in (shift: out), + / - keys,
//           click a point to inspect it, H hides the side panel, Esc closes the inspector.
//   Music:  a sweep reads the map into a grid (time × pitch); the grid becomes musical data
//           (notes, curves, profiles, global values), shown in the score window and on the map,
//           moving with the playhead. Space plays / pauses. Nothing is sent anywhere yet.
// The view is kept in the address (#zoom/lat/lon) so any place can be shared as a link.

import { View } from './view.js';
import { makeLayers } from './sources.js';
import { buildPanel } from './ui.js';
import { makeInspector } from './inspect.js';
import { LinearSweep, OrbitSweep, JourneySweep, drawSweep } from './sweeps.js';
import { sampleGrid } from './sampler.js';
import { toMusic, noteName } from './music.js';
import { makeScore, renderInfo } from './score.js';
import { buildControls } from './controls.js';
import { PALETTE, NAMES } from './palette.js';
import { makeLive } from './live.js';
import { makeEngine } from './engine.js';
import { loadOptions, saveOptions, buildSoundPanel } from './sound-panel.js';
import { makeSequencer } from './sequencer.js';
import { buildNotesView } from './notes-view.js';
import { DATA } from './tiles.js';
import { makeClouds } from './clouds.js';
import { makeMenus } from './menus.js';
import { makeCompose } from './compose.js';
import { drawEdits } from './edits.js';
import { buildGlobalView } from './global-view.js';

const START = [-123.12, 49.26, 10];   // Vancouver

const settings = { mode: 'global', send: false, sweep: 'linear', angle: 0, T: 64, P: 24, landSource: 'esri', playing: true, journey: null, picking: false };

new p5((p) => {
  let view, layers, ui, inspector, canvas, controls, score;
  let dragging = false, last = null, down = null, clickTimer = 0;
  let target = null;                 // smooth zoom: { zoom, sx, sy }
  let hashTimer = 0;

  // reading the map
  let music = null, sweep = null, analyzing = false, dirty = true, token = 0;
  let lastView = '', lastChange = 0, analyzedView = '', analyzedZoom = null;
  // the playhead, in steps (0 to T)
  let step = 0, lastMs = 0;
  const infoCache = {};
  // global mode
  let clouds, menus, compose, globalView, live, seq, notesView, toggleSound = () => {};
  // lazy drawing: the last frame's key, and whether a control changed since
  let lastDrawKey = '', uiDirty = true;
  let lastPick = 0;
  for (const type of ['input', 'change', 'click', 'keydown', 'pointerup']) document.addEventListener(type, () => { uiDirty = true; }, true);

  p.setup = () => {
    canvas = p.createCanvas(p.windowWidth, p.windowHeight);
    canvas.parent('map');
    view = View.fromHash(location.hash) || new View(...START);
    view.clamp(p.height);
    layers = makeLayers(p);
    ui = buildPanel(p, layers);
    inspector = makeInspector(p, layers);
    score = makeScore(document.getElementById('scoreCanvas'), () => ({ step, analyzing }));
    controls = buildControls(p, p.select('#scoreBar'), settings, score, () => { dirty = true; });
    const soundOptions = loadOptions();
    globalView = buildGlobalView(document.getElementById('globalWin'), {
      onSend: (on) => { settings.send = on; live.setSend(on); },
      onReset: () => live.resetRanges(),
      options: soundOptions,
      onOption: () => { saveOptions(soundOptions); live.changed(); },
    });
    const engine = makeEngine();
    for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => engine.unlock());
    live = makeLive(layers, globalView, soundOptions, engine);
    buildSoundPanel(document.querySelector('#globalWin .gbody'), soundOptions, () => live.changed());
    seq = makeSequencer(layers, soundOptions, (messages, when) => {
      engine.send(messages, when);
      if (settings.send) fetch('osc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }) }).catch(() => {});
    });
    notesView = buildNotesView(document.querySelector('#globalWin .gbody'), soundOptions, seq, () => { saveOptions(soundOptions); live.changed(); });
    // notes column right after the Sound column
    const gb = document.querySelector('#globalWin .gbody');
    gb.insertBefore(gb.querySelector('.gcol.notes'), gb.children[1]);
    toggleSound = () => { soundOptions.playing = !soundOptions.playing; saveOptions(soundOptions); globalView.showTransport(); live.changed(); };
    document.getElementById('toSweep').addEventListener('click', () => setMode('sweep'));
    document.getElementById('toGlobal').addEventListener('click', () => setMode('global'));
    setMode(settings.mode);
    clouds = makeClouds(layers.imagery);
    compose = makeCompose(layers, seq, () => view);
    menus = makeMenus(() => { inspector.close(); uiDirty = true; });
    lastMs = p.millis();
  };

  p.draw = () => {
    const drawStart = performance.now();
    if (target) {
      const dz = (target.zoom - view.zoom) * 0.25;
      view.zoomAt(target.sx, target.sy, p.width, p.height, Math.abs(dz) < 0.002 ? target.zoom - view.zoom : dz);
      if (Math.abs(target.zoom - view.zoom) < 0.002) target = null;
    }

    // redraw the map only when something it shows changed: the view, newly loaded data, the
    // mouse, a setting, a zoom animation, tiles still being restyled, or the sweep playing
    const vkey = `${view.toHash()}|${p.width}x${p.height}`;
    const drawKey = `${vkey}|${DATA.version}|${p.mouseX | 0},${p.mouseY | 0}`;
    const pending = layers.imagery.pending || layers.regions.some((L) => L.on && L.pending);
    const redraw = drawKey !== lastDrawKey || uiDirty || target || dragging || pending || settings.mode === 'sweep';
    lastDrawKey = drawKey;
    uiDirty = false;
    if (redraw) {
      p.background(126, 138, 150);      // cloud grey; the clouds themselves are drawn over it (clouds.js)
      if (layers.imagery.on) { layers.imagery.draw(view); drawEdits(p.drawingContext, view.cx - p.width / 2 / view.scale, view.cy - p.height / 2 / view.scale, view.scale, p.width, p.height); }
      for (const L of layers.regions) if (L.on) L.draw(view);
      const osm = layers.regions.find((L) => L.drawLabels);
      if (osm && osm.on) osm.drawLabels();
    }

    clouds.draw(view, p.width, p.height);

    // read the map again once the view has stopped moving, or when a setting changed
    // (a journey stays on its path, so only zooming changes it)
    if (vkey !== lastView) { lastView = vkey; lastChange = p.millis(); }
    const settled = !dragging && p.millis() - lastChange > 450;
    if (settings.mode === 'sweep') {
      const moved = settings.sweep === 'journey' ? Math.round(view.zoom) !== analyzedZoom : vkey !== analyzedView;
      if ((dirty || moved) && !analyzing && settled) analyze(vkey);
    } else {
      // read, smooth, show and send continuously — also while the map moves
      live.tick(p.millis(), view, mapFrame(), vkey);
      // notes from the map: re-plan if needed, then draw the sweep over the map and the roll
      seq.update(view, mapFrame(), live.soundscape);
      seq.draw(view, p.width, p.height, compose.glowing);
      compose.draw();
      notesView.draw();
    }

    // the playhead
    const now = p.millis();
    if (music && settings.playing) {
      const stepMs = 60000 / music.tempo / 4;   // 16th notes
      step = (step + (now - lastMs) / stepMs) % music.T;
    }
    lastMs = now;

    if (settings.mode === 'sweep' && sweep && music) {
      drawSweep(p, view, sweep, step / music.T);
      drawNotesOnMap();
    }
    if (redraw) {
      drawMarker();
      const over = p.mouseX >= 0 && p.mouseY >= 0 && p.mouseX < p.width && p.mouseY < p.height && !overPanel;
      const cursor = over ? view.toWorld(p.mouseX, p.mouseY, p.width, p.height) : null;
      // what is under the cursor: at most ~12 times a second (it is not needed every frame)
      if (performance.now() - lastPick > 80) {
        lastPick = performance.now();
        const picks = new Map();
        if (cursor) for (const L of layers.regions) if (L.on) picks.set(L, L.pick(view, cursor[0], cursor[1]));
        ui.update(view, cursor, picks);
      }
    }
    if (settings.mode === 'sweep') renderInfo(document.getElementById('scoreInfo'), music, step, infoCache);
    canvas.elt.style.cursor = settings.picking ? 'crosshair' : '';

    window.cityDrawMs = performance.now() - drawStart;
    if (p.millis() > hashTimer) {
      hashTimer = p.millis() + 400;
      const h = view.toHash();
      if (h !== location.hash) history.replaceState(null, '', h);
    }
  };

  async function analyze(vkey) {
    dirty = false;
    analyzedView = vkey;
    analyzedZoom = Math.round(view.zoom);
    // the part of the map above the bottom window
    const below = bottomHeight();
    const frame = { cx: view.cx, cy: view.cy - below / 2 / view.scale, w: p.width / view.scale, h: (p.height - below) / view.scale };
    let s;
    if (settings.sweep === 'linear') s = new LinearSweep(frame, settings.angle);
    else if (settings.sweep === 'orbit') s = new OrbitSweep(frame);
    else s = settings.journey;
    if (!s) { controls.status('Pick a road or river for the journey.'); return; }

    const my = ++token;
    analyzing = true;
    controls.status('Reading the map…');
    const snapshot = Object.assign(Object.create(View.prototype), view);
    try {
      const raw = await sampleGrid(layers, s, snapshot, settings.T, settings.P);
      if (my !== token) return;
      const [esa, esri] = layers.regions;
      const m = toMusic(raw, {
        landSource: settings.landSource, esa, esri, names: NAMES,
        lat: View.yToLat(snapshot.cy), lon: View.xToLon(snapshot.cx), zoom: snapshot.zoom,
      });
      music = m;
      sweep = s;
      score.music = m;
      step %= m.T;
      controls.grids(Object.keys(m.grids));
      controls.status(`${m.notes.length} notes · ${m.curves.length} curves · ${m.profiles.length} profiles · ${m.tempo} BPM`);
    } catch (err) {
      console.error(err);
      controls.status(`Could not read the map: ${err.message}`);
    } finally {
      if (my === token) analyzing = false;
    }
  }

  function bottomHeight() {
    return (document.getElementById(settings.mode === 'global' ? 'globalWin' : 'scoreWin')?.offsetHeight || 0) + (document.getElementById('composeWin')?.offsetHeight || 0);
  }

  function setMode(mode) {
    settings.mode = mode;
    document.body.classList.toggle('mode-global', mode === 'global');
    document.body.classList.toggle('mode-sweep', mode === 'sweep');
    if (mode === 'sweep') dirty = true;
  }

  // the part of the map above the bottom window, in world units
  function mapFrame() {
    const below = bottomHeight();
    return { cx: view.cx, cy: view.cy - below / 2 / view.scale, w: p.width / view.scale, h: (p.height - below) / view.scale };
  }

  // the notes sounding now, at their places on the map, with a short trail behind the playhead
  function drawNotesOnMap() {
    const T = music.T, P = music.P, i = Math.floor(step);
    const S = (t, v) => {
      const [wx, wy] = sweep.point(t, v);
      let [sx, sy] = view.toScreen(wx, wy, p.width, p.height);
      sx -= Math.round((sx - p.width / 2) / view.scale) * view.scale;
      return [sx, sy];
    };
    p.push();
    p.textSize(11);
    p.textAlign(p.LEFT, p.CENTER);
    let labels = 0;
    for (const n of music.notes) {
      if (!score.show[n.stream]) continue;
      const age = i >= n.t + n.dur ? i - (n.t + n.dur) + 1 : (i < n.t ? Infinity : 0);
      if (age > 3) continue;                      // only now and the last few steps
      const t = (Math.min(i, n.t + n.dur - 1) + 0.5) / T, v = (n.p + 0.5) / P;
      const [x, y] = S(t, v);
      const c = p.color(PALETTE[n.key] || '#fff');
      c.setAlpha(age ? 200 - age * 50 : 255);
      if (n.stream === 'line') {
        p.noFill(); p.stroke(c); p.strokeWeight(2);
        p.circle(x, y, age ? 8 : 12);
      } else {
        p.stroke(0, 0, 0, 180); p.strokeWeight(1.5); p.fill(c);
        p.circle(x, y, age ? 7 : (n.stream === 'melody' ? 12 : 10));
        if (!age && labels < 14) {
          labels++;
          p.stroke(0, 0, 0, 200); p.strokeWeight(3); p.fill(255);
          p.text(`${noteName(n.pitch)}${n.stream === 'point' && n.label ? ' · ' + n.label : ''}`, x + 9, y);
        }
      }
    }
    p.pop();
  }

  // a ring where the inspected point is
  function drawMarker() {
    const pt = inspector.point;
    if (!pt) return;
    let [sx, sy] = view.toScreen(pt[0], pt[1], p.width, p.height);
    sx -= Math.round((sx - p.width / 2) / view.scale) * view.scale;
    p.push();
    p.noFill();
    p.stroke(0, 0, 0, 160); p.strokeWeight(5); p.circle(sx, sy, 18);
    p.stroke(255); p.strokeWeight(2); p.circle(sx, sy, 18);
    p.pop();
  }

  async function pickJourney(wx, wy) {
    controls.status('Finding the path…');
    const osm = layers.regions.find((L) => L.pathAt);
    const found = await osm.pathAt(view, wx, wy).catch((err) => { console.error(err); return null; });
    if (!found || found.path.length < 2) { controls.status('No road, river or railway there — click right on one.'); return; }
    const half = 0.12 * Math.min(p.width, p.height) / view.scale;
    settings.journey = new JourneySweep(found.path, half, found.name);
    settings.picking = false;
    controls.update();
    dirty = true;
  }

  // only react to the mouse on the map itself, not on the panels
  let overPanel = false;
  const onMap = (e) => e && e.target === canvas.elt;
  document.addEventListener('pointerover', (e) => { overPanel = !onMap(e); });

  p.mousePressed = (e) => {
    if (!onMap(e)) return;
    dragging = true;
    target = null;
    last = [p.mouseX, p.mouseY];
    down = { x: p.mouseX, y: p.mouseY, t: p.millis() };
  };
  p.mouseDragged = () => {
    if (!dragging) return;
    view.pan(p.mouseX - last[0], p.mouseY - last[1], p.width, p.height);
    last = [p.mouseX, p.mouseY];
  };
  p.mouseReleased = () => {
    if (dragging && down && Math.hypot(p.mouseX - down.x, p.mouseY - down.y) < 4 && p.millis() - down.t < 500) {
      const [wx, wy] = view.toWorld(p.mouseX, p.mouseY, p.width, p.height);
      clearTimeout(clickTimer);
      if (settings.picking) pickJourney(wx, wy);
      // a click, not a drag: inspect, unless a second click (double-click to zoom) follows
      else clickTimer = setTimeout(() => { if (!menus.bare) inspector.open(view, wx, wy); uiDirty = true; }, 260);
    }
    dragging = false;
    down = null;
  };

  p.mouseWheel = (e) => {
    if (!onMap(e)) return;
    target = null;
    // trackpad pinch arrives as a wheel event with ctrlKey
    const k = e.ctrlKey ? 0.01 : 0.0025;
    view.zoomAt(p.mouseX, p.mouseY, p.width, p.height, -e.deltaY * k);
    return false;
  };

  p.doubleClicked = (e) => {
    if (!onMap(e) || settings.picking) return;
    clearTimeout(clickTimer);
    zoomTo(Math.round(view.zoom) + (e.shiftKey ? -1 : 1), p.mouseX, p.mouseY);
  };

  p.keyPressed = () => {
    const el = document.activeElement;
    if (el && ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) && el.type !== 'checkbox') return;
    if (p.key === '+' || p.key === '=') zoomTo(Math.round(view.zoom) + 1, p.width / 2, p.height / 2);
    if (p.key === '-' || p.key === '_') zoomTo(Math.round(view.zoom) - 1, p.width / 2, p.height / 2);
    if (p.key === 'h' || p.key === 'H') menus.toggle();
    if (p.key === ' ' && settings.mode === 'sweep') { settings.playing = !settings.playing; controls.showPlay(); return false; }
    if (p.key === ' ' && settings.mode === 'global') { toggleSound(); return false; }
    if (p.keyCode === p.ESCAPE) {
      if (settings.picking) { settings.picking = false; controls.update(); } else inspector.close();
    }
  };

  function zoomTo(z, sx, sy) {
    target = { zoom: Math.max(view.minZoom, Math.min(view.maxZoom, z)), sx, sy };
  }

  p.windowResized = () => {
    p.resizeCanvas(p.windowWidth, p.windowHeight);
    view.clamp(p.height);
  };

  window.addEventListener('hashchange', () => {
    const v = View.fromHash(location.hash);
    if (v && v.toHash() !== view.toHash()) { view = v; view.clamp(p.height); }
  });
});
