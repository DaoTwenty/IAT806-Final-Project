// OSC out. Browsers can't send UDP, so messages go over a WebSocket to bridge/osc_bridge.py,
// which forwards them as OSC (default 127.0.0.1:9000, e.g. a Max for Live [udpreceive 9000]).
//
// Messages:
//   /note  pitch vel dur_ms channel
//   /hit   cls x y t v conf channel     the object behind the note (x, y in 0-1 image space)
//   /phase phase                        playhead position 0-1, ~20 per second while playing
//   /stop
// Output contract: { enabled, play(note, {perfTime, durSec}), allOff() }

export class OscOutput {
  constructor({ url = 'ws://localhost:8091', onStatus = () => {} } = {}) {
    this.enabled = false;
    this.url = url;
    this.onStatus = onStatus;
    this.ws = null;
    this.target = { host: '127.0.0.1', port: 9000 };
  }

  get connected() { return !!this.ws && this.ws.readyState === 1; }

  setEnabled(on) {
    this.enabled = on;
    clearTimeout(this.retry);
    if (on) this.connect();
    else if (this.ws) { this.ws.onclose = null; this.ws.close(); this.ws = null; this.onStatus('off'); }
  }

  connect() {
    if (this.ws && this.ws.readyState <= 1) return;
    this.onStatus('connecting');
    this.ws = new WebSocket(this.url);
    this.ws.onopen = () => { this.onStatus('connected'); this.configure(this.target); };
    this.ws.onclose = () => {
      this.onStatus('bridge not running');
      if (this.enabled) this.retry = setTimeout(() => this.connect(), 2000);
    };
    this.ws.onerror = () => {};
  }

  configure(target) { this.target = target; this.send({ config: target }); }
  send(obj) { if (this.connected) this.ws.send(JSON.stringify(obj)); }
  msg(address, ...args) { this.send({ address, args }); }

  play(n, { perfTime, durSec }) {
    setTimeout(() => {
      this.msg('/note', n.pitch, n.vel, Math.round(durSec * 1000), n.channel);
      if (n.point) {   // notes that come from something on the map (composed notes have no object yet)
        this.msg('/hit', String(n.cls), n.point.x, n.point.y, +(n.t ?? 0).toFixed(4), +(n.v ?? 0).toFixed(4), n.point.conf, n.channel);
      }
    }, Math.max(0, perfTime - performance.now()));
  }

  allOff() { this.msg('/stop'); }
}
