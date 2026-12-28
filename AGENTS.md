# Agent notes — QuizGate

Concise orientation for coding agents. Prefer updating existing docs over adding new files.

## Remotes & CI

- **Primary git remote:** GitLab `git@gitlab.com:clevertree/quizgate.git` (`gitlab`). Pull/push here first.
- **GitHub** (`paradigm-threat/quizgate` / `origin` / `github`) is writable again; keep GitLab as source of truth and sync when needed.
- **CI APK:** GitLab CI is **off** (quota — `.gitlab-ci.yml` `workflow: rules: - when: never`). Prefer **GitHub Actions** (`.github/workflows/ci.yml`) for regression + sideload APK. Play **AAB + release keystore** remain human / not in CI.
- **Re-enable GitLab CI:** restore the previous `workflow.rules` `if:` triggers documented at the top of `.gitlab-ci.yml`.
- Site: `site/` → https://quizgate.app (Vercel project `quizgate`, rootDirectory `site`). Deploy with `./scripts/deploy_site.sh` from the **repo root** (never `cd site && vercel` — that fails with Root Directory \"site\" does not exist). Keep only root `.vercel/`; do not add `site/.vercel`.
- Vercel Git: **`link` is null** until a human reconnects **GitHub Login Connection**, then `vercel git connect https://github.com/paradigm-threat/quizgate.git --scope clevertrees-projects` (GitLab group repos need Pro). `createDeployments` is enabled; ignore-build is `git diff --quiet HEAD^ HEAD -- site`. Until linked: CLI deploy, or set repo secret `VERCEL_TOKEN` so GitHub Actions `site-deploy` can push prod when `site/` changes.
- Never commit secrets, keystores, pairing codes, or device IPs into docs.

## Pull before edit

Other agents land schedule, onboarding, performance, telemetry, and media fixes concurrently. `git pull` (GitLab) before large edits; do not revert unrelated local work.

## Standing knobs — one change at a time

Before changing `wrongChoiceLockMs` or other standing knobs (mix, level, hints, pack defaults): check whether a lock/default change already landed the same day; check pending admin jobs; compare tip vs device prefs. Do **not** stack a second duration change on the same day. Mash guidance can still say a later, separate raise is possible after observing more days. Incremental: one knob, then wait.

When first-try accuracy is low (below the level-up gate, e.g. under **75%**, or clearly struggling), **simplify** the mix: one active pack plus at most the standing `basic-math` mix. Do **not** add variety packs. Mixed templates hide where the learner is weak. Check current mix / tip / pending jobs before adding packs.

## Never force-stop the app (hard rule)

**Do not** `adb shell am force-stop net.clevertree.quizgate` (or Settings → Force stop). On Samsung One UI this **clears Accessibility** (`enabled_accessibility_services`), which disarms Hard locks (`arm_blocked` / a11y off) and breaks the next real session.

- Prefer: `adb install -r` without force-stop; `am start` / `am start -W` to reopen; finish activities with Back / unlock paths.
- To clear a stuck quiz UI without force-stop: start Setup or Home over it (`am start -n …/.SetupActivity`), or answer/skip the ask.
- If a **legacy script** still force-stops, it must run `SERIAL=<id> ./scripts/ensure_a11y.sh` immediately after and verify Accessibility is bound — agents writing new scripts must **not** add force-stop.
- Details: [`docs/ACCESSIBILITY.md`](docs/ACCESSIBILITY.md).

## Product defaults (verify in code)

