#!/bin/bash
# Start the atlas image service on the Mac mini (idempotent). Logs: ~/atlas/server.log
cd ~/atlas/detect
if [[ -f ~/atlas/server.pid ]] && kill -0 "$(cat ~/atlas/server.pid)" 2>/dev/null; then
  echo "atlas already running (pid $(cat ~/atlas/server.pid))"; exit 0
fi
# the Tailscale address (100.x); ATLAS_HOST overrides
IP=${ATLAS_HOST:-$(ifconfig | awk '/inet 100\./{print $2; exit}')}
IP=${IP:-127.0.0.1}
export ATLAS_DEVICE=mps PYTORCH_ENABLE_MPS_FALLBACK=1
export INPAINT_URL=http://127.0.0.1:8189 INPAINT_SSH=
nohup ~/atlas/.venv/bin/python server.py --host "$IP" --port 3460 --api-only \
  --midigpt http://127.0.0.1:3457 >> ~/atlas/server.log 2>&1 &
echo $! > ~/atlas/server.pid
echo "atlas started on http://$IP:3460 (pid $!)"
