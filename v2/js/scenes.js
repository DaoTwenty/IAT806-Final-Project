// The sound atlas: every scene of the catalogue (catalogue.html), as settings for the engine.
//
//   scene(title, line, { root, scale, chord, tempo, layers, ctl, fx, notes, at })
//     root    MIDI note (36 = low C); fractions are allowed, so any tuning works
//     scale   semitones above the root (a name from SCALES, or a list of 7)
//     chord   4 scale positions (0-based; 7 = an octave up)
//     layers  level 0-1 per sound;  ctl  0-1 per control;  fx  0-1 per effect
//     notes   a small generative part played on top: 'melody', 'bass', 'arp', 'hits' (any of them)
//     at      [lon, lat, zoom]: the place on the map

// semitones above the root; not only the piano's twelve
export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], lydian: [0, 2, 4, 6, 7, 9, 11],
  phrygian: [0, 1, 3, 5, 7, 8, 10], whole: [0, 2, 4, 6, 8, 10, 12], penta: [0, 2, 4, 7, 9, 12, 14], minpenta: [0, 3, 5, 7, 10, 12, 15],
  hijaz: [0, 1, 4, 5, 7, 8, 10], hirajoshi: [0, 2, 3, 7, 8, 12, 14], insen: [0, 1, 5, 7, 10, 12, 13],
  just: [0, 2.04, 3.86, 4.98, 7.02, 8.84, 10.88],              // pure fifths and thirds
  slendro: [0, 2.31, 4.74, 7.17, 9.55, 12, 14.31],             // five nearly equal steps (Java)
  pelog: [0, 1.2, 2.58, 5.39, 6.75, 7.85, 9.45],               // seven unequal steps (Java)
  harmonic: [0, 2.04, 3.86, 5.51, 7.02, 8.41, 9.69],           // harmonics 8 to 14 of one string
  bohlen: [0, 1.46, 2.93, 4.39, 5.85, 7.32, 8.78],             // Bohlen-Pierce: the octave is gone
  rast: [0, 2, 3.5, 5, 7, 9, 10.5],                            // quarter tones (maqam rast)
  bayati: [0, 1.5, 3, 5, 7, 8, 10],                            // maqam bayati
  seven: [0, 1.714, 3.429, 5.143, 6.857, 8.571, 10.286],       // seven equal steps
  quarter: [0, 0.5, 1, 3.5, 4, 7.5, 8],                        // clusters of quarter tones
  partch: [0, 1.82, 3.16, 4.98, 5.51, 7.02, 9.69],             // ratios with 7 and 11 in them
  wide: [0, 5, 7, 12, 14, 19, 24],
};

export const SERIES = [];
const add = (name, about, list) => SERIES.push({ name, about, list });
const s = (title, line, o) => ({ title, line, root: 48, scale: 'minor', chord: [0, 4, 9, 13], tempo: 80, layers: {}, ctl: {}, fx: {}, notes: [], ...o });

