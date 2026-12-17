// main app entrypoint

// engine for map tiles and sound
let engine;

// map view and moving
let view;

// the playhead to plays notes while sweeping map
let playhead;

// object to make playing notes glow
let glow;

// the map/musical notes
let notes = [];

// playhead loop length
let loop_time = 60;

// if map changed since last read
let map_changed = true;

// reading is analyzing the map to extract notes
let is_reading = false;

// last time map moved
let last_time_map_moved = 0;

// minimum wait time between reads
const MIN_READ_REST = 500;

const DEBUG = false;

// the hud
let hud;

// pulsing circles where a new note is coming
let pulses;

// where the mouse was pressed
let press_x = 0;
let press_y = 0;
// how far the mouse may move and still count as a click
const CLICK_SLOP = 5;
// snapping grid of the engine: 128 steps across, 15 rows high
const GRID_STEPS = 128;
const ROWS = 15;

// how close mouse to note line for hover
const LINE_REACH = 8;

function setup() {
  createCanvas(windowWidth, windowHeight);
  engine = new Engine();
  // init on vancouver coordinates
  view = new MapView(PLACES[0].x, PLACES[0].y, PLACES[0].zoom, width, height);

  playhead = new Playhead();

  glow = new Glow();

  // start in explore mode (this also sets the cursor)
  hud = new Hud();
  hud.set_mode(MODES.explore);

  pulses = new Pulse();

  textFont("Helvetica");
}

function draw() {
    background(0);

    // retrieve the tiles from the engine, given the map view
    for (let tile of engine.tiles(view)) {
        drawingContext.drawImage(
            tile.img, 
            tile.sx,
            tile.sy,
            tile.sw,
            tile.sh,
            tile.x,
            tile.y,
            tile.w,
            tile.h
        )
    }

    // update the engine with the view changes, allows sound to follow
    engine.follow(view);

    // if map has changed, and we aren't already reading
    // we add a min 500 ms rest to not re-read at every minor map move
    if (map_changed && !is_reading && millis() - last_time_map_moved > MIN_READ_REST) {
        is_reading = true;
        map_changed = false;
        // async so we define the behaviour once the promise is fulfilled
        engine.read(view).then(
            (r) => {
                notes = r.notes;
                loop_time = r.loopSeconds;
                is_reading = false;
            }
        );
    }

    if (DEBUG) {
        // draw the outline of each note
        for (let n of notes) {
            push();
            stroke(n.color);
            strokeWeight(1.5);
            noFill();
            beginShape();
            // the outline is in world coordinates: convert each point to the screen
            for (let [wx, wy] of n.outline) {
                let [sx, sy] = view.to_screen(wx, wy);
                vertex(sx, sy);
            }
            // shapes are closed loops
            if (n.line) {
                endShape();
            } else {
                endShape(CLOSE);
            }
            pop();
        }
    }

    // draw the playhead
    let dt = deltaTime / 1000;
    // notes that get triggered at this timestep
    let triggered_notes = playhead.update(dt, notes, loop_time);
    for (let note of triggered_notes) {
        // play triggered note
        engine.play(note);
        // render glow for triggered note
        glow.add(note);
    }
    
    // render any glowing notes
    glow.show(view, loop_time);

    // delete mode: light up what a click would erase
    if (hud.mode === MODES.delete && !hud.busy) {
        let n = note_under(mouseX, mouseY);
        if (n) {
            glow.draw_note(view, n, 0.8);
        }
    }

    // render the pulses of notes that are coming
    pulses.show(view);

    // render playhead
    playhead.show();

    // the hud goes on top of everything
    hud.show();
}

function mouseDragged() {
    // we move the map coordinates based on dragging mouse
    view.drag(movedX, movedY);
    map_changed = true;
    last_time_map_moved = millis();
}

function mouseWheel(event) {
    // handle zooming in and out
    // We apply the zoom difference, we scale to a usable number
    // because zooming works with notches
    // provide mouse position so we zoom into that position
    view.apply_zoom( -event.delta / 500 , mouseX, mouseY);
    map_changed = true;
    last_time_map_moved = millis();

    // cancel default behaviour associated with scrolling in browser
    return false;
}

function mousePressed() {
    // start sounds
    engine.start();
    // remember where the press started
    press_x = mouseX;
    press_y = mouseY;
}

function keyPressed() {
    // back to exploring
    if (keyCode === ESCAPE) {
        hud.set_mode(MODES.explore);
        return;
    }
    let k = key.toLowerCase();
    if (k === "e") {
        // edit mode 
        hud.toggle_mode(MODES.edit);
    } else if (k === "d") {
        // delete mode 
        hud.toggle_mode(MODES.delete);
    } else if (k === "h") {
        // hide or show the hud
        hud.toggle_hidden();
    } else if (k === "f") {
        // full screen on/off (Esc also leaves it)
        fullscreen(!fullscreen());
    } else if (k === "c") {
        // the melody model generates more notes
        continue_melody();
    } else if (k === "u") {
        // take back the last change
        undo_change();
    } else if (k === "r") {
        // back to the original map
        restore_map();
    } else if (k >= "1" && k <= "9" && PLACES[int(k) - 1]) {
        // jump to a saved place
        go_to_place(PLACES[int(k) - 1]);
    }
}

// jump to sa saved place
function go_to_place(place) {
    view.go(place.x, place.y, place.zoom);
    hud.say(place.name);
    reread();
}

// after a change to the land
function reread() {
    map_changed = true;
    last_time_map_moved = 0;
}

