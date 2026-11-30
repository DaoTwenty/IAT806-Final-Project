// WebAudio synth for the city player. Each note names its voice (note.voice); a style picks the
// voices and the reverb amount. Output contract: { enabled, play(note, {ctx, audioTime, durSec}), allOff() }

// pitched voices. fm = modulator ratio, idx = modulation depth (x frequency), fdec = how fast the
// brightness fades, fenv = filter sweep (x cutoff), two = second detuned oscillator (cents)
const VOICES = {
  pluck:   { wave: 'triangle', a: 0.002, d: 0.28, s: 0, r: 0.12, cutoff: 3800, q: 1, gain: 0.42 },
  acid:    { wave: 'sawtooth', a: 0.003, d: 0.18, s: 0.25, r: 0.08, cutoff: 380, q: 13, gain: 0.22, fenv: 7 },
  stab:    { wave: 'square', a: 0.003, d: 0.14, s: 0, r: 0.1, cutoff: 1900, q: 4, gain: 0.13, two: 9 },
  pad:     { wave: 'sawtooth', a: 0.9, d: 1.2, s: 0.75, r: 2.2, cutoff: 1300, q: 0.5, gain: 0.07, two: 11 },
  sub:     { wave: 'sine', a: 0.6, d: 1, s: 0.85, r: 2, cutoff: 800, q: 0, gain: 0.32 },
  shimmer: { wave: 'sine', a: 0.25, d: 1.6, s: 0.25, r: 2.5, cutoff: 9000, q: 0, gain: 0.1, fm: 4, idx: 0.6 },
  glass:   { wave: 'sine', a: 0.002, d: 1.5, s: 0, r: 1, cutoff: 9000, q: 0, gain: 0.2, fm: 7, idx: 1.5 },
  saron:   { wave: 'sine', a: 0.001, d: 0.9, s: 0, r: 0.5, cutoff: 9000, q: 0, gain: 0.28, fm: 3.5, idx: 2.2, fdec: 0.25 },
  bonang:  { wave: 'sine', a: 0.001, d: 0.7, s: 0, r: 0.45, cutoff: 9000, q: 0, gain: 0.22, fm: 2.76, idx: 1.6 },
  kempul:  { wave: 'sine', a: 0.004, d: 2.4, s: 0, r: 1.6, cutoff: 6000, q: 0, gain: 0.36, fm: 1.41, idx: 1.1 },
  gong:    { wave: 'sine', a: 0.01, d: 4.5, s: 0, r: 3, cutoff: 5000, q: 0, gain: 0.5, fm: 1.41, idx: 1.4, oct: -1 },
  keys:    { wave: 'sine', a: 0.004, d: 1.3, s: 0.2, r: 0.45, cutoff: 3200, q: 0, gain: 0.22, fm: 1, idx: 1.1, fdec: 0.4 },
  lead:    { wave: 'square', a: 0.01, d: 0.3, s: 0.5, r: 0.15, cutoff: 2200, q: 2, gain: 0.09, two: 6, vib: 5 },
  flute:   { wave: 'sine', a: 0.08, d: 0.6, s: 0.8, r: 0.4, cutoff: 6000, q: 0, gain: 0.2, vib: 5, breath: 0.05 },
  upright: { wave: 'triangle', a: 0.004, d: 0.55, s: 0, r: 0.15, cutoff: 650, q: 1, gain: 0.55 },
};

function impulse(ctx, sec = 3.2) {
  const n = Math.round(ctx.sampleRate * sec), buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2);
  }
  return buf;
}

export class CitySynth {
  constructor() { this.enabled = true; this.volume = 0.8; this.reverb = 0.2; this.bus = null; }

