// Thin client for detect/server.py.
async function call(method, path, body, headers = { 'Content-Type': 'application/json' }) {
  const r = await fetch(path, { method, headers, body });
  const data = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

export const api = {
  snapshots: () => call('GET', '/api/snapshots'),
  models: () => call('GET', '/api/models'),
  fetchSnapshot: req => call('POST', '/api/fetch', JSON.stringify(req)),
  upload: (name, file) => call('POST', `/api/upload?name=${encodeURIComponent(name)}`, file,
                               { 'Content-Type': 'application/octet-stream' }),
  detect: req => call('POST', '/api/detect', JSON.stringify(req)),
  shapes: name => call('POST', '/api/shapes', JSON.stringify({ name })),
  osm: name => call('POST', '/api/osm', JSON.stringify({ name })),
  paintHealth: () => call('GET', '/api/paint/health'),
  paint: req => call('POST', '/api/paint', JSON.stringify(req)),
};
