// The map view: where the map is centred and how far it is zoomed.
// Positions are Web Mercator "world" coordinates from 0 to 1 across the whole world
// (x = 0 at 180° W, y = 0 at the top), the same system the map tiles use.

export const TILE = 256;            // tile size on screen at a whole zoom level
const EARTH = 40075016.686;         // circumference of the Earth at the equator, in metres

export class View {
  constructor(lon, lat, zoom) {
    this.cx = View.lonToX(lon);
    this.cy = View.latToY(lat);
    this.zoom = zoom;
    this.minZoom = 1;
    this.maxZoom = 17;
  }

  // screen pixels across the whole world
  get scale() { return TILE * 2 ** this.zoom; }

  static lonToX(lon) { return (lon + 180) / 360; }
  static latToY(lat) {
    const s = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180);
    return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
  }
  static xToLon(x) { return (((x % 1) + 1) % 1) * 360 - 180; }
  static yToLat(y) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI; }

  toScreen(wx, wy, w, h) { return [(wx - this.cx) * this.scale + w / 2, (wy - this.cy) * this.scale + h / 2]; }
  toWorld(sx, sy, w, h) { return [this.cx + (sx - w / 2) / this.scale, this.cy + (sy - h / 2) / this.scale]; }

  pan(dx, dy, w, h) {
    this.cx -= dx / this.scale;
    this.cy -= dy / this.scale;
    this.clamp(h);
  }

  // zoom by dz, keeping the point under (sx, sy) where it is
  zoomAt(sx, sy, w, h, dz) {
    const [wx, wy] = this.toWorld(sx, sy, w, h);
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom + dz));
    this.cx = wx - (sx - w / 2) / this.scale;
    this.cy = wy - (sy - h / 2) / this.scale;
    this.clamp(h);
  }

  // the world wraps left to right; top and bottom stay on screen
  clamp(h) {
    this.cx = ((this.cx % 1) + 1) % 1;
    const half = h / 2 / this.scale;
    this.cy = half >= 0.5 ? 0.5 : Math.max(half, Math.min(1 - half, this.cy));
  }

  metresPerPixel(wy = this.cy) {
    return EARTH * Math.cos(View.yToLat(wy) * Math.PI / 180) / this.scale;
  }

  // "#zoom/lat/lon" so a view can be shared as a link
  toHash() {
    return `#${this.zoom.toFixed(2)}/${View.yToLat(this.cy).toFixed(5)}/${View.xToLon(this.cx).toFixed(5)}`;
  }

  static fromHash(hash) {
    const m = /^#([\d.]+)\/(-?[\d.]+)\/(-?[\d.]+)/.exec(hash || '');
    return m ? new View(+m[3], +m[2], +m[1]) : null;
  }
}
