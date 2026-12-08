// What comes next? Your notes (or, without any, the map's own) are a melody; a small model continues it in the map's key
// (melody-worker.js). One 16th for the model is SLOW 16ths on the map, so the answer stays as calm as the rest.

const SLOW = 4, MORE = 24, MOST = 6, NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
let worker = null, count = 0;

function ask(job) {
  worker ||= new Worker(new URL('./melody-worker.js', import.meta.url));
  const w = worker, id = ++count;
  return new Promise((resolve, reject) => {
    const end = (f, v) => { clearTimeout(timer); w.removeEventListener('message', got); w.removeEventListener('error', bad); f(v); };
    const got = ({ data }) => { if (data.id === id) { if (data.error) end(reject, new Error(data.error)); else end(resolve, data.notes); } };
    const bad = (err) => { w.terminate(); worker = null; end(reject, new Error(err.message || 'the model did not start')); };
    const timer = setTimeout(() => bad({ message: 'the model did not answer, try again' }), 60000);
    w.addEventListener('message', got);
    w.addEventListener('error', bad);
    w.postMessage({ id, ...job });
  });
}

// plan: from makeNotes. -> [{ t, p, dur }], or [] if it has nothing to say
export async function continueNotes(plan, sc) {
  const T = plan.T, rows = Array.from({ length: plan.P }, (_, p) => plan.pitch(p)), things = plan.notes.filter((n) => n.src), own = things.filter((n) => n.src.edit);
  const line = own.length ? own : things.length ? things : plan.notes;
  // after your last note, or where it is quietest
  const end = own.length ? Math.ceil(Math.max(...own.map((n) => n.t + n.dur)) / SLOW) * SLOW : T, room = Math.min(T, MORE * SLOW);
  let start = end;
  if (end > T - 48) {
    const crowd = (a) => plan.notes.reduce((s, n) => s + (n.t >= a && n.t < a + room ? (n.src ? 3 : 1) : 0), 0);
    start = 0;
    for (let a = 0; a <= T - room; a += 16) if (crowd(a) < crowd(start)) start = a;
  }
  // the notes before it (around the loop), one at a time
  const before = line.map((n) => ({ n, ago: ((start - n.t - 1 + 2 * T) % T) + 1 })).sort((a, b) => b.ago - a.ago).slice(-6);
  const near = before.filter((b) => b.ago <= 32 * SLOW), seeds = near.length ? near : before.slice(-1).map((b) => ({ ...b, ago: 4 * SLOW }));
  const steps = Math.max(4, Math.ceil((seeds[0]?.ago || 0) / SLOW)), fold = (n) => { while (n > 83) n -= 12; while (n < 48) n += 12; return n; };
  const notes = [];
  for (const { n, ago } of seeds) {
    const from = Math.max(0, steps - Math.ceil(ago / SLOW)), last = notes.at(-1);
    if (last?.from === from) continue;
    if (last) last.to = Math.min(last.to, from);
    notes.push({ pitch: fold(rows[n.p]), from, to: Math.min(steps, from + Math.max(1, Math.round(n.dur / SLOW))) });
  }
  if (!notes.length) notes.push({ pitch: fold(rows[5]), from: 0, to: 2 });
  const third = new Set(rows.map((r) => (r - sc.root + 120) % 12)), job = { notes, steps, chord: NAMES[sc.root % 12] + (third.has(3) ? 'm' : ''), more: MORE };
  let spare = [];
  for (let i = 0; i < 6; i++) {                      // it sometimes stays silent, or on one note: ask again, a little bolder
    const out = (await ask({ ...job, heat: 1 + i * 0.12 })).map((n) => ({
      t: start + n.from * SLOW, dur: Math.max(6, Math.min(16, (n.to - n.from) * SLOW)),
      p: rows.reduce((best, r, p) => (Math.abs(r - n.pitch) < Math.abs(rows[best] - n.pitch) ? p : best), 0),
    })).filter((n) => n.t < T - 8);
    // room for each on the map: two that would sit on each other are one
    const apart = out.filter((n, k) => !out.slice(0, k).some((o) => Math.abs(o.t - n.t) < 14 && Math.abs(o.p - n.p) < 2));
    const answer = apart.slice(0, MOST), same = Math.max(0, ...answer.map((n) => answer.filter((o) => o.p === n.p).length));
    if (answer.length > 2 && same <= answer.length / 2) return answer;
    if (answer.length > spare.length) spare = answer;
  }
  return spare;
}
