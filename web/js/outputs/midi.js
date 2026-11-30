// Web MIDI out (Chrome). On a Mac, enable the IAC Driver in Audio MIDI Setup and pick it here;
// in Ableton set a MIDI track's "MIDI From" to the IAC bus and the channel for that class.
// Output contract: { enabled, play(note, {perfTime, durSec}), allOff() }

export class MidiOutput {
  constructor() { this.enabled = false; this.access = null; this.port = null; }

  async init() {
    if (!navigator.requestMIDIAccess) throw new Error('Web MIDI is not available in this browser (use Chrome)');
    if (!this.access) this.access = await navigator.requestMIDIAccess();
    return this.ports();
  }

  ports() { return this.access ? [...this.access.outputs.values()].map(o => ({ id: o.id, name: o.name })) : []; }
  select(id) { this.port = (this.access && this.access.outputs.get(id)) || null; }

  play(n, { perfTime, durSec }) {
    if (!this.port) return;
    const ch = (n.channel - 1) & 15;
    this.port.send([0x90 | ch, n.pitch, n.vel], perfTime);
    this.port.send([0x80 | ch, n.pitch, 0], perfTime + Math.max(10, durSec * 1000 - 2));
  }

  allOff() {
    if (!this.port) return;
    for (let c = 0; c < 16; c++) this.port.send([0xB0 | c, 123, 0]);   // all notes off
  }
}
