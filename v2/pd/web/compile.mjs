// city-engine.pd -> fast JavaScript, with WebPd plus two steps of our own:
//
// 1. Some signal objects get our own code (JavaScript only):
//      vcf~             WebPd's is a copy of bp~, so its low-pass outlet isn't one; this is Pd's algorithm
//      osc~, phasor~    the phase wraps (WebPd lets it grow forever); osc~ reads a cosine table
//      line~, vline~    counted ramps that can pause; envelopes start on the exact sample
//      delwrite~ ...    delread4~ reads between samples (WebPd rounds), so strings are in tune
//      throw~ catch~ s~ r~   each bus is one block of samples
// 2. WebPd writes one loop for the whole patch, too long for the browser to optimise. Here it is cut
//    into one loop per section (subpatch) of the patch, and a section that is silent is skipped.

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { performBuildStep } from './node_modules/webpd/dist/src/build/build.js';
import { NODE_BUILDERS, NODE_IMPLEMENTATIONS } from './node_modules/webpd/dist/src/nodes/index.js';
import { ast, Class, Var, AnonFunc, Sequence } from './node_modules/webpd/dist/node_modules/@webpd/compiler/dist/src/ast/declare.js';

const bus = (name) => `B$${name.replace(/\W/g, '_')}[IT_FRAME]`;
const none = () => Sequence([]);

function objects() {
  const builders = { ...NODE_BUILDERS, 'vcf~': { ...NODE_BUILDERS['vcf~'], translateArgs: ({ args }) => ({ frequency: 0, Q: args[0] || 1 }) } };
  const impl = { ...NODE_IMPLEMENTATIONS };
  const unit = (make) => ({ ns, node: { args } }) => Class(ns.State, [Var('any', 'u', make(args))]);

  impl['vcf~'] = {
    flags: { alphaName: 'vcf_t' },
    state: unit((a) => `new Vcf(${a.Q})`),
    dsp: ({ ins, outs, state }) => ast`
      ${state}.u.run(${ins.$0}, ${ins.$1})
      ${outs.$0} = ${state}.u.re
      ${outs.$1} = ${state}.u.im
    `,
    messageReceivers: () => ({}),
    core: none,
  };
  for (const [type, cls] of [['osc~', 'Osc'], ['phasor~', 'Phasor']]) {
    impl[type] = {
      flags: { alphaName: `${cls.toLowerCase()}_t` },
      state: unit(() => `new ${cls}()`),
      dsp: ({ ins, outs, state }) => ast`${outs.$0} = ${state}.u.run(${ins.$0})`,
      messageReceivers: () => ({}),
      core: none,
    };
  }
  for (const [type, cls, run] of [['line~', 'Line', 'run()'], ['vline~', 'VLine', 'run(FRAME)']]) {
    impl[type] = {
      flags: { alphaName: `${cls.toLowerCase()}_t` },
      state: unit(() => `new ${cls}()`),
      dsp: ({ outs, state }) => ast`${outs.$0} = ${state}.u.${run}`,
      messageReceivers: ({ state }, { msg }) => ({ 0: AnonFunc([Var(msg.Message, 'm')], 'void')`${state}.u.go(m)
        return` }),
      core: none,
    };
  }
  const plain = { state: ({ ns }) => Class(ns.State, [Var('Float', 'x', 0)]), messageReceivers: () => ({}), core: none };
  impl['throw~'] = { ...plain, flags: { alphaName: 'throw_t' }, dsp: ({ ins, state, node: { args } }) => ast`/*${state}*/ ${bus(args.busName)} += ${ins.$0}` };
  impl['send~'] = { ...plain, flags: { alphaName: 'send_t' }, dsp: ({ ins, state, node: { args } }) => ast`/*${state}*/ ${bus(args.busName)} = ${ins.$0}` };
  impl['catch~'] = { ...plain, flags: { alphaName: 'catch_t' }, dsp: ({ outs, node: { args } }) => ast`
    ${outs.$0} = ${bus(args.busName)}; ${bus(args.busName)} = 0` };
  impl['receive~'] = { ...plain, flags: { alphaName: 'receive_t', isDspInline: true }, dsp: ({ node: { args } }) => ast`${bus(args.busName)}` };
  const line = (name) => `D$${name.replace(/\W/g, '_')}`;
  impl['delwrite~'] = { ...plain, flags: { alphaName: 'delwrite_t' }, dsp: ({ ins, state, node: { args } }) => ast`/*${state}*/ ${line(args.delayName)}.write(FRAME, ${ins.$0})` };
  impl['delread~'] = { ...plain, flags: { alphaName: 'delread_t' }, dsp: ({ ins, outs, node: { args } }) => ast`${outs.$0} = ${line(args.delayName)}.read(FRAME, ${ins.$0})` };
  impl['delread4~'] = { ...plain, flags: { alphaName: 'delread4_t' }, dsp: ({ ins, outs, node: { args } }) => ast`${outs.$0} = ${line(args.delayName)}.between(FRAME, ${ins.$0})` };
  return { builders, impl };
}

