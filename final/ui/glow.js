// class to make played notes glow

// duration of note glow tail
const NOTE_TAIL = 1.5;

class Glow {

    constructor() {
        // list of currently playing lights/notes
        this.lights = [];
    }

    // add a new note
    add(note) {
        // push note and init start time
        this.lights.push({note: note, start: millis()})
    }

    // render all glowing notes
    show(view, loop_time) {
        for (let light of this.lights) {
            // time elapsed since start of glow for each note
            let elapsed = (millis() - light.start) / 1000;
            // how long a note should last (duration + tail)
            let dur = light.note.length * loop_time + NOTE_TAIL;
            // brightness of note given duration
            let brightness = 1 - elapsed / dur;

            // draw the actual note
            this.draw_note(view, light.note, max(0, brightness));
        }

        // filter notes to remove notes past glow duration
        this.lights = this.lights.filter(
            (light) => {
                return (millis() - light.start) / 1000 < light.note.length * loop_time + NOTE_TAIL;
            } 
        )
    }

    // draw one note's thing on the map
    draw_note(view, note, alpha) {
        // set color and alpha (brightness)
        let c = color(note.color);
        c.setAlpha(alpha * 255);

        push();
        noFill();
        stroke(c);
        strokeWeight(2);
        // the soft glow around the line
        drawingContext.shadowBlur = 20;
        drawingContext.shadowColor = note.color;
        beginShape();
        for (let [wx, wy] of note.outline) {
            let [sx, sy] = view.to_screen(wx, wy);
            vertex(sx, sy);
        }
        // shapes are closed loops, roads and rivers are open lines
        if (note.line) {
            endShape();
        } else {
            endShape(CLOSE);
        }
        pop();
    }

}