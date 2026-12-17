// Fills a hole in a picture with what is around it: MI-GAN (Picsart AI Research, 30 MB), run by ONNX Runtime Web on the
// processor (4-5 s a picture; the graphics chip takes under 1 s, but needs a far bigger download and can hang).
// The model and the runtime are downloaded the first time and kept.
// in: { id, image, hole } (512 x 512: RGBA bytes; bytes, not 0 = fill)
// out: { id, image } or { id, error }, and { say } while it gets ready
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/', MODEL = 'https://huggingface.co/lxfater/inpaint-web/resolve/main/migan.onnx', N = 512 * 512;
let session, ort;

const soon = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]).catch(() => null);
async function bytes(url, what, size) {
  const cache = self.caches && await soon(caches.open('cityscape-models'), 2000), kept = cache && await soon(cache.match(url), 3000);
  if (kept) return new Uint8Array(await kept.arrayBuffer());
  postMessage({ say: `Getting ${what}, only this once` });
  const got = await fetch(url);
  if (!got.ok) throw new Error(`could not download ${what} (${got.status})`);
  const parts = [], reader = got.body.getReader();
  for (let n = 0, last = 0; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.length;
    if (n - last > 3e5) { last = n; postMessage({ say: `Getting ${what}, only this once: ${Math.min(100, Math.round(n / size * 100))}%` }); }
  }
  const blob = new Blob(parts);
  if (cache) cache.put(url, new Response(blob)).catch(() => {});        // not waited for
  return new Uint8Array(await blob.arrayBuffer());
}
async function load() {
  postMessage({ say: 'Starting the eraser' });
  ort = await import(`${ORT}ort.wasm.min.mjs`);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = ORT;
  ort.env.wasm.wasmBinary = (await bytes(`${ORT}ort-wasm-simd-threaded.wasm`, 'the eraser (1 of 2)', 14848852)).buffer;
  const model = await bytes(MODEL, 'the eraser (2 of 2)', 29541096);
  postMessage({ say: 'Starting the eraser' });
  const s = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  postMessage({ say: '' });
  return s;
}

let queue = Promise.resolve();
self.onmessage = ({ data }) => { queue = queue.then(() => run(data)); };
async function run({ id, image, hole }) {
  try {
    const s = await (session ||= load()), x = new Float32Array(4 * N);
    for (let i = 0; i < N; i++) { const keep = hole[i] ? 0 : 1; x[i] = keep - 0.5; for (let c = 0; c < 3; c++) x[(c + 1) * N + i] = (image[i * 4 + c] / 127.5 - 1) * keep; }
    const out = Object.values(await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 4, 512, 512]) }))[0].data, res = new Uint8ClampedArray(4 * N);
    for (let i = 0; i < N; i++) { for (let c = 0; c < 3; c++) res[i * 4 + c] = (out[c * N + i] + 1) * 127.5; res[i * 4 + 3] = 255; }
    postMessage({ id, image: res }, [res.buffer]);
  } catch (err) { session = null; postMessage({ id, error: String(err.message || err) }); }
}
