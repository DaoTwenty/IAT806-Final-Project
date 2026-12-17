# Final project: Map to Music

Explore the whole planet from above and listen to it: the land makes the soundscape, and what you can see on it plays the notes. Change the notes, and the land changes too.

Modular pieces, explored one at a time. See `LOG.md` for decisions.

## Map to Music (final submission)

`final/index.html`: a p5.js sketch of a satellite map that plays itself, and that you can edit to change the music.

- **Land → soundscape.** Water, trees, fields, bare ground, snow — whatever's under the map right now — blends into an ambient drone and texture that follows you as you pan and zoom.
- **What's visible → notes.** A sweep line moves across the screen; whatever it crosses on the map (a lake, a field, a road, a patch of forest) becomes a note, pitched by its height on screen and coloured by what it is.
- **Edit → listen → edit again.** `E` to add a note by clicking the land (something that belongs there appears — an island, a field, a lake, depending on what's nearby); `D` to erase a detected shape (fields, lakes, round pivot-irrigated circles — not roads, coastlines, or cities, which can't be erased); `C` lets a small model (ImprovRNN) continue the melody you started, adding more notes of its own; `U` undoes, `R` restores the original map. Keys `1`–`7` jump to saved places (Vancouver, Kansas, Egypt, Greece, BC, Tibet, Chicago).
- **Backend vs. frontend.** Per the assignment's rule, the backend (`final/engine/`) is AI-built, unchanged from the earlier AI-made prototype (`v2/`); the frontend (`final/ui/`, p5.js) is written by hand. See `final/engine/README.md` for the engine's contract.

### Published version (static)

**Demo:** https://iat806.paultriana.com/projects/iat-806/final-project/demo/
**Project page** (write-up, video, abstract): https://iat806.paultriana.com/projects/iat-806/final-project/

Pure static frontend — no server needed, everything runs against public tile APIs directly from the browser. `deploy/site-final.sh` copies `final/` into the site repo.

### Run locally

```bash
cd final-project/final
python3 -m http.server 8000     # → http://127.0.0.1:8000
```

## City Score (midpoint demo)

`web/city.html`: a city map plays itself, and you can edit the map to change the music.

- **Streets → rhythm.** Every place an OpenStreetMap street crosses one of the scanner's lanes (dashed) is a hit.
- **Detected objects → notes.** YOLO11-OBB finds cars (melody), trucks (bass) and other objects (colour); pitch comes from position, timing snaps to the street hits.
- **Regions → melodic contours.** Parks and water (OpenStreetMap) and trees / open ground (SegFormer land cover) sing along their top edge.
- **Styles** (Techno, Ambient, Gamelan, Lo-fi) and **scanners** (Sweep, Orbit) change how the same map sounds.
- **Edit → paint → detect again.** Add a car, truck or pool on the map, or click the roll to add a note (it becomes an object where the scanner would play it). Paint draws them into the image with Stable Diffusion inpainting (gradient-masked), the detector looks again, and the music changes. New York has a prepared edit (four cars and a truck, all re-detected): switch **Original / Edited**.

### Published version (static)

**Demo:** https://iat806.paultriana.com/projects/iat-806/final-project-midpoint/demo/city.html
**Midpoint page** (write-up, how to use it, instructions): https://iat806.paultriana.com/projects/iat-806/final-project-midpoint/

Everything plays; painting is switched off (it needs a server running the diffusion model). The prepared
edits show the map → music → map loop. `deploy/site.sh` copies the demo into the site repo.

### Live editing: models on your computer

Needs Python 3.11, ~3 GB of disk (model + images) and ~1.5 min per painted object on a laptop.

```bash
cd final-project            # or the cloned IAT806-Final-Project
python3.11 -m venv detect/.venv && detect/.venv/bin/pip install -r requirements.txt
./run-local.sh              # first start downloads ~2 GB; ready at http://localhost:8090/web/city.html
```

Then either open http://localhost:8090/web/city.html, or reload the **published** page: it looks for
`http://localhost:8090` and uses it for painting (Chrome asks once to allow local-network access;
Firefox works; Safari blocks it, so use the localhost URL there). `detect/server.py` only answers
cross-site requests from the sites in `ALLOWED_ORIGINS` (add more with `CITY_SCORE_ORIGINS`).

Playback only, no Python packages: `python3 -m http.server 8077` → http://localhost:8077/web/city.html

### Rebuilding the data

```bash
cd detect
python fetch_snapshot.py ...        # imagery (see each snapshots/<name>.json for the exact source)
python osm.py snapshots/<name>      # streets, parks
python detect.py snapshots/<name>.png --tile 1024 --conf 0.15
python shapes.py snapshots/<name>.png
python export_city.py               # → web/data/cities/
INPAINT_SSH= python prepare_edits.py   # the prepared edits (needs the inpainting server)
```

## Run

The models and snapshots live on the Mac mini (nino, `<mac-mini-tailscale-ip>`). The laptop only serves the
pages (they must come from localhost for Web MIDI) and forwards the API.

```bash
# laptop
cd final-project/detect
.venv/bin/python server.py --remote http://<mac-mini-tailscale-ip>:3460   # pages → http://localhost:8090
../detect/.venv/bin/python ../bridge/osc_bridge.py -v            # only for OSC out

# Mac mini (from the laptop)
deploy/nino.sh            # push code, restart the service
deploy/nino.sh --data     # also push metadata; images are re-fetched there (refetch.py)
ssh nino '~/atlas/atlas-start.sh'   /   ssh nino '~/atlas/atlas-stop.sh'     # log: ~/atlas/server.log
```

