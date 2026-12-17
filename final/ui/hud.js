// controls hud and mode

// different modes
const MODES = {
    explore: "explore",
    edit: "edit",
    delete: "delete"
}

// what each mode says in the top-left corner
const MODE_HINTS = {
    explore: "EXPLORE · drag to move, scroll to zoom · E edit · D delete · C continue · U undo · R restore · 1–7 places · F full screen · H hide",
    edit: "EDIT · click to add a note · E or Esc to leave",
    delete: "DELETE · click a glowing thing to erase it · D or Esc to leave"
}

// the cursor in each mode (CSS cursor names)
const MODE_CURSORS = {
    explore: "grab",
    edit: "crosshair",
    delete: "not-allowed"
}

// how long a message stays, and how long it takes to fade (seconds)
const MESSAGE_STAY = 5;
const MESSAGE_FADE = 1.5;

class Hud {
    constructor() {
        // init mode and message
        this.mode = MODES.explore;
        this.message = "";
        this.message_time = 0;
        // if a change is in progress (edit/deletion)
        this.busy = false;
        // if HUD is hidden
        this.hidden = false;
    }

    say(text) {
        this.message = text;
        this.message_time = millis();
    }

    show() {
        if (this.hidden) {
            return;
        }
        push();
        noStroke();
        textSize(13);
        textAlign(LEFT, CENTER);

        // top left, mode
        this.label(MODE_HINTS[this.mode], 16, 16, 255);

        // bottom left, the last message, fading out 
        if (this.message) {
            let age = (millis() - this.message_time) / 1000;
            let alpha = this.busy ? 1 : constrain(1 - (age - MESSAGE_STAY) / MESSAGE_FADE, 0, 1);
            if (alpha > 0) {
                // while busy rotate three dots 
                let dots = this.busy ? ".".repeat(1 + floor(millis() / 400) % 3) : "";
                this.label(this.message + dots, 16, height - 44, alpha * 255);
            } else {
                this.message = null;
            }
        }
        pop();
    }

    // a line of text on a dark rounded background, top-left corner at (x, y)
    label(text_line, x, y, alpha) {
        let w = textWidth(text_line) + 24;
        fill(10, 14, 20, alpha * 0.7);
        rect(x, y, w, 28, 14);
        fill(255, alpha);
        text(text_line, x + 12, y + 14);
    }

    set_mode(m) {
        this.mode = m;
        cursor(MODE_CURSORS[m]);
    }

    // switches back to default
    toggle_mode(m) {
        this.set_mode(this.mode === m ? MODES.explore : m);
    }

    toggle_hidden() {
        this.hidden = !this.hidden;
    }
}
