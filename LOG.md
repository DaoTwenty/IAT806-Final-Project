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

## 2026-12-02 — v2: a world map in p5.js (data layer done)

- Restarted in p5.js (`v2/`, instance mode, ES modules, no build step). Car detection dropped: the
  music will come from land cover and OSM, which work at 10 m and cover the whole world.
- Map: own Web Mercator tile engine (`view.js`, `tiles.js`): drag, wheel/pinch zoom, double-click,
  parent tiles while loading, view in the URL (`#zoom/lat/lon`).
- Sources, all open, global and readable from a page (checked CORS for each):
  - Imagery: EOX Sentinel-2 cloudless 2024 (CC BY-NC-SA). 2016/2020–2025 also exist; kept 2024.
  - ESA WorldCover 2021 v200 via Planetary Computer mosaic tiles (raw class values, zoom 6+). The
    official Terrascope WMS/WMTS did not answer; the S3 COGs have no CORS. PC search ids stop working
    after a few minutes → re-register every 2 min and on 410.
  - Impact Observatory / Esri 10 m land cover via ImageServer `exportImage` (raw values,
    `rasterFunction: None`, year 2024).
  - OSM via OpenFreeMap vector tiles (OpenMapTiles schema): every layer — areas, roads by class,
    rail, ferries, waterways, boundaries, places, POIs, peaks, house numbers; names drawn on the map.
- One shared palette by meaning, so overlaid sources can be compared; fill/outline, opacity and
  per-class toggles per source.
- Inspector (click): imagery RGB; ESA class + Sentinel-1/-2 observation counts + % cloudy
  (`/point`, `input_quality`); Esri class for every year 2017–2025 (`getSamples`); every OSM feature
  at the point with all properties.
- Next: turn the data into music (symbolic notes, continuous controls, category → synthesis choices).

## 2026-12-02 — v2: sweeps and map → musical data (visual only)

- Output will be MIDI notes + CC and/or OSC to Max or Ableton; for now nothing is sent, the data is
  only shown (the old `bridge/osc_bridge.py` WebSocket → OSC can be reused later).
- Sweeps (`sweeps.js`): Linear (any angle; covers the view), Orbit (angle = time, radius = pitch),
  Journey (follow a road/river/railway picked on the map; OSM pieces joined across tiles by name;
  time = distance along it, pitch = left/right of it). Linear/Orbit follow the view (re-read
  ~0.5 s after it stops moving); Journey stays on its path.
- `sampler.js` reads every source on a T × P grid (default 64 steps × 24 rows): imagery RGB, ESA and
  Esri class, OSM area (+ building height), OSM lines through the cell, the most important OSM point.
  Lines and points are filtered by the cell size like a map's zoom levels (at ~600 m cells only
  major roads, rail, rivers, big places) — without it Paris at zoom 12 gave ~40,000 line notes.
- `music.js` — the user's four groups: per pitch over time (grids; notes: land melodies = top edge of
  each land kind, line crossings → GM drums per kind of line merged per row, points → notes with
  velocity from rank), all pitches over time (curves → CC 20+: land shares, brightness, saturation,
  greenness, diversity, edges, densities of roads/rail/rivers, building height, points, ESA = Esri),
  per pitch stationary (profiles per row, chord = row where each main land is strongest), global
  (scale from the most common land, root from longitude, tempo from road cells, place, peak, ...).
- Score window (`score.js`, second p5 sketch): piano roll with a chosen data grid behind the notes,
  note names + profiles in the margin, chord marks, curves with value at the playhead and CC number,
  and a side list: state, what sounds now (pitch, channel, velocity, source), global values. Notes
  sounding now are also drawn on the map with names.

## 2026-12-02 — v2: global values → OSC → Max drone

- Sweep/score set aside ("Sweep (draft)" button); the default bottom window is now **Global**: one
  value per view, from a 48 × 32 read of the visible map + point queries at the centre.
- 33 data values in 0-1 (`js/global.js` DATA): land shares (mean of ESA/Esri/OSM, ticks per source),
  image (brightness, contrast, saturation, greenness, warmth), pattern (diversity, fragmentation,
  dominance, ESA = Esri), streets & places (roads, major roads, rail, rivers, buildings, height,
  points, highest peak), where (latitude, |latitude|, longitude, zoom, size of view), data
  (Sentinel-2 looks, cloudiness at the centre; Esri land change 2017–2025 at 5 points).
