#!/bin/bash
# Copy the map (v2/) into the course site (the iat806 repo) as the second midpoint submission:
#   projects/iat-806/final-project-midpoint-2/demo/   (only the files the page needs; no server)
# The page next to it (index.html) is edited by hand in the site repo.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
SITE="${SITE:-$HERE/../iat806}"
DEST="$SITE/projects/iat-806/final-project-midpoint-2/demo"
mkdir -p "$DEST/js" "$DEST/audio"
cp "$HERE"/v2/{index.html,style.css} "$DEST/"
rsync -a --delete --exclude catalogue.js --exclude scenes.js "$HERE/v2/js/" "$DEST/js/"
cp "$HERE/v2/audio/city-worklet.js" "$DEST/audio/"
du -sh "$DEST"
