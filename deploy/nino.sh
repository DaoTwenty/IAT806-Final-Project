#!/bin/bash
# Deploy the image service ("atlas") to the Mac mini and (re)start it.
#   deploy/nino.sh            code only
#   deploy/nino.sh --data     code + snapshots (first move, or to push local snapshots)
#   deploy/nino.sh --inpaint  code + the inpainting server (~/inpaint-server, restarted)
# Layout on nino: ~/atlas/.venv, ~/atlas/weights (models), ~/atlas/detect (code + snapshots/)
set -euo pipefail
HOST=${ATLAS_HOST:-nino}
HERE="$(cd "$(dirname "$0")/.." && pwd)"

ssh "$HOST" 'mkdir -p ~/atlas/detect/snapshots ~/atlas/weights && ln -sfn ~/atlas/weights ~/atlas/detect/weights'
rsync -az "$HERE"/detect/*.py "$HOST":atlas/detect/
rsync -az "$HERE"/deploy/atlas-start.sh "$HERE"/deploy/atlas-stop.sh "$HOST":atlas/
if [[ "${1:-}" == "--data" ]]; then
  # metadata, detections, shapes and OSM are small; images are fetched again from their tile
  # source on the Mac mini (refetch.py), except painted copies, which only exist here
  rsync -az --include '*.json' --include '*_painted.png' --exclude '*' "$HERE"/detect/snapshots/ "$HOST":atlas/detect/snapshots/
  ssh "$HOST" 'cd ~/atlas/detect && find snapshots -name ".*" -delete; ~/atlas/.venv/bin/python refetch.py snapshots'
fi
if [[ "${1:-}" == "--inpaint" ]]; then
  rsync -az "$HERE"/deploy/inpaint-server/{server.py,start.sh,stop.sh} "$HOST":inpaint-server/
  ssh "$HOST" 'cd ~/inpaint-server && chmod +x start.sh stop.sh && ./stop.sh; ./start.sh'
fi
ssh "$HOST" 'chmod +x ~/atlas/atlas-start.sh ~/atlas/atlas-stop.sh && ~/atlas/atlas-stop.sh; ~/atlas/atlas-start.sh'
