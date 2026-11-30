#!/usr/bin/env python3
"""Edit a City Score city: add objects to the map, then hear what changed.

An edit is {kind, x, y} (x, y in 0-1 image space), e.g. "car" at a spot on a street. Each kind is
painted into the full-resolution snapshot with the inpainting server, then the detector runs again
around the painted spots, so the music is rebuilt from what the detector actually finds there.
Edits accumulate in snapshots/<snapshot>_edit.png; the result is exported next to the city's data
as web/data/cities/<id>/edit.jpg + edit.json, which the page shows as "Edited". Those files are
static, so a prepared edit also works on the published (static) page.

    python city_edit.py nyc car 0.42 0.55 car 0.44 0.58    # same as the page's Paint button
    python city_edit.py nyc --reset
"""
import json
import os
import sys
import threading
import time

from PIL import Image

import detect
import export_city
import inpaint

Image.MAX_IMAGE_PIXELS = None
HERE = os.path.dirname(os.path.abspath(__file__))
SNAP = os.path.join(HERE, "snapshots")
CITIES = {c["id"]: c for c in export_city.CITIES}

# what each kind of edit paints, how big (metres; brushes need ~2.5x the object to come out), and
# which detector class should find it again
KINDS = {
    "car": {"prompt": "three cars parked on grey asphalt, car roofs seen from above", "size_m": 12, "finds": "small vehicle",
            "negative": "trees, foliage, tree canopy, greenery, roof, building"},
    "truck": {"prompt": "a large white box truck on grey asphalt road, seen from above", "size_m": 16, "finds": "large vehicle",
              "negative": "trees, foliage, tree canopy, greenery, roof, building"},
    "pool": {"prompt": "a bright blue rectangular swimming pool with clear water", "size_m": 14, "finds": "swimming pool",
             "negative": "trees, foliage, road, cars"},
}
NEGATIVE_BASE = "blurry, distorted, perspective view, oblique angle, text, watermark"
GUIDANCE = 11
WINDOW = 1024        # detection window around each edit, px at full resolution (the detector's native size)
_lock = threading.Lock()
_model = {}


def paths(city_id):
    c = CITIES.get(city_id)
    if not c:
        raise ValueError(f"unknown city {city_id!r}")
    base = os.path.join(SNAP, c["snapshot"])
    return c, base, base + "_edit"


def current(base, ebase):
    """The image and points edits build on: earlier edits if there are any, else the original."""
    src = ebase if os.path.exists(ebase + ".png") else base
    img = Image.open(src + ".png").convert("RGB")
    pts = json.load(open(src + ".points.json"))["points"]
    return img, pts


def model():
    if "yolo" not in _model:
        _model["yolo"] = detect.load_model(os.path.join(HERE, "weights", "yolo11s-obb.pt"))
    return _model["yolo"]


def redetect(img, pts, spots):
    """Detect again in a WINDOW around each painted spot. Inside the spot (the painted circle plus
    its soft edge) the old points are replaced by what the detector finds now."""
    W, H = img.size
    m, new = model(), []
    for (cx, cy, r) in spots:
        x0 = int(max(0, min(W - WINDOW, cx - WINDOW / 2))); y0 = int(max(0, min(H - WINDOW, cy - WINDOW / 2)))
        win = img.crop((x0, y0, min(W, x0 + WINDOW), min(H, y0 + WINDOW)))
        for p in detect.detect(m, win, conf=0.15, imgsz=WINDOW):
            px, py = x0 + p["x"] * win.width, y0 + p["y"] * win.height
            if (px - cx) ** 2 + (py - cy) ** 2 <= r * r:
                new.append({**p, "x": round(px / W, 4), "y": round(py / H, 4), "new": True})
    inside = lambda p: any((p["x"] * W - cx) ** 2 + (p["y"] * H - cy) ** 2 <= r * r for cx, cy, r in spots)
    return [p for p in pts if not inside(p)] + new, new


def edit(city_id, edits, steps=15, seed=None):
    """edits: [{kind, x, y}] -> summary (also writes the edited snapshot and the page's edit files)."""
    c, base, ebase = paths(city_id)
    edits = [e for e in edits if e.get("kind") in KINDS]
    if not edits:
        raise ValueError("add at least one object first")
    meta = json.load(open(base + ".json"))
    mpp = meta["metres_per_px"]
    t0 = time.time()
    with _lock:
        img, pts = current(base, ebase)
        W, H = img.size
        spots, tiles = [], 0
        for kind in KINDS:
            group = [e for e in edits if e["kind"] == kind]
            if not group:
                continue
            k = KINDS[kind]
            r_px = k["size_m"] / 2 / mpp
            strokes = [{"r": r_px / W, "pts": [[float(e["x"]), float(e["y"])]]} for e in group]
            img, info = inpaint.paint(img, strokes, k["prompt"], steps=steps, seed=seed, mpp=mpp, max_tiles=24,
                                      guidance=GUIDANCE, negative=f"{NEGATIVE_BASE}, {k['negative']}")
            tiles += info["tiles"]
            spots += [(float(e["x"]) * W, float(e["y"]) * H, r_px + inpaint.SOFT_M / mpp) for e in group]
        pts, new = redetect(img, pts, spots)
        img.save(ebase + ".png")
        doc = json.load(open(base + ".points.json"))
        doc["points"] = pts
        with open(ebase + ".points.json", "w") as f:
            json.dump(doc, f)
        history = (json.load(open(ebase + ".json")).get("edits", []) if os.path.exists(ebase + ".json") else []) + edits
        with open(ebase + ".json", "w") as f:
            json.dump({**meta, "image": os.path.basename(ebase) + ".png", "edits": history}, f, indent=1)
        export_city.export(c, src=ebase, prefix="edit")
    return {"city": city_id, "edits": len(history), "tiles": tiles, "found": new,
            "ms": round((time.time() - t0) * 1000)}


def reset(city_id):
    c, base, ebase = paths(city_id)
    for ext in (".png", ".points.json", ".json"):
        if os.path.exists(ebase + ext):
            os.remove(ebase + ext)
    out = os.path.join(export_city.OUT, c["id"])
    for f in ("edit.jpg", "edit.json"):
        if os.path.exists(os.path.join(out, f)):
            os.remove(os.path.join(out, f))
    export_city.write_index()
    return {"city": city_id, "reset": True}


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 2 and a[1] == "--reset":
        print(reset(a[0]))
    else:
        es = [{"kind": a[i], "x": float(a[i + 1]), "y": float(a[i + 2])} for i in range(1, len(a) - 2, 3)]
        print(json.dumps(edit(a[0], es), indent=1))
