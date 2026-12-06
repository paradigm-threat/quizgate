#!/usr/bin/env python3
"""Fail if committed asks.json drifts from a fresh AskCatalog enumeration."""
from __future__ import annotations

import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CURRICULA = ROOT / "curricula"
SYNC = CURRICULA / "scripts" / "sync_pack_hashes.py"


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def ensure_classes() -> Path:
    # Reuse sync helper by importing regenerate path
    sys.path.insert(0, str(CURRICULA / "scripts"))
    import sync_pack_hashes as sync  # noqa: E402

    return sync._ensure_ask_catalog_classes()


def main() -> None:
    classes = ensure_classes()
    packs = [p for p in CURRICULA.iterdir() if p.is_dir() and (p / "curriculum.json").is_file()]
    if not packs:
        raise SystemExit("no packs")
    failed = 0
    for pack_dir in sorted(packs):
        golden = pack_dir / "asks.json"
        if not golden.is_file():
            print(f"MISSING {golden.relative_to(ROOT)} — run sync_pack_hashes.py", file=sys.stderr)
            failed += 1
            continue
        with tempfile.TemporaryDirectory() as td:
            out = Path(td) / "asks.json"
            subprocess.check_call(
                [
                    "java",
                    "-cp",
                    str(classes),
                    "AskCatalogMain",
                    str(pack_dir),
                    "-o",
                    str(out),
                ],
                cwd=str(ROOT),
            )
            g_sha = sha(golden)
            n_sha = sha(out)
            if g_sha != n_sha:
                g = json.loads(golden.read_text())
                n = json.loads(out.read_text())
                print(
                    f"DRIFT {pack_dir.name}: golden asks={g.get('ask_count')} "
                    f"fresh={n.get('ask_count')} sha {g_sha[:12]} vs {n_sha[:12]}",
                    file=sys.stderr,
                )
                failed += 1
            else:
                print(f"OK {pack_dir.name} asks sha={g_sha[:12]}")
    if failed:
        raise SystemExit(f"asks golden failed ({failed})")
    print("asks golden OK")


if __name__ == "__main__":
    main()
