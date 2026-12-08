// Compile ../city-engine.pd with WebPd (see compile.mjs) into ../../audio/city-worklet.js: plain
// JavaScript that runs as an AudioWorklet in the page. The page needs nothing but that one file.
//
//   npm install        (once)
//   node build.mjs

import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compileEngine } from './compile.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const code = `// Made by pd/web/build.mjs from pd/city-engine.pd with WebPd (LGPL-3.0, github.com/sebpiq/WebPd). Don't edit.
${await compileEngine()}

// messages: [['layer', 'surf', 0.5], ...], the same words city.pd gets over OSC;
// or { at: seconds on the audio clock, messages }
registerProcessor('city', class extends AudioWorkletProcessor {
  constructor() {
    super()
    this.city = makeCity()
    this.city.start(sampleRate, 128)
    this.later = []
    this.port.onmessage = (e) => { if (e.data.messages) this.later.push(e.data); else for (const m of e.data) this.city.send(m) }
  }
  process(inputs, outputs) {
    while (this.later.length && this.later[0].at <= currentTime) for (const m of this.later.shift().messages) this.city.send(m)
    this.city.run(outputs[0])
    return true
  }
})
`;
await mkdir(here('../../audio'), { recursive: true });
await writeFile(here('../../audio/city-worklet.js'), code);
console.log(`audio/city-worklet.js: ${Math.round(code.length / 1024)} KB`);
