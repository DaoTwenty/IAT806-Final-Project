#!/usr/bin/env python3
"""Shapes: aerial image -> land-cover mask -> contours.

Areas (forest, water, buildings, fields, bare ground) become closed outlines; linear classes
(roads) become centre lines, by thinning the mask to a 1 px skeleton and tracing it. Either
way the result is polylines in 0-1 image space, the same thing a hand-drawn stroke is, so the
Draw page plays them with the same code.

    python shapes.py snapshots/northglenn_mall.png            # uses snapshots/northglenn_mall.json for m/px
    python shapes.py any_photo.jpg --work 1536                # no m/px known: long side 1536 px

Writes <base>.shapes.json, <base>.mask.png (class index per pixel at working resolution) and
<base>.shapes.jpg (a preview to look at).

Model: SegFormer-B2 fine-tuned on LoveDA (0.3 m/px aerial, classes building, road, water,
barren, forest, agricultural). The image is resampled to ~0.3 m/px before inference.
"""
import argparse
import json
import os

import cv2
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = "wu-pr-gw/segformer-b2-finetuned-with-LoveDA"
TRAIN_MPP = 0.3
MEAN, STD = np.array([0.485, 0.456, 0.406]), np.array([0.229, 0.224, 0.225])

# what each class becomes, and its colour in previews (the web page has its own palette)
CLASS_INFO = {
    "Building": {"kind": "area", "color": (230, 90, 80)},
    "Road": {"kind": "line", "color": (250, 250, 250)},
    "Water": {"kind": "area", "color": (60, 150, 255)},
    "Barren": {"kind": "area", "color": (200, 170, 110)},
    "Forest": {"kind": "area", "color": (40, 170, 80)},
    "Agricultural": {"kind": "area", "color": (190, 230, 90)},
}


def load_model():
    import torch
    from transformers import SegformerForSemanticSegmentation
    torch.set_num_threads(max(1, os.cpu_count() or 1))
    m = SegformerForSemanticSegmentation.from_pretrained(MODEL, cache_dir=os.path.join(HERE, "weights", "hf"))
    return m.eval().to(os.environ.get("ATLAS_DEVICE") or "cpu")


def segment(model, img, mpp=None, work=1536, tile=512, overlap=0.25):
    """-> (label array at working resolution, scale from original px to working px, label names)."""
    import torch
    import torch.nn.functional as F
    W, H = img.size
    scale = mpp / TRAIN_MPP if mpp else min(1.0, work / max(W, H))
    w, h = max(tile, round(W * scale)), max(tile, round(H * scale))
    x = np.asarray(img.convert("RGB").resize((w, h), Image.BILINEAR), dtype=np.float32) / 255
    x = torch.from_numpy(((x - MEAN) / STD).transpose(2, 0, 1)).float()
    n = model.config.num_labels
    logits = torch.zeros(n, h, w)
    weight = torch.zeros(1, h, w)
    step = int(tile * (1 - overlap))
    ys = sorted({*range(0, h - tile + 1, step), h - tile})
    xs = sorted({*range(0, w - tile + 1, step), w - tile})
    ramp = torch.minimum(torch.linspace(0.1, 1, tile), torch.linspace(1, 0.1, tile))
    win = torch.minimum(ramp[:, None], ramp[None, :])[None]     # down-weight tile borders
    with torch.no_grad():
        for y0 in ys:
            for x0 in xs:
                dev = next(model.parameters()).device
                out = model(pixel_values=x[None, :, y0:y0 + tile, x0:x0 + tile].to(dev)).logits
                out = F.interpolate(out, size=(tile, tile), mode="bilinear", align_corners=False)[0].float().cpu()
                logits[:, y0:y0 + tile, x0:x0 + tile] += out.softmax(0) * win
                weight[:, y0:y0 + tile, x0:x0 + tile] += win
    labels = (logits / weight).argmax(0).numpy().astype(np.uint8)
    names = [model.config.id2label[i] for i in range(n)]
    return labels, (w / W, h / H), names


