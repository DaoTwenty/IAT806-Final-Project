// Decodes OpenStreetMap vector tiles off the page's main thread: fetch, decode, classify, and
// build each tile's area grid and label list (osm-schema.js). The page gets plain data back.
import { decodeTile } from './osm-schema.js';

self.onmessage = async ({ data: { id, url } }) => {
  try {
    const r = await fetch(url);
    if (r.status === 204 || r.status === 404) { self.postMessage({ id, feats: [], areas: null, labels: [] }); return; }
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    const out = decodeTile(await r.arrayBuffer());
    self.postMessage({ id, ...out }, [out.areas.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err.message || err) });
  }
};
