# Final project log

## 2026-11-04 — Direction change

The old proposal is dropped. The MIDI-GPT backend is done, so the project is now a front end: loop playback that sends the loop to the generative model through API calls. New theme: **a map**. Guiding principle: more data/dimensions → more interactivity.

Raw ideas, in the order they came up (they can combine or overlap):

1. **Geo data controls generation**: e.g. altitude → temperature.
2. **Drawing → piano roll**: each point snaps to the closest MIDI note, optionally in a scale.
3. **Playhead crossing an image** (map or anything): objects it meets trigger MIDI events. Object type → instrument or synth parameters; position → time and pitch.
4. **radio.garden, but generated**: the music at each spot comes from MIDI-GPT.
5. **Regional style**: a MIDI file or synth palette per region/country.
6. **zig-zag.fm-style map of styles** projected onto the world map; the matching audio is the seed.
7. **Generated objects, both ways**: the user adds objects (Google Earth generative-AI style) that map to params/instruments, and MIDI-GPT builds on them. Or the reverse: MIDI-GPT output spawns objects on the map/image.

First pass (Claude's suggestion, not decided): build the playhead + objects on a map (3 + 7) as the core, then layer on drawing (2) and geo data (1); keep 4/5/6 as stretch goals.

## 2026-11-05 — Work modularly, explore pieces one at a time

Process: discuss and explore each piece on its own before building. Everything modular, so parts can be reused and recombined.

Starting scope: **sources → piano roll**.

**Sources** (each produces positioned things):
- Open-source satellite map + object detection
- Drawing: points map to the closest MIDI note
- Any image + (other) object detection

**Playheads / scan geometries** (turn position into time + pitch):
- Default: linear, left → right across the screen
- 4-sided polygon: the playhead sweeps from one side to the opposite side
- Circle or oval: a rotating playhead; angle and radius set each object's time and pitch

Decisions:
1. **Satellite: small objects matter more than coverage.** Start with one small, fixed location and **fixed snapshots**, with no scrolling yet. So the imagery has to be sub-meter, not Sentinel-2.
2. **Drawing → step function.** A continuous line becomes the closest step function. Steps snap to the allowed pitch set (raw y, chromatic MIDI, or MIDI in a scale). The start of each step is a note onset.
3. **Quad:** the user picks which side the playhead starts from. Exactly 4 points.
4. **Circle/oval:** angle = time, distance from the center = pitch.
5. **Detection:** start with fixed-class detectors (no open vocabulary yet).

## 2026-11-05 — First module: satellite snapshot → points

Decision: a detected object is just a **point** (class + centre) for now.

Built in `detect/` (Python, its own `.venv`, run offline; the browser only reads JSON):
- `fetch_snapshot.py`: any XYZ tile URL + bbox + zoom → `<name>.png` + `<name>.json` (bbox, m/px, source, license).
- `detect.py`: image + YOLO weights → `<name>.points.json` (`{cls, conf, x, y}`, x/y normalised 0–1) + `<name>.preview.png`. Works with DOTA oriented-box weights (aerial) and COCO box weights (any image), with optional tiling for small objects.

First test: Brgy. Mapulang Lupa, Valenzuela (OpenAerialMap, CC-BY 4.0, OMM/PACSII/@geoleighyers), with `yolo11s-obb` (DOTA).
- 0.29 m/px, whole image: 0 points. Tiled: 8.
- 0.14 m/px, tiled 1024, conf 0.1: 18 points (14 large vehicle, 2 small vehicle, 1 roundabout, 1 storage tank).
- The row of parked buses is found correctly. Most trucks and containers in the west yard are missed; the roundabout and storage tank are false positives.
- Takeaway: the pipeline works, but this scene is mostly roofs, and DOTA has no building/house class. Few points, unevenly spread.

## 2026-11-05 — Browser interface for module 1

`detect/server.py` serves `web/` at http://localhost:8090. In the page you can pick a snapshot, upload any image, fetch an aerial snapshot (with an OpenAerialMap example preset), and run detection (DOTA aerial or COCO models, with or without tiling). A confidence slider and class toggles filter the points live, and Download JSON exports the filtered points.
- Detection runs once at conf 0.05; the slider filters in the browser, so there's no need to re-run.
- The page shows a JPEG copy (≤ 4096 px), and the PNG stays the detection source. The 14 MB PNG wasn't loading in the browser.
- `points-view.js` is standalone with an `overlay` hook, so it's ready for the scanner modules.

## 2026-11-05 — Module 2: points → piano roll, with multiple outputs

New **Player** page (`web/play.html`). The pipeline, each step its own module:
`points.json` → **scanner** (`{t, v}`) → **notes** (scale/grid) → **transport** → **outputs** (any mix) + piano roll view.
- Scanners: **linear** (left → right; time = x, pitch = height), **quad** (drag any 4 corners; pick the start side; inverse bilinear map; self-crossing shapes refused), **circle/oval** (time = angle from 12 o'clock, clockwise; pitch = distance from the centre, centre = low). "Flip pitch" works on all three. Shapes are saved per snapshot.
- Notes: scale + root + low/high MIDI range, grid (free to 1/32), fixed length; velocity from detection confidence; two objects on the same step + pitch + channel merge into one note.
- One **channel per class** drives the MIDI channel, the OSC channel argument and the synth voice.
- Outputs: built-in WebAudio synth, Web MIDI (IAC → Ableton), OSC via `bridge/osc_bridge.py` (`/note`, `/hit`, `/phase`, `/stop`).
- Checked: scanner math round-trips exactly (Node); the page runs with no console errors in headless Chrome; OSC packets arrive over UDP and other web origins are refused. Not checked yet: hearing the synth, and MIDI into Ableton (needs the real browser and Ableton).

Open questions: merge vs. keep duplicate notes; fixed note length vs. length from object size; velocity from confidence vs. something else; the M4L device for OSC.

## 2026-11-05 — Draw tab, zoom lag, more scenes, points vs contours

- **Draw tab** (`web/draw.html`, `js/draw.js`). 8 inks, one per instrument (ink → channel → synth voice / MIDI ch / OSC ch; white = ch 10 drums). Pen / Erase / Hand, undo, clear, velocity. Background is blank paper or any snapshot; detected points can play along on one channel.
- **Stroke → step function** (`js/music/strokes.js`). A stroke is resampled, every sample goes through the scanner (so linear, quad and circle all work), samples are binned into grid cells, each cell takes the median pitch snapped to the scale, and equal neighbours merge, so the start of each step is an onset. Gaps are rests; one stroke is monophonic. On the drum channel a held step retriggers every cell (a roll).
- Scanners gained `unmap(t, v)` (the inverse), used to draw the quantised steps back over the sketch.
- **Shared panels** (`js/ui/panels.js`): transport, notes, scanner and outputs panels are now one module used by both Player and Draw.
- **Zoom lag fix** (`points-view.js`): pre-scaled copies of the image (full, 1/2, 1/4…) and only the visible part is drawn. Before, the full 4096 px image was resampled at high quality every frame.
- **More scenes**: 16 OpenAerialMap scenes picked for variety (parking lots, schools/tracks, stadium, harbour, campsite, campus, river town, street grid, coastlines, lake), fetched at z19/20 and detected with yolo11s-obb (tile 1024, conf 0.05).
- **Inpainting on nino: blocked.** nino is a Mac mini M4, 16 GB, not CUDA; its disk is full (1.7 GB free). SD 1.5 inpainting needs about 2 GB, SDXL about 7 GB. Nothing was installed. This Mac also has <1 GB free.
- Open question: points vs contours (see the chat). Points: countable objects. Contours: linear features (roads, rivers, coastlines, field edges, tracks) that would become strokes, so they reuse the Draw pipeline.

## 2026-11-05 — Shapes: land cover → contours

- **Module `detect/shapes.py`**: SegFormer-B2 fine-tuned on LoveDA (`wu-pr-gw/segformer-b2-finetuned-with-LoveDA`, 110 MB, cached in `detect/weights/hf`). Image resampled to ~0.3 m/px (the training scale), 512 px tiles with blended overlap → class mask.
  - Areas (Building, Water, Forest, Agricultural, Barren) → closed outlines (`cv2.findContours` + simplify, drop < 0.15 % of image).
  - Lines (Road) → close gaps, Zhang–Suen thinning to a 1 px skeleton, traced into polylines split at junctions, drop < 2.5 % of the diagonal.
  - Output `<snap>.shapes.json` `{classes:{name:{kind,color,cover}}, shapes:[{cls,kind,closed,size,pts}]}`, plus `.mask.png` and a `.shapes.jpg` preview. Server: `POST /api/shapes {name}`.
- **Results**: buildings and water are very clean (Hatirjheel lake, Bogotá blocks). Trees come out as patches. Roads are the weak class: wide avenues are found but broken, and dark narrow streets (Dhaka) are mostly missed. OSM would be the exact source for roads if needed.
- **Sources page**: Shapes section with Detect shapes, per-class toggles, cover %.
- **Draw page**: Map contours section. Each class has on/off, a channel, and for areas the edge that plays (top / bottom / both = two voices), with "largest N per class". Contours become strokes, so they go through the same step-function code as drawings. Defaults: roads on ch 2 (bass), water on ch 5 (pad), others off.
- `strokes.js`: closed outlines wrap; `edge` picks top/bottom/median per grid cell.
- Housekeeping: previews are now ≤2048 px JPEGs (`.preview.jpg`), not full-size PNGs. Pruned uv/pip caches here and the uv cache on nino.

## 2026-11-05 — OpenStreetMap contours, ranking, inpainting server

- **Module `detect/osm.py`**: Overpass query for the snapshot bbox (with mirror fallback, since public servers are flaky), Web Mercator into the snapshot frame, line clipping (Liang–Barsky) and polygon clipping (Sutherland–Hodgman), Douglas–Peucker (with a ring variant: plain DP collapsed closed rings to one point). Street fragments that meet end to end are joined into continuous lines. Output `<snap>.osm.json` in the shapes format. Classes: Main road, Street, Path, Rail, River, Stream, Shoreline, Water body, Woods, Park, Pitch, Track, Parking, Building (map). Server: `POST /api/osm`. © OpenStreetMap contributors, ODbL.
- Decision (user): **OSM for roads**, and anything else useful from it. The image model stays for land cover.
- Sources page: "Detect from image" + "Get OpenStreetMap"; both layers merge (`mergeShapeDocs`).
- Draw page: contours come from both; **keep N per class, ranked by** largest / smallest / nearest centre / most detailed / leftmost / topmost (`RANKINGS` in shapes-layer.js). Defaults: main roads on as the bass (ch 2); rivers, shorelines and water on as a pad (ch 5); the rest off.
- **Inpainting on nino is running**: SD 1.5 inpainting (fp16, MPS) at `127.0.0.1:8189` in `~/inpaint-server` (start.sh / stop.sh, nohup). Tunnel: `ssh -N -L 8192:127.0.0.1:8189 nino`. API `POST /inpaint {image, mask, prompt, steps, ...}` → `{image}`; only masked pixels change. About 35 s at 20 steps, about 53 s at 30, for 768 px. Not yet wired into the pages.

## 2026-11-05 — Painting into the map (inpainting wired in)

- **Module `detect/inpaint.py`** (client for the nino server). It opens the SSH tunnel on first use (`ssh -N -L 8192:127.0.0.1:8189 nino`) and runs `~/inpaint-server/start.sh` if nothing answers. Brush strokes (0–1 space, radius as a fraction of width) become a full-resolution mask. Results are pasted back inside the mask only (feathered inward), so every other pixel is unchanged.
- **Finding 1, texture continuation**: with the original pixels under the mask, SD 1.5 continues the surroundings (painted dirt and gravel, not "a parking lot"). Fix: pre-fill the mask with grey noise, stopping 4 px inside the edge so no seam shows.
- **Finding 2, object scale**: the model draws objects at a fixed size in its 768 px space, so the ground covered per request sets their size. One large crop gave truck-sized blobs. About **35 m of ground per request** (≈305 px at 0.11 m/px) gives cars at real size. Big masks are covered by overlapping ~35 m tiles, painted in sequence so each sees its neighbours' results (max 12 tiles). Uploads without m/px use 384 px tiles.
- Result on northglenn_mall: a dirt strip became a full parking lot in 3 tiles (114 s), and YOLO finds 60 vehicles there (before: 1).
- **Server**: `GET /api/paint/health`, `POST /api/paint {name, strokes, prompt, steps, seed}` saves `<name>_painted` (the original is kept, OSM data copied, re-edits of a painted copy stack). **Draw page**: a Paint tool (B), a pink mask overlay, and a "Paint into the map" panel (prompt, brush %, steps, seed, detect after painting). The sketch and scanner shapes carry over to the painted copy.
- Known: faint seams where tiles meet; ~35–40 s per tile on the M4; SDXL inpainting is available on nino (`INPAINT_MODEL=sdxl`, ~7 GB download) if quality needs to go up.

## 2026-11-05 — Future explorations (parked, not started)

Recorded at the user's request; to pick up after the current pause.
- **A song per region to start with**: each region of the map has its own seed song (MIDI); entering or scanning a region starts from that material.
- **Radio-garden-style song map**: a song plays per place, as on radio.garden. Depends on the user's **audio-conditioned MIDI-GPT variant** (in training), so a region's audio can condition generation.
- **Zig-zag.fm-style style map projected onto the world**: take a UMAP/t-SNE map of styles/songs and lay it over the real world map, so a style plays when you are in its region. The same works for audio.
- **YouTube → MIDI pairing**: zig-zag entries reference YouTube videos, so find corresponding MIDI files for those songs and play the paired MIDI when its song falls in the current region.
- These connect to the earlier brainstorm ideas 4–6 (radio.garden, a MIDI per region/country, the zig-zag style map), now with MIDI-GPT and the map/scanner pipeline as the engine.

## 2026-11-05 — Compute moved to the Mac mini; MIDI → map (Compose)

**Move to nino (decisions: separate service with one URL; snapshots stored on nino)**
- The service "atlas" on nino (`~/atlas`, Tailscale IP, port 3460, `--api-only`) runs the same `detect/*.py` code with `ATLAS_DEVICE=mps`. It handles detection, shapes, OSM and painting (inpainting server on 127.0.0.1:8189), and passes `/api/midigpt/*` to midigpt-http on 3457, which is untouched.
- The laptop runs `server.py --remote http://<mac-mini-tailscale-ip>:3460`, which serves the pages from localhost (needed for Web MIDI) and forwards `/api` and snapshot files.
- Speed on the M4 (MPS): YOLO OBB on bogota_campus took **3.3 s** (192 s on the Intel Mac); shapes took 12.5 s including model load.
- Deploy: `deploy/nino.sh [--data]`. Images are not copied (Tailscale was relaying at ~100 KB/s); `refetch.py` re-fetches tiles on nino from each snapshot's recorded source. Only painted PNGs are copied.
- Fixed: derived PNGs (`x.mask.png`) were listed as snapshots.

**MIDI → map (decisions: lines first, areas later; MIDI-GPT add and vary both)**
- `reverse.js`: notes → `scanner.unmap(t, v)` → brush strokes per channel (object: a mark from note start to end; line: a channel's notes joined into a stepped line), plus `compareNotes` for the loop back.
- `music/midigpt.js`: loop notes ↔ MIDI-GPT score. Add a part (pitch mask from the scale and range; mono for line channels) or vary (remix, pitch mode: the rhythm stays, so objects keep their time and move in pitch). MIDI-GPT needs 4- or 8-bar windows, so shorter loops are tiled and the first loop is kept.
- `music/midi-file.js` (.mid read/write, round trip identical), `roll-editor.js` (editable roll).
- **Compose page**: map context (detected objects, faded), channel → what to paint (object/line, prompt, size in m, "finds as" class), composition (edit / import / export / copy map notes), MIDI-GPT, paint with a layout preview and a dry-run tile estimate, then re-detect and loop-back score. `/api/paint` takes `layers` and `dry_run`.
- End-to-end test (palisade_park, 1 bar): MIDI-GPT wrote 4 notes in 0.7 s → 10 tiles → painted plus detected in 255 s → car clusters painted where the notes map. Loop back 1/4.
- Finding: one-object-wide masks get filled with background texture, so object brushes are now ≥2.5× object size (min 12 m). After that the cars appear, but the detector often scores painted cars at 0.1–0.2 (below the 0.25 cut-off) and densely packed rows merge. **Next tuning**: a lower threshold for the loop-back check, any-vehicle matching, and the count of objects per note.

Paused here at the user's request; see "Future explorations" above.

## 2026-11-06 — Gradient masking for painting

Painted edits showed the brush outline and a grid of square tiles. Causes: a binary mask with a
3 px inward-only feather; each tile cut its whole square out of the mask, so the next tile started
on a straight edge; each tile had its own seed.

Now:
- **Change map instead of a mask** (`inpaint.change_map`): 1 inside the strokes, fading to 0
  over the "edge blend" distance outside them (default 4 m, set on Draw and Compose), with a
  slightly wobbly edge.
- **Differential diffusion on nino** (`deploy/inpaint-server/server.py`, `soft: true`): at each
  denoising step, pixels whose change value is below that step's threshold are reset to the
  original noised to that level. Centre = painted from scratch, edge = small changes that keep the
  original's structure. A colour match against the low-change ring hides the VAE colour shift.
- **Windowed tiles:** raised-cosine windows; a "remaining change" map makes later tiles repaint
  only what earlier ones faded out of. One seed for all tiles. No tile edge cuts the image.
- The inpaint server's code is now in the project; `deploy/nino.sh --inpaint` pushes and restarts it.

First test (a tree cluster on Palisade Park, 4 tiles, 149 s): no outline, no grid. Still to look
at: the regenerated ground is a bit smoother than the original texture (the 768 px round trip),
and padding for the fade means more tiles than before for small strokes.

## 2026-11-30 — Midpoint MVP: City Score

Midpoint demo due. Scope cut to one finished page, `web/city.html`: three preset cities, streets as
onsets, detection → notes, four styles. MIDI-GPT and painting are set aside (and `~/atlas` and
`~/inpaint-server` are no longer on nino; the laptop's `detect/.venv` was rebuilt).

Decisions: New York, Paris + a third city (Barcelona); streets = crossings + snap; styles Techno,
Ambient, Gamelan, Lo-fi; local only (static files, any web server).

- **Cities** (zoom 19, ~0.2 m/px): NYC East Village (NYS ITS orthoimagery via ArcGIS `/export`:
  `fetch_snapshot.py` now takes `{bbox}` and retries dropped connections), Paris Étoile (IGN),
  Barcelona Eixample (ICGC). Streets from `osm.py`, objects from `detect.py --tile 1024 --conf 0.15`.
  Found 1349 / 103 / 45 objects: Barcelona's street trees hide most cars; upscaling tiles made it worse.
- **`music/city.js`**: a style has "lanes" (lines along the sweep at fixed pitch-axis positions);
  every street crossing a lane is a hit (drum or pitched pulse; main roads accent). Objects → parts
  by class (cars = melody, trucks = bass, other = colour), pitch from the pitch axis, time snapped to
  the nearest street hit; capped per part, highest confidence first. Any scanner works; on a circle
  the lanes sit further out. Paris + orbit: the twelve avenues give an almost even pulse.
- **`music/styles.js`** (4 styles), **`outputs/city-synth.js`** (FM metals/keys, acid, pads, noise
  drums, convolution reverb), **`city-page.js`** (full-screen map, detections fade in in scan order,
  hits flash, bottom bar: play, city, style, sweep/orbit, toggles; `?city=&style=&scan=` in the URL).
- **`detect/export_city.py`** → `web/data/cities/` (2560 px JPEGs + city.json, 5.2 MB total).
- Tested headless: every control, play/stop, no console errors. Not yet listened to on speakers.
- One-page write-up draft: `MIDPOINT.md`.

## 2026-11-30 — City Score: regions, editing, publishing

The user's write-up covers detection, regions and inpainting, so the page now shows all three.
Decisions: inpainting runs on the **laptop** (nino has 3 GB free; not touched); the submitted link is
**GitHub Pages + run instructions** (static: playback and prepared edits; live painting locally).

- **Regions → contour part**: OSM parks/water + SegFormer land cover (forest, barren, water; buildings
  left out, they cover 34–46 % of these cities). `city.js` traces each region's top edge with
  `strokeRuns` (Draw page code) into one monophonic line; bigger regions win overlaps. New voices
  `lead`, `flute`. Regions glow while they sing.
- **Edit mode** (`city-page.js`, `detect/city_edit.py`, `/api/city/edit`, `/api/city/reset`): click the
  map (car / truck / pool; cars and trucks snap to the nearest street) or the roll (a note becomes an
  object where the scanner plays it) → paint (gradient-masked inpainting) → detect again in a 1024 px
  window at native scale → the found objects replace the old ones in that spot → `edit.jpg/json`,
  shown as Original / Edited. Found objects pulse on the map and are outlined in the roll.
- **Inpainting on the laptop**: `deploy/inpaint-local.sh` (fp16 files cast to fp32 where needed; it
  picked up the Mac's GPU via MPS), 512 px working size, 15 steps: ~85–100 s per object.
- Findings: on tree-lined Barcelona streets the first prompt painted more trees (nothing detected);
  a specific prompt + negative "trees, foliage…" + guidance 11 gave a car the detector found.
  Edits at the image border fail; clicks are now kept 3 % inside.
- `prepare_edits.py`: per city, a rising 4-car phrase + a truck along the default scanner, snapped to
  streets → the prepared edit for the static page.
- Publishing: `requirements.txt`, `run-local.sh`, root `index.html` → `web/city.html`, `.gitignore`
  (snapshot PNGs are rebuilt by `refetch.py`, which now takes names). ~310 MB of old test browser
  profiles/screenshots under `web/js` are ignored, not deleted.
- Prepared edits (`prepare_edits.py`, 37 tiles, ~35 min on the laptop): **New York** — all 5 new cars
  detected again (kept). **Paris** — the orbit placed spots on rooftops/plaza/trees, almost no visible
  change, nothing detected. **Barcelona** — red cars painted but below the detector's threshold. Both
  reset; only New York's edit is published. Strokes of one kind are painted as one group, so spread-out
  spots tile the whole bbox between them (11–14 tiles for 5 objects): paint each spot on its own next.
- Live editing from the published page: `server.py` answers CORS (incl. Chrome's private-network
  preflight) for `ALLOWED_ORIGINS`; the page probes its own server, then `http://localhost:8090`, and
  loads data + paints there. Safari blocks https → http://localhost, so it uses the localhost URL.
- Site: `deploy/site.sh` copies the static demo into the course site (iat806 repo),
  `projects/iat-806/final-project-midpoint/` (write-up, how to use, run instructions).
