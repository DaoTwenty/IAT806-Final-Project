// One colour per kind of thing, shared by every source, so overlaid sources can be compared.
export const PALETTE = {
  // land cover (all sources)
  water:    '#2f80ed',
  wetland:  '#3fb6a8',
  mangrove: '#0f766e',
  trees:    '#2e8b3d',
  shrub:    '#b39b4a',
  grass:    '#a6d96a',
  park:     '#5fd068',
  crops:    '#f2c94c',
  built:    '#e0533d',
  bare:     '#cdb79e',
  snow:     '#e8f1fa',
  moss:     '#8fb39a',
  cloud:    '#b0bec5',
  // OpenStreetMap only
  building:    '#c9b8a6',
  aeroway:     '#c7a2ff',
  motorway:    '#ffb347',
  road:        '#f1f1f1',
  path:        '#e8a6c6',
  rail:        '#9aa5b1',
  ferry:       '#5bc0eb',
  waterway:    '#5aa9ff',
  boundary:    '#ff6ad5',
  place:       '#ffffff',
  poi:         '#ffd23c',
  peak:        '#c08457',
  housenumber: '#9fb0c3',
  elev:        '#c8a878',
};

export function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// short names for the same kinds, for labels and curves
export const NAMES = {
  water: 'Water', wetland: 'Wetland', mangrove: 'Mangroves', trees: 'Trees', shrub: 'Shrubs', grass: 'Grass',
  park: 'Parks', crops: 'Crops', built: 'Built', bare: 'Bare', snow: 'Snow and ice', moss: 'Moss', cloud: 'Clouds',
  building: 'Buildings', aeroway: 'Airport', motorway: 'Major roads', road: 'Roads', path: 'Paths', rail: 'Rail',
  ferry: 'Ferries', waterway: 'Rivers', boundary: 'Boundaries', place: 'Places', poi: 'Points of interest',
  peak: 'Peaks', housenumber: 'Addresses',
};
