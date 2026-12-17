# Engine: the backend of Map to Music

Everything you see and touch (the map on screen, the playhead, the glow, the note strip, the buttons) is the sketch's job. The engine only does the backend work:

- loads the satellite tiles
- reads the map and turns what it sees into notes
- makes the sound
- changes the land when notes change

It was built with AI, from the AI-made prototype (`../../v2`). The modules in `lib/` are that prototype's code, unchanged. `index.js` puts one class in front of them.

## Run

```
cd final-project/final
python3 -m http.server 8000
```

- Open http://127.0.0.1:8000/engine/test.html and click once. Every line should say `ok` within about a minute.
- Your own page goes in `final/` next to `engine/`, for example `final/index.html` and `final/sketch/*.js`.

## Use

```js
import { Engine } from './engine/index.js';
const engine = new Engine();
```

**Modules and p5.** In a `<script type="module">`, functions are not global, so p5's global mode won't find `setup` and `draw`. Either assign them to `window`, or use p5's instance mode.

## A view

Every method takes a **view**, a plain object your sketch keeps:

```
{ lon, lat, zoom, width, height }     // width, height: the canvas in pixels
```

At zoom `z`, the whole world is `256 × 2^z` pixels wide.

**World coordinates** go from 0 to 1 across the Earth, as on every web map (Web Mercator):

- `x = (lon + 180) / 360`
- `y = 0.5 − ln((1 + sin φ) / (1 − sin φ)) / (4π)`, with φ the latitude in radians; `y = 0` is the top

A point's screen position is `(x − centreX) × worldPixels + width / 2`, and the same for y. Outlines are in world coordinates, so your MapView converts them. Near the date line an x may be just above 1 or below 0, which is fine.

## Methods

| Method | Returns | Use |
|---|---|---|
| `start()` | Promise | Turns sound on. Call it from a click or a key; browsers block sound before one. |
| `playing` | true / false | Whether the sound is running. |
| `follow(view)` | nothing | The soundscape (drones, textures, tempo) follows the map. Call it every frame. |
| `tiles(view)` | `[{ img, sx, sy, sw, sh, x, y, w, h }]` | The pictures to draw, back to front: the satellite tiles, then the changes made to the land. Call it every frame. It also loads what is missing. Draw each with `drawingContext.drawImage(t.img, t.sx, t.sy, t.sw, t.sh, t.x, t.y, t.w, t.h)`. |
| `read(view)` | Promise `{ notes, tempo, key, loopSeconds, steps }` | Reads the map. Call it once the view stops moving, about 0.5 s after the last drag or zoom. It waits for the data, so it takes up to a few seconds. Read again after any change. |
| `play(note)` | nothing | Sounds one note now. |
| `guess(view, spot)` | text, e.g. `"a lake"` | What a new note there would become. |
| `addNote(view, spot)` | Promise `{ word, from }` or `null` | Something that plays a new note appears on the map. `null` if nothing fits. Takes about 2–3 s. |
| `addPhrase(view, [{ t, row }, …])` | Promise `{ word }` or `null` | A line of points, left to right, becomes a road or a river. |
| `deleteNote(view, note, onStatus)` | Promise `'erased'` or `'removed'` | Takes a note's thing off the map. Only when `note.canErase`. The first time, it downloads the eraser (about 33 MB); `onStatus(text)` reports progress. Takes about 5 s. |
| `continue(view, onPlan)` | Promise `[{ t, row, length, word } or null]` | A small model continues the melody, and the map changes to play it. `onPlan(notes)` comes first, with the notes it chose, so you can show them while they arrive. |
| `undo()` | true / false | Takes back the last change. A whole `continue()` answer counts as one. |
| `restore()` | nothing | Removes all changes. |
| `changes` | number | How many changes are on the map. They are kept in this browser between visits. |

A **spot** is `{ t, row, length }`:

- `t`: 0–1 across the screen, left to right
- `row`: 0–14, from bottom to top
- `length`: 0–1, or 0 to let the map choose

## A note (from `read`)

| Field | Meaning |
|---|---|
| `t` | When, 0–1 across the screen: the playhead reaches it at `t × loopSeconds`. |
| `length` | How long, 0–1 of the loop. |
| `row` | 0–14, height on the screen and in pitch (`ROWS` = 15). |
| `pitch`, `name` | The MIDI note, and its name, e.g. `C♯5`. |
| `velocity` | How loud, 0–127. |
| `kind` | `water`, `trees`, `fields`, `town`, `bare`, `snow`, `circle`, `place`, `road`, `flow` (rivers and coasts), `edge`. |
| `color` | A colour for that kind. |
| `label` | What it is, in words, e.g. `"a lake"` or a river's name. |
| `outline` | Its shape in world coordinates, `[[x, y], …]`. A closed loop for a shape; for a road or river, the piece of it this note plays. |
| `line` | true for roads, rivers, coasts and edges. |
| `canErase`, `added` | Whether it can be deleted, and whether you added it. |
| `id`, `raw` | For the engine; don't change them. |

Notes in one reading are in no particular order. One loop is `steps` 16th notes (256 = 16 bars), at `tempo` beats per minute, so `loopSeconds` long.

## What is inside

| File | Does |
|---|---|
| `index.js` | The one `Engine` class: the sound engine (a Pure Data patch compiled for the browser by WebPd, `audio/city-worklet.js`) and the orchestration for reading, editing, erasing and continuing |
| `lib/view.js` | The map view: world-coordinate math (Web Mercator), shared by the engine and the sketch's own `MapView` |
| `lib/sources.js`, `tiles.js`, `vector-tiles.js`, `elevation-tiles.js`, `osm-schema.js`, `osm-worker.js` | Satellite imagery (EOX Sentinel-2), land cover (ESA, Esri), OpenStreetMap vector tiles (decoded off the main thread), elevation |
| `lib/shapes.js`, `paths.js`, `eyes-worker.js`, `visible.js` | What can be seen: shapes, roads, rivers, round fields (circles found off the main thread by `eyes-worker.js`) |
| `lib/notes.js`, `music.js`, `sweeps.js` | Shapes and lines become notes, read along a `LinearSweep` |
| `lib/global.js`, `soundscape.js`, `focus.js`, `distance.js` | The land becomes the soundscape |
| `lib/palette.js` | One colour per kind of thing, shared by every source |
| `lib/edits.js`, `transplant.js`, `library.js` | Adding things to the land, kept in the browser |
| `lib/erase-worker.js` | Erasing (MI-GAN), off the main thread |
| `lib/melody-worker.js` | Continuing melodies (ImprovRNN, Magenta.js), off the main thread |

Credits: imagery from Sentinel-2 cloudless 2024 by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024), CC BY-NC-SA 4.0. Land cover: ESA WorldCover 2021, CC BY 4.0; Impact Observatory, Microsoft and Esri, CC BY 4.0. Map data: © OpenStreetMap contributors, tiles by OpenFreeMap.
