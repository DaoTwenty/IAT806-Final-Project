// Built-in WebAudio synth. The note's channel picks the voice; channel 10 is percussion (GM style).
// Output contract: { enabled, play(note, {ctx, audioTime, durSec}), allOff() }

const VOICES = [
  { name: 'pluck', wave: 'triangle', a: 0.003, d: 0.35, s: 0, r: 0.15, cutoff: 5000, q: 1, gain: 0.5 },
  { name: 'bass', wave: 'sawtooth', a: 0.005, d: 0.25, s: 0.4, r: 0.12, cutoff: 900, q: 6, gain: 0.32, oct: -1 },
  { name: 'bell', wave: 'sine', a: 0.002, d: 1.2, s: 0, r: 0.6, cutoff: 9000, q: 0, gain: 0.4, fm: 3.5 },
  { name: 'square lead', wave: 'square', a: 0.01, d: 0.2, s: 0.5, r: 0.1, cutoff: 2400, q: 3, gain: 0.16 },
  { name: 'pad', wave: 'sawtooth', a: 0.25, d: 0.5, s: 0.7, r: 0.8, cutoff: 1600, q: 1, gain: 0.15, detune: 12 },
  { name: 'glass', wave: 'sine', a: 0.001, d: 0.6, s: 0, r: 0.4, cutoff: 9000, q: 0, gain: 0.35, fm: 7 },
];

export const voiceName = ch => ch === 10 ? 'drums' : VOICES[(ch - 1) % VOICES.length].name;

export class SynthOutput {
  constructor() { this.enabled = true; this.volume = 0.8; this.master = null; this.noise = null; }

  bus(ctx) {
    if (!this.master || this.master.context !== ctx) {
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      const comp = ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(ctx.destination);
    }
    return this.master;
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  play(n, { ctx, audioTime: t, durSec }) {
    const out = this.bus(ctx), vel = n.vel / 127;
    if (n.channel === 10) return this.drum(ctx, out, n.pitch, vel, t);
    const p = VOICES[(n.channel - 1) % VOICES.length];
    const f = 440 * 2 ** ((n.pitch + 12 * (p.oct || 0) - 69) / 12);
    const osc = ctx.createOscillator(), filt = ctx.createBiquadFilter(), env = ctx.createGain();
    osc.type = p.wave; osc.frequency.value = f;
    if (p.detune) osc.detune.value = p.detune;
    filt.type = 'lowpass'; filt.frequency.value = p.cutoff; filt.Q.value = p.q;
    osc.connect(filt).connect(env).connect(out);

    const hold = Math.max(durSec, p.a + 0.01), end = t + hold + p.r * 3, peak = p.gain * vel;
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(peak, t + p.a);
    env.gain.setTargetAtTime(peak * p.s, t + p.a, p.d / 3);
    env.gain.setTargetAtTime(0, t + hold, p.r / 3);
    osc.start(t); osc.stop(end);

    if (p.fm) {                                   // simple FM for the bell-ish voices
      const mod = ctx.createOscillator(), depth = ctx.createGain();
      mod.frequency.value = f * p.fm;
      depth.gain.setValueAtTime(f * 2 * vel, t);
      depth.gain.exponentialRampToValueAtTime(1, t + p.d);
      mod.connect(depth).connect(osc.frequency);
      mod.start(t); mod.stop(end);
    }
  }

  drum(ctx, out, pitch, vel, t) {
    if (pitch < 48) {                             // kick: falling sine
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      g.gain.setValueAtTime(0.9 * vel, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o.connect(g).connect(out); o.start(t); o.stop(t + 0.4);
      return;
    }
    if (!this.noise || this.noise.sampleRate !== ctx.sampleRate) {
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    const hat = pitch >= 62, len = hat ? 0.06 : 0.18;
    src.buffer = this.noise;
    f.type = hat ? 'highpass' : 'bandpass'; f.frequency.value = hat ? 7000 : 1800; f.Q.value = hat ? 0.7 : 0.9;
    g.gain.setValueAtTime((hat ? 0.35 : 0.6) * vel, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    src.connect(f).connect(g).connect(out); src.start(t); src.stop(t + len + 0.02);
  }

  allOff() {                                      // drop the bus: everything already scheduled goes silent
    if (this.master) { this.master.disconnect(); this.master = null; }
  }
}