// ------------------------------------------------------------------ real places
add('Places', 'Forty points on the planet, each composed by hand. Open one on the map to see where you are.', [
  s('Reykjanes, Iceland', 'hot mud, cold wind, ground that hums', { at: [-22.4, 63.85, 11], root: 41, scale: 'harmonic', tempo: 60, layers: { mud: 0.9, lava: 0.5, howl: 0.4, harp: 0.6, steam: 0.3, glints: 0.2 }, ctl: { air: 0.7, reverb: 0.6 } }),
  s('Lake Baikal in March', 'a metre of ice, talking to itself', { at: [107.8, 53.5, 8], root: 38, scale: 'whole', tempo: 55, layers: { ice: 1, sub: 0.6, howl: 0.25, aurora: 0.5, bowls: 0.25 }, ctl: { sparkle: 0.8, reverb: 0.95, air: 0.4 } }),
  s('Kyoto, before the tourists', 'one bell, bamboo, a string', { at: [135.77, 35.01, 13], root: 50, scale: 'hirajoshi', chord: [0, 3, 5, 8], tempo: 58, layers: { temple: 0.9, bamboo: 0.6, strings: 0.7, droplets: 0.4, leafwind: 0.25, birds: 0.2 }, ctl: { air: 0.35, foley: 0.35, reverb: 0.7, pulse: 0.5 } }),
  s('Tokyo, Shibuya, 2 a.m.', 'rain on signs that never sleep', { at: [139.7, 35.66, 15], root: 45, scale: 'insen', tempo: 96, layers: { neon: 0.9, dub: 0.8, rain: 0.6, thud: 0.5, trains: 0.4, crowd: 0.3, rumble: 0.5, bleeps: 0.3 }, ctl: { rhythm: 0.5, grit: 0.7, reverb: 0.5, brightness: 0.5 } }),
  s('Ubud, Bali', 'bronze, frogs and wet green', { at: [115.26, -8.51, 13], root: 49.2, scale: 'pelog', chord: [0, 3, 4, 7], tempo: 92, layers: { gamelan: 1, gongs: 0.7, frogs: 0.5, crickets: 0.6, river: 0.3, thud: 0.15 }, ctl: { rhythm: 0.75, pulse: 0.6, reverb: 0.5 } }),
  s('Yogyakarta, the slow court music', 'five notes that belong to no piano', { at: [110.36, -7.8, 13], root: 46.3, scale: 'slendro', chord: [0, 3, 5, 8], tempo: 52, layers: { gongs: 1, gamelan: 0.7, bowls: 0.4, throat: 0.15, crickets: 0.3 }, ctl: { rhythm: 0.3, pulse: 0.8, reverb: 0.75 } }),
  s('Tuva, the steppe', 'a man singing two notes to a horizon', { at: [94.45, 51.7, 8], root: 43, scale: 'harmonic', tempo: 66, layers: { throat: 1, breeze: 0.5, harp: 0.4, udu: 0.25, hurdy: 0.2 }, ctl: { movement: 0.7, air: 0.5, reverb: 0.45, rhythm: 0.3 } }),
  s('Varanasi, the ghats at dawn', 'bells over slow brown water', { at: [83.01, 25.31, 14], root: 49, scale: 'phrygian', tempo: 64, layers: { bells: 0.8, bowls: 0.7, surf: 0.25, crowd: 0.4, hurdy: 0.45, strings: 0.5 }, ctl: { pulse: 0.8, foley: 0.5, reverb: 0.65 } }),
  s('Marrakech, the square', 'a hundred conversations and a clay drum', { at: [-7.99, 31.63, 16], root: 50, scale: 'hijaz', tempo: 108, layers: { crowd: 0.9, udu: 0.9, strings: 0.7, sand: 0.2, kalimba: 0.2 }, ctl: { rhythm: 0.8, foley: 0.8, reverb: 0.3 } }),
  s('Erg Chebbi, the dunes sing', 'sand sliding on sand, at one pitch', { at: [-3.98, 31.15, 12], root: 43, scale: 'hijaz', tempo: 55, layers: { dune: 1, sand: 0.8, howl: 0.5, roarer: 0.35, breeze: 0.3 }, ctl: { air: 0.8, reverb: 0.4 } }),
  s('Lofoten, winter', 'wolves, green light, black water', { at: [13.6, 68.15, 9], root: 45, scale: 'lydian', tempo: 58, layers: { aurora: 1, wolves: 0.7, surf: 0.5, choir: 0.35, glints: 0.4, howl: 0.2 }, ctl: { sparkle: 0.6, reverb: 0.95, foley: 0.4 }, fx: { shimmer: 0.4 } }),
  s('Halifax harbour in fog', 'the coast feeling for its ships', { at: [-63.56, 44.64, 12], root: 43, scale: 'dorian', tempo: 60, layers: { foghorn: 1, buoy: 0.7, halyard: 0.5, surf: 0.45, gulls: 0.4, breeze: 0.3 }, ctl: { air: 0.45, foley: 0.4, pulse: 0.5, reverb: 0.75 } }),
  s('Vancouver, the seawall', 'gulls, rain, masts, a city behind you', { at: [-123.14, 49.3, 13], root: 47, scale: 'dorian', tempo: 78, layers: { surf: 0.6, gulls: 0.4, halyard: 0.35, rain: 0.5, drone: 0.5, highway: 0.35, marimba: 0.3 }, ctl: { air: 0.4, reverb: 0.5, rhythm: 0.35 }, notes: ['melody'] }),
  s('Manaus, where two rivers meet', 'everything alive at once', { at: [-60.02, -3.1, 10], root: 48, scale: 'penta', tempo: 72, layers: { cicadas: 1, frogs: 0.7, birds: 0.8, crickets: 0.5, river: 0.6, droplets: 0.5, kalimba: 0.35 }, ctl: { foley: 0.95, rhythm: 0.35, reverb: 0.55 } }),
  s('Atacama, ALMA telescope', 'the driest silence, listening to stars', { at: [-67.75, -23.02, 12], root: 40, scale: 'partch', tempo: 60, layers: { pulsar: 0.6, howl: 0.35, whistlers: 0.5, dust: 0.3, sub: 0.5, shepard: 0.2 }, ctl: { air: 0.4, sparkle: 0.5, reverb: 0.8 } }),
  s('Everest, the Hillary Step', 'wind, blood, one bell far down the valley', { at: [86.92, 27.99, 12], root: 38, scale: 'minpenta', tempo: 56, layers: { howl: 1, thud: 0.5, horn: 0.6, bells: 0.3, glints: 0.3, harp: 0.3 }, ctl: { air: 1, reverb: 0.8, pulse: 0.2 } }),
  s('Mariana Trench', 'eleven kilometres of weight', { at: [142.2, 11.35, 6], root: 36, scale: 'quarter', tempo: 50, layers: { sub: 1, whales: 0.6, sonar: 0.6, lava: 0.2, waterphone: 0.35 }, ctl: { foley: 0.3, pulse: 0.4, reverb: 1 }, fx: { underwater: 0.6 } }),
  s('Lisbon, tram 28', 'iron on stone, salt in the light', { at: [-9.13, 38.71, 15], root: 50, scale: 'major', tempo: 88, layers: { trains: 0.8, strings: 0.6, gulls: 0.25, crowd: 0.35, musicbox: 0.3, breeze: 0.25 }, ctl: { rhythm: 0.6, foley: 0.6, reverb: 0.35 } }),
  s('Detroit, the empty factory', 'machines that remember', { at: [-83.04, 42.38, 14], root: 41, scale: 'minor', tempo: 124, layers: { thud: 0.9, steam: 0.7, dub: 0.8, acid: 0.4, towers: 0.5, rumble: 0.5, poly: 0.3 }, ctl: { rhythm: 0.65, grit: 0.7, reverb: 0.6 } }),
  s('Manhattan, rush hour', 'eight million clocks', { at: [-73.98, 40.755, 14], root: 43, scale: 'minor', tempo: 132, layers: { rhythm: 0.9, highway: 0.7, crowd: 0.6, trains: 0.6, towers: 0.6, cars: 0.8, poly: 0.4, rumble: 0.7, pump: 0.8, drone: 0.5 }, ctl: { rhythm: 0.95, grit: 0.8, foley: 0.9, brightness: 0.7, reverb: 0.25 }, notes: ['hits'] }),
  s('Lagos, Balogun market', 'rhythm stacked on rhythm on rhythm', { at: [3.39, 6.455, 16], root: 48, scale: 'penta', tempo: 116, layers: { udu: 1, kalimba: 0.9, poly: 0.6, crowd: 0.8, cars: 0.5, thud: 0.3 }, ctl: { rhythm: 0.9, foley: 0.8, reverb: 0.25 } }),
  s('Great Zimbabwe, dusk', 'thumb pianos among stones', { at: [30.93, -20.27, 14], root: 46, scale: 'seven', tempo: 84, layers: { kalimba: 1, crickets: 0.6, breath: 0.5, udu: 0.3, birds: 0.2 }, ctl: { rhythm: 0.6, reverb: 0.45 } }),
  s('Uluru', 'a blade of wood whirled on a cord', { at: [131.04, -25.34, 12], root: 41, scale: 'minpenta', tempo: 62, layers: { roarer: 1, dune: 0.4, cicadas: 0.3, breeze: 0.5, lava: 0.15, harp: 0.3 }, ctl: { air: 0.5, reverb: 0.6 } }),
  s('Great Barrier Reef', 'a crackling city of shrimp', { at: [146.5, -18.2, 9], root: 52, scale: 'lydian', tempo: 70, layers: { crackle: 1, droplets: 0.7, whales: 0.4, dust: 0.5, glasspad: 0.5, surf: 0.3 }, ctl: { grit: 1, sparkle: 0.6, foley: 0.7, reverb: 0.7 }, fx: { underwater: 0.45 } }),
  s('Kilauea at night', 'the planet, still being made', { at: [-155.28, 19.41, 13], root: 36, scale: 'phrygian', tempo: 60, layers: { lava: 1, mud: 0.5, steam: 0.5, thunder: 0.6, gongs: 0.5, sub: 0.6 }, ctl: { rhythm: 0.3, foley: 0.6, pulse: 0.4, reverb: 0.5 } }),
  s('Vienna, inside the cathedral', 'a chord somebody left on in 1791', { at: [16.373, 48.2085, 17], root: 48, scale: 'just', chord: [0, 4, 9, 11], tempo: 60, layers: { organ: 0.9, choir: 0.6, bells: 0.3 }, ctl: { reverb: 1, pulse: 0.3 }, fx: { shimmer: 0.2 } }),
  s('Venice, no boats today', 'bells arriving by water', { at: [12.335, 45.437, 14], root: 49, scale: 'lydian', tempo: 64, layers: { bells: 0.9, buoy: 0.5, droplets: 0.4, surf: 0.2, gulls: 0.2, musicbox: 0.4 }, ctl: { pulse: 0.9, rhythm: 0.3, reverb: 0.8 } }),
  s('Cairo, rooftops', 'quarter tones in warm air', { at: [31.26, 30.045, 14], root: 50, scale: 'rast', tempo: 90, layers: { strings: 0.9, udu: 0.5, crowd: 0.6, highway: 0.5, hurdy: 0.35, sand: 0.2 }, ctl: { rhythm: 0.55, foley: 0.8, reverb: 0.4 }, notes: ['melody'] }),
  s('Cappadocia, balloons at sunrise', 'heat, breath, rising', { at: [34.83, 38.64, 12], root: 48, scale: 'bayati', tempo: 60, layers: { breath: 1, shepard: 0.35, harp: 0.6, birds: 0.35, breeze: 0.5 }, ctl: { air: 0.5, reverb: 0.7 } }),
  s('The Alps, cows included', 'bells on the wrong side of the valley', { at: [7.98, 46.55, 12], root: 50, scale: 'major', tempo: 72, layers: { chimes: 0.8, buoy: 0.35, horn: 0.7, breeze: 0.5, birds: 0.35, river: 0.35 }, ctl: { air: 0.3, reverb: 0.75, foley: 0.5 } }),
  s('Transylvania, first snow', 'one wolf, then the others', { at: [25.2, 45.5, 11], root: 45, scale: 'hijaz', tempo: 56, layers: { wolves: 1, bells: 0.3, hurdy: 0.35, leafwind: 0.4, glints: 0.3 }, ctl: { foley: 0.7, pulse: 0.3, reverb: 0.85 } }),
  s('Chernobyl, the red forest', 'birds came back first', { at: [30.06, 51.39, 13], root: 44, scale: 'quarter', tempo: 60, layers: { crackle: 0.8, birds: 0.6, neon: 0.35, waterphone: 0.4, leafwind: 0.5, morse: 0.35 }, ctl: { grit: 0.9, foley: 0.5, reverb: 0.6 } }),
  s('Svalbard seed vault', 'every field on Earth, asleep', { at: [15.49, 78.24, 11], root: 40, scale: 'lydian', tempo: 52, layers: { aurora: 0.7, choir: 0.5, howl: 0.5, neon: 0.2, bowls: 0.5, ice: 0.3 }, ctl: { sparkle: 0.4, reverb: 1, air: 0.6, pulse: 0.5 } }),
  s('Antarctica, Vostok station', 'minus eighty, radio on', { at: [106.8, -78.46, 7], root: 38, scale: 'whole', tempo: 50, layers: { howl: 0.9, morse: 0.6, whistlers: 0.6, glints: 0.5, aurora: 0.5 }, ctl: { air: 0.9, sparkle: 0.6, reverb: 0.7 } }),
  s('Point Nemo', 'the furthest you can be from anyone', { at: [-123.39, -48.88, 4], root: 41, scale: 'wide', tempo: 50, layers: { surf: 0.9, sub: 0.7, whales: 0.5, shepard: 0.15, breeze: 0.4 }, ctl: { foley: 0.2, reverb: 0.9 } }),
  s('Iguazu Falls', 'a wall of white noise with birds in it', { at: [-54.44, -25.69, 14], root: 48, scale: 'penta', tempo: 76, layers: { surf: 1, rain: 0.9, highway: 0.7, birds: 0.7, river: 1, rumble: 0.7, chimes: 0.2 }, ctl: { foley: 0.9, reverb: 0.4 } }),
  s('Singapore, hawker centre', 'woks, fans, four languages', { at: [103.84, 1.28, 16], root: 50, scale: 'penta', tempo: 104, layers: { crowd: 1, steam: 0.7, crackle: 0.5, gamelan: 0.35, cicadas: 0.3, udu: 0.3 }, ctl: { rhythm: 0.7, grit: 0.8, reverb: 0.3 } }),
  s('Geneva, the collider', 'twenty-seven kilometres of almost nothing', { at: [6.05, 46.25, 11], root: 43, scale: 'bohlen', tempo: 140, layers: { shepard: 0.6, bleeps: 0.7, dust: 0.6, pulsar: 0.5, towers: 0.4, poly: 0.3 }, ctl: { rhythm: 0.8, sparkle: 0.9, reverb: 0.6 } }),
  s('A beehive in Provence', 'forty thousand wings', { at: [5.5, 43.95, 13], root: 46, scale: 'major', tempo: 80, layers: { bees: 1, cicadas: 0.6, breeze: 0.4, kalimba: 0.25, birds: 0.25 }, ctl: { foley: 0.5, reverb: 0.25 } }),
  s('Edinburgh, one piper, far away', 'a drone carried over wet roofs', { at: [-3.19, 55.95, 14], root: 46, scale: 'dorian', tempo: 76, layers: { hurdy: 0.8, rain: 0.5, rumble: 0.3, udu: 0.2, horn: 0.3 }, ctl: { rhythm: 0.45, reverb: 0.7 }, notes: ['melody'] }),
]);

