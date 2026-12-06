#!/usr/bin/env python3
"""Fail if committed asks.json contains opaque / confusing sequence presentations.

Companion to AskClarityTest (JVM). Keeps the public site catalog honest even when
agents only regenerate asks without re-running unit tests.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CURRICULA = ROOT / "curricula"
OPAQUE_FILLED = re.compile(r".*,\s*[\dA-Za-z]$")


def check_ask(pack_id: str, a: dict) -> list[str]:
    errs: list[str] = []
    fmt = a.get("format") or ""
    spoken = a.get("spoken") or ""
    display = a.get("display_symbolic") or ""
    level = int(a.get("level") or 0)
    qid = a.get("question_id") or "?"
    looks_seq = "," in display and "=" not in display
    if fmt == "true_false" and looks_seq:
        if "→" not in display:
            errs.append(f"{pack_id} {qid}: opaque TF display={display!r}")
        if spoken == "Is this correct?":
            errs.append(f"{pack_id} {qid}: access TF used math spoken")
        if not (spoken.startswith("Does ") and spoken.endswith(" come next?")):
            errs.append(f"{pack_id} {qid}: bad access TF spoken={spoken!r}")
        if OPAQUE_FILLED.match(display) and "→" not in display:
            errs.append(f"{pack_id} {qid}: filled-list TF={display!r}")
    if fmt in ("choice", "equation") and looks_seq:
        has_blank = "_" in display or "□" in display
        if not has_blank and "→" not in display:
            errs.append(f"{pack_id} {qid}: sequence missing blank: {display!r}")
        if "□" in display:
            errs.append(f"{pack_id} {qid}: legacy □ blank (use _): {display!r}")
    if pack_id == "first-access" and level <= 1 and fmt == "true_false":
        errs.append(f"{pack_id} L{level} {qid}: true_false forbidden")
    return errs


def main() -> None:
    packs = sorted(p for p in CURRICULA.iterdir() if (p / "asks.json").is_file())
    if not packs:
        raise SystemExit("no asks.json under curricula/")
    failed: list[str] = []
    for pack_dir in packs:
        data = json.loads((pack_dir / "asks.json").read_text())
        pack_id = data.get("pack_id") or pack_dir.name
        for a in data.get("asks") or []:
            failed.extend(check_ask(pack_id, a))
        print(f"OK clarity {pack_id} asks={data.get('ask_count')}")
    if failed:
        for e in failed[:40]:
            print(e, file=sys.stderr)
        raise SystemExit(f"ask clarity failed ({len(failed)})")
    print("ask clarity OK")


if __name__ == "__main__":
    main()
