#!/usr/bin/env bash
# Device smoke: after a wrong MC tap, choices hide and the oops line shows for
# wrongChoiceLockMs (default 1600); mash cannot score more wrongs;
# remaining tiles accept input again after the lock.
#
# Usage: SERIAL=<adb-id> ./scripts/smoke_wrong_choice_lock.sh [apk]
# Does NOT force-stop (preserves Accessibility). Prefer install -r + process kill.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APK="${1:-$ROOT/build/apk/QuizGate.apk}"
SERIAL="${SERIAL:?Set SERIAL to the adb device id}"
ADB=(adb -s "$SERIAL")
PKG=net.clevertree.quizgate
UI_DEV=/data/local/tmp/qg_wrong_lock_ui.xml
UI_HOST="${TMPDIR:-/tmp}/qg_wrong_lock_${SERIAL//[:]/_}.xml"
FORCE_QID="${FORCE_QID:-fa.k.nf123}"
# Default matches fa.k.nf123; set CORRECT= empty to auto-pick a wrong tile.
CORRECT="${CORRECT-4}"

wake() {
  "${ADB[@]}" shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1 || true
  "${ADB[@]}" shell input keyevent 82 >/dev/null 2>&1 || true
}

dump_ui() {
  local i
  wake
  for i in 1 2 3 4 5 6; do
    if "${ADB[@]}" shell uiautomator dump "$UI_DEV" >/dev/null 2>&1 \
      && "${ADB[@]}" pull "$UI_DEV" "$UI_HOST" >/dev/null 2>&1 \
      && [[ -s "$UI_HOST" ]]; then
      return 0
    fi
    sleep 0.4
  done
  echo "dump_ui failed" >&2
  return 1
}

soft_kill_app() {
  "${ADB[@]}" shell input keyevent KEYCODE_HOME >/dev/null 2>&1 || true
  sleep 0.35
  local pid
  pid=$("${ADB[@]}" shell pidof "$PKG" 2>/dev/null | tr -d '\r' || true)
  if [[ -n "${pid:-}" ]]; then
    "${ADB[@]}" shell run-as "$PKG" kill -9 $pid >/dev/null 2>&1 \
      || "${ADB[@]}" shell kill -9 $pid >/dev/null 2>&1 \
      || true
  fi
  sleep 0.35
  if [[ -x "$ROOT/scripts/ensure_a11y.sh" ]]; then
    SERIAL="$SERIAL" "$ROOT/scripts/ensure_a11y.sh" >/dev/null || true
  fi
}

clear_held_ask() {
  "${ADB[@]}" shell run-as "$PKG" sh -c '
    f=shared_prefs/unlock_quiz.xml
    [ -f "$f" ] || exit 0
    sed -i \
      -e "s/name=\"held_ask_active\" value=\"true\"/name=\"held_ask_active\" value=\"false\"/" \
      -e "s/name=\"hard_session_active\" value=\"true\"/name=\"hard_session_active\" value=\"false\"/" \
      -e "s/name=\"pending_screen_lock\" value=\"true\"/name=\"pending_screen_lock\" value=\"false\"/" \
      -e "/name=\"held_ask_qid\"/d" \
      -e "/name=\"held_ask_session_id\"/d" \
      -e "/name=\"held_ask_spoken\"/d" \
      -e "/name=\"held_ask_correct\"/d" \
      "$f" 2>/dev/null || true
  ' >/dev/null 2>&1 || true
}

