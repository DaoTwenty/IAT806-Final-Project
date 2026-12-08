// How OpenStreetMap vector tiles (OpenMapTiles schema) are read: what each feature is, in what
// order to draw, and the decoding itself (used by the decoding worker, osm-worker.js, and by the
// page when workers are not available).

import { VectorTile } from 'https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@2.0.5/+esm';
import Pbf from 'https://cdn.jsdelivr.net/npm/pbf@4.0.1/+esm';

const LANDCOVER = { wood: 'trees', grass: 'grass', farmland: 'crops', wetland: 'wetland', sand: 'bare', rock: 'bare', ice: 'snow' };
const LEISURE = new Set(['cemetery', 'pitch', 'stadium', 'playground', 'track', 'theme_park', 'zoo', 'park', 'garden']);
const MAJOR = { motorway: 4.5, trunk: 4, primary: 3.4 };
const ROAD = { secondary: 2.8, tertiary: 2.4, minor: 1.8, service: 1.2, raceway: 1.4, busway: 1.6, bus_guideway: 1.6 };

// drawing order: areas, then lines, then points; within each, by layer
export const ORDER = ['landuse', 'landcover', 'park', 'water', 'aeroway', 'building', 'boundary', 'waterway',
  'transportation', 'housenumber', 'poi', 'mountain_peak', 'aerodrome_label', 'water_name', 'place'];

// What a feature is (its legend key) and how to draw it. Returns null to leave it out.
export function classify(layer, pr, type) {
  const c = pr.class, base = (c || '').replace(/_construction$/, '');
  switch (layer) {
    case 'water':          return { key: 'water' };
    case 'waterway':       return { key: 'waterway', w: c === 'river' ? 3 : c === 'canal' ? 2.4 : 1.3, dash: pr.brunnel === 'tunnel' };
    case 'landcover':      return LANDCOVER[c] ? { key: LANDCOVER[c] } : null;
    case 'landuse':        return { key: LEISURE.has(c) ? 'park' : c === 'quarry' ? 'bare' : 'built' };
    case 'park':           return { key: 'park', label: type === 1 };
    case 'building':       return { key: 'building' };
    case 'aeroway':        return { key: 'aeroway', w: c === 'runway' ? 5 : 2 };
    case 'aerodrome_label': return { key: 'aeroway', label: true };
    case 'boundary':       return { key: 'boundary', w: pr.admin_level <= 2 ? 2.6 : pr.admin_level <= 4 ? 2 : 1.2, dash: true, outlineOnly: true };
    case 'transportation': {
      const dash = pr.brunnel === 'tunnel' || base !== c;
      if (MAJOR[base]) return { key: 'motorway', w: MAJOR[base], dash };
      if (c === 'rail' || c === 'transit') return { key: 'rail', w: 1.6, dash: true };
      if (c === 'ferry') return { key: 'ferry', w: 1.6, dash: true };
      if (c === 'path' || c === 'track') return { key: 'path', w: 1, dash: c === 'track' };
      return { key: 'road', w: ROAD[base] || 1.4, dash };
    }
    case 'transportation_name': {   // names of roads: only shown when hovering or inspecting
      const key = MAJOR[c] ? 'motorway' : c === 'path' || c === 'track' ? 'path' : c === 'rail' || c === 'transit' ? 'rail' : 'road';
      return { key, pickOnly: true };
    }
    case 'water_name':     return type === 1 ? { key: 'water', label: true } : { key: 'water', pickOnly: true };
    case 'place':          return { key: 'place', label: true };
    case 'poi':            return { key: 'poi' };
    case 'mountain_peak':  return { key: 'peak', label: true };
    case 'housenumber':    return { key: 'housenumber' };
  }
  return null;
}

// Decode a tile's bytes into features: { key, layer, type, props, parts (0-1 tile units), box, ... },
// sorted areas → lines → points; plus the area grid and the indices of the features with a name label.
export function decodeTile(buffer) {
  const tile = new VectorTile(new Pbf(buffer));
  const feats = [];
  for (const [layerName, layer] of Object.entries(tile.layers)) {
    const order = ORDER.indexOf(layerName);
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      const how = classify(layerName, f.properties, f.type);
      if (!how) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const parts = f.loadGeometry().map((part) => part.map((pt) => {
        const u = pt.x / layer.extent, v = pt.y / layer.extent;
        if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v;
        return [u, v];
      }));
      feats.push({ ...how, layer: layerName, type: f.type, props: f.properties, parts, box: [x0, y0, x1, y1],
        sort: f.type === 3 ? 0 : f.type === 2 ? 1 : 2, order: order < 0 ? 99 : order });
    }
  }
  // areas under lines under points; thin lines under thick ones
  feats.sort((a, b) => a.sort - b.sort || a.order - b.order || (a.w || 0) - (b.w || 0));
  const labels = [];
  feats.forEach((f, i) => { if (f.label && (f.props['name:en'] || f.props.name)) labels.push(i); });
  return { feats, areas: buildAreaRaster(feats), labels };
}

// Areas: each tile's polygons filled once into a grid (exact scanline fill, even-odd so holes
// stay empty; features are sorted bottom to top, so the top one wins). Each cell is then one
// lookup, instead of testing polygons with thousands of corners.
export const AREA_RES = 128;
export function buildAreaRaster(feats) {
  const grid = new Int32Array(AREA_RES * AREA_RES).fill(-1);
  const xs = [];
  feats.forEach((f, fi) => {
    if (f.type !== 3 || f.pickOnly || f.layer === 'boundary') return;
    const [, y0, , y1] = f.box;
    const r0 = Math.max(0, Math.floor(y0 * AREA_RES)), r1 = Math.min(AREA_RES - 1, Math.floor(y1 * AREA_RES));
    for (let r = r0; r <= r1; r++) {
      const y = (r + 0.5) / AREA_RES;
      xs.length = 0;
      for (const ring of f.parts) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const yi = ring[i][1], yj = ring[j][1];
          if ((yi > y) !== (yj > y)) xs.push(ring[i][0] + (y - yi) * (ring[j][0] - ring[i][0]) / (yj - yi));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil(xs[k] * AREA_RES - 0.5)), c1 = Math.min(AREA_RES - 1, Math.floor(xs[k + 1] * AREA_RES - 0.5));
        for (let col = c0; col <= c1; col++) grid[r * AREA_RES + col] = fi;
      }
    }
  });
  return grid;
}

