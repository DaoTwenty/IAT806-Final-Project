// The second set of sound layers, and the palettes that choose between them.
// The map still decides how much of each sound a place gets (formulas over the axes, like
// soundscape.js LAYERS); the palettes decide which instruments are in the room, and merge into each other.

import { fromSpace } from './distance.js';

const shore = (d) => 4 * d.water * (1 - d.water);      // 1 where half the view is water

// [kit, key, label, formula text, (axes, data) => level]
const L = [
  ['wild', 'ice', 'Singing ice', 'snow × (½ + cold)', (a, d) => d.snow * (0.5 + a.cold)],
  ['wild', 'frogs', 'Frogs', '1.6 wet × green × warm', (a) => 1.6 * a.wet * a.green * a.warm],
  ['wild', 'wolves', 'Wolves', '1.4 green × cold × (1 − urban)', (a) => 1.4 * a.green * a.cold * (1 - a.urban)],
  ['wild', 'gulls', 'Gulls', '0.8 shoreline × (1 − height)', (a, d) => 0.8 * shore(d) * (1 - a.height)],
  ['wild', 'bees', 'Bees', '0.8 (crops + grass) × warm × (1 − urban)', (a, d) => 0.8 * (d.crops + d.grass) * a.warm * (1 - a.urban)],
  ['wild', 'lava', 'Deep earth', 'rugged × open × warm', (a) => a.rugged * a.open * a.warm],
  ['wild', 'mud', 'Mud', '1.5 wetland', (a, d) => 1.5 * d.wetland],
  ['wild', 'halyard', 'Masts', '1.5 shoreline × urban', (a, d) => 1.5 * shore(d) * a.urban],
  ['wild', 'buoy', 'Bell buoy', '½ shoreline × urban', (a, d) => 0.5 * shore(d) * (0.3 + a.urban)],
  ['wild', 'foghorn', 'Foghorn', '1.3 shoreline × cloudiness', (a, d) => 1.3 * shore(d) * d.cloudy],

  ['ritual', 'gongs', 'Gongs', '0.6 height + 0.6 depth + 0.2 wet', (a) => 0.6 * a.height + 0.6 * a.depth + 0.2 * a.wet],
  ['ritual', 'gamelan', 'Gamelan', '0.9 urban + 0.3 energy', (a) => 0.9 * a.urban + 0.3 * a.energy],
  ['ritual', 'bowls', 'Singing bowls', '0.2 + 0.6 open + 0.4 height', (a) => 0.2 + 0.6 * a.open + 0.4 * a.height],
  ['ritual', 'temple', 'Temple bell', '0.2 + 0.7 rugged', (a) => 0.2 + 0.7 * a.rugged],
  ['ritual', 'strings', 'Plucked strings', '0.2 + 0.6 green + 0.3 open', (a) => 0.2 + 0.6 * a.green + 0.3 * a.open],
  ['ritual', 'bamboo', 'Bamboo', '1.5 green × wind', (a) => 1.5 * a.green * a.wind],
  ['ritual', 'chimes', 'Wind chimes', '0.8 wind', (a) => 0.8 * a.wind],
  ['ritual', 'udu', 'Clay drum', '0.8 urban + 0.4 energy', (a) => 0.8 * a.urban + 0.4 * a.energy],
  ['ritual', 'kalimba', 'Thumb piano', 'green × warm', (a) => a.green * a.warm],
  ['ritual', 'waterphone', 'Waterphone', 'wet × depth + 0.3 cold', (a) => a.wet * a.depth + 0.3 * a.cold],

  ['voices', 'throat', 'Throat singing', '0.6 open + 0.6 height', (a) => 0.6 * a.open + 0.6 * a.height],
  ['voices', 'choir', 'Choir', '0.2 + 0.6 wet + ½ cold', (a) => 0.2 + 0.6 * a.wet + 0.5 * a.cold],
  ['voices', 'organ', 'Organ', '0.7 urban + 0.3 rugged', (a) => 0.7 * a.urban + 0.3 * a.rugged],
  ['voices', 'harp', 'Wind harp', 'wind', (a) => a.wind],
  ['voices', 'glasspad', 'Glass pad', '½ light + 0.4 cold', (a) => 0.5 * a.light + 0.4 * a.cold],
  ['voices', 'hurdy', 'Hurdy-gurdy', '0.9 (crops + grass)', (a, d) => 0.9 * (d.crops + d.grass)],
  ['voices', 'musicbox', 'Music box', '½ urban + 0.2 light', (a) => 0.5 * a.urban + 0.2 * a.light],

  ['signal', 'sonar', 'Sonar', '0.7 wet + ½ depth', (a) => 0.7 * a.wet + 0.5 * a.depth],
  ['signal', 'morse', 'Shortwave', '0.6 open + 0.4 cold', (a) => 0.6 * a.open + 0.4 * a.cold],
  ['signal', 'whistlers', 'Whistlers', '0.6 cold + 0.4 height', (a) => 0.6 * a.cold + 0.4 * a.height],
  ['signal', 'bleeps', 'Telemetry', '0.8 urban + 0.3 energy', (a) => 0.8 * a.urban + 0.3 * a.energy],
  ['signal', 'pulsar', 'Pulsar', '½ open + ½ height', (a) => 0.5 * a.open + 0.5 * a.height],
  ['signal', 'dust', 'Grain cloud', '½ green + 0.3 light', (a) => 0.5 * a.green + 0.3 * a.light],
  ['signal', 'shepard', 'Endless rise', '½ depth + 0.4 height', (a) => 0.5 * a.depth + 0.4 * a.height],

  ['machine', 'works', 'Dragged metal, far knocks', '0.8 urban + 0.4 energy', (a) => 0.8 * a.urban + 0.4 * a.energy],
  ['machine', 'dub', 'Dub chords', '0.4 wet + 0.2 urban', (a) => 0.4 * a.wet + 0.2 * a.urban],
  ['machine', 'thud', 'Heartbeat', '½ energy + 0.1 urban', (a) => 0.5 * a.energy + 0.1 * a.urban],
  ['machine', 'poly', 'Polyrhythm', '0.6 rugged + ½ energy', (a) => 0.6 * a.rugged + 0.5 * a.energy],
  ['machine', 'steam', 'Steam', '0.6 urban + 0.2 wet', (a) => 0.6 * a.urban + 0.2 * a.wet],
  ['machine', 'neon', 'Neon', '0.3 urban', (a) => 0.3 * a.urban],
  ['machine', 'tape', 'Backwards chords', '0.4 wet + 0.4 green', (a) => 0.4 * a.wet + 0.4 * a.green],
  ['machine', 'roarer', 'Bullroarer', 'open × wind', (a) => a.open * a.wind],
];
export const MORE_LAYERS = L.map(([, ...row]) => row);
const KIT = Object.fromEntries(L.map(([kit, key]) => [key, kit]));

