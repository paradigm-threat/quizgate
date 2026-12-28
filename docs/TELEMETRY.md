# QuizGate local diagnostics & stats

Privacy-safe on-device logging for Play Console crash/ANR triage and optional Clevertree Intake sync.
**Compile kill-switch stays OFF** (`BuildFingerprint.TELEMETRY_UPLOAD_ENABLED = false`). Runtime **Share anonymous progress** (onboarding + Parents / Setup) opts in via `remote_management`.
Intake is **`https://api.quizgate.app`** only (see [`DATA_PLANE.md`](DATA_PLANE.md)).

**When it uploads:** asynchronously when the app is open (quiz unlock / practice end / Parents). No WorkManager / idle alarms. Scans `days.jsonl` for rollups not yet queued: **closed days queue once**; **today at most once per local calendar day**. Queued days go to the Relay gateway as one `batch_stats` call (≥1 h between accepted batches, honors `429 Retry-After`). The tip keeps one file per uuid+day.

**Live-debug goal:** structured, queryable fields (reason codes + numerics) so Play bugs and eventual uploads are easy to triage — not vague free-text. Prefer switch/session breadcrumbs over high-frequency sampling (especially in Slim).

## Paths (app-private)

| Path | Role |
|------|------|
| `files/stats/events.jsonl` | Recent raw quiz events (ring buffer) |
| `files/stats/questions.jsonl` | Durable per-question rollups (`shown`/`correct`/`wrong`/`skipped`) — survives event compaction |
| `files/stats/sessions.jsonl` | Recent session summaries (ring buffer) |
| `files/stats/days.jsonl` | Durable per-day rollups (asked/right/wrong/skipped). Day key uses local **stats day barrier** (default **05:00**; admin `stats_day_barrier_hour`) — wall times before the barrier belong to the previous day |
| `files/stats/diagnostics/schedule.jsonl` | Alarm / quiz lifecycle timestamps (`alarm_scheduled`, `alarm_fired`, arm, quiz start/end, `perf_mode`, …) |
| `files/stats/diagnostics/breadcrumbs.jsonl` | Triage stream (quiz outcomes, media, perms, Auto switches) |
| `files/stats/diagnostics/exceptions.jsonl` | Non-fatal + uncaught breadcrumbs |

No world-readable external storage. No advertising IDs.

## Retention caps (bounded space)

| Channel | Max lines | Approx byte cap |
|---------|-----------|-----------------|
| events | 1500 | 512 KB |
| sessions | 400 | 256 KB |
| day rollups | **90 days** | tiny (~few KB) |
| schedule | 500 | 256 KB |
| breadcrumbs | 500 | 256 KB |
| exceptions | 100 | 64 KB |

Raw JSONL is append + **periodic compaction** (oldest dropped first). Day rollups keep historic scores after raw events prune. Diagnostics summary includes `stats_bytes` / `diag_bytes`.

## Persistence guarantees

| Event | Stats survive? |
|-------|----------------|
| Process death | Yes (files) |
| App update (`MY_PACKAGE_REPLACED`) | Yes — receiver re-arms only; **never deletes** `files/stats/` |
| Android Auto Backup / device transfer | **Best-effort** — `allowBackup` includes only `files/stats/` (see `res/xml/backup_rules.xml` + `data_extraction_rules.xml`). Requires user backup enabled. |
| `pm clear` / uninstall without restore | **No** — app data wiped. Not fixable without risky shared storage. |

SharedPreferences (including optional resume package) are **excluded** from backup.

## Schema (privacy)

### Quiz event (`events.jsonl`)

`ts`, `session_id`, `type` (`shown`/`correct`/`wrong`/`skipped`/`abandoned`/`bypass`/`consoling`), `question_id`, short `choice` (digits/catalog tokens / `true`|`false` only; free-text scrubbed), `miss_streak`, optional `latency_ms`, `curriculum_id`, `session_type` (`play` = voluntary / practice · `lock` = scheduled Hard quiz — **label only**, does not change ability), optional `render_format` (`equation`|`true_false`|`choice` — ask-time UI, not question text), optional `attempt` (1 = first try at this ask; counts taps on the same ask — `wrong` at `attempt=1` is a first-try miss, `correct` at `attempt=1` is a first-try solve), optional `template` (ask template token — authored `template` field or a coarse default from `type`: `next_in_sequence`, `arithmetic`, `picture_match`, `world_fact`, `reading`).

**Definitions (one vocabulary everywhere):**

