// What could really be heard from here.
//   near  animals, small water, people, street sounds: from about zoom 11 (a town fills the view), gone by 8.5
//   mid   wind, surf, rivers, forests, traffic, weather, whales: from about zoom 8 (a region), gone by 5
// Everything else (drones, voices, deep earth, signals) is heard from any height, even from space.

const NEAR = `birds crickets cicadas frogs wolves gulls bees droplets cars crowd halyard buoy mud crackle bamboo chimes udu kalimba steam neon
  works trains musicbox thud rumble`.split(/\s+/);
const MID = `howl surf river leafwind breeze breath sand highway rain thunder whales foghorn marimba horn bells rhythm pump ice dune towers
  strings gamelan temple hurdy poly dub roarer glitch`.split(/\s+/);
const ramp = (x, a, b) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

export function distanceGains(zoom) {
  const near = ramp(zoom, 8.5, 11), mid = ramp(zoom, 5, 8);
  return (k) => (NEAR.includes(k) ? near : MID.includes(k) ? mid : 1);
}
// how far out we are: 0 over a region, 1 from space
export const fromSpace = (zoom) => 1 - ramp(zoom, 3, 6);

// The land-cover maps call dry scrub "grass", deserts like the Outback included. Where the imagery is red or
// brown and not green, that grass (and shrub) counts as bare ground, so it sounds like a desert.
export function dryLand(d) {
  const dry = Math.max(0, Math.min(1, (d.warmth - 0.72) * 4)) * Math.max(0, Math.min(1, (0.68 - d.greenness) * 6));
  return dry > 0 ? { ...d, grass: d.grass * (1 - dry), bare: Math.min(1, d.bare + d.grass * dry) } : d;
}
