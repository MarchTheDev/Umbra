#!/usr/bin/env bash
# Gathers the Linux release files into artifacts/, after `tauri build` has made the binary, the deb and the rpm.
set -euo pipefail
cd "$(dirname "$0")/../.."

version=$(cat VERSION)
binary=src-tauri/target/release/umbra
icon=src-tauri/icons/128x128.png
bundles=src-tauri/target/release/bundle
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p artifacts

cp "$bundles"/deb/*.deb "artifacts/Umbra-$version.deb"
cp "$bundles"/rpm/*.rpm "artifacts/Umbra-$version.rpm"

portable="$work/Umbra-$version-portable"
mkdir "$portable"
cp "$binary" LICENSE "$portable/"
cp packaging/linux/portable-readme.txt "$portable/README.txt"
tar -czf "artifacts/Umbra-$version-portable.tar.gz" -C "$work" "$(basename "$portable")"

# Built by hand: linuxdeploy would copy WebKitGTK in, which is large and breaks on other distributions.
appdir="$work/Umbra.AppDir"
install -Dm755 "$binary" "$appdir/usr/bin/umbra"
install -Dm755 packaging/linux/AppRun "$appdir/AppRun"
install -Dm644 packaging/linux/umbra.desktop "$appdir/umbra.desktop"
install -Dm644 "$icon" "$appdir/umbra.png"
install -Dm644 LICENSE "$appdir/usr/share/licenses/umbra/LICENSE"
curl -fsSL -o "$work/appimagetool" \
  https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-x86_64.AppImage
echo "ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0  $work/appimagetool" | sha256sum --check
chmod +x "$work/appimagetool"
ARCH=x86_64 "$work/appimagetool" --appimage-extract-and-run "$appdir" "artifacts/Umbra-$version.AppImage"
