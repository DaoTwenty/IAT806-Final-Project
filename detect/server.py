#!/usr/bin/env python3
"""Local server for the browser interface.

Serves final-project/ (the page lives in web/) and wraps fetch_snapshot.py and detect.py
in a small JSON API, so snapshots can be fetched, uploaded and detected from the browser.

    .venv/bin/python server.py          # then open http://localhost:8090

Two modes, same code:
    on the Mac mini (does the work, stores snapshots):
        ATLAS_DEVICE=mps python server.py --host <mac-mini-tailscale-ip> --port 3460
    on the laptop (serves the page on localhost, forwards the API and snapshot files):
        python server.py --remote http://<mac-mini-tailscale-ip>:3460
The page must come from localhost: browsers only allow Web MIDI on secure origins.
The published City Score page (ALLOWED_ORIGINS) may also call this server on localhost for live editing.

API
    *    /api/midigpt/<path>         passed through to the MIDI-GPT server (--midigpt)
    GET  /api/snapshots              every snapshot with its metadata and points (if detected)
    GET  /api/models                 detection models on offer
    POST /api/fetch    {name, tms, bbox:[W,S,E,N], zoom, attribution}
    POST /api/upload?name=<name>     raw image bytes in the body
    POST /api/detect   {name, model, tile, conf}
    POST /api/shapes   {name}            land-cover outlines + road centre lines
    POST /api/osm      {name}            OpenStreetMap roads, water, parks... for the bbox
    GET  /api/paint/health               reach the inpainting server (opens the SSH tunnel if needed)
    POST /api/city/edit  {city, edits:[{kind: car|truck|pool, x, y}], steps}
                                         City Score: paint objects in, detect again, export edit.jpg/.json
    POST /api/city/reset {city}          drop a city's edits
    POST /api/paint    {name, strokes, prompt | layers:[{prompt, strokes}], steps, seed, soft_m, dry_run}
                                         paint into the snapshot; saves <name>_painted, returns its name
"""
import argparse
import io
import json
import os
import re
import threading
import traceback
import urllib.error
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from PIL import Image

import city_edit
import detect
import fetch_snapshot
import inpaint
import osm
import shapes as shapes_mod

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
# Pages on these sites may call this server on the visitor's own computer (the published City Score
# page uses it for live editing). Add more with CITY_SCORE_ORIGINS="https://a.example,https://b.example".
ALLOWED_ORIGINS = {"https://iat806.paultriana.com", "https://daotwenty.github.io"} | {
    o.strip() for o in os.environ.get("CITY_SCORE_ORIGINS", "").split(",") if o.strip()}
SNAP = os.path.join(HERE, "snapshots")
WEIGHTS = os.path.join(HERE, "weights")

MODELS = [
    {"file": "yolo11s-obb.pt", "label": "Aerial: DOTA, 15 classes (vehicles, ships, planes, pools...)"},
    {"file": "yolo11m-obb.pt", "label": "Aerial, larger and slower"},
    {"file": "yolo11s.pt", "label": "Any image: COCO, 80 classes (people, cars, animals, objects...)"},
    {"file": "yolo11m.pt", "label": "Any image, larger and slower"},
]

_models, _lock = {}, threading.Lock()  # one inference at a time; it is CPU-bound anyway


def get_model(file):
    if file not in {m["file"] for m in MODELS}:
        raise ValueError(f"unknown model {file}")
    if file not in _models:
        path = os.path.join(WEIGHTS, file)
        if not os.path.exists(path):
            from ultralytics.utils.downloads import attempt_download_asset
            os.makedirs(WEIGHTS, exist_ok=True)
            attempt_download_asset(path)
        _models[file] = detect.load_model(path)
    return _models[file]


def safe(name):
    name = re.sub(r"[^A-Za-z0-9_-]+", "_", (name or "").strip()).strip("_")
    if not name:
        raise ValueError("a name is required")
    return name[:60]


def read_json(path):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


VIEW_MAX = 4096  # longest side of the browser copy


def view_copy(base):
    """A JPEG copy for the browser (the PNG stays the detection source; points are 0-1 so they still line up)."""
    src, dst = base + ".png", base + ".view.jpg"
    if not os.path.exists(dst) or os.path.getmtime(dst) < os.path.getmtime(src):
        img = Image.open(src).convert("RGB")
        img.thumbnail((VIEW_MAX, VIEW_MAX))
        img.save(dst, quality=88)
    return dst