  setReverb(x) { this.reverb = x; if (this.wet) this.wet.gain.value = x; }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  out(ctx) {
    if (!this.master || this.master.context !== ctx) {
      this.master = ctx.createGain(); this.master.gain.value = this.volume;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4;
      this.master.connect(comp).connect(ctx.destination);
      this.verb = ctx.createConvolver(); this.verb.buffer = impulse(ctx);
      this.wet = ctx.createGain(); this.wet.gain.value = this.reverb;
      this.verb.connect(this.wet).connect(this.master);
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (!this.bus) {                 // notes go to the bus; allOff drops it to silence scheduled notes
      this.bus = ctx.createGain();
      this.bus.connect(this.master); this.bus.connect(this.verb);
    }
    return this.bus;
  }

  play(n, { ctx, audioTime: t, durSec }) {
    const out = this.out(ctx), vel = n.vel / 127;
    const p = VOICES[n.voice];
    if (!p) return this.drum(ctx, out, n.voice, vel, t);
    const f = 440 * 2 ** ((n.pitch + 12 * (p.oct || 0) - 69) / 12);
    const filt = ctx.createBiquadFilter(), env = ctx.createGain();
    filt.type = 'lowpass'; filt.Q.value = p.q;
    const hold = Math.max(durSec, p.a + 0.01), end = t + hold + p.r * 3 + 0.05;
    if (p.fenv) {
      filt.frequency.setValueAtTime(p.cutoff * (1 + p.fenv * vel), t);
      filt.frequency.setTargetAtTime(p.cutoff, t, p.d / 2);
    } else filt.frequency.value = p.cutoff;
    filt.connect(env).connect(out);

    const oscs = [ctx.createOscillator()];
    if (p.two) { const o2 = ctx.createOscillator(); o2.detune.value = p.two; oscs[0].detune.value = -p.two; oscs.push(o2); }
    for (const o of oscs) { o.type = p.wave; o.frequency.value = f; o.connect(filt); o.start(t); o.stop(end); }

    if (p.vib) {                      // delayed vibrato for the singing voices
      const lfo = ctx.createOscillator(), amt = ctx.createGain();
      lfo.frequency.value = p.vib; amt.gain.setValueAtTime(0, t); amt.gain.linearRampToValueAtTime(f * 0.006, t + 0.35);
      lfo.connect(amt); for (const o of oscs) amt.connect(o.frequency);
      lfo.start(t); lfo.stop(end);
    }
    if (p.breath) this.noiseHit(ctx, out, t, { type: 'bandpass', freq: f * 2, q: 2, gain: p.breath * vel, len: 0.12, attack: 0.03 });
    const peak = p.gain * vel;
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(peak, t + p.a);
    env.gain.setTargetAtTime(peak * p.s, t + p.a, p.d / 3);
    env.gain.setTargetAtTime(0, t + hold, p.r / 3);

    if (p.fm) {                       // FM: bells, metals, electric piano
      const mod = ctx.createOscillator(), depth = ctx.createGain();
      mod.frequency.value = f * p.fm;
      depth.gain.setValueAtTime(f * p.idx * (0.5 + vel), t);
      depth.gain.setTargetAtTime(f * p.idx * 0.08, t, p.fdec ?? p.d / 3);
      mod.connect(depth);
      for (const o of oscs) depth.connect(o.frequency);
      mod.start(t); mod.stop(end);
    }
  }

  noiseHit(ctx, out, t, { type, freq, q = 1, gain, len, attack = 0.001 }) {
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    src.connect(f).connect(g).connect(out); src.start(t, Math.random() * 0.5); src.stop(t + len + 0.02);
  }

  tone(ctx, out, t, f0, f1, gain, len, wave = 'sine') {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = wave; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len * 0.4);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.02);
  }

  drum(ctx, out, kind, v, t) {
    switch (kind) {
      case 'kick': return this.tone(ctx, out, t, 140, 44, 0.95 * v, 0.38);
      case 'rim': return this.tone(ctx, out, t, 1700, 1500, 0.28 * v, 0.04, 'square');
      case 'snare':
        this.tone(ctx, out, t, 220, 160, 0.35 * v, 0.1);
        return this.noiseHit(ctx, out, t, { type: 'bandpass', freq: 2200, q: 0.7, gain: 0.55 * v, len: 0.2 });
      case 'brush': return this.noiseHit(ctx, out, t, { type: 'bandpass', freq: 3200, q: 0.5, gain: 0.3 * v, len: 0.22, attack: 0.02 });
      case 'clap':
        for (const dt of [0, 0.011, 0.023]) this.noiseHit(ctx, out, t + dt, { type: 'bandpass', freq: 1500, q: 1.2, gain: 0.45 * v, len: 0.12 });
        return;
      case 'hat': return this.noiseHit(ctx, out, t, { type: 'highpass', freq: 8000, q: 0.7, gain: 0.26 * v, len: 0.05 });
      case 'openhat': return this.noiseHit(ctx, out, t, { type: 'highpass', freq: 7000, q: 0.7, gain: 0.24 * v, len: 0.32 });
      case 'shaker': return this.noiseHit(ctx, out, t, { type: 'highpass', freq: 5500, q: 0.6, gain: 0.18 * v, len: 0.08, attack: 0.015 });
    }
  }

  allOff() { if (this.bus) { this.bus.disconnect(); this.bus = null; } }
}
