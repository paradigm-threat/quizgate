#!/usr/bin/env bash
# Re-enable QuizGate Accessibility after force-stop / package replace.
# Samsung One UI clears ENABLED_ACCESSIBILITY_SERVICES on force-stop; without
# this, Hard locks never arm (arm_blocked a11y_off) and the day looks empty.
#
# Agents: do NOT force-stop this app (see AGENTS.md). Prefer install -r + am start.
# This script is for recovery / legacy e2e that still force-stops.
#
# Usage: SERIAL=<adb-id> ./scripts/ensure_a11y.sh
set -euo pipefail
SERIAL="${SERIAL:?Set SERIAL to the adb device id}"
ADB=(adb -s "$SERIAL")
PKG=net.clevertree.quizgate
# Fully-qualified id matches Settings → Enabled services.
COMP="$PKG/$PKG.QuizGateAccessibilityService"

for i in 1 2 3 4 5 6 7 8; do
  "${ADB[@]}" shell settings put secure enabled_accessibility_services "$COMP" >/dev/null 2>&1 || true
  "${ADB[@]}" shell settings put secure accessibility_enabled 1 >/dev/null 2>&1 || true
  sleep 0.35
  cur=$("${ADB[@]}" shell settings get secure enabled_accessibility_services 2>/dev/null | tr -d '\r')
  if [[ "$cur" == *"$PKG"* ]]; then
    echo "a11y OK ($cur)"
    exit 0
  fi
done
echo "a11y FAILED — open Settings → Accessibility → QuizGate manually" >&2
exit 1
