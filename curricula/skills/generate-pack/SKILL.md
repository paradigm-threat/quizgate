---
name: generate-pack
description: >-
  Create or regenerate one QuizGate curriculum pack from curricula/catalog.json.
  Use when filling pack files, rewriting a pack, or regenerating questions and
  optional images under the locked topic inventory.
---

# Generate or update a QuizGate curriculum pack

Read `curricula/catalog.json` first. Write only the requested pack directory under `curricula/{id}/`. Do not invent neighboring packs or steal their topics.

## Goal

Cover every **obvious, generally taught** school topic listed for that pack. Completeness means topic coverage, not a textbook. Leave out anything whose school status is unclear.

QuizGate lock asks are short recall checks. Teaching bulk content is out of scope. Other methods can teach the material in depth.

## Required outputs

- `manifest.json`
- `curriculum.json`
- `SIGNATURE` (`UNSIGNED-BUNDLED` unless a signing step is requested)
- optional `media/` images when a topic is visual

Do not hand-edit `asks.json`, `.qgpack`, or `index.json`. After writing pack files run:

```bash
python3 curricula/scripts/sync_pack_hashes.py
python3 curricula/scripts/validate_packs.py
```

## Pack rules

- Status is always `testing`. Description must start with: `Testing · preliminary AI-generated template.`
- Ages, rank, `next`/`prev`, formats, and topic inventory come from the catalog entry. Do not change them.
- One item (or more) per catalog topic. Spread topics across levels 0–3.
- Default format is `choice` with 3–4 options and exactly one correct answer.
- `true_false` only when the claim is explicit. Never show an opaque filled sequence plus “Is this correct?”
- `equation` / pad only for math or sequence composition.
- Spoken stem: at most two short sentences. No paragraph reading.
- Topics must be age-expected recall, not a lesson.
- Mark each item `skills` with the catalog topic id.
- Images are optional. Use them only when the topic is visual. Prefer reusable category art.
- Do not draw images by hand or leave placeholder art. Reusable flat icons live in `curricula/scripts/pack_media.py` (one shape list renders both SVG and WebP). A few early packs (`science-early`, `arts-early`, `social-early`) attach them to specific item ids; the script reattaches them after regeneration. To add a picture, add an icon and a `PACKS` entry there, then run `python3 curricula/scripts/pack_media.py <pack-id>`.
- Picture-tile asks (`choiceMedia`) need one image per choice; a single illustration uses `promptMedia`. Files are WebP/SVG, max edge 512px, a few KB.
- Media refs use `media:filename.webp` (or `.svg` on the web). Keep first-touch `drawable:` refs unchanged.
- Do not add matching boards, drag-order, multi-select, essays, or long audio.
- Do not silently change another pack, including Alena’s `first-access` + `basic-math` mix defaults.

## Regeneration

The same catalog entry must be enough to rebuild the pack. Prefer accurate obvious facts over clever wording. If a required topic cannot be asked briefly and clearly, stop and report it instead of writing a paragraph.
