#!/usr/bin/env bash
# Builds the small, signed release APK (R8-shrunk, compressed). Output: TutionLy.apk
# Signing values must exist outside the project (never commit them):
#   TUTIONLY_STORE_FILE, TUTIONLY_STORE_PASSWORD, TUTIONLY_KEY_ALIAS, TUTIONLY_KEY_PASSWORD
# as environment variables or in ~/.gradle/gradle.properties. See README.md.
# Optional: ABIS="arm64-v8a,x86_64" ./build-release.sh   (default arm64-v8a = modern phones)
set -euo pipefail
cd "$(dirname "$0")"
if [ -z "${TUTIONLY_STORE_FILE:-}" ] && ! grep -q TUTIONLY_STORE_FILE "$HOME/.gradle/gradle.properties" 2>/dev/null; then
  echo "Signing not configured. See README.md › Release signing." >&2
  exit 1
fi
[ -d node_modules ] || npm ci
npx jest --silent
cd android
./gradlew assembleRelease -PreactNativeArchitectures="${ABIS:-arm64-v8a}"
cp app/build/outputs/apk/release/app-release.apk ../TutionLy.apk
echo "APK: $(cd .. && pwd)/TutionLy.apk"
