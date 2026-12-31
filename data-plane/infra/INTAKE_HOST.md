# QuizGate Intake host

Always-on process for **`https://api.quizgate.app`**.

## Live (pub1)

| Piece | Location |
|-------|----------|
| Code | `/opt/quizgate/data-plane` |
| Tip worktree | `/var/quizgate/users` (branch `users`) |
| Queue / cache | `/var/quizgate/queue`, `/var/quizgate/cache` |
| systemd | `quizgate-intake.service` (listen `:8791`) |
| Batch oneshot | `systemctl start quizgate-batch` |
| Caddy site | `/etc/caddy/Caddyfile.quizgate` → `127.0.0.1:8791` |
| TLS ask extra | `/etc/caddy/on-demand-extra.txt` (`api.quizgate.app`) |

Stats writes go to the Relay gateway (`/api/mcp/quizgate-users`, header `X-Relay-Branch: users`), not Intake. Env in `/etc/quizgate/smtp.env` (never commit values): `QUIZGATE_GATEWAY_URL`, `QUIZGATE_GATEWAY_ADMIN_TOKEN` (= gateway `RELAY_QUIZGATE_ADMIN_TOKEN`), `QUIZGATE_TIP_REMOTE=git://127.0.0.1:9418/quizgate-users.git` (read-replica refresh). The tablet uses the separate `RELAY_QUIZGATE_WRITE_TOKEN` (build stamp `QUIZGATE_STATS_WRITE_TOKEN`).

Intake imports `../../site/admin/*.js` (ESM). Host Node is 18, so ship `site/admin/basicCuration.js`, `site/admin/levelUpPolicy.js`, and `site/admin/chatLogic.js` to `/opt/quizgate/site/admin/` and keep `/opt/quizgate/site/package.json` = `{"type":"module"}` (host-only file; do **not** add `site/package.json` to the repo — Vercel would treat it as a Node project). Copy the same release’s `site/curricula/index.json` to `/opt/quizgate/site/curricula/index.json` so MCP can follow the published subject ladders. Also copy `site/curricula/packs/*-asks.json` (and packs as needed) to `/opt/quizgate/site/curricula/packs/` so parent MCP `my_recent_questions` can join catalog prompt text.

Deploy code: `rsync -a --no-owner --no-group --delete --exclude node_modules --exclude quizgate-users --exclude .data --exclude queue data-plane/ root@pub1.relaygateway.net:/opt/quizgate/data-plane/` then `systemctl restart quizgate-intake`.

Verify:

```bash
curl -sS https://api.quizgate.app/health
# {"ok":true,"service":"quizgate-intake",...,"tip_writer":"quizgate-batch"}
curl -sS 'https://api.quizgate.app/mcp?health=1'
# {"ok":true,"mcpEnabled":true,"toolCount":6,...}
```

### Public feedback (IRC + ledger)

- Unit drop-in `/etc/systemd/system/quizgate-intake.service.d/feedback.conf` loads `EnvironmentFile=/etc/quizgate/feedback.env` (mode 600, never commit): `QUIZGATE_FEEDBACK_DIR=/var/quizgate/feedback`, `QUIZGATE_FEEDBACK_TRIAGE_TOKEN`, `QUIZGATE_FEEDBACK_DEV_TOKEN`, `QUIZGATE_FEEDBACK_PEPPER` (pseudonym/IP hashing), `QUIZGATE_IRC_HOST=127.0.0.1`, `QUIZGATE_IRC_PORT=6667`, `QUIZGATE_IRC_NICK=quizgate-fb`, `QUIZGATE_IRC_CHANNEL=#quizgate-feedback`, `QUIZGATE_IRC_PASSWORD=quizgate-fb:<password>` (Ergo `PASS account:password`). Local copies live in `~/.config/quizgate-deploy/tokens.env`.
- Ergo (`flashback-ergo`, `/opt/relay/chat/ergo/ircd.yaml`): the bot is the NickServ account `quizgate-fb` and the founder of the ChanServ-registered `#quizgate-feedback` (modes `+ntm`: public read, only the relay speaks). The bot re-applies `+ntm` and the topic when it holds ops. One-time setup is a loopback IRC session: `NS REGISTER`, join, `CS REGISTER #quizgate-feedback`.
- Rotate tokens: edit `feedback.env`, `systemctl restart quizgate-intake`, update the Grokbot/Cursor connector vaults.
- Smoke: anonymous `tools/list` must return only `submit_feedback`; a wrong Bearer must return 401.

