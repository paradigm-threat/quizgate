# QuizGate publish plan

**Date:** 2026-12-19  
**Status:** planning — Android first; not submitted to Google Play yet.  
**Publisher (near term):** Clevertree LLC. Nonprofit formation is independent and does **not** block store listing. See [`501C3_PLAN.md`](501C3_PLAN.md) and [`nonprofit/HUMAN_NEXT_STEPS.md`](nonprofit/HUMAN_NEXT_STEPS.md).

This is the sequencing document. Console click-paths stay in [`PLAY_STORE.md`](PLAY_STORE.md). Competitor / Apple notes stay in [`STORE_PUBLISH.md`](STORE_PUBLISH.md). Listing paste fields: [`store/play/LISTING_COPY.txt`](../store/play/LISTING_COPY.txt).

Parent Admin v1.1 is live at https://admin.quizgate.app. Listing copy should describe optional sharing and Parent Admin honestly (not MDM). First Play test still does not wait on extra admin features.

---

## Focus first

Do these before any Play upload. Everything else can follow.

1. **Play technical gates that currently block a new app**
   - `targetSdkVersion` is still **34**. New Play apps must target **API 36** (Android 16) as of 2026-08-31; the 2026-11-01 extension window has passed. Bump compile/target to 36, rebuild, and retest Hard lock / overlay / exact alarms / Accessibility on a real tablet.
   - Manifest currently has **`android:debuggable="true"`**. Store builds must not be debuggable.
   - Play needs a signed **AAB** + **Play App Signing**. Today CI ships a **debug-signed sideload APK** only. Create a release keystore, keep it out of git, enroll Play App Signing.
2. **Policy honesty**
   - Live privacy page already describes optional **Share anonymous progress**. Listing copy / Data safety draft still say stats stay local and sync is off. Align Console forms with the APK: sharing is **off by default**, parent-opt-in, UUID-scoped, not MDM.
   - Add an **in-app privacy policy link** (Setup / Remote & privacy). Reviewers and Families policy expect it.
3. **Device QA on the real Hard-lock path**
   - Galaxy Tab A9+ (SM-X210) plus one non-Samsung phone if possible.
   - Onboarding → grants one at a time → Arm → scheduled lock → unlock → no stacked second lock → screen-off pending → wake quiz.
   - Never Force stop (clears Accessibility on some Samsung One UI versions).

4. **Age-18 topic catalog (content gate)**
   - Play upload waits until the preliminary ages 1–18 ladder is in the repo: [`curricula/catalog.json`](../curricula/catalog.json) plus packs that cover every listed obvious school topic with at least one short ask.
   - Packs stay recall checks for public-school competitiveness and standardized-test readiness. They are **testing · preliminary AI-generated templates**, not a finished curriculum.
   - Required before upload: catalog complete for the wide subject set, every listed topic has an ask, packs validate, AI-template labels live, pack media sync works, public browse updated, docs state the school/test-readiness goal without claiming a finished curriculum.
   - Keep keystore / AAB / targetSdk work listed, but **do not upload to Play until this content gate is checked**. Internal sideload QA can continue.

Sideload from GitHub Actions can continue during this work. That is how we QA today.

---

## What not to wait for

