# QuizGate anonymized Relay progress plane

Public hosts are **`*.quizgate.app` only**.

**Batch phases:** [`batch-phases.md`](batch-phases.md) · durable ledger [`BATCH_QUEUE.md`](BATCH_QUEUE.md) · Relay SoT [`../../../myproblem/docs/batch-phases.md`](../../../myproblem/docs/batch-phases.md). **Day stats and automatic analysis go through the Relay gateway** (same per-user batch contract as the music taste repo); Intake keeps admin / realtime / parent-MCP only. QuizGate’s **durable job index** is the per-app ledger (not the tip) and now holds failures/curation only. Phase 1: **Cursor** (two passes: drain propose → validate push).

| Host / SoT | Role |
|------|------|
| https://quizgate.app | Marketing / curricula browser (Vercel) — public asks only (no user stats) |
| https://admin.quizgate.app | Remote admin UI (UUID + email + 2FA) — see [REMOTE_ADMIN.md](REMOTE_ADMIN.md) |
| https://api.quizgate.app | Always-on Intake (admin OTP/sessions, realtime, **parent MCP** `/mcp`, profile GET). `POST …/sync` returns **410 moved** (set `QUIZGATE_LEGACY_SYNC=1` only for the old Bunny path) |
| Relay gateway `/api/mcp/quizgate-users` | **Only committer** of the tip: `batch_stats` (tablets), `admin_put_profile` (Intake/drain), `get_user` (reads). Config: [`data-plane/quizgate-users/mcp.yaml`](../data-plane/quizgate-users/mcp.yaml) |
| `git://pub1.relaygateway.net:9418/quizgate-users.git` | Relay **tip** (branch `users`): `users/<uuid>/profile.json`, `analysis.json`, `days/<day>.json`; git history = change log; no listing |
| Bunny inbox (legacy) | Read-only history for days uploaded before the gateway |
| `quizgate-batch-queue` | Durable **job ledger** (queued / leased / done_empty / done) — see [`BATCH_QUEUE.md`](BATCH_QUEUE.md) |

## Flow

1. App mints anon UUID (`AnonUserId`) — capability token, no PII.
2. Local stats stay on device ([TELEMETRY.md](TELEMETRY.md)).
3. Upload is off by default. Runtime **Share anonymous progress** (onboarding + Parents/Setup `remote_management`) or the compile flag enables async on-open day queueing — no scheduled jobs. The client backfills any local days not yet queued (closed days once; today ≤1× per local day) into `StatsUploadQueue`, which sends **one `batch_stats` call** to the gateway when the guards allow (≥1 h since the last accepted batch, persisted; `429 Retry-After` honored; 5 min backoff on other failures). The APK needs a build-time `StatsGatewayStamp` token (`QUIZGATE_STATS_WRITE_TOKEN` in `build_apk.sh`, never committed); no token = upload stays off. Optional parent email registers a hash for human admin.
4. The **gateway** validates (UUID v4 `X-Relay-User`, size/depth caps, ≤8 days/call, new-user creation cap) and writes **one commit** per user: `users/<uuid>/days/<YYYY-MM-DD>.json` (shallow merge per day, `sync_count`, retention 120 days) plus `users/<uuid>/analysis.json`. Aggregates only (`asked`/`right`/`wrong`/`skipped`, `*_lock` / `*_play`, `first_try`/`missed`, `by_*`, `schedule`, `latency`) — no raw event trails.
   - **Zero closed days:** the client synthesizes the last 2–3 closed barrier days even when `days.jsonl` has no rollup so idle/broken schedules stay visible.
   - **Unique per uuid + day:** re-sends merge into the same file and bump `sync_count`.
5. **Automatic analysis** (`quizgate_readiness` analyzer, same commit): window counters over the last 7 days, per-question accuracy, soft-gate level-up evaluation (`levelUpPolicy`, shared golden fixtures `data-plane/fixtures/level_up_golden.json` across JS / Java / Rust) and a **proposal** (`proposal.next_level`, `applied:false`). It **never** changes `curriculum_level`; a parent confirms in Parent Admin. Drain/curation jobs (host oneshot **or parent MCP** `curate_mine` — [MCP.md](MCP.md)) are for human/AI curation, not for stats storage. Tip `profile.json` updates only for intentional standing changes (`remote_register`, `admin_settings`) via `admin_put_profile`.
6. **No public user stats.** `site/curricula/stats` and its aggregator were removed; per-pack aggregates (if ever wanted) must be produced from tip data by an explicit, reviewed job.
7. App GETs `/v1/users/{uuid}/profile` for curriculum / frequency / performance preference. Pull cadence is **unlock / Setup / fresh quiz start** (60s min gap; skip if tip `updated_at_ms` unchanged); the response drops retired `readiness` and adds `analysis`. Curriculum-affecting keys defer while a Hard ask is held. Shared pack downloads stay ≤1×/day and uniqueness-checked by version/sha — see [`TELEMETRY.md`](TELEMETRY.md).
8. **Admin visibility:** tip git history (`GET /v1/admin/users/{uuid}/profile/history`) surfaces standing settings commits with automatic changelogs; uploaded days appear on the admin dashboard (**Uploaded statistics**) from `GET …/stats` (tip `days/` + `analysis`) — privacy disclosure links both.