def thin(b):
    """Zhang-Suen thinning of a 0/1 mask to a 1 px skeleton."""
    img = b.astype(np.uint8).copy()
    while True:
        changed = False
        for step in (0, 1):
            P = np.pad(img, 1)
            p2, p3, p4 = P[:-2, 1:-1], P[:-2, 2:], P[1:-1, 2:]
            p5, p6, p7 = P[2:, 2:], P[2:, 1:-1], P[2:, :-2]
            p8, p9 = P[1:-1, :-2], P[:-2, :-2]
            nb = [p2, p3, p4, p5, p6, p7, p8, p9, p2]
            B = sum(n.astype(np.int16) for n in nb[:8])
            A = sum(((nb[i] == 0) & (nb[i + 1] == 1)).astype(np.int16) for i in range(8))
            if step == 0:
                c = ((p2 * p4 * p6) == 0) & ((p4 * p6 * p8) == 0)
            else:
                c = ((p2 * p4 * p8) == 0) & ((p2 * p6 * p8) == 0)
            m = (img == 1) & (B >= 2) & (B <= 6) & (A == 1) & c
            if m.any():
                img[m] = 0
                changed = True
        if not changed:
            return img


NB8 = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def trace(skel):
    """Skeleton pixels -> polylines [[(x, y), ...]], split at junctions and ends."""
    on = set(zip(*np.nonzero(skel)))
    nbrs = {p: [(p[0] + dy, p[1] + dx) for dy, dx in NB8 if (p[0] + dy, p[1] + dx) in on] for p in on}
    nodes = {p for p, n in nbrs.items() if len(n) != 2}
    seen, lines = set(), []

    def walk(a, b):
        path = [a, b]
        prev, cur = a, b
        while cur not in nodes:
            nxt = [q for q in nbrs[cur] if q != prev and (cur, q) not in seen]
            if not nxt:
                break
            seen.add((cur, nxt[0])); seen.add((nxt[0], cur))
            prev, cur = cur, nxt[0]
            path.append(cur)
            if cur == a:
                break
        return path

    for a in nodes:
        for b in nbrs[a]:
            if (a, b) in seen:
                continue
            seen.add((a, b)); seen.add((b, a))
            lines.append(walk(a, b))
    for p in on:                                  # loops with no junctions or ends
        if p in nodes or all((p, q) in seen for q in nbrs[p]):
            continue
        q = nbrs[p][0]
        seen.add((p, q)); seen.add((q, p))
        lines.append(walk(p, q))
    return [[(x, y) for y, x in line] for line in lines]


def polylen(pts):
    return float(sum(np.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts, pts[1:])))


