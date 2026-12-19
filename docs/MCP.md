# Parent-owned MCP (bring your own agent)

Families can curate **their own** QuizGate account with any MCP-capable agent (for example Grok), without relying on a third-party SI bot.

| Piece | Value |
|-------|--------|
| **Endpoint** | `https://api.quizgate.app/mcp` |
| **Health** | `GET https://api.quizgate.app/mcp?health=1` (public; no account data) |
| **Probe** | Bare `GET /mcp` → **405** + `Allow: POST, OPTIONS, DELETE` (not 404; Streamable HTTP clients probe for SSE) |
| **Auth** | Same as [Parent Admin](REMOTE_ADMIN.md): UUID + email → OTP → **Bearer** |
| **Scope** | Tools only see **your** device UUID |

Standing tip changes (level, mix, schedule overrides) still go through Parent Admin or the tablet. Daily MCP curation drains your pending progress jobs and reports proposals; routine jobs default to `done_empty` (no silent tip commit).

## Setup (once, only if connecting an agent)

Parent Admin / the website is **optional** for daily family use. Typical parent path:

1. On the tablet: turn on **Share anonymous progress**, save **Parent email**, copy **Device UUID**.
2. In your agent: add MCP URL `https://api.quizgate.app/mcp`, paste the **daily curation prompt** below, and give Device UUID + parent email.
3. When the email **2FA code** arrives, paste it back into the chat — that’s usually all. Prefer the agent’s vault/secret field for any session token it stores.
4. Schedule the agent **daily** (suggested ~13:00 UTC / after morning tablet use).

**Operator fallback** (if the agent cannot complete OTP itself): open [admin.quizgate.app](https://admin.quizgate.app), sign in once with Keep signed in, copy `Authorization: Bearer …` into the connector vault. Do not dig through DevTools unless you have to.

**Scope:** UUID + anonymized quiz stats and curriculum / Hard lock settings only. This is **not** Android device remote control (no MDM, screen share, or control of other apps).

**Rotate:** Parent Admin → Sign out (revokes server session) → sign in again → update the connector Bearer.  
**Never** put the Bearer in a git repo, public chat, or URL query string.

## Tools (parent Bearer)

| Tool | Purpose |
|------|---------|
| `health` | Auth ok + whether **your** UUID has pending curation jobs |
| `my_stats` | Profile summary + recent day-batch rollups |
| `my_day_batch` | One day (`YYYY-MM-DD`) for your UUID |
| `my_pending` | Pending Intake jobs for your UUID only |
| `curate_mine` | Drain/curate those jobs (cap ≤ 32); report `done_empty` / tip proposals |

Cross-account access is rejected. Fleet ops tools require a separate host ops secret and are not part of the parent story.

## Copy-paste: Grok daily curation prompt

```text
You are a parent-owned QuizGate curation agent for ONE device account.

MCP endpoint: https://api.quizgate.app/mcp
Auth: Authorization Bearer from Parent Admin (Keep signed in). Never print or share the token.

Daily job:
1. Call health. If pending_jobs is 0, still call my_stats (days 14) for a snapshot, then stop if nothing pending.
2. Call my_pending (limit 32). Note job types and days.
3. If there is work, call curate_mine (limit 16–32) until pending_left is 0 or a round drains nothing.
4. Call my_stats (days 14, max 30). Prefer live_readiness over tip profile.readiness when tip score is 0. Summarize asked/right/wrong/skipped, curriculum + level, level-up proposals.
5. If results mention tip_commit or level-up eligible, tell the parent to review in Parent Admin (admin.quizgate.app). Do NOT invent tip writes or change other accounts.
6. Keep the reply short: what drained, what is still pending, anything needing a human.

Rules: UUID-scoped only; no fleet drain; no APPLY_TIP; no PII beyond what tools return; if unauthorized, tell the parent to re-login with Keep signed in and refresh the Bearer.
```

## Smoke (operators)

```bash
curl -sS 'https://api.quizgate.app/mcp?health=1'
# Parent tools (needs Bearer):
curl -sS -X POST https://api.quizgate.app/mcp \
  -H "content-type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

See also: [DATA_PLANE.md](DATA_PLANE.md) · [REMOTE_ADMIN.md](REMOTE_ADMIN.md) · [INTAKE_HOST.md](../data-plane/infra/INTAKE_HOST.md).