// the code those objects use
const UNITS = `
const COS = Float64Array.from({ length: 4098 }, (_, i) => Math.cos(i / 4096 * 2 * Math.PI))
class Osc {
constructor() { this.p = 0.0000001 }
run(f) {
const x = this.p * 4096, i = x | 0, y = COS[i]
let p = this.p + f / SAMPLE_RATE
if (p >= 1) p -= Math.floor(p); else if (p < 0) p -= Math.floor(p)
this.p = p
return y + (x - i) * (COS[i + 1] - y)
}
}
class Phasor {
constructor() { this.p = 0.0000001 }
run(f) {
const y = this.p
let p = y + f / SAMPLE_RATE
if (p >= 1 || p < 0) p -= Math.floor(p)
this.p = p
return y
}
}
class Vcf {
constructor(q) { this.q = q; this.re = 0.0000001; this.im = 0.0000001; this.f = -1.5; this.a = 0.5; this.b = 0.5; this.g = 0.5 }
run(x, f) {
if (f !== this.f) {
this.f = f
const cf = Math.min(3, Math.max(0, f * 2 * Math.PI / SAMPLE_RATE)), r = Math.max(0, 1 - cf / this.q)
const t = cf / (2 * Math.PI) * 4096, i = t | 0, s = t + 3072, j = (s | 0) & 4095, u = s - (s | 0)
this.a = r * (COS[i] + (t - i) * (COS[i + 1] - COS[i]))
this.b = r * (COS[j] + u * (COS[j + 1] - COS[j]))
this.g = (2 - 2 / (this.q + 2)) * (1 - r)
}
const re = this.re
this.re = this.g * x + this.a * re - this.b * this.im + 1e-18
this.im = this.b * re + this.a * this.im
}
}
class Delay {
constructor(ms) { let n = 256; while (n < ms * 97) n *= 2; this.b = new Float64Array(n); this.m = n - 1 }
write(f, x) { this.b[f & this.m] = x }
read(f, ms) { return this.b[(f - Math.max(1, Math.round(ms * SAMPLE_RATE / 1000))) & this.m] }
between(f, ms) {
const d = Math.max(1, ms * SAMPLE_RATE / 1000), i = Math.floor(d), a = this.b[(f - i) & this.m]
return a + (d - i) * (this.b[(f - i - 1) & this.m] - a)
}
}
class Line {
constructor() { this.v = 0.0000001; this.to = 0.0000001; this.n = 0; this.d = 0.0000001; this.v = 0; this.to = 0 }
go(m) {
if (typeof m[0] !== 'number') return
this.to = m[0]
this.n = Math.round((m[1] || 0) * SAMPLE_RATE / 1000)
if (this.n < 1) this.v = this.to; else this.d = (this.to - this.v) / this.n
}
run() {
if (this.n > 0) { this.v += this.d; if (--this.n === 0) this.v = this.to }
return this.v
}
}
class VLine {
constructor() { this.v = 0.5; this.to = 0.5; this.d = 0.5; this.v = 0; this.to = 0; this.d = 0; this.end = 0; this.next = Infinity; this.q = [] }
go(m) {
if (typeof m[0] !== 'number') return
const at = FRAME + Math.round((m[2] || 0) * SAMPLE_RATE / 1000), n = Math.round((m[1] || 0) * SAMPLE_RATE / 1000), q = this.q
while (q.length && (q[q.length - 1].at > at || (q[q.length - 1].at === at && q[q.length - 1].n >= n))) q.pop()
q.push({ at, v: m[0], n })
this.next = this.q[0].at
}
run(f) {
if (f >= this.next) this.step(f)
if (f < this.end) this.v += this.d; else this.v = this.to
return this.v
}
step(f) {
while (this.q.length && this.q[0].at <= f) {
const s = this.q.shift()
if (f >= this.end) this.v = this.to
this.to = s.v
this.end = s.at + s.n
if (this.end > f) this.d = (this.to - this.v) / (this.end - f); else this.v = this.to
}
this.next = this.q.length ? this.q[0].at : Infinity
}
}`;

