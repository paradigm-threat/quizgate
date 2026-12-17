# QuizGate anonymized Relay progress plane

Public hosts are **`*.quizgate.app` only**.

**Batch phases:** [`batch-phases.md`](batch-phases.md) · durable ledger [`BATCH_QUEUE.md`](BATCH_QUEUE.md) · Relay SoT [`../../../myproblem/docs/batch-phases.md`](../../../myproblem/docs/batch-phases.md) — same SI drain → commit queue → merge as MyProblem/Clevertree. Day-batches follow **MyProblem gather**: Intake uploads to **Bunny inbox** first; tip/ledger git only when SI intentionally merges standing profile changes. QuizGate’s **durable job index** is the per-app ledger (not the tip). Phase 1: **Cursor** (two passes: drain propose → validate push). Tip = anonymous `users/<uuid>/profile.json` only. Upload-source: [`data-plane/quizgate-users/media-upload.v1.json`](../data-plane/quizgate-users/media-upload.v1.json).

| Host / SoT | Role |
|------|------|
| https://quizgate.app | Marketing / curricula browser (Vercel) — public asks + aggregate stats |
| https://admin.quizgate.app | Remote admin UI (UUID + email + 2FA) — see [REMOTE_ADMIN.md](REMOTE_ADMIN.md) |
| https://api.quizgate.app | Always-on Intake (cache, enqueue, realtime, admin OTP, **parent MCP** `/mcp`) |
| `git://pub1.relaygateway.net:9418/quizgate-users.git` | Relay **tip** (branch `users`) — profile only; git history = settings change log (admin UI); no day-batch listing |
| Bunny inbox `quizgate/inbox/batch/{uuid}/{day}/day.json` | Day-batch SoT (progress uploads); admin lists via Intake stats |
| `quizgate-batch-queue` | Durable **job ledger** (queued / leased / done_empty / done) — see [`BATCH_QUEUE.md`](BATCH_QUEUE.md) |

## Flow

1. App mints anon UUID (`AnonUserId`) — capability token, no PII.
2. Local stats stay on device ([TELEMETRY.md](TELEMETRY.md)).
3. Upload is off by default. Runtime **Share anonymous progress** (onboarding + Parents/Setup `remote_management`) or the compile flag enables async on-open day-batch POSTs to  
   `POST /v1/users/{uuid}/sync` — no scheduled jobs. The client backfills any local days not yet uploaded (closed days once; today ≤1× per local day). Optional parent email registers a hash for human admin.
4. Intake **uploads + enqueues**. It does **not** commit the tip. On each sync it upserts a **day batch** to Bunny inbox (SoT):
   `quizgate/inbox/batch/{uuid}/{YYYY-MM-DD}/day.json` — aggregates (`asked`/`right`/`wrong`/`skipped`, plus `*_lock` / `*_play` splits), optional `by_question` / `by_format`, optional `schedule` health, optional `latency` bands. No raw event trails.
   - Optional **local mirror** under `{QUIZGATE_CACHE_DIR}/batches/{day}/{uuid}.json` (for public-stats / offline) — not tip git.
   - **Zero closed days:** the client synthesizes the last 2–3 closed barrier days even when `days.jsonl` has no rollup (all-zero `today` + schedule health) so idle/broken schedules stay visible.
   - **Unique per uuid + day:** exactly one object per `(uuid, day)`. Re-syncs overwrite (last write wins) and bump `sync_count`.
   - **Day key:** optional body `day` (`YYYY-MM-DD`). When omitted, Intake uses the **UTC receive day**. Malformed `day` → `400 invalid_day`.
   - Identical bodies within 30s are deduped by the request cache (`deduped: true`, no `sync_count` bump).
5. Batch SI drains jobs (host oneshot **or parent MCP** `curate_mine` for that UUID — [MCP.md](MCP.md)). Routine `progress_sync` / `intake_gather` return **`done_empty`** with a readiness **proposal** — **no tip commit**. Tip **`users/<uuid>/profile.json`** updates only for intentional standing changes (`remote_register`, `admin_settings`, or `QUIZGATE_BATCH_APPLY_TIP=1` after SI review). Readiness uses **level-up** soft gates (`levelUpPolicy.mjs`). Parents may bring their own agent for daily curation; Phase 1 Cursor remains available for fleet work. Tip never gets `days.jsonl` / `events.jsonl`.
6. **Public curriculum stats (optional):** after drain, if `QUIZGATE_PUBLIC_STATS_OUT` is set, SI sums `by_question` / `by_format` across **local mirror** day-batch files into `site/curricula/stats/{packId}.json` — **no UUID keys**.
7. App GETs `/v1/users/{uuid}/profile` for curriculum / frequency / performance preference. Pull cadence is **unlock / Setup / fresh quiz start** (60s min gap; skip if tip `updated_at_ms` unchanged). Curriculum-affecting keys defer while a Hard ask is held. Shared pack downloads stay ≤1×/day and uniqueness-checked by version/sha — see [`TELEMETRY.md`](TELEMETRY.md).
8. **Admin visibility:** tip git history (`GET /v1/admin/users/{uuid}/profile/history`) surfaces standing settings commits with automatic changelogs; uploaded day-batches appear on the admin dashboard (**Uploaded statistics**) from `GET …/stats` — privacy disclosure links both. Tip never stores day rollups.

