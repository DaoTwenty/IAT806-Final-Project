#!/usr/bin/env python3
"""Export snapshots for the City Score page (web/city.html) as static files.

For each city: web/data/cities/<id>/image.jpg (downscaled), city.json (detected objects and
street centre lines, all in 0-1 image space), plus web/data/cities/index.json listing them.

    python export_city.py            # the cities in CITIES below
"""
import json
import os

from PIL import Image

Image.MAX_IMAGE_PIXELS = None
HERE = os.path.dirname(os.path.abspath(__file__))
SNAP = os.path.join(HERE, "snapshots")
OUT = os.path.join(HERE, "..", "web", "data", "cities")
LONG = 2560          # long side of the exported image
MIN_CONF = 0.15
STREETS = {"Street", "Main road"}
# regions that sing (melodic contours): green and water, from OpenStreetMap and the land-cover model
REGIONS_OSM = {"Park": "park", "Water": "water", "Pitch": "park"}
REGIONS_LC = {"Forest": "trees", "Water": "water", "Barren": "open ground", "Agricultural": "open ground"}
MIN_REGION = 0.0008      # fraction of the image

CITIES = [
    {"id": "nyc", "snapshot": "nyc_east_village", "label": "New York",
     "place": "East Village, Manhattan · around Tompkins Square Park", "scanner": "sweep"},
    {"id": "paris", "snapshot": "paris_etoile", "label": "Paris",
     "place": "Place Charles-de-Gaulle (Étoile) · twelve avenues", "scanner": "orbit"},
    {"id": "barcelona", "snapshot": "barcelona_eixample", "label": "Barcelona",
     "place": "Eixample · Cerdà's grid", "scanner": "sweep"},
]


def r4(v):
    return round(v, 4)


def export(c, src=None, prefix=None):
    """Write <prefix or image/city>.jpg/.json for one city. src: a different image + points to export
    (an edited copy, see city_edit.py); streets and regions always come from the original place."""
    base = os.path.join(SNAP, c["snapshot"])
    src = src or base
    meta = json.load(open(base + ".json"))
    pts = json.load(open(src + ".points.json"))["points"] if os.path.exists(src + ".points.json") else []
    osm = json.load(open(base + ".osm.json"))
    out = os.path.join(OUT, c["id"])
    os.makedirs(out, exist_ok=True)

    img = Image.open(src + ".png").convert("RGB")
    img.thumbnail((LONG, LONG), Image.LANCZOS)
    img.save(os.path.join(out, (prefix or "image") + ".jpg"), quality=84, optimize=True, progressive=True)

    points = [{"cls": p["cls"], "conf": round(p["conf"], 3), "x": r4(p["x"]), "y": r4(p["y"]), **({"new": True} if p.get("new") else {})}
              for p in pts if p["conf"] >= MIN_CONF]
    streets = [{"cls": s["cls"], "pts": [[r4(x), r4(y)] for x, y in s["pts"]]}
               for s in osm["shapes"] if s.get("kind") == "line" and s["cls"] in STREETS]
    regions = []
    for kind, path, table in (("map", base + ".osm.json", REGIONS_OSM), ("detected", base + ".shapes.json", REGIONS_LC)):
        if not os.path.exists(path):
            continue
        for r in json.load(open(path))["shapes"]:
            if r.get("kind") == "area" and r["cls"] in table and r.get("size", 0) >= MIN_REGION:
                regions.append({"cls": table[r["cls"]], "src": kind, "size": round(r["size"], 4),
                                "pts": [[r4(x), r4(y)] for x, y in r["pts"]]})
    regions.sort(key=lambda r: -r["size"])
    data = {"w": meta["width"], "h": meta["height"], "metres_per_px": meta["metres_per_px"],
            "bbox": meta["bbox"], "points": points, "streets": streets, "regions": regions}
    if prefix:
        data["edits"] = json.load(open(src + ".json")).get("edits", []) if os.path.exists(src + ".json") else []
    with open(os.path.join(out, (prefix or "city") + ".json"), "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print(f"{c['id']:10s} {prefix or 'original'}: {len(points)} objects, {len(streets)} streets, {len(regions)} regions, image {img.width}x{img.height}")
    write_index()


def write_index():
    """index.json: the cities that have been exported, and whether each has an edited version."""
    index = []
    for c in CITIES:
        base = os.path.join(SNAP, c["snapshot"])
        out = os.path.join(OUT, c["id"])
        if not os.path.exists(os.path.join(out, "city.json")):
            continue
        meta = json.load(open(base + ".json"))
        credit = (f"Imagery: {meta.get('attribution', '')} ({meta.get('license', '')}) · Streets, parks: © OpenStreetMap "
                  f"contributors · Objects: YOLO11-OBB (DOTA) · Land cover: SegFormer (LoveDA) · Edits: Stable Diffusion inpainting")
        index.append({k: c[k] for k in ("id", "label", "place", "scanner")} |
                     {"credit": credit, "edited": os.path.exists(os.path.join(out, "edit.json"))})
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "index.json"), "w") as f:
        json.dump(index, f, indent=1, ensure_ascii=False)


def main():
    for c in CITIES:
        if not os.path.exists(os.path.join(SNAP, c["snapshot"] + ".osm.json")):
            print(f"{c['id']:10s} skipped: no streets yet (run osm.py)")
            continue
        export(c)
        if os.path.exists(os.path.join(SNAP, c["snapshot"] + "_edit.png")):
            export(c, src=os.path.join(SNAP, c["snapshot"] + "_edit"), prefix="edit")


if __name__ == "__main__":
    main()
