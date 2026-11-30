// Loop clock with look-ahead scheduling on the AudioContext clock.
// Every output gets the same call: output.play(note, { ctx, audioTime, perfTime, durSec }).
// audioTime is for WebAudio, perfTime (performance.now() ms) is for Web MIDI / OSC.

const LOOKAHEAD = 0.12;   // seconds scheduled ahead
const TICK_MS = 25;

export class Transport {
  constructor({ outputs = [], getNotes = () => [], onNote = null } = {}) {
    this.outputs = outputs;
    this.getNotes = getNotes;
    this.onNote = onNote;
    this.bpm = 110;
    this.bars = 4;
    this.playing = false;
    this.ctx = null;
  }

  get spb() { return 60 / this.bpm; }
  get loopSec() { return this.bars * 4 * this.spb; }
  get phase() {
    if (!this.playing) return 0;
    const t = this.ctx.currentTime - this.t0;
    return t < 0 ? 0 : (t / this.loopSec) % 1;
  }

  context() {
    if (!this.ctx) this.ctx = new AudioContext({ latencyHint: 'interactive' });
    return this.ctx;
  }

  async start() {
    if (this.playing) return;
    const ctx = this.context();
    await ctx.resume();
    this.t0 = ctx.currentTime + 0.06;
    this.until = this.t0;
    this.playing = true;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  stop() {
    if (!this.playing) return;
    this.playing = false;
    clearInterval(this.timer);
    for (const o of this.outputs) o.allOff && o.allOff(this.ctx);
  }

  setTempo(bpm, bars) {
    if (this.playing) {             // keep the playhead where it is
      const ph = this.phase, now = this.ctx.currentTime;
      this.bpm = bpm; this.bars = bars;
      this.t0 = now - ph * this.loopSec;
      this.until = Math.max(now, this.until);
    } else { this.bpm = bpm; this.bars = bars; }
  }

  tick() {
    const ctx = this.ctx, horizon = ctx.currentTime + LOOKAHEAD;
    if (this.until >= horizon) return;
    const L = this.loopSec, spb = this.spb, notes = this.getNotes();
    const k0 = Math.max(0, Math.floor((this.until - this.t0) / L)), k1 = Math.floor((horizon - this.t0) / L);
    for (let k = k0; k <= k1; k++) {
      for (const n of notes) {
        const at = this.t0 + k * L + n.beat * spb;
        if (at < this.until || at >= horizon) continue;
        const when = { ctx, audioTime: at, perfTime: performance.now() + (at - ctx.currentTime) * 1000, durSec: n.dur * spb };
        for (const o of this.outputs) {
          if (!o.enabled) continue;
          try { o.play(n, when); } catch (e) { console.error(e); }
        }
        this.onNote && this.onNote(n, when);
      }
    }
    this.until = horizon;
  }
}
