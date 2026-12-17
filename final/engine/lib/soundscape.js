// From the map's global values to the soundscape, as one continuous, many-dimensional mapping.
//
//   data   (global.js) ~40 measured values: land shares, image, pattern, streets, terrain, where, ...
//     ↓
//   AXES   13 perceptual dimensions, each a blend of many data values: wet, green, urban, open,
//          height, rugged, cold, warm, wind, energy, depth, light, scale
//     ↓
//   LAYERS 76 sound layers; each one's level is a formula over the axes (and a few raw
//          values). No layer belongs to a "biome": a forest is simply where green × warm is high
//          and urban is low, so birds, leaf wind and marimba rise together — and a forested
//          mountain coast gets some of each, smoothly.
//   CONTROLS timbre and time for the whole sound (filter, space, roughness, movement, register,
//          tempo, densities), also blends of the axes; the mode is a weighted vote of the axes.
//
// Biome PRESETS are points in axis space, used only to "solo" one (Sound panel) and to describe
// where the current mix sits ("sounds like").

import { focusGains } from './focus.js';
import { distanceGains, dryLand, fromSpace } from './distance.js';

// The second set of sound layers, and the palettes that choose between them.
// The map still decides how much of each sound a place gets (formulas over the axes, like
// this file's own LAYERS); the palettes decide which instruments are in the room, and merge into each other.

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
const MORE_LAYERS = L.map(([, ...row]) => row);
const KIT = Object.fromEntries(L.map(([kit, key]) => [key, kit]));

// the pitched sounds of the first set, which step back when a palette brings its own
const PITCHED = ['drone', 'swells', 'marimba', 'bells', 'glints', 'horn', 'whales', 'dune', 'sub'];

