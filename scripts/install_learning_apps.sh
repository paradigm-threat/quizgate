#!/usr/bin/env bash
# Sideload educational APKs onto the QuizGate tablet (SM-X210).
# Usage: SERIAL=<adb-id> ./scripts/install_learning_apps.sh
# Optional: INCLUDE_EXTRA=1 to also install LetterBox / Learning Memory / Counting.
# Does not force-stop QuizGate; runs ensure_a11y.sh after installs.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SERIAL="${SERIAL:?Set SERIAL to the adb device id (e.g. R95YA000ARX)}"
ADB=(adb -s "$SERIAL")
OUT="${ROOT}/build/learning-apks"
mkdir -p "$OUT"
INCLUDE_EXTRA="${INCLUDE_EXTRA:-0}"

echo "== device =="
"${ADB[@]}" get-state
ABI=$("${ADB[@]}" shell getprop ro.product.cpu.abi | tr -d '\r')
echo "abi=$ABI"

download() {
  local url="$1" dest="$2"
  if [[ -f "$dest" ]]; then
    echo "have $(basename "$dest")"
    return 0
  fi
  echo "get $(basename "$dest")"
  curl -fsSL --retry 3 -o "$dest.partial" "$url"
  mv "$dest.partial" "$dest"
}

install_apk() {
  local apk="$1"
  echo "install $(basename "$apk")"
  "${ADB[@]}" install -r "$apk"
}

# --- GCompris (official KDE arm64; SM-X210 is arm64-v8a) ---
GC_URL="https://download.kde.org/stable/gcompris/qt/android/GCompris-Android-release-signed-aligned-arm64-v8a-dl-26.2.apk"
GC_APK="$OUT/GCompris-arm64-26.2.apk"
if [[ "$ABI" != arm64-v8a* ]]; then
  echo "WARN: device abi=$ABI — arm64 APK may fail; see docs/TABLET_LEARNING_APPS.md"
fi
download "$GC_URL" "$GC_APK"
install_apk "$GC_APK"

# --- F-Droid extras (direct APK from f-droid.org CDN) ---
# Package pages: https://f-droid.org/en/packages/<id>/
fdroid_apk() {
  local pkg="$1" ver="$2" name="$3"
  # F-Droid repo APK path pattern
  local url="https://f-droid.org/repo/${pkg}_${ver}.apk"
  local dest="$OUT/${name}.apk"
  download "$url" "$dest" || {
    echo "WARN: F-Droid download failed for $pkg (url may have moved) — skip $name"
    return 0
  }
  install_apk "$dest" || echo "WARN: install failed $name"
}

if [[ "$INCLUDE_EXTRA" == "1" ]]; then
  # Versions as of research pass — if 404, open F-Droid page and update ver.
  fdroid_apk "ch.cryptobit.letterbox" "9" "LetterBox" || true
  fdroid_apk "eu.quelltext.memory" "7" "LearningMemory" || true
  fdroid_apk "eu.quelltext.counting" "3" "LearnCounting" || true
fi

echo
echo "== Play-only (install on-device or supply APK paths) =="
echo "  Curious Reader:     org.curiouslearning.container"
echo "  Feed The Monster:   com.eduapp4syria.feedthemonsterENGLISH"
echo "  Khan Academy Kids:  org.khankids.android"
echo "  ScratchJr:          org.scratchjr.android"
echo "Pass EXTRA_APKS=\"/path/a.apk /path/b.apk\" to install downloaded Play APKs."

if [[ -n "${EXTRA_APKS:-}" ]]; then
  for apk in $EXTRA_APKS; do
    install_apk "$apk"
  done
fi

echo
SERIAL="$SERIAL" "$ROOT/scripts/ensure_a11y.sh"
echo
echo "== packages present =="
"${ADB[@]}" shell pm list packages | tr -d '\r' | rg -i 'gcompris|curious|feedthemonster|letterbox|memory|counting|khankids|scratchjr' || true
echo "OK — see docs/TABLET_LEARNING_APPS.md"
