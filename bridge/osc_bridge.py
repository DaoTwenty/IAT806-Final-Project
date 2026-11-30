#!/usr/bin/env python3
"""WebSocket -> OSC bridge. Browsers can't send UDP, so the page sends JSON here and this
forwards it as OSC.

    ../detect/.venv/bin/python osc_bridge.py                 # OSC to 127.0.0.1:9000
    ../detect/.venv/bin/python osc_bridge.py --port 9001 -v  # another port, print every message

From the page (ws://localhost:8091):
    {"address": "/note", "args": [60, 100, 250, 1]}     -> OSC /note 60 100 250 1
    {"config": {"host": "127.0.0.1", "port": 9000}}     -> retarget this connection

Only pages served from localhost:8090 may connect.
"""
import argparse
import asyncio
import json

from pythonosc.udp_client import SimpleUDPClient
from websockets.asyncio.server import serve

ORIGINS = ["http://localhost:8090", "http://127.0.0.1:8090"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ws-port", type=int, default=8091)
    ap.add_argument("--host", default="127.0.0.1", help="default OSC destination host")
    ap.add_argument("--port", type=int, default=9000, help="default OSC destination port")
    ap.add_argument("-v", "--verbose", action="store_true")
    args = ap.parse_args()

    async def handler(ws):
        target = (args.host, args.port)
        client = SimpleUDPClient(*target)
        print(f"page connected -> OSC {target[0]}:{target[1]}")
        async for raw in ws:
            try:
                m = json.loads(raw)
            except ValueError:
                continue
            if "config" in m:
                c = m["config"] or {}
                target = (str(c.get("host") or args.host), int(c.get("port") or args.port))
                client = SimpleUDPClient(*target)
                print(f"OSC target -> {target[0]}:{target[1]}")
                continue
            addr = m.get("address")
            if not isinstance(addr, str) or not addr.startswith("/"):
                continue
            vals = m.get("args", [])
            client.send_message(addr, vals if isinstance(vals, list) else [vals])
            if args.verbose:
                print(addr, *vals)
        print("page disconnected")

    async def run():
        async with serve(handler, "127.0.0.1", args.ws_port, origins=ORIGINS):
            print(f"OSC bridge  ws://localhost:{args.ws_port}  ->  OSC {args.host}:{args.port}")
            await asyncio.Future()

    try:
        asyncio.run(run())
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