// the pitched sounds of the first set, which step back when a palette brings its own
const PITCHED = ['drone', 'swells', 'marimba', 'bells', 'glints', 'horn', 'whales', 'dune', 'sub'];

// kits: how much of each; pitched: how much of the first set's pitched sounds stay; fx;
// where / at: the places that call for this palette when the palettes follow the map
export const PALETTES = {
  field: { label: 'Field recording', kits: { wild: 1 }, pitched: 1, fx: {}, where: 'forests, coasts, anywhere in between', at: (a) => 0.45 + 0.3 * a.green },
  ritual: { label: 'Ritual', kits: { wild: 0.5, ritual: 1 }, pitched: 0.3, fx: {}, where: 'warm mountains and wet, warm forest', at: (a) => a.warm * Math.max(1.3 * a.rugged, 1.6 * a.green * a.wet) },
  voices: { label: 'Voices and pipes', kits: { wild: 0.5, voices: 1 }, pitched: 0.2, fx: { shimmer: 0.25 }, where: 'cold and high places, and from space', at: (a, d) => 0.8 * fromSpace(1 + 16 * d.zoom) + a.cold * (0.55 + 0.4 * a.open + 0.4 * a.height) },
  signal: { label: 'Signals', kits: { wild: 0.3, signal: 1 }, pitched: 0.5, fx: {}, where: 'deserts, and from space', at: (a, d) => Math.max(a.open * a.warm, 1.1 * fromSpace(1 + 16 * d.zoom)) },
  machine: { label: 'Machines', kits: { machine: 1 }, pitched: 0.3, fx: {}, where: 'cities', at: (a) => a.urban },
  submerged: { label: 'Submerged', kits: { wild: 0.6, voices: 0.5 }, pitched: 1, fx: { underwater: 0.6, shimmer: 0.3 }, where: 'open and deep water', at: (a, d) => d.water * (0.5 + 0.8 * a.depth) },
  radio: { label: 'Old radio', kits: { wild: 0.6, voices: 0.6 }, pitched: 0.7, fx: { radio: 0.75, drift: 0.5 }, where: 'farmland and grassland', at: (a, d) => (d.crops + d.grass) * (1 - a.urban) },
};
const NAMES = Object.keys(PALETTES);

