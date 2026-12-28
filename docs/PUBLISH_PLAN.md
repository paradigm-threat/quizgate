# QuizGate publish plan

**Date:** 2026-12-19  
**Status:** planning — Android first; not submitted to Google Play yet.  
**Publisher (near term):** Clevertree LLC. Nonprofit formation is independent and does **not** block store listing. See [`501C3_PLAN.md`](501C3_PLAN.md) and [`nonprofit/HUMAN_NEXT_STEPS.md`](nonprofit/HUMAN_NEXT_STEPS.md).

This is the sequencing document. Console click-paths stay in [`PLAY_STORE.md`](PLAY_STORE.md). Competitor / Apple notes stay in [`STORE_PUBLISH.md`](STORE_PUBLISH.md). Listing paste fields: [`store/play/LISTING_COPY.txt`](../store/play/LISTING_COPY.txt).

Parent Admin v1.1 is live at https://admin.quizgate.app. Listing copy should describe optional sharing and Parent Admin honestly (not MDM). First Play test still does not wait on extra admin features.

---

## Focus first

Do these before any Play upload. Everything else can follow.

1. **Play technical gates**
   - The current Android candidate targets API 36 and is non-debuggable. Recheck the signed artifact and test Hard lock, overlay, exact alarms, and Accessibility on a real tablet.
   - Build locally with [`scripts/build_play_bundle.sh`](../scripts/build_play_bundle.sh), using the existing upload key kept outside Git. Play App Signing and the internal-track upload are separate Console steps.
2. **Policy honesty**
   - Live privacy page already describes optional **Share anonymous progress**. Listing copy / Data safety draft still say stats stay local and sync is off. Align Console forms with the APK: sharing is **off by default**, parent-opt-in, UUID-scoped, not MDM.
   - Add an **in-app privacy policy link** (Setup / Remote & privacy). Reviewers and Families policy expect it.
3. **Device QA on the real Hard-lock path**
   - Galaxy Tab A9+ (SM-X210) plus one non-Samsung phone if possible.
   - Onboarding → grants one at a time → Arm → scheduled lock → unlock → no stacked second lock → screen-off pending → wake quiz.
   - Never Force stop (clears Accessibility on some Samsung One UI versions).

4. **Age-18 topic catalog (broader release gate)**
   - A broader release waits until the preliminary ages 1–18 ladder is in the repo: [`curricula/catalog.json`](../curricula/catalog.json) plus packs that cover every listed obvious school topic with at least one short ask.
   - Packs stay recall checks for public-school competitiveness and standardized-test readiness. They are **testing · preliminary AI-generated templates**, not a finished curriculum.
   - Required before upload: catalog complete for the wide subject set, every listed topic has an ask, packs validate, AI-template labels live, pack media sync works, public browse updated, docs state the school/test-readiness goal without claiming a finished curriculum.
   - Keep keystore / AAB / targetSdk work listed, but apply the adult-only Internal Testing gates below for the initial pilot.

Sideload from GitHub Actions can continue during this work. That is how we QA today.

---

## What not to wait for

| Item | Why it can wait |
|------|-----------------|
| Parent Admin UI/UX redesign | Current admin works; redesign is a later release. Do not invent new admin features in the first store listing. |
| MCP / BYO agent polish | Optional. Core lock works with sharing off and no agent. |
| Apple / iOS | No production iOS QuizGate. Android is the market gap vs Pickles. |
| Form 1023 / nonprofit filing | Explicitly deferred. Public copy stays “not a recognized 501(c)(3) yet.” |
| Open testing / public production launch | After internal + closed test, Accessibility review, and a clean policy pack. |

---

## Recommended Play path (not “early access” first)

Play does not need a special early-access product. Use the standard tracks:

| Track | Who | Goal | Exit |
|-------|-----|------|------|
| **0. Sideload QA** | Us + known testers | Catch lock/OEM bugs with GitHub APK | Release-candidate APK/AAB passes device checklist |
| **1. Internal testing** | Our Google accounts (up to 100) | Prove Play install, update, and signing | Install from Play; versionCode bump works |
| **2. Closed testing** | Invited parents / teachers | Real family use; collect feedback | If the Play account is a **personal** account created after 2023-11-13: **≥12 testers opted in for 14 continuous days** before production. Org accounts still benefit from a closed test even when the 12/14 rule does not apply. |
| **3. Production (or staged rollout)** | Public | Discoverable listing | Policy green; staged 20% → 100% if we want a quiet first week |

