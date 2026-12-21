#!/usr/bin/env bash
# Deploy the committed site through the linked Vercel project.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ ! -f .vercel/project.json ]]; then
  echo "Link this checkout to the QuizGate Vercel project before deploying." >&2
  exit 1
fi
if [[ -n "$(git status --porcelain -- site)" ]]; then
  echo "Commit the site changes before deploying." >&2
  exit 1
fi

SCOPE="${VERCEL_SCOPE:-clevertrees-projects}"
ARGS=(deploy --yes --scope "$SCOPE")
production=false
if [[ "${1:-}" == "--prod" || "${1:-}" == "production" || "${1:-}" == "" ]]; then
  ARGS+=(--prod)
  production=true
  shift || true
fi
if [[ $# -gt 0 ]]; then
  ARGS+=("$@")
fi

revision="$(git rev-parse HEAD)"
release="$(mktemp -d "$ROOT/.vercel/quizgate-release.XXXXXX")"
trap 'rm -rf "$release"' EXIT
git archive "$revision" site | tar -xf - -C "$release"
mkdir "$release/.vercel"
cp .vercel/project.json "$release/.vercel/project.json"

python3 curricula/scripts/check_published_packs.py
echo "Deploying QuizGate site from $revision"
(cd "$release" && vercel "${ARGS[@]}")
if [[ "$production" == true ]]; then
  python3 curricula/scripts/check_published_packs.py --live
fi
