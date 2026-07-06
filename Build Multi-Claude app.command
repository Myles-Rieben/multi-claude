#!/bin/bash
# Double-click to build the standalone Multi-Claude.app.
# (Now also sets up the terminal module for Code-session panes.)
cd "$(dirname "$0")"
echo "Building Multi-Claude.app — please wait, this can take a few minutes..."
echo ""

# 1) Install dependencies (incl. node-pty + xterm for the terminal panes).
echo "Installing dependencies..."
npm install || { echo "npm install failed"; exit 1; }

# 2) Rebuild the native terminal module (node-pty) for Electron's version.
echo "Rebuilding the terminal module for Electron (one-time per update)..."
./node_modules/.bin/electron-rebuild -f -w node-pty || echo "  (terminal rebuild had issues — Code panes may be unavailable)"

# 3) Build a proper macOS .icns from icon.png (valid app icon).
if [ -f icon.png ]; then
  echo "Generating app icon..."
  rm -rf icon.iconset && mkdir icon.iconset
  for s in 16 32 128 256 512; do
    sips -z $s $s icon.png --out "icon.iconset/icon_${s}x${s}.png" >/dev/null 2>&1
    d=$((s * 2))
    sips -z $d $d icon.png --out "icon.iconset/icon_${s}x${s}@2x.png" >/dev/null 2>&1
  done
  iconutil -c icns icon.iconset -o icon.icns && echo "  icon.icns rebuilt (valid)."
  rm -rf icon.iconset
fi

# 4) Package the app.
npm run package

# 5) Refresh the icon cache.
touch "dist/Multi-Claude-darwin-arm64/Multi-Claude.app" 2>/dev/null
killall Dock 2>/dev/null

echo ""
echo "Done. If the DOCK still shows the old icon, drag it off the dock and re-add it."
open dist/*/ 2>/dev/null || open dist
