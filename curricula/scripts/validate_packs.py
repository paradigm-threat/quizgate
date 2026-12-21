#!/usr/bin/env python3
"""Deterministic curriculum pack validator (CI). SI batch review is separate."""
from __future__ import annotations

import hashlib
import json
import operator
import re
import sys
import unicodedata
from fractions import Fraction
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BINARY_EQUATION = re.compile(r"(\d+)\s*([+−×÷-])\s*(\d+)\s*=\s*_")
OPERATORS = {
    "+": operator.add, "-": operator.sub, "−": operator.sub,
    "×": operator.mul, "÷": operator.truediv,
}


def normalized(text: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())


def validate_pack(pack_dir: Path) -> None:
    manifest = json.loads((pack_dir / "manifest.json").read_text())
    curriculum = json.loads((pack_dir / "curriculum.json").read_text())
    raw = (pack_dir / "curriculum.json").read_bytes()
    sha = hashlib.sha256(raw).hexdigest()
    expected = manifest.get("contentSha256", "")
    if expected and expected != sha:
        raise SystemExit(
            f"{pack_dir.name}: contentSha256 mismatch {expected} != {sha} "
            f"(size={len(raw)}). Fix: python3 curricula/scripts/sync_pack_hashes.py"
        )
    pack_id = manifest.get("id") or pack_dir.name
    if "next" not in manifest or "prev" not in manifest:
        raise SystemExit(f"{pack_id}: manifest missing next/prev curriculum connections")
    items = curriculum.get("items") or []
    if not items:
        raise SystemExit(f"{pack_dir.name}: empty items")
    ids = set()
    stimuli = {}
    for item in items:
        iid = item.get("id")
        if not iid:
            raise SystemExit(f"{pack_dir.name}: item missing id")
        if iid in ids:
            raise SystemExit(f"{pack_dir.name}: duplicate id {iid}")
        ids.add(iid)
        choices = item.get("choices") or []
        typ = item.get("type") or ""
        allow_two = typ in ("picture", "world", "read")
        if allow_two:
            if len(choices) not in (2, 3, 4):
                raise SystemExit(f"{pack_dir.name}: {iid} need 2–4 choices")
        elif len(choices) not in (3, 4):
            raise SystemExit(f"{pack_dir.name}: {iid} need 3 or 4 choices")
        labels = [normalized(choice) for choice in choices]
        if not all(labels) or len(set(labels)) != len(labels):
            raise SystemExit(f"{pack_id}: {iid} blank or duplicate choice labels")
        if typ == "picture" and not (item.get("promptMedia") or item.get("choiceMedia")):
            raise SystemExit(f"{pack_id}: {iid} picture question needs media")
        if item.get("correct") not in choices:
            raise SystemExit(f"{pack_dir.name}: {iid} correct not in choices")
        if "spoken" not in item or not item["spoken"]:
            raise SystemExit(f"{pack_dir.name}: {iid} empty spoken")
        media = item.get("choiceMedia")
        if media is not None:
            if not isinstance(media, list) or len(media) != len(choices):
                raise SystemExit(f"{pack_dir.name}: {iid} choiceMedia length mismatch")
            if any(not m for m in media):
                raise SystemExit(f"{pack_dir.name}: {iid} empty choiceMedia entry")
            for ref in media:
                _check_media_ref(pack_dir, iid, ref)
        prompt = item.get("promptMedia")
        if prompt:
            _check_media_ref(pack_dir, iid, prompt)
        display = item.get("symbolic") or ""
        stimulus = (normalized(item["spoken"]), normalized(display), prompt,
                    tuple(sorted(zip(labels, media or [""] * len(labels)))))
        answer = normalized(item["correct"])
        previous = stimuli.get(stimulus)
        if previous and previous[1] != answer:
            raise SystemExit(f"{pack_id}: {iid} and {previous[0]} show identical prompts and choices with different keys")
        stimuli[stimulus] = (iid, answer)
        if "pattern_pairs" in item.get("skills", []):
            cycle = [part.strip() for part in display.removesuffix(", _").split(",")]
            half = len(cycle) // 2
            if len(cycle) != 8 or cycle[:half] != cycle[half:] or cycle[0] != item["correct"]:
                raise SystemExit(f"{pack_id}: {iid} must show both repeats of the pair pattern and key its next term")

        equation = BINARY_EQUATION.fullmatch(display)
        if equation:
            left, op, right = equation.groups()
            try:
                result = OPERATORS[op](Fraction(left), Fraction(right))
                matches = result == Fraction(item["correct"])
            except (ValueError, ZeroDivisionError):
                matches = False
            if not matches:
                raise SystemExit(f"{pack_id}: {iid} answer does not solve {display}")

    expected_media = manifest.get("mediaSha256") or ""
    if expected_media:
        actual_media = _media_sha(pack_dir)
        if actual_media != expected_media:
            raise SystemExit(
                f"{pack_dir.name}: mediaSha256 mismatch {expected_media} != {actual_media}. "
                f"Fix: python3 curricula/scripts/sync_pack_hashes.py"
            )
    print(f"OK {pack_dir.name} items={len(items)} sha={sha[:12]}")


def _check_media_ref(pack_dir: Path, iid: str, ref: str) -> None:
    if not isinstance(ref, str) or not ref.strip():
        raise SystemExit(f"{pack_dir.name}: {iid} empty media ref")
    s = ref.strip()
    drawable = s.removeprefix("drawable:")
    if pack_dir.name == "first-touch" and drawable.startswith("ft_"):
        if not (pack_dir / "media" / f"{drawable}.png").is_file():
            raise SystemExit(f"{pack_dir.name}: {iid} missing picture preview {drawable}")
    if s.startswith("media:"):
        name = s[6:].strip()
        if not name or ".." in name or "/" in name or "\\" in name:
            raise SystemExit(f"{pack_dir.name}: {iid} bad media ref {ref}")
        path = pack_dir / "media" / name
        raster = path
        if name.lower().endswith(".svg"):
            raster = pack_dir / "media" / (name[:-4] + ".webp")
        if not path.is_file() and not raster.is_file():
            raise SystemExit(f"{pack_dir.name}: {iid} missing media file {name}")


def _media_sha(pack_dir: Path) -> str:
    media = pack_dir / "media"
    if not media.is_dir():
        return ""
    files = sorted(p for p in media.rglob("*") if p.is_file())
    if not files:
        return ""
    h = hashlib.sha256()
    for path in files:
        rel = path.relative_to(pack_dir).as_posix().encode()
        raw = path.read_bytes()
        h.update(rel)
        h.update(b"\0")
        h.update(raw)
    return h.hexdigest()


def main() -> None:
    packs = [p for p in ROOT.iterdir() if p.is_dir() and (p / "curriculum.json").is_file()]
    if not packs:
        raise SystemExit("no packs under curricula/")
    ids = set()
    graph = {}
    for p in sorted(packs):
        validate_pack(p)
        man = json.loads((p / "manifest.json").read_text())
        pid = man.get("id") or p.name
        ids.add(pid)
        graph[pid] = (man.get("next"), man.get("prev"))
    for pid, (nxt, prev) in graph.items():
        if nxt is not None and nxt not in ids:
            raise SystemExit(f"{pid}: next {nxt} is not a repo pack")
        if prev is not None and prev not in ids:
            raise SystemExit(f"{pid}: prev {prev} is not a repo pack")
        if nxt and graph.get(nxt, (None, None))[1] != pid:
            raise SystemExit(f"{pid}: next {nxt} does not point prev back")
    print("ALL PACKS VALID")


if __name__ == "__main__":
    main()