### Parent MCP + ops lock

- Parent MCP: `POST /mcp` with Parent Admin Bearer — see [`docs/MCP.md`](../../docs/MCP.md).
- Volunteer MCP: set `QUIZGATE_VOLUNTEER_TOKEN` (never commit). `QUIZGATE_POLICY_DIR` defaults to local `.data/policy` and must stay off the tip and CDN. Without the volunteer token, volunteer tools stay hidden. Fleet drain skips UUIDs whose private policy turned community curation off or sharing off.
- Fleet `GET /v1/queue/pending` is **fail-closed**: set `QUIZGATE_OPS_SECRET` (or `QUIZGATE_MCP_OPS_TOKEN`) in `/etc/quizgate/smtp.env` (or a sibling env file loaded by the unit). Without it, the route returns 401.
- Never commit ops secrets or parent Bearers.

## Process (local)

```bash
cd data-plane
export PORT=8791
export QUIZGATE_USERS_ROOT=./quizgate-users
export QUIZGATE_QUEUE_DIR=./queue
export QUIZGATE_CACHE_DIR=./.data/cache
node intake/server.mjs
```

Reverse-proxy TLS → `127.0.0.1:8791` with Host `api.quizgate.app`.

## Batch wake

Parents can drain **their** pending jobs via MCP `curate_mine` ([`docs/MCP.md`](../../docs/MCP.md)).

When fleet pending depth/age warrants (ops):

```bash
node batch/drain.mjs
# pub1: sudo systemctl start quizgate-batch
# or MCP drain_all with ops Bearer / x-ops-secret
```

Publish tip after drain (optional):

```bash
export QUIZGATE_PUBLISH_REMOTES=git://pub1.relaygateway.net:9418/quizgate-users.git
# pub1 unit uses git://127.0.0.1:9418/quizgate-users.git
```

**Ownership (critical):** Relay bare repos under `/opt/relay/data/*.git` must stay **`relay:relay`**. Gateway / git-daemon / git-proxy run as `relay`. Never `chown` those trees to `root` or another user, and never point `/var/quizgate/users` `origin` at the filesystem path of the bare repo — use `git://127.0.0.1:9418/quizgate-users.git` only. A filesystem push or wrong `chown` breaks SearchStore warm with “dubious ownership” (HTTP 409). Fix with `relay-ops fix-repo-ownership` (or `scripts/relay-assert-data-ownership.sh --fix` on the node). Do **not** add `git config safe.directory` as a workaround.

## Env

| Var | Purpose |
|-----|---------|
| `PORT` | Listen port (default 8791) |
| `QUIZGATE_USERS_ROOT` | Checkout of tip repo |
| `QUIZGATE_QUEUE_DIR` | Ephemeral job PVC |
| `QUIZGATE_CACHE_DIR` | Request + media cache |
| `QUIZGATE_BATCH_DIR` | Optional **local mirror** root (default `$QUIZGATE_CACHE_DIR/batches`) |
| `BUNNY_STORAGE_API_KEY` | Bunny Storage API key (required in prod with `QUIZGATE_REQUIRE_BUNNY=1`) |
| `BUNNY_STORAGE_ZONE` / `BUNNY_CDN_BASE` / `QUIZGATE_BUNNY_PATH_PREFIX` | Day-batch inbox (see `quizgate-users/media-upload.v1.json`) |
| `QUIZGATE_REQUIRE_BUNNY` | `1` → fail sync if Bunny unavailable |
| `QUIZGATE_BATCH_APPLY_TIP` | `1` → drain may tip-commit standing proposals (SI only) |
| `QUIZGATE_OPS_SECRET` | Protect `/v1/queue/pending` |
| `QUIZGATE_PUBLISH_REMOTES` | Comma-separated git:// remotes for batch (only after tip_commit) |

