// The sound, in the page: the Pd patch pd/city-engine.pd, compiled by WebPd into an AudioWorklet
// (audio/city-worklet.js, made by pd/web/build.mjs). It takes the same messages as Pd or Max get over
// OSC: [address, type tags, ...values], e.g. ['/layer/surf', 'f', 0.5].
//
// A browser only allows sound after a click or a key, so unlock() is called on the first one.

export function makeEngine() {
  let ctx = null, node = null, ready = null, analyser = null;
  let offset = null;             // audio clock minus page clock, in seconds, evened out
  const last = new Map();        // the newest value per address, for when the engine starts

  const words = ([address, , ...values]) => [...address.split('/').slice(1), ...values];

  async function start() {
    ctx = new AudioContext({ latencyHint: 'playback' });
    await ctx.audioWorklet.addModule(new URL('../audio/city-worklet.js', import.meta.url));
    node = new AudioWorkletNode(ctx, 'city', { numberOfInputs: 0, outputChannelCount: [2] });
    node.onprocessorerror = (e) => { console.error('the sound engine stopped', e); api.error = 'the sound engine stopped (reload the page)'; };
    analyser = new AnalyserNode(ctx, { fftSize: 2048, smoothingTimeConstant: 0.75 });
    node.connect(analyser).connect(ctx.destination);
    node.port.postMessage([...last.values()]);
  }

  const api = {
    error: '',
    get running() { return !!node && ctx.state === 'running'; },
    get analyser() { return analyser; },
    get context() { return ctx; },

    // call from a click or a key press
    unlock() {
      ready ||= start().catch((err) => { api.error = `no sound in this browser: ${err.message}`; console.error(err); });
      if (ctx && ctx.state === 'suspended') ctx.resume();
      return ready;
    },

    // when: the moment it is meant for (performance.now() time); it sounds a fixed 80 ms later, exactly
    send(messages, when) {
      const out = messages.map(words);
      for (let i = 0; i < out.length; i++) if (out[i][0] !== 'note') last.set(messages[i][0], out[i]);
      if (!node) return;
      if (when === undefined || ctx.state !== 'running') { if (when === undefined) node.port.postMessage(out); return; }
      const o = ctx.currentTime - performance.now() / 1000;
      offset = offset === null || Math.abs(o - offset) > 0.15 ? o : offset + (o - offset) * 0.03;
      node.port.postMessage({ at: when / 1000 + offset + 0.08, messages: out });
    },
  };
  return api;
}
