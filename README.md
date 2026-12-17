# Map to Music

Explore the whole planet from above and listen to it: the land makes the soundscape, and what you can see on it plays the notes. Change the notes, and the land changes too.

`index.html`: a p5.js sketch of a satellite map that plays itself, and that you can edit to change the music.

- **Land → soundscape.** Water, trees, fields, bare ground, snow — whatever's under the map right now — blends into an ambient drone and texture that follows you as you pan and zoom.
- **What's visible → notes.** A sweep line moves across the screen; whatever it crosses on the map (a lake, a field, a road, a patch of forest) becomes a note, pitched by its height on screen and coloured by what it is.
- **Edit → listen → edit again.** `E` to add a note by clicking the land (something that belongs there appears — an island, a field, a lake, depending on what's nearby); `D` to erase a detected shape (fields, lakes, round pivot-irrigated circles — not roads, coastlines, or cities, which can't be erased); `C` lets a small model (ImprovRNN) continue the melody you started, adding more notes of its own; `U` undoes, `R` restores the original map. Keys `1`–`7` jump to saved places (Vancouver, Kansas, Egypt, Greece, BC, Tibet, Chicago).
- **Backend vs. frontend.** Per the assignment's rule, the backend (`engine/`) is AI-built; the frontend (`ui/`, p5.js) is written by hand.

### Published version (static)

**Demo:** https://iat806.paultriana.com/projects/iat-806/final-project/demo/
**Project page** (write-up, video, abstract): https://iat806.paultriana.com/projects/iat-806/final-project/

Pure static frontend — no server needed, everything runs against public tile APIs directly from the browser.

### Run locally

```bash
python3 -m http.server 8000     # → http://127.0.0.1:8000
```

---

Earlier prototypes, experiments and the full development history live on the `dev` branch.
