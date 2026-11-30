#!/bin/bash
# Copy the static City Score demo into the course site (the iat806 repo) as the midpoint submission:
#   projects/iat-806/final-project-midpoint/demo/   (only the files city.html needs)
# The page next to it (index.html: write-up, instructions) is edited by hand in the site repo.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
SITE="${SITE:-$HERE/../iat806}"
DEST="$SITE/projects/iat-806/final-project-midpoint/demo"
mkdir -p "$DEST/js/music" "$DEST/js/scanners" "$DEST/js/outputs" "$DEST/data/cities"
cp "$HERE/web/city.html" "$HERE/web/city.css" "$DEST/"
cp "$HERE"/web/js/{city-page.js,points-view.js,piano-roll.js} "$DEST/js/"
cp "$HERE"/web/js/music/{city.js,strokes.js,notes.js,styles.js,transport.js} "$DEST/js/music/"
cp "$HERE"/web/js/scanners/{base.js,linear.js,circle.js} "$DEST/js/scanners/"
cp "$HERE/web/js/outputs/city-synth.js" "$DEST/js/outputs/"
rsync -a --delete "$HERE/web/data/cities/" "$DEST/data/cities/"
du -sh "$DEST"
