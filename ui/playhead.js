// class for moving playhead that shows on the map, activating each note

class Playhead {

    constructor() {
        // phase on the screen
        this.phase = 0;
        // phase of last frame
        this.last_phase = 0;
    }

    // returns notes to play during frame
    update(dt, notes, loop_time) {
        this.last_phase = this.phase;
        this.phase += dt / loop_time;
        // update phase with timestep
        let phase_reset = false;
        if (this.phase >= 1) {
            // return phase to 0 and 1
            this.phase -= 1;
            phase_reset = true;
        }

        return notes.filter((n) => {
            if (phase_reset) {
                return (n.t > this.last_phase || n.t <= this.phase);  
            }
            return (n.t > this.last_phase && n.t <= this.phase);
        })
    }

    // render the playhead
    show() {
        push();
        noStroke();
        fill("#d3d3d37b");
        drawingContext.shadowBlur = 20;
        drawingContext.shadowColor = "#d3d3d37b";
        ellipse(this.phase * width, height / 2, width / 100, height);
        pop();
    }

}