const shares = (w) => {
  const sum = NAMES.reduce((s, k) => s + (w[k] || 0), 0);
  return Object.fromEntries(NAMES.map((k) => [k, sum > 0 ? (w[k] || 0) / sum : +(k === 'field')]));
};

// the palettes' shares (they add up to 1) that the options ask for
//   blend 'map'  the place decides: the palettes that suit it best, usually one to three
//   blend 'mine' the sliders (blendMix);  or the name of one palette
function wanted(opt, axes, data) {
  if (PALETTES[opt.blend]) return shares({ [opt.blend]: 1 });
  if (opt.blend === 'mine') return shares(opt.blendMix || {});
  const w = shares(Object.fromEntries(NAMES.map((k) => [k, Math.max(0, PALETTES[k].at(axes, data)) ** 4])));
  return shares(Object.fromEntries(NAMES.map((k) => [k, Math.max(0, w[k] - 0.06)])));
}

// the shares now: gliding from the last ones to the wanted ones (blendTime ms, dt since the last call)
export function paletteMix(prev, opt, axes, data, dt = 1e9) {
  const goal = wanted(opt, axes, data);
  if (!prev) return goal;
  const k = 1 - Math.exp(-3 * dt / Math.max(100, opt.blendTime ?? 4000));
  return Object.fromEntries(NAMES.map((n) => [n, Math.abs(goal[n] - prev[n]) < 0.002 ? goal[n] : prev[n] + (goal[n] - prev[n]) * k]));
}

const sum = (mix, f) => NAMES.reduce((s, n) => s + mix[n] * (f(PALETTES[n]) || 0), 0);

// layer levels after the palettes, and their effects
export function applyPalettes(layers, mix) {
  const kits = {}, pitched = sum(mix, (p) => p.pitched);
  for (const k in KIT) layers[k] *= kits[KIT[k]] ??= sum(mix, (p) => p.kits[KIT[k]]);
  for (const k of PITCHED) layers[k] *= pitched;
  return layers;
}
export const paletteFx = (mix) => Object.fromEntries(['underwater', 'radio', 'drift', 'shimmer'].map((k) => [k, sum(mix, (p) => p.fx[k])]));

// the palettes a layer plays in, when the chosen palettes leave it out; null when it can play
export function offIn(key, opt) {
  if (!KIT[key] || (!PALETTES[opt.blend] && opt.blend !== 'mine')) return null;
  const mix = wanted(opt);
  return sum(mix, (p) => p.kits[KIT[key]]) > 0 ? null : Object.values(PALETTES).filter((p) => p.kits[KIT[key]]).map((p) => p.label);
}
