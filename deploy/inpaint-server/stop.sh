#!/bin/bash
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
if [ ! -f server.pid ]; then
  echo "not running (no pid file)"
  exit 0
fi
PID="$(cat server.pid)"
if kill -0 "$PID" 2>/dev/null; then
  kill "$PID"
  for i in 1 2 3 4 5 6 7 8 9 10; do
    kill -0 "$PID" 2>/dev/null || break
    sleep 1
  done
  kill -0 "$PID" 2>/dev/null && kill -9 "$PID"
  echo "stopped pid $PID"
else
  echo "pid $PID not running"
fi
rm -f server.pid
