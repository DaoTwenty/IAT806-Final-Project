#!/usr/bin/env python3
"""Paint things into a snapshot with the inpainting server on nino.

The page sends brush strokes (0-1 image space) and a prompt. Here the strokes become a change map
at the snapshot's full resolution (1 inside the strokes, fading to 0 a few metres outside them);
it is painted in overlapping ~35 m tiles, each sent with its crop to the inpainting server, which
does gradient-mask inpainting: every pixel changes as much as the map says, so edits fade into
the image. Pixels where the map is 0 are unchanged. The inpainting server lives on another machine behind an SSH tunnel, which
this module opens (and, if needed, starts the remote server) on first use.

Remote API (see ~/inpaint-server on nino):
    GET  /health                -> {ok, model, ...}
    POST /inpaint {image, mask, soft, prompt, steps, seed, ...} -> {image, seed, ms}
"""
import base64
import io
import os
import subprocess
import threading
import time

import cv2
import numpy as np
import requests
from PIL import Image, ImageDraw, ImageFilter

Image.MAX_IMAGE_PIXELS = None

CONFIG = {
    "url": os.environ.get("INPAINT_URL", "http://127.0.0.1:8192"),
    "ssh": os.environ.get("INPAINT_SSH", "nino"),               # "" = don't manage a tunnel
    "remote_port": int(os.environ.get("INPAINT_REMOTE_PORT", "8189")),
    "start": "~/inpaint-server/start.sh",
}
SEND_MAX = 1024          # long side of the crop sent over the tunnel; the model works at 768
_tunnel = {"proc": None}
_lock = threading.Lock()


def health(timeout=3):
    r = requests.get(CONFIG["url"] + "/health", timeout=timeout)
    r.raise_for_status()
    return r.json()


