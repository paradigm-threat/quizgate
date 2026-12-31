# quizgate-users

Relay SoT for anonymized QuizGate **standing profile, day stats and analysis**.
**UUID = access** — **no user listing**.

The **Relay gateway is the only committer** (MCP tools in [`mcp.yaml`](mcp.yaml);
contract: `relay-gateway/docs/USER_BATCH.md`). Tablets call `batch_stats` (one commit per
UUID per hour, 429 + `Retry-After`), Intake/drain call `admin_put_profile`, readers call
`get_user`. Durable queued/leased/done tracking for curation jobs lives in the per-app
ledger — see [`docs/BATCH_QUEUE.md`](../../docs/BATCH_QUEUE.md).

| Host | Role |
|------|------|
| Relay gateway `/api/mcp/quizgate-users` | Sole committer (tools in `mcp.yaml`; hooks `hooks/server/pre-commit.cs` / `pre-receive.cs` (same path allowlist)) |
| `https://api.quizgate.app` | Always-on Intake (admin, realtime, parent MCP, profile GET) — reads the tip, never writes stats |
| `git://pub1.relaygateway.net:9418/quizgate-users.git` | Relay publish (branch `users`) |
| `quizgate-batch-queue` | Job ledger (separate; not tip) |

## Layout

```
users/<uuid>/profile.json          standing settings (admin_put_profile)
users/<uuid>/analysis.json         latest readiness + level-up PROPOSAL (gateway analyzer)
users/<uuid>/days/<YYYY-MM-DD>.json  day stats (batch_stats; newest 120 kept)
media-upload.v1.json
```

Text JSON only; `<uuid>` is a lowercase v4 UUID. **Do not** commit event trails. Legacy Bunny
`quizgate/inbox/batch/{uuid}/{day}/day.json` objects are read-only history.
**Do not** use an empty tip commit to prove a batch ran — mark `done_empty` on the ledger.

## Publish

```bash
git push git://pub1.relaygateway.net:9418/quizgate-users.git users
```

On pub1, batch uses `QUIZGATE_PUBLISH_REMOTES=git://127.0.0.1:9418/quizgate-users.git`.  
`/var/quizgate/users` `origin` must be that URL — **never** `/opt/relay/data/quizgate-users.git`.  
Do **not** `chown` the Relay bare repo away from `relay:relay` (breaks index warm).

Service author for tip commits: `quizgate-batch` / `quizgate-batch@quizgate.app`.
