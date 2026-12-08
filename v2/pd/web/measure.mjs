// Play each sound alone at full level, measure how loud it is, and set its gain so it reaches the
// target below (LUFS, the loudest moments). Writes ../gains.txt, which make_city.py reads.
//
//   node measure.mjs          report only
//   node measure.mjs --set    also write the gains (then run make_city.py and build.mjs)
//   node measure.mjs ice dub  only these

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cpus } from 'node:os';
import { engine, play, loudness } from './render.mjs';

const TARGET = {
  drone: -25, swells: -27, surf: -24, sub: -33, whales: -28, droplets: -31, river: -31, leafwind: -29, breeze: -29, birds: -30,
  marimba: -27, crickets: -38, cicadas: -38, breath: -32, howl: -27, sand: -35, dune: -30, bells: -27, glints: -34, aurora: -35,
  horn: -26, rumble: -32, cars: -27, highway: -30, trains: -28, crowd: -31, towers: -32, rhythm: -25, crackle: -48, ringmod: -33,
  glitch: -31, rain: -29, thunder: -27, 
  strings: -27, bowls: -27, gongs: -26, gamelan: -27, temple: -26, kalimba: -27, chimes: -31, bamboo: -29, musicbox: -30, udu: -26, waterphone: -30,
  throat: -27, choir: -27, organ: -28, harp: -29, glasspad: -28, hurdy: -28, shepard: -29, sonar: -29, morse: -33, whistlers: -32, bleeps: -33,
  pulsar: -31, dust: -31, acid: -26, works: -30, dub: -25, thud: -27, poly: -27, steam: -31, neon: -34, tape: -27, ice: -28, mud: -29, lava: -28, frogs: -30,
  wolves: -28, gulls: -30, bees: -31, roarer: -28, halyard: -32, foghorn: -26, buoy: -29, melody: -30, bass: -33, arp: -29, hits: -32,
  water: -30, trees: -30, fields: -31, town: -31, bare: -33, snow: -33,
};
const NOTES = ['melody', 'bass', 'arp', 'hits', 'water', 'trees', 'fields', 'town', 'bare', 'snow'];
const HITS = ['knock', 'tick', 'rustle', 'tink', 'glass', 'clack', 'drop'];
const file = fileURLToPath(new URL('../gains.txt', import.meta.url));
const gains = Object.fromEntries((await readFile(file, 'utf8').catch(() => '')).split('\n').filter((l) => l && l[0] !== '#').map((l) => l.split(/\s+/)).map(([k, v]) => [k, +v]));
const layers = Object.keys(TARGET).filter((k) => !NOTES.includes(k));

async function measure(name) {
  const city = await engine();
  const set = [...layers, 'pump'].map((k) => ['layer', k, k === name ? 1 : 0]);
  for (const k of ['brightness', 'reverb', 'air', 'detune', 'movement', 'richness', 'pulse', 'swells', 'foley', 'rhythm', 'sparkle', 'echo', 'grit']) set.push(['drone', k, 0.6]);
  for (const k of ['cloudy', 'elevation', 'rivers', 'points', 'height', 'change', 'rail']) set.push(['map', k, 0.7]);
  set.push(['axis', 'urban', 0.3], ['axis', 'cold', 0.3], ['drone', 'tempo', 90], ['mix', 'master', 0.7], ['rhythm', 'source', name === 'rhythm' ? 1 : 0]);
  const events = set.map((w) => [0.01, w]);
  if (NOTES.includes(name)) {
    for (let i = 0; i < 60; i++) {
      events.push([3 + i * 0.5, name === 'hits' ? ['note', 'perc', HITS[i % 7], 0.7] : ['note', name, ({ melody: 72, bass: 43, arp: 76 }[name] ?? 64) + [0, 4, 7, 12][i % 4], 90, 450]]);
    }
  }
  const [L, R] = play(city, 60, events);
  return loudness([L.subarray(144000), R.subarray(144000)]);      // after the opening coast has faded
}

if (process.argv[2] === '--one') {
  console.log(JSON.stringify(await measure(process.argv[3])));
  process.exit();
}
const only = process.argv.slice(2).filter((a) => a[0] !== '-'), queue = only.length ? only : Object.keys(TARGET);
await Promise.all(Array.from({ length: Math.max(1, cpus().length - 2) }, async () => {
  for (let name; (name = queue.shift());) {
    const m = JSON.parse((await promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), '--one', name])).stdout);
    const g = gains[name] ?? 0.2, next = m.loud > -90 ? g * 10 ** ((TARGET[name] - m.loud) / 20) : g;
    console.log(`${name.padEnd(10)} target ${TARGET[name]}  loud ${m.loud.toFixed(1).padStart(6)}  middle ${m.middle.toFixed(1).padStart(6)}  peak ${m.peak.toFixed(2)}${m.bad ? `  BAD ${m.bad}` : ''}  gain ${g.toPrecision(3)} -> ${next.toPrecision(3)}`);
    gains[name] = next;
  }
}));
if (process.argv.includes('--set')) {
  await writeFile(file, '# loudness of each sound, set by web/measure.mjs\n' + Object.entries(gains).map(([k, v]) => `${k} ${v.toPrecision(4)}`).join('\n') + '\n');
  console.log('gains.txt written');
}
