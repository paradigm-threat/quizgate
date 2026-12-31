#!/usr/bin/env bash
# Build and validate an upload-key-signed Android App Bundle for Internal Testing.
set +x
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
umask 077
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
BT="$SDK/build-tools/36.0.0"
PLAT="$SDK/platforms/android-36/android.jar"
BUNDLETOOL="${BUNDLETOOL:-bundletool}"
: "${QUIZGATE_UPLOAD_KEYSTORE:?Set the external Play upload keystore path}"
: "${QUIZGATE_UPLOAD_PASSWORD:?Load the upload-key password from your secret store}"
upload_password="$QUIZGATE_UPLOAD_PASSWORD"
unset QUIZGATE_UPLOAD_PASSWORD
ALIAS="${QUIZGATE_UPLOAD_ALIAS:-quizgate-upload}"
if [[ ! -x "$BT/aapt2" || ! -x "$BT/d8" || ! -f "$PLAT" ]]; then
  echo "Install Android SDK platform 36 and build-tools 36.0.0." >&2
  exit 1
fi
if [[ "$("$BUNDLETOOL" version)" != 1.17.1 ]]; then
  echo "This build expects bundletool 1.17.1." >&2
  exit 1
fi
python3 - "$ROOT" "$QUIZGATE_UPLOAD_KEYSTORE" "$ALIAS" <<'PYKEY'
from pathlib import Path
import sys

root, key = (Path(p).resolve() for p in sys.argv[1:3])
if not key.is_file() or key.is_relative_to(root) or sys.argv[3] == "androiddebugkey":
    sys.exit("Use a dedicated Play upload keystore outside the QuizGate checkout.")
PYKEY
if [[ -n "${QUIZGATE_STATS_WRITE_TOKEN:-}" ]]; then
  echo "Unset QUIZGATE_STATS_WRITE_TOKEN before building a Play bundle." >&2
  exit 1
fi

OUT="$ROOT/build/play"
mkdir -p "$OUT"
WORK="$(mktemp -d "$OUT/.bundle.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

# Internal builds require tester enrollment before enabling preview curriculum.
export QUIZGATE_INTERNAL_TEST=1
export DEBUGGABLE=0
source "$ROOT/scripts/compile_android.sh"
compile_android proto "$WORK"

python3 - "$WORK" <<'PYZIP'
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile
import sys

work = Path(sys.argv[1])
with ZipFile(work / "unsigned.apk") as linked, ZipFile(work / "base.zip", "w", ZIP_DEFLATED) as base:
    for source in sorted(linked.namelist()):
        if source.endswith("/") or source.startswith("META-INF/"):
            continue
        destination = source
        if source == "AndroidManifest.xml":
            destination = "manifest/" + source
        elif source != "resources.pb" and not source.startswith(("res/", "assets/", "lib/")):
            destination = "root/" + source
        base.writestr(destination, linked.read(source))
    for dex in sorted((work / "dex").glob("classes*.dex")):
        base.writestr("dex/" + dex.name, dex.read_bytes())
PYZIP

"$BUNDLETOOL" build-bundle --modules="$WORK/base.zip" --output="$WORK/unsigned.aab"
QUIZGATE_UPLOAD_PASSWORD="$upload_password" jarsigner -keystore "$QUIZGATE_UPLOAD_KEYSTORE" -storepass:env QUIZGATE_UPLOAD_PASSWORD \
  -signedjar "$WORK/signed.aab" "$WORK/unsigned.aab" "$ALIAS"
QUIZGATE_UPLOAD_PASSWORD="$upload_password" jarsigner -verify -strict -keystore "$QUIZGATE_UPLOAD_KEYSTORE" \
  -storepass:env QUIZGATE_UPLOAD_PASSWORD "$WORK/signed.aab" "$ALIAS"
unset upload_password
"$BUNDLETOOL" validate --bundle="$WORK/signed.aab" > "$WORK/validation.txt"
"$BUNDLETOOL" dump manifest --bundle="$WORK/signed.aab" > "$WORK/manifest.xml"

VERSION="$(python3 - "$WORK/manifest.xml" "$WORK/signed.aab" <<'PYMANIFEST'
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile
import re
import sys

ns = "{http://schemas.android.com/apk/res/android}"
manifest = ET.parse(sys.argv[1]).getroot()
permissions = {row.get(ns + "name") for row in manifest if row.tag.startswith("uses-permission")}
required = (
    manifest.get("package") == "net.clevertree.quizgate",
    manifest.find("uses-sdk").get(ns + "targetSdkVersion") == "36",
    manifest.find("application").get(ns + "debuggable") == "false",
    "android.permission.SCHEDULE_EXACT_ALARM" in permissions,
    "android.permission.USE_EXACT_ALARM" not in permissions,
)
version = manifest.get(ns + "versionName", "")
code = manifest.get(ns + "versionCode", "")
with ZipFile(Path(sys.argv[2])) as bundle:
    internal = bundle.read("base/assets/internal-curriculum-testing") == b"1\n"
if not all(required) or not internal or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version) or not code.isdecimal():
    sys.exit("Signed bundle did not satisfy the QuizGate Play Internal Testing manifest checks.")
print(f"{version}-{code}")
PYMANIFEST
)"
mv "$WORK/signed.aab" "$OUT/QuizGate-$VERSION.aab"
echo "AAB=$OUT/QuizGate-$VERSION.aab"
