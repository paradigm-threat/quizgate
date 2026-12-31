# QuizGate parent progress sharing (curriculum / lock)

**Not Android device remote control.** Parent Admin and MCP use a Device UUID plus anonymized quiz stats to review learning and adjust **curriculum and Hard lock settings only**. There is no MDM, screen share, remote desktop, or control of other apps, files or the OS.

Public hosts: **`*.quizgate.app` only**.

| Host | Role |
|------|------|
| https://admin.quizgate.app | Parent dashboard (UUID + email + 2FA) — anonymized charts, optional curriculum/lock overrides |
| https://api.quizgate.app | Intake: register, OTP, stats, settings patch, **parent MCP** (`/mcp`) |
| App Setup | **Share anonymous progress** + optional parent email (tablet label) |

**Bring your own agent:** after Parent Admin sign-in, create a revocable agent token on Agent and store it only in the connector settings. Point the connector at `https://api.quizgate.app/mcp`. Instructions + copy-paste prompt: [`MCP.md`](MCP.md). Agent also holds the private per-UUID curation preference. Community volunteers need sharing, a separate confirmation, and the community switch. Turning community curation off means the parent curates in Parent Admin or with their own agent.

## Parent UX (admin)

Live UI follows Parent Admin UX Kit v1.5: navy gate mark (`site/assets/marketing/mark.svg`), Noto Serif Display + Lato, forest/sage tokens. Primary pages: Status, Progress, Decisions, Manual curation. More: Settings, Profile, Tablet care, Agent, Privacy, Account. Signed-in pages share a Chat rail on desktop and a dock/sheet on narrow widths; login and OTP stay chat-free. Agent starts with **Who curates this tablet?**: a community-review confirmation, a community switch (on by default after that confirmation), optional plain-text standing instructions, and Grok Bot / ChatGPT setup notes.

1. **Gate:** tablet-first steps, then UUID + parent email + OTP; Keep me signed in is on the verify step only; Resend (cooldown) and Change UUID/email; generic failures only; no directory / search.
2. **Status:** last sync + status pills (`recent` / `stale` at **36h** without day-batch or profile update); KPI strip (today asked, 7-day accuracy excluding skips, level, window asked last 7 days); **Needs you** from the same pending + proposal snapshot as Chat (`Nothing waiting` / `N jobs pending` / `1 proposal` / `1 proposal · N jobs` / `Pending unknown` / `1 proposal · pending unknown`). Failed pending checks stay unknown and hide the stale job list. **Do today’s review** and Chat **Run basic curation** recheck pending, confirm a 1–32 batch when jobs exist, then show a scripted rates / level-bump / mix add-remove report. If nothing is pending, drain is skipped and the report still runs. **Advanced curation** uses the optional onboard helper to narrate the same facts; if the helper is missing or still downloadable, Chat says only basic analysis can run. Progress holds the Chart.js stack (right → wrong → skipped) with missing≠zero gaps; **Uploaded statistics**; Profile holds tip history. Manual curation calls existing `POST /mcp` with the Parent Admin Bearer (`health`, `my_pending`, `curate_mine`, `my_day_batch`, `my_stats`), confirms the cap when jobs are pending, and writes the same basic report. Mix add/remove uses repo pack connections and `by_curriculum` rates with a >90% answered bar; missing pack rates stay unknown. Decisions still require a parent settings override. Chat answers known facts on the page; optional on-device helper is never loaded on open or pending check. Chat history is browser-local, account-scoped, and cleared on sign-out. Override **Review changes** → Queued / Applied (profile match) / Not applied. Raw JSON is redacted (no email hash / tokens).
3. **Device identity:** day-batches may include coarse `device.model` (e.g. `Samsung SM-X210`). Admin matches care playbooks. Nickname + family are browser-local only.
4. Pre/post screenshots: [`site/admin/reference/`](../site/admin/reference/). Tablet Setup redesign waits for the next design kit.


## Model

1. Device UUID is a capability token (`AnonUserId`).
2. **Share anonymous progress** (prefs still call this remote management internally) turns on anonymized progress upload + profile pull for curriculum / lock settings.
3. Optional **parent email** → server stores `sha256(pepper:email:uuid)` only — never plaintext email on the tip.
4. When batch commits a new `email_hash` to the tip, it emails the parent (welcome): UUID + https://admin.quizgate.app. Plaintext address is queue-ephemeral (`notify_email`) for that send only.
5. Human login: must know UUID **and** email matching the hash → 6-digit code via `clevertreellc@gmail.com` SMTP → session token (default **12h**). Optional **Keep me signed in on this secure computer** (verify checkbox or dashboard **Keep signed in**) issues a **persistent** session with no wall-clock expiry; Sign out deletes the server session file. On a trusted computer the browser also stores an **encrypted vault** (Web Crypto AES-GCM + IndexedDB) with the permanent token, device UUID, and parent email, plus optional **platform passkey** unlock (Face ID / Windows Hello). Identity autofill survives Sign out; the token vault does not. Use only on a private trusted device.
6. **No user directory / search.** Wrong UUID → generic failure.
7. Stats are read-only in admin. Writable settings (queued `admin_settings` → `quizgate-batch`) are **overrides only**: leave blank in the admin UI to keep the tip/device on **repo defaults**. Keys: curriculum, interval/jitter, performance preference, `time_earn_cap_minutes` (default 120), `stats_day_barrier_hour` (default **5**), `curriculum_level` (default **0**), `mix_curriculum_ids` (CSV extra packs in the ask pool), `mix_ask_pct` (1–99, default **50**; Alena ~**15**), `pack_levels` (object of per-mix-pack levels, default 0), `auto_level_up` (default **true**), level-up soft gates `level_up_min_accuracy_pct` (**75**), `level_up_min_correct` (**5**), skips default **`skipped ≤ right+wrong`** (optional `level_up_max_skip_pct`), idle MC hints `hint_mode` / `hint_delay_ms` (default **3000**) / `hint_pulse_ms` / `hint_period_ms` / `hint_strong_after_ms` / `hint_blocks_after_ms` / `hint_blocks_enabled`, and **`wrongChoiceLockMs`** (anti-mash lock; product default **1600** ms; clamp 200–10000). When day stats show mash (`wrong_taps` well above `missed` on choice/grid, e.g. ~1.8 taps per missed ask), review those knobs together; a later separate raise of **`wrongChoiceLockMs`** in Parent Admin is possible after observing more days — not the same day as a default change. Tip override, not a silent device rewrite. Blank / omitted keeps the pack default. See [`CURRICULUM.md`](CURRICULUM.md) · [`PEDAGOGY.md`](PEDAGOGY.md) · [`TIME_EARN.md`](TIME_EARN.md) · [`TELEMETRY.md`](TELEMETRY.md).
8. App pulls `profile.json` when remote upload is enabled — **Hard unlock**, **Setup/Parents**, and **fresh quiz start** (60s min gap; skip unchanged `updated_at_ms`). Curriculum / level / mix keys defer while an ask is held so admin changes do not swap the active question. Only present settings keys are applied. Shared pack downloads remain ≤1×/day (version/sha uniqueness). Details: [`TELEMETRY.md`](TELEMETRY.md).
9. Day-batch sync may include `device: { model }` (coarse manufacturer + model only) for care tips.