- **asked** (= **shown**) — distinct asks presented (`shown` events; a held/rotated ask is one). `today.asked` and the per-format/per-pack `shown` come from the *same* events pass (`StatsStore.daySnapshot`), so `sum(by_format.shown) == asked` (see `counts_consistent`, `shown_total`, `snapshot_at_ms` on the stored batch).
- **solved** — asks eventually answered correctly (`correct` events).
- **first_try** — asks solved on the first tap (`correct` with `attempt=1`).
- **missed** — asks whose *first* tap was wrong (`wrong` with `attempt=1`) and that were not later skipped. Never inflated by anti-mash retries.
- **abandoned** — shown asks that ended with no solve and no skip (consoling unlock, digit-pad advance after a miss, stale pending clear). A skip after a miss counts as skipped only.
- **still_open** — today's in-progress ask; closed days infer leftover shown asks as abandoned.
- **wrong_taps** — every wrong tap (retries included). Diagnostic only; **not** an accuracy denominator.
- **Accuracy (level-up basis `first_try_per_question`)** = `first_try / (first_try + missed)`; older clients fall back to `right_over_taps`.

Day rollups (`days.jsonl`) keep totals plus `asked_lock` / `asked_play` (and right/wrong/skipped splits) so Parents stats and Intake day-batches can tell scheduled vs self-started challenge seeking.

### Schedule (`schedule.jsonl`)

`ts`, `tz`, `tz_offset_min`, `kind`:

- `arm` — scheduling armed (note may include `arm_screen_off_pending` / `arm_interactive` / `reason=a11y_connected`)
- `alarm_scheduled` — next alarm window set (interactive, Accessibility on). A note with `a11y=0` on this kind is a bug — wake alarms must not stay set while Accessibility is off
- `arm_blocked` — user had armed (or a stored next-alarm), Accessibility is off, wake alarms were cancelled, and a persistent **Schedule paused** notification was posted. Slim keeps this kind. Logged at most once an hour until Accessibility returns
- `boot_skip` — boot / `TIME_SET` / timezone broadcast while the user had **never** armed (`armed` false and `next_alarm_at` 0). The note is the permission snapshot, so `a11y=0` here means Accessibility happened to be off — it is not itself the skip reason. An armed schedule with Accessibility off is `arm_blocked`, not `boot_skip`
- `alarm_fired` — OS alarm delivered
- `skip_fire` — morning skipped, or `note=screen_off` / `screen_off_pending` when schedule cancelled on sleep
- `launch_attempt` — includes wake-to-lock (`trigger=wake`, `note=wake_lock …`)
- `quiz_started` / `quiz_ended` — session bounds
- `perf_mode` — Auto performance↔slim switch (reason codes + stats in `note`)

Plus `trigger`, `session_type`, `next_alarm_at`, `interval_ms`, `jitter_ms`, optional `other_app` boolean (**never** package name), optional short `note`.

**Accessibility dropped:** arm intent is kept. Interval and morning alarms are cancelled and Parents shows **Armed — paused**. Restoring the Accessibility service (or the secure setting) re-arms with the same rule as `armWhileInteractive`: interactive and not `pending_screen_lock`. That re-arm writes `arm` + `alarm_scheduled` with `reason=a11y_connected` (or `a11y_setting` / `app_start`). It does not turn the screen on.

### Upload / snapshot payload (`TelemetryPayload`, schema **v3**)

Built by `TelemetryPayload` / `Diag.buildPayload()`. Includes:

- Anonymous `user_uuid` (device-generated capability UUID)
- Build fingerprint (`versionCode` / `versionName` / git SHA)
- Coarse device model, locale/tz
- Permission booleans, today rollup (`asked`/`right`/`wrong`/`skipped` plus `*_lock` / `*_play` context), recent quiz/schedule/exception lines, storage sizes
- Structured **`performance`** block for live debug / future server ingest:
  - `preference` (`auto`|`performance`|`slim`), `effective` (`performance`|`slim`)
  - `auto_reasons` (CSV reason codes)
  - `last_switch_at` / `last_switch_from` / `last_switch_to`
  - Numerics: `battery_pct`, `charging`, `battery_saver`, `battery_low_broadcast`, `low_ram_device`, `ram_class_mb`, `total_ram_mb`, `cpu_count`, `thermal_severe`

`Diag.syncDayBatchesOnOpen` / `flushAfterInteractiveSession` is the UI entry point. It queues lean day batches via `TelemetryUploader.uploadDayBatch` → `StatsGatewaySync` / `StatsUploadQueue` (JSON-RPC `tools/call batch_stats` with `X-Relay-User: <uuid>`; token from build-time `StatsGatewayStamp`, absent = off):