**Open testing** is optional after closed test, if we want a larger public beta without full production. Skip it if closed testers already cover Samsung + one other OEM and review notes are stable.

**Prefer an organization Play account** (Clevertree LLC + D-U-N-S) so the listing belongs to the brand and a new personal-account 12/14 gate is less likely. Confirm current Console rules at signup.

Do **not** market the first Play build as a finished Parent Admin / SI product. Lead with: free Hard quiz lock, parent-configured, no ads, no IAP.

---

## Pre-publish checklist

### A. Account and legal (human)

- [ ] Play Console developer account exists; identity + payments profile complete ($25).
- [ ] Prefer **organization** account under Clevertree LLC.
- [ ] Monitored contact inbox (listing draft: `support@clevertree.net`) actually receives mail.
- [ ] Privacy policy live: https://quizgate.app/privacy
- [ ] Support page live: https://quizgate.app/support
- [ ] Public copy does **not** claim current 501(c)(3) status.

### B. Binary / build

- [ ] `targetSdk` / `compileSdk` **36**; `minSdk` 26 can stay.
- [ ] Release build is **not** `debuggable`.
- [ ] `versionCode` / `versionName` scheme agreed (manifest is still `1` / `1.0`).
- [ ] Release keystore created, backed up offline, **never committed**.
- [ ] Play App Signing enrolled; first AAB uploaded to **internal** track.
- [ ] Package name remains `net.clevertree.quizgate` forever.
- [ ] `./scripts/run_regression.sh` green on the release candidate.
- [ ] GitHub Actions sideload APK still builds (QA artifact). Play AAB is a separate human/CI job.

### C. Product behavior (device)

Use `SERIAL=<id> ./scripts/e2e_phone.sh` where it applies. Agents must **not** `am force-stop` QuizGate.

- [ ] Fresh install / `pm clear` onboarding: photos, schedule, performance, grants one at a time.
- [ ] Verify required grants such as notifications and **Accessibility**. With Alarms & reminders off, Android can delay scheduled starts.
- [ ] Scheduled Hard quiz stays until answered; Home/Back do not dismiss.
- [ ] One correct answer unlocks; **no** immediate second Hard lock (120s grace).
- [ ] Screen off cancels alarms; wake opens Hard quiz when pending.
- [ ] Widget / Setup practice stays unlocked.
- [ ] Ask hold survives rotation; wrong-answer anti-mash on MC/TF.
- [ ] Share anonymous progress **off by default**; local-only path works with airplane / no email.
- [ ] Share on: UUID + optional parent email; day-batch sync only while quiz or Parents is open.
- [ ] Parent email welcome + admin OTP mail actually deliver (Gmail SMTP).
- [ ] Curriculum sync optional; bundled pack works offline.
- [ ] Samsung: Sleeping apps, notification High channel, battery unrestricted. Document OEM extras in reviewer notes.

### D. Store listing and policy

- [ ] Update [`LISTING_COPY.txt`](../store/play/LISTING_COPY.txt) so Data safety matches the shipping APK (optional UUID progress share, parent email hash, coarse device model, no ads SDKs, no child accounts).
- [ ] Full description mentions optional Parent Admin / MCP **without** implying device remote control.
- [ ] Accessibility declaration from [`PLAY_STORE.md`](PLAY_STORE.md) §7 pasted into Console.
- [ ] Sensitive-permission notes for exact alarm, overlay, FSI, usage access, optional photos.
- [ ] Target audience includes children (about 1–18; Families policy). Listing copy must not claim a finished curriculum.
- [ ] IARC questionnaire completed.
- [ ] Ads: **No**. IAP: **None**.
- [ ] Graphics: icon 512, feature 1024×500, ≥2 screenshots. Recapture tablet frames if UI changed. Add **phone portraits** before phone-primary production.
- [ ] Reviewer notes: no login; Test quiz now; parent override long-press; privacy URL.

