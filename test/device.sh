#!/bin/sh
# Installs the app on a running emulator, plays it, then hammers it with random input and looks for crashes.
set -eu
APK=app/build/outputs/apk/debug/app-debug.apk
PKG=com.wallloop.daily
mkdir -p shots
adb install -r "$APK"
adb logcat -c
node test/device.js shots
adb shell monkey -p "$PKG" --pct-syskeys 0 --pct-appswitch 5 --throttle 20 -s 7 5000 > shots/monkey.txt 2>&1 || { tail -30 shots/monkey.txt; exit 1; }
adb logcat -d > shots/logcat.txt
if grep -E "FATAL EXCEPTION|ANR in $PKG|Renderer process .* crash" shots/logcat.txt; then echo "The app crashed"; exit 1; fi
grep -q "Events injected: 5000" shots/monkey.txt
echo "No crashes in 5,000 random events."