| Area | Default / fact |
|------|----------------|
| Schedule | 40±10 min → fire window 30–50 min while interactive; quiet 20:00–07:00; morning 07:00. Minutes jar adds free time on top of that window (never shrinks it). Screen off cancels alarms + sets `pending_screen_lock`; wake opens Hard quiz (no idle RTC wake). Never `KEEP_SCREEN_ON` / `TURN_SCREEN_ON` — power-off stays off; a11y/onStop reintercept only while interactive |
| Re-arm | Boot / `MY_PACKAGE_REPLACED` / `TIME_SET` / wake-skip (grace or !pending) via `armWhileInteractive` only while interactive and not pending; else pend lock. Accessibility off cancels alarms, keeps arm intent, posts a pause notification (`arm_blocked`, not silent `boot_skip`); restoring Accessibility re-arms under the same interactive / !pending rule |
| Gate mode | Hard-only: Accessibility confine during active scheduled lock; Home/Back never bypass. Widget/Setup `TRIGGER_PLAY` is unlocked practice |
| Ask hold | Rotation must **not** pick a new question — same ask until answered/skipped. Belt: `configChanges` + `onConfigurationChanged` rebind (stable MC order) + prefs `holdActiveAsk` + ignore mid-ask `onNewIntent`. Device-test after APK install. |
| Wrong answer | Default pack `wrongBehavior: disable` — **MC / true-false only**: wrong control greys; **all** answer controls lock `wrongChoiceLockMs` (default **1600**; Parent Admin tip override, clamp 200–10000) with a pulse, then only unselected options re-enable (anti-mash). Same ask until correct, swipe to another ask, or consoling (`maxWrong`, default 3). Fill-in (math digit pad / access pad) still advances after error chrome; access pad greys keys locally for up to 3 tries (same lock between tries) then one wrong. Ask carousel: interactive swipe (50% commit); skip stats once per qid on committed forward leave; forward nav armed ~1s after each settle. Legacy `next` advances all formats. Mash signal: `wrong_taps` / `missed` well above 1 (e.g. ~1.8 on choice); a later, separate raise is possible after observing more days — **not** the same day as a default change. Do not silently rewrite a device. |
| Never stack locks | One Hard session → one unlock (roundSize 1). After unlock: 120s grace blocks reintercept while the screen stays on; pending cleared; FSI notif cancelled. Intentional screen-off clears grace + always pends; wake opens Hard quiz. ScreenLockGate registers from app start (not only a11y). Stuck pending (overnight / dead battery): `reconcilePendingLock` re-shows quiz while interactive, or clears after **3h** / stats-day barrier (`pending_stale`) and re-arms; Setup focus clears **orphan** pending (no held ask after quiet hard clear) and offers tap-to-open when a held ask remains — never auto-launches over Parents |
| Grants (`ScheduleAuth`) | exact → notif → battery → **Accessibility** (Arm-critical) → overlay → FSI → usage. Overlay/FSI recommended for launch |
| Performance | Pref `auto` (default) / `performance` / `slim`; Auto → Slim on weak device, low battery, saver |
| Stats | Accuracy is **per question** (`first_try / (first_try + missed)`; `wrong_taps` are not a denominator); events carry `attempt`/`template`; day batches add `by_template`, one events pass (`daySnapshot`) so asked == sum(by_format.shown). `files/stats/` capped JSONL; day rollups 90d; stats day barrier default **5 AM** local (`StatsDayPolicy` / admin `stats_day_barrier_hour`); Day stats queue on open (async) in `StatsUploadQueue` → Relay gateway `batch_stats` (1 commit/UUID/hour, 429 `Retry-After`, 5 min backoff; no schedule); gateway writes `users/<uuid>/days/*.json` + `analysis.json` (level-up **proposal only**, never auto-bumps `curriculum_level`). No user stats under `curricula/`/`site/`; `sync_pack_hashes.py` has no `--help` (any run does the full sync) |
| Profile / packs | Tip `profile.json` pull on Hard unlock / Setup / fresh quiz start (60s gap; curriculum keys deferred while ask held). Shared pack index sync ≤1×/day; install only newer version/sha |
| Time earn | Standalone rapid-fire jar minutes: `TimeEarnPolicy` bands + session cap (default 120m, admin `time_earn_cap_minutes`); play success **Earn more time** / Ask another when remaining &lt; cap. Hard lock success auto-finishes — Ask another is practice-only. A due lock takes over leftover practice (`LockLaunchPolicy`) |
| Media | Usage access for return-to-app; pre-pause+settle before quiz foreground; resume after unlock; API 31+ hide overlays |
| Quiz UI | Centered in usable band; `QuizUiScale.scalesToFit` — pad/tiles on control scale, prompts up to 2× then capped so chrome never clips; DayNight colors + `UiContrastTest` (WCAG AA); ask carousel swipe (finger-follow, 50% commit) + chevron hints (no Skip button); overlays via MediaGate + OverlayGate + a11y |
| Curriculum | Early on-ramp by `difficultyRank`: **`first-touch`** (1–3, pictures) → **`early-ready`** (3–5, text-safe world/read) → **`first-access`** (5–8, sequences/pad) → **`basic-math`** (5–8). Then subject ladders through age 18 (`curricula/catalog.json`). Original four stay bundled; older-band packs sync from quizgate.app. Alena tip stays **active `first-access` L1+** + **`mix_curriculum_ids=basic-math`** @ **`mix_ask_pct≈15`** (do not silently flip existing devices). Packs are **testing · preliminary AI templates**; Play upload waits on the age-18 topic catalog. **Local profile**: `learner_name` / `home_place` on-device only. Picture asks use `choiceMedia`/`promptMedia` (`drawable:` or pack `media:`). Variety mix-only testing packs (`visual-count`, `shape-color`, `odd-one-out`, `size-space`, `sound-rhyme`, `pattern-visual`; `curricula/scripts/variety_packs.py`) are offered via `mix_curriculum_ids` + optional `mix_weights` (`pack:weight`); picker has an id/template cooldown that keeps pack shares. Level-up soft gates default **75%** / **≥5** correct / **skips ≤ answered**. When first-try accuracy is below that gate (or the learner is clearly struggling), **simplify**: keep one active pack plus at most the standing `basic-math` mix — do **not** add variety packs. Mixed templates hide where the learner is weak. Check current mix / tip / pending jobs before adding packs. Anti-mash: wrong disables controls (not next-ask). Play upload waits until the content gate in `docs/PUBLISH_PLAN.md` is checked |
| Feedback | **Public, no-auth** `submit_feedback` on `api.quizgate.app/mcp` → one line in IRC `#quizgate-feedback` + Intake ledger (`QUIZGATE_FEEDBACK_DIR`). Roles: public / parent (*verified*, pseudonym `u-xxxxxxxx` only — **never post a Device UUID**) / triage token (Grokbot) / dev token (Cursor agent; claim → update). Rate limits + honeypot + 64 KB body cap; contact never echoed. Site: `/support#feedback` form + “Suggest” links on every pack/question; Setup has a feedback button. See [`docs/MCP.md`](docs/MCP.md#public-feedback-no-auth-irc-channel) |
| Ask clarity | **Never** present access sequences as an opaque filled list + “Is this correct?” (e.g. `6, 7, 8, 11`). Choice/equation keep visible blank `_` (not □). Access true/false = `stem → token` + “Does N come next?”. first-access L0–L1: no `true_false` in pack `formats`. Math TF may keep “Is this correct?” on a full equation. Public browse: https://quizgate.app/curricula (catalog from Java `AskCatalog`, same as APK). |

## Ask clarity — keep looking

Whenever you touch `MathPresentation`, `AccessPad`, `RenderFormat`, pack `formats`, quiz UI symbolic/spoken, or regenerate `asks.json`:

1. Re-read the forbidden case: filled sequence without blank/claim + math TF spoken.
2. Run / extend **random** coverage — bugs often only appear on `Random` false-token paths, not golden fixtures:
   - `AskClarityTest` (catalog + fuzz)
   - `AccessPadTest` / `MathPresentationTest`
   - `python3 curricula/scripts/check_ask_clarity.py` + `check_asks_golden.py`
3. Spot-check https://quizgate.app/curricula/{pack} filtered to `true_false` after deploy.
4. Do **not** dual-port presentation to JS without locking to the same `asks.json` golden.

## Key docs

- [`README.md`](README.md) — build, install, behavior overview
- [`docs/batch-phases.md`](docs/batch-phases.md) — same SI procedure as MyProblem/Clevertree; tip = anonymous user; Phase 1 Cursor two-pass / Phase 2 CPU + providers
- [`docs/BATCH_QUEUE.md`](docs/BATCH_QUEUE.md) — durable per-app job ledger (not the tip)
- [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) — Auto / Performance / Slim
- [`docs/TELEMETRY.md`](docs/TELEMETRY.md) — diagnostics paths + payload (live-debug)
- [`docs/DATA_PLANE.md`](docs/DATA_PLANE.md) — Relay gateway batch writes (`batch_stats`) + tip + Intake + ledger (compile upload flag OFF; runtime opt-in)
- [`docs/MCP.md`](docs/MCP.md) — parent-owned MCP (`/mcp`) + BYO Grok daily curation prompt
- [`docs/PUBLISH_PLAN.md`](docs/PUBLISH_PLAN.md) — Play sequencing, first gates, tracks  
- [`docs/PLAY_STORE.md`](docs/PLAY_STORE.md) · [`docs/STORE_PUBLISH.md`](docs/STORE_PUBLISH.md)
- [`docs/CURRICULUM.md`](docs/CURRICULUM.md) · [`docs/WIDGET.md`](docs/WIDGET.md)
- [`docs/PEDAGOGY.md`](docs/PEDAGOGY.md) · [`docs/501C3_PLAN.md`](docs/501C3_PLAN.md) · [`docs/TODO.md`](docs/TODO.md) · [`docs/nonprofit/`](docs/nonprofit/) — QuizGate technique → Educational Foundation (Form 1023 later; humans: `HUMAN_NEXT_STEPS.md`)

## Device smoke (manual)

```bash
SERIAL=<id> ./scripts/e2e_phone.sh   # re-arms a11y after any legacy force-stop
SERIAL=<id> ./scripts/ensure_a11y.sh # run alone if Accessibility was cleared
# Wireless debugging: pair port ≠ connect port
#   adb pair <ip>:<pairing_port> <code>
#   adb connect <ip>:<connect_port>
```

Agents: do **not** force-stop for smoke — install `-r` + `am start` only (see hard rule above).

Dump local stats (debuggable / run-as):

```bash
adb shell run-as net.clevertree.quizgate cat files/stats/diagnostics/schedule.jsonl
```
