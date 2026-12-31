#!/usr/bin/env python3
"""Content lint for young-learner packs. Does not modify packs.

Usage:
  python3 curricula/scripts/lint_pack_content.py
"""
from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PACKS = [
    ("first-access", ROOT / "UnlockQuiz/assets/curricula/first-access/curriculum.json", 1),
    ("basic-math", ROOT / "UnlockQuiz/assets/curricula/basic-math/curriculum.json", 0),
]


def lint_item(pack: str, item: dict, max_level: int) -> list[dict]:
    hits = []
    qid = item.get("id") or "?"
    level = int(item.get("level") or 0)
    if level > max_level:
        return hits
    spoken = str(item.get("spoken") or "")
    symbolic = str(item.get("symbolic") or "")
    choices = [str(c) for c in (item.get("choices") or [])]
    correct = str(item.get("correct") or "")
    # basic-math authors `entry`; other packs use `formats`.
    formats = item.get("formats") or item.get("entry") or []
    skills = [str(s) for s in (item.get("skills") or [])]
    prompt_media = item.get("promptMedia")
    choice_media = item.get("choiceMedia") or []

    def hit(kind: str, detail: str) -> None:
        hits.append({
            "pack": pack,
            "qid": qid,
            "level": level,
            "kind": kind,
            "detail": detail,
            "spoken": spoken,
            "symbolic": symbolic,
            "correct": correct,
            "choices": choices,
        })

    if prompt_media:
        hit("media_dependent", f"promptMedia={prompt_media}")
    if any(choice_media):
        hit("media_dependent", "choiceMedia present")
    if choices:
        counts = Counter(choices)
        dups = [c for c, n in counts.items() if n > 1]
        if dups:
            hit("duplicate_choices", ",".join(dups))
        if correct and correct not in choices and "equation" not in formats:
            # Access/math choice items should include the correct token.
            if item.get("type") != "read":
                hit("no_correct_choice", f"correct {correct!r} not in choices")
        if correct and counts.get(correct, 0) > 1:
            hit("multiple_correct", f"{correct!r} appears {counts[correct]} times")
    if pack == "first-access" and level <= 1 and "true_false" in formats:
        hit("tf_on_young_level", "first-access L0–L1 should not offer true_false")
    if pack == "first-access" and level <= 1 and any("reverse" in s for s in skills):
        hit("reverse_on_young", ",".join(skills))
    if pack == "basic-math" and level == 0 and formats and formats != ["choice"]:
        hit("l0_not_choice_only", ",".join(str(f) for f in formats))
    if "true_false" in formats and spoken.lower().startswith("is this correct"):
        hit("opaque_tf", spoken)
    # Access sequences must keep a visible blank; echo asks show a bare token.
    if (
        pack == "first-access"
        and item.get("type") == "access"
        and "echo" not in skills
        and ("," in symbolic)
        and "_" not in symbolic
        and "□" not in symbolic
    ):
        hit("sequence_missing_blank", symbolic)
    digits = "".join(ch for ch in correct if ch.isdigit() or ("A" <= ch <= "Z") or ("a" <= ch <= "z"))
    if correct.lstrip("-").isdigit() and len(correct.lstrip("-")) > 2:
        hit("long_answer", f"answer {correct!r} needs {len(correct)} digits")
    if correct.startswith("-"):
        hit("negative_answer", correct)
    # Large numbers for this band.
    for token in (symbolic + " " + " ".join(choices) + " " + correct).replace(",", " ").split():
        if token.isdigit() and int(token) > 20 and pack == "basic-math":
            hit("large_number", token)
            break
        if token.isdigit() and int(token) > 30 and pack == "first-access":
            hit("large_number", token)
            break
    if item.get("type") == "math" and symbolic.count("+") + symbolic.count("-") + symbolic.count("×") > 1:
        hit("multi_step", symbolic)
    if not spoken.strip() and not symbolic.strip() and not prompt_media:
        hit("empty_prompt", "no spoken/symbolic/media")
    return hits


def main() -> int:
    report = []
    for pack, path, max_level in PACKS:
        data = json.loads(path.read_text())
        for item in data.get("items") or []:
            report.extend(lint_item(pack, item, max_level))
    json.dump({"hit_count": len(report), "hits": report}, sys.stdout, indent=2)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