Realtime photo / ASR / TTS hit `/v1/users/{uuid}/realtime/{kind}` — results return immediately; tip write only if a follow-up job is enqueued and batch accepts.

## Storage target: Relay gateway batch writes (supersedes the Bunny inbox)

QuizGate follows the same per-user batch contract as the music taste repo — see
[`relay-gateway/docs/USER_BATCH.md`](../../../relay/relay-gateway/docs/USER_BATCH.md).

| Piece | Where |
|-------|-------|
| Day stats | `users/<uuid>/days/<YYYY-MM-DD>.json` in the `quizgate-users` tip, written only by the Relay gateway (`batch_stats`, one commit per UUID per hour, retention 120 days) |
| Automatic analysis | `users/<uuid>/analysis.json` written in the same commit (window counters, per-question accuracy, level-up evaluation, **proposal only**) |
| Standing settings | `users/<uuid>/profile.json`, written through the gateway `admin_put_profile` tool (admin token, no limiter) |
| Client | `StatsUploadQueue` (tablet): queue, send on close/open, honor 429 `retry_after_secs`, back off 5 min on other errors |
| Reads | Gateway `get_user` (`profile`, `analysis`, `days`); Intake and the parent MCP read through it when `QUIZGATE_GATEWAY_URL` is set |
| Intake keeps | Admin OTP/email/2FA, sessions, realtime photo/ASR/TTS, parent MCP auth |

No user stats live in `curricula/` or `site/`. Legacy Bunny day batches are read-only history.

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
| [`data-plane/lib/tipGateway.mjs`](../data-plane/lib/tipGateway.mjs) | Gateway MCP client (`admin_put_profile`, `get_user`) |
| [`data-plane/lib/dayBatch.mjs`](../data-plane/lib/dayBatch.mjs) | Tip-first day readers; legacy Bunny/mirror upsert (deprecated) |
| [`UnlockQuiz/.../core/StatsUploadQueue.java`](../UnlockQuiz/src/net/clevertree/quizgate/core/StatsUploadQueue.java) | Client queue (1 h guard, 429, backoff) |
| [`data-plane/lib/bunnyInbox.mjs`](../data-plane/lib/bunnyInbox.mjs) | Bunny inbox GET (legacy history) |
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
# stats upload (gateway; write token is per-repo and not the music token)
curl -sS -X POST "$QUIZGATE_GATEWAY_URL" \
  -H 'content-type: application/json' -H "authorization: Bearer $QUIZGATE_STATS_WRITE_TOKEN" -H "x-relay-user: $UUID" -H 'x-relay-branch: users' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"batch_stats","arguments":{"days":[{"day":"2026-12-20","today":{"asked":10,"right":9,"wrong":1,"skipped":0,"first_try":9,"missed":1}}]}}}'
# a second call inside the hour returns HTTP 429 + Retry-After
curl -sS "https://api.quizgate.app/v1/users/$UUID/profile"
Upload remains **OFF** in the APK (`TELEMETRY_UPLOAD_ENABLED = false`) until privacy + Play Data safety are updated for production.

## Public feedback (no auth) + dev tasks

`/mcp` also serves an unauthenticated `submit_feedback` tool: ledger under `QUIZGATE_FEEDBACK_DIR` (`items/`, `tasks/`, `index.jsonl`), one throttled line to IRC `#quizgate-feedback` (loopback Ergo), triage/dev tools behind two separate bearer tokens. Code: `data-plane/lib/feedbackStore.mjs`, `feedbackMcp.mjs`, `ircFeedback.mjs`. Contract and prompts: [MCP.md](MCP.md#public-feedback-no-auth-irc-channel). Feedback is not user stats and never touches the tip.

## Inbound mail (batch)

Relay OpenSMTPD on pub1 accepts **`batch@quizgate.app`** (catch-all) into the shared fleet Maildir. Batch polls with the same helper as relay-ops Inbox:

```bash
cd data-plane
npm run inbox -- --quizgate --body --plan
# optional on drain:
QUIZGATE_BATCH_CHECK_INBOX=1 node batch/drain.mjs
```

Outbound 2FA stays on Gmail SMTP — see [EMAIL.md](EMAIL.md). Future: UUID-in-thread admin email → same decisions as admin UI / API (hook only today).
