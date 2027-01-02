# QuizGate

Clevertree quiz lock for young kids: about every **40 min (±10m → next fire in 30–50 min)** while the tablet is already in use + morning gate (07:00; quiet hours 20:00–07:00), math digit pad, local/bundled photo transitions. **Hard lock:** Accessibility confines scheduled quizzes until unlock / consoling / parent override (Home/Back do not dismiss). **One correct answer unlocks** a lock session — never stack another quiz immediately after. **Screen off** cancels schedule alarms (no idle wake); **power on** opens the Hard quiz (not during the short post-unlock grace). Widget and Setup practice stay unlocked. Today's stats on the home screen (right / wrong / skipped). No MacroDroid. **Forever free — no ads, no IAP, no subscription.**

**Rapid-fire time earn** (standalone mode): kids answer questions fast to earn extra minutes before the next lock — three latency bands, speed-weighted rewards, two-hour session cap admin-tunable via remote admin. See [`docs/TIME_EARN.md`](docs/TIME_EARN.md).

**Positioning:** compete with [Pickles](https://pickles.to/) (math for screen time · no accounts · no tracking · no fees) on **Android**, where Pickles is unavailable. Play peers like [Screenwise](https://play.google.com/store/apps/details?id=com.makeme.learn.screenwise) are heavier parental-control suites — not the same education-first narrative. Curriculum packs sync optionally; **SI** (Super Intelligence, i.e. AI) batch-curates packs — parents keep final decisions. See [`docs/CURRICULUM.md`](docs/CURRICULUM.md).

Package: `net.clevertree.quizgate`

**License:** software [MPL-2.0](LICENSE); original curriculum [CC BY-SA 4.0](curricula/LICENSE). See [`NOTICE`](NOTICE).

**Stewardship:** Clevertree LLC operates QuizGate today. The long-term goal is one umbrella nonprofit, working name Clevertree Foundation. That organization is not formed, and QuizGate is not a recognized 501(c)(3). Plan: [`docs/501C3_PLAN.md`](docs/501C3_PLAN.md).

- Site: https://quizgate.app  
- Privacy: https://quizgate.app/privacy  
- GitLab: https://gitlab.com/clevertree/quizgate
- Clevertree thank-you: https://clevertree.net/thankyou  
- Vercel team: **clevertrees-projects** · project **quizgate** · root directory `site` · production branch `main` · domain `quizgate.app`
- Site deploy: `./scripts/deploy_site.sh` (must run from repo root; `cd site && vercel` breaks rootDirectory)

GitLab hosts the source. The Vercel site release uses the committed GitLab checkout with the deploy script above.

Photos are loaded from the device gallery at runtime (MediaStore). No personal photos are bundled in the APK or repo.

## Build

```bash
./scripts/run_regression.sh   # packs + SI heuristics + unit tests
./scripts/build_apk.sh                 # targetSdk 36, not debuggable
DEBUGGABLE=1 ./scripts/build_apk.sh   # lab sideload; enables run-as dumps
```

**CI/CD**
- **GitLab CI** runs on demand. Start a web pipeline with `QUIZGATE_CURRICULUM_CI=1`, `QUIZGATE_ANDROID_CI=1`, or `QUIZGATE_IOS_CI=1`. See `.gitlab-ci.yml` for runner requirements.
- Device e2e (`SERIAL=<id> ./scripts/e2e_phone.sh`) stays **manual**
- Play **AAB + release keystore** are still human steps — CI ships sideload APK only

The **iOS stub** under `ios/QuizGateStub/` is an empty branded shell for CI only — **not** an App Store / Screen Time product.

## Marketing site

Static site in `site/` (seeded from the Website Favicon Themes Kit). Local preview:

```bash
python3 -m http.server 8000 --directory site
```

Production deploy (from monorepo root — required because Vercel rootDirectory is `site`):

```bash
./scripts/deploy_site.sh
```

Publish plan (gates, tracks, first focus): [`docs/PUBLISH_PLAN.md`](docs/PUBLISH_PLAN.md).  
Play Store setup + listing copy: [`docs/PLAY_STORE.md`](docs/PLAY_STORE.md) · [`store/play/`](store/play/).  
Store publish notes + competitor table: [`docs/STORE_PUBLISH.md`](docs/STORE_PUBLISH.md).  
Performance Auto / Performance / Slim: [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md).  
Local diagnostics (upload OFF): [`docs/TELEMETRY.md`](docs/TELEMETRY.md).  
Anonymized Relay progress plane (`api.quizgate.app`): [`docs/DATA_PLANE.md`](docs/DATA_PLANE.md).  
Remote admin (`admin.quizgate.app`): [`docs/REMOTE_ADMIN.md`](docs/REMOTE_ADMIN.md).  
Rapid-fire time earn: [`docs/TIME_EARN.md`](docs/TIME_EARN.md).  
Email (outbound Gmail 2FA + inbound `batch@quizgate.app` Maildir): [`docs/EMAIL.md`](docs/EMAIL.md).  
Agent orientation: [`AGENTS.md`](AGENTS.md).

## Feedback and curriculum review

Open [Send feedback](https://quizgate.app/support#feedback), use **Suggest** next to a question on the [curriculum browser](https://quizgate.app/curricula), or choose **Send feedback** in Android Setup. The question links include the pack version and exact configuration for the curator. A receipt gives you the feedback ID.

Reviewers can use the [audit plan](docs/CURRICULUM_AUDIT_PLAN.md) and [review worksheet](docs/curriculum-review.csv). The [MCP contract and triage workflow](docs/MCP.md#public-feedback-no-auth-irc-channel) and [Intake runbook](data-plane/infra/INTAKE_HOST.md#public-feedback-irc--ledger) cover operation and deployment.

## Install / test

First launch opens skippable onboarding: photos → schedule (default 40±10) → performance (**Auto** / Performance / Slim) → grants one-at-a-time (`ScheduleAuth`: exact alarm, notifications, battery unrestricted, full-screen intent, appear-on-top, usage access) → Setup. Drop ChatGPT exports into `UnlockQuiz/assets/backdrop_catalog/{success,fail}/` using the filenames in that folder's README.

**Fully working** Hard lock needs those grants (photos optional). Setup shows a requirements checklist and prompts the next missing gap with a cooldown.

```bash
SERIAL=<device> ./scripts/e2e_phone.sh
# or
adb -s <device> install -r build/apk/QuizGate.apk
adb -s <device> shell am start -n net.clevertree.quizgate/.OnboardingActivity
# Setup directly (skips intro if already done):
adb -s <device> shell am start -n net.clevertree.quizgate/.SetupActivity
```

### Wireless debugging (optional)

Pairing port ≠ connect port. On the tablet: Developer options → Wireless debugging → Pair with pairing code, then:

```bash
adb pair <ip>:<pairing_port> <code>
adb connect <ip>:<connect_port>
adb devices -l
```

Samsung/ColorOS may drop wireless debugging on Wi‑Fi roam — prefer USB or re-pair; do not put pairing codes or device IPs in the repo.

Force quiz:

```bash
adb shell am start -n net.clevertree.quizgate/.QuizActivity --es trigger adb_force
```

Short interval (2 min) then arm:

```bash
adb shell am start -n net.clevertree.quizgate/.SetupActivity --el interval_ms 120000 --ez auto_arm true
```

Fire quiz via alarm receiver (no MacroDroid):

```bash
adb shell am broadcast -a net.clevertree.quizgate.ACTION_DEBUG_FIRE -n net.clevertree.quizgate/.AlarmReceiver
```

On OPPO/ColorOS: open the app once, accept **battery optimization exemption**, notifications, and **photos** permission so exact interval alarms and gallery transitions work.

Dump stats (debuggable / run-as):

```bash
adb shell run-as net.clevertree.quizgate cat files/stats/sessions.jsonl
adb shell run-as net.clevertree.quizgate cat files/stats/events.jsonl
adb shell run-as net.clevertree.quizgate cat files/stats/diagnostics/schedule.jsonl
```

Logcat triage tag: **`QuizGateDiag`**. Network upload of diagnostics stays **OFF** until a published Clevertree ingest exists.

## Behavior

- Schedule: default **40±10 min** (fire window 30–50) while interactive; morning alarm; minutes jar adds free time on top of that window (never shrinks it); screen-off cancels alarms + pending lock; wake opens Hard quiz; unlock grace blocks stacked wake locks and restores the schedule if screen-off cancelled alarms; re-arm after unlock / boot / app update / time change / grace wake-skip only while interactive. **Accessibility off** cancels those alarms, keeps the arm intent, and shows a persistent Schedule paused notification plus Parents status (not a silent `boot_skip`). Turning Accessibility back on re-arms while interactive and not pending
- **Time earn** (standalone only): success overlay shows **Earn More Time**; fast answers (<3s) earn 5 min, thinking (3–10s) 2 min, slow (>10s) the floor (1 min); per-session cap default 120 min, admin-tunable; feature hidden when ≥cap remains on schedule; daily stats log band + question format per attempt, never raw latency — see [`docs/TIME_EARN.md`](docs/TIME_EARN.md)
- Header: "Please answer this question"
- Curriculum: bundled on-ramp **first-touch → early-ready → first-access → basic-math**, plus optional sync of ages 5–18 subject packs from [`curricula/catalog.json`](curricula/catalog.json). Packs are short recall of obvious school topics (testing · preliminary AI templates), not textbooks — see [`docs/CURRICULUM.md`](docs/CURRICULUM.md)
- Math: spoken + `2 + 5 = _` (digit pad by default)
- **Ask carousel** — swipe left/right (or chevrons) between questions; back restores the same ask; skip counts once per question only after a committed forward settle (50% page width); soft bias toward yes/no or multiple-choice on newly generated asks
- Wrong (default pack `wrongBehavior: disable`): multiple choice hides the choices for `wrongChoiceLockMs` (default **1600** ms; Parent Admin can override) and shows “Oops. That’s not the right answer.”, then the remaining choices return (the wrong one stays unavailable). True/false marks right or wrong and unlocks or moves to the next ask, with no hide and no lockout wait. Fill-in pads still advance after error chrome. Mash shows up as `wrong_taps` well above `missed` on choice — a later, separate raise is possible after observing more days; see [`docs/CURRICULUM.md`](docs/CURRICULUM.md).
- 3 wrong → fail overlay + 6s countdown → unlock
- Leave without answering → bypass (no reopen), logged as skipped
- YouTube / music: soft-pause **before** the quiz is brought to the foreground (exclusive audio focus + media-pause burst + short settle so auto-PiP is less likely); resume after unlock (best-effort). On API 31+ the quiz window uses `setHideOverlayWindows` for foreign `TYPE_APPLICATION_OVERLAY` windows. Critical quiz controls are **centered** in the usable band (stats bar at the bottom) — fixed, not draggable. Overlay/PiP clearance is MediaGate + OverlayGate + Accessibility confine. Expanding PiP leaves the quiz and counts as bypass. **Usage access** required to return to the prior app after the session
- Success / error transitions use random images from the device gallery when permitted
- Performance: **Auto** (default) uses full UX when healthy; switches to **Slim** on weak device, low battery, or battery saver — see [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md)