// ------------------------------------------------------------------ impossible places
add('Impossible places', 'Earth, edited. What painting the map could sound like.', [
  s('The Sahara, flooded', 'whales over the dunes', { at: [10, 23, 5], root: 43, scale: 'hijaz', tempo: 55, layers: { whales: 0.8, dune: 0.7, surf: 0.7, sub: 0.5, waterphone: 0.3 }, ctl: { foley: 0.4, reverb: 0.9 }, fx: { underwater: 0.3 } }),
  s('Manhattan, underwater', 'the subway is a reef now', { at: [-73.98, 40.75, 13], root: 41, scale: 'minor', tempo: 70, layers: { sonar: 0.7, trains: 0.5, towers: 0.8, whales: 0.5, neon: 0.6, droplets: 0.5, sub: 0.7, dub: 0.4 }, ctl: { foley: 0.4, reverb: 1, rhythm: 0.4 }, fx: { underwater: 0.72 } }),
  s('The Amazon, frozen', 'glass birds', { at: [-63, -4, 6], root: 48, scale: 'whole', tempo: 58, layers: { birds: 0.7, ice: 0.8, glints: 0.7, musicbox: 0.5, aurora: 0.4, cicadas: 0.3 }, ctl: { foley: 0.6, sparkle: 0.8, reverb: 0.9 }, fx: { shimmer: 0.5 } }),
  s('Antarctica, a rainforest again', 'fifty million years ago, or from now', { at: [0, -78, 4], root: 47, scale: 'penta', tempo: 72, layers: { cicadas: 0.6, frogs: 0.8, aurora: 0.8, birds: 0.6, rain: 0.5, choir: 0.3 }, ctl: { foley: 0.9, reverb: 0.8 } }),
  s('Paris, given back to the forest', 'wolves on the Champs-Élysées', { at: [2.3, 48.87, 14], root: 48, scale: 'dorian', tempo: 64, layers: { wolves: 0.7, leafwind: 0.8, birds: 0.6, organ: 0.3, bells: 0.3, strings: 0.3 }, ctl: { foley: 0.6, reverb: 0.8 } }),
  s('The Moon, Sea of Tranquility', 'no air: only what comes through the ground', { root: 36, scale: 'wide', tempo: 50, layers: { sub: 0.8, thud: 0.4, morse: 0.5, pulsar: 0.4, dust: 0.2 }, ctl: { reverb: 0.1, sparkle: 0.2 }, fx: { radio: 0.35 } }),
  s('Titan, the methane shore', 'slow waves, thick orange air', { root: 37, scale: 'bohlen', tempo: 50, layers: { surf: 0.8, mud: 0.8, roarer: 0.5, gongs: 0.6, thunder: 0.4, rain: 0.4 }, ctl: { air: 0.6, foley: 0.5, pulse: 0.5, reverb: 0.9 }, fx: { underwater: 0.3, drift: 0.5 } }),
  s('Europa, under the ice', 'something answers the ping', { root: 38, scale: 'quarter', tempo: 50, layers: { sonar: 1, ice: 0.7, whales: 0.6, waterphone: 0.6, sub: 0.7 }, ctl: { pulse: 0.6, sparkle: 0.5, foley: 0.5, reverb: 1 }, fx: { underwater: 0.4 } }),
  s('A city made of bells', 'traffic lights in bronze', { root: 50, scale: 'lydian', tempo: 100, layers: { bells: 0.8, gamelan: 0.8, chimes: 0.7, poly: 0.7, buoy: 0.5, rumble: 0.4 }, ctl: { rhythm: 0.9, air: 0.7, pulse: 1, reverb: 0.6 } }),
  s('A forest of antennas', 'birdsong in machine code', { root: 46, scale: 'partch', tempo: 110, layers: { bleeps: 1, morse: 0.6, leafwind: 0.6, birds: 0.5, whistlers: 0.5, crickets: 0.4 }, ctl: { rhythm: 0.6, foley: 0.8, sparkle: 0.5, reverb: 0.5 }, fx: { crush: 0.25 } }),
  s('The last server on Earth', 'still answering requests', { root: 41, scale: 'minor', tempo: 90, layers: { neon: 0.8, bleeps: 0.6, steam: 0.4, towers: 0.6, rumble: 0.5, musicbox: 0.35 }, ctl: { rhythm: 0.4, grit: 0.8, reverb: 0.7 }, fx: { crush: 0.45, drift: 0.4 } }),
  s('Inside a storm cloud', 'up, forever', { root: 40, scale: 'whole', tempo: 60, layers: { shepard: 0.7, thunder: 1, rain: 1, howl: 0.7, whistlers: 0.4 }, ctl: { air: 1, sparkle: 0.8, reverb: 0.7 } }),
  s('The sea of glass', 'the wind plays the waves', { root: 52, scale: 'just', tempo: 60, layers: { glasspad: 0.9, surf: 0.4, glints: 0.7, harp: 0.6, chimes: 0.4 }, ctl: { sparkle: 0.8, air: 0.6, reverb: 0.9 }, fx: { shimmer: 0.6 } }),
  s('Atlantis, choir practice', 'still in tune after all that', { root: 48, scale: 'just', chord: [0, 4, 9, 11], tempo: 54, layers: { choir: 1, sub: 0.5, droplets: 0.6, whales: 0.4, organ: 0.3 }, ctl: { foley: 0.5, reverb: 1 }, fx: { underwater: 0.5, shimmer: 0.4 } }),
  s('Highway through a meadow, 2200', 'the crickets won', { root: 48, scale: 'major', tempo: 76, layers: { crickets: 1, highway: 0.35, frogs: 0.6, breeze: 0.6, hurdy: 0.2, kalimba: 0.4 }, ctl: { foley: 0.7, rhythm: 0.4, reverb: 0.4 } }),
  s('The clockmaker\'s volcano', 'magma on a schedule', { root: 40, scale: 'phrygian', tempo: 112, layers: { lava: 0.8, poly: 0.9, steam: 0.8, gongs: 0.5, thud: 0.6 }, ctl: { rhythm: 0.8, pulse: 0.7, reverb: 0.4 } }),
  s('A desert of radios', 'every dune on its own frequency', { root: 45, scale: 'bayati', tempo: 70, layers: { morse: 0.9, dune: 0.8, sand: 0.6, strings: 0.5, whistlers: 0.3 }, ctl: { air: 0.6, foley: 0.6, reverb: 0.3 }, fx: { radio: 0.6 } }),
  s('The ice orchestra', 'a lake, a bow, a long night', { root: 45, scale: 'harmonic', tempo: 60, layers: { ice: 0.7, waterphone: 0.6, harp: 0.8, glasspad: 0.5, temple: 0.4 }, ctl: { sparkle: 0.7, air: 0.5, foley: 0.5, reverb: 1 }, fx: { shimmer: 0.3 } }),
  s('Venus, the surface', 'ninety atmospheres of rumble', { root: 36, scale: 'phrygian', tempo: 50, layers: { lava: 1, howl: 0.6, roarer: 0.7, thunder: 0.7, sub: 0.8 }, ctl: { air: 0.9, reverb: 0.6 }, fx: { underwater: 0.55, drift: 0.6 } }),
  s('The night market of frogs', 'haggling', { root: 48, scale: 'seven', tempo: 104, layers: { frogs: 1, udu: 0.8, gamelan: 0.5, crowd: 0.3, bamboo: 0.6 }, ctl: { foley: 1, rhythm: 0.8, air: 0.8, reverb: 0.35 } }),
  s('A glacier\'s memory', 'ten thousand winters played backwards', { root: 43, scale: 'lydian', tempo: 54, layers: { tape: 1, ice: 0.5, choir: 0.5, sub: 0.5, droplets: 0.4 }, ctl: { swells: 0.8, sparkle: 0.4, reverb: 1 }, fx: { drift: 0.3, shimmer: 0.3 } }),
  s('The whale city', 'traffic, but slow', { root: 41, scale: 'penta', tempo: 60, layers: { whales: 1, sonar: 0.5, thud: 0.4, dub: 0.6, sub: 0.6, foghorn: 0.4 }, ctl: { foley: 1, pulse: 0.6, rhythm: 0.4, reverb: 1 }, fx: { underwater: 0.4, echo: 0.3 } }),
  s('The library of winds', 'each shelf a different draught', { root: 46, scale: 'harmonic', tempo: 60, layers: { harp: 1, howl: 0.5, breeze: 0.6, leafwind: 0.5, chimes: 0.4, breath: 0.7 }, ctl: { air: 0.9, reverb: 0.7 } }),
  s('The end of the map', 'past here the tiles did not load', { root: 43, scale: 'quarter', tempo: 84, layers: { glitch: 1, drone: 0.6, dust: 0.6, pulsar: 0.5, ringmod: 0.5, shepard: 0.25 }, ctl: { grit: 0.9, sparkle: 0.8, reverb: 0.8, detune: 0.8 }, fx: { crush: 0.4, chop: 0.3 } }),
]);