Day aggregates: Intake **PUT**s Bunny `quizgate/inbox/batch/{uuid}/{day}/day.json` on each `POST …/sync` (MyProblem gather). Optional local mirror under `{QUIZGATE_BATCH_DIR}` for public-stats — **not** tip git. Tip stays profile-only; routine drain does **not** tip-commit.

- One object per **uuid + day**; re-sync overwrites (last write wins) and bumps `sync_count`.
- `day` comes from the optional body field `day` (`YYYY-MM-DD`, for backfill / client local day); default is the UTC receive day. Bad keys → `400 invalid_day`.
- `today` keeps `asked`/`right`/`wrong`/`skipped` plus `*_lock` / `*_play` splits when sent.

Deploy code changes:

```bash
rsync -az data-plane/intake data-plane/lib data-plane/batch root@pub1.relaygateway.net:/opt/quizgate/data-plane/
ssh root@pub1.relaygateway.net 'systemctl restart quizgate-intake && systemctl start quizgate-batch && curl -sS localhost:8791/health'
```

## Sole tip writer

**`quizgate-batch`** only. Intake never runs `git commit` on `users/`.

## Peer mesh (ops)

`quizgate-users` is authorized via **relay-master** `catalog/repos/quizgate-users.json` (`e69a36b`, 2026-11-17) → `/api/config` `authorized_repos` / `catalog_repos`. Keep `domains: []` — do **not** put `api.quizgate.app` in `domains[]` (would park HTTP to gateway `:8080` instead of Intake Caddy → `:8791`).

## Public curriculum review and Help chat

- Install the Intake changes and the reviewed website's published `curricula/packs` data.
  Set `QUIZGATE_REVIEW_CATALOG_DIR` to the installed directory containing the versioned
  `*-asks.json` files. Keep archived versions available.
- Set `QUIZGATE_REVIEW_DIR` to a durable private directory owned by the Intake service
  account (mode 0700). Create a `requests` subdirectory with the same owner and mode.
  Back up both directories with access limited to the service owner.
- Provision a dedicated high-entropy `QUIZGATE_REVIEW_OWNER_TOKEN` through the existing
  service secret configuration. Give it only to the site owner and keep it separate
  from Parent Admin and Intake ops credentials.
- Install `data-plane/scripts/reviewer-mail.py` and route the exact SMTP envelope
  recipient `reviews@quizgate.app` to it before the existing catch-all. For OpenSMTPD,
  adapt the service account and directories below to the actual host, then validate
  the config with `smtpd -n` before a reload.

  ```text
  action "quizgate-review-requests" mda "/usr/bin/python3 /opt/quizgate/data-plane/scripts/reviewer-mail.py %{rcpt} /var/lib/quizgate/review/requests" user "quizgate"
  match from any rcpt-to reviews@quizgate.app action "quizgate-review-requests"
  ```

  Confirm a synthetic message reaches the private owner queue and the existing
  catch-all still works. Set `QUIZGATE_REVIEW_MAIL_READY=1` only after that test.
  Verify an applicant's email privately before issuing a reviewer credential.
  Send the one-time displayed credential through the owner-approved channel.
