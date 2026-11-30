#!/bin/bash
# Stop the atlas image service on the Mac mini.
if [[ -f ~/atlas/server.pid ]] && kill "$(cat ~/atlas/server.pid)" 2>/dev/null; then
  echo "atlas stopped"; rm -f ~/atlas/server.pid
fi
exit 0
