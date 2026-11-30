// Makes a PianoRoll editable. Only the notes in `getNotes()` are editable; anything else the roll
// shows (context) is left alone. Click empty space to add a note on the current channel (drag
// right to lengthen it), drag a note to move it, drag its right edge to resize, right-click or
// Alt-click to delete. Positions snap to the grid (steps per beat).
export function editRoll(roll, { getNotes, setNotes, channel, grid = () => 4, onChange = () => {} }) {
  const cv = roll.cv;
  let drag = null;
  const snap = (b, g) => Math.round(b * g) / g;
  const local = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const hit = (x, y) => {
    const G = roll.geom();
    for (const n of [...getNotes()].reverse()) {
      const x0 = G.X(n.beat), x1 = G.X(n.beat + n.dur), y0 = G.Y(n.pitch);
      if (x >= x0 - 2 && x <= Math.max(x1, x0 + 4) + 2 && y >= y0 && y <= y0 + G.rh) {
        return { n, edge: x >= Math.max(x1, x0 + 4) - 6 };
      }
    }
    return null;
  };

  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => {
    const [x, y] = local(e), G = roll.geom(), g = grid() || 4;
    if (x < G.X(0)) return;
    const h = hit(x, y);
    if (h && (e.button === 2 || e.altKey)) {               // delete
      setNotes(getNotes().filter(n => n !== h.n)); onChange(true); return;
    }
    if (e.button !== 0) return;
    cv.setPointerCapture(e.pointerId);
    if (h) {
      drag = { n: h.n, mode: h.edge ? 'resize' : 'move', b0: G.beatAt(x), p0: G.pitchAt(y),
               beat: h.n.beat, pitch: h.n.pitch, dur: h.n.dur };
    } else {
      const n = { beat: Math.max(0, Math.floor(G.beatAt(x) * g) / g), dur: 1 / g, pitch: G.pitchAt(y),
                  vel: 100, channel: channel() };
      setNotes([...getNotes(), n]);
      drag = { n, mode: 'resize', b0: n.beat, beat: n.beat, dur: n.dur };
    }
    onChange(false);
  });
  cv.addEventListener('pointermove', e => {
    const [x, y] = local(e), G = roll.geom(), g = grid() || 4;
    if (!drag) {
      const h = hit(x, y);
      cv.style.cursor = h ? (h.edge ? 'ew-resize' : 'move') : x < G.X(0) ? 'default' : 'crosshair';
      return;
    }
    const n = drag.n;
    if (drag.mode === 'move') {
      n.beat = Math.min(G.total - 1 / g, Math.max(0, snap(drag.beat + G.beatAt(x) - drag.b0, g)));
      n.pitch = Math.max(roll.opts.lo, Math.min(roll.opts.hi, drag.pitch + G.pitchAt(y) - drag.p0));
    } else {
      n.dur = Math.max(1 / g, snap(G.beatAt(x) - n.beat, g));
    }
    onChange(false);
  });
  const end = () => { if (drag) { drag = null; onChange(true); } };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
}
