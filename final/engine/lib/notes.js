// The notes that appear on the map

import { SCALES } from "./music.js";

// channel: MIDI out;  colour: the light on the map, and the roll
export const STREAMS = {
    water: {ch: 1, color: "#a8d4e0", label: "lakes and sea"},
    trees: {ch: 2, color: "#b4d3a6", label: "forest"},
    fields: {ch: 3, color: "#ecd79a", label: "fields"},
    town: {ch: 4, color: "#efb89b", label: "towns and buildings"},
    bare: {ch: 5, color: "#e0c8ac", label: "bare ground"},
    snow: {ch: 6, color: "#8fb8d8", label: "snow and ice"},
    road: {ch: 7, color: "#ffd9a0", label: "roads"},
    flow: {ch: 8, color: "#9fdcf0", label: "rivers and coasts"},
    edge: {ch: 9, color: "#d9cdf0", label: "edges of snow, forest, desert"},
    circle: {ch: 12, color: "#f3e7a6", label: "circles"},
    place: {ch: 11, color: "#fff3d6", label: "runways, bridges, roofs"}
};

// notes of the scale from the bottom of the screen to the top
export const P = 15;

// finest step and longest hold (in 16th notes) for each kind of path
const GRID = {road: 2, flow: 4, edge: 4};
const HOLD = {road: 16, flow: 16, edge: 16};

// how many 16th notes a perfectly vertical line takes to climb from the bottom of the screen to the top
const CLIMB = 40;

// pick five notes of a scale, spaced out enough
function open_scale(scale) {
    let kept = [];

    // candidates in order: root, fifth, third major and minor (if the scale has them), then the rest of the scale
    let first_choices = [0, 7, 3, 4];
    let candidates = [
        ...first_choices.filter((n) => scale.includes(n)),
        ...scale.filter((n) => !first_choices.includes(n))
    ];

    for (let n of candidates) {

        // stop once we have 5 notes
        if (kept.length >= 5) {
            break;
        }

        // skip it if it's too close to one we kept already
        let too_close = false;
        for (let k of kept) {
            if (Math.abs(k - n) < 2 || Math.abs(k - n) > 10) {
                too_close = true;
            }
        }
        if (too_close) {
            continue;
        }

        kept.push(n);
    }

    return kept.sort((a, b) => a - b);
}

