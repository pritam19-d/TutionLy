#!/usr/bin/env bash
# Builds a standalone debug APK (JS bundle embedded, no Metro needed).
# Output: TutionLy-debug.apk (copy of android/app/build/outputs/apk/debug/app-debug.apk)
# Optional: ABIS="arm64-v8a,x86_64" ./build-debug.sh   (default arm64-v8a = modern phones)
set -euo pipefail
cd "$(dirname "$0")"
[ -d node_modules ] || npm ci
npx jest --silent
cd android
./gradlew assembleDebug -PreactNativeArchitectures="${ABIS:-arm64-v8a}"
cp app/build/outputs/apk/debug/app-debug.apk ../TutionLy-debug.apk
echo "APK: $(cd .. && pwd)/TutionLy-debug.apk"