// ------------------------------------------------------------------ one place, many ways
const COAST = { surf: 0.5, leafwind: 0.35, birds: 0.3 };
add('One coast, sixteen ways', 'The same Vancouver shoreline and the same key. Only the palette changes.', [
  ['As it is', 'surf, leaves, birds', { drone: 0.5, swells: 0.5, marimba: 0.4 }, {}],
  ['Bronze', 'as if the mountains were gongs', { gongs: 0.8, gamelan: 0.7, bowls: 0.5 }, { ctl: { pulse: 0.7, rhythm: 0.5 } }],
  ['Strings', 'a koto in the sea wind', { strings: 1, harp: 0.5, bamboo: 0.3 }, { ctl: { foley: 0.8 } }],
  ['Choir', 'the tide, sung', { choir: 1, organ: 0.25 }, { ctl: { reverb: 1 }, fx: { shimmer: 0.3 } }],
  ['Dub', 'the tide, in echo', { dub: 1, thud: 0.6, steam: 0.3 }, { tempo: 112, ctl: { rhythm: 0.5, reverb: 0.6 } }],
  ['Acid', 'the tide, at 4 a.m.', { acid: 1, thud: 0.8, poly: 0.4 }, { tempo: 124, ctl: { rhythm: 0.7 } }],
  ['Signal', 'a ship reading the coast by radio', { sonar: 0.7, morse: 0.7, bleeps: 0.5 }, { ctl: { pulse: 0.5, rhythm: 0.5 } }],
  ['Thumb piano', 'small, warm, close', { kalimba: 1, udu: 0.5 }, { tempo: 92, ctl: { rhythm: 0.6, reverb: 0.3 } }],
  ['Music box', 'the coast in a drawer', { musicbox: 1, glints: 0.4 }, { tempo: 70, ctl: { rhythm: 0.6 }, fx: { drift: 0.6 } }],
  ['Backwards', 'every wave returns', { tape: 1, breath: 0.6 }, { ctl: { swells: 0.9, reverb: 0.9 } }],
  ['Glass', 'the bay, vitrified', { glasspad: 0.9, dust: 0.5, chimes: 0.4 }, { ctl: { sparkle: 0.7 }, fx: { shimmer: 0.6 } }],
  ['Medieval', 'a hurdy-gurdy on the rocks', { hurdy: 0.9, bells: 0.4, udu: 0.4 }, { scale: 'dorian', tempo: 88, ctl: { rhythm: 0.6, pulse: 0.4 } }],
  ['Submerged', 'two metres under', { sub: 0.6, whales: 0.5, drone: 0.4 }, { fx: { underwater: 0.75 } }],
  ['On an old radio', 'from a kitchen, 1951', { organ: 0.5, musicbox: 0.5, morse: 0.3 }, { fx: { radio: 0.9, drift: 0.5 } }],
  ['Eight bits', 'the coast as a cartridge', { poly: 0.8, bleeps: 0.6, drone: 0.4 }, { tempo: 120, ctl: { rhythm: 0.8 }, fx: { crush: 0.8 } }],
  ['Cut to pieces', 'a gate on every sixteenth', { drone: 0.8, choir: 0.6, glasspad: 0.5 }, { tempo: 108, fx: { chop: 0.95, echo: 0.35 } }],
].map(([title, line, layers, more]) => s(title, line, { at: [-123.2, 49.3, 11], root: 47, scale: 'lydian', layers: { ...COAST, ...layers }, ctl: { reverb: 0.55, foley: 0.5, air: 0.35, ...more.ctl }, ...Object.fromEntries(Object.entries(more).filter(([k]) => k !== 'ctl')) })));

