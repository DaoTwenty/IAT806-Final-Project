#!/usr/bin/env python3
"""Make the prepared edit for each City Score city (what the published, static page shows as "Edited").

For each city, a short rising phrase of cars (plus one truck for the bass) is turned into places on
the map with the city's default scanner (sweep: time = x, pitch = height; orbit: time = angle,
pitch = distance from the centre), snapped to the nearest street, then painted and detected again
with city_edit.py. Needs the inpainting server (deploy/inpaint-local.sh) and INPAINT_SSH= .

    INPAINT_SSH= python prepare_edits.py            # all cities
    INPAINT_SSH= python prepare_edits.py paris
"""
import json
import math
import os
import sys

import city_edit
import export_city

# (time 0-1 through the loop, pitch axis 0-1): a rising four-note phrase, then a low truck
PHRASE = [(0.56, 0.35), (0.62, 0.48), (0.68, 0.6), (0.74, 0.72)]
TRUCK = (0.6, 0.15)


def place(t, v, scanner, aspect):
    """Scanner (t, v) -> image (x, y) in 0-1, as web/js/scanners/{linear,circle}.js do."""
    if scanner == "orbit":   # circle centred on the image, radius 0.47 of the short side
        w, h = (1.0, 1 / aspect) if aspect >= 1 else (aspect, 1.0)
        r = 0.47 * min(w, h) * v
        a = t * 2 * math.pi
        return 0.5 + r * math.sin(a) / w, 0.5 - r * math.cos(a) / h
    return t, 1 - v


def snap(x, y, streets, aspect, max_d=0.03):
    best, bd = (x, y), max_d ** 2
    for s in streets:
        for (ax, ay), (bx, by) in zip(s["pts"], s["pts"][1:]):
            dx, dy = (bx - ax) * aspect, by - ay
            L = dx * dx + dy * dy or 1
            k = max(0, min(1, ((x - ax) * aspect * dx + (y - ay) * dy) / L))
            px, py = ax + (bx - ax) * k, ay + (by - ay) * k
            d = ((px - x) * aspect) ** 2 + (py - y) ** 2
            if d < bd:
                bd, best = d, (px, py)
    return best


def prepare(c):
    data = json.load(open(os.path.join(export_city.OUT, c["id"], "city.json")))
    aspect = data["w"] / data["h"]
    edits = []
    for kind, (t, v) in [("car", p) for p in PHRASE] + [("truck", TRUCK)]:
        x, y = snap(*place(t, v, c["scanner"], aspect), data["streets"], aspect)
        edits.append({"kind": kind, "x": round(x, 4), "y": round(y, 4)})
    city_edit.reset(c["id"])
    r = city_edit.edit(c["id"], edits, seed=7)
    print(f"{c['id']}: {r['tiles']} tiles, {r['ms'] / 1000:.0f} s, found {[p['cls'] for p in r['found']]}", flush=True)


if __name__ == "__main__":
    want = sys.argv[1:]
    for c in export_city.CITIES:
        if not want or c["id"] in want:
            prepare(c)
