// Standard MIDI File read/write. Notes: { beat (quarter notes), dur, pitch, vel, channel (1-16) }.
// Reads format 0 and 1 (running status, meta and sysex events skipped); writes format 1 with one
// track per channel. Tempo is read from the first tempo event (default 120).

export function parseMidi(buf) {
  const d = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer);
  let p = 0;
  const str = n => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(d.getUint8(p + i)); p += n; return s; };
  const u32 = () => { const v = d.getUint32(p); p += 4; return v; };
  const u16 = () => { const v = d.getUint16(p); p += 2; return v; };
  const vlq = () => { let v = 0, b; do { b = d.getUint8(p++); v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
  if (str(4) !== 'MThd') throw new Error('not a MIDI file');
  const hlen = u32(), format = u16(), ntracks = u16(), division = u16();
  p += hlen - 6;
  if (division & 0x8000) throw new Error('SMPTE-timed MIDI files are not supported');
  const ppq = division, notes = [];
  let bpm = null;
  for (let t = 0; t < ntracks && p < d.byteLength; t++) {
    if (str(4) !== 'MTrk') throw new Error('broken MIDI track');
    const end = u32() + p;
    let tick = 0, status = 0;
    const open = new Map();   // "ch:pitch" -> [start tick, vel]
    while (p < end) {
      tick += vlq();
      let b = d.getUint8(p);
      if (b & 0x80) { status = b; p++; } else b = status;   // running status
      const type = status & 0xf0, ch = (status & 0x0f) + 1;
      if (status === 0xff) {                                  // meta
        const mt = d.getUint8(p++), len = vlq();
        if (mt === 0x51 && bpm === null) bpm = 60e6 / ((d.getUint8(p) << 16) | (d.getUint8(p + 1) << 8) | d.getUint8(p + 2));
        p += len;
      } else if (status === 0xf0 || status === 0xf7) {
        p += vlq();
      } else if (type === 0x90 || type === 0x80) {
        const pitch = d.getUint8(p++), vel = d.getUint8(p++), k = `${ch}:${pitch}`;
        if (type === 0x90 && vel > 0) { if (!open.has(k)) open.set(k, [tick, vel]); }
        else if (open.has(k)) {
          const [t0, v] = open.get(k); open.delete(k);
          notes.push({ beat: t0 / ppq, dur: Math.max(1 / 16, (tick - t0) / ppq), pitch, vel: v, channel: ch });
        }
      } else if (type === 0xc0 || type === 0xd0) p += 1;
      else p += 2;                                            // other channel messages
    }
    p = end;
  }
  notes.sort((a, b) => a.beat - b.beat || a.pitch - b.pitch);
  return { notes, bpm: bpm ? Math.round(bpm) : 120, format };
}

export function writeMidi(notes, { bpm = 120, ppq = 480 } = {}) {
  const bytes = [];
  const push = (...b) => bytes.push(...b);
  const u32 = v => push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const vlq = v => { const s = [v & 0x7f]; while ((v >>= 7)) s.unshift((v & 0x7f) | 0x80); return s; };
  const channels = [...new Set(notes.map(n => n.channel))].sort((a, b) => a - b);
  push(...'MThd'.split('').map(c => c.charCodeAt(0))); u32(6);
  push(0, 1, 0, channels.length + 1, (ppq >> 8) & 255, ppq & 255);
  const track = events => {
    const body = [];
    let last = 0;
    for (const [tick, ...data] of events.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
      body.push(...vlq(tick - last), ...data); last = tick;
    }
    body.push(0, 0xff, 0x2f, 0);
    push(...'MTrk'.split('').map(c => c.charCodeAt(0))); u32(body.length); push(...body);
  };
  const tempo = Math.round(60e6 / bpm);
  track([[0, 0xff, 0x51, 3, (tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255]]);
  for (const ch of channels) {
    const ev = [];
    for (const n of notes.filter(x => x.channel === ch)) {
      const t0 = Math.round(n.beat * ppq), t1 = Math.round((n.beat + n.dur) * ppq);
      ev.push([t1, 0x80 | (ch - 1), n.pitch, 0]);            // offs sort before ons at equal ticks
      ev.push([t0, 0x90 | (ch - 1), n.pitch, Math.max(1, Math.min(127, Math.round(n.vel ?? 96)))]);
    }
    track(ev);
  }
  return new Uint8Array(bytes);
}