def ensure():
    """Health check; open the SSH tunnel and start the remote server when needed."""
    try:
        return health()
    except requests.RequestException:
        pass
    if not CONFIG["ssh"]:
        raise RuntimeError(f"inpainting server not reachable at {CONFIG['url']}")
    host, local = CONFIG["ssh"], CONFIG["url"].rsplit(":", 1)[-1].split("/")[0]
    p = _tunnel["proc"]
    if p is None or p.poll() is not None:
        _tunnel["proc"] = subprocess.Popen(
            ["ssh", "-N", "-o", "ExitOnForwardFailure=yes", "-o", "BatchMode=yes",
             "-o", "ServerAliveInterval=30", "-L", f"{local}:127.0.0.1:{CONFIG['remote_port']}", host],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(16):
        time.sleep(0.5)
        try:
            return health()
        except requests.RequestException:
            pass
    # tunnel is up but nothing answers: start the remote server (idempotent) and wait for the model
    subprocess.run(["ssh", "-o", "BatchMode=yes", host, CONFIG["start"]], timeout=30,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(60):
        time.sleep(1.5)
        try:
            return health()
        except requests.RequestException:
            pass
    raise RuntimeError(f"no answer from the inpainting server on {host}; "
                       f"try: ssh {host} '{CONFIG['start']}' and check ~/inpaint-server/server.log")


def stroke_mask(size, strokes):
    """strokes: [{pts: [[x, y]...] in 0-1, r: brush radius as a fraction of the image width}] -> L mask."""
    W, H = size
    m = Image.new("L", size, 0)
    d = ImageDraw.Draw(m)
    for s in strokes:
        r = max(2, float(s.get("r", 0.01)) * W)
        pts = [(x * W, y * H) for x, y in s.get("pts", [])]
        if len(pts) > 1:
            d.line(pts, fill=255, width=int(2 * r), joint="curve")
        for x, y in pts:
            d.ellipse((x - r, y - r, x + r, y + r), fill=255)
    return m


def b64(img, fmt):
    buf = io.BytesIO()
    img.save(buf, fmt, **({"quality": 92} if fmt == "JPEG" else {}))
    return base64.b64encode(buf.getvalue()).decode()


def smoothstep(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3 - 2 * x)


# Gradient masking: what goes to the model is not "paint here / don't", but how much each pixel may
# change (0-1). Inside a stroke it is 1; past the stroke's edge it ramps down to 0 over SOFT_M
# metres, so the model repaints a band of the surroundings a little and the edit fades into the
# image. The ramp's edge wobbles a bit so it doesn't read as an offset copy of the brush.
SOFT_M = 4.0


def change_map(size, strokes, mpp=None, soft_m=SOFT_M, seed=0):
    """-> float32 (H, W) in 0-1."""
    W, H = size
    m = np.asarray(stroke_mask(size, strokes)) > 127
    R = max(4.0, soft_m / mpp if mpp else 0.012 * W)       # outer ramp, px
    R_in = 0.3 * R                                         # ... and a short one inside the stroke
    s = (cv2.distanceTransform(m.astype(np.uint8), cv2.DIST_L2, 5)
         - cv2.distanceTransform((~m).astype(np.uint8), cv2.DIST_L2, 5))
    cell = max(8, int(R))
    wob = np.random.default_rng(seed).standard_normal((H // cell + 3, W // cell + 3)).astype(np.float32)
    wob = cv2.resize(wob, ((W // cell + 3) * cell, (H // cell + 3) * cell), interpolation=cv2.INTER_CUBIC)[:H, :W]
    return smoothstep((s + 0.35 * R * wob + R) / (R + R_in)).astype(np.float32)


# The model draws objects at a fixed size in its own 768 px space, so how big painted objects
# come out depends on how much ground one request covers. ~35 m per request gives cars the size
# of real cars; bigger areas are covered by several overlapping tiles, painted one after another.
# Tiles hand over smoothly: each has a window that fades to 0 at its edges (raised cosine over
# TAPER of its side), and a "remaining change" map records what earlier tiles already painted, so
# a later tile only repaints where the earlier one faded out. No tile edge ever cuts the image.
GROUND_M = 35
MAX_TILES = 12
TAPER = 0.15


def tile_side(mpp):
    return int(max(256, min(1024, GROUND_M / mpp))) if mpp else 384


def _starts(a, b, n, side, taper):
    """Tile positions on one axis so every point of [a, b) is in some tile's full-weight middle."""
    lo, hi = a - taper, b + taper
    if hi - lo <= side:
        out = [(lo + hi) / 2 - side / 2]
    else:
        step = side - 2 * taper
        out = [lo + k * step for k in range(int((hi - side - lo) // step) + 1)] + [hi - side]
    return sorted({int(max(0, min(n - side, v))) for v in out})


def tiles_for(change, side):
    H, W = change.shape
    ys, xs = np.nonzero(change > 0.004)
    if not len(xs):
        return []
    sx, sy = min(side, W), min(side, H)
    tx, ty = int(sx * TAPER), int(sy * TAPER)
    out = []
    for y in _starts(ys.min(), ys.max() + 1, H, sy, ty):
        for x in _starts(xs.min(), xs.max() + 1, W, sx, tx):
            if change[y:y + sy, x:x + sx].max() > 0.004:
                out.append((x, y, x + sx, y + sy))
    return out


def window(box, W, H):
    """Raised-cosine weight over a tile, fading to 0 at edges that are not the image's border."""
    x0, y0, x1, y1 = box
    def axis(a, b, n):
        L, t = b - a, max(1, int((b - a) * TAPER))
        d = np.arange(L, dtype=np.float32) + 0.5
        w = np.ones(L, np.float32)
        if a > 0:
            w = np.minimum(w, d / t)
        if b < n:
            w = np.minimum(w, (L - d) / t)
        return 0.5 - 0.5 * np.cos(np.pi * np.clip(w, 0, 1))
    return axis(y0, y1, H)[:, None] * axis(x0, x1, W)[None, :]


def paint_tile(img, change, box, body_base):
    """change: this tile's change map (crop-sized). The server blends the result in itself."""
    crop = img.crop(box)
    k = min(1.0, SEND_MAX / max(crop.size))
    send = (max(8, round(crop.width * k)), max(8, round(crop.height * k)))
    cm = Image.fromarray((change * 255 + 0.5).astype(np.uint8), "L")
    body = {**body_base, "soft": True, "image": b64(crop.resize(send, Image.LANCZOS), "PNG"),
            "mask": b64(cm.resize(send, Image.BILINEAR), "PNG")}
    r = requests.post(CONFIG["url"] + "/inpaint", json=body, timeout=600)
    if not r.ok:
        raise RuntimeError(f"inpainting server: HTTP {r.status_code} {r.text[:200]}")
    out = r.json()
    res = Image.open(io.BytesIO(base64.b64decode(out["image"].split(",")[-1]))).convert("RGB")
    if res.size != crop.size:      # sent smaller: blend again at full size so untouched pixels stay exact
        res = res.resize(crop.size, Image.LANCZOS)
        a = Image.fromarray((smoothstep(change / 0.2) * 255).astype(np.uint8), "L")
        res = Image.composite(res, crop, a)
    img.paste(res, box[:2])
    return out.get("seed")


def plan(size, strokes, mpp=None, soft_m=SOFT_M):
    """How many ~35 m tiles painting these strokes takes (no painting)."""
    return len(tiles_for(change_map(size, strokes, mpp, soft_m), tile_side(mpp)))


def paint(img, strokes, prompt, steps=20, seed=None, guidance=9, soft_m=SOFT_M, mpp=None, max_tiles=MAX_TILES, negative=None):
    """-> (new full image, info). Pixels where the change map is 0 are untouched."""
    info = ensure()
    full = img.convert("RGB").copy()
    if seed is None or str(seed) == "":
        import random
        seed = random.randrange(2 ** 31)
    seed = int(seed)
    change = change_map(full.size, strokes, mpp, soft_m, seed)
    boxes = tiles_for(change, tile_side(mpp))
    if not boxes:
        raise ValueError("paint over the area to change first")
    if len(boxes) > max_tiles:
        raise ValueError(f"that area needs {len(boxes)} tiles of ~{GROUND_M} m (max {max_tiles}); paint a smaller area")
    ys, xs = np.nonzero(change > 0.004)
    t0 = time.time()
    left = change.copy()            # how much change each pixel still needs
    W, H = full.size
    with _lock:   # one painting at a time; the remote server serialises anyway
        for box in boxes:
            x0, y0, x1, y1 = box
            w = window(box, W, H)
            c = left[y0:y1, x0:x1] * w
            if c.max() < 0.02:          # earlier tiles already covered this one
                continue
            base = {"prompt": prompt, "steps": int(steps), "guidance": float(guidance), "seed": seed,
                    **({"negative_prompt": negative} if negative else {})}
            paint_tile(full, c, box, base)
            left[y0:y1, x0:x1] *= 1 - w
    return full, {"seed": seed, "ms": round((time.time() - t0) * 1000), "tiles": len(boxes),
                  "tile_px": tile_side(mpp), "box": [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
                  "soft_m": soft_m, "model": info.get("model")}
