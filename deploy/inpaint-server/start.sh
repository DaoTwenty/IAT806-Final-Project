#!/bin/bash
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
if [ -f server.pid ] && kill -0 "$(cat server.pid)" 2>/dev/null; then
  echo "already running (pid $(cat server.pid))"
  exit 0
fi
export HF_HOME="$DIR/hf"
export PORT="${PORT:-8189}"
export PYTORCH_ENABLE_MPS_FALLBACK=1
nohup "$DIR/.venv/bin/python" "$DIR/server.py" >> "$DIR/server.log" 2>&1 < /dev/null &
echo $! > server.pid
echo "started pid $(cat server.pid) on 127.0.0.1:$PORT, log: $DIR/server.log"
