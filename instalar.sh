#!/bin/bash
# Installs PFG Audit on this Mac, without admin rights (ADR 0006). The docente pastes in Terminal:
#   curl -fsSL https://raw.githubusercontent.com/rubensancor/pfg-audit/main/instalar.sh | bash
# Pasting it again reinstalls: the data, in ~/Library/Application Support/PFG Audit, is never touched.
#
# Fixed names of each version's files in GitHub Releases (used by this script, instalar.ps1, the release workflow
# and the update button; npm run ejecutables builds them):
#   pfg-audit-mac-arm64, pfg-audit-mac-x64, pfg-audit-windows-x64.exe
#
# PFG_AUDIT_DESCARGA: path of a local executable to install instead of downloading one (CI).
set -euo pipefail

app="$HOME/Applications/PFG Audit.app"
binario="$app/Contents/MacOS/pfg-audit"

# Apple Silicon also under Rosetta, where uname -m says x86_64.
if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = 1 ]; then arquitectura=arm64; else arquitectura=x64; fi

descarga="$(mktemp)"
trap 'rm -f "$descarga"' EXIT
if [ -n "${PFG_AUDIT_DESCARGA:-}" ]; then
  cp "$PFG_AUDIT_DESCARGA" "$descarga"
else
  echo "Descargando PFG Audit…"
  curl -fL --progress-bar -o "$descarga" "https://github.com/rubensancor/pfg-audit/releases/latest/download/pfg-audit-mac-$arquitectura"
fi

# A copy already open would keep the port with the old version.
pkill -f "$binario" || true
while pgrep -f "$binario" >/dev/null; do sleep 0.2; done

# Built here, not downloaded, so it carries no quarantine and Gatekeeper lets it open.
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
mv "$descarga" "$binario"
chmod +x "$binario"
# From main, like this script. Without it the app still works, with the blank icon.
curl -fsSL -o "$app/Contents/Resources/icono.icns" \
  "https://raw.githubusercontent.com/rubensancor/pfg-audit/main/docs/img/icono.icns" || echo "No se pudo descargar el icono."
# The app only launches the server apart and ends: so each click on the icon opens another tab, even with the tool open.
cat >"$app/Contents/MacOS/PFG Audit" <<'LANZADOR'
#!/bin/sh
"$(dirname "$0")/pfg-audit" >/dev/null 2>&1 &
LANZADOR
chmod +x "$app/Contents/MacOS/PFG Audit"
cat >"$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>PFG Audit</string>
  <key>CFBundleIdentifier</key><string>io.github.rubensancor.pfg-audit</string>
  <key>CFBundleName</key><string>PFG Audit</string>
  <key>CFBundleIconFile</key><string>icono</string>
  <key>CFBundlePackageType</key><string>APPL</string>
</dict>
</plist>
PLIST
# Finder and the Dock cache the icon of a path: a reinstall over the blank-icon app would keep showing it.
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$app" || true

# In the Dock once: reinstalling keeps the same path, so the icon already there still works.
url="file://${app// /%20}/"
if ! defaults read com.apple.dock persistent-apps 2>/dev/null | grep -qF "$url"; then
  defaults write com.apple.dock persistent-apps -array-add \
    "<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>$url</string><key>_CFURLStringType</key><integer>15</integer></dict></dict></dict>"
  killall Dock || true
fi

open "$app"
echo "PFG Audit está instalado y se abre en tu navegador. Está en Aplicaciones y en el Dock."
