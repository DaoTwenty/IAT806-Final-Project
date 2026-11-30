#!/usr/bin/env python3
"""OpenStreetMap -> shapes for a snapshot.

Asks the Overpass API for the ways inside a snapshot's bbox (roads, rail, waterways,
shorelines, water bodies, woods, parks, pitches, tracks, parking, buildings), projects them
into the snapshot's pixel space (Web Mercator, same as fetch_snapshot), clips them to the
frame and writes <base>.osm.json in the same format as shapes.py, so every page that plays
shapes plays these too. Only works for snapshots with a bbox (not uploads).

    python osm.py snapshots/bogota_campus          # reads bogota_campus.json for the bbox

Data (c) OpenStreetMap contributors, ODbL.
"""
import argparse
import json
import math
import os

import requests

from fetch_snapshot import lonlat_to_px

OVERPASS = [   # public instances; the first that answers wins
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]
UA = "iat806-final-project/0.1"

# class -> kind ("line" or "area") and colour; order matters only for display
CLASSES = {
    "Main road": ("line", "#ffd166"),
    "Street": ("line", "#f2f2f2"),
    "Path": ("line", "#c9a7ff"),
    "Rail": ("line", "#ff6b6b"),
    "River": ("line", "#4dabff"),
    "Stream": ("line", "#7cc8ff"),
    "Shoreline": ("line", "#00e0d0"),
    "Water body": ("area", "#2f7dff"),
    "Woods": ("area", "#2fbf5f"),
    "Park": ("area", "#9be15d"),
    "Pitch": ("area", "#ff9f43"),
    "Track": ("line", "#ff5fa2"),
    "Parking": ("area", "#a0a8b8"),
    "Building (map)": ("area", "#e86a5c"),
}
MAIN = {"motorway", "trunk", "primary", "secondary", "tertiary",
        "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"}
STREET = {"residential", "unclassified", "living_street", "service", "road"}
PATH = {"footway", "path", "pedestrian", "cycleway", "steps", "track", "bridleway"}


def classify(t):
    """OSM tags -> one of CLASSES, or None."""
    h = t.get("highway")
    if h and t.get("area") != "yes":
        return "Main road" if h in MAIN else "Street" if h in STREET else "Path" if h in PATH else None
    if t.get("railway") in {"rail", "tram", "light_rail", "subway", "narrow_gauge"}:
        return "Rail"
    w = t.get("waterway")
    if w in {"river", "canal"}:
        return "River"
    if w in {"stream", "ditch", "drain"}:
        return "Stream"
    n, lu, le = t.get("natural"), t.get("landuse"), t.get("leisure")
    if n == "coastline":
        return "Shoreline"
    if n == "water" or lu in {"basin", "reservoir"} or le == "swimming_pool":
        return "Water body"
    if n in {"wood", "scrub"} or lu in {"forest", "orchard"}:
        return "Woods"
    if le in {"park", "garden", "playground"} or lu in {"grass", "meadow", "recreation_ground", "village_green"} or n == "grassland":
        return "Park"
    if le == "pitch":
        return "Pitch"
    if le == "track":
        return "Track"
    if t.get("amenity") == "parking":
        return "Parking"
    if "building" in t:
        return "Building (map)"
    return None


def query(bbox):
    w, s, e, n = bbox
    b = f"({s},{w},{n},{e})"
    q = f"""[out:json][timeout:60];
(
  way[highway]{b}; way[railway]{b}; way[waterway]{b};
  way[natural~"^(coastline|water|wood|scrub|grassland)$"]{b};
  way[landuse~"^(forest|orchard|grass|meadow|recreation_ground|village_green|basin|reservoir)$"]{b};
  way[leisure~"^(park|garden|playground|pitch|track|swimming_pool)$"]{b};
  way[amenity=parking]{b}; way[building]{b};
  relation[natural=water]{b}; relation[landuse=forest]{b}; relation[natural=wood]{b};
);
out geom;"""
    errors = []
    for url in OVERPASS:
        try:
            r = requests.post(url, data={"data": q}, headers={"User-Agent": UA}, timeout=90)
            r.raise_for_status()
            return r.json()["elements"]
        except (requests.RequestException, ValueError, KeyError) as e:
            errors.append(f"{url.split('/')[2]}: {e.__class__.__name__}")
    raise RuntimeError("no Overpass server answered (" + "; ".join(errors) + ")")


# ---------- geometry in 0-1 frame space ----------

