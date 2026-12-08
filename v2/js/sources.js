// Where the map's data comes from: the satellite picture and the region sources.
// Every source here is open, covers the whole world, and can be read by a web page directly.

import { ImageTiles } from './tiles.js';
import { ClassTiles } from './class-tiles.js';
import { VectorTiles } from './vector-tiles.js';
import { ElevationTiles } from './elevation-tiles.js';

// ---- Satellite picture: EOX Sentinel-2 cloudless 2024 (10 m per pixel) ----
const EOX = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g';

// ---- ESA WorldCover 2021 v200 (10 m), through Microsoft Planetary Computer ----
// Tiles come from a registered "search" whose id stops working after a few minutes (tested:
// still fine after 2.5 min, gone within 10), so a new one is registered every 2 minutes, and
// again if a tile answers 410 Gone.
const PC_LIFETIME = 2 * 60e3;
const PC = 'https://planetarycomputer.microsoft.com/api/data/v1';
let pcSearch = null, pcExpires = 0;

function registerSearch() {
  pcSearch = fetch(`${PC}/mosaic/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      collections: ['esa-worldcover'],
      'filter-lang': 'cql2-json',
      filter: { op: '=', args: [{ property: 'esa_worldcover:product_version' }, '2.0.0'] },
    }),
  }).then((r) => r.json()).then((d) => {
    if (!d.searchid) throw new Error('Planetary Computer: no search id');
    pcExpires = Date.now() + PC_LIFETIME;
    return d.searchid;
  }).catch((err) => { pcSearch = null; pcExpires = 0; throw err; });
  pcExpires = Infinity;   // until it answers
  return pcSearch;
}

function worldcoverSearch() {
  return pcSearch && Date.now() < pcExpires ? pcSearch : registerSearch();
}

// ---- Impact Observatory / Esri 10 m annual land cover, through Esri's image service ----
const ESRI = 'https://ic.imagery1.arcgis.com/arcgis/rest/services/Sentinel2_10m_LandCover/ImageServer/exportImage';
const YEAR = 2024;

// a tile's extent in Web Mercator metres
function bbox3857(z, x, y) {
  const R = 20037508.342789244, s = (2 * R) / 2 ** z;
  return [-R + x * s, R - (y + 1) * s, -R + (x + 1) * s, R - y * s].join(',');
}

// ---- OpenStreetMap, as vector tiles from OpenFreeMap ----
const OFM = 'https://tiles.openfreemap.org/planet';

export function makeLayers(p) {
  const imagery = new ImageTiles(p, {
    id: 'imagery',
    name: 'Sentinel-2 cloudless 2024',
    detail: 'EOX · 10 m',
    maxZoom: 15,
    concurrency: 8,
    url: (z, x, y) => `${EOX}/${z}/${y}/${x}.jpg`,
  });

  const esa = new ClassTiles(p, {
    id: 'esa',
    name: 'ESA WorldCover',
    detail: '2021 · 10 m · from zoom 6',
    on: false,
    minZoom: 6,
    maxZoom: 14,
    concurrency: 4,
    opacity: 0.45,
    renew: () => (pcExpires === Infinity ? pcSearch : registerSearch()),
    url: async (z, x, y) => `${PC}/mosaic/${await worldcoverSearch()}/tiles/WebMercatorQuad/${z}/${x}/${y}@1x.png?assets=map&collection=esa-worldcover`,
    classes: [
      { value: 10, key: 'trees', name: 'Tree cover' },
      { value: 20, key: 'shrub', name: 'Shrubland' },
      { value: 30, key: 'grass', name: 'Grassland' },
      { value: 40, key: 'crops', name: 'Cropland' },
      { value: 50, key: 'built', name: 'Built-up' },
      { value: 60, key: 'bare', name: 'Bare / sparse vegetation' },
      { value: 70, key: 'snow', name: 'Snow and ice' },
      { value: 80, key: 'water', name: 'Permanent water' },
      { value: 90, key: 'wetland', name: 'Herbaceous wetland' },
      { value: 95, key: 'mangrove', name: 'Mangroves' },
      { value: 100, key: 'moss', name: 'Moss and lichen' },
    ],
  });

  const esri = new ClassTiles(p, {
    id: 'esri',
    name: 'Impact Observatory / Esri',
    detail: `${YEAR} · 10 m`,
    maxZoom: 14,
    concurrency: 4,
    opacity: 0.9,
    style: 'outline',
    on: false,
    url: (z, x, y) => `${ESRI}?bbox=${bbox3857(z, x, y)}&bboxSR=3857&imageSR=3857&size=256,256&format=png`
      + `&renderingRule=${encodeURIComponent('{"rasterFunction":"None"}')}`
      + `&time=${Date.UTC(YEAR, 0, 1)},${Date.UTC(YEAR + 1, 0, 1) - 1}&f=image`,
    classes: [
      { value: 1, key: 'water', name: 'Water' },
      { value: 2, key: 'trees', name: 'Trees' },
      { value: 4, key: 'wetland', name: 'Flooded vegetation' },
      { value: 5, key: 'crops', name: 'Crops' },
      { value: 7, key: 'built', name: 'Built area' },
      { value: 8, key: 'bare', name: 'Bare ground' },
      { value: 9, key: 'snow', name: 'Snow and ice' },
      { value: 10, key: 'cloud', name: 'Clouds' },
      { value: 11, key: 'grass', name: 'Rangeland' },
    ],
  });

  const osm = new VectorTiles(p, {
    id: 'osm',
    name: 'OpenStreetMap',
    detail: 'vector · OpenFreeMap',
    concurrency: 4,
    opacity: 0.9,
    on: false,
    tilejson: OFM,
    // legend groups: areas, lines, points (off: hidden at first, because there are so many)
    classes: [
      { key: 'water', name: 'Water' },
      { key: 'trees', name: 'Wood' },
      { key: 'grass', name: 'Grass' },
      { key: 'park', name: 'Parks and leisure' },
      { key: 'crops', name: 'Farmland' },
      { key: 'wetland', name: 'Wetland' },
      { key: 'bare', name: 'Sand, rock, quarry' },
      { key: 'snow', name: 'Ice' },
      { key: 'built', name: 'Built-up land use' },
      { key: 'building', name: 'Buildings' },
      { key: 'aeroway', name: 'Airports' },
      { key: 'motorway', name: 'Major roads' },
      { key: 'road', name: 'Roads' },
      { key: 'path', name: 'Paths and tracks' },
      { key: 'rail', name: 'Railways' },
      { key: 'ferry', name: 'Ferries' },
      { key: 'waterway', name: 'Rivers and streams' },
      { key: 'boundary', name: 'Boundaries' },
      { key: 'place', name: 'Places' },
      { key: 'poi', name: 'Points of interest' },
      { key: 'peak', name: 'Peaks' },
      { key: 'housenumber', name: 'House numbers', off: true },
    ],
  });

  const elevation = new ElevationTiles(p, {
    id: 'elevation',
    name: 'Elevation and depth',
    detail: 'AWS Terrain Tiles',
    concurrency: 6,
    opacity: 0.6,
    on: false,
    url: (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
  });

  return { imagery, regions: [esa, esri, osm, elevation], elevation };
}

// ---- What the land-cover services know about one point (for the inspector) ----

// ESA WorldCover: the class, plus how many satellite observations it was made from
export async function worldcoverPoint(lon, lat) {
  const get = async () => fetch(`${PC}/mosaic/${await worldcoverSearch()}/point/${lon},${lat}?assets=map&assets=input_quality&collection=esa-worldcover`);
  let r = await get();
  if (r.status === 410) { await registerSearch(); r = await get(); }
  if (!r.ok) throw new Error(`WorldCover point: ${r.status}`);
  const d = await r.json();
  const [item, values] = d.values?.[0] || [];
  if (!item) return null;
  const [cls, s1, s2, invalid] = values;
  return { cls, s1, s2, invalid, tile: item.split('/').pop() };
}

// Impact Observatory / Esri: the class at this pixel in every year the service has (2017-)
export async function esriHistory(lon, lat) {
  const geometry = encodeURIComponent(JSON.stringify({ x: lon, y: lat, spatialReference: { wkid: 4326 } }));
  const r = await fetch(`${ESRI.replace('exportImage', 'getSamples')}?geometry=${geometry}&geometryType=esriGeometryPoint`
    + '&returnFirstValueOnly=false&outFields=Year&f=json');
  const d = await r.json();
  if (!d.samples) throw new Error(d.error?.message || 'Esri: no samples');
  return d.samples.map((s) => ({ year: s.attributes.Year, value: +s.value })).sort((a, b) => a.year - b.year);
}
