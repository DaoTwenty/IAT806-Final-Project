import base64
import io
import os
import random
import shutil
import threading
import time

import numpy as np
import torch
from diffusers import AutoPipelineForInpainting
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import torch.nn.functional as F
from PIL import Image, ImageFilter
from pydantic import BaseModel

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
os.environ.setdefault("HF_HOME", os.path.join(BASE_DIR, "hf"))

MODELS = {
    "sd15": ("stable-diffusion-v1-5/stable-diffusion-inpainting", 768),
    "sdxl": ("diffusers/stable-diffusion-xl-1.0-inpainting-0.1", 1024),
}
MODEL_KEY = os.environ.get("INPAINT_MODEL", "sd15")
MODEL_ID, DEFAULT_LONG = MODELS.get(MODEL_KEY, (MODEL_KEY, 768))
WORK_LONG = int(os.environ.get("INPAINT_LONG_SIDE", DEFAULT_LONG))
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8189"))
MIN_FREE_GB = float(os.environ.get("MIN_FREE_GB", "5"))
AERIAL_SUFFIX = ", top-down aerial orthophoto, satellite imagery, high detail"
DEFAULT_NEGATIVE = "blurry, distorted, perspective view, oblique angle, text, watermark, people close-up"
FEATHER_PX = int(os.environ.get("FEATHER_PX", "4"))
ORIGINS = os.environ.get(
    "CORS_ORIGINS", "http://localhost:8090,http://127.0.0.1:8090"
).split(",")

if torch.cuda.is_available():
    DEVICE = "cuda"
elif torch.backends.mps.is_available():
    DEVICE = "mps"
else:
    DEVICE = "cpu"
DTYPE = torch.float16 if DEVICE in ("cuda", "mps") else torch.float32


def model_cached(model_id):
    folder = "models--" + model_id.replace("/", "--")
    return os.path.isdir(os.path.join(os.environ["HF_HOME"], "hub", folder, "snapshots"))


def load_pipeline():
    os.makedirs(os.environ["HF_HOME"], exist_ok=True)
    if not model_cached(MODEL_ID):
        free_gb = shutil.disk_usage(os.environ["HF_HOME"]).free / 1e9
        if free_gb < MIN_FREE_GB:
            raise SystemExit(
                f"Refusing to download {MODEL_ID}: only {free_gb:.1f} GB free (< {MIN_FREE_GB} GB)"
            )
    # the fp16 files are half the download; on CPU they are loaded and cast to float32
    kwargs = dict(torch_dtype=DTYPE, variant="fp16")
    if MODEL_KEY == "sd15" or "stable-diffusion-inpainting" in MODEL_ID:
        kwargs.update(safety_checker=None, feature_extractor=None, requires_safety_checker=False)
    pipe = AutoPipelineForInpainting.from_pretrained(MODEL_ID, **kwargs)
    pipe = pipe.to(DEVICE)
    if os.environ.get("ATTENTION_SLICING", "1" if DEVICE == "mps" else "0") == "1":
        pipe.enable_attention_slicing()
    pipe.set_progress_bar_config(disable=True)
    return pipe


def free_memory_mb():
    if DEVICE == "cuda":
        free, _ = torch.cuda.mem_get_info()
        return int(free / 2**20)
    if DEVICE == "mps":
        try:
            limit = torch.mps.recommended_max_memory()
            used = torch.mps.driver_allocated_memory()
            return int((limit - used) / 2**20)
        except Exception:
            return None
    return None


def decode_image(data, mode):
    if "," in data[:100] and data.lstrip().startswith("data:"):
        data = data.split(",", 1)[1]
    try:
        img = Image.open(io.BytesIO(base64.b64decode(data)))
        img.load()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"bad image data: {exc}")
    if mode == "RGB" and img.mode in ("RGBA", "LA", "P"):
        img = img.convert("RGBA")
        bg = Image.new("RGBA", img.size, (0, 0, 0, 255))
        img = Image.alpha_composite(bg, img)
    return img.convert(mode)