export function makeNotes({shapes, paths}, sc, sweep, focus = 8, T = 256) {
    let scale = open_scale(SCALES[sc.modeName] || SCALES.minor);

    // one array of notes per step
    let steps = [];
    for (let i = 0; i < T; i++) {
        steps.push([]);
    }
    let notes = [];

    // root note, kept in a comfortable register
    let root = sc.root;
    if (root > 6) {
        root = root - 12;
    }

    // a scale row -> a MIDI pitch
    function pitch(row, base) {
        let octave = Math.floor(row / scale.length);
        let note = base + root + scale[row % scale.length] + 12 * octave;
        while (note > 88) {
            note -= 12;
        }
        while (note < 40) {
            note += 12;
        }
        return note;
    }

    // a 0-1 height -> a row of the scale
    function row_of(height) {
        let row = Math.floor(height * P);
        return Math.max(0, Math.min(P - 1, row));
    }

    // a world point -> its 0-1 position in the view
    function in_view(point) {
        let wx = point[0];
        let wy = point[1];
        return {x: (wx - sweep.cx) / sweep.w + 0.5, y: (wy - sweep.cy) / sweep.h + 0.5};
    }

    // a point on screen -> time, height, and span (all 0-1)
    function place(point) {
        let t = point.x;
        if (point.left !== undefined) {
            t = point.left;
        }
        let span = point.right - point.left;
        if (!span) {
            span = 0;
        }
        return {t: t, v: 1 - point.y, span: span};
    }

    // add a note at its starting step
    function add(note) {
        steps[note.t].push(note);
        notes.push(note);
    }

    // find the next free 8th-note step, within one beat
    let busy_steps = new Set();
    function free_step(time) {
        let i = Math.floor(time * T / 2) * 2;
        for (let tried = 0; tried < 3; tried++) {
            if (i < T && !busy_steps.has(i)) {
                busy_steps.add(i);
                return i;
            }
            i += 2;
        }
        return -1;
    }

    // turn a road, river, coast or edge into a run of notes
    function phrase(line) {

        // every point of the path -> {t, v}
        function read(points) {
            let result = [];
            for (let point of points) {
                result.push(place(in_view(point)));
            }
            return result;
        }

        let points = line.path;
        let at = read(points);
        let first = at[0];
        let last_point = at[at.length - 1];

        // play forward in time; a river always keeps its own flow
        let time_change = last_point.t - first.t;
        let height_change = last_point.v - first.v;
        let nearly_vertical = Math.abs(time_change) < 0.06;

        let should_reverse;
        if (nearly_vertical) {
            should_reverse = line.kind !== "flow" && height_change < 0;
        } else {
            should_reverse = time_change < 0;
        }

        if (should_reverse) {
            points = points.slice().reverse();
            at = read(points);
        }

        // the time each point lands on, never faster than CLIMB allows
        let pace = Math.min(64, CLIMB * line.length / sweep.h) / (points.length - 1);
        let when = [at[0].t * T];
        for (let i = 1; i < at.length; i++) {
            when.push(Math.max(when[i - 1] + pace, at[i].t * T));
        }

        let grid = GRID[line.kind];
        let when_last = when[when.length - 1];

        // a phrase that would run past the end of the loop starts earlier instead
        let late = Math.max(0, when_last - (T - 2));
        let from = Math.max(0, Math.ceil((when[0] - late) / grid) * grid);
        let stop = Math.min(when_last - late, from + T - grid);

        let out = [];
        let segment = 0;
        let last = null;

        // finish the note that was playing
        function close(step, point_index) {
            if (!last) {
                return;
            }
            last.dur = step - last.start;
            let end = Math.max(last.k + 2, point_index + 1);
            last.seg = points.slice(last.k, end);
        }

        for (let step = from; step < stop; step += grid) {
            while (segment < when.length - 1 && when[segment] - late < step) {
                segment++;
            }
            let v = at[segment].v;

            // off screen: go silent
            if (v > 1 || v < 0) {
                close(step, segment);
                last = null;
                continue;
            }

            // keep the same row unless it clearly moved
            let row;
            if (last && Math.abs(v * P - last.p - 0.5) < 0.65) {
                row = last.p;
            } else {
                row = row_of(v);
            }

            // same row, not held long enough yet: nothing to do
            if (last && row === last.p && step - last.start < HOLD[line.kind]) {
                continue;
            }

            close(step, segment);
            let is_first = out.length === 0;

            let vel;
            if (is_first) {
                vel = 72;
            } else if (step % 16 === 0) {
                vel = 64;
            } else {
                vel = 54;
            }

            // only the phrase's first note is named, and only for a river/coast
            let name = "";
            if (is_first && line.kind === "flow") {
                name = line.name;
            }

            last = {
                stream: line.kind,
                line: line,
                start: step,
                t: ((step % T) + T) % T,
                p: row,
                k: segment,
                pitch: pitch(row, 48),
                vel: vel,
                dur: grid,
                name: name
            };
            out.push(last);
        }

        close(Math.ceil(stop / grid) * grid, points.length - 1);

        let result = [];
        for (let event of out) {
            if (event.dur > 0 && event.seg && event.seg.length > 1) {
                result.push(event);
            }
        }
        return result;
    }

    // shapes become single notes: one per lake, island, field, building...
    let shape_budget = focus < 6 ? 16 : 30;
    for (let shape of shapes) {
        if (shape_budget <= 0) {
            break;
        }

        let placed = place(shape);
        if (placed.v > 1) {
            continue;
        }
        let step = free_step(placed.t);
        if (step < 0) {
            continue;
        }
        shape_budget--;

        let row = row_of(placed.v);

        // a big shape plays low, a small one plays in the usual register
        let base = 48;
        if (shape.share > 0.03) {
            base = 36;
        }

        add({
            stream: shape.kind,
            t: step,
            p: row,
            pitch: pitch(row, base),
            vel: Math.round(56 + Math.min(40, shape.contrast * 0.7)),
            dur: Math.max(4, Math.min(32, Math.round(placed.span * T))),
            loops: shape.loops,
            name: shape.name || "",
            src: shape
        });
    }

    // paths become phrases: roads, rivers, coasts, edges of forest/snow/desert
    let playing = new Uint8Array(T);
    let phrase_count = 0;
    let phrase_limit = focus < 6 ? 4 : 9;

    for (let path of paths) {
        if (phrase_count >= phrase_limit) {
            break;
        }

        let events = phrase(path);
        if (!events.length) {
            continue;
        }

        // every step this phrase would occupy
        let occupied = [];
        for (let event of events) {
            for (let i = 0; i < event.dur; i++) {
                occupied.push((event.t + i) % T);
            }
        }

        // too many of those steps already crowded: skip this phrase
        let crowded = 0;
        for (let i of occupied) {
            if (playing[i] >= 3) {
                crowded++;
            }
        }
        if (crowded > occupied.length * 0.25) {
            continue;
        }

        for (let i of occupied) {
            playing[i]++;
        }
        for (let event of events) {
            add(event);
        }
        phrase_count++;
    }

    return {
        T: T,
        P: P,
        steps: steps,
        notes: notes,
        count: notes.length,
        phrases: phrase_count,
        pitch: (row) => pitch(row, 48)
    };
}
