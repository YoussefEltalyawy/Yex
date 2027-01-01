#!/usr/bin/env bash
# Builds an unsigned YEX.ipa for sideloading with SideStore (which re-signs it on device).
set -euo pipefail
cd "$(dirname "$0")/.."
command -v xcodegen >/dev/null && xcodegen generate --quiet
BUILD=build/ipa
LOG=build/ipa.log
rm -rf "$BUILD"
mkdir -p build
xcodebuild -project YEX.xcodeproj -scheme YEX -configuration Release -sdk iphoneos \
  -destination 'generic/platform=iOS' -derivedDataPath "$BUILD/dd" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build >"$LOG" 2>&1 || {
  grep -E "error:|warning: unre|\*\* BUILD" "$LOG" | sort -u | head -n 80 >&2
  exit 1
}
tail -n 3 "$LOG"
APP="$BUILD/dd/Build/Products/Release-iphoneos/YEX.app"
[ -x "$APP/YEX" ] || { echo "YEX.app was not produced" >&2; exit 1; }
# No certificate: ad-hoc signatures only carry the App Group entitlement so SideStore or iLoader
# can create the group shared by the app and its widgets when it re-signs.
codesign -f -s - --entitlements YEXWidgets/YEXWidgets.entitlements "$APP/PlugIns/YEXWidgets.appex"
codesign -f -s - --entitlements YEX/YEX.entitlements "$APP"
VERSION=$(/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Info.plist")
BUILD_NUMBER=$(/usr/libexec/PlistBuddy -c "Print CFBundleVersion" "$APP/Info.plist")
IPA="YEX-$VERSION-unsigned.ipa"
mkdir -p "$BUILD/Payload"
cp -R "$APP" "$BUILD/Payload/"
rm -f YEX-*-unsigned.ipa YEX.ipa
(cd "$BUILD" && zip -qry "../../$IPA" Payload)
unzip -l "$IPA" | grep "Payload/YEX.app/Info.plist" >/dev/null || { echo "invalid IPA" >&2; exit 1; }
echo "Built $(pwd)/$IPA (version $VERSION, build $BUILD_NUMBER, $(du -h "$IPA" | cut -f1))"