def encode_png(img):
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def working_size(w, h):
    scale = WORK_LONG / max(w, h)
    ww = max(64, int(round(w * scale / 8)) * 8)
    hh = max(64, int(round(h * scale / 8)) * 8)
    return ww, hh


def blend_alpha(mask_bin, feather):
    if feather <= 0:
        return mask_bin
    eroded = mask_bin.filter(ImageFilter.MinFilter(2 * feather + 1))
    soft = eroded.filter(ImageFilter.GaussianBlur(feather))
    a = np.asarray(soft, dtype=np.float32) / 255.0
    m = np.asarray(mask_bin, dtype=np.float32) / 255.0
    a = np.maximum(a, 0.0) * m
    return Image.fromarray((a * 255).astype(np.uint8), "L")


def smoothstep(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3 - 2 * x)


def soft_inpaint(img_w, change, prompt, negative, steps, guidance, seed):
    """Gradient-mask inpainting ("differential diffusion"). `change` (0-1 per pixel, working size)
    says how much each pixel may change: 1 = painted from scratch, 0.3 = only the last 30% of the
    denoising (small changes that keep the original's structure), 0 = kept. After every step, pixels
    whose change value is below that step's threshold are put back to the original, noised to the
    current level, so the edit fades into the image instead of stopping at a mask outline."""
    dev = PIPE.device
    gen = torch.Generator("cpu").manual_seed(seed)
    x = torch.from_numpy(np.asarray(img_w, dtype=np.float32) / 127.5 - 1).permute(2, 0, 1)[None]
    with torch.no_grad():
        orig = PIPE.vae.encode(x.to(dev, DTYPE)).latent_dist.mean * PIPE.vae.config.scaling_factor
    c = F.interpolate(torch.from_numpy(change)[None, None], size=orig.shape[-2:], mode="area").to(dev)
    noise = torch.randn(orig.shape, generator=gen).to(dev, DTYPE)
    sch = PIPE.scheduler
    sch.set_timesteps(steps, device=dev)
    ts, n = sch.timesteps.clone(), len(sch.timesteps)

    def pin(lat, k):   # latents going into step k (k == n: the final latents)
        if k >= n:
            thr, ref = 0.0, orig
        else:
            thr, ref = 1 - (k + 1) / n, sch.add_noise(orig, noise, ts[k:k + 1])
        free = (c > thr).to(lat.dtype)
        return lat * free + ref * (1 - free)

    def on_step(pipe, i, t, kw):
        kw["latents"] = pin(kw["latents"], i + 1)
        return kw

    # the inpainting UNet also gets a binary mask: everything that changes more than a little
    cond = Image.fromarray(((change >= 0.25) * 255).astype(np.uint8), "L")
    return PIPE(
        prompt=prompt, negative_prompt=negative, image=img_w, mask_image=cond,
        width=img_w.width, height=img_w.height, num_inference_steps=steps,
        guidance_scale=guidance, strength=1.0, generator=gen, latents=pin(noise.clone(), 0),
        callback_on_step_end=on_step, callback_on_step_end_tensor_inputs=["latents"],
    ).images[0]


def soft_composite(out, image, change):
    """Paste the model's output back through the change map. The VAE round trip shifts colours a
    little, so the output is first matched to the original where little was meant to change; the
    alpha only ramps at the very outside of the map, since inside it the output already blends."""
    o = np.asarray(out, dtype=np.float32)
    g = np.asarray(image, dtype=np.float32)
    ring = change < 0.3
    if ring.sum() > 200:
        o = o + np.clip((g[ring] - o[ring]).mean(0), -15, 15)
    a = smoothstep(change / 0.2)[..., None]
    return Image.fromarray(np.clip(a * o + (1 - a) * g, 0, 255).astype(np.uint8), "RGB")


