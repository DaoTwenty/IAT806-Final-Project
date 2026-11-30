#!/bin/bash
# Run the inpainting server on this laptop (CPU) instead of nino: 127.0.0.1:8189.
# Uses detect/.venv. Smaller working size (512 px) to keep CPU time per tile down.
# Then start the page server with:  INPAINT_SSH= detect/.venv/bin/python detect/server.py
HERE="$(cd "$(dirname "$0")/.." && pwd)"
export HF_HOME="${HF_HOME:-$HOME/.cache/huggingface}"
export INPAINT_LONG_SIDE="${INPAINT_LONG_SIDE:-512}"
export PORT="${PORT:-8189}" HOST=127.0.0.1
export CORS_ORIGINS="http://localhost:8090,http://127.0.0.1:8090"
exec "$HERE/detect/.venv/bin/python" "$HERE/deploy/inpaint-server/server.py"