// generate additional notes
function continue_melody() {
    if (hud.busy) {
        hud.say("Wait, still working on the last change");
        return;
    }
    hud.busy = true;
    hud.say("Listening and answering");

    // when the generated notes arrive
    let on_plan = (planned) => {
        for (let n of planned) {
            let s = spot_at(n.t * width, height * (1 - (n.row + 0.5) / ROWS));
            pulses.add(s.wx, s.wy);
        }
        hud.say("Placing " + planned.length + " notes");
    };

    engine.continue(view, on_plan).then(
        (placed) => {
            pulses.clear();
            hud.busy = false;
            reread();
            // what the answer became
            let words = placed.filter(n => n).map(n => n.word);
            if (words.length === 0) {
                hud.say("Nothing could play its answer here");
                return;
            }
            let counts = {};
            for (let w of words) {
                counts[w] = (counts[w] || 0) + 1;
            }
            let parts = Object.entries(counts).map(([w, c]) => (c > 1 ? c + " × " : "") + w);
            hud.say("It answered with " + parts.join(", ") + " · U to undo");
        }
    ).catch(
        (err) => {
            pulses.clear();
            hud.busy = false;
            reread();
            hud.say("Couldn't continue: " + err.message);
        }
    );
}

// undo last change
function undo_change() {
    if (hud.busy) {
        hud.say("Wait, still working on the last change");
        return;
    }
    if (engine.undo()) {
        hud.say("Undone");
        reread();
    } else {
        hud.say("Nothing to undo");
    }
}

// reset the map
let restore_armed_until = 0;
function restore_map() {
    if (hud.busy) {
        hud.say("Wait, still working on the last change");
        return;
    }
    if (engine.changes === 0) {
        hud.say("The map is already the original");
        return;
    }
    if (millis() > restore_armed_until) {
        restore_armed_until = millis() + 3000;
        hud.say("Press R again to remove all " + engine.changes + " changes");
        return;
    }
    restore_armed_until = 0;
    engine.restore();
    hud.say("Back to the original map");
    reread();
}

// rounds pixel position to musical grid position
function spot_at(x, y) {
    // time snaps to the engine's grid
    let t = round(x / width * GRID_STEPS) / GRID_STEPS;
    let row = constrain(floor((1 - y / height) * ROWS), 0, ROWS - 1);
    // snap back to screen
    let sx = t * width;
    let sy = height * (1 - (row + 0.5) / ROWS);
    let [wx, wy] = view.to_world(sx, sy);
    return {t, row, wx, wy};
}

function mouseClicked() {
    // exclude drags
    if (dist(mouseX, mouseY, press_x, press_y) > CLICK_SLOP) {
        return;
    }
    if (hud.mode === MODES.edit) {
        add_note_at(mouseX, mouseY);
    } else if (hud.mode === MODES.delete) {
        delete_note_at(mouseX, mouseY);
    }
}

// hovering over a note
function note_under(x, y) {
    let [wx, wy] = view.to_world(x, y);
    // roads and rivers, lines
    let lines = notes.filter(n => n.line && near_line([x, y], n.outline, view, LINE_REACH));
    if (lines.length > 0) {
        return lines[0];
    }
    // shapes, closed
    let shapes = notes.filter(n => !n.line && inside([wx, wy], n.outline));
    if (shapes.length === 0) {
        return null;
    }
    // when multiple overlap, we take the biggest one
    shapes.sort((a, b) => box_area(a.outline) - box_area(b.outline));
    return shapes[0];
}

// a click in delete mode
function delete_note_at(x, y) {
    if (hud.busy) {
        hud.say("Wait, still working on the last change");
        return;
    }
    let n = note_under(x, y);
    if (!n) {
        hud.say("Nothing here plays a note");
        return;
    }
    if (!n.canErase) {
        hud.say("That's a coast or the edge of something larger: it can't be erased");
        return;
    }

    // pulse where the note sits in the music (its time and row)
    let [wx, wy] = view.to_world(n.t * width, height * (1 - (n.row + 0.5) / ROWS));
    let p = pulses.add(wx, wy);
    hud.busy = true;
    hud.say("Erasing " + n.label);

    let done = () => {
        pulses.remove(p);
        hud.busy = false;
        map_changed = true;
        last_time_map_moved = 0;
    };

    // the engine reports progress
    engine.deleteNote(view, n, (status) => { if (status) hud.say(status); }).then(
        () => {
            done();
            hud.say("Erased " + n.label);
        }
    ).catch(
        (err) => {
            done();
            hud.say("Couldn't erase it: " + err.message);
        }
    );
}

// a click in edit mode
function add_note_at(x, y) {
    // one change at a time
    if (hud.busy) {
        hud.say("Wait, still working on the last change");
        return;
    }
    let s = spot_at(x, y);
    let p = pulses.add(s.wx, s.wy);
    hud.busy = true;
    hud.say("Build a note into the world");

    // when it's over, remove this pulse
    let done = () => {
        pulses.remove(p);
        hud.busy = false;
        map_changed = true;
        last_time_map_moved = 0;
    };

    // add the note via the engine
    engine.addNote(view, {t: s.t, row: s.row, length: 0}).then(
        (r) => {
            done();
            if (r) {
                hud.say("Your note is now " + r.word + (r.from ? " (from " + r.from + ")" : ""));
            } else {
                hud.say("Nothing that could play this note fits here");
            }
        }
    ).catch(
        (err) => {
            done();
            hud.say("Couldn't add it: " + err.message);
        }
    );
}

// the window changed size (full screen, or a projector): fit the canvas and the map to it
function windowResized() {
    resizeCanvas(windowWidth, windowHeight);
    view.width = width;
    view.height = height;
    reread();
}