## SMTP (2FA + welcome)

See [`EMAIL.md`](EMAIL.md). One secret: Gmail **App Password** for `clevertreellc@gmail.com` in:

- Local: `~/.config/quizgate/smtp.env`
- pub1: `/etc/quizgate/smtp.env` + `EnvironmentFile=` on `quizgate-intake`

## API sketch

| Method | Path | Notes |
|--------|------|-------|
| POST | `/v1/users/{uuid}/remote` | `{ ai_enabled, email? }` → queue `remote_register` |
| POST | `/v1/admin/otp` | `{ uuid, email }` → send 2FA |
| POST | `/v1/admin/verify` | `{ otp_id, code, remember? }` → Bearer token (`persistent` when `remember`) |
| POST | `/v1/admin/session/persist` | Bearer → upgrade current session to no-expiry |
| POST | `/v1/admin/session/logout` | Bearer → delete session file |
| GET | `/v1/admin/users/{uuid}/stats` | Bearer required — profile summary + day-batches (uploaded progress) |
| GET | `/v1/admin/users/{uuid}/profile/history` | Bearer — tip git history for `users/{uuid}/profile.json` (settings diffs; no email hash) |
| PATCH | `/v1/admin/users/{uuid}/profile` | Bearer → `admin_settings` job (tip commit includes automatic changelog). |
| GET/PATCH | `/v1/admin/users/{uuid}/curation-policy` | Bearer. Private immediate save. Not written to the tip or device profile. |
| GET/POST/DELETE | `/v1/admin/users/{uuid}/agent-token` | Full Parent Admin session. Issues, shows status, or revokes a device-scoped agent token. |
| GET | `/mcp?health=1` | Public MCP health (`mcpEnabled`, `toolCount`) |
| POST | `/mcp` | MCP JSON-RPC (`tools/list`, `tools/call`, …) — Bearer scoped to your UUID; see [`MCP.md`](MCP.md) |

## Learners and device replacement

Parent Admin → Account groups installations into private, numbered learner profiles. Set up history while signed in to a verified existing device. After that, the parent email alone can start an account sign-in. The email code is still required. Existing UUID plus email sign-in also works.

On a new tablet, open **Parents → Remote → Get a device pairing code**. Use **Continue to Parent Admin** or enter the code in a browser on another device. On the Parent Admin home page, choose **New tablet? Move quiz history** to replace an installation, or **Add another tablet** to keep both active. The device ID from the original QuizGate email is a fallback for a legacy device owned by the same verified parent.

Open the approval email and review the move on QuizGate. Only tapping **Approve move** completes the replacement. Return to the new tablet and tap **Check pairing and share progress**. The transfer preserves uploaded history. Android Accessibility, alarms, and local lock settings are set up on the new tablet.

Each learner may have several active installations. Replacing one retires only that chain’s current installation. Its stored results remain visible. Daily learner results combine distinct installations on the same date, and Parent Admin can filter by installation. Local results that were never uploaded are outside this transfer. Parent and agent sessions scoped to one device stay scoped to that device.

Before moving a family device, test a clean Internal Testing installation against a staging Intake with synthetic histories. Verify email-only parent sign-in, a second active installation, replacement while the second installation remains active, duplicate confirmation, and the registration email. See [Intake rollout](../data-plane/infra/INTAKE_HOST.md#learner-accounts-and-transfer).


### Recovery and signing keys

In **Account → Account recovery**, sign in with your parent email code before making changes. Add a backup email and open the verification link at that address. **Can't access your parent email?** starts account recovery with a verified backup.

You can also create an encrypted OpenSSH Ed25519 key. The browser generates it locally and offers separate downloads for the private key and the public key. Register only the public key. To recover with that key, download the challenge, sign it using the QuizGate recovery namespace, and open the link sent to the email address you can access. Recovery restores account access. A tablet move always has its own approval.

The same key works with Git SSH signing. Relay verifies public keys using its existing repository policy. Registering a key in QuizGate does not grant repository, fleet, or SSH login access. Keep the private key and passphrase in your own storage.