def list_snapshots():
    out = []
    for f in sorted(os.listdir(SNAP)):
        name = f[:-4]
        if not f.endswith(".png") or "." in name:   # skip derived files: x.mask.png, x.preview.png
            continue
        base = os.path.join(SNAP, name)
        view = view_copy(base)
        out.append({
            "name": name,
            "url": f"/detect/snapshots/{os.path.basename(view)}?v={int(os.path.getmtime(view))}",
            "meta": read_json(base + ".json") or {},
            "points": read_json(base + ".points.json"),
            "shapes": read_json(base + ".shapes.json"),
            "osm": read_json(base + ".osm.json"),
        })
    out.sort(key=lambda s: -os.path.getmtime(os.path.join(SNAP, s["name"] + ".png")))
    return out


def forward(handler, base, path, method):
    """Pass a request through to another HTTP server and send back its answer as-is."""
    body = handler.body() if method == "POST" else None
    req = urllib.request.Request(base.rstrip("/") + path, data=body, method=method,
                                 headers={"Content-Type": handler.headers.get("Content-Type", "application/json")})
    try:
        with urllib.request.urlopen(req, timeout=900) as r:
            status, data, ctype = r.status, r.read(), r.headers.get("Content-Type", "application/octet-stream")
    except urllib.error.HTTPError as e:
        status, data, ctype = e.code, e.read(), e.headers.get("Content-Type", "application/json")
    except Exception as e:
        status, ctype = 502, "application/json"
        data = json.dumps({"error": f"{base} not reachable: {e}"}).encode()
    handler.send_response(status)
    handler.send_header("Content-Type", ctype)
    handler.send_header("Content-Length", str(len(data)))
    handler.end_headers()
    handler.wfile.write(data)