// ------------------------------------------------------------------ tunings
add('Twelve tunings', 'One small ensemble, the same density and tempo. Only the distances between the notes move.', [
  ['Lydian, twelve equal steps', 'the piano\'s grid, for reference', 'lydian'],
  ['Just intonation', 'pure ratios: the beating stops', 'just'],
  ['Harmonics 8 to 14', 'the scale inside a single string', 'harmonic'],
  ['Slendro', 'five almost equal steps, Java', 'slendro'],
  ['Pelog', 'seven unequal steps, Java', 'pelog'],
  ['Maqam rast', 'a third between major and minor', 'rast'],
  ['Maqam bayati', 'a second between two keys', 'bayati'],
  ['Seven equal steps', 'every note equally lost', 'seven'],
  ['Bohlen-Pierce', 'a world with no octave', 'bohlen'],
  ['Sevens and elevens', 'ratios in the spirit of Harry Partch', 'partch'],
  ['Quarter-tone clusters', 'the notes lean on each other', 'quarter'],
  ['Hirajoshi', 'koto tuning, dark and open', 'hirajoshi'],
].map(([title, line, scale]) => s(title, line, { root: 48, scale, chord: [0, 4, 7, 9], tempo: 72, layers: { strings: 0.8, bowls: 0.5, kalimba: 0.6, glasspad: 0.35 }, ctl: { foley: 0.7, rhythm: 0.5, pulse: 0.6, reverb: 0.55 }, notes: ['arp'] })));