- 8 drone controls by plain formulas (DRONE) + key (root from longitude, mode from the most common
  land), chord (root, fifth, third and colour tone), tempo (roads). Bars show the value and the range
  seen so far.
- `serve.py` replaces `python3 -m http.server`: serves the page and turns POST /osc into OSC UDP
  (standard library; the old bridge needed packages not installed here). Sends /map/* and /drone/*
  after every read and every 3 s. Checked with a UDP listener: 45 addresses arrive.
- `max/make_drone.py` (maxpylang) → `max/city_drone.maxpat` for Max 8: udpreceive 9000 → route;
  4 voices of paired detuned saws (upper two = richness), lores~ cutoff from brightness² with an
  LFO (movement), filtered noise (air), a bell once a bar (tempo, pulse), 4-tap feedback delay
  through onepole~ (reverb), ezdac~. maxpylang rejects `expr` and gives `tapout~` one outlet, so
  plain * / + boxes and four single taps. Not yet listened to in Max.
- More than a drone (same patch, `make_drone.py`): six new controls from the map — swells
  (water, trees, diversity), foley (roads, points, land change), rhythm (roads, rail), sparkle
  (brightness, snow, water), echo (rivers, water), grit (built-up, major roads, clouds). Layers:
  chord swells an octave up (tri~ → svf~ opening with the envelope, auto-pan) at random times;
  abstract rhythm at the tempo — glass ticks (noise bursts through reson~ on chord notes, by chance
  per 16th), a wooden pluck every 3rd 16th (sine + inharmonic partial, 3 against 4), a band-passed
  breath each bar — into a ping-pong echo (dotted 8th / dotted quarter); foley — falling-sine
  droplets and band-passed noise whooshes at random times and pan, high glints on chord notes,
  crackle (noise thresholded with >~), ring modulation of the drone at a wandering low frequency.
  Random timers are delay → random → delay loops, faster when the control is high. tanh~ before the
  master. 385 boxes; checked with maxpylang and a UDP listener, not yet listened to in Max.
- Rhythm was inaudible (narrow reson~ noise ticks, plucks at ~4 % level). Replaced with loud one-shot
  transients on a 16-step grid at the tempo: knock (falling sine 650–950 → 240 Hz + click, steps
  0 6 10), tick (9 ms band-passed noise 5.5–8.5 kHz, 8ths), rustle (high-passed noise, any 16th by
  chance), tink (two inharmonic sines ~2–2.5 kHz, steps 3 11), glass (chord note ×4 + ×2.76
  partial, step 14). Each hit by chance (rhythm raises it), random pitch and pan; one-shot level =
  0.35 + 0.65 × rhythm so it is always audible. Breath and ping-pong echo kept.

## 2026-12-02 — v2: fluid updates + five soundscapes

- Fluidity. Before: one read ~450 ms after the view stopped, waiting for tiles and 6 network point
  queries, one OSC burst, 2 s glides in Max. Now (`live.js`): read ~12×/s from loaded data only
  (`readGrid`, parents stand in for missing tiles, missing ones are requested), point queries in the
  background after 0.5 s rest, exponential smoothing (τ 250 ms) every frame, bars ~20×/s, OSC ~30×/s
  with only changed values (+ all every 2 s), hysteresis on key / mode / octave. Max glides 80 ms.
- Read cost 103 ms → 6–19 ms (page 10 → 47–61 fps; 60 fps while dragging): OSM areas rasterised once
  per tile (128², exact scanline fill, even-odd) instead of point-in-polygon per cell; lines and
  points indexed per tile, padding and scale with only what matters at that scale, and per segment.
- Sound. All places sounded alike because every layer played everywhere. Now five scenes,
  weights from the land (ocean = water + ½ wetland; forest = trees + ½ grass + ½ wetland; meadow =
  crops + ½ grass; desert = bare + snow; city = built + ½ roads), raised to 1.6 and normalised →
  /scene/*. Paris city 0.92, Sahara desert 0.90, Amazon forest 0.98, Kansas meadow 0.89.
  Patch rebuilt (`make_drone.py`, 880 boxes): ocean (surf from squared slow waves on pink noise,
  sub, whale glides, droplets), forest (gusting leaf wind, three-chirp bird calls, marimba),
  meadow (crickets, breeze), desert/ice (wandering resonant howl, sand grains, beating dune hum,
  long bells, glints), city (rumble + 60/120/180 Hz hum, Doppler-like car passes across the stereo,
  train clacks from /map/rail, crackle, ring mod, the one-shot rhythm — now only in the city — and a
  pump on the drone); drone quieter in ocean and desert; swells only in nature scenes.

## 2026-12-02 — v2: much faster map, altitude, a continuous soundscape, audio controls

- Map speed (profiled in headless Chrome): the big stalls (1–2.4 s) were GPU read-backs —
  `getImageData` on drawn tiles (6.4 s per load+drag). Now pixels are read once on a CPU canvas
  (`readPixels`): class tiles keep their numbers and are coloured with `putImageData`; imagery keeps a
  64 × 64 sample. OSM decoding moved to two Web Workers (`osm-worker.js`, `osm-schema.js`), which
  also build the area grid and label list; tiles are drawn with plain canvas paths within a 6 ms
  per-frame budget (deferred first draw); overlays load one zoom coarser (bias −1, drawn at 512 px:
  ¼ of the downloads); stale downloads are aborted; a ring around the view is prefetched when idle;
  the map redraws only when something changed; hover lookups ≤ 12/s; reads adapt to their cost.
  Draw ≈ 1 ms median while dragging. (Headless Chrome here capped all frames at 30 fps today.)
- Altitude: AWS Terrain Tiles (Terrarium, open, CORS) as a layer (tint or contour lines) and data:
  altitude, highest point, relief, steepness, ocean depth. Shown in the inspector.
- Line and point densities are scaled by cell size, so roads don't read as "city" when zoomed out.
- Continuous soundscape (`soundscape.js`) instead of five scene weights: 13 axes (wet, green, urban,
  open, height, rugged, cold, warm, wind, energy, depth, light, scale) blended from ~40 values; 34
  layer levels as formulas over the axes (/layer/*); 14 controls; mode by a weighted vote. Biomes
  emerge: Alps → horn, howl, bells, glints; Amazon → birds, cicadas; Paris → rumble, highway,
  rhythm, pump; Sahara → sand, dune, howl; Greenland → howl, glints, aurora. Presets are points in
  axis space (solo) and "sounds like" = nearest presets.
- Sound panel: solo a biome preset, a trim per axis, tempo ×, event density, response, mix levels.
  Transport in the Global bar: Play / Stop (space), volume, mute, freeze.
- Max (`make_drone.py`, 1515 boxes): mix buses (drone, swells, ambience, events, rhythm, texture,
  weather) × /mix/*, reverb × /mix/reverb, master × volume × play (0.4 s fade), tape wobble; new
  layers: rain + thunder (cloudiness), mountain horn with canyon echo, aurora, cicadas, babbling
  stream, crowd murmur, highway wash, tower comb resonance, glitch stutters; every layer's level
  from /layer/<name>.

## 2026-12-02 — v2: notes from the map (OSC + MIDI)

- `notes.js` (clean rules, replacing the messy sweep notes): a linear or orbit sweep over the
  visible map, 32 steps × 14 rows in the soundscape's key and mode. A note starts when the playhead
  ENTERS something: melody = the top boundary between kinds of land (new note when it moves, held,
  re-struck after 8 steps), bass = the lowest boundary on 8ths, arp = places / peaks / POIs entering
  (≤ 2 per step, velocity by rank), hits = roads / rail / rivers / boundaries entering the column
  (a feature counts once, not per row: a diagonal road is one hit; ≤ 2 kinds per step).
- `sequencer.js`: own 4 ms clock at the soundscape tempo (16ths), re-plans with readGrid when the
  view / data / key changes; sends /note/melody|bass|arp (pitch vel ms), /note/perc (sound vel),
  /note/step; optional Web MIDI out (channels 1, 2, 3, 10) with exact note-offs; draws the sweep
  and sounding notes on its own overlay canvas (the map stays lazily drawn).
- Notes column (`notes-view.js`): on/off, sweep, rhythm source (map crossings / random / both),
  MIDI output, live piano roll. Paris: 126 ms steps, busy; Amazon: 236 ms, sparse.
- Max: melody (sine ↔ saw by urban axis, glass partial by cold, through the drone's filter), bass,
  bell arp with dotted-8th echo, seven map-triggered hits, all on a new `notes` bus (/mix/notes);
  /rhythm/source starts or stops the random patterns; makenote → noteout 1/2/3 (noteout boxes
  added to the JSON since maxpylang doesn't know noteout). 1689 boxes.
- "Bad piano": Max's noteout boxes with no port chosen go to macOS's built-in GM synth (piano), which
  plays even with Max's audio off. Now: MIDI out from Max is gated (/midi/max, "Also MIDI from Max" on
  the page, off by default); the patch starts Max's audio itself (loadbang → "; dsp start"); note
  voices made to sit over the ambient — melody a soft triangle/sine lead (70 ms attack, 1.4 s release,
  vibrato, more reverb, quieter), warmer quieter bass, softer longer bells, hits at half level, notes
  bus 0.7 by default; melody on 8ths, arp ≤ 1 per step.
- Max console "times~: outlet_add: already in table": to_out() connected a mono signal (L is R) to
  its reverb send twice (11 cords). Now once, and the build drops any duplicate cord.

## 2026-12-07 — The sound moves into the page (Pd + WebPd), and a sound atlas

- Why: Max isn't free, and the professor may not have it. The engine is now a vanilla Pure Data patch,
  compiled to JavaScript by WebPd, so the page makes the sound itself: no install, no Max.
- `pd/make_city.py` (+ `blocks.py`, `instruments.py`) writes `city-engine.pd` and `city.pd` (the same
  engine for desktop Pd, OSC on UDP 9000). Build: `python3 make_city.py`, then in `pd/web`:
  `npm i --ignore-scripts`, `node build.mjs` → `audio/city-worklet.js`.
- WebPd's own output ran at 0.27× real time. `compile.mjs` splits it into one loop per section, lets
  silent sections sleep and replaces a few objects (osc~, phasor~, vcf~, delays, line~, vline~).
- Dropped: MIDI out from the patch (the page has Web MIDI). The Max patch still works with "Send OSC"
  ticked, for the first 34 layers.
- 42 new layers (76 in all): bronze, strings, voices, signals, machines, animals, harbour. Microtonal
  scales, effects: underwater, radio, crush, drift, chop, echo, shimmer. Levels set by measurement
  (`measure.mjs` → `gains.txt`), not by ear yet.
- Map: a Palette menu (`palettes.js`) chooses which instruments play; the map still sets the levels.
- `catalogue.html` (Sound atlas): 183 scenes from `js/scenes.js`, played live; blend, drift, effects.
  `pd/web/atlas.mjs` renders them offline for the spectrograms and the loudness trim.
- Rare sounds (gongs, wolves, horn…) also play about a second after their layer comes up.
- Calmer (it was too chaotic): palettes now merge instead of stacking. `palettes.js` keeps a share per
  palette (they add up to 100 %): follow the map (cities → machines, deserts → signals, cold or high →
  voices, warm wet or steep → ritual, fields → old radio, open water → submerged), glide to one palette
  (Merge time), or your own mix. "Everything at once" is gone.
- `focus.js`: "Layers at once" (6 by default): the strongest beds, one pulse and a few events; the rest
  fade out. Map hits and arp keep to the 8ths when few layers may play. Vancouver: 40 layers → 6.
- One clock: every rhythm in the patch had its own metro and slipped after tempo changes. Now they all
  follow `step`, from the page's sequencer when it runs; its notes carry a time (80 ms ahead), so no wobble.
- Crackle −10 dB. `serve.py --tailscale`: HTTPS on the tailnet address (`tailscale serve` keeps no
  config on this laptop).
- The catalogue was only a listening check and is finished: no link from the map any more (files kept).
  The map is the project.
- Bug: the page's messages never reached the engine (`e.data.at` exists on every array), so it stayed on its
  opening coast preset. Fixed, and checked on the real output: mute, stop, notes, palettes, places.
- Air slider (`focus.js`, 0.65): one long tone at a time, long sounds quieter and coming and going with
  rests, less reverb, gentler filter sweeps.
- Acid line out of the map (it clashed with the notes); cities get `works`: dragged metal and far knocks,
  no pitch. Dub, heartbeat and neon lower. Layers at once 4, Air 0.75, every layer rests now and then;
  melody and bass move on the beat, hits and arp take turns (with fewer than 6 layers).
- Notes 6 dB quieter and shorter. Noise sounds (wind, surf, rain, traffic, insects) 10 dB down, silent about
  half the time, and the ambience and weather buses low-passed at 2.2 kHz: it was constant white noise.
- That was too empty: Layers at once 8, Air 0.4; the tone and the pulse only dip instead of resting, events never rest.
- Notes rebuilt: one visible shape = one note (`shapes.js`, `notes.js`): patches of land cover that are whole on
  screen and stand out in the imagery (buildings up close); outlined on the map, lit while they sound. A soft
  instrument per kind of land. Big roads, rivers and rail: a hit at the middle of the visible stretch.
- `distance.js`: animals and street sounds only from about zoom 9 in, surf, forests and traffic from about zoom 6;
  from space: drones, voices, signals. Dry 'grass' in red or brown imagery counts as bare (the Outback is a desert).
- Groups with instruments +6 dB, noise sounds lowered to match.

## 2026-12-07 — Look: weather and light

Direction: an ambient, abstract exploration of geography as a musical space. Less interface, more land.
- `menus.js`: Map layers and Sound can each be hidden, or everything (H, "Only the map"; small screens start so).
- `clouds.js`: drifting clouds over tiles that have not loaded (and beyond the poles); they part as the land arrives.
- `light.js`: the sweep is a soft band of light; a shape glows in its kind's colour and sends out a ring when it
  sounds; light runs along roads and rivers. Waiting shapes show only a faint edge.
- Natural imagery by default (land-cover colours off), slightly muted; quieter colours and menus. Draft sweep button hidden.

## 2026-12-07 — Notes from what you can really see

- Measured how much each kind of map feature differs from its surroundings in the satellite image (12 places, 3
  zooms; some tiles failed to load). Rock, sand, ice, ponds, runways and city parks often stand out. National parks (10%), town
  labels, peaks and railways (0-4%) do not. So no note comes from a label alone: `visible.js` checks each one.
- `eyes.js` / `eyes-worker.js`: reads the image itself, in a worker, for circles (pivot-irrigated fields, Hough
  transform) and clean patches of one colour (fields, salt pans).
- `paths.js`: roads and rivers as continuous paths. Each is a phrase that follows its path, so a road that climbs
  on the screen climbs in pitch; a ring road splits into two voices that part and meet. Also coasts and the edges
  of snow, forest and desert. No roads below zoom 8.5: they cannot be seen.
- Cities from zoom 3.5 to 10.5: the built-up outline around each city's point. Runways and bridges are bells.
- Loop: 16 bars instead of 4 (8 to 64 in the Notes column). Five notes of the scale, none a semitone apart.
- `light.js`: nothing is outlined; things glow, blurred, only while they sound. City and river names appear too.

## Notes change the map (2026-12-07)
- New "Edit notes" window (`v2/js/compose.js`): a strip as wide as the map, each note under the thing that plays it. Click = a note, drag sideways = a longer one, draw a line = a phrase, Delete = take it off the map.
- Adding (`transplant.js`): the land there and the nearby notes choose the kind of thing. A real one is copied, tinted and softly blended. It comes from the view, or from a library of 174 real things (`library.js`) whose surroundings look most alike. It only stays if the map's own visibility test can see it. Roads and rivers are drawn, not copied.
- Deleting (`erase.js`, `erase-worker.js`): MI-GAN fills the hole in the browser (about 33 MB, downloaded once; on the processor, 4-5 s per picture here). Compared with Moebius (1.24 GB, about 2 minutes) and LaMa (37 MB, left a ghost). Examples in `experiments/note-to-map/`.
- Changes stay in place on the map and are kept in the browser (`edits.js`). Undo and "Restore the map".
- Tested in headless Chrome: added things play at the asked time and height; undo, reload, erasing a field, a road and a river work.
- Rough: an erased river leaves some smudges and uncovers other notes; coasts can't be erased; adding needs the linear sweep; the MI-GAN file used is labelled GPL-3.0.
- Fix: deleting could sit on "Erasing…" while a second, silent download ran. Now processor only, every step shows its progress, and it gives up after a minute without news. Coasts and land edges say they can't be erased; an erased island becomes sea.
- **Continue** (`melody.js`, `melody-worker.js`): ImprovRNN from Magenta.js (6 MB, in the browser, on the processor) goes on from your notes, or from the map's own, over the map's root chord. The answer is snapped to the map's rows, four times slower than the model writes, and each note becomes a thing on the map. One undo takes back the whole answer. Chosen as the quickest; MIDI-GPT `yellow_small` (82 MB, about 21 MB in 8-bit) is the next candidate.

## 2026-12-09 — The final build: backend from AI, frontend by hand
- Rule from the professor: AI may do the backend; the frontend must be written by me.
- `final/engine/`: the prototype's backend modules, unchanged, behind one `Engine` class (`index.js`): `tiles`, `read`, `play`, `follow`, `addNote`, `addPhrase`, `deleteNote`, `continue`, `undo`, `restore`. Contract in `final/engine/README.md`; `engine/test.html` checks every method (all ok).
- My frontend (p5.js, classes): `App`, `MapView`, `MapLayer`, `Playhead`, `Glow`, `NoteStrip`, `Toolbar`. Order: map → read notes → playhead + sound (minimum demo) → glow → note strip → buttons.

## 2026-12-17 — Fewer engine files, less dead code
- `notes.js` rewritten to match my own style (snake_case, explicit if/else, short comments); every `STREAMS` entry now has a `label`.
- `final/engine/`: merged every lib file with exactly one caller into that caller (`engine.js`, `live.js`, `erase.js`, `melody.js` → `index.js`; `class-tiles.js` → `sources.js`; `eyes.js` → `shapes.js`; `palettes.js` → `soundscape.js`; `sampler.js` → `global.js`), fixing the Worker/Worklet relative paths that moved along with them. Left `library.js` (pure data), the 4 Worker scripts, and anything with 2+ callers alone. 32 lib files → 24.
- Removed genuinely dead code found by checking every export's callers: `sampleGrid` (`global.js`, the "wait for every tile" grid reader — only `readGrid` is ever called), `offIn` (`soundscape.js`), `fetchImage` (`tiles.js`), and the whole unused Orbit/Journey sweep path (`OrbitSweep`, `JourneySweep`, `drawSweep` in `sweeps.js`, the `is_orbit` branches in `notes.js`, the dead `notes.sweep` option) — the engine only ever builds a `LinearSweep`. Also dropped `toMusic` (`music.js`, ~180 lines): a full land/line/point → grids/curves/profiles mapper for an old "score window" debug view that doesn't exist in `final/ui`; took its now-unused land/channel/drum tables with it. Narrowed a handful of other exports (`TILE`, `ORDER`, `ALL`, `PALETTES`, `CONTROLS`, `ClassTiles`, `toP5Image`, `drawEdits`) to module-private since nothing outside their file used them.
- Verified behaviour unchanged after each step: `node --check` on every touched file, plus a live reload over Tailscale checking the console (no errors) and the debug globals (`window.cityLive.sent.size`, `.drone.mix`, `window.cityEyes`) still populate correctly.

## 2026-12-17 — Redid the demo video for final submission
- Old video (`video/map-to-music-demo.mp4`, 98s) replaced with a new 53s cut: Vancouver explore, BC mountains, a Greece add-note/continue/delete sequence, a new Tibet "plain of lakes" add/continue/delete sequence, and a new Chicago/Midwest explore beat, title and closing cards. Old files kept in `video/old/`, not deleted.
- Made with headless Chrome via Playwright (no OS screen recording available on this machine): Playwright's own `recordVideo` for picture, and an in-page `AudioContext`/`MediaRecorder` tap (patches `window.AudioContext` to fork the graph to a `MediaStreamDestination`) for sound — avoids needing any macOS screen/mic permissions. Muxed with a fixed ~2.4s audio offset (audio only starts once the page's `AudioContext` is created, on first click).
- Two new `places.js` entries added for the video: "Lakes on the Tibetan Plateau" and "Chicago and the Midwest" (mode hint updated from "1–5 places" to "1–7 places").
- Found the delete/erase feature only recognizes detected natural shapes (circular pivot fields, clean colour patches, lakes) — not cities or rectangular farm grids. Confirmed by probing: no glow anywhere over Chicago or the Midwest farmland at any zoom. So "erase Chicago" (the original plan) isn't possible; that scene is explore-only instead.
- Fixed two click-targeting bugs from the first draft (found via frame-by-frame QA): a delete click could land on a coastline ("can't be erased") or miss a just-generated note's actual position and hit something else nearby. Both fixed with a retry helper that reads `hud.message` and tries nearby offsets until it gets a real erase, not a "nothing here"/"can't be erased".
