// Class that keeps track of position aand layout of the map

const ZOOM_MIN = 3;
const ZOOM_MAX = 15;

class MapView {

    constructor(x_init, y_init, zoom_init, width, height) {

        // init variables
        // x and y are between 0 and 1
        this.x = x_init;
        this.y = y_init;
        this.zoom = zoom_init;
        this.height = height;
        this.width = width;
    }

    // getters for latitude and longitude
    get lon() {
        // use the Mercator formula
        return this.x * 360 - 180;
    }

    get lat() {
        // using the Mercator formula in degrees
        return Math.atan(Math.sinh(Math.PI * (1 - 2 * this.y))) * 180 / Math.PI;
    }

    total_pixels() {
        return 256 * 2 ** this.zoom;
    }

    drag(dx, dy) {
        // update coords with dragging distance
        this.x -= dx / this.total_pixels();
        this.y -= dy / this.total_pixels();

        this.clamp();
    }

    // apply a zoom, around a position
    // not zooming on center of screen
    apply_zoom(dz, sx, sy) {
        // retrieve world position of mouse position
        // (given by sx and sy)
        let [wx, wy] = this.to_world(sx, sy);
        // zoom
        this.zoom += dz;
        this.zoom = constrain(
            this.zoom, 
            ZOOM_MIN, 
            ZOOM_MAX
        );
        // move to x and y so that point stays under mouse during zoom
        this.x = wx - (sx - this.width / 2) / this.total_pixels();
        this.y = wy - (sy - this.height / 2) / this.total_pixels();

        this.clamp();
    }

    // converts world positions to screen pixel indices
    to_screen(wx, wy) {
        let sx = (wx - this.x) * this.total_pixels() + this.width / 2;
        let sy = (wy - this.y) * this.total_pixels() + this.height / 2;
        return [sx, sy];
    }

    // inverse of to_screen
    to_world(sx, sy) {
        let wx = this.x + (sx - this.width / 2) / this.total_pixels();
        let wy = this.y + (sy - this.height / 2) / this.total_pixels();
        return [wx, wy];
    }

    // clamp x and y
    clamp() {

        // clamp x in case we go around the world
        this.x = this.x % 1;
        if (this.x < 0) {
            this.x += 1;
        }

        // clamp y for same reason
        this.y = this.y % 1;
        if (this.y < 0) {
            this.y += 1;
        }

    }


    // jump to a place
    go(x, y, zoom) {
        this.x = x;
        this.y = y;
        this.zoom = constrain(zoom, ZOOM_MIN, ZOOM_MAX);
        this.clamp();
    }

}
