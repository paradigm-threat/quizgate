#!/usr/bin/env bash
# Regenerate one catalog pack with Codex CLI, then fall back to the deterministic
# catalog writer if Codex is unavailable. Always re-sync hashes and validate.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PACK="${1:-}"
if [[ -z "$PACK" ]]; then
  echo "usage: $0 <pack-id>" >&2
  exit 2
fi
cd "$ROOT"
SKILL="$ROOT/curricula/skills/generate-pack/SKILL.md"
PROMPT="Follow the skill at curricula/skills/generate-pack/SKILL.md.
Regenerate pack '${PACK}' from curricula/catalog.json.
Write only curricula/${PACK}/ files. Then stop."

write_fallback() {
  echo "Writing ${PACK} from locked catalog constraints." >&2
  python3 curricula/scripts/write_pack_from_catalog.py "$PACK"
}

if command -v codex >/dev/null 2>&1; then
  if ! codex exec --skip-git-repo-check -C "$ROOT" "$PROMPT"; then
    echo "Codex generation failed." >&2
    write_fallback
  elif ! python3 curricula/scripts/validate_catalog.py; then
    echo "Codex output failed catalog coverage; restoring catalog pack." >&2
    write_fallback
  fi
else
  echo "codex not found." >&2
  write_fallback
fi

# Codex often drops optional pictures; reattach the reusable icon set for visual packs.
python3 curricula/scripts/pack_media.py "$PACK"

python3 curricula/scripts/sync_pack_hashes.py
python3 curricula/scripts/validate_packs.py
python3 curricula/scripts/validate_catalog.py