// the whole loop -> one loop per section
function split(js, names, delays) {
  const lines = js.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//'));
  const depth = (l) => (l.match(/[{(\[]/g) || []).length - (l.match(/[})\]]/g) || []).length;
  const start = lines.findIndex((l) => l.startsWith('dspLoop:'));
  let end = start, d = 0;
  do d += depth(lines[end++]); while (d > 0);
  const body = lines.slice(start + 2, end - 2);              // inside the for loop
  const sections = new Map();
  for (let i = 0; i < body.length;) {
    let j = i, k = 0;
    do k += depth(body[j++]); while (k > 0 || (body[j] || '').startsWith('} else'));
    const stmt = body.slice(i, j).join('\n');
    i = j;
    if (/^(G_commons__emitFrame|FRAME\+\+)/.test(stmt)) continue;
    const id = stmt.match(/N_(?:m_)?n_(\d+)_/)?.[1];
    if (!id) throw new Error(`no section for: ${stmt}`);
    if (!sections.has(+id)) sections.set(+id, []);
    sections.get(+id).push(stmt);
  }
  const order = [...sections.keys()].sort((a, b) => a - b);
  const fns = order.map((id) => {
    let code = sections.get(id).join('\n').replace(/\/\*\w+\*\/ /g, '');
    // values computed in this loop are local; numbers set by messages are read once per block
    const made = new Set([...code.matchAll(/\b(N_\w+_outs_\d+)\b(?= = )/g)].map((m) => m[1]));
    const head = [];
    if (made.size) head.push(`let ${[...made].map((v) => `${v} = 0`).join(', ')}`);
    let n = 0;
    const held = new Map();
    const hold = (v) => { if (!held.has(v)) { held.set(v, `k${n++}`); head.push(`const ${held.get(v)} = ${v}`); } return held.get(v); };
    code = code.replace(/\bN_m_\w+_sig_state\.currentValue/g, hold);
    code = code.replace(/\bN_m_\w+_sig_outs_\d+\b/g, (v) => (made.has(v) ? v : hold(v)));
    return `function run_${names[id].replace(/\W/g, '_')}(FRAME0, OUTPUT) {\n${head.join('\n')}\nfor (let IT_FRAME = 0, FRAME = FRAME0; IT_FRAME < BLOCK_SIZE; IT_FRAME++, FRAME++) {\n${code}\n}\n}`;
  });
  const list = order.map((id) => names[id]);
  const loop = `dspLoop: (INPUT, OUTPUT, AWAKE) => {
const from = FRAME
for (let i = 0; i < BLOCK_SIZE; i++) { G_commons__emitFrame(FRAME); FRAME++ }
FRAME = from
${list.map((n) => `if (AWAKE('${n}')) run_${n.replace(/\W/g, '_')}(from, OUTPUT)`).join('\n')}
FRAME = from + BLOCK_SIZE
},`;
  let code = [UNITS.trim(), ...lines.slice(0, start), loop, ...lines.slice(end)].join('\n');
  const buses = [...new Set([...fns.join('\n').matchAll(/B\$\w+/g)].map((m) => m[0]))];
  code += `\n${buses.map((b) => `const ${b} = new Float64Array(2048)`).join('\n')}\n${delays.map(([n, ms]) => `const D$${n.replace(/\W/g, '_')} = new Delay(${ms})`).join('\n')}\n${fns.join('\n')}`;
  return { code, list };
}