def projector(bbox):
    w, s, e, n = bbox
    z = 20
    x0, y0 = lonlat_to_px(w, n, z)
    x1, y1 = lonlat_to_px(e, s, z)
    def p(lon, lat):
        x, y = lonlat_to_px(lon, lat, z)
        return ((x - x0) / (x1 - x0), (y - y0) / (y1 - y0))
    return p


def clip_line(pts):
    """Polyline -> the pieces inside [0,1]^2 (Liang-Barsky per segment)."""
    out, cur = [], []
    for a, b in zip(pts, pts[1:]):
        dx, dy = b[0] - a[0], b[1] - a[1]
        t0, t1 = 0.0, 1.0
        ok = True
        for p, q in ((-dx, a[0]), (dx, 1 - a[0]), (-dy, a[1]), (dy, 1 - a[1])):
            if p == 0:
                if q < 0:
                    ok = False
                    break
                continue
            r = q / p
            if p < 0:
                t0 = max(t0, r)
            else:
                t1 = min(t1, r)
        if not ok or t0 > t1:
            if len(cur) > 1:
                out.append(cur)
            cur = []
            continue
        A = (a[0] + t0 * dx, a[1] + t0 * dy)
        B = (a[0] + t1 * dx, a[1] + t1 * dy)
        if not cur or cur[-1] != A:
            if len(cur) > 1:
                out.append(cur)
            cur = [A]
        cur.append(B)
        if t1 < 1:
            out.append(cur)
            cur = []
    if len(cur) > 1:
        out.append(cur)
    return out


def clip_poly(pts):
    """Polygon -> polygon clipped to [0,1]^2 (Sutherland-Hodgman)."""
    edges = [(lambda p: p[0] >= 0, lambda a, b: a[0] / (a[0] - b[0])),
             (lambda p: p[0] <= 1, lambda a, b: (a[0] - 1) / (a[0] - b[0])),
             (lambda p: p[1] >= 0, lambda a, b: a[1] / (a[1] - b[1])),
             (lambda p: p[1] <= 1, lambda a, b: (a[1] - 1) / (a[1] - b[1]))]
    for inside, t_of in edges:
        if not pts:
            break
        res = []
        for i, b in enumerate(pts):
            a = pts[i - 1]
            if inside(b):
                if not inside(a):
                    t = t_of(a, b)
                    res.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
                res.append(b)
            elif inside(a):
                t = t_of(a, b)
                res.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
        pts = res
    return pts


def simplify(pts, eps):
    """Douglas-Peucker."""
    if len(pts) < 3:
        return pts
    (ax, ay), (bx, by) = pts[0], pts[-1]
    L = math.hypot(bx - ax, by - ay) or 1e-12
    d = [abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / L for x, y in pts[1:-1]]
    i = max(range(len(d)), key=d.__getitem__)
    if d[i] <= eps:
        return [pts[0], pts[-1]]
    return simplify(pts[:i + 2], eps)[:-1] + simplify(pts[i + 1:], eps)


def simplify_ring(pts, eps):
    """Douglas-Peucker for a closed ring (no repeated end point): split at the point farthest from
    the first, simplify both halves. Plain DP on a ring sees a zero-length chord and keeps nothing."""
    if len(pts) < 4:
        return pts
    k = max(range(len(pts)), key=lambda i: math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]))
    return simplify(pts[:k + 1], eps)[:-1] + simplify(pts[k:] + [pts[0]], eps)[:-1]


def poly_area(pts):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1]))) / 2


def line_len(pts):
    return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts, pts[1:]))


def join_lines(lines):
    """Chain polylines that share an end point (OSM splits one street into many ways)."""
    lines = [list(l) for l in lines]
    changed = True
    while changed:
        changed = False
        ends = {}
        for i, l in enumerate(lines):
            ends.setdefault(l[0], []).append(i)
            ends.setdefault(l[-1], []).append(i)
        used = set()
        out = []
        for i, l in enumerate(lines):
            if i in used:
                continue
            used.add(i)
            for _ in range(2):                       # grow forward, then flip and grow the other end
                while True:
                    nxt = [j for j in ends.get(l[-1], []) if j not in used]
                    if len(ends.get(l[-1], [])) != 2 or not nxt:   # stop at junctions and dead ends
                        break
                    j = nxt[0]
                    used.add(j)
                    m = lines[j]
                    l = l + (m[1:] if m[0] == l[-1] else m[::-1][1:])
                    changed = True
                l = l[::-1]
            out.append(l)
        lines = out
    return lines