class InpaintRequest(BaseModel):
    image: str
    mask: str
    prompt: str
    negative_prompt: str | None = None
    steps: int = 30
    guidance: float = 7.5
    strength: float = 0.99
    seed: int | None = None
    raw: bool = False
    soft: bool = False      # mask is a 0-255 change map (gradient masking), not a binary mask


print(f"loading {MODEL_ID} on {DEVICE} ({DTYPE})", flush=True)
t0 = time.time()
PIPE = load_pipeline()
LOCK = threading.Lock()
print(f"loaded in {time.time() - t0:.1f}s", flush=True)

app = FastAPI(title="inpaint-server")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ORIGINS,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    return {
        "ok": True,
        "model": MODEL_ID,
        "device": DEVICE,
        "vram_free_mb": free_memory_mb(),
        "work_long_side": WORK_LONG,
    }


@app.post("/inpaint")
def inpaint(req: InpaintRequest):
    t_start = time.time()
    image = decode_image(req.image, "RGB")
    mask = decode_image(req.mask, "L")
    if mask.size != image.size:
        mask = mask.resize(image.size, Image.BILINEAR if req.soft else Image.NEAREST)
    mask_bin = mask.point(lambda v: 255 if v >= 128 else 0)
    seed = req.seed if req.seed is not None else random.randint(0, 2**31 - 1)

    if (mask if req.soft else mask_bin).getbbox() is None:
        return {"image": encode_png(image), "seed": seed, "ms": int((time.time() - t_start) * 1000)}

    prompt = req.prompt if req.raw else req.prompt.rstrip(" ,.") + AERIAL_SUFFIX
    negative = req.negative_prompt if req.negative_prompt is not None else (None if req.raw else DEFAULT_NEGATIVE)
    steps = max(1, min(int(req.steps), 100))
    strength = max(0.05, min(float(req.strength), 1.0))

    W, H = image.size
    ww, hh = working_size(W, H)
    img_w = image.resize((ww, hh), Image.LANCZOS)
    if req.soft:
        change = np.asarray(mask, dtype=np.float32) / 255.0
        change_w = np.asarray(mask.resize((ww, hh), Image.BILINEAR), dtype=np.float32) / 255.0
        with LOCK:
            out = soft_inpaint(img_w, change_w, prompt, negative, steps, float(req.guidance), seed)
            if DEVICE == "mps":
                torch.mps.empty_cache()
        result = soft_composite(out.convert("RGB").resize((W, H), Image.LANCZOS), image, change)
        ms = int((time.time() - t_start) * 1000)
        print(f"soft inpaint {W}x{H} -> {ww}x{hh} steps={steps} seed={seed} {ms}ms prompt={prompt!r}", flush=True)
        return {"image": encode_png(result), "seed": seed, "ms": ms}
    pipe_mask = mask_bin.filter(ImageFilter.MaxFilter(2 * FEATHER_PX + 1)) if FEATHER_PX > 0 else mask_bin
    mask_w = pipe_mask.resize((ww, hh), Image.NEAREST)

    gen = torch.Generator("cpu").manual_seed(seed)
    with LOCK:
        out = PIPE(
            prompt=prompt,
            negative_prompt=negative,
            image=img_w,
            mask_image=mask_w,
            width=ww,
            height=hh,
            num_inference_steps=steps,
            guidance_scale=float(req.guidance),
            strength=strength,
            generator=gen,
        ).images[0]
        if DEVICE == "mps":
            torch.mps.empty_cache()

    out = out.convert("RGB").resize((W, H), Image.LANCZOS)
    alpha = blend_alpha(mask_bin, FEATHER_PX)
    result = Image.composite(out, image, alpha)
    ms = int((time.time() - t_start) * 1000)
    print(f"inpaint {W}x{H} -> {ww}x{hh} steps={steps} seed={seed} {ms}ms prompt={prompt!r}", flush=True)
    return {"image": encode_png(result), "seed": seed, "ms": ms}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=HOST, port=PORT, log_level="info")
