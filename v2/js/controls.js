// The score window's bar (p5 DOM): which sweep, its settings, the grid size, which land source
// makes the melodies and curves, which data grid is shown behind the notes, and play / pause.

export function buildControls(p, bar, settings, score, changed) {
  const group = (label) => {
    const g = p.createDiv().parent(bar).class('ctl');
    if (label) p.createSpan(label).parent(g).class('lab');
    return g;
  };
  const seg = (parent, options, get, set) => {
    const box = p.createDiv().parent(parent).class('seg');
    const buttons = options.map(([value, text]) => {
      const b = p.createButton(text).parent(box);
      b.mouseClicked(() => { set(value); buttons.forEach(([v, x]) => x.elt.classList.toggle('on', v === get())); });
      return [value, b];
    });
    buttons.forEach(([v, x]) => x.elt.classList.toggle('on', v === get()));
    return buttons;
  };
  const select = (parent, options, value, set) => {
    const s = p.createSelect().parent(parent);
    for (const [v, text] of options) s.option(text, v);
    s.selected(String(value));
    s.changed(() => set(s.value()));
    return s;
  };

  const play = p.createButton('').parent(group()).class('play');
  const showPlay = () => play.html(settings.playing ? '❚❚' : '▶').attribute('title', settings.playing ? 'Pause (space)' : 'Play (space)');
  play.mouseClicked(() => { settings.playing = !settings.playing; showPlay(); });
  showPlay();

  const sweepG = group('Sweep');
  seg(sweepG, [['linear', 'Linear'], ['orbit', 'Orbit'], ['journey', 'Journey']], () => settings.sweep, (v) => {
    settings.sweep = v;
    if (v === 'journey' && !settings.journey) settings.picking = true;
    update();
    changed();
  });
  const angleG = group('Angle');
  const angle = p.createSlider(0, 175, settings.angle, 5).parent(angleG).class('angle');
  const angleText = p.createSpan(`${settings.angle}°`).parent(angleG).class('val');
  angle.input(() => { settings.angle = angle.value(); angleText.html(`${settings.angle}°`); changed(); });

  const journeyG = group();
  const pick = p.createButton('Pick a road or river').parent(journeyG).class('pick');
  const journeyName = p.createSpan('').parent(journeyG).class('val');
  pick.mouseClicked(() => { settings.picking = !settings.picking; update(); });

  const gridG = group('Grid');
  select(gridG, [[32, '32 steps'], [64, '64 steps'], [128, '128 steps']], settings.T, (v) => { settings.T = +v; changed(); });
  select(gridG, [[12, '12 rows'], [24, '24 rows'], [36, '36 rows'], [48, '48 rows']], settings.P, (v) => { settings.P = +v; changed(); });

  const landG = group('Land from');
  select(landG, [['esri', 'Esri'], ['esa', 'ESA'], ['osm', 'OSM']], settings.landSource, (v) => { settings.landSource = v; changed(); });

  const showG = group('Behind');
  const behind = select(showG, [], '', (v) => { score.gridName = v; });

  const notesG = group('Notes');
  for (const [k, text] of [['melody', 'Melodies'], ['line', 'Lines'], ['point', 'Points']]) {
    const cb = p.createCheckbox(text, true).parent(notesG).class('mini');
    cb.changed(() => { score.show[k] = cb.checked(); });
  }

  const status = p.createSpan('').parent(bar).class('status');

  function update() {
    angleG.style('display', settings.sweep === 'linear' ? '' : 'none');
    journeyG.style('display', settings.sweep === 'journey' ? '' : 'none');
    pick.html(settings.picking ? 'Click a road, river or railway… (Esc)' : settings.journey ? 'Pick another' : 'Pick a road or river');
    pick.elt.classList.toggle('on', settings.picking);
    journeyName.html(settings.journey ? settings.journey.name : '');
  }
  update();

  return {
    update,
    showPlay,
    status: (text) => status.html(text),
    // fill the "Behind" list with the grids the music has
    grids(names) {
      const now = behind.value();
      if (behind.elt.options.length !== names.length) {
        behind.elt.innerHTML = '';
        for (const n of names) behind.option(n);
      }
      behind.selected(names.includes(now) ? now : score.gridName);
      score.gridName = behind.value();
    },
  };
}