### E. Web surfaces that Play will click

- [ ] https://quizgate.app — install CTA honest (GitHub sideload until Play is live; then Play URL).
- [ ] Privacy last-updated date matches sharing/MCP behavior.
- [ ] https://admin.quizgate.app — current UI is acceptable for closed test; redesign is not a gate.
- [ ] https://api.quizgate.app — OTP SMTP configured on pub1; MCP health public.

### F. Curriculum content gate for learner access and broader release

- [ ] Topic catalog complete for obvious school subjects through age 18 ([`curricula/catalog.json`](../curricula/catalog.json)).
- [ ] Every listed topic has at least one short ask.
- [ ] Packs validate (`validate_packs.py`, `validate_catalog.py`, ask clarity/golden).
- [ ] AI-template / testing labels live on manifests, browse, pedagogy, listing copy, and Parent Admin.
- [ ] Pack media sync works (`.qgpack` includes `media/`; device loads pack WebP; browse shows prompt images).
- [ ] Public browse updated for the full ladder.
- [ ] Docs state the school/test-readiness goal without claiming a finished curriculum.
- [ ] Educator review, age-band suitability, platform and mode eligibility, and staged verification are recorded for the packs in this release. Follow the [curriculum audit plan](CURRICULUM_AUDIT_PLAN.md).
- [ ] Complete this section before learner access or a broader rollout. The adult-only pilot uses the separate gate below.

#### Adult-only Internal Testing gate

- Review the exact First Access through Level 1 and Basic Math Level 0 mix selected for the pilot. Confirm the tablet’s pack versions, tiers, level caps, and mix before recording a decision.
- Put an attributable human approval in `UnlockQuiz/assets/curriculum-approvals.json` for each approved bundled version. Record `id`, `version`, `contentSha256`, `tier`, `maxLevel`, `practice`, `scheduledUnlock`, `reviewKind: "human"`, `reviewer`, `reviewerRole`, `reviewedOn` (ISO date), and `scope`. Keep LLM verification and educator review separate. An empty registry grants no approval.
- Build the tester APK with `QUIZGATE_INTERNAL_TEST=1 ./scripts/build_apk.sh`. For the signed Internal Testing AAB, include the generated `internal-curriculum-testing` asset in the base module. Production artifacts omit that asset.
- Internal testers explicitly enable Preview on a dedicated test device. Verify parent recovery during an approved scheduled lock before using preview curricula for scheduled locks. Preview enrollment and its recovery check stay on that device. Normal mode loads approved bundled content only, including when a newer pack is cached. Distribute approved pack updates with a new app build.
- Verify the normal chooser and optional age filter, preview choice and sync, and the actual scheduled-lock and parent recovery flow on a physical tablet. Record the signed candidate revision, bundle version, and test evidence before upload.

#### Educator sign-off before learner access

- Review the questions that testers can reach. The [review worksheet](curriculum-review.csv) includes the four bundled packs and the downloadable ladder. A downloadable pack needs the same review if testers can open it. Record which pack IDs and versions are included in the candidate.
- For each source question, record the educator, decision, and evidence. Verify the answer and rationale, age and reading level, wording, distractors, safety, and agreement between the rendered prompt, answer controls, and media. Use a second reviewer for sensitive or disputed items.
- Record eligibility separately for Android practice and scheduled unlock. Approve unlock only when the interaction is short, operable under time pressure, and has a tested parent recovery path. Leave questions needing supervision or more time in practice. Resolve or exclude withdrawn, unsafe, ambiguous, or incorrect questions from the candidate.
- Record the pack-level decision by version and age band. A worksheet with approved rows and explicit pack/mode decisions is the sign-off. Automated curriculum checks support it.

---

## Execution order

### Phase 1 — Unblock Play (engineering + policy copy)

1. Target API 36 + non-debuggable release + AAB/keystore.
2. Align listing / Data safety / in-app privacy link with optional sharing.
3. Device smoke on SM-X210.
4. Recapture screenshots if onboarding/setup changed since the last pack.

**Owner mix:** agents can do 1–2 and listing copy; human owns keystore, Console, SMTP proof, and family-device QA.

### Phase 2 — Internal testing

