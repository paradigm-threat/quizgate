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

## Setup (once)

1. On the tablet: **Enable remote management**, save **Parent email**, copy **Device UUID**.
2. Open [admin.quizgate.app](https://admin.quizgate.app), sign in with UUID + email + email code.
3. Check **Keep me signed in on this secure computer** (persistent Bearer — best for a personal agent).
4. From the browser (DevTools → Application / Network, or your password manager if you stored it): copy the session **Bearer** token from a successful `/v1/admin/verify` or subsequent API call (`Authorization: Bearer …`).
5. In your agent connector, set:
   - MCP URL: `https://api.quizgate.app/mcp`
   - Header: `Authorization: Bearer <token>`
6. Paste the **daily curation prompt** below as the agent system / standing instructions.
7. Schedule the agent **daily** (suggested ~13:00 UTC / after morning tablet use).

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

## Curriculum question review

Relay Mesh exposes curation at `https://api.clevertree.chat/mcp`. The pilot covers First Touch, Early Ready, First Access, and Basic Math. QuizGate family sign-in and public feedback use their existing endpoints.

Pair with `mcp_auth_begin`, specifying `service_id: "curriculum-curator"` and `approval_method: "passkey"`. Open the approval link on Relay. An allowlisted Relay administrator with an enrolled authenticator can enter the current six-digit code on that page. A curator with a role-specific passkey can use the passkey option. The MCP client redeems the approved request with its private proof. Enter rotating codes only on Relay's page. Educators use the separate `curriculum-educator` service with a role-specific passkey. Their credential can read questions and record decisions.

| Tool | Use |
| --- | --- |
| `list_curriculum_questions` | Pass `pack`. Filter by `mode` and `review_status`. Use the returned `next_offset` and `revision` to page through a stable snapshot. |
| `get_curriculum_question` | Pass `pack` and `question_id`. Read the source question, available rendered configurations, effective educator review, and recent decisions. |
| `record_curriculum_decision` | Pass the pack, question, current revision, unique request ID, rationale, decision, and mode. Decisions are `approved`, `needs_revision`, `practice_only`, and `withdrawn`. Modes are `editorial`, `practice`, and `unlock`. Curator editorial records are proposals. Educator practice and unlock approval require current rendered configurations. |
| `edit_curriculum_question` | Pass the same target, revision, request ID, and rationale with a `changes` object. Change `spoken`, `symbolic`, `choices`, `correct`, or an existing `promptMedia` reference. New media assets and media-backed choice reordering go through maintainer review. |

After a stale revision response, reread the question and use a new request ID for a revised decision. After an unconfirmed write, retry the same request ID and exact arguments. The result identifies the Git commit. The commit records the Relay account and role, reviewed source revision, question fingerprint, pack version, decision, and rationale. Keep identifying learner information out of the rationale. An edit invalidates prior approvals of the question. A flagged pack or disputed decision requires approval by two distinct educator accounts.

### Stage before enabling the service

1. Confirm the exact QuizGate GitLab commit that matches the Android candidate. Create and protect `curation/mcp` from that revision. Grant branch write access to the Relay service identity only. Keep force pushes disabled and retain review commits when merging.
2. Provision a dedicated bare clone with the verified QuizGate GitLab project as `origin`. Configure the Relay service account to authenticate to GitLab and sign commits. Point `RELAY_CURRICULUM_GIT_DIR` to that clone and `RELAY_CURRICULUM_REGISTRY_PATH` to the reviewed Relay catalog's `catalog/quizgate-mcp-services.json`.
3. List allowed Relay accounts in the catalog. Leave the educator list empty until a named educator is approved. A Relay host operator issues the private enrollment link with `python -m clevertree_chat.mcp_passkeys <relay-account> --curriculum-service curriculum-curator` or `curriculum-educator`. The passkey is usable only for the enrolled role.
4. On staging, use a synthetic question to list, read, record a decision, and edit. Verify a signed GitLab commit for each write, a stable retry receipt, and denial for anonymous, cross-role, or out-of-pack requests. Test an expired or reused rotating code and confirm that the educator role still requires its own passkey. Keep the production service disabled until this check passes.
5. After real edits, maintainers regenerate the derived pack, index, and preview artifacts with the existing curriculum tools. Run the curriculum checks and review the changes through GitLab. Use a merge that preserves the original review commits. Follow the existing release approval process to publish packs.

The endpoint leaves family accounts, learner stats, and deployed curriculum assets outside the writer's scope.