choice_state() {
  python3 - "$UI_HOST" <<'PY'
import re, sys
xml = open(sys.argv[1], encoding="utf-8", errors="replace").read()
nodes = []
for m in re.finditer(r"<node [^>]*>", xml):
    n = m.group(0)
    t = re.search(r'\btext="([^"]*)"', n)
    if not t:
        continue
    text = t.group(1)
    if not re.fullmatch(r"[0-9A-Za-z]{1,2}", text):
        continue
    if text in ("OK", "‹", "›"):
        continue
    b = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', n)
    if not b:
        continue
    x1, y1, x2, y2 = map(int, b.groups())
    if (x2 - x1) < 48 or (y2 - y1) < 48:
        continue
    en = re.search(r'\benabled="(true|false)"', n)
    enabled = en.group(1) if en else "true"
    cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
    nodes.append((text, enabled, cx, cy))
seen = set()
for text, enabled, cx, cy in nodes:
    key = (text, cx // 8, cy // 8)
    if key in seen:
        continue
    seen.add(key)
    print(f"{text}\t{enabled}\t{cx}\t{cy}")
PY
}

tap_xy() { "${ADB[@]}" shell input tap "$1" "$2"; }

tap_text_if_present() {
  dump_ui || return 0
  local needle="$1"
  local bounds
  bounds=$(sed 's/></>\n</g' "$UI_HOST" | grep -F "text=\"$needle\"" | head -1 \
    | sed -n 's/.*bounds="\[\([0-9]*\),\([0-9]*\)\]\[\([0-9]*\),\([0-9]*\)\]".*/\1 \2 \3 \4/p')
  [[ -z "$bounds" ]] && return 0
  local x1 y1 x2 y2
  read -r x1 y1 x2 y2 <<<"$bounds"
  tap_xy $(( (x1 + x2) / 2 )) $(( (y1 + y2) / 2 ))
  sleep 0.6
}

count_wrongs() {
  "${ADB[@]}" shell run-as "$PKG" cat files/stats/events.jsonl 2>/dev/null \
    | grep -c '"type":"wrong"' || true
}

echo "Device: $("${ADB[@]}" get-serialno)"
if [[ -f "$APK" && "$APK" != /dev/null ]]; then
  echo "Installing $APK (no force-stop)"
  "${ADB[@]}" install -r "$APK"
fi

# Leave any consoling / play chrome from prior runs, then cold-start process.
wake
tap_text_if_present "Quit" || true
tap_text_if_present "Ask me another" || true
soft_kill_app
clear_held_ask
"${ADB[@]}" logcat -c >/dev/null 2>&1 || true

wake
start_quiz() {
  "${ADB[@]}" shell am start -W -n "$PKG/.QuizActivity" \
    --es trigger adb_wrong_lock \
    --es force_qid "$FORCE_QID" \
    --es render_format choice >/dev/null
  sleep 2.2
}
start_quiz

# If consoling still up, quit and restart once.
dump_ui
if grep -qF 'Oh well, better luck next time' "$UI_HOST" 2>/dev/null; then
  tap_text_if_present "Quit" || true
  soft_kill_app
  clear_held_ask
  start_quiz
  dump_ui
fi

mapfile -t BEFORE < <(choice_state)
echo "choices before: ${BEFORE[*]:-none}"
if [[ "${#BEFORE[@]}" -lt 3 ]]; then
  echo "expected ≥3 MC tiles for $FORCE_QID" >&2
  sed 's/></>\n</g' "$UI_HOST" | grep -E 'text=' | head -40 >&2 || true
  exit 1
fi

# Prefer an explicit correct answer when provided; otherwise tap the first tile
# as a candidate wrong (fa.k.nf123 correct is 4 — override with CORRECT=).
CORRECT_LINE=""
WRONG_LINE=""
for line in "${BEFORE[@]}"; do
  text=${line%%$'\t'*}
  en=$(echo "$line" | cut -f2)
  [[ "$en" == "true" ]] || continue
  if [[ -n "$CORRECT" && "$text" == "$CORRECT" ]]; then
    CORRECT_LINE=$line
    continue
  fi
  if [[ -z "$WRONG_LINE" ]]; then
    # Skip known correct when provided
    if [[ -n "$CORRECT" && "$text" == "$CORRECT" ]]; then continue; fi
    WRONG_LINE=$line
  fi
done
if [[ -z "$WRONG_LINE" ]]; then
  echo "no enabled wrong candidate" >&2
  exit 1
fi
if [[ -z "$CORRECT_LINE" && -n "$CORRECT" ]]; then
  echo "note: correct tile $CORRECT not on screen — auto mode (qid may differ)"
  CORRECT=""
fi

WTEXT=$(echo "$WRONG_LINE" | cut -f1)
WX=$(echo "$WRONG_LINE" | cut -f3)
WY=$(echo "$WRONG_LINE" | cut -f4)
echo "tapping wrong=$WTEXT at $WX,$WY (correct=${CORRECT:-auto})"

BEFORE_WRONG=$(count_wrongs)
tap_xy "$WX" "$WY"
sleep 0.4

# Mash every other tile during the lock window (primary functional assert).
mash=0
for line in "${BEFORE[@]}"; do
  text=$(echo "$line" | cut -f1)
  [[ "$text" == "$WTEXT" ]] && continue
  tap_xy "$(echo "$line" | cut -f3)" "$(echo "$line" | cut -f4)"
  mash=$((mash + 1))
done
echo "mashed $mash other tiles during lock"
sleep 0.3

AFTER_MASH=$(count_wrongs)
DELTA=$((AFTER_MASH - BEFORE_WRONG))
if [[ "$DELTA" -gt 1 ]]; then
  echo "FAIL: mash scored extra wrongs (delta=$DELTA before=$BEFORE_WRONG after=$AFTER_MASH)" >&2
  "${ADB[@]}" shell run-as "$PKG" sh -c 'tail -n 10 files/stats/events.jsonl' >&2 || true
  "${ADB[@]}" logcat -d -s WrongChoiceLock:I 2>/dev/null | tail -30 >&2 || true
  exit 1
fi
if [[ "$DELTA" -lt 1 ]]; then
  echo "FAIL: intentional wrong not recorded (delta=$DELTA)" >&2
  exit 1
fi
echo "mash did not score extras OK (wrong delta=$DELTA)"

# Choices hide during the lock; oops copy is on screen.
dump_ui
if ! grep -qF 'Oops.' "$UI_HOST"; then
  echo "FAIL: missing oops line during MC hide" >&2
  grep -o 'text="[^"]*"' "$UI_HOST" | head -20 >&2 || true
  exit 1
fi
mapfile -t HIDDEN < <(choice_state)
if [[ "${#HIDDEN[@]}" -gt 0 ]]; then
  echo "FAIL: choice tiles still visible during hide: ${HIDDEN[*]}" >&2
  exit 1
fi
echo "MC hide + oops line OK"

LOG=$("${ADB[@]}" logcat -d -s WrongChoiceLock:I 2>/dev/null || true)
echo "$LOG" | grep -q 'hide choices lockMs=' || {
  echo "FAIL: no WrongChoiceLock hide log" >&2
  echo "$LOG" >&2
  exit 1
}
echo "app hide log OK"

# After lock, a remaining tile should accept input again.
# Wait out the remainder of the pack lock (default 1600ms).
LOCK_MS="${WRONG_CHOICE_LOCK_MS:-1600}"
# Already slept ~0.7s since wrong tap; wait the rest + cushion.
REMAIN_MS=$(( LOCK_MS > 700 ? LOCK_MS - 700 : 200 ))
sleep "$(python3 -c "print(max(0.2, ${REMAIN_MS}/1000))")"
dump_ui
mapfile -t AFTER < <(choice_state)
echo "choices after unlock: ${AFTER[*]:-none}"
if [[ "${#AFTER[@]}" -lt 2 ]]; then
  echo "FAIL: choices missing after unlock (consoling?)" >&2
  grep -o 'text="[^"]*"' "$UI_HOST" | head -20 >&2 || true
  exit 1
fi
if [[ -n "$CORRECT_LINE" ]]; then
  tap_xy "$(echo "$CORRECT_LINE" | cut -f3)" "$(echo "$CORRECT_LINE" | cut -f4)"
else
  # Try enabled remaining tiles until one succeeds or we leave the ask.
  for line in "${AFTER[@]}"; do
    text=$(echo "$line" | cut -f1)
    en=$(echo "$line" | cut -f2)
    [[ "$text" == "$WTEXT" || "$en" != "true" ]] && continue
    tap_xy "$(echo "$line" | cut -f3)" "$(echo "$line" | cut -f4)"
    sleep 0.8
    dump_ui
    if ! choice_state | grep -q .; then break; fi
    if grep -qE 'Great job|Ask me another|Quit' "$UI_HOST"; then break; fi
  done
fi
sleep 0.8
dump_ui
if grep -qF 'Oh well, better luck next time' "$UI_HOST"; then
  echo "FAIL: consoling after unlock re-tap" >&2
  exit 1
fi
echo "smoke_wrong_choice_lock OK"