class Handler(SimpleHTTPRequestHandler):
    remote = None                         # laptop mode: base URL of the server on the Mac mini
    api_only = False                      # Mac mini: serve the API and snapshot files, nothing else
    midigpt = "http://127.0.0.1:3457"     # where /api/midigpt/* goes

    def routed(self, method):
        """Requests that are not handled here: laptop mode forwards the API and snapshot files to
        the Mac mini; /api/midigpt/* always goes to MIDI-GPT. True if the request was forwarded."""
        path = self.path
        if self.remote and (path.startswith("/api/") or path.startswith("/detect/snapshots/")):
            forward(self, self.remote, path, method)
            return True
        if path.startswith("/api/midigpt/"):
            forward(self, self.midigpt, path[len("/api/midigpt"):], method)
            return True
        return False

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Private-Network", "true")   # Chrome: public site -> localhost
        super().end_headers()

    def do_OPTIONS(self):
        """CORS preflight from an allowed site (see ALLOWED_ORIGINS)."""
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def log_message(self, fmt, *args):
        if "/api/" in (args[0] if args else ""):
            super().log_message(fmt, *args)

    def send_json(self, obj, status=200):
        data = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        return self.rfile.read(int(self.headers.get("Content-Length", 0)))

    def do_GET(self):
        if self.routed("GET"):
            return
        path = urlparse(self.path).path
        if path == "/":
            self.send_response(302)
            self.send_header("Location", "/web/")
            return self.end_headers()
        if path == "/api/snapshots":
            return self.send_json(list_snapshots())
        if self.api_only and not path.startswith("/detect/snapshots/") and not path.startswith("/api/"):
            return self.send_json({"error": "not found"}, 404)
        if path == "/api/models":
            return self.send_json(MODELS)
        if path == "/api/paint/health":
            try:
                return self.send_json(inpaint.ensure())
            except Exception as e:
                return self.send_json({"error": str(e)}, 503)
        return super().do_GET()

    def do_POST(self):
        if self.routed("POST"):
            return
        url = urlparse(self.path)
        try:
            if url.path == "/api/fetch":
                return self.send_json(self.fetch(json.loads(self.body())))
            if url.path == "/api/upload":
                return self.send_json(self.upload(parse_qs(url.query).get("name", [""])[0], self.body()))
            if url.path == "/api/detect":
                return self.send_json(self.detect(json.loads(self.body())))
            if url.path == "/api/paint":
                return self.send_json(self.paint(json.loads(self.body())))
            if url.path == "/api/city/edit":
                req = json.loads(self.body())
                return self.send_json(city_edit.edit(req.get("city"), req.get("edits") or [], steps=int(req.get("steps", 15))))
            if url.path == "/api/city/reset":
                return self.send_json(city_edit.reset(json.loads(self.body()).get("city")))
            if url.path == "/api/osm":
                return self.send_json(self.osm(json.loads(self.body())))
            if url.path == "/api/shapes":
                return self.send_json(self.shapes(json.loads(self.body())))
            self.send_json({"error": "not found"}, 404)
        except ValueError as e:
            self.send_json({"error": str(e)}, 400)
        except Exception as e:
            traceback.print_exc()
            self.send_json({"error": f"{type(e).__name__}: {e}"}, 500)

    def fetch(self, req):
        name = safe(req.get("name"))
        bbox = [float(v) for v in req.get("bbox", [])]
        if len(bbox) != 4:
            raise ValueError("bbox needs 4 numbers: W S E N")
        tms = req.get("tms", "")
        if not all(k in tms for k in ("{z}", "{x}", "{y}")):
            raise ValueError("the tile URL needs {z}, {x} and {y}")
        fetch_snapshot.snapshot(tms, bbox, int(req.get("zoom", 19)), os.path.join(SNAP, name),
                                req.get("attribution", ""), req.get("license", "CC-BY 4.0"))
        return {"name": name}

    def upload(self, name, data):
        name = safe(name)
        if not data:
            raise ValueError("empty upload")
        try:
            img = Image.open(io.BytesIO(data))
            img = img.convert("RGB")
        except Exception:
            raise ValueError("that file is not an image this server can read")
        base = os.path.join(SNAP, name)
        img.save(base + ".png")
        with open(base + ".json", "w") as f:
            json.dump({"image": name + ".png", "width": img.width, "height": img.height,
                       "source": "upload"}, f, indent=2)
        for stale in (".points.json", ".preview.jpg", ".preview.png", ".view.jpg", ".shapes.json", ".shapes.jpg", ".mask.png", ".osm.json"):
            if os.path.exists(base + stale):
                os.remove(base + stale)
        return {"name": name}

    def detect(self, req):
        name = safe(req.get("name"))
        base = os.path.join(SNAP, name)
        if not os.path.exists(base + ".png"):
            raise ValueError(f"no snapshot called {name}")
        file = req.get("model", "yolo11s-obb.pt")
        tile, conf = int(req.get("tile", 0)), float(req.get("conf", 0.05))
        img = Image.open(base + ".png").convert("RGB")
        with _lock:
            model = get_model(file)
            pts = detect.detect(model, img, conf=conf, tile=tile)
        doc = detect.points_doc(name + ".png", img, file, pts, conf=conf, tile=tile, imgsz=1024, overlap=0.2)
        detect.save(doc, img, base)
        return doc

    def paint(self, req):
        """Inpaint into a snapshot. Either {strokes, prompt} or {layers: [{prompt, strokes}, ...]}
        (one per channel, painted in order). {dry_run: true} only counts the tiles. The original
        is kept: edits go to <name>_painted."""
        name = safe(req.get("name"))
        base = os.path.join(SNAP, name)
        meta = read_json(base + ".json")
        if not meta or not os.path.exists(base + ".png"):
            raise ValueError(f"no snapshot called {name}")
        layers = req.get("layers") or [{"prompt": req.get("prompt", ""), "strokes": req.get("strokes") or []}]
        layers = [l for l in layers if l.get("strokes")]
        for l in layers:
            if not str(l.get("prompt", "")).strip():
                raise ValueError("write what to paint, e.g. 'a parking lot full of cars'")
        if not layers:
            raise ValueError("nothing to paint")
        mpp = meta.get("metres_per_px")
        soft = max(0.5, min(20.0, float(req.get("soft_m") or inpaint.SOFT_M)))   # edge blend, metres
        img = Image.open(base + ".png")
        if req.get("dry_run"):
            tiles = [inpaint.plan(img.size, l["strokes"], mpp, soft) for l in layers]
            return {"tiles": tiles, "total": sum(tiles), "tile_m": inpaint.GROUND_M}
        steps = max(1, min(50, int(req.get("steps", 20))))
        full, edits, total_ms = img, [], 0
        try:
            for l in layers:
                full, info = inpaint.paint(full, l["strokes"], str(l["prompt"]).strip(), steps=steps,
                                           seed=req.get("seed"), mpp=mpp, soft_m=soft, max_tiles=int(req.get("max_tiles", 12)))
                total_ms += info["ms"]
                edits.append({"prompt": l["prompt"], "channel": l.get("channel"), "seed": info["seed"],
                              "box": info["box"], "tiles": info["tiles"], "model": info["model"]})
        except RuntimeError as e:
            raise ValueError(str(e))
        out = name if name.endswith("_painted") else name + "_painted"
        ob = os.path.join(SNAP, out)
        full.save(ob + ".png")
        meta = {**meta, "image": out + ".png", "painted_from": meta.get("painted_from", name),
                "edits": meta.get("edits", []) + edits}
        with open(ob + ".json", "w") as f:
            json.dump(meta, f, indent=2)
        for stale in (".points.json", ".preview.jpg", ".view.jpg", ".shapes.json", ".shapes.jpg", ".mask.png"):
            if os.path.exists(ob + stale):
                os.remove(ob + stale)
        if os.path.exists(base + ".osm.json") and base != ob:   # same place, same map data
            with open(base + ".osm.json") as src, open(ob + ".osm.json", "w") as dst:
                dst.write(src.read())
        return {"name": out, "edits": edits, "ms": total_ms, "seed": edits[-1]["seed"],
                "tiles": sum(e["tiles"] for e in edits)}

    def osm(self, req):
        """Map data for the snapshot's bbox from OpenStreetMap (osm.py)."""
        name = safe(req.get("name"))
        base = os.path.join(SNAP, name)
        meta = read_json(base + ".json")
        if not meta:
            raise ValueError(f"no snapshot called {name}")
        try:
            doc = osm.run(meta)
        except RuntimeError as e:
            raise ValueError(str(e))
        with open(base + ".osm.json", "w") as f:
            json.dump(doc, f)
        return doc

    def shapes(self, req):
        """Land-cover shapes: area outlines and road centre lines (shapes.py)."""
        name = safe(req.get("name"))
        base = os.path.join(SNAP, name)
        if not os.path.exists(base + ".png"):
            raise ValueError(f"no snapshot called {name}")
        meta = read_json(base + ".json") or {}
        img = Image.open(base + ".png").convert("RGB")
        with _lock:
            if "segformer" not in _models:
                _models["segformer"] = shapes_mod.load_model()
            labels, names, found = shapes_mod.run(_models["segformer"], img, mpp=meta.get("metres_per_px"))
        doc = shapes_mod.shapes_doc(name + ".png", img, labels, names, found,
                                    mpp=meta.get("metres_per_px"), train_mpp=shapes_mod.TRAIN_MPP)
        shapes_mod.save(doc, img, labels, names, base)
        return doc


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8090)
    ap.add_argument("--host", default="127.0.0.1", help="interface to listen on (the Mac mini: its Tailscale IP)")
    ap.add_argument("--remote", default=os.environ.get("ATLAS_REMOTE"),
                    help="laptop mode: forward the API and snapshot files to this server, e.g. http://<mac-mini-tailscale-ip>:3460")
    ap.add_argument("--midigpt", default=os.environ.get("MIDIGPT_URL", "http://127.0.0.1:3457"))
    ap.add_argument("--api-only", action="store_true", help="serve only /api and snapshot files (the Mac mini)")
    args = ap.parse_args()
    Handler.remote, Handler.midigpt, Handler.api_only = args.remote, args.midigpt, args.api_only
    if not args.remote:
        os.makedirs(SNAP, exist_ok=True)
    httpd = ThreadingHTTPServer((args.host, args.port), partial(Handler, directory=ROOT))
    where = f"API and snapshots on {args.remote}" if args.remote else f"MIDI-GPT at {args.midigpt}"
    print(f"Map → piano roll  →  http://{'localhost' if args.host == '127.0.0.1' else args.host}:{args.port}   ({where})")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
