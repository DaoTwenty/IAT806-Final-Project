// Fewer sounds at a time, so a place is clear instead of crowded.
// Every layer has a role; only the strongest few of each role play, and they fade in and out.
//   tone   long pitched sounds: drones, voices, pipes     (one, or two when many may play)
//   bed    long sounds without a pitch: wind, water, traffic, insects
//   pulse  anything with its own rhythm                   (one, or two when many may play)
//   event  now and then: animals, bells, signals, clicks  (the rest)

const PULSE = 'marimba trains gamelan udu kalimba musicbox strings bleeps works dub thud poly steam pulsar'.split(' ');
const TONE = 'drone swells sub dune aurora towers throat choir organ harp glasspad hurdy shepard neon tape ringmod'.split(' ');
const BED = 'surf river leafwind breeze breath howl sand rumble highway crowd rain crickets cicadas lava roarer bees'.split(' ');
const FREE = ['pump', 'rhythm'];        // not sounds of their own here: the drone's ducking, the random pattern
const FIRST_SET = new Set(`drone swells surf sub whales droplets river leafwind breeze birds marimba crickets cicadas breath howl sand dune bells
  glints aurora horn rumble cars highway trains crowd towers crackle ringmod glitch rain thunder`.split(/\s+/));
const TEXTURE = ['crackle', 'ringmod', 'glitch'];     // only when nothing better is around
const role = (k) => (PULSE.includes(k) ? 'pulse' : TONE.includes(k) ? 'tone' : BED.includes(k) ? 'bed' : 'event');

export const ALL = 20;                  // this many or more: no limit
const FADE_MS = 1200;

// layers: levels before the limit; prev: the gains from last time -> the gains now (0-1 per layer)
export function focusGains(layers, prev, n = 8, dt = 1e9) {
  const pulse = Math.max(1, Math.round(n / 6)), event = Math.max(1, Math.round(n / 3));
  const tone = pulse, room = { pulse, tone, event, bed: Math.max(1, n - pulse - tone - event) }, chosen = new Set(FREE);
  // the palette's instruments go first, and what already plays stays unless something is clearly stronger
  const rank = (k) => layers[k] * (TEXTURE.includes(k) ? 0.3 : FIRST_SET.has(k) ? 1 : 1.3) * (prev?.[k] > 0.5 ? 1.25 : 1);
  for (const k of Object.keys(layers).sort((a, b) => rank(b) - rank(a))) {
    if (n >= ALL) chosen.add(k);
    else if (!chosen.has(k) && layers[k] > 0.03 && room[role(k)]-- > 0) chosen.add(k);
  }
  const f = 1 - Math.exp(-dt / FADE_MS), out = {};
  for (const k in layers) {
    const goal = chosen.has(k) ? 1 : 0, was = prev ? prev[k] : goal;
    out[k] = Math.abs(goal - was) < 0.005 ? goal : was + (goal - was) * f;
  }
  return out;
}

// Air: room between the long sounds. Tones and beds get quieter, and everything but the events comes and goes in its own
// time (every 26 to 50 s, resting for about a third of it), so they rarely all sound together.
const HEAVY = 'swells sub shepard tape rumble highway howl roarer ringmod horn foghorn'.split(' ');    // these fill the room most
const seed = (k) => [...k].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) / 997;
const NOISE = [...BED, 'cars', 'steam'];      // hiss and wash: kept far back, and they come in waves
export function airGain(k, air, seconds) {
  const long = TONE.includes(k) ? 0.6 : BED.includes(k) ? 0.4 : 0, noise = NOISE.includes(k), level = (noise ? 0.18 : 1) * (1 - long * air) * (HEAVY.includes(k) ? 1 - 0.5 * air : 1);
  if (FREE.includes(k) || (!noise && role(k) === 'event')) return level;      // events already leave gaps
  const s = seed(k), x = 0.5 + 0.5 * Math.sin(2 * Math.PI * (seconds / (26 + 24 * s) + s * 7)), u = Math.max(0, Math.min(1, (x - (noise ? 0.45 : 0.15)) / 0.45));
  return level * (1 - (noise ? Math.min(1, 1.5 * air) : 0.6 * air) * (1 - u * u * (3 - 2 * u)));
}
