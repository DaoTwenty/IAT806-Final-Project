#!/usr/bin/env python3
"""Fetch a fixed aerial snapshot from any XYZ tile server.

Stitches the tiles covering a lon/lat bounding box at one zoom level, crops to the box,
and writes <out>.png plus <out>.json (source, license, bbox, zoom, metres per pixel).

    python fetch_snapshot.py --tms "https://tiles.openaerialmap.org/.../{z}/{x}/{y}" \
        --bbox 121.0007 14.7050 121.0056 14.7083 --zoom 19 \
        --out snapshots/valenzuela --attribution "OMM/PACSII/@geoleighyers, OpenAerialMap, CC-BY 4.0"

Servers without XYZ tiles that render a requested box (ArcGIS MapServer /export) work with {bbox}:
    --tms "https://orthos.its.ny.gov/arcgis/rest/services/wms/Latest/MapServer/export?bbox={bbox}&bboxSR=3857&imageSR=3857&size=256,256&format=jpg&f=image"
"""
import argparse
import io
import json
import math
import os
import time

import requests
from PIL import Image

TILE = 256


def lonlat_to_px(lon, lat, z):
    """Web Mercator lon/lat -> global pixel coordinates at zoom z."""
    n = TILE * 2 ** z
    x = (lon + 180) / 360 * n
    s = math.sin(math.radians(lat))
    y = (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n
    return x, y


def tile_bbox(tx, ty, z):
    """Web Mercator (EPSG:3857) bounds of tile x, y as "minx,miny,maxx,maxy", for servers that
    only render a requested box (e.g. ArcGIS MapServer /export): use {bbox} in the URL template."""
    R = 20037508.342789244
    size = 2 * R / 2 ** z
    x0, y1 = -R + tx * size, R - ty * size
    return f"{x0:.3f},{y1 - size:.3f},{x0 + size:.3f},{y1:.3f}"


def metres_per_px(lat, z):
    return 156543.03392 * math.cos(math.radians(lat)) / 2 ** z


def fetch(tms, bbox, z, session):
    w, s, e, n = bbox
    x0, y0 = lonlat_to_px(w, n, z)
    x1, y1 = lonlat_to_px(e, s, z)
    tx0, ty0, tx1, ty1 = int(x0 // TILE), int(y0 // TILE), int(x1 // TILE), int(y1 // TILE)
    canvas = Image.new("RGB", ((tx1 - tx0 + 1) * TILE, (ty1 - ty0 + 1) * TILE))
    missing = 0
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            url = tms.format(z=z, x=tx, y=ty, bbox=tile_bbox(tx, ty, z))
            r = None
            for attempt in range(4):          # some servers drop connections under load
                try:
                    r = session.get(url, timeout=30)
                    break
                except requests.RequestException:
                    time.sleep(1 + 2 * attempt)
            if r is None or r.status_code != 200 or not r.content:
                missing += 1
                continue
            tile = Image.open(io.BytesIO(r.content)).convert("RGB")
            canvas.paste(tile, ((tx - tx0) * TILE, (ty - ty0) * TILE))
    crop = (round(x0 - tx0 * TILE), round(y0 - ty0 * TILE), round(x1 - tx0 * TILE), round(y1 - ty0 * TILE))
    total = (tx1 - tx0 + 1) * (ty1 - ty0 + 1)
    return canvas.crop(crop), missing, total


MAX_TILES = 600  # ~ a 6000 x 6000 px image; keeps a typo in the bbox from fetching half a city


def snapshot(tms, bbox, zoom, out, attribution="", license="CC-BY 4.0"):
    """Fetch, save <out>.png + <out>.json, return the metadata dict."""
    w, s, e, n = bbox
    x0, y0 = lonlat_to_px(w, n, zoom)
    x1, y1 = lonlat_to_px(e, s, zoom)
    tiles = (int(x1 // TILE) - int(x0 // TILE) + 1) * (int(y1 // TILE) - int(y0 // TILE) + 1)
    if w >= e or s >= n:
        raise ValueError("bbox must be W S E N with W < E and S < N")
    if tiles > MAX_TILES:
        raise ValueError(f"{tiles} tiles is too many (max {MAX_TILES}); lower the zoom or shrink the bbox")

    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    with requests.Session() as session:
        session.headers["User-Agent"] = "iat806-final-project/0.1"
        img, missing, total = fetch(tms, bbox, zoom, session)
    if missing == total:
        raise ValueError("no tiles came back; check the tile URL and that the bbox overlaps the imagery")
    img.save(out + ".png")
    meta = {
        "image": os.path.basename(out) + ".png",
        "width": img.width, "height": img.height,
        "bbox": list(bbox), "zoom": zoom,
        "metres_per_px": round(metres_per_px((s + n) / 2, zoom), 4),
        "tiles": f"{total - missing}/{total}",
        "source": tms, "attribution": attribution, "license": license,
    }
    with open(out + ".json", "w") as f:
        json.dump(meta, f, indent=2)
    return meta


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tms", required=True, help="tile URL template with {z} {x} {y}, or {bbox} (EPSG:3857, for /export-style servers)")
    ap.add_argument("--bbox", nargs=4, type=float, required=True, metavar=("W", "S", "E", "N"))
    ap.add_argument("--zoom", type=int, default=19)
    ap.add_argument("--out", required=True, help="output path without extension")
    ap.add_argument("--attribution", default="")
    ap.add_argument("--license", default="CC-BY 4.0")
    args = ap.parse_args()
    m = snapshot(args.tms, args.bbox, args.zoom, args.out, args.attribution, args.license)
    print(f"{args.out}.png  {m['width']}x{m['height']}  {m['metres_per_px']} m/px  ({m['tiles']} tiles)")


if __name__ == "__main__":
    main()