// ------------------------------------------------------------------ hours
add('A city in eight hours', 'One intersection from four in the morning to the next night.', [
  ['04:00', 'a sign, a fridge, a far truck', 62, { neon: 0.7, rumble: 0.4, highway: 0.25, sub: 0.3, bowls: 0.2 }, { reverb: 0.8 }],
  ['06:00', 'birds get there first', 70, { birds: 0.9, highway: 0.35, rumble: 0.35, breath: 0.4, glasspad: 0.3 }, { foley: 0.9, reverb: 0.6 }],
  ['08:00', 'everyone, at once', 128, { cars: 1, trains: 0.8, rhythm: 0.9, highway: 0.8, crowd: 0.5, pump: 0.7, drone: 0.5 }, { rhythm: 1, foley: 1, grit: 0.7, reverb: 0.2 }],
  ['12:00', 'lunch: cutlery and opinions', 104, { crowd: 1, kalimba: 0.6, cars: 0.4, musicbox: 0.25, steam: 0.4 }, { rhythm: 0.7, reverb: 0.25 }],
  ['15:00', 'heat, scaffolding, boredom', 92, { poly: 0.8, steam: 0.6, towers: 0.6, cicadas: 0.3, rumble: 0.5 }, { rhythm: 0.6, reverb: 0.4 }],
  ['18:00', 'rain on the way home', 88, { rain: 0.9, highway: 0.7, cars: 0.6, drone: 0.6, dub: 0.4 }, { foley: 0.8, rhythm: 0.4, reverb: 0.5 }],
  ['21:00', 'windows, other people\'s music', 98, { dub: 0.7, strings: 0.5, crowd: 0.5, organ: 0.15, rumble: 0.4 }, { rhythm: 0.5, foley: 0.6, reverb: 0.5 }],
  ['01:00', 'the basement with no name', 126, { thud: 1, acid: 0.9, dub: 0.6, steam: 0.5, neon: 0.3 }, { rhythm: 0.8, grit: 0.6, reverb: 0.4 }],
].map(([title, line, tempo, layers, ctl]) => s(title, line, { at: [-73.567, 45.502, 16], root: 45, scale: 'minor', tempo, layers, ctl })));

