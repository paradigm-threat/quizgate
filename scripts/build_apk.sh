#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="${ANDROID_HOME:-$HOME/Android/Sdk}"
BT="$(ls -d "$SDK"/build-tools/*/ | sort -V | tail -1)"
# Compile against API 36 when present (Play new-app target). Fall back only if missing.
PLAT=""
for v in 36 35 34; do
  if [[ -f "$SDK/platforms/android-$v/android.jar" ]]; then
    PLAT="$SDK/platforms/android-$v/android.jar"
    break
  fi
done
if [[ -z "$PLAT" ]]; then
  echo "error: no Android platform jar under $SDK/platforms (need android-36)" >&2
  exit 1
fi
if [[ "$PLAT" != *android-36* ]]; then
  echo "warning: compiling against $PLAT; Play new apps need platforms;android-36" >&2
fi
OUT="$ROOT/build/apk"
rm -rf "$OUT"
source "$ROOT/scripts/compile_android.sh"
compile_android apk "$OUT"

# Sideload / CI still uses the local debug keystore. Play AAB needs a human
# release keystore that is never committed.
KS="$ROOT/debug.keystore"
if [[ ! -f "$KS" ]]; then
  keytool -genkeypair -v -keystore "$KS" -storepass android -keypass android \
    -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=QuizGate,O=Clevertree,C=US"
fi
"$BT/zipalign" -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
"$BT/apksigner" sign --ks "$KS" --ks-pass pass:android --key-pass pass:android \
  --out "$OUT/QuizGate.apk" "$OUT/aligned.apk"
"$BT/apksigner" verify "$OUT/QuizGate.apk"
ls -la "$OUT/QuizGate.apk"
echo "APK=$OUT/QuizGate.apk"
echo "PLAT=$PLAT"