- `day` + `today` counts (including lock/play) plus `solved`, `wrong_taps`, `first_try`, `missed`, `abandoned`, `still_open`, and `app_version`
- optional `by_question` / `by_format` (`equation`|`true_false`|`choice` → shown/correct/wrong/skipped, plus `first_try`/`missed` when known)
- optional `by_curriculum` (pack id → shown/correct/wrong/skipped from event `curriculum_id`; empty ids omitted)
- optional `by_template` (ask template token → same counts; max 12 keys, tokens `[a-z0-9_]{1,32}`) — which *kinds* of asks frustrate or bore; server rolls it into `my_stats` window + auto `content_hints`
- The tablet only uses the snapshot maps when they cover the rollup (`today.asked >= rollup.asked`); otherwise it sends the rollup alone and omits the maps.
- optional `schedule` health: `a11y`, `armed`, kind counts (`alarm_fired`, `arm_blocked`, `boot_skip`, …), `interactive_ms`, and `fire_status` (`ok`|`a11y_off`|`never_armed`|`no_fire_while_interactive`|`idle_or_off`|`unknown`)
- optional `latency` bands for correct/wrong only (TimeEarn thresholds): `fast_lt_3s` / `mid_3_10s` / `slow_ge_10s` / `n` — no raw ms (rush signal for SI)

**Zero-day upload:** closed barrier days missing from `days.jsonl` (last 3) still sync as empty rollups + schedule health so SI can see “no asks.” A local `files/stats/uploaded_days.txt` ledger remembers closed days already sent; today ≤1 snapshot/day.

**Qualified hours:** `files/stats/interactive.jsonl` accumulates screen-on ms per stats day from `ScreenLockGate` (`SCREEN_ON`/`OFF`/`USER_PRESENT`, barrier-aware). Expected fires ≈ `interactive_ms / interval_ms` — never a 24h baseline. Best-effort when Accessibility is off (app process still registers the receiver).

### Media / overlay breadcrumbs (`kind=media`)

Privacy-safe `msg` tokens (no package names):

| msg | Meaning |
|-----|---------|
| `was_playing` / `idle` | Soft-pause latch at fire |
| `pre_pause_settle_ms=N:idle` / `:timeout_active` | Alarm path waited for playback to stop before quiz UI |
| `overlay_hide_on` / `overlay_hide_unsupported` | `setHideOverlayWindows` availability |
| `resume_play` | Best-effort MEDIA_PLAY after unlock |

### Logcat

Stable tag **`QuizGateDiag`** — process start, uncaught exceptions, and Auto `perf_mode_switch` lines for Play log correlation.

## What we never collect

Names, emails, phones, account IDs, precise location, contacts, Wi‑Fi SSIDs, IP addresses, advertising IDs, question **text**, free-text answers, raw foreground package names in diagnostics (only `other_app: true|false`).

**Local student profile** (`local_learner_name`, `local_home_place` in app prefs): never included in tip profile pull/push, day-batches, or diagnostics. Personalized asks keep `{learner_name}` / `{home_place}` as logged choice tokens; resolved display labels stay on-device.

## Enabling upload

1. The Relay gateway commits day files + `analysis.json` to the `quizgate-users` tip ([DATA_PLANE.md](DATA_PLANE.md)); Intake at `https://api.quizgate.app` no longer receives stats (`POST /sync` → 410).
2. Parent opts in: onboarding **Share anonymous progress**, or Parents checkbox (same pref). Optional parent email registers for admin.quizgate.app.
3. On-open async sync queues each pending day in `StatsUploadQueue` (persisted in `qg_stats_upload` prefs; max 14 days, 8 per call) and flushes one batch when the guards allow. The gateway analyzer proposes level-ups in `analysis.json`; it never changes `curriculum_level`.
4. **Tip profile pull** (`RemoteSettingsPull`): frequent while opted in — Hard **unlock exit**, Setup/Parents focus, and fresh quiz start (no held ask). Min gap **60s**. Skips unchanged tip bodies via `updated_at_ms`. **Curriculum-affecting** keys (`curriculum_id`, level, mix, pack levels, auto level-up, level-up gates) are **deferred** while an ask is held and applied on `clearHeldAsk` / unlock so the active question cannot swap mid-session. Interval / performance / hints may apply immediately. Day-batch upload is **not** the primary profile trigger (last-resort only).
5. **Shared pack sync** (`CurriculumIndexClient`): open-path ≤**1×/day**; installs only when index version/`contentSha256` is newer. Manual Sync now still forces.
6. Keep Play Data safety + privacy policy updated before flipping the compile kill-switch or shipping store builds that advertise remote sync.