// ------------------------------------------------------------------ journeys: scenes that change by themselves
const leg = (sec, layers, o = {}) => ({ sec, layers, ...o });
add('Journeys', 'Short pieces with a beginning and an end. The settings travel between stops while you listen.', [
  s('From the summit to the trench', 'everything above you, one layer at a time', { root: 45, scale: 'minpenta', tempo: 60, path: [
    leg(0, { howl: 1, harp: 0.5, glints: 0.4 }, { ctl: { air: 1, reverb: 0.7 } }), leg(16, { chimes: 0.6, horn: 0.6, breeze: 0.5 }, { ctl: { air: 0.4, reverb: 0.7 } }),
    leg(32, { birds: 0.8, river: 0.8, leafwind: 0.5 }, { ctl: { foley: 0.8, reverb: 0.5 } }), leg(48, { surf: 0.9, gulls: 0.6, halyard: 0.4 }, { ctl: { foley: 0.6, reverb: 0.5 } }),
    leg(64, { sub: 0.7, whales: 0.9, droplets: 0.4 }, { ctl: { foley: 0.9, reverb: 1 }, fx: { underwater: 0.5 } }), leg(82, { sub: 1, sonar: 0.7, lava: 0.3 }, { ctl: { pulse: 0.6, reverb: 1 }, fx: { underwater: 0.8 } })] }),
  s('Forest, road, city, flood', 'two hundred years in eighty seconds', { root: 48, scale: 'dorian', tempo: 70, path: [
    leg(0, { birds: 1, leafwind: 0.7, river: 0.4 }, { ctl: { foley: 0.9 } }), leg(18, { birds: 0.5, trains: 0.6, steam: 0.4, leafwind: 0.3 }, { tempo: 90, ctl: { rhythm: 0.5 } }),
    leg(36, { rhythm: 1, cars: 0.9, rumble: 0.8, towers: 0.6, crowd: 0.5 }, { tempo: 132, ctl: { rhythm: 1, foley: 1, reverb: 0.2 } }), leg(54, { rain: 1, thunder: 0.8, neon: 0.6, rumble: 0.5 }, { tempo: 80, ctl: { grit: 0.8, reverb: 0.5 } }),
    leg(72, { surf: 0.7, whales: 0.6, towers: 0.4, sub: 0.6 }, { tempo: 60, ctl: { foley: 0.8, reverb: 1 }, fx: { underwater: 0.55 } })] }),
  s('The night train', 'Tangier to Oslo, dozing', { root: 46, scale: 'hijaz', tempo: 108, path: [
    leg(0, { trains: 0.8, thud: 0.4, strings: 0.7, sand: 0.4 }, { ctl: { rhythm: 0.9, foley: 0.8 } }), leg(18, { trains: 0.8, thud: 0.4, crowd: 0.4, hurdy: 0.5 }, { ctl: { rhythm: 0.8 } }),
    leg(36, { trains: 0.7, thud: 0.4, bells: 0.5, choir: 0.5 }, { ctl: { rhythm: 0.8, pulse: 0.7, reverb: 0.7 } }), leg(54, { trains: 0.6, thud: 0.3, horn: 0.5, leafwind: 0.4, wolves: 0.5 }, { ctl: { rhythm: 0.7, foley: 0.6, reverb: 0.8 } }),
    leg(72, { trains: 0.3, aurora: 1, glints: 0.6, surf: 0.4 }, { ctl: { sparkle: 0.7, reverb: 1 }, fx: { shimmer: 0.4 } })] }),
  s('Leaving the planet', 'ground, sky, static, nothing', { root: 43, scale: 'wide', tempo: 64, path: [
    leg(0, { crickets: 0.8, breeze: 0.6, frogs: 0.4 }, { ctl: { foley: 0.6 } }), leg(15, { lava: 1, shepard: 0.7, rumble: 1, steam: 0.6 }, { ctl: { rhythm: 0.9 } }), leg(32, { shepard: 0.8, howl: 0.9, harp: 0.4 }, { ctl: { air: 1, reverb: 0.6 } }),
    leg(48, { whistlers: 0.9, morse: 0.6, glasspad: 0.5 }, { ctl: { sparkle: 0.7 }, fx: { radio: 0.4 } }), leg(66, { pulsar: 0.6, dust: 0.4, choir: 0.4 }, { ctl: { sparkle: 0.4, reverb: 1 }, fx: { shimmer: 0.6 } })] }),
  s('A year on one field', 'thaw, seed, heat, harvest, snow', { root: 48, scale: 'major', tempo: 72, path: [
    leg(0, { droplets: 0.9, ice: 0.6, river: 0.5 }, { ctl: { foley: 0.9, sparkle: 0.5, reverb: 0.6 } }), leg(16, { birds: 1, kalimba: 0.5, rain: 0.4 }, { ctl: { foley: 1, rhythm: 0.5 } }), leg(32, { bees: 0.7, crickets: 0.9, cicadas: 0.7, breeze: 0.5 }, { ctl: { foley: 0.5 } }),
    leg(48, { leafwind: 0.9, hurdy: 0.4, bells: 0.4, udu: 0.4 }, { ctl: { air: 0.8, rhythm: 0.6, pulse: 0.5 } }), leg(64, { howl: 0.4, musicbox: 0.6, glints: 0.7, aurora: 0.3 }, { ctl: { air: 0.5, rhythm: 0.3, sparkle: 0.6, reverb: 0.9 } })] }),
  s('The machine learns to breathe', 'from clock to lung', { root: 43, scale: 'just', tempo: 128, path: [
    leg(0, { poly: 1, thud: 0.8, steam: 0.7 }, { ctl: { rhythm: 1, reverb: 0.2 }, fx: { crush: 0.5 } }), leg(18, { poly: 0.7, acid: 0.8, thud: 0.6 }, { ctl: { rhythm: 0.8 }, fx: { crush: 0.2 } }), leg(36, { dub: 0.9, throat: 0.4, thud: 0.4 }, { tempo: 96, ctl: { rhythm: 0.5, reverb: 0.6 } }),
    leg(54, { throat: 0.7, breath: 0.9, choir: 0.4 }, { tempo: 70, ctl: { reverb: 0.8 } }), leg(72, { choir: 1, breath: 0.7, harp: 0.4 }, { tempo: 54, ctl: { air: 0.5, reverb: 1 }, fx: { shimmer: 0.3 } })] }),
  s('Storm over the harbour', 'arrives, argues, leaves', { root: 43, scale: 'dorian', tempo: 60, path: [
    leg(0, { gulls: 0.7, halyard: 0.3, buoy: 0.5, surf: 0.4 }, { ctl: { air: 0.1, foley: 0.7, reverb: 0.6 } }), leg(16, { halyard: 0.8, howl: 0.5, buoy: 0.6, surf: 0.7 }, { ctl: { air: 0.8, foley: 0.8 } }), leg(32, { rain: 1, thunder: 1, howl: 0.9, surf: 1, foghorn: 0.6, halyard: 0.7 }, { ctl: { air: 1, pulse: 0.8, foley: 1 } }),
    leg(50, { rain: 0.5, surf: 0.7, foghorn: 0.7, drone: 0.3 }, { ctl: { air: 0.4, pulse: 0.6, reverb: 0.8 } }), leg(66, { droplets: 0.8, gulls: 0.5, buoy: 0.4, glasspad: 0.4 }, { ctl: { foley: 0.6, reverb: 0.8 } })] }),
  s('One note, slowly understood', 'a root, its harmonics, its room', { root: 41, scale: 'harmonic', chord: [0, 0, 7, 7], tempo: 60, path: [
    leg(0, { sub: 1 }, { ctl: { reverb: 0.3 } }), leg(14, { sub: 0.6, throat: 1 }, { ctl: { movement: 0.6, reverb: 0.5 } }), leg(32, { throat: 0.5, harp: 1, bowls: 0.5 }, { ctl: { air: 0.7, pulse: 0.8, reverb: 0.8 } }),
    leg(50, { harp: 0.6, glasspad: 0.7, organ: 0.6 }, { ctl: { air: 0.7, reverb: 1 }, fx: { shimmer: 0.7 } }), leg(68, { temple: 1, sub: 0.4 }, { ctl: { pulse: 1, reverb: 1 }, fx: { shimmer: 0.4 } })] }),
]);

