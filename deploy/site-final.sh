#!/bin/bash
# Copy the final submission (final/) into the course site (the iat806 repo):
#   projects/iat-806/final-project/demo/   (static files only; no server, no backend)
# The page next to it (index.html: write-up, video, abstract) is edited by hand in the site repo.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
SITE="${SITE:-$HERE/../iat806}"
DEST="$SITE/projects/iat-806/final-project/demo"
mkdir -p "$DEST"
rsync -a --delete --exclude 'engine/test.html' --exclude 'engine/README.md' "$HERE/final/" "$DEST/"
du -sh "$DEST"
