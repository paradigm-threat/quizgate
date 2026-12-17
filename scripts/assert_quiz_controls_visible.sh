#!/usr/bin/env bash
# Device assertion: choice tiles + next-ask chevron are on-screen and tappable.
# Usage: SERIAL=<adb-id> ./scripts/assert_quiz_controls_visible.sh
# Does not force-stop (Samsung One UI clears Accessibility) — install -r + start only.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SERIAL="${SERIAL:?Set SERIAL to the adb device id}"
ADB=(adb -s "$SERIAL")
PKG=net.clevertree.quizgate
UI_DEV=/data/local/tmp/qg_vis_ui.xml
UI_HOST="${TMPDIR:-/tmp}/qg_vis_ui_${SERIAL//[:]/_}.xml"

# Fresh process so we do not land on success/consoling chrome from a prior run.
"${ADB[@]}" shell input keyevent KEYCODE_HOME >/dev/null 2>&1 || true
sleep 0.3
pid=$("${ADB[@]}" shell pidof "$PKG" 2>/dev/null | tr -d '\r' || true)
if [[ -n "${pid:-}" ]]; then
  "${ADB[@]}" shell run-as "$PKG" kill -9 $pid >/dev/null 2>&1 \
    || "${ADB[@]}" shell kill -9 $pid >/dev/null 2>&1 \
    || true
fi
sleep 0.3
"${ADB[@]}" shell am start -W -n "$PKG/.QuizActivity" \
  --es trigger play \
  --es force_qid fa.k.nf123 \
  --es render_format choice >/dev/null
sleep 2.2
"${ADB[@]}" shell uiautomator dump "$UI_DEV" >/dev/null
"${ADB[@]}" pull "$UI_DEV" "$UI_HOST" >/dev/null

python3 - "$UI_HOST" <<'PY'
import re, sys
path = sys.argv[1]
xml = open(path, encoding="utf-8", errors="replace").read()
wm = re.search(r'bounds="\[0,0\]\[(\d+),(\d+)\]"', xml)
if not wm:
    raise SystemExit("no root bounds")
W, H = int(wm.group(1)), int(wm.group(2))
# Digit or single-letter choice tiles
nodes = []
for m in re.finditer(
    r'text="([0-9A-Za-z]{1,2})"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml):
    t, x1, y1, x2, y2 = m.group(1), *map(int, m.groups()[1:])
    if t in ("‹", "›"):
        continue
    nodes.append((t, x1, y1, x2, y2))
for m in re.finditer(
    r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"[^>]*text="([0-9A-Za-z]{1,2})"', xml):
    x1, y1, x2, y2, t = *map(int, m.groups()[:4]), m.group(5)
    if t in ("‹", "›"):
        continue
    nodes.append((t, x1, y1, x2, y2))
seen = set()
choices = []
for t, x1, y1, x2, y2 in nodes:
    # Ignore tiny chrome / stats
    if (x2 - x1) < 36 or (y2 - y1) < 36:
        continue
    key = (t, (x1 + x2) // 2, (y1 + y2) // 2)
    if key in seen:
        continue
    seen.add(key)
    choices.append((t, x1, y1, x2, y2))

# Next chevron (›) or content-desc
nxt = None
for m in re.finditer(
    r'resource-id="[^"]*btn_ask_next"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml):
    nxt = tuple(map(int, m.groups()))
    break
if nxt is None:
    for m in re.finditer(r'text="›"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml):
        nxt = tuple(map(int, m.groups()))
        break
if nxt is None:
    for m in re.finditer(
        r'content-desc="Next question"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml):
        nxt = tuple(map(int, m.groups()))
        break

errs = []
if "Skip" in xml and 'text="Skip"' in xml:
    errs.append("Skip text still present in quiz UI")
if len(choices) < 3:
    errs.append(f"expected ≥3 choice tiles, got {len(choices)}: {choices}")
elif len(choices) == 4:
    print(f"OK 2x2/grid tiles={[c[0] for c in choices]}")
elif len(choices) == 3:
    print(f"OK 3-row choices={[c[0] for c in choices]}")
else:
    print(f"choice count={len(choices)}")

min_touch = 40
for t, x1, y1, x2, y2 in choices:
    if x1 < 0 or y1 < 0 or x2 > W or y2 > H:
        errs.append(f"choice {t} clipped bounds=[{x1},{y1}][{x2},{y2}] screen={W}x{H}")
    w, h = x2 - x1, y2 - y1
    if w < min_touch or h < min_touch:
        errs.append(f"choice {t} too small {w}x{h} (need ≥{min_touch})")
    cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
    if not (0 <= cx < W and 0 <= cy < H):
        errs.append(f"choice {t} center off-screen ({cx},{cy})")

if nxt is None:
    errs.append("Next-ask control missing")
else:
    x1, y1, x2, y2 = nxt
    if x1 < 0 or y1 < 0 or x2 > W or y2 > H:
        errs.append(f"Next clipped bounds=[{x1},{y1}][{x2},{y2}]")
    print(f"OK Next bounds=[{x1},{y1}][{x2},{y2}]")

if errs:
    print("FAIL:")
    for e in errs:
        print(" -", e)
    sys.exit(1)
print(f"PASS controls visible on {W}x{H}")
out = open(path + ".taps", "w")
for t, x1, y1, x2, y2 in choices:
    out.write(f"choice {t} {(x1+x2)//2} {(y1+y2)//2}\n")
if nxt:
    x1, y1, x2, y2 = nxt
    out.write(f"next Next {(x1+x2)//2} {(y1+y2)//2}\n")
out.close()
PY

TAP_FILE="${UI_HOST}.taps"
if [[ -f "$TAP_FILE" ]]; then
  # Wait for forward nav arm (~1s), then tap Next once
  sleep 1.2
  while read -r kind label cx cy; do
    [[ "$kind" == "next" ]] || continue
    "${ADB[@]}" shell input tap "$cx" "$cy" >/dev/null || true
    sleep 0.8
    echo "OK tapped Next"
  done < "$TAP_FILE"
fi

SERIAL="$SERIAL" "$ROOT/scripts/ensure_a11y.sh" >/dev/null || true
echo "assert_quiz_controls_visible OK"
