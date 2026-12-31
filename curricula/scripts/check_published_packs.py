#!/usr/bin/env python3
"""Verify current public pack and question artifacts against curriculum sources."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
from urllib.request import Request, urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
CURRICULA = ROOT / "curricula"
SITE = ROOT / "site" / "curricula"
BUNDLED = ROOT / "UnlockQuiz" / "assets" / "curricula"
PUBLIC = "https://quizgate.app/curricula/"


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
    require(entry["packUrl"] == PUBLIC + "packs/" + pack_file, pack_id + " pack URL")
    require(entry["asksUrl"] == PUBLIC + "packs/" + ask_file, pack_id + " asks URL")
    require(entry["bundled"] == manifest["bundled"], pack_id + " bundled status")

    questions = (source / "curriculum.json").read_bytes()
    asks = (source / "asks.json").read_bytes()
    require(sha256(questions).hexdigest() == entry["contentSha256"], pack_file + " content hash")
    require(sha256(asks).hexdigest() == entry["asksSha256"], ask_file + " content hash")
    require(len(questions) == entry["sizeBytes"], pack_file + " curriculum size")
    require(len(asks) == entry["asksSizeBytes"], ask_file + " size")
    media = {
        file.relative_to(source).as_posix(): file
        for file in (source / "media").rglob("*") if file.is_file()
    }
    for root in (SITE, CURRICULA):
        require((root / "packs" / ask_file).read_bytes() == asks, root / "packs" / ask_file)
        with ZipFile(root / "packs" / pack_file) as release:
            require(release.read("curriculum.json") == questions, root / "packs" / pack_file)
            require(release.read("manifest.json") == manifest_bytes, root / "packs" / pack_file)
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


def check_live_asset(asset):
    url = PUBLIC + asset
    local = (SITE / asset).read_bytes()
    request = Request(url, headers={"Cache-Control": "no-cache"})
    try:
        with urlopen(request, timeout=12) as response:
            live = response.read(len(local) + 1)
    except OSError as error:
        raise SystemExit(f"Could not read published curriculum artifact {url}: {error}") from error
    require(live == local, url)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", help="compare the current checkout with quizgate.app")
    args = parser.parse_args()
    index = (CURRICULA / "index.json").read_bytes()
    require((SITE / "index.json").read_bytes() == index, SITE / "index.json")
    require((SITE / "catalog.json").read_bytes() == (CURRICULA / "catalog.json").read_bytes(),
            SITE / "catalog.json")
    packs = json.loads(index)["curricula"]
    require(len({p["id"] for p in packs}) == len(packs), "duplicate pack IDs in index")
    require({p["id"] for p in packs} == {p.parent.name for p in CURRICULA.glob("*/manifest.json")},
            "catalog pack inventory")
    for entry in packs:
        check_pack(entry)
    print(f"Verified current archives, ask catalogs, bundled packs, and published media for {len(packs)} packs.")
    if args.live:
        for path in ("index.json", "catalog.json"):
            check_live_asset(path)
        paths = [entry[key].removeprefix(PUBLIC) for entry in packs for key in ("packUrl", "asksUrl")]
        with ThreadPoolExecutor(max_workers=6) as pool:
            list(pool.map(check_live_asset, paths))
        print(f"Verified live index, catalog, and both downloadable artifacts for all {len(packs)} packs.")


if __name__ == "__main__":
    main()