def to_shapes(elements, bbox, aspect, min_area=0.0002, min_len=0.01, eps=0.0008):
    """aspect = width/height of the snapshot, so lengths and simplification are isotropic."""
    proj = projector(bbox)
    sx, sy = (1, 1 / aspect) if aspect >= 1 else (aspect, 1)   # 0-1 space -> square-ish units
    diag = math.hypot(sx, sy)
    shapes = []

    def iso(pts):
        return [(x * sx, y * sy) for x, y in pts]

    def back(pts):
        return [[round(x / sx, 5), round(y / sy, 5)] for x, y in pts]

    def add(cls, geom):
        kind = CLASSES[cls][0]
        pts = [proj(g["lon"], g["lat"]) for g in geom]
        if len(pts) < 2:
            return
        closed = pts[0] == pts[-1] and len(pts) > 3
        if kind == "area" and closed:
            poly = clip_poly(pts[:-1])
            if len(poly) < 3:
                return
            a = poly_area(iso(poly)) / (sx * sy)
            if a < min_area:
                return
            p = simplify_ring(iso(poly), eps * diag)
            if len(p) >= 3:
                shapes.append({"cls": cls, "kind": "area", "closed": True, "size": round(a, 5), "pts": back(p)})
            return
        if kind == "line" and closed and cls == "Track" and all(0 <= x <= 1 and 0 <= y <= 1 for x, y in pts):
            p = simplify_ring(iso(pts[:-1]), eps * diag)   # a whole running track: keep it a loop
            shapes.append({"cls": cls, "kind": "line", "closed": True,
                           "size": round(line_len(iso(pts)) / diag, 5), "pts": back(p)})
            return
        for piece in clip_line(pts):
            L = line_len(iso(piece)) / diag
            if L < min_len:
                continue
            p = simplify(iso(piece), eps * diag)
            shapes.append({"cls": cls, "kind": "line", "closed": False, "size": round(L, 5), "pts": back(p)})

    raw_lines = {}
    for el in elements:
        cls = classify(el.get("tags", {}))
        if not cls:
            continue
        g = el.get("geometry")
        if el["type"] == "way" and g and CLASSES[cls][0] == "line" and (g[0] != g[-1] or cls != "Track"):
            raw_lines.setdefault(cls, []).append([(p["lon"], p["lat"]) for p in g])
        elif el["type"] == "way" and g:
            add(cls, g)
        elif el["type"] == "relation":
            for m in el.get("members", []):
                if m.get("role") == "outer" and m.get("geometry"):
                    add(cls, m["geometry"])
    for cls, lines in raw_lines.items():
        for l in join_lines(lines):
            add(cls, [{"lon": x, "lat": y} for x, y in l])
    shapes.sort(key=lambda s: -s["size"])
    return shapes


def osm_doc(meta, shapes):
    found = {s["cls"] for s in shapes}
    cover = {}
    for s in shapes:
        if s["kind"] == "area":
            cover[s["cls"]] = cover.get(s["cls"], 0) + s["size"]
    return {
        "image": meta.get("image"), "width": meta.get("width"), "height": meta.get("height"),
        "model": "OpenStreetMap (Overpass)", "attribution": "© OpenStreetMap contributors, ODbL",
        "classes": {c: {"kind": k, "color": col, "cover": round(min(1, cover.get(c, 0)), 4)}
                    for c, (k, col) in CLASSES.items() if c in found},
        "params": {"bbox": meta.get("bbox")}, "shapes": shapes,
    }


def run(meta):
    if not meta.get("bbox"):
        raise ValueError("this snapshot has no bbox (uploaded image?), so there is no map data for it")
    aspect = (meta.get("width") or 1) / (meta.get("height") or 1)
    return osm_doc(meta, to_shapes(query(meta["bbox"]), meta["bbox"], aspect))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("base", help="snapshot path without extension, e.g. snapshots/bogota_campus")
    args = ap.parse_args()
    base = args.base.removesuffix(".png").removesuffix(".json")
    with open(base + ".json") as f:
        meta = json.load(f)
    doc = run(meta)
    with open(base + ".osm.json", "w") as f:
        json.dump(doc, f)
    by = {}
    for s in doc["shapes"]:
        by[s["cls"]] = by.get(s["cls"], 0) + 1
    print(f"{base}.osm.json  {len(doc['shapes'])} shapes  {by}")


if __name__ == "__main__":
    main()
