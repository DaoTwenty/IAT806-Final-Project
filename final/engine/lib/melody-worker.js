// Continues a melody: ImprovRNN (Magenta, Google; Apache 2.0), a small neural network that improvises over a chord.
// Runs in the browser, on the processor. About 6 MB, downloaded the first time.
// in: { id, notes: [{ pitch 48-83, from, to }], steps, chord, more, heat } (16ths, one note at a time)
// out: { id, notes } (counted from the end of `steps`), or { id, error }
const CDN = 'https://cdn.jsdelivr.net/npm/', MODEL = 'https://storage.googleapis.com/magentadata/js/checkpoints/music_rnn/chord_pitches_improv';
let ready = null;

async function load() {
  importScripts(`${CDN}@tensorflow/tfjs@2.7.0/dist/tf.min.js`, `${CDN}@magenta/music@1.23.1/es6/core.js`, `${CDN}@magenta/music@1.23.1/es6/music_rnn.js`);
  await tf.setBackend('cpu');
  const rnn = new music_rnn.MusicRNN(MODEL);
  await rnn.initialize();
  return rnn;
}

self.onmessage = async ({ data: { id, notes, steps, chord, more, heat } }) => {
  try {
    const rnn = await (ready ||= load());
    const seed = { notes: notes.map((n) => ({ pitch: n.pitch, quantizedStartStep: n.from, quantizedEndStep: n.to })), totalQuantizedSteps: steps, quantizationInfo: { stepsPerQuarter: 4 } };
    const out = await rnn.continueSequence(seed, more, heat, [chord]);
    postMessage({ id, notes: out.notes.map((n) => ({ pitch: n.pitch, from: n.quantizedStartStep || 0, to: n.quantizedEndStep })) });
  } catch (err) { ready = null; postMessage({ id, error: String(err.message || err) }); }
};