// ------------------------------------------------------------------ every sound, alone
export const FAMILIES = {
  Metal: ['bowls', 'gongs', 'gamelan', 'temple', 'chimes', 'bells', 'buoy', 'musicbox', 'halyard'],
  'Wood, skin, string': ['strings', 'kalimba', 'bamboo', 'udu', 'marimba', 'hurdy', 'roarer', 'horn', 'poly'],
  'Voice and air': ['throat', 'choir', 'organ', 'harp', 'breath', 'howl', 'breeze', 'leafwind', 'glasspad', 'drone', 'swells', 'tape', 'shepard', 'aurora'],
  Animals: ['birds', 'gulls', 'wolves', 'frogs', 'whales', 'bees', 'crickets', 'cicadas'],
  'Water, ice, fire': ['surf', 'river', 'droplets', 'rain', 'ice', 'mud', 'lava', 'thunder', 'waterphone', 'sub', 'dune', 'sand', 'glints'],
  Signals: ['sonar', 'morse', 'whistlers', 'bleeps', 'pulsar', 'dust', 'foghorn'],
  Machines: ['acid', 'dub', 'thud', 'steam', 'neon', 'rhythm', 'rumble', 'cars', 'highway', 'trains', 'crowd', 'towers', 'crackle', 'ringmod', 'glitch'],
};
const SOLO = { gamelan: 'pelog', strings: 'hirajoshi', throat: 'harmonic', harp: 'harmonic', choir: 'just', organ: 'just', kalimba: 'seven', bowls: 'just', hurdy: 'dorian', temple: 'just', horn: 'just' };
add('Every sound, alone', 'All the layers of the engine by themselves: the box of colours.', Object.entries(FAMILIES).flatMap(([family, names]) => names.map((k) => s(
  k === 'rhythm' ? 'one-shots' : k, family, { solo: k, family, root: 48, scale: SOLO[k] || 'penta', tempo: ['acid', 'thud', 'dub'].includes(k) ? 118 : 88, layers: { [k]: 1 },
    ctl: { foley: 0.9, rhythm: 0.7, sparkle: 0.7, pulse: 0.9, swells: 0.9, air: 0.6, movement: 0.6, grit: 0.7, richness: 0.8, brightness: 0.5, reverb: 0.5 } }))));

SERIES.forEach((x) => x.list.forEach((y, i) => { y.series = x.name; y.id = `${x.name}-${i}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'); }));
export const SCENES = SERIES.flatMap((x) => x.list);

// ------------------------------------------------------------------ a scene as engine messages
const CTL = { brightness: 0.4, reverb: 0.5, air: 0.3, detune: 0.25, movement: 0.35, richness: 0.6, pulse: 0.3, swells: 0.5, foley: 0.5, rhythm: 0.4, sparkle: 0.4, echo: 0.4, grit: 0.3 };
export const FX = ['underwater', 'radio', 'crush', 'drift', 'chop', 'echo', 'shimmer'];
export const ALL_LAYERS = [...new Set([...Object.values(FAMILIES).flat(), 'pump'])];

const note = (scale, i) => scale[i % 7] + 12 * Math.floor(i / 7);
// scales longer than an octave already (pentatonics written over two octaves) repeat higher up
const pitch = (sc, root, i) => root + (Math.max(...sc) >= 12 ? sc[i % 7] + 12 * Math.floor(i / 7) : note(sc, i));

// the settings of a scene (at a time, for a journey): plain numbers, easy to blend
export function settings(sc, t = 0) {
  const scale = Array.isArray(sc.scale) ? sc.scale : SCALES[sc.scale];
  let { layers, ctl, fx, tempo } = sc;
  if (sc.path) {
    const p = sc.path, i = Math.max(0, p.findLastIndex((x) => x.sec <= t)), a = p[i], b = p[Math.min(i + 1, p.length - 1)];
    // hold each stop for a while, then move over to the next
    const k = b.sec > a.sec ? Math.min(1, Math.max(0, ((t - a.sec) / (b.sec - a.sec) - 0.35) / 0.65)) : 0, u = k * k * (3 - 2 * k);
    const mix = (x = {}, y = {}, d = {}) => Object.fromEntries([...new Set([...Object.keys(x), ...Object.keys(y)])].map((n) => [n, (x[n] ?? d[n] ?? 0) * (1 - u) + (y[n] ?? d[n] ?? 0) * u]));
    layers = mix(a.layers, b.layers); ctl = mix(a.ctl, b.ctl, CTL); fx = mix(a.fx, b.fx);
    tempo = (a.tempo ?? sc.tempo) * (1 - u) + (b.tempo ?? sc.tempo) * u;
  }
  const out = { 'drone/tempo': tempo };
  for (const k of ALL_LAYERS) out[`layer/${k}`] = layers[k] ?? 0;
  for (const k of Object.keys(CTL)) out[`drone/${k}`] = ctl[k] ?? CTL[k];
  for (const k of FX) out[`fx/${k}`] = fx[k] ?? 0;
  // the places some sounds read their density from
  const L = (k) => layers[k] ?? 0;
  Object.assign(out, { 'map/cloudy': Math.max(L('thunder'), L('rain') * 0.6), 'map/elevation': L('horn') * 0.8, 'map/rivers': L('river') * 0.9, 'map/points': L('crowd'), 'map/height': L('towers') * 0.8, 'map/change': L('glitch'), 'map/rail': L('trains') });
  out['axis/urban'] = Math.min(1, L('rumble') + L('dub') + L('thud'));
  out['axis/cold'] = Math.min(1, L('glints') + L('ice') + L('aurora'));
  return { values: out, chord: sc.chord.map((i) => pitch(scale, sc.root - (Math.max(...scale) >= 12 ? 0 : 0), i)), scale: scale.map((x) => sc.root + x), seconds: sc.path ? sc.path.at(-1).sec + 18 : 0 };
}

export function messages(st) {
  return [...Object.entries(st.values).map(([k, v]) => [`/${k}`, 'f', v]), ['/drone/notes', 'ffff', ...st.chord], ['/drone/scale', 'fffffff', ...st.scale],
    ['/rhythm/source', 'i', st.values['layer/rhythm'] > 0.01 ? 1 : 0], ['/notes/on', 'i', 1]];
}

// the small generative part some scenes have: notes for one 16th step
export function sceneNotes(sc, step, rnd = Math.random) {
  const scale = Array.isArray(sc.scale) ? sc.scale : SCALES[sc.scale], out = [], ms = 15000 / sc.tempo;
  const p = (i, oct) => sc.root + 12 * oct + note(scale, i);
  if (sc.notes.includes('melody') && step % 4 === 0 && rnd() < 0.42) out.push(['/note/melody', 'fff', p(Math.floor(rnd() * 8), 1), 70 + rnd() * 30, ms * (4 + Math.floor(rnd() * 3) * 4)]);
  if (sc.notes.includes('arp') && step % 2 === 0 && rnd() < 0.3) out.push(['/note/arp', 'fff', p(Math.floor(rnd() * 7), 2), 60 + rnd() * 40, ms * 2]);
  if (sc.notes.includes('bass') && step % 16 === 0) out.push(['/note/bass', 'fff', p(0, -1), 90, ms * 12]);
  if (sc.notes.includes('hits') && rnd() < 0.3) out.push(['/note/perc', 'sf', ['knock', 'tick', 'rustle', 'tink', 'clack'][Math.floor(rnd() * 5)], 0.4 + rnd() * 0.5]);
  return out;
}