On nino: `~/atlas/detect` (code + `snapshots/`), `~/atlas/weights` (YOLO, SegFormer), `~/atlas/.venv`
(MPS). The service listens on the Tailscale IP, port 3460. It handles detection, shapes, OSM and
painting, and passes `/api/midigpt/*` to MIDI-GPT on port 3457. Painting goes to the inpainting
server at `127.0.0.1:8189` (`~/inpaint-server`). Without `--remote`, `server.py` runs everything
locally as before.

- **Sources** (`web/index.html`): snapshots and images → detected points, shapes (image model, OpenStreetMap).
- **Player** (`web/play.html`): points → scanner → notes → outputs, with a piano roll. Space = play/stop.
- **Draw** (`web/draw.html`): sketch strokes and map contours → step functions → notes; paint objects into the map.
- **Compose** (`web/compose.html`): notes (by hand, .mid, MIDI-GPT add/vary) → scanner run backwards → painted into the map → detected again → compared.

### Outputs (any combination)
- **Built-in synth:** WebAudio, one voice per channel (channel 10 = drums).
- **MIDI out:** Web MIDI in Chrome. On a Mac, enable *IAC Driver* in Audio MIDI Setup, pick it in the Player, and in Ableton set a MIDI track's *MIDI From* to the IAC bus and the class's channel.
- **OSC out:** the page → WebSocket (`ws://localhost:8091`) → `bridge/osc_bridge.py` → UDP OSC (default `127.0.0.1:9000`). Messages:
  - `/note pitch vel dur_ms channel`
  - `/hit cls x y t v conf channel`: the object behind the note (x, y in 0–1 image space; t = loop time, v = pitch axis)
  - `/phase phase`: playhead 0–1, about 20/s while playing
  - `/stop`

  Ableton doesn't receive OSC natively. Use a Max for Live device starting with `[udpreceive 9000]`.

## Layout

| Path | What it is |
|---|---|
| `detect/fetch_snapshot.py` | Any XYZ tile URL + bbox + zoom → `snapshots/<name>.png` + `<name>.json` |
| `detect/detect.py` | Image + YOLO weights → `<name>.points.json` (`{cls, conf, x, y}`, x/y in 0–1) |
| `detect/shapes.py` | Image → land-cover mask (SegFormer/LoveDA) → `<name>.shapes.json`: area outlines and road centre lines as polylines in 0–1 |
| `detect/osm.py` | Snapshot bbox → OpenStreetMap (Overpass) roads, water, parks… → `<name>.osm.json`, same format as shapes |
| `detect/inpaint.py` | Brush strokes + prompt → inpainting on nino (SSH tunnel, ~35 m tiles) → `<name>_painted` |
| `detect/server.py` | Serves `web/` and wraps the scripts as a JSON API |
| `web/js/points-view.js` | Reusable canvas: image + points, pan/zoom/hover, `overlay` hook for scanners |
| `web/js/colors.js` | Stable colour per class |
| `web/js/api.js` | Client for the server API |
| `web/js/main.js` | Sources page wiring only |
| `web/js/scanners/` | `linear`, `quad`, `circle`: map an image point → `{t, v}` (time 0–1, pitch axis 0–1) and draw the playhead. `base.js` holds the contract and the handle-drag tool |
| `web/js/music/notes.js` | `{t, v}` → notes: scale, root, range, grid, length; velocity from confidence; class → channel |
| `web/js/music/transport.js` | Loop clock with look-ahead scheduling. Calls `output.play(note, {audioTime, perfTime, durSec})` on every enabled output |
| `web/js/outputs/` | `synth.js`, `midi.js`, `osc.js`: same small interface, switch on any mix |
| `web/js/piano-roll.js` | Roll view (time × pitch), knows only notes |
| `web/js/play.js` | Player page wiring only |
| `web/js/music/strokes.js` | Polylines (drawn strokes or map contours) → step functions → notes, through any scanner |
| `web/js/shapes-layer.js` | Draws shapes.json outlines/lines on a view |
| `web/js/ui/panels.js` | Transport, notes, scanner and outputs panels shared by Player and Draw |
| `web/js/draw.js` | Draw page wiring only |
| `web/js/reverse.js` | Notes → places on the map (scanner.unmap) → paint layers; `compareNotes` for the loop back |
| `web/js/roll-editor.js` | Makes a PianoRoll editable |
| `web/js/music/midigpt.js` | MIDI-GPT client: loop notes ↔ score, add or vary a part |
| `web/js/music/midi-file.js` | .mid read/write |
| `web/js/compose.js` | Compose page wiring only |
| `detect/refetch.py` | Rebuild snapshot images from their recorded tile source |
| `deploy/` | Deploy, start and stop scripts for the Mac mini |
| `bridge/osc_bridge.py` | WebSocket → OSC forwarder (accepts only pages from localhost:8090) |

The points JSON is the contract between modules: sources write it, and scanners (linear / quad / circle) will read it.

Setup (already done): `uv venv --python 3.11 detect/.venv`, then `uv pip install --python detect/.venv/bin/python "torch==2.2.2" "torchvision==0.17.2" "numpy<2" ultralytics "opencv-python-headless<4.11" requests`. This Mac has an Intel CPU, and PyTorch 2.2 is the last release with Intel-Mac wheels.
