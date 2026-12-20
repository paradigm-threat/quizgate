#!/usr/bin/env bash
# Headless regression gate for CI (packs + SI heuristics + JVM unit tests).
# Device e2e stays manual: SERIAL=<id> ./scripts/e2e_phone.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "== Validate curriculum packs =="
python3 curricula/scripts/validate_packs.py

echo "== Validate curriculum catalog coverage =="
python3 curricula/scripts/validate_catalog.py

echo "== Ask catalog golden =="
python3 curricula/scripts/check_asks_golden.py

echo "== Ask clarity (no opaque sequences) =="
python3 curricula/scripts/check_ask_clarity.py

echo "== SI batch review (heuristic) =="
python3 curricula/scripts/si_batch_review.py

echo "== Unit tests =="
./scripts/run_unit_tests.sh

echo "== Data-plane JS tests =="
(
  cd "$ROOT/data-plane"
  # node_modules is gitignored; CI runners need a fresh install (nodemailer etc.)
  if [[ -f package-lock.json ]]; then
    npm ci --omit=dev
  else
    npm install --omit=dev
  fi
  node --test batch/adminJobs.test.mjs batch/drain.test.mjs lib/levelUpPolicy.test.mjs lib/adminChat.test.mjs lib/basicCuration.test.mjs lib/dayBatch.test.mjs lib/mcp.test.mjs
)

# Optional device gates (install -r + process kill; never force-stop).
run_device_smokes() {
  local ser="$1"
  echo "== Device: quiz controls visible (SERIAL=$ser) =="
  SERIAL="$ser" "$ROOT/scripts/assert_quiz_controls_visible.sh"
  echo "== Device: wrong-choice mash lock (SERIAL=$ser) =="
  SERIAL="$ser" "$ROOT/scripts/smoke_wrong_choice_lock.sh"
  if [[ -x "$ROOT/scripts/ensure_a11y.sh" ]]; then
    SERIAL="$ser" "$ROOT/scripts/ensure_a11y.sh" || true
  fi
}
if [[ -n "${SERIAL:-}" ]]; then
  run_device_smokes "$SERIAL"
elif command -v adb >/dev/null 2>&1; then
  DEV=$(adb devices 2>/dev/null | awk '/\tdevice$/{print $1; exit}')
  if [[ -n "${DEV:-}" ]]; then
    run_device_smokes "$DEV"
  fi
fi

echo "REGRESSION OK"