Realtime photo / ASR / TTS hit `/v1/users/{uuid}/realtime/{kind}` — results return immediately; tip write only if a follow-up job is enqueued and batch accepts.

## Code

| Path | Role |
|------|------|
| [`data-plane/quizgate-users/`](../data-plane/quizgate-users/) | Tip hooks + schema (not the job ledger) |
| [`docs/BATCH_QUEUE.md`](BATCH_QUEUE.md) | Durable per-app job ledger design |
| [`data-plane/.data/quizgate-batch-queue/`](../data-plane/.data/quizgate-batch-queue/) | Local dry-run ledger git root (`QUIZGATE_BATCH_QUEUE_ROOT`) |
| [`data-plane/intake/server.mjs`](../data-plane/intake/server.mjs) | Always-on API + `/mcp` |
| [`data-plane/lib/mcp.mjs`](../data-plane/lib/mcp.mjs) | Parent-owned MCP tools (`curate_mine`, …) |
| [`docs/MCP.md`](MCP.md) | BYO agent setup + Grok daily prompt |
| [`data-plane/batch/drain.mjs`](../data-plane/batch/drain.mjs) | Tip writer (`profile.json`) when standing change |
| [`data-plane/batch/aggregatePublicStats.mjs`](../data-plane/batch/aggregatePublicStats.mjs) | Day-batch → public `site/curricula/stats/{pack}.json` |
| [`data-plane/lib/publicCurriculumStats.mjs`](../data-plane/lib/publicCurriculumStats.mjs) | Aggregate helpers (no UUID leakage) |
| [`data-plane/lib/dayBatch.mjs`](../data-plane/lib/dayBatch.mjs) | Day-batch build + Bunny upsert (+ optional local mirror) |
| [`data-plane/lib/bunnyInbox.mjs`](../data-plane/lib/bunnyInbox.mjs) | Bunny inbox PUT/GET for day-batches |
| [`data-plane/quizgate-users/media-upload.v1.json`](../data-plane/quizgate-users/media-upload.v1.json) | Per-repo Bunny upload-source |
| [`data-plane/lib/levelUpPolicy.mjs`](../data-plane/lib/levelUpPolicy.mjs) | Level-up soft gates |
| [`data-plane/batch/checkInbox.mjs`](../data-plane/batch/checkInbox.mjs) | Poll Relay Maildir (same as fleet Inbox) |
| [`data-plane/lib/inboundMail.mjs`](../data-plane/lib/inboundMail.mjs) | Shared Maildir reader wrapper |
| [`data-plane/infra/DNS.md`](../data-plane/infra/DNS.md) | DNS / TLS / MX |
| [`docs/EMAIL.md`](EMAIL.md) | Outbound Gmail vs inbound `batch@quizgate.app` |
| [`UnlockQuiz/.../telemetry/`](../UnlockQuiz/src/net/clevertree/quizgate/telemetry/) | APK client |

## Local

```bash
cd data-plane
node --test
PORT=8791 node intake/server.mjs
# elsewhere:
node batch/drain.mjs
```

## Production verify

```bash
dig api.quizgate.app +short
curl -sS https://api.quizgate.app/health
UUID=xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
curl -sS -X POST "https://api.quizgate.app/v1/users/$UUID/sync" \
  -H 'content-type: application/json' \
  -d "{\"user_uuid\":\"$UUID\",\"today\":{\"asked\":10,\"right\":9,\"wrong\":1,\"skipped\":0},\"curriculumId\":\"basic-math\"}"
# backfill a past local day (same uuid+day file is overwritten, sync_count++):
curl -sS -X POST "https://api.quizgate.app/v1/users/$UUID/sync" \
  -H 'content-type: application/json' \
  -d "{\"user_uuid\":\"$UUID\",\"day\":\"2026-11-18\",\"today\":{\"asked\":52,\"right\":24,\"wrong\":2,\"skipped\":8,\"asked_lock\":5}}"
# on pub1 (optional local mirror):
ls /var/quizgate/cache/batches/2026-11-18/
# Bunny SoT path: quizgate/inbox/batch/$UUID/2026-11-18/day.json
sudo systemctl start quizgate-batch
curl -sS "https://api.quizgate.app/v1/users/$UUID/profile"
```

Upload remains **OFF** in the APK (`TELEMETRY_UPLOAD_ENABLED = false`) until privacy + Play Data safety are updated for production.

## Inbound mail (batch)

Relay OpenSMTPD on pub1 accepts **`batch@quizgate.app`** (catch-all) into the shared fleet Maildir. Batch polls with the same helper as relay-ops Inbox:

```bash
cd data-plane
npm run inbox -- --quizgate --body --plan
# optional on drain:
QUIZGATE_BATCH_CHECK_INBOX=1 node batch/drain.mjs
```

Outbound 2FA stays on Gmail SMTP — see [EMAIL.md](EMAIL.md). Future: UUID-in-thread admin email → same decisions as admin UI / API (hook only today).
