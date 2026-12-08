// Show or hide the menus: the map layers, the sound window, or everything (key H), leaving only the map.
// Remembered in this browser; a small screen starts with only the map.

const KEY = 'cityscape.menus';

export function makeMenus(changed) {
  let o = { layers: true, sound: true, notes: false, all: innerWidth >= 700 };
  try { o = { ...o, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* defaults */ }
  const dock = document.createElement('nav');
  dock.id = 'dock';
  dock.setAttribute('aria-label', 'Menus');
  dock.innerHTML = '<button data-k="layers">Map layers</button><button data-k="sound">Sound</button><button data-k="notes">Edit notes</button><button data-k="all" title="Key: H"></button>';
  document.body.append(dock);

  const hint = document.createElement('p');
  hint.id = 'hint';
  hint.textContent = 'Click or tap to listen';
  document.getElementById('panel').before(hint);       // under the menus
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => hint.classList.add('gone'), { once: true });

  function show() {
    document.body.classList.toggle('hide-layers', !o.all || !o.layers);
    document.body.classList.toggle('hide-sound', !o.all || !o.sound);
    document.body.classList.toggle('show-notes', o.all && o.notes);
    document.body.classList.toggle('bare', !o.all);
    for (const b of dock.children) {
      const k = b.dataset.k;
      if (k === 'all') b.textContent = o.all ? 'Only the map' : 'Show menus'; else b.setAttribute('aria-pressed', o[k]);
    }
    try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* not kept, that's fine */ }
    changed();
  }
  const toggle = (k) => {
    o[k] = !o[k];
    if (k === 'notes' && o.notes) o.sound = false;        // one window at the bottom
    if (k === 'sound' && o.sound) o.notes = false;
    if (k === 'all' && o.all && !o.layers && !o.sound && !o.notes) o.layers = o.sound = true;
    show();
  };
  dock.addEventListener('click', (e) => { const k = e.target.dataset?.k; if (k) { toggle(k); e.target.blur(); } });

  // with only the map, the dock shows while the pointer moves
  let timer = 0;
  const wake = () => { dock.classList.remove('asleep'); clearTimeout(timer); timer = setTimeout(() => dock.classList.add('asleep'), 2500); };
  for (const type of ['pointermove', 'pointerdown', 'focusin']) document.addEventListener(type, wake);
  wake();
  show();
  return { toggle: () => toggle('all'), get bare() { return !o.all; } };
}
