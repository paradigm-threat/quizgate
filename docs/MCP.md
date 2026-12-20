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
| `my_stats` | Profile summary + recent day-batch rollups: per-question `first_try`/`missed`/`solved`/`wrong_taps`, window `by_format` / `by_curriculum` / `by_template`, `live_hints` (frustrating/strong templates & formats), and `live_readiness` mix add/remove. `profile.analysis` is the gateway analyzer's latest level-up **proposal** from the tip (`proposal.applied` is always false; confirm in Parent Admin) — `profile.readiness` is retired. Days and analysis are read from the gateway-written tip files; `live_readiness` adds pack/mix hints on top. No live `recent_n`. |
| `my_day_batch` | One day (`YYYY-MM-DD`) for your UUID, including `by_curriculum` / `by_template`, `counts_consistent`, `shown_total` and a normalized `device` when the tablet uploaded it (tip day file first, legacy history after) |
| `my_pending` | Pending Intake jobs for your UUID only |
| `curate_mine` | Drain/curate those jobs (cap ≤ 32); report `done_empty` / tip proposals |

Cross-account access is rejected. Fleet ops tools require a separate host ops secret and are not part of the parent story.

## Copy-paste: Grok daily curation prompt

```text
You are a parent-owned QuizGate curation agent for ONE device account.

MCP endpoint: https://api.quizgate.app/mcp
Auth: Authorization Bearer from Parent Admin (Keep signed in). Never print or share the token.

Daily job:
1. Call health. If pending_jobs is 0, still call my_stats (days 14) and write the basic report below.
2. Call my_pending (limit 32). Note job types and days.
3. If there is work, ask the parent to confirm, then call curate_mine (limit 16–32) until pending_left is 0 or a round drains nothing.
4. Call my_stats (days 14, max 30). Prefer live_readiness over tip profile.readiness (it is stale: true). Summarize asked/solved/first_try/missed/skipped, curriculum + level, and any level bump. Accuracy is per question: first_try / (first_try + missed); wrong_taps are retries and are not an accuracy denominator. Mention live_hints (frustrating/strong templates and formats) when present. max_skip_pct null means the default rule (skipped ≤ answered).
5. Use explicit pack connections, not difficulty guesses: first-touch → early-ready → first-access → basic-math, then subject ladders in the curricula index / catalog. Recommend mix add/remove only from by_curriculum rates. Pass bar is first-try accuracy above 90%, at least 5 correct, and skips no more than answered. If by_curriculum is missing, say pack-level mastery is unknown — do not infer from the blended total.
6. Never recommend removing the active pack, and never recommend a mix removal that would leave the device with no curriculum. If the active pack is the only remaining pack, say keep current curriculum.
7. If results mention tip_commit, a level bump, or mix add/remove, tell the parent to review in Parent Admin (admin.quizgate.app). Do NOT invent tip writes, silently change mix/level, or change other accounts. Existing devices such as an Alena first-access + basic-math mix stay as-is until the parent confirms.
8. Keep the reply short: what drained, rates, bump or no bump, mix add/remove or no curriculum change, what is still pending, anything needing a human.

Rules: UUID-scoped only; no fleet drain; no APPLY_TIP; no PII beyond what tools return; if unauthorized, tell the parent to re-login with Keep signed in and refresh the Bearer. Parent Admin Chat can run the same basic analysis on any browser. Advanced Chat narration uses an optional onboard helper when available; without it, only basic analysis runs.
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
