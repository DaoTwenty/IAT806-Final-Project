// pulse indicating a new note is coming

// size of the breathing core
const PULSE_RADIUS = 14;
const PULSE_RIPPLE = 40;
// seconds between ripples
const PULSE_PERIOD = 1.2;

class Pulse {

    constructor() {
        // spots where a note is pulsing
        this.spots = [];
    }

    // add new pulsing spot
    add(wx, wy) {
        let spot = {wx, wy, start: millis()};
        this.spots.push(spot);
        return spot;
    }

    // remove a spot
    remove(spot) {
        this.spots = this.spots.filter(s => s != spot);
    }

    // clear all spots
    clear() {
        this.spots = [];
    }

    show(view) {
        for (let spot of this.spots) {
            // where the spot is on screen now
            let [sx, sy] = view.to_screen(spot.wx, spot.wy);
            // seconds since the spot was added
            let age = (millis() - spot.start) / 1000;
            // add a fade for smoothness
            let appear = min(1, age / 0.4);

            push();
            // soft white glow around everything
            drawingContext.shadowBlur = 15;
            drawingContext.shadowColor = "white";

            // the breathing 
            noStroke();
            fill(255, 255, 255, 60 * appear);
            let r = PULSE_RADIUS + 4 * sin(age * 4);
            circle(sx, sy, 2 * r);

            // the ripple
            let k = (age % PULSE_PERIOD) / PULSE_PERIOD;
            noFill();
            stroke(255, 255, 255, 160 * (1 - k) * appear);
            strokeWeight(1.5);
            circle(sx, sy, 2 * (PULSE_RADIUS + k * PULSE_RIPPLE));
            pop();
        }
    }
}