export async function compileEngine(file = fileURLToPath(new URL('../city-engine.pd', import.meta.url))) {
  const { builders, impl } = objects();
  const settings = {
    audioSettings: { channelCount: { in: 0, out: 2 }, bitDepth: 64 }, renderAudioSettings: {}, nodeBuilders: builders, nodeImplementations: impl,
    io: { messageReceivers: {}, messageSenders: {} }, abstractionLoader: async (t) => { throw new Error(`unknown object ${t}`); },
  };
  const art = { pd: await readFile(file, 'utf8') };
  for (const step of ['pdJson', 'dspGraph', 'javascript']) {
    const r = await performBuildStep(art, step, settings);
    if (r.status !== 0) throw new Error(`${step}: ${r.errors.join('\n')}`);
    if (r.warnings.length) console.warn(r.warnings.join('\n'));
  }
  const names = {};                                          // subpatch number -> its name
  for (const p of Object.values(art.pdJson.patches)) for (const n of Object.values(p.nodes)) if (n.patchId) names[n.patchId] = String(n.args[0]);
  const delays = [...art.pd.matchAll(/ delwrite~ (\S+) (\S+);/g)].map((m) => [m[1], m[2]]);
  // an odd message is ignored (WebPd stops the audio with an error)
  const safe = art.javascript.replace(/throw new Error\('Node [^\n]*unsupported message[^\n]*/g, 'return');
  const { code, list } = split(safe, names, delays);

  // a function that makes an engine: { start(rate, block), run(outputs), send(words) }
  // A layer's section sleeps once its level has been (nearly) zero for 0.4 s; a note's, 9 s after its last note.
  return `function makeCity() {
const level = {}, quiet = {}, NOTES = { melody: 1, bass: 1, arp: 1, hits: 1, water: 1, water2: 1, trees: 1, trees2: 1, fields: 1, fields2: 1, town: 1, town2: 1, bare: 1, bare2: 1, snow: 1, snow2: 1 }, OWNER = { shots: 'rhythm' }, ALWAYS = { drone: 1 }
let clock = 0
const awake = (name) => {
if (name in NOTES) return clock < (quiet[name] || 0)
const k = OWNER[name] || name
return !(k in level) || ALWAYS[name] === 1 || level[k] > 0.003 || clock < quiet[k]
}
${code}
const LAYERS = ${JSON.stringify(list)}
for (const n of LAYERS) if (HAS_LAYER.has(n)) { level[OWNER[n] || n] = 0; quiet[OWNER[n] || n] = 0 }
const watch = (words) => {
if (words[0] === 'layer') { if (words[2] > 0.003 || level[words[1]] > 0.003) quiet[words[1]] = clock + 0.4; level[words[1]] = words[2] }
else if (words[0] === 'note') quiet[words[1] === 'perc' ? 'hits' : words[1]] = clock + 9
}
// start runs one block, so the patch's opening values are set before the first message comes
return {
start: (rate, block) => { G_msgBuses_subscribe('city-in', watch); exports.initialize(rate, block); exports.dspLoop([], [new Float32Array(block), new Float32Array(block)], awake) },
run: (outputs) => { exports.dspLoop([], outputs, awake); clock += BLOCK_SIZE / SAMPLE_RATE },
send: (words) => G_msgBuses_publish('city-in', words),
}
}`.replace('HAS_LAYER.has(n)', `${JSON.stringify(layersOf(art.pd))}.includes(OWNER[n] || n)`);
}

// the layer names the patch listens to
const layersOf = (pd) => [...new Set([...pd.matchAll(/ s layer-(\w+);/g)].map((m) => m[1]))];
