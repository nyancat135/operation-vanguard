#!/usr/bin/env bash
# Build the portable Windows x64 desktop download from the Vite dist output.
# Runs on the Linux GitHub Actions runner; downloads the official Electron win32-x64 runtime.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ELECTRON_VERSION="33.4.11"
ELECTRON_ZIP="$ROOT/desktop/electron-v${ELECTRON_VERSION}-win32-x64.zip"
ELECTRON_URL="https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/electron-v${ELECTRON_VERSION}-win32-x64.zip"

if [ ! -f "$ROOT/dist/index.html" ]; then
  echo "dist/index.html is missing; run npm run build first" >&2
  exit 1
fi

if [ ! -s "$ELECTRON_ZIP" ]; then
  echo "Downloading Electron ${ELECTRON_VERSION} win32-x64 runtime..."
  curl -fsSL --retry 3 -o "$ELECTRON_ZIP" "$ELECTRON_URL"
fi

STAGE="$ROOT/desktop/stage"
APP_DIR="$STAGE/OperationNightfall"
rm -rf "$STAGE"
mkdir -p "$APP_DIR"
unzip -q "$ELECTRON_ZIP" -d "$APP_DIR"

rm -f "$APP_DIR/resources/default_app.asar"
mkdir -p "$APP_DIR/resources/app/dist"
cp -r "$ROOT/dist/." "$APP_DIR/resources/app/dist/"
cp "$ROOT/desktop/main.cjs" "$ROOT/desktop/server.cjs" "$ROOT/desktop/package.json" "$APP_DIR/resources/app/"
cp "$ROOT/desktop/README-WINDOWS.txt" "$APP_DIR/README.txt"
mv "$APP_DIR/electron.exe" "$APP_DIR/OperationNightfall.exe"

OUT_ZIP="$ROOT/operation-nightfall-windows-x64.zip"
rm -f "$OUT_ZIP"
(cd "$STAGE" && zip -qr -9 "$OUT_ZIP" OperationNightfall)
echo "Built $OUT_ZIP ($(du -h "$OUT_ZIP" | cut -f1))"
