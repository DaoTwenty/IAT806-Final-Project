#!/usr/bin/env python3
"""Serve the map page, and forward its OSC messages to Pd, Max or anything else listening on UDP.

A web page can't send UDP, so the page POSTs JSON to /osc on this same server, and this sends
each message as OSC. Standard library only — no packages to install.

    python3 serve.py                      # page on http://127.0.0.1:8078, OSC to 127.0.0.1:9000
    python3 serve.py --osc-port 9001 -v   # another OSC port, print every message
    python3 serve.py --tailscale          # also https://<this machine>.ts.net:8443, only for your tailnet

POST /osc   {"messages": [["/drone/notes", "ffff", 48, 55, 64, 71], ["/drone/root", "i", 5], ...]}
            (address, OSC type tags — f float, i int, s string — then the values)
"""
import argparse
import json
import os
import shutil
import socket
import ssl
import struct
import subprocess
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))


def osc_string(s):
    b = s.encode()
    return b + b"\0" * (4 - len(b) % 4)   # null-terminated, padded to 4 bytes


def osc_message(address, tags, values):
    data = b""
    for t, v in zip(tags, values):
        if t == "f":
            data += struct.pack(">f", float(v))
        elif t == "i":
            data += struct.pack(">i", int(v))
        else:
            data += osc_string(str(v))
    return osc_string(address) + osc_string("," + tags) + data


ThreadingHTTPServer.request_queue_size = 64   # a page load opens many connections at once


class Handler(SimpleHTTPRequestHandler):
    osc_target = ("127.0.0.1", 9000)
    verbose = False
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)

    def do_POST(self):
        if self.path != "/osc":
            self.send_error(404)
            return
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            sent = 0
            for m in body.get("messages", []):
                address, tags, *values = m
                if not (isinstance(address, str) and address.startswith("/") and len(tags) == len(values)):
                    continue
                self.sock.sendto(osc_message(address, tags, values), self.osc_target)
                sent += 1
                if self.verbose:
                    print(address, *values)
            out = json.dumps({"sent": sent, "to": "%s:%d" % self.osc_target}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(out)))
            self.end_headers()
            self.wfile.write(out)
        except (ValueError, TypeError) as err:
            self.send_error(400, str(err))

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")   # always the newest version of the page
        super().end_headers()

    def log_message(self, fmt, *args):
        if self.verbose or not self.path.startswith("/osc"):
            super().log_message(fmt, *args)


def serve_tailnet(port, handler):
    """the same page over HTTPS on this machine's Tailscale address (browsers only allow the sound engine over HTTPS)"""
    ts = shutil.which("tailscale") or "/Applications/Tailscale.app/Contents/MacOS/Tailscale"
    run = lambda *a: subprocess.run([ts, *a], check=True, capture_output=True, text=True).stdout
    me = json.loads(run("status", "--json", "--peers=false"))["Self"]
    name, ip = me["DNSName"].rstrip("."), next(x for x in me["TailscaleIPs"] if "." in x)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    with tempfile.NamedTemporaryFile("w") as f:            # the certificate and key: read once, not kept
        f.write(run("cert", "--cert-file=-", "--key-file=-", name))
        f.flush()
        ctx.load_cert_chain(f.name)
    server = ThreadingHTTPServer((ip, port), handler)
    server.socket = ctx.wrap_socket(server.socket, server_side=True, do_handshake_on_connect=False)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print(f"Tailnet: https://{name}:{port}", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8078, help="web page port")
    ap.add_argument("--osc-host", default="127.0.0.1")
    ap.add_argument("--osc-port", type=int, default=9000)
    ap.add_argument("--tailscale", action="store_true", help="also serve to your tailnet, over HTTPS")
    ap.add_argument("--tailscale-port", type=int, default=8443)
    ap.add_argument("-v", "--verbose", action="store_true")
    a = ap.parse_args()
    Handler.osc_target = (a.osc_host, a.osc_port)
    Handler.verbose = a.verbose
    handler = partial(Handler, directory=HERE)
    server = ThreadingHTTPServer(("127.0.0.1", a.port), handler)
    print(f"Map: http://127.0.0.1:{a.port}   OSC -> {a.osc_host}:{a.osc_port}", flush=True)
    if a.tailscale:
        serve_tailnet(a.tailscale_port, handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
