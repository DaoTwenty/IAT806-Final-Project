#!/usr/bin/env python3
"""Detect objects in an image and write them as points.

Works with oriented-box models (DOTA aerial weights, e.g. yolo11s-obb.pt) and regular
box models (COCO weights, e.g. yolo11s.pt), so one module serves both the satellite source
and the any-image source. Output schema (the contract every scanner reads):

    {
      "image": "valenzuela.png", "width": 1848, "height": 1270,
      "model": "yolo11s-obb.pt", "params": {"conf": 0.05, "tile": 1024, ...},
      "points": [ { "cls": "small vehicle", "conf": 0.71, "x": 0.4123, "y": 0.6631 }, ... ]
    }

x, y are the object's centre, normalised 0-1 in image space (origin top-left).

    python detect.py snapshots/valenzuela.png --model weights/yolo11s-obb.pt --tile 1024
"""
import argparse
import json
import os

import numpy as np
from PIL import Image, ImageDraw
from ultralytics import YOLO


DEVICE = os.environ.get("ATLAS_DEVICE") or None   # e.g. "mps" on the Mac mini; None = library default


def load_model(path):
    return YOLO(path)


def centres(result):
    """(cx, cy, cls_id, conf) in pixels for an obb or a box result."""
    det = result.obb if result.obb is not None else result.boxes
    if det is None or len(det) == 0:
        return np.zeros((0, 4))
    xy = det.xywhr[:, :2] if result.obb is not None else det.xywh[:, :2]
    return np.column_stack([xy.cpu().numpy(), det.cls.cpu().numpy(), det.conf.cpu().numpy()])


def run(model, img, conf, imgsz, tile, overlap):
    """Whole image in one pass, or overlapping tiles merged back (helps small objects)."""
    if not tile:
        return centres(model.predict(img, conf=conf, imgsz=imgsz, verbose=False, device=DEVICE)[0])
    W, H = img.size
    step = int(tile * (1 - overlap))
    xs = list(range(0, max(W - tile, 0) + 1, step)) or [0]
    ys = list(range(0, max(H - tile, 0) + 1, step)) or [0]
    if xs[-1] + tile < W: xs.append(W - tile)
    if ys[-1] + tile < H: ys.append(H - tile)
    found = []
    for y0 in ys:
        for x0 in xs:
            crop = img.crop((x0, y0, min(x0 + tile, W), min(y0 + tile, H)))
            c = centres(model.predict(crop, conf=conf, imgsz=tile, verbose=False, device=DEVICE)[0])
            if len(c):
                c[:, 0] += x0; c[:, 1] += y0
                found.append(c)
    if not found:
        return np.zeros((0, 4))
    return dedupe(np.vstack(found), radius=tile * 0.02)


def dedupe(c, radius):
    """Drop same-class centres closer than `radius` px (tile overlaps), keeping the most confident."""
    keep = []
    for i in np.argsort(-c[:, 3]):
        if all(c[i, 2] != c[j, 2] or np.hypot(*(c[i, :2] - c[j, :2])) > radius for j in keep):
            keep.append(i)
    return c[keep]


def detect(model, img, conf=0.25, imgsz=1024, tile=0, overlap=0.2):
    """PIL image -> list of {cls, conf, x, y} points (x, y normalised 0-1)."""
    c = run(model, img, conf, imgsz, tile, overlap)
    pts = [{"cls": model.names[int(k)], "conf": round(float(p), 3),
            "x": round(float(x) / img.width, 4), "y": round(float(y) / img.height, 4)}
           for x, y, k, p in c]
    pts.sort(key=lambda p: (p["x"], p["y"]))
    return pts


def points_doc(image_name, img, model_name, pts, **params):
    return {"image": image_name, "width": img.width, "height": img.height,
            "model": model_name, "params": params, "points": pts}


def save(doc, img, base):
    """Write <base>.points.json and the <base>.preview.jpg debug overlay."""
    with open(base + ".points.json", "w") as f:
        json.dump(doc, f, indent=1)
    preview(img, doc["points"], base + ".preview.jpg")


def preview(img, pts, path):
    """Debug overlay: a dot per point, coloured by class (at most 2048 px, it's only for looking)."""
    out = img.convert("RGB").copy()
    out.thumbnail((2048, 2048))
    d = ImageDraw.Draw(out)
    palette = [(255, 80, 80), (80, 200, 255), (255, 210, 60), (120, 255, 120), (230, 120, 255),
               (255, 150, 60), (60, 255, 220), (255, 255, 255)]
    classes = sorted({p["cls"] for p in pts})
    r = max(5, out.width // 150)
    for p in pts:
        col = palette[classes.index(p["cls"]) % len(palette)]
        x, y = p["x"] * out.width, p["y"] * out.height
        d.ellipse((x - r, y - r, x + r, y + r), fill=col, outline=(0, 0, 0), width=max(1, r // 4))
    for i, c in enumerate(classes):  # legend
        d.rectangle((10, 10 + 3 * r * i, 10 + 2 * r, 10 + 2 * r + 3 * r * i), fill=palette[i % len(palette)])
        d.text((20 + 2 * r, 10 + 3 * r * i), c, fill=(255, 255, 255), font_size=2 * r)
    out.save(path, quality=85)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("--model", default="weights/yolo11s-obb.pt", help="DOTA obb weights, or COCO e.g. yolo11s.pt")
    ap.add_argument("--conf", type=float, default=0.25)
    ap.add_argument("--imgsz", type=int, default=1024, help="inference size when not tiling")
    ap.add_argument("--tile", type=int, default=0, help="tile size in px (0 = whole image)")
    ap.add_argument("--overlap", type=float, default=0.2)
    ap.add_argument("--out", help="output base path (default: next to the image)")
    args = ap.parse_args()

    model = load_model(args.model)
    img = Image.open(args.image).convert("RGB")
    pts = detect(model, img, args.conf, args.imgsz, args.tile, args.overlap)
    base = args.out.removesuffix(".json").removesuffix(".points") if args.out \
        else os.path.splitext(args.image)[0]
    doc = points_doc(os.path.basename(args.image), img, os.path.basename(args.model), pts,
                     conf=args.conf, imgsz=args.imgsz, tile=args.tile, overlap=args.overlap)
    save(doc, img, base)

    counts = {}
    for p in pts:
        counts[p["cls"]] = counts.get(p["cls"], 0) + 1
    print(f"{len(pts)} points -> {base}.points.json")
    for k, v in sorted(counts.items(), key=lambda kv: -kv[1]):
        print(f"  {v:4d}  {k}")


if __name__ == "__main__":
    main()
