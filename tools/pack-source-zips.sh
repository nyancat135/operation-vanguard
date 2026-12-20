#!/usr/bin/env bash
# Builds the three source archives used to populate the public GitHub repository.
# Each file stays under the 25 MiB site asset limit.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="public/download"
mkdir -p "$OUT" dist/download
rm -f "$OUT"/operation-vanguard-source-*.zip
zip -9 -qr "$OUT/operation-vanguard-source-code.zip" \
  .github .gitignore README.md desktop docs index.html package.json package-lock.json \
  site site.manifest.json SITE_ID src tests tools worker public \
  -x 'public/assets/*' 'public/download/*' '*.DS_Store'
zip -9 -qr "$OUT/operation-vanguard-source-assets-a.zip" public/assets/chars public/assets/maps
zip -9 -qr "$OUT/operation-vanguard-source-assets-b.zip" public/assets \
  -x 'public/assets/chars/*' 'public/assets/maps/*'
cp "$OUT"/operation-vanguard-source-*.zip dist/download/
ls -l "$OUT"/operation-vanguard-source-*.zip
