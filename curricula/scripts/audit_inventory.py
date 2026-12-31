#!/usr/bin/env python3
"""Export a review row per source question, grouped with its rendered configurations."""
import csv
import json
from collections import defaultdict
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
FIELDS = [
    "pack_id", "version", "age_min", "age_max", "subject", "previous_pack",
    "question_id", "level", "skills", "spoken", "expected_answer", "choices",
    "formats", "configuration_ids", "media", "local_requirements", "distribution",
    "editorial_status", "practice_status", "unlock_status", "reviewer", "evidence", "notes",
]


def read(relative):
    return json.loads((ROOT / relative).read_text())


def main():
    writer = csv.DictWriter(sys.stdout, fieldnames=FIELDS, lineterminator="\n")
    writer.writeheader()
    metadata = {p["id"]: p for p in read("catalog.json")["packs"]}
    for pack in read("index.json")["curricula"]:
        pack_id = pack["id"]
        info = metadata[pack_id]
        configurations = defaultdict(list)
        for ask in read(f"{pack_id}/asks.json")["asks"]:
            configurations[ask["question_id"]].append(ask)
        for item in read(f"{pack_id}/curriculum.json")["items"]:
            question_id = item.get("legacyId") or item["id"]
            rows = configurations.get(item["id"], configurations.get(question_id, []))
            media = [item.get("promptMedia"), *(item.get("choiceMedia") or [])]
            writer.writerow({
                "pack_id": pack_id, "version": pack["version"], "age_min": pack["ageMin"],
                "age_max": pack["ageMax"], "subject": info["subject"],
                "previous_pack": pack.get("prev"), "question_id": item["id"], "level": item["level"],
                "skills": "; ".join(item["skills"]), "spoken": item["spoken"],
                "expected_answer": item["correct"], "choices": json.dumps(item["choices"], ensure_ascii=False),
                "formats": "; ".join(sorted({row["format"] for row in rows})),
                "configuration_ids": "; ".join(row["config_id"] for row in rows),
                "media": "; ".join(ref for ref in media if ref),
                "local_requirements": "; ".join(item.get("requires") or []),
                "distribution": "bundled" if pack["bundled"] else "download",
                "editorial_status": "pending", "practice_status": "pending", "unlock_status": "pending",
            })


if __name__ == "__main__":
    main()
