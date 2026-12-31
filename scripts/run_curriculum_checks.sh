#!/usr/bin/env bash
# Curriculum checks shared by headless regression and the manual GitLab job.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "== Validate curriculum packs =="
python3 curricula/scripts/validate_packs.py

echo "== Validate curriculum catalog coverage =="
python3 curricula/scripts/validate_catalog.py

echo "== Verify publication artifacts =="
python3 curricula/scripts/check_published_packs.py

echo "== Ask catalog golden =="
python3 curricula/scripts/check_asks_golden.py

echo "== Ask clarity (no opaque sequences) =="
python3 curricula/scripts/check_ask_clarity.py

echo "== SI batch review (heuristic) =="
python3 curricula/scripts/si_batch_review.py
