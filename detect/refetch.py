#!/usr/bin/env python3
"""Rebuild snapshot images from their recorded tile source instead of copying them.

Every fetched snapshot's <name>.json keeps its tile URL, bbox and zoom, so a machine with good
internet can fetch the tiles again rather than receive large PNGs over a slow link. Snapshots
that already have a PNG, uploads and painted copies (no tile source to fetch from) are skipped.

    python refetch.py snapshots/                     # every snapshot without a PNG
    python refetch.py snapshots/ nyc_east_village    # only these
"""
import json
import os
import sys

from fetch_snapshot import snapshot


def main(folder, only=()):
    for f in sorted(os.listdir(folder)):
        if not f.endswith(".json") or f.count(".") > 1:      # only <name>.json, not .points/.shapes/.osm
            continue
        if only and f[:-5] not in only:
            continue
        base = os.path.join(folder, f[:-5])
        if os.path.exists(base + ".png"):
            continue
        with open(base + ".json") as fh:
            meta = json.load(fh)
        if not meta.get("source", "").startswith("http") or meta.get("painted_from"):
            print(f"skip {f[:-5]}: no tile source to fetch from")
            continue
        new = snapshot(meta["source"], meta["bbox"], meta["zoom"], base, meta.get("attribution", ""),
                       meta.get("license", "CC-BY 4.0"))
        with open(base + ".json", "w") as fh:          # keep the extra fields (title, role, date...)
            json.dump({**meta, **new}, fh, indent=2)
        print(f"fetched {f[:-5]}  {new['width']}x{new['height']}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "snapshots"),
         set(sys.argv[2:]))