- Provision `#quizgate-help` as a moderated Relay IRC room (`+m`) with a registered
  bridge bot as channel operator. Keep public reading available. Configure
  `QUIZGATE_HELP_IRC_HOST`, `QUIZGATE_HELP_IRC_PORT`, `QUIZGATE_HELP_IRC_NICK`,
  `QUIZGATE_HELP_IRC_PASSWORD`, and `QUIZGATE_HELP_IRC_TLS=1` for the bridge.
  Set `QUIZGATE_HELP_ENABLED=1` after checking the room modes and bot membership.
  Verify unvoiced IRC users cannot post and approved web adults can. The website
  retains up to 100 recent lines in Intake memory. Service restarts reset that view
  and guest posting sessions. Report links use the existing public feedback form.
- Verify anonymous browsing, owner-only grants, reviewer record creation and
  revocation, and essential Parent Admin flows before publishing the website.
  Curriculum content changes still go through GitLab review and merge. A public
  sign-off is tied to an exact version and does not change app release eligibility.

## Learner accounts and transfer

Enable in staging first. The existing deployment can continue with the feature unset. The feature needs Node 22.13 or newer for built-in SQLite, a durable service-owned directory mode 0700, and the following values loaded by both Intake and the batch unit:

- `QUIZGATE_FAMILY_DB=/var/quizgate/private/family.sqlite`
- `QUIZGATE_FAMILY_SECRET` with at least 32 characters from the secret store. Keep it stable across restarts and back up the secret with the database. Changing it without migration breaks account lookup. Keep the existing per-UUID email pepper stable too.
- The existing authenticated mail sender must accept both sign-in and transfer confirmation messages.

Deploy the website and Intake from the same revision. Back up SQLite using its backup API (including live WAL state) with restricted access. Keep a single authoritative database on a local filesystem, shared by the Intake and batch processes on that host. Do not enable independent writers with separate database copies.

Pairing, confirmation and managed uploads run through Intake. The family store becomes the source for managed progress. At retirement, QuizGate freezes the existing Relay and legacy day rows in the private store. Older APKs can still call the separate Relay gateway directly, but those writes no longer change QuizGate’s retired history. Blocking them at Relay also requires a gateway-side retirement check or retiring the legacy shared write credential after its users migrate.

Use synthetic accounts to confirm boundary checks before enabling the feature with real families. Test one account with two learners and two active installations under one learner, concurrent replacement, rejection of expired codes and retired uploads, archive visibility on the original UUID, and an AAB installation through Play. Keep the original installation and its backup until a transfer is visible under the new UUID. For a mistaken link, preserve the database and audit record for review. There is no self-service reassignment across learners in this release. A learner’s history spans the private store and may include legacy Relay copies. Any deletion request requires verified authorization and removal from the applicable stores.

### Retired installation writes through Relay

Install `quizgate-retirement.service` after the family database exists. The service
uses a read-only database handle and a local socket accessible to the Relay
service group. Relay never reads the family database. Configure
`RELAY_QUIZGATE_RETIREMENT_SOCKET=/run/quizgate-retirement/policy.sock` only on a
gateway that serves the legacy writer and can reach that socket.

The gateway checks only `quizgate-users/batch_stats`. Unknown UUIDs and active
legacy installations remain eligible under the existing gateway authentication
and rate limits. Retired installations and installations enrolled for scoped
Intake sync cannot use the legacy writer. A missing or invalid response retries
in 60 seconds. The parent profile writer and reads keep their existing policy.
At transfer, Intake snapshots legacy history so a gateway commit already in
flight cannot change the archived history.


### Parent approvals and key recovery

Deploy the static website and compatible Intake together. The production Intake uses Node 24 and needs `ssh-keygen` with SSH signature verification support. Vercel builds the local key generator from `site/key-build` and serves the static `site/dist` output. Browser-generated private keys never reach Intake.

Set a unique secret `QUIZGATE_TRANSFER_STAFF_TOKEN` of at least 32 characters only when provisioning authorized staff access. The token exposes the two assistance tools, and each call needs an expiring parent-issued reference. The parent approves the signed-in tablet change from the email sent to their verified address. Keep the family database and existing `QUIZGATE_FAMILY_SECRET` private. Changing that secret invalidates sealed recovery contacts and pending approval links.