| Item | Why it can wait |
|------|-----------------|
| Parent Admin UI/UX redesign | Current admin works; redesign is a later release. Do not invent new admin features in the first store listing. |
| MCP / BYO agent polish | Optional. Core lock works with sharing off and no agent. |
| iOS store build | Runs on its own track ([iOS early access](#ios-early-access-testflight)); it does not gate Android, and Android does not gate it. Start the Apple account + entitlement requests early because approval is slow. |
| Form 1023 / nonprofit filing | Not a Play-store gate. Public copy stays incubating / not a recognized 501(c)(3). Filing itself waits on directors, complete facts, and explicit human authorization — not on store approval. See `docs/501C3_PLAN.md`. |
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
- [ ] Arm blocked until exact alarms, notifications, battery, **Accessibility**.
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

### F. Curriculum content gate (blocks Play upload)

- [ ] Topic catalog complete for obvious school subjects through age 18 ([`curricula/catalog.json`](../curricula/catalog.json)).
- [ ] Every listed topic has at least one short ask.
- [ ] Packs validate (`validate_packs.py`, `validate_catalog.py`, ask clarity/golden).
- [ ] AI-template / testing labels live on manifests, browse, pedagogy, listing copy, and Parent Admin.
- [ ] Pack media sync works (`.qgpack` includes `media/`; device loads pack WebP; browse shows prompt images).
- [ ] Public browse updated for the full ladder.
- [ ] Docs state the school/test-readiness goal without claiming a finished curriculum.
- [ ] Educator review, age-band suitability, platform and mode eligibility, and staged verification are recorded for the packs in this release. Follow the [curriculum audit plan](CURRICULUM_AUDIT_PLAN.md).
- [ ] Do **not** upload to Play until this section is checked. Sideload QA may continue.

---

## Execution order

### Phase 1 — Unblock Play (engineering + policy copy)

1. Target API 36 + non-debuggable release + AAB/keystore.
2. Align listing / Data safety / in-app privacy link with optional sharing.
3. Device smoke on SM-X210.
4. Recapture screenshots if onboarding/setup changed since the last pack.

**Owner mix:** agents can do 1–2 and listing copy; human owns keystore, Console, SMTP proof, and family-device QA.

### Phase 2 — Internal testing

1. Create the Play app (name QuizGate, Education, Free).
2. Fill store listing + App content **before** inviting anyone outside the team.
3. Upload AAB to internal testing; install from Play on the lab tablet.
4. Confirm update path (`versionCode` +1).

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
- iOS public App Store release (early access via TestFlight is **not** later; see [iOS early access](#ios-early-access-testflight)).
- Nonprofit filing and Play publisher transfer (only after IP/board work).

---

## iOS early access (TestFlight)

**Goal:** an invite-only iPad/iPhone early-access build through **TestFlight**, in parallel with the Android tracks. Public App Store release comes after the Family Controls entitlement is approved and a family has run it.

**What exists:** `ios/QuizGateStub` (SwiftUI iPad app, curriculum loader, Parents) and `ios/QuizGateCore` (lock policy package), plus a Screen Time pilot (Device Activity monitor, shield configuration and action extensions). Built on a Mac, **never run on hardware**, not buildable on the Linux dev box. See [`ios/QuizGateStub/README.md`](../ios/QuizGateStub/README.md).

**Links to start (human)**

| Step | Link |
|------|------|
| Enroll in the Apple Developer Program (US$99/yr, pay at enrollment) | https://developer.apple.com/programs/enroll/ |
| D-U-N-S number lookup (organization enrollment, Clevertree LLC) | https://developer.apple.com/enroll/duns-lookup/ |
| Request the **Family Controls (Distribution)** entitlement (manual approval; sign in with the Developer account) | https://developer.apple.com/contact/request/family-controls-distribution |
| App Store Connect (create the app, TestFlight, listing) | https://appstoreconnect.apple.com |
| TestFlight overview | https://developer.apple.com/testflight/ |

**Order of operations**

1. **Enroll** as an **organization** under Clevertree LLC (needs a D-U-N-S number that matches the LLC legal name and address; Apple verifies by phone/email, which can take days to weeks). Individual enrollment is faster but puts the app under a personal seller name and is awkward to transfer later.
2. **Request the Family Controls (Distribution) entitlement** for the app and each extension bundle id immediately after enrolling. Say it is a parent-configured educational quiz lock, no ads, no tracking, no child accounts. Without it TestFlight builds cannot shield other apps (development entitlement works only on registered devices).
3. **Register bundle ids and the App Group** (`net.clevertree.quizgate`, its Monitor / ShieldConfiguration / ShieldAction extensions, `group.net.clevertree.quizgate`) and enable Family Controls on each.
4. **Hardware pilot** on a spare iPad (development team): authorize, schedule, shield, correct answer clears the shield, recovery path. Record the actual Device Activity callback delay (README notes it can lag).
5. **Replace owner-authentication recovery** with guardian-managed recovery before inviting families.
6. **Create the App Store Connect record**; upload via Xcode / `xcodebuild` + `altool`/Transporter. Internal TestFlight first (up to 100 team members, no review).
7. **External TestFlight** (public link or invited emails, up to 10,000). First build needs a light Beta App Review: test notes, no login, privacy URL, support URL, and a demo video of the shield flow.
8. **iOS App Privacy answers** and Kids-category decision. Match the Android Data safety answers (optional UUID progress share, parent email hash, no ads SDKs). Sharing stays **off by default**.
9. Public App Store release only after the entitlement is approved for distribution and at least one real family pilot is clean.

**Checklist**

- [ ] Apple Developer Program enrolled (organization) and paid.
- [ ] D-U-N-S number matches Clevertree LLC.
- [ ] Family Controls (Distribution) entitlement requested, then approved (app + 3 extensions).
- [ ] Bundle ids, App Group and capabilities registered.
- [ ] Spare-iPad hardware pilot passed; callback delay recorded.
- [ ] Guardian-managed recovery implemented.
- [ ] `xcodebuild test` and `swift test` green on a Mac (no iOS CI proof yet: macOS runner needed; see README `QUIZGATE_IOS_CI`).
- [ ] App Store Connect app record + internal TestFlight build installed.
- [ ] Beta App Review passed; external TestFlight link live.
- [ ] Site and support copy mention TestFlight as early access (no public App Store claim yet).
- [ ] Never commit certificates, provisioning profiles, API keys or the `.p8` key.

**Owner mix:** humans own the Apple account, payment, D-U-N-S, entitlement request and a Mac with Xcode. Agents can do plan/doc/copy, Swift changes and listing text; the Mac agent owns the Xcode build and hardware pilot.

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
| iOS | iPad app + Screen Time pilot in repo (`ios/`); hardware-unverified; no Apple account / entitlement yet. Track: [iOS early access](#ios-early-access-testflight) |

Update this table when Phase 1 lands.
