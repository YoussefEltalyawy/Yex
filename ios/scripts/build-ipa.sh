#!/usr/bin/env bash
# Builds an unsigned YEX.ipa for sideloading with SideStore (which re-signs it on device).
set -euo pipefail
cd "$(dirname "$0")/.."
command -v xcodegen >/dev/null && xcodegen generate --quiet
BUILD=build/ipa
rm -rf "$BUILD"
xcodebuild -project YEX.xcodeproj -scheme YEX -configuration Release -sdk iphoneos \
  -destination 'generic/platform=iOS' -derivedDataPath "$BUILD/dd" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build | tail -n 3
APP="$BUILD/dd/Build/Products/Release-iphoneos/YEX.app"
[ -x "$APP/YEX" ] || { echo "YEX.app was not produced" >&2; exit 1; }
mkdir -p "$BUILD/Payload"
cp -R "$APP" "$BUILD/Payload/"
(cd "$BUILD" && zip -qry ../../YEX.ipa Payload)
unzip -l YEX.ipa | grep "Payload/YEX.app/Info.plist" >/dev/null || { echo "invalid IPA" >&2; exit 1; }
echo "Built $(pwd)/YEX.ipa ($(du -h YEX.ipa | cut -f1))"
