#!/usr/bin/env python3
"""Verify current public pack and question artifacts against curriculum sources."""
from hashlib import sha256
import json
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
CURRICULA = ROOT / "curricula"
SITE = ROOT / "site" / "curricula"
BUNDLED = ROOT / "UnlockQuiz" / "assets" / "curricula"
PUBLIC = "https://quizgate.app/curricula/packs/"


def require(condition, artifact):
    if not condition:
        raise SystemExit(f"Stale or inconsistent curriculum artifact: {artifact}")


def check_pack(entry):
    pack_id = entry["id"]
    source = CURRICULA / pack_id
    manifest_bytes = (source / "manifest.json").read_bytes()
    manifest = json.loads(manifest_bytes)
    revision = f"{pack_id}-v{manifest['version']}"
    pack_file = revision + ".qgpack"
    ask_file = revision + "-asks.json"
    require(entry["version"] == manifest["version"], pack_id + " index version")
    require(entry["packUrl"] == PUBLIC + pack_file, pack_id + " pack URL")
    require(entry["asksUrl"] == PUBLIC + ask_file, pack_id + " asks URL")
    require(entry["bundled"] == manifest["bundled"], pack_id + " bundled status")

    questions = (source / "curriculum.json").read_bytes()
    asks = (source / "asks.json").read_bytes()
    require(sha256(questions).hexdigest() == entry["contentSha256"], pack_file + " content hash")
    require(sha256(asks).hexdigest() == entry["asksSha256"], ask_file + " content hash")
    require(len(questions) == entry["sizeBytes"], pack_file + " curriculum size")
    require(len(asks) == entry["asksSizeBytes"], ask_file + " size")
    for root in (SITE, CURRICULA):
        require((root / "packs" / ask_file).read_bytes() == asks, root / "packs" / ask_file)
        with ZipFile(root / "packs" / pack_file) as release:
            require(release.read("curriculum.json") == questions, root / "packs" / pack_file)
            require(release.read("manifest.json") == manifest_bytes, root / "packs" / pack_file)
            media = {
                file.relative_to(source).as_posix(): file
                for file in (source / "media").rglob("*") if file.is_file()
            }
            bundled_media = {name for name in release.namelist() if name.startswith("media/")}
            require(bundled_media == media.keys(), root / "packs" / pack_file)
            for name, file in media.items():
                require(release.read(name) == file.read_bytes(), root / "packs" / pack_file / name)
    for name, file in media.items():
        deployed = SITE / "media" / pack_id / Path(name).relative_to("media")
        require(deployed.read_bytes() == file.read_bytes(), deployed)
    if entry["bundled"]:
        folder = BUNDLED / pack_id
        require((folder / "curriculum.json").read_bytes() == questions, folder / "curriculum.json")
        require((folder / "manifest.json").read_bytes() == manifest_bytes, folder / "manifest.json")


def main():
    index = (CURRICULA / "index.json").read_bytes()
    require((SITE / "index.json").read_bytes() == index, SITE / "index.json")
    require((SITE / "catalog.json").read_bytes() == (CURRICULA / "catalog.json").read_bytes(),
            SITE / "catalog.json")
    packs = json.loads(index)["curricula"]
    require({p["id"] for p in packs} == {p.parent.name for p in CURRICULA.glob("*/manifest.json")},
            "catalog pack inventory")
    for entry in packs:
        check_pack(entry)
    print(f"Verified current archives, ask catalogs, bundled packs, and published media for {len(packs)} packs.")


if __name__ == "__main__":
    main()
