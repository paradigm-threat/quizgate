# QuizGate curriculum packs

## Feature gap (summary)

| Feature | Pickles (iOS) | Screenwise (Android) | QuizGate |
|---------|---------------|----------------------|----------|
| Education earns time | Minutes jar | Optional math minutes | Minutes jar (Phase 1) |
| Hard app lock | Screen Time | Accessibility blocker | **Hard lock shipped** (Accessibility quiz-confine during active scheduled session; widget/Setup practice unlocked) |
| Web filter / device admin | No | Yes | **No** (not our identity) |
| Grade / age tiers | K–5 | Times-tables adaptive | Pack tiers + age bands |
| No accounts / ads | Yes | Claims free; IAP badge | Forever free, local SoT |
| Curriculum sync | Bundled | Bundled | Signed `.qgpack` + optional sync |
| Curation | App updates | App updates | **SI batch** on pack repo |

North star: [Pickles](https://pickles.to/). Android peer we do not copy as identity: [Screenwise](https://play.google.com/store/apps/details?id=com.makeme.learn.screenwise).

## Naming — SI

We say **SI** (Super Intelligence, i.e. AI) for the software that files, summarizes, and curates — same Clevertree Chat convention. SI curates curriculum packs in batch; parents keep final decisions. Not an open-internet tutor in the child’s profile.

## Pack format (`.qgpack`)

A zip containing:

- `manifest.json` — id, title, ageMin/ageMax, difficultyRank, version, contentSha256, optional `mediaSha256`, …
- `curriculum.json` — tiers, round rules, earn rules, items[]
- `SIGNATURE` — `UNSIGNED-BUNDLED` for APK assets; ed25519 over sha256 for published packs (Phase 1 accepts bundled + sha match)
- optional `media/` — pack-hosted WebP/SVG (and raster fallbacks). Device loads WebP/PNG/JPEG from `files/curricula/{id}/media/` or APK assets; SVG is for web browse. first-touch still uses APK `drawable:` refs.

Machine-readable topic inventory: [`curricula/catalog.json`](../curricula/catalog.json). Coverage means **at least one short ask per listed topic**, not a textbook. If a topic’s school status is unclear, it stays out.

Index: `https://quizgate.app/curricula/index.json`

Public browser (no login): [`https://quizgate.app/curricula`](https://quizgate.app/curricula) — pack list + every ask configuration (spoken / symbolic / correct / format) from the same Java presentation library the APK uses.

Browse pages are **thin shells** only (`site/curricula/index.html`, `pack.html`). Pack metadata and asks load at runtime from `index.json` + `asksUrl` (never bake pack lists or ask rows into HTML). Vercel rewrites `/curricula/:id` → `pack.html`. `sync_pack_hashes.py` refreshes JSON/packs — it must **not** copy per-pack HTML. (It has no `--help`: any invocation runs the full sync.)

Source tree in this repo: [`curricula/`](../curricula/). Bundled copies: `UnlockQuiz/assets/curricula/{id}/`.

### Ask catalog (`asks.json`)

Java SoT: [`MathPresentation`](../UnlockQuiz/src/net/clevertree/quizgate/core/MathPresentation.java) / [`AccessPad`](../UnlockQuiz/src/net/clevertree/quizgate/core/AccessPad.java) / [`AskCatalog`](../UnlockQuiz/src/net/clevertree/quizgate/core/AskCatalog.java).

- `sync_pack_hashes.py` compiles and runs `AskCatalogMain` → `curricula/{id}/asks.json` and `site/curricula/packs/{id}-v{N}-asks.json`.
- Index entries include `asksUrl` + `asksSha256`.
- CI golden: `python3 curricula/scripts/check_asks_golden.py` (via `./scripts/run_regression.sh`) fails if the committed file drifts from a fresh enumeration.
- Schema `quizgate.asks.v1`: one row per pack × question × format × true/false claim variant (`config_id` = stable hash). No randomness in the file.

### No user stats in curricula

User stats are never stored under `curricula/` or `site/` (the old `site/curricula/stats/*.json` and its aggregator were removed). Day stats live in the `quizgate-users` tip behind the Relay gateway — see [`DATA_PLANE.md`](DATA_PLANE.md).

### Shared pack sync (all users) + offline

1. Edit pack under `curricula/` → `python3 curricula/scripts/sync_pack_hashes.py` refreshes sha, `.qgpack`, **asks catalog**, and **index** (`version`, `packUrl`, `asksUrl`, `description`, `updatedAt`).
2. Commit the site and pack changes on GitLab, then deploy from the checkout linked to the QuizGate Vercel project with `./scripts/deploy_site.sh --prod`. The script uploads the committed site directory and verifies the live index and pack downloads.
3. Devices with **curriculum sync** enabled (default on) pull the index on Setup / Sync now, and throttled (**≤1×/day**) on app open (`Diag.syncDayBatchesOnOpen` → `CurriculumIndexClient`). Any network is fine. `bundled: true` means “also in APK”, **not** “skip updates”.
4. Sync installs when the index version/sha is newer than the **installed** dir (or none yet), so every device gets `files/curricula/{id}/` for offline use even when the APK already ships the same pack — never re-downloads an unchanged sha. `CurriculumStore` loads the **higher version** of installed vs APK assets.
5. **Admin tip profile** (active pack id, levels, mix) pulls separately and more often — unlock / Setup / fresh quiz start — with curriculum keys deferred while an ask is held ([`TELEMETRY.md`](TELEMETRY.md) · [`REMOTE_ADMIN.md`](REMOTE_ADMIN.md)).

**Early on-ramp (difficultyRank):** `first-touch` (1) → `early-ready` (3) → `first-access` (10) → `basic-math` (20). After that, **subject ladders** continue independently (math: `basic-math` → `math-upper` → `math-middle` → `math-early-high` → `math-late-high`). Other subjects start at ages 5–8 starters and advance 8–10 / 10–13 / 13–15 / 15–18. New packs are `bundled: false` and sync from quizgate.app. Existing devices keep their active pack until a parent changes it (Alena stays `first-access` + `basic-math` mix).

**Goal:** cover obvious, generally taught modern school topics through age 18 so regular practice can help a learner stay competitive with public school and work toward standardized-test readiness. Packs are short recall checks. Teaching bulk content is out of scope. Current packs, including the original four, are **testing · preliminary AI-generated templates**.

**First Touch v5** (ages 1–3): `type: "picture"` with `choiceMedia` / optional `promptMedia` drawable refs; large picture tiles in quiz UI. Match pictures, find a named color, shape, or animal, identify groups of one to three dots, and match two groups with the same count. Picture choices only.

**Early Ready v4** (ages 3–5): `type: "world"` / `read`, text-safe MC — count up to four, compare two displayed numbers, choose opposites, answer yes/no, and identify a numeral; optional local profile reads. Choice-only; no pad.

**First Access v10** (ages 5–8, pre-math): `type: "access"` sequences (~75% numbers / ~25% letters) plus optional `type: "read"` self/place asks. Equation asks use a shared digit/letter pad (single-key; wrong keys disable in place). Prefer this pack before basic-math so kids learn the UI without mash-to-unlock.

**Local-only student profile** (Parents → Learning): `learner_name` and `home_place` (free-text “I live in …”, e.g. Savannah) live in app prefs only — **never** tip / Bunny / Intake. Curriculum items may set `"requires": ["learner_name", …]` and use `{learner_name}` / `{home_place}` tokens. Unset required fields → those asks are **dropped** from the pick pool. Choice *values* keep unresolved tokens so day-batch `choice` cannot leak the typed name/place; UI labels show the resolved text. Distractors for place asks are hardcoded (cities + funny places) in the item.

### Wrong-answer behavior (`wrongBehavior`)

| Value | Effect |
|-------|--------|
| **`disable`** (default) | **Multiple choice:** hide every choice for `wrongChoiceLockMs` (default **1600**, clamped 200–10000) and show “Oops. That’s not the right answer.”, then show the remaining choices; the wrong one stays unavailable. **Same ask remains**. Miss streak still counts toward consoling unlock (`maxWrong`, default 3). 4-option MC: child can disable all three wrongs before consoling. **True/false:** mark the Yes/No tap right or wrong, then unlock or move to the next ask — no hide and no lockout wait. **Fill-in** (equation digit pad / access pad) always advances after error chrome — access pad greys wrong keys locally (up to 3, with the same lock between tries) then submits one wrong outcome. |
| `next` | Legacy: each wrong advances to a different catalog ask (all formats). |

Pack field **`wrongChoiceLockMs`** (integer, milliseconds) configures the anti-mash lock; omit to use 1600. Forward ask-carousel navigation is armed ~1s after each settled ask. Bundled packs ship `wrongBehavior: "disable"` and `wrongChoiceLockMs: 1600`. The tablet uses a tip/Parent Admin **`wrongChoiceLockMs`** override when present (clamp 200–10000); otherwise it reads the **loaded pack** value (newer bundled vs installed SHA). Parent Admin blank / omitted tip key keeps the pack default (1600).

### Detecting mash and raising the lock

Mash on the same multiple-choice / access-pad grid is repeated wrong taps before the ask is solved or skipped. Multiple choice hides the tiles for `wrongChoiceLockMs` after a miss; the access pad still greys the wrong key and locks the remaining keys for that window. True/false moves on after one mark. Parent-visible signals (day batch / MCP `my_stats`, not live `recent_n`):

- **`wrong_taps` ≫ `missed`** on `choice` (or true-false). `missed` counts questions not first-try correct; `wrong_taps` counts every wrong tap. A careful miss is about **1** wrong tap per missed ask; **~1.8** (this tablet’s recent choice format) means extra taps after the first miss — typical mash.
- Several greys on one 4-option ask, consoling unlocks (`maxWrong`), and short tap latencies on the same qid.
- High `wrong_taps` with chance-level first-try, especially when `equation` / pad share is low.

When mash is clear, a **later, separate** raise of `wrongChoiceLockMs` (for example 1600 → 2500–4000, still within 200–10000) is possible after observing more days, together with a Parent Admin review of **`hint_mode`**, **mix**, and **level** (and pack `maxWrong`). Do **not** stack that raise on the same day as a product-default or other lock-duration change. Before changing `wrongChoiceLockMs` or other standing knobs, check whether a lock/default change already landed the same day, check pending admin jobs, and compare tip vs device prefs. Incremental: one knob, then wait. Do that as an explicit parent/admin pack or settings change — do **not** silently rewrite a live device. Parent Admin can set a tip **`wrongChoiceLockMs`** override so parents can raise the mash lock without a pack rebuild; blank keeps the pack default (1600). See [`PEDAGOGY.md`](PEDAGOGY.md) and [`MCP.md`](MCP.md).

### first-access levels

| Level | Contents |
|------:|----------|
| **0** | Forward count-on (answers 0–9) + forward letter next within **A–I**; sequence asks prefer **choice**; optional read asks when local profile fields are set; **"Type this number/letter." echo** asks stay pad-only. **No reverse.** **No true/false.** |
| **1** | Harder forward numbers + forward letters A–I; choice-first sequences. **No reverse.** **No true/false.** |
| **2** | Reverse number/letter sequences (incl. DCB-style) + patterns (alternate / pairs / skip-by-2). A few reverse/confusing items are gated at **L4** until ready. |
| **3** | Same remaining skills, choice-first; echo stays pad. |
| **4** | Held reverse / skip-count items (`l1nr987`, `l1nr765`, `l1nr321`, `l2lrPON`, `l3skip246`) until a later parent review. |

**basic-math v9:** items carry a progression **`level`** (integer ≥0). Device pref `curriculum_level` (default **0**) includes items with `item.level <=` that value.

| Level | Contents |
|------:|----------|
| **0** | First contact — easiest add only (**sums ≤5**, addends 1–4, no zeros); **4-option 2×2 choice grid** (`formats: ["choice"]` only); higher weight on `1+1` / `1+2` / `2+1` |
| **1** | `add_within_10` + former harder under-8 adds (sums 6–7) + more easy `subtract_within_10` (`n−1`, `n−2`) |
| **2** | Zero identity (`add_with_zero`) + remaining subtraction + **doubles** / **near-doubles** |
| **3** | Light `multiply_within_10` + **×0 / ×1** identity |

### Next content backlog

**basic-math (same pack, later bumps):** missing-addend render format (`□ + 2 = 5`); defer division, teens/place value, money, clocks, word problems.

**first-touch:** body/self pictures, animal *sounds* (audio), more routines; richer art packs.

**early-ready:** optional light audio stems; keep text-safe (no color-by-name without pictures).

### Idle answer hints (multiple-choice)

Idle correct-control hints (`AnswerHintPolicy`): soft pulse (3s delay, 0.5s pulse, every 3s) → strong enlarge at 12s → optional one-shot count-blocks at 18s (math addends only). Count-blocks use large teaching-block value colors (1=red … 10=light; not a branded set), auto-size to the quiz column, and stack/wrap so every unit cube stays on-screen (never clip or drop cubes). Applies to **choice tiles, digit/letter pad keys, and T/F marks**. Default gate `hint_mode=until_first_correct` (today’s right count still 0). **`first-access` L0** forces always-on hints; **L1+** uses the configured mode. First soft pulse waits a **random 1–5s** (not a fixed countdown). Device **`auto_level_up`** (default on) bumps `curriculum_level` when today’s stats clear soft gates (cap L3). Slim/reduced motion skips strong/blocks. Admin overrides: `hint_mode`, `hint_delay_ms` (legacy midpoint), `hint_pulse_ms`, `hint_period_ms`, `hint_strong_after_ms`, `hint_blocks_after_ms`, `hint_blocks_enabled`, `auto_level_up`.

Color / shape / match picture asks live in **first-touch**. Division deferred.

Optional per-item `weight` (integer ≥1, default 1): `QuestionPicker` uses weighted random selection so rarer skills stay uncommon as the pool grows. basic-math sets addition `weight: 2` and subtraction/multiplication typically `weight: 1`.

Age **`tier`** (K / 1) remains a separate filter (`active_tier`); levels are the primary “how deep” control.

### Multi-pack ask mix

Optional device pref `mix_curriculum_ids` (comma-separated pack ids, e.g. `basic-math`) merges those packs into the ask pool with the **active** pack (`active_curriculum_id`). `CatalogMix` equalizes item weights **within** each pack, then applies pack shares so a larger intro catalog does not drown math.

`first-access` itself has **0** math items (sequences only). Real math comes from mixing `basic-math`. Device catalog ids for math often look like short legacy ids (`a01`, `a02`…) even though canonical asks use `bm.k.a01` — both are basic-math.

Per-pack depth / mix rate:

| Pref | Meaning |
|------|---------|
| `curriculum_level` | Level for the **active** pack (can soft-gate level-up) |
| `pack_level_{id}` | Level for a mix pack (default **0**) |
| `mix_ask_pct` | Combined % of asks from mix packs (1–99, default **50**). Active gets the rest. |

| `mix_weights` | Optional `pack:weight` CSV (weights 1–100) that splits the mix share across mix packs (e.g. `basic-math:8,visual-count:7`). Unlisted packs weigh 1; empty = equal split. `mix_ask_pct` still sets the combined mix share. Tip setting, deferred while an ask is held. |

**Variety packs (testing, mix-only):** `visual-count`, `shape-color`, `odd-one-out`, `size-space`, `sound-rhyme`, `pattern-visual` (ages ~3–6, `next`/`prev` null, not bundled). Generated by `curricula/scripts/variety_packs.py` (flat icons via `pack_media.ICONS`, wide pattern strips via `ICON_DIMS`), then `sync_pack_hashes.py`. Offer them to a learner by adding ids to `mix_curriculum_ids` (curator/admin) only after checking current mix, tip, and pending jobs. When first-try accuracy is low (below the level-up gate, e.g. under **75%**, or the learner is clearly struggling), **simplify**: one active pack plus at most the standing `basic-math` mix — do **not** add variety packs. Mixed templates hide where the learner is weak, so you cannot tell what to change or when to bump. Incremental: one standing change at a time when possible. Items may carry an optional `template` (`visual_count`, `more_less`, `yes_no_picture`, `shape_match`, `color_find`, `odd_one_out`, `size_compare`, `spatial`, `letter_sound`, `rhyme`, `letter_case`, `pattern_visual`) that telemetry rolls up as `by_template`; without one the engine uses a type default.

**Anti-repetition (`QuestionPicker`):** pack shares are decided first (mix %/weights unchanged); inside a pack, ids seen in the last 8 picks are skipped, repeats of the last two templates are down-weighted (1/4, 1/2), pools of 8 or fewer are untouched, the pool is never emptied, and first-access never shows two digit-pad (equation) asks in a row. A held ask is never re-picked.

Example (Alena): active `first-access` at **L1** (auto level-up on); `mix_curriculum_ids=basic-math`, `mix_ask_pct≈15`, `pack_level_basic-math=0`; L1+ hints after random **1–5s** (`until_first_correct`).

## Level-up eligibility (soft gates)

Before SI / batch suggests the **next curriculum level**, repo defaults require (all of):

| Gate | Default | Setting key |
|------|--------:|-------------|
| **First-try** accuracy per question (`first_try / (first_try + missed)`; legacy clients: `right / (right+wrong)` taps) | **≥ 75%** | `level_up_min_accuracy_pct` |
| Absolute correct count | **≥ 5** | `level_up_min_correct` |
| Skips vs answered | **`skipped ≤ right + wrong`** (more skips than rights+wrongs → block) | omit = this rule; optional `level_up_max_skip_pct` = max `skipped/asked` % instead |

Omit/blank in admin → device and SI use these defaults. Per-user overrides live on the tip `settings` object (same blank-means-default pattern as other admin knobs).

**SI guidance:** treat thresholds as the normal bar — adhere by default. The model may still **withhold** a level-up or **advance early** when other evidence clearly warrants it; document the exception in readiness reasons / content hints. Parents remain final authority on what the device runs (`curriculum_level`).

Shared implementations: `LevelUpPolicy` (app) · `data-plane/lib/levelUpPolicy.mjs` (batch).

## Render formats (ask-time)

Catalog items stay **one logical question** (operands + op + correct result). The engine chooses a **render format** when asking — no duplicate rows for True/False vs fill-in vs multi-answer.

| Type | Default allowed formats (code) |
|------|--------------------------------|
| `math` | `equation` · `true_false` · `choice` |
| `access` | `equation` · `true_false` · `choice` (sequences; equation always uses pad) |
| `read` / `world` / `picture` | `choice` |
| other | `equation` |

Picture asks set `choiceMedia` (and optional `promptMedia`) to drawable names (`ft_red`, or `drawable:ft_red`) or pack files (`media:topic.webp`). Quiz UI renders large picture tiles and can show a prompt image on text multiple-choice. Images are optional and used when the topic is visual. Current picture asks (`science-early`, `arts-early`, `social-early`) come from the reusable icon set in `curricula/scripts/pack_media.py`; other packs stay text-only.

**Shipped lock formats:** `choice` (default for new subject packs), `true_false` only with an explicit claim, `equation` / pad for math or sequences. Odd-one-out and one-blank cloze are ordinary MC. Not in the lock UI this pass: matching boards, drag-order, multi-select, free-text essays, long audio.

**Later formats:** missing-addend blank, short prompt video, prompt audio. Animation later may consider animated WebP, animated SVG / AnimatedVectorDrawable, and Lottie — not SWF/Flash. Slim / reduced-motion stays still-image first. AVIF is optional later; `minSdk` 26 cannot assume AVIF decode.

Regenerate one pack from the locked catalog:

```bash
./curricula/scripts/codex_generate_pack.sh math-middle
```

- **`equation`** — show blank prompt (`1 + 2 = _` or `4, 5, 6, _`); math uses digit pad or MC per `math_entry`; **access always uses the pad** (rush blocker). Access pad: single-key submit, up to 3 tries → one logged outcome; wrong keys disable immediately. Access sequences use ASCII blank `_` (not □ — reads as a broken glyph on some devices).
- **`true_false`** — child taps a large green **Yes** or red **No**. **Math:** full equation (`1 + 1 = 2` or mutated RHS) + spoken “Is this correct?”. **Access:** never fill the blank into an opaque finished list (`6, 7, 8, 11` + “Is this correct?”). Show an explicit claim `6, 7, 8 → 11` and spoken `Does 11 come next?`. False tokens come from finite offset / letter-neighbor rules (`MathPresentation.allFalseNumericTokens` / `AccessPad.allFalseLetterTokens`).
- **`choice`** — same blank prompt as equation (access: `_`); always show shuffled catalog `choices` (one correct). Ignores digit-pad pref for that ask.

### Ask clarity checklist (agents + CI)

Forbidden regressions (caught by `AskClarityTest`, `check_ask_clarity.py`, AccessPad/MathPresentation tests):

| Bad | Good |
|-----|------|
| `6, 7, 8, 11` + “Is this correct?” | `6, 7, 8 → 11` + “Does 11 come next?” |
| Sequence blank shown as □ (broken-looking glyph) | `6, 7, 8, _` |
| first-access L0/L1 allowing `true_false` | L0/L1 `formats: ["choice","equation"]` only |

After any Random / mutate / pack formats change: fuzz tests + regenerate asks + browse `/curricula` TF filter.

**Ask carousel:** swipe or chevrons move between asks. Back restores the same presented ask. A committed forward leave of an unanswered ask logs `skipped` once per qid (partial drags under 50% cancel with no log). Newly generated asks use `nextAfterSkip` soft bias toward easier formats (`true_false` / `choice`) and a different op-kind when the pool allows.

Optional per-item `formats` overrides the type defaults (basic-math L0 uses `["choice"]` only). Stats may log `render_format` on quiz events (token only).

### Roadmap (not implemented)

- **Missing addend / algebra blank** — e.g. `□ + 2 = 3` or `x + 2 = 3` (Pickles-style “fill the blank” on an addend). Same catalog row; new `RenderFormat` + presentation only.
- **Short prompt video** and **prompt audio**.
- Compare / inequality cards and other Pickles templates as additional formats when the template engine grows.
- **first-touch audio** — animal sounds / richer spoken-only stems beyond TTS.
- Animated pack media (animated WebP, animated SVG / AnimatedVectorDrawable, Lottie).

## Sync

- Pref `sync_enabled` (default on, Wi‑Fi-only downloads)
- Pref `active_curriculum_id`, `active_tier`
- Offline: bundled first-touch, early-ready, first-access, and basic-math always available; older-band packs install from the shared index into `files/curricula/{id}/`

## SI batch

See [`curricula/scripts/`](../curricula/scripts/) — validate packs in CI; optional SI review notes in `review.json` before publish.