1. Create the Play app (QuizGate, Education, Free).
2. Use a lab device to test the release build before upload. On Android 12+, verify the parent can grant **Alarms & reminders**, arm QuizGate, complete a scheduled quiz, and re-arm. Repeat with access denied on a fresh install and revoked after an exact alarm is armed. Reopen QuizGate after revocation. It should restore an inexact alarm without moving a future deadline. Re-grant access and verify the next deadline is restored as exact. Check the setup status in each state. Check screen-off and wake, parent recovery, and Accessibility recovery. Avoid force-stopping the app.
3. Confirm the [adult-only curriculum gate](#adult-only-internal-testing-gate). Verify the final bundle is non-debuggable, uses the existing upload certificate, and declares `SCHEDULE_EXACT_ALARM` only. The [Play policy for exact alarms](https://support.google.com/googleplay/android-developer/answer/16558241?hl=en) restricts `USE_EXACT_ALARM`.
4. When these checks pass, upload the signed AAB to **Test and release → Testing → Internal testing → Releases**. Review and roll out to the internal track. Install from Play on the lab tablet, then verify an update with a higher version code. Fill out the store listing and App content before inviting people outside the team.

#### Add a tester

1. Ask for the email address of the Google account they use in the Play Store on their Android device.
2. In **Internal testing → Testers**, edit **QuizGate Internal**. Add the address, press Enter to commit it to the list, and save the list. Keep it selected for the internal track and save any track changes.
3. After the internal release is available, copy the opt-in link under **How testers join your test** and share it with that person.
4. The tester opens the link on Android, signs in with the same Google account, joins the test, and installs QuizGate from Google Play. They can report issues through [QuizGate support](https://quizgate.app/support).

See [Google Play's Internal Testing instructions](https://support.google.com/googleplay/android-developer/answer/9845334?hl=en).

### Phase 3 — Closed testing (the real “early families” period)

1. Recruit testers: known parents, not a public blast. Prefer ≥12 if the account type requires it.
2. Send a one-page setup note: grants, Samsung Force-stop warning, optional sharing, how to reach support.
3. Watch: lock reliability, grant drop-off, Accessibility review questions, sharing/OTP issues.
4. Keep the track opted-in for the required window; do not churn testers mid-count.
5. Ship bugfix AABs as needed. Parent Admin redesign may land here or after, as a normal update.

### Phase 4 — Production

1. Policy checklist green; no open Accessibility / Families blockers.
2. Staged rollout if we want a buffer.
3. Update quizgate.app install CTA to the Play URL.
4. Collect usage notes / testimonials for the educational record (ongoing).

### Later (explicitly out of first publish)

- Parent Admin v1.5 Chat is implemented on admin.quizgate.app; optional Nano helper download and WebMCP remain later.
- Phone-first screenshot set if tablet-only frames are not enough.
- Open testing if closed test is too small.
- iOS / Family Controls.
- Nonprofit filing and Play publisher transfer (only after IP/board work).

---

## Review risk (plan for it)

QuizGate is a Hard Accessibility lock for children. Expect questions. Answer with the prepared declaration: confine only during an active scheduled lock; not a screen reader; practice stays unlocked; no Device Admin; no ads.

If review asks for a demo video, show: parent grants → Arm → scheduled quiz over another app → correct answer → return.

---

## Current snapshot (repo facts)

| Fact | Now |
|------|-----|
| Play submission | Not submitted |
| Distribution today | GitHub Actions sideload APK |
| `targetSdk` | 36 |
| `minSdk` | 26 (Android 8.0) — notification channels + overlay windows |
| `versionCode` / `versionName` | 2 / 1.1.0 |
| `debuggable` | Manifest false; CI sideload sets `DEBUGGABLE=1` for lab `run-as` |
| AAB / release keystore | Not ready — human; never commit the keystore |
| Privacy URL | Live; in-app link in Parents → Remote & privacy |
| Share anonymous progress | Runtime opt-in; compile kill-switch still false |
| Listing Data safety draft | Updated for optional UUID sharing |
| Parent Admin | Live v1.1 at admin.quizgate.app |
| iOS | Stub only |

Update this table when Phase 1 lands.