def to_shapes(labels, names, min_area=0.0015, min_len=0.025, smooth=None):
    """Label array -> shapes in 0-1 space. min_area / min_len are fractions of the image (area, diagonal)."""
    h, w = labels.shape
    diag = float(np.hypot(w, h))
    k = smooth or max(3, round(min(w, h) / 200))
    kern = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    eps = diag * 0.0025
    shapes = []
    for idx, name in enumerate(names):
        info = CLASS_INFO.get(name)
        if not info:
            continue
        b = (labels == idx).astype(np.uint8)
        b = cv2.morphologyEx(cv2.morphologyEx(b, cv2.MORPH_OPEN, kern), cv2.MORPH_CLOSE, kern)
        if info["kind"] == "line":   # roads come out broken (cars, shadows, trees): bridge the gaps first
            big = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k * 4 + 1, k * 4 + 1))
            b = cv2.morphologyEx(b, cv2.MORPH_CLOSE, big)
        if info["kind"] == "area":
            cs, _ = cv2.findContours(b, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
            for c in cs:
                a = cv2.contourArea(c) / (w * h)
                if a < min_area:
                    continue
                c = cv2.approxPolyDP(c, eps, True)[:, 0, :]
                shapes.append({"cls": name, "kind": "area", "closed": True, "size": round(a, 5),
                               "pts": [[round(x / w, 5), round(y / h, 5)] for x, y in c]})
        else:
            for line in trace(thin(b)):
                L = polylen(line) / diag
                if L < min_len:
                    continue
                c = cv2.approxPolyDP(np.array(line, np.float32).reshape(-1, 1, 2), eps * 0.6, False)[:, 0, :]
                shapes.append({"cls": name, "kind": "line", "closed": False, "size": round(L, 5),
                               "pts": [[round(float(x) / w, 5), round(float(y) / h, 5)] for x, y in c]})
    shapes.sort(key=lambda s: -s["size"])
    return shapes


def shapes_doc(image_name, img, labels, names, shapes, **params):
    counts = np.bincount(labels.ravel(), minlength=len(names)) / labels.size
    return {
        "image": image_name, "width": img.width, "height": img.height, "model": MODEL,
        "mask": {"width": int(labels.shape[1]), "height": int(labels.shape[0]), "labels": names},
        "classes": {n: {**CLASS_INFO[n], "color": "#%02x%02x%02x" % CLASS_INFO[n]["color"],
                        "cover": round(float(counts[i]), 4)}
                    for i, n in enumerate(names) if n in CLASS_INFO},
        "params": params, "shapes": shapes,
    }


def save(doc, img, labels, names, base):
    with open(base + ".shapes.json", "w") as f:
        json.dump(doc, f)
    pal = [0] * 768
    for i, n in enumerate(names):
        if n in CLASS_INFO:
            pal[i * 3:i * 3 + 3] = CLASS_INFO[n]["color"]
    m = Image.fromarray(labels, "P")
    m.putpalette(pal)
    m.save(base + ".mask.png", optimize=True)
    # preview: mask over the image, outlines and centre lines on top
    h, w = labels.shape
    bg = np.asarray(img.convert("RGB").resize((w, h)), dtype=np.float32)
    col = np.asarray(m.convert("RGB"), dtype=np.float32)
    keep = np.isin(labels, [i for i, n in enumerate(names) if n in CLASS_INFO])[..., None]
    out = np.where(keep, bg * 0.55 + col * 0.45, bg * 0.7).astype(np.uint8)
    for s in doc["shapes"]:
        p = np.array([[x * w, y * h] for x, y in s["pts"]], np.int32).reshape(-1, 1, 2)
        c = CLASS_INFO[s["cls"]]["color"]
        cv2.polylines(out, [p], s["closed"], c[::-1][::-1], 3 if s["kind"] == "line" else 2, cv2.LINE_AA)
    Image.fromarray(out).save(base + ".shapes.jpg", quality=85)


def run(model, img, mpp=None, work=1536):
    labels, _, names = segment(model, img, mpp=mpp, work=work)
    return labels, names, to_shapes(labels, names)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("--work", type=int, default=1536, help="working long side when the image has no m/px")
    ap.add_argument("--out", help="output base (default: next to the image)")
    args = ap.parse_args()
    base = args.out or os.path.splitext(args.image)[0]
    meta = {}
    if os.path.exists(base + ".json"):
        with open(base + ".json") as f:
            meta = json.load(f)
    img = Image.open(args.image)
    labels, names, shapes = run(load_model(), img, mpp=meta.get("metres_per_px"), work=args.work)
    doc = shapes_doc(os.path.basename(args.image), img, labels, names, shapes,
                     mpp=meta.get("metres_per_px"), train_mpp=TRAIN_MPP)
    save(doc, img, labels, names, base)
    by = {}
    for s in shapes:
        by[s["cls"]] = by.get(s["cls"], 0) + 1
    cover = ", ".join(f"{n} {c['cover']:.0%}" for n, c in doc["classes"].items() if c["cover"] > 0.005)
    print(f"{base}.shapes.json  mask {labels.shape[1]}x{labels.shape[0]}  shapes {by}  cover: {cover}")


if __name__ == "__main__":
    main()
