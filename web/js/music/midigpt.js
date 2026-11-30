// MIDI-GPT client (through the server's /api/midigpt pass-through). Converts loop notes to the
// MIDI-GPT score format and back. Two modes:
//   add  - the other channels are context; the model writes a new part on `channel`
//   vary - remix `channel`'s own notes: the rhythm (onsets) stays, pitches are resampled
// Notes: { beat (quarter notes from loop start), dur, pitch, vel, channel (1-16) }
const RES = 12;   // ticks per quarter note sent to the model

// one General MIDI program (0-based) per built-in synth voice, so the model hears roughly what plays
const PROGRAMS = [24, 38, 10, 80, 89, 11, 46];   // nylon guitar, synth bass, glockenspiel, square lead, warm pad, vibraphone, harp
const programFor = ch => (ch === 10 ? 0 : PROGRAMS[(ch - 1) % PROGRAMS.length]);

const SCALE_NAMES = {   // ours -> the model's pitch_mask presets
  'chromatic': 'chromatic', 'major': 'major', 'minor': 'natural_minor', 'dorian': 'dorian',
  'phrygian': 'phrygian', 'major pentatonic': 'major_pentatonic', 'minor pentatonic': 'minor_pentatonic',
  'whole tone': 'whole_tone',
};

function toBars(notes, bars) {
  const out = Array.from({ length: bars }, () => ({ ts_numerator: 4, ts_denominator: 4, notes: [] }));
  for (const n of notes) {
    const bar = Math.floor(n.beat / 4);
    if (bar < 0 || bar >= bars) continue;
    out[bar].notes.push({
      pitch: n.pitch, velocity: Math.round(n.vel ?? 96),
      onset_ticks: Math.round((n.beat - bar * 4) * RES),
      duration_ticks: Math.max(1, Math.round(Math.min(n.dur, bars * 4 - n.beat) * RES)),
    });
  }
  for (const b of out) b.notes.sort((a, c) => a.onset_ticks - c.onset_ticks || a.pitch - c.pitch);
  return out;
}

function fromBars(bars, res, channel, grid = 4) {
  const q = x => Math.round(x * grid) / grid, seen = new Set(), out = [];
  bars.forEach((b, bar) => {
    for (const n of b.notes || []) {
      const local = q((n.onset_ticks + (n.delta || 0)) / res);
      if (local >= 4) continue;
      const beat = bar * 4 + local, id = `${beat}:${n.pitch}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ beat, dur: Math.max(1 / grid, q(n.duration_ticks / res)), pitch: n.pitch,
                 vel: Math.min(120, Math.max(40, n.velocity || 96)), channel });
    }
  });
  return out;
}

/**
 * o: { notes, bars, channel, mode: 'add'|'vary', temperature, amount, scale, root, lo, hi, mono }
 * -> { notes: the new notes for `channel`, ms }
 */
export async function generate(o) {
  // the model works on fixed 4- or 8-bar windows: repeat a shorter loop to fill one, keep the first loop
  const D = o.bars <= 4 ? 4 : 8, reps = Math.ceil(D / o.bars), loopBeats = o.bars * 4;
  const loop = o.notes.filter(n => n.beat < loopBeats);
  o = { ...o, notes: Array.from({ length: reps }, (_, k) => loop.map(n => ({ ...n, beat: n.beat + k * loopBeats })))
    .flat().filter(n => n.beat < D * 4), bars: D, keep: loopBeats };
  const channels = [...new Set([...o.notes.map(n => n.channel), o.channel])].sort((a, b) => a - b);
  const tracks = channels.map(ch => ({
    instrument: programFor(ch), track_type: ch === 10 ? 'drum' : 'melodic',
    bars: toBars(o.notes.filter(n => n.channel === ch), o.bars),
  }));
  const all = Array.from({ length: o.bars }, (_, i) => i);
  const prompts = channels.map((ch, id) => {
    if (ch !== o.channel) return { id, bars: [] };                       // context only
    const p = { id, bars: all, controls: {} };
    if (o.mode === 'vary') p.controls.remix = { amount: o.amount ?? 0.5, mode: 'pitch' };
    else if (ch !== 10) {
      p.controls.pitch_mask = { scale: SCALE_NAMES[o.scale] || 'chromatic', root: o.root ?? 0,
                                shape: { type: 'uniform', min: o.lo, max: o.hi } };
      if (o.mono) p.attributes = { min_polyphony: 1, max_polyphony: 1 };
    }
    return p;
  });
  const body = {
    score: { resolution: RES, tempo: 500000, tracks },
    request: { tracks: prompts, config: {
      model_dim: D, temperature: o.temperature ?? 1.0, seed: -1,
      tracks_per_step: o.mode === 'vary' ? 1 : 'auto', max_attempts: 5, temperature_escalation: 1.25,
    } },
  };
  const t0 = performance.now();
  const r = await fetch('/api/midigpt/generate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const resp = await r.json().catch(() => ({}));
  if (!r.ok) {
    const d = resp.detail ?? resp.error ?? `HTTP ${r.status}`;
    throw new Error(`MIDI-GPT: ${typeof d === 'string' ? d : JSON.stringify(d).slice(0, 200)}`);
  }
  const id = channels.indexOf(o.channel);
  const notes = fromBars(resp.score.tracks[id].bars || [], resp.score.resolution || RES, o.channel)
    .filter(n => n.beat < o.keep).map(n => ({ ...n, dur: Math.min(n.dur, o.keep - n.beat) }));
  return { notes, ms: Math.round(performance.now() - t0) };
}

export async function health() {
  const r = await fetch('/api/midigpt/health');
  if (!r.ok) throw new Error(`MIDI-GPT not reachable (HTTP ${r.status})`);
  return r.json();
}
