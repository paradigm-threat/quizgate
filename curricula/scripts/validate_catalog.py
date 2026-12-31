#!/usr/bin/env python3
"""Validate catalog topic ownership, overlap, and generated-pack coverage."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load(path: Path):
    return json.loads(path.read_text())


def main() -> int:
    catalog = load(ROOT / "catalog.json")
    packs = catalog["packs"]
    by_id = {p["id"]: p for p in packs}
    errors: list[str] = []

    if len(by_id) != len(packs):
        errors.append("duplicate pack ids")

    owners: dict[str, str] = {}
    for pack in packs:
        for topic in pack.get("topics") or []:
            tid = topic["id"]
            key = f"{pack['id']}:{tid}"
            global_key = tid
            # topic ids may repeat across subjects; ownership is pack-local plus subject.
            if pack.get("coverageRequired"):
                scoped = f"{pack.get('subject')}:{tid}"
                if scoped in owners and owners[scoped] != pack["id"]:
                    errors.append(f"topic overlap {scoped}: {owners[scoped]} and {pack['id']}")
                owners[scoped] = pack["id"]
            if not tid or not topic.get("title"):
                errors.append(f"{pack['id']} topic missing id/title")

        nxt, prv = pack.get("next"), pack.get("prev")
        if nxt:
            other = by_id.get(nxt)
            if other is None:
                errors.append(f"{pack['id']} next {nxt} missing")
            elif other.get("prev") != pack["id"]:
                errors.append(f"{pack['id']} next {nxt} is not reciprocal")
        if prv:
            other = by_id.get(prv)
            if other is None:
                errors.append(f"{pack['id']} prev {prv} missing")
            elif other.get("next") != pack["id"]:
                errors.append(f"{pack['id']} prev {prv} is not reciprocal")

        if pack.get("coverageRequired"):
            cur_path = ROOT / pack["id"] / "curriculum.json"
            if not cur_path.is_file():
                errors.append(f"missing pack files for {pack['id']}")
                continue
            cur = load(cur_path)
            skills = set()
            for item in cur.get("items") or []:
                for s in item.get("skills") or []:
                    skills.add(s)
                spoken = (item.get("spoken") or "").strip()
                endings = spoken.count("?") + spoken.count("!") + spoken.count(". ")
                if spoken.endswith("."):
                    endings += 1
                if endings > 2:
                    errors.append(f"{item.get('id')} spoken too long")
            for topic in pack["topics"]:
                if topic["id"] not in skills:
                    errors.append(f"{pack['id']} missing ask for topic {topic['id']}")
            man_path = ROOT / pack["id"] / "manifest.json"
            man = load(man_path)
            desc = man.get("description") or ""
            if "Testing" not in desc or "preliminary AI-generated template" not in desc:
                errors.append(f"{pack['id']} missing testing disclaimer")
            if man.get("status") != "testing":
                errors.append(f"{pack['id']} status is not testing")

    for required in ("first-touch", "early-ready", "first-access", "basic-math"):
        if required not in by_id:
            errors.append(f"catalog missing {required}")

    if errors:
        print("catalog validation failed:")
        for e in errors:
            print(" -", e)
        return 1
    print(f"catalog ok packs={len(packs)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
