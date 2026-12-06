# quizgate-users

Relay SoT for anonymized QuizGate **standing profile** only. **UUID = access** — **no user listing**.

This tip is **not** the batch job index and **not** the day-batch store. Day aggregates
upload to **Bunny inbox** (MyProblem gather pattern). Durable queued/leased/done
tracking lives in the per-app ledger — see [`docs/BATCH_QUEUE.md`](../../docs/BATCH_QUEUE.md).

| Host | Role |
|------|------|
| `https://api.quizgate.app` | Always-on Intake (Bunny upload + enqueue) |
| Bunny inbox | Uncurated day-batches (`media-upload.v1.json`) |
| Batch SI (Cursor Phase 1 / providers Phase 2) | Tip writer **only** when SI intentionally merges standing fields |
| `git://pub1.relaygateway.net:9418/quizgate-users.git` | Relay publish (branch `users`) |
| `quizgate-batch-queue` | Job ledger (separate; not tip) |

## Layout

```
users/<uuid>/profile.json
media-upload.v1.json
```

Text only. Tip holds curriculum / readiness / settings.  
**Do not** commit day rollups or quiz event trails — those are Bunny
`quizgate/inbox/batch/{uuid}/{day}/day.json` (optional local mirror under cache
`batches/` for public-stats). Legacy tip `days.jsonl` / `events.jsonl` may exist
historically; drains never write them.  
**Do not** use an empty tip commit to prove a batch ran — mark `done_empty` on the
ledger / drain result instead. Routine `progress_sync` / `intake_gather` default to
`done_empty` (set `QUIZGATE_BATCH_APPLY_TIP=1` only after intentional SI review).

## Publish

```bash
git push git://pub1.relaygateway.net:9418/quizgate-users.git users
```

On pub1, batch uses `QUIZGATE_PUBLISH_REMOTES=git://127.0.0.1:9418/quizgate-users.git`.  
`/var/quizgate/users` `origin` must be that URL — **never** `/opt/relay/data/quizgate-users.git`.  
Do **not** `chown` the Relay bare repo away from `relay:relay` (breaks index warm).

Service author for tip commits: `quizgate-batch` / `quizgate-batch@quizgate.app`.
