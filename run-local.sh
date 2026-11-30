#!/bin/bash
# City Score with live editing: the inpainting server and the page server, on this computer.
# Ctrl-C stops both. Then open http://localhost:8090/web/city.html
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
PY="$HERE/detect/.venv/bin/python"
if [ ! -x "$PY" ]; then
  echo "Set up Python first (3.11):"
  echo "  python3.11 -m venv detect/.venv && detect/.venv/bin/pip install -r requirements.txt"
  exit 1
fi
# full-resolution images of the three cities (only the first time; ~25 MB each)
"$PY" "$HERE/detect/refetch.py" "$HERE/detect/snapshots" nyc_east_village paris_etoile barcelona_eixample
# inpainting server (the first start downloads the model, ~2 GB)
"$HERE/deploy/inpaint-local.sh" &
INP=$!
trap 'kill $INP 2>/dev/null' EXIT
echo "waiting for the inpainting model to load..."
until curl -sf http://127.0.0.1:8189/health >/dev/null; do
  sleep 2
  kill -0 $INP 2>/dev/null || { echo "the inpainting server stopped; see the messages above"; exit 1; }
done
echo "City Score: http://localhost:8090/web/city.html"
INPAINT_SSH= INPAINT_URL=http://127.0.0.1:8189 "$PY" "$HERE/detect/server.py"
