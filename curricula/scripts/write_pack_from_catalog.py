#!/usr/bin/env python3
"""Write one generated pack from curricula/catalog.json + write_ladder banks."""
from __future__ import annotations

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import write_ladder as ladder  # noqa: E402


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: write_pack_from_catalog.py <pack-id>")
    wanted = sys.argv[1]
    packs = {p["id"]: p for p in ladder.ladder_packs()}
    pack = packs.get(wanted)
    if pack is None:
        raise SystemExit(f"unknown generated pack: {wanted}")
    ladder.write_pack(pack)
    print(f"wrote {wanted}")


if __name__ == "__main__":
    main()