// kits: how much of each; pitched: how much of the first set's pitched sounds stay; fx;
// where / at: the places that call for this palette when the palettes follow the map
const PALETTES = {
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
function paletteMix(prev, opt, axes, data, dt = 1e9) {
  const goal = wanted(opt, axes, data);
  if (!prev) return goal;
  const k = 1 - Math.exp(-3 * dt / Math.max(100, opt.blendTime ?? 4000));
  return Object.fromEntries(NAMES.map((n) => [n, Math.abs(goal[n] - prev[n]) < 0.002 ? goal[n] : prev[n] + (goal[n] - prev[n]) * k]));
}

const paletteSum = (mix, f) => NAMES.reduce((s, n) => s + mix[n] * (f(PALETTES[n]) || 0), 0);

// layer levels after the palettes, and their effects
function applyPalettes(layers, mix) {
  const kits = {}, pitched = paletteSum(mix, (p) => p.pitched);
  for (const k in KIT) layers[k] *= kits[KIT[k]] ??= paletteSum(mix, (p) => p.kits[KIT[k]]);
  for (const k of PITCHED) layers[k] *= pitched;
  return layers;
}
const paletteFx = (mix) => Object.fromEntries(['underwater', 'radio', 'drift', 'shimmer'].map((k) => [k, paletteSum(mix, (p) => p.fx[k])]));
import { SCALES } from './music.js';

const clamp = (v) => Math.max(0, Math.min(1, v));

// [key, label, formula text, (d) => value]
export const AXES = [
  ['wet', 'Wet', 'water + wetland + 3 × rivers + ¼ cloudiness', (d) => 1.1 * d.water + d.wetland + 3 * d.rivers + 0.25 * d.cloudy],
  ['green', 'Green', 'trees + 0.6 grass + 0.4 crops + greenness', (d) => d.trees + 0.6 * d.grass + 0.4 * d.crops + 0.5 * (d.greenness - 0.5)],
  ['urban', 'Urban', 'built-up + ½ roads + points + ½ buildings', (d) => 1.1 * d.built + 0.5 * d.roads + d.points + 0.5 * d.buildings],
  ['open', 'Open', 'bare + snow + 0.3 (crops + grass) + uniformity', (d) => 1.2 * (d.bare + d.snow) + 0.3 * (d.crops + d.grass) + 0.2 * (1 - d.diversity)],
  ['height', 'Height', 'altitude + ¼ highest point', (d) => d.altitude + 0.25 * d.summit],
  ['rugged', 'Rugged', 'relief + steepness', (d) => 0.6 * d.relief + 0.8 * d.slope],
  ['cold', 'Cold', 'distance from the equator + altitude + snow', (d) => 1.6 * (d.polar - 0.3) + 0.7 * d.altitude + 0.6 * d.snow],
  ['warm', 'Warm', '1 − cold, + bare ground', (d) => 1 - (1.6 * (d.polar - 0.3) + 0.7 * d.altitude + 0.6 * d.snow) + 0.15 * d.bare],
  ['wind', 'Wind', 'open + height + rugged + polar − urban − green', (d) => 0.2 + 0.4 * (1.2 * (d.bare + d.snow)) + 0.5 * d.altitude + 0.3 * d.relief + 0.2 * d.polar - 0.2 * d.built - 0.15 * d.trees],
  ['energy', 'Energy', 'fragmentation + roads + rail + change', (d) => 0.8 * d.fragmentation + d.roads + 0.5 * d.majorRoads + 0.5 * d.rail + 0.5 * d.change],
  ['depth', 'Depth', 'ocean depth', (d) => 1.2 * d.depth],
  ['light', 'Light', 'image brightness + warmth', (d) => 0.8 * d.brightness + 0.2 * d.warmth],
  ['scale', 'Scale', 'size of the view', (d) => d.extent],
];

// [key, label, formula text, (a, d) => level]: the level of each sound layer in Max (/layer/<key>)
export const LAYERS = [
  ['drone', 'Chord drone', '0.45 + 0.3 green + 0.3 urban − 0.3 open − 0.2 wet', (a) => 0.45 + 0.3 * a.green + 0.3 * a.urban - 0.3 * a.open - 0.2 * a.wet],
  ['swells', 'Swells', '(0.6 green + 0.5 wet) × (1 − 0.7 urban)', (a) => (0.6 * a.green + 0.5 * a.wet) * (1 - 0.7 * a.urban)],
  ['surf', 'Surf', '1.4 water × (1 − height)', (a, d) => 1.4 * d.water * (1 - a.height)],
  ['sub', 'Deep sub', '0.5 wet + 0.8 depth + 0.3 height', (a) => 0.5 * a.wet + 0.8 * a.depth + 0.3 * a.height],
  ['whales', 'Whale calls', '1.2 water × (0.3 + depth) × (1 − urban)', (a, d) => 1.2 * d.water * (0.3 + a.depth) * (1 - a.urban)],
  ['droplets', 'Droplets', '0.6 wet + 2 rivers + 0.15 green', (a, d) => 0.6 * a.wet + 2 * d.rivers + 0.15 * a.green],
  ['river', 'Babbling stream', '4 rivers', (a, d) => 4 * d.rivers],
  ['leafwind', 'Leaf wind', 'green × (0.4 + wind)', (a) => a.green * (0.4 + a.wind)],
  ['breeze', 'Meadow breeze', '1.3 (crops + grass) × (1 − urban) × (½ + ½ wind)', (a, d) => 1.3 * (d.crops + d.grass) * (1 - a.urban) * (0.5 + 0.5 * a.wind)],
  ['birds', 'Birds', 'green × warm × (1 − 0.8 urban) × (1 − ½ height)', (a) => 1.3 * a.green * a.warm * (1 - 0.8 * a.urban) * (1 - 0.5 * a.height)],
  ['marimba', 'Marimba', '0.6 green + 0.2 wet − 0.3 urban', (a) => 0.6 * a.green + 0.2 * a.wet - 0.3 * a.urban],
  ['crickets', 'Crickets', '(crops + grass + 0.4 trees) × warm', (a, d) => 1.3 * (d.crops + d.grass + 0.4 * d.trees) * a.warm],
  ['cicadas', 'Cicadas', '1.3 trees × warm²', (a, d) => 1.3 * d.trees * a.warm * a.warm],
  ['breath', 'Breath', '½ green + 0.4 (crops + grass)', (a, d) => 0.5 * a.green + 0.4 * (d.crops + d.grass)],
  ['howl', 'Howling wind', 'wind × (open + 0.8 height + ½ cold + 0.4 rugged) × (1 − 0.4 green)', (a) => a.wind * (a.open + 0.8 * a.height + 0.5 * a.cold + 0.4 * a.rugged) * (1 - 0.4 * a.green)],
  ['sand', 'Sand hiss', '1.5 bare × warm × (½ + wind)', (a, d) => 1.5 * d.bare * a.warm * (0.5 + a.wind)],
  ['dune', 'Singing dune', 'bare × (1 − wet) × warm', (a, d) => 1.4 * d.bare * (1 - a.wet) * a.warm],
  ['bells', 'Long bells', '0.4 open + ½ height + 0.2 cold', (a) => 0.4 * a.open + 0.5 * a.height + 0.2 * a.cold],
  ['glints', 'Glints', '0.6 cold + 0.3 light + snow', (a, d) => 0.6 * a.cold + 0.3 * a.light + d.snow],
  ['aurora', 'Aurora', 'far from the equator, away from cities', (a, d) => 2.5 * (d.polar - 0.55) * (1 - a.urban)],
  ['horn', 'Mountain horn', '1.5 height × rugged', (a) => 1.5 * a.height * (0.3 + a.rugged)],
  ['rumble', 'City rumble', 'urban', (a) => a.urban],
  ['cars', 'Passing cars', '1.5 roads × urban', (a, d) => 1.5 * d.roads * a.urban],
  ['highway', 'Highway wash', '3 major roads × urban', (a, d) => 3 * d.majorRoads * a.urban],
  ['trains', 'Train clacks', '4 railways', (a, d) => 4 * d.rail],
  ['crowd', 'Crowd murmur', '3 points × urban', (a, d) => 3 * d.points * a.urban],
  ['towers', 'Tower resonance', '2.5 building height × urban', (a, d) => 2.5 * d.height * a.urban],
  ['rhythm', 'One-shot rhythm', '0.7 urban + 0.4 energy', (a) => 0.7 * a.urban + 0.4 * a.energy],
  ['pump', 'Drone pump', 'urban', (a) => a.urban],
  ['crackle', 'Crackle', '½ urban + 0.3 cloudiness + 0.3 change', (a, d) => 0.5 * a.urban + 0.3 * d.cloudy + 0.3 * d.change],
  ['ringmod', 'Ring modulation', 'urban × energy', (a) => 1.5 * a.urban * a.energy],
  ['glitch', 'Glitch', '1.5 land change + 0.4 disagreement', (a, d) => 1.5 * d.change + 0.4 * (1 - d.agreement)],
  ['rain', 'Rain', 'cloudiness above 25 % × (½ + ½ wet)', (a, d) => 1.8 * (d.cloudy - 0.25) * (0.5 + 0.5 * a.wet)],
  ['thunder', 'Thunder', 'cloudiness above 45 % × (0.4 + 0.6 warm)', (a, d) => 2 * (d.cloudy - 0.45) * (0.4 + 0.6 * a.warm)],
  ...MORE_LAYERS,   // the second set: which of them play depends on the palette (above)
];

// [key, label, formula text, (a, d) => value]: timbre and time for the whole sound (/drone/<key>)
const CONTROLS = [
  ['brightness', 'Brightness (filter)', '0.25 + 0.3 light + 0.3 urban + 0.15 warm − 0.1 wet', (a) => 0.25 + 0.3 * a.light + 0.3 * a.urban + 0.15 * a.warm - 0.1 * a.wet],
  ['reverb', 'Space (reverb)', '0.2 + 0.3 wet + 0.15 green + 0.45 rugged + 0.2 open − 0.15 urban', (a) => 0.2 + 0.3 * a.wet + 0.15 * a.green + 0.45 * a.rugged + 0.2 * a.open - 0.15 * a.urban],
  ['air', 'Air (wind amount)', 'wind', (a) => a.wind],
  ['detune', 'Roughness (detune)', '0.6 disagreement + 0.4 cloudiness + 0.3 change', (a, d) => 0.6 * (1 - d.agreement) + 0.4 * d.cloudy + 0.3 * d.change],
  ['movement', 'Movement (LFO)', '1.2 fragmentation + 0.4 wind', (a, d) => 1.2 * d.fragmentation + 0.4 * a.wind],
  ['richness', 'Richness (upper voices)', '0.8 diversity + 0.3 green', (a, d) => 0.8 * d.diversity + 0.3 * a.green],
  ['pulse', 'Pulse', '0.8 urban + 0.3 energy', (a) => 0.8 * a.urban + 0.3 * a.energy],
  ['register', 'Register (octave)', '0.2 + 0.3 zoom + ½ height − 0.4 depth − 0.15 wet', (a, d) => 0.2 + 0.3 * d.zoom + 0.5 * a.height - 0.4 * a.depth - 0.15 * a.wet],
  ['swells', 'Swell rate', '0.3 + 0.4 green + 0.3 wet', (a) => 0.3 + 0.4 * a.green + 0.3 * a.wet],
  ['foley', 'Event rate', '0.2 + 0.4 energy + 0.3 green + 0.2 wet', (a) => 0.2 + 0.4 * a.energy + 0.3 * a.green + 0.2 * a.wet],
  ['rhythm', 'Rhythm density', '0.8 urban + ½ energy', (a) => 0.8 * a.urban + 0.5 * a.energy],
  ['sparkle', 'Sparkle rate', '½ cold + 0.3 light + 0.2 wet', (a) => 0.5 * a.cold + 0.3 * a.light + 0.2 * a.wet],
  ['echo', 'Echo', '0.15 + 2 rivers + 0.6 rugged + 0.2 wet', (a, d) => 0.15 + 2 * d.rivers + 0.6 * a.rugged + 0.2 * a.wet],
  ['grit', 'Grit', '0.6 urban + major roads + 0.3 cloudiness', (a, d) => 0.6 * a.urban + d.majorRoads + 0.3 * d.cloudy],
];

export const MODES = ['major', 'minor', 'dorian', 'lydian', 'phrygian', 'pentatonic', 'minor pentatonic', 'whole tone'];
const MODE_TONES = [[4, 11], [3, 10], [3, 9], [4, 6], [3, 1], [4, 9], [3, 10], [4, 8]];
// each mode's score: the mode with the highest score wins (with a margin, so it doesn't flicker)
const MODE_SCORE = {
  lydian: (a) => a.wet, dorian: (a) => 0.9 * a.green, major: (a, d) => 1.2 * (d.crops + d.grass) * a.warm,
  minor: (a) => a.urban, phrygian: (a) => a.open * a.warm, 'whole tone': (a) => 0.9 * a.cold,
  pentatonic: (a) => 0.8 * a.green * a.warm, 'minor pentatonic': (a) => 1.5 * a.height * a.rugged,
};

// biome presets: points in axis space (used for "solo" and to say what the mix sounds like)
export const PRESETS = {
  ocean: { label: 'Open ocean', axes: { wet: 1, depth: 0.8, open: 0.3, wind: 0.5, light: 0.4, warm: 0.5, cold: 0.5 } },
  coast: { label: 'Coast', axes: { wet: 0.6, green: 0.4, open: 0.3, wind: 0.5, warm: 0.6, cold: 0.4, light: 0.5, energy: 0.3 } },
  forest: { label: 'Forest', axes: { green: 1, wet: 0.3, warm: 0.7, cold: 0.3, wind: 0.3, light: 0.3, energy: 0.2 } },
  jungle: { label: 'Tropical forest', axes: { green: 1, wet: 0.6, warm: 1, cold: 0, wind: 0.2, light: 0.3, energy: 0.3 } },
  meadow: { label: 'Fields', axes: { green: 0.5, open: 0.4, warm: 0.7, cold: 0.3, wind: 0.5, light: 0.6, energy: 0.2 } },
  desert: { label: 'Desert', axes: { open: 1, warm: 1, cold: 0, wind: 0.7, light: 0.9, energy: 0.1 } },
  ice: { label: 'Ice', axes: { open: 1, cold: 1, warm: 0, wind: 0.9, light: 0.9, height: 0.4 } },
  mountain: { label: 'Mountains', axes: { height: 0.9, rugged: 0.9, open: 0.5, cold: 0.7, warm: 0.3, wind: 0.8, green: 0.3 } },
  city: { label: 'City', axes: { urban: 1, energy: 0.8, warm: 0.6, cold: 0.4, light: 0.6, green: 0.1 } },
};

// the data a preset implies, for the raw values some layers read (water, roads, ...)
const PRESET_DATA = {
  ocean: { water: 1, depth: 0.8, cloudy: 0.3 }, coast: { water: 0.5, trees: 0.3, rivers: 0.05, roads: 0.1 },
  forest: { trees: 0.9, rivers: 0.05 }, jungle: { trees: 1, rivers: 0.1, cloudy: 0.5 }, meadow: { crops: 0.6, grass: 0.3 },
  desert: { bare: 1 }, ice: { snow: 1, polar: 0.85 }, mountain: { altitude: 0.7, relief: 0.8, slope: 0.6, snow: 0.2 },
  city: { built: 0.9, roads: 0.7, majorRoads: 0.2, rail: 0.1, points: 0.4, height: 0.4, change: 0.1 },
};

export function soundscape(d, prev, opt = {}, dt) {
  // axes from the data (or a preset when soloing), then the user's trims
  d = dryLand(d);
  let axes, data = d;
  if (opt.solo && PRESETS[opt.solo]) {
    axes = Object.fromEntries(AXES.map(([k]) => [k, PRESETS[opt.solo].axes[k] ?? 0]));
    data = { ...Object.fromEntries(Object.keys(d).map((k) => [k, 0])), agreement: 1, diversity: 0.4, fragmentation: 0.2, zoom: d.zoom, longitude: d.longitude, ...PRESET_DATA[opt.solo] };
  } else {
    axes = Object.fromEntries(AXES.map(([k, , , f]) => [k, clamp(f(d))]));
  }
  for (const [k] of AXES) axes[k] = clamp(axes[k] * (opt.trims?.[k] ?? 1));

  const mix = paletteMix(prev?.mix, opt, axes, data, dt);
  const layers = applyPalettes(Object.fromEntries(LAYERS.map(([k, , , f]) => [k, clamp(f(axes, data))])), mix);
  const zoom = 1 + 16 * (d.zoom ?? 1), heard = opt.solo ? () => 1 : distanceGains(zoom);
  for (const k in layers) layers[k] *= heard(k);                     // only what could be heard from this height
  const gains = focusGains(layers, prev?.gains, opt.focus, dt);      // only the strongest few play (focus.js)
  for (const k in layers) layers[k] *= gains[k];
  const controls = Object.fromEntries(CONTROLS.map(([k, , , f]) => [k, clamp(f(axes, data))]));
  for (const k of ['foley', 'rhythm', 'sparkle', 'swells']) controls[k] = clamp(controls[k] * (opt.density ?? 1));

  // key: root from longitude; mode by vote; octave from register (each with a little hysteresis)
  const key12 = (data.longitude ?? 0.5) * 12;
  const root = prev && Math.abs(key12 - (prev.root + 0.5)) < 0.65 ? prev.root : Math.floor(key12) % 12;
  const scores = Object.fromEntries(Object.entries(MODE_SCORE).map(([m, f]) => [m, f(axes, data)]));
  let modeName = Object.keys(scores).reduce((a, b) => (scores[b] > scores[a] ? b : a));
  if (prev && modeName !== prev.modeName && scores[modeName] < scores[prev.modeName] + 0.05) modeName = prev.modeName;
  const mode = MODES.indexOf(modeName);
  const oct2 = controls.register * 2;
  const octave = prev && Math.abs(oct2 - prev.octave) < 0.65 ? prev.octave : Math.round(oct2);
  const base = 36 + root + 12 * octave;
  const [third, colour] = MODE_TONES[mode];
  const notes = [base, base + 7, base + 12 + third, base + 12 + colour];
  const tempo = Math.round((55 + 85 * Math.min(1, axes.energy)) * (opt.tempoMul ?? 1) * 10) / 10;

  // seven scale notes, for the instruments that play more than the chord
  const sc = SCALES[modeName], scale = Array.from({ length: 7 }, (_, i) => base + 12 * (octave < 1) + sc[i % sc.length] + 12 * Math.floor(i / sc.length));

  // what it sounds like: the nearest presets in axis space
  const near = Object.entries(PRESETS).map(([k, p]) => {
    let dist = 0;
    for (const [ak] of AXES) dist += ((p.axes[ak] ?? 0) - axes[ak]) ** 2;
    return [k, p.label, Math.sqrt(dist)];
  }).sort((a, b) => a[2] - b[2]);

  return { axes, layers, controls, root, mode, modeName, octave, notes, scale, tempo, scores, near, mix, gains, fx: paletteFx(mix) };
}
