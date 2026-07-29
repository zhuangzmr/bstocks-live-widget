#!/bin/zsh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
APP_NAME="BStocks Widget.app"
INSTALLED_APP="$HOME/Applications/$APP_NAME"
LAUNCH_AGENT="$HOME/Library/LaunchAgents/com.local.bstocks.widget.plist"
ICONSET="$ROOT/bstocks.iconset"

cd "$ROOT"
npm install --no-audit --no-fund

rm -rf "$ICONSET" "$ROOT/build"
mkdir -p "$ICONSET" "$HOME/Applications" "$HOME/Library/LaunchAgents"
MASTER="$ROOT/bstocks-mark.svg.png"
if [[ ! -f "$MASTER" ]]; then
  echo "Missing icon source: $MASTER" >&2
  exit 1
fi
cp "$MASTER" "$ROOT/icon.png"
for item in "16 icon_16x16.png" "32 icon_16x16@2x.png" "32 icon_32x32.png" "64 icon_32x32@2x.png" "128 icon_128x128.png" "256 icon_128x128@2x.png" "256 icon_256x256.png" "512 icon_256x256@2x.png" "512 icon_512x512.png" "1024 icon_512x512@2x.png"; do
  size="${item%% *}"
  name="${item#* }"
  sips -z "$size" "$size" "$MASTER" --out "$ICONSET/$name" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$ROOT/bstocks.icns"

ELECTRON_VERSION="$(node -p "require('./node_modules/electron/package.json').version")"
ELECTRON_ZIP="$(find "$HOME/Library/Caches/electron" -type f -name "electron-v${ELECTRON_VERSION}-darwin-arm64.zip" -print -quit 2>/dev/null || true)"
if [[ -n "$ELECTRON_ZIP" ]]; then
  npm run package -- --electron-zip-dir="${ELECTRON_ZIP:h}"
else
  npm run package
fi

SOURCE_APP="$ROOT/build/BStocks Widget-darwin-arm64/$APP_NAME"
launchctl bootout "gui/$(id -u)/com.local.bstocks.widget" 2>/dev/null || true
pkill -f "$INSTALLED_APP/Contents/MacOS/BStocks Widget" 2>/dev/null || true
rm -rf "$INSTALLED_APP"
ditto "$SOURCE_APP" "$INSTALLED_APP"
cp "$ROOT/bstocks.icns" "$INSTALLED_APP/Contents/Resources/bstocks.icns"
/usr/libexec/PlistBuddy -c "Set :CFBundleIconFile bstocks.icns" "$INSTALLED_APP/Contents/Info.plist" 2>/dev/null || \
  /usr/libexec/PlistBuddy -c "Add :CFBundleIconFile string bstocks.icns" "$INSTALLED_APP/Contents/Info.plist"
codesign --force --deep --sign - "$INSTALLED_APP" >/dev/null

cat > "$LAUNCH_AGENT" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.local.bstocks.widget</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/open</string>
    <string>-n</string>
    <string>$INSTALLED_APP</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><false/>
  <key>StandardOutPath</key><string>/tmp/BStocksWidget.log</string>
  <key>StandardErrorPath</key><string>/tmp/BStocksWidget.error.log</string>
</dict>
</plist>
PLIST

launchctl bootstrap "gui/$(id -u)" "$LAUNCH_AGENT"
: > /tmp/BStocksWidget.log
: > /tmp/BStocksWidget.error.log
launchctl kickstart -k "gui/$(id -u)/com.local.bstocks.widget"
echo "$INSTALLED_APP"
