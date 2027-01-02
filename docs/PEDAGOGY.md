# QuizGate pedagogy

*Public educational record — how QuizGate teaches, who it is for, and how time-earn reinforces mastery without speed-grinding.*

## Purpose
QuizGate replaces stretches of idle tablet time with short, age-fit practice. Learning is the gate to more screen time — not an afterthought bolted onto a surveillance suite. Parents keep every final decision: schedule, curriculum pack, sync on/off, and Hard lock permissions.

## Learners and age bands
QuizGate’s curriculum goal is serious topic coverage of **obvious, generally taught** modern school subjects through **age 18**, so regular practice can help a learner stay competitive with public school and work toward standardized-test readiness. Packs stay short recall checks. They do **not** contain every lesson, worksheet, or fact. If a topic’s school status is unclear, it is left out.

Every current pack, including the original four, is a **testing · preliminary AI-generated template**. Parents should treat them as revisable practice, not a finished curriculum.

| Pack (on-ramp) | Age band | Rank | Focus |
|----------------|----------|-----:|--------|
| **first-touch** | about **1–3** | 1 | Picture taps: match-same, colors, shapes, animals, count 1–3, big/little — no reading gate |
| **early-ready** | about **3–5** | 3 | Text-safe readiness: count 1–3, opposites, silly yes/no, more/less, find-numeral; optional local name/place reads |
| **first-access** | about **5–8** | 10 | Pre-math **UI / thinking readiness**: what-comes-next number + letter sequences; pad rush-blockers; L0–L3 progression |
| **basic-math** | about **5–8** | 20 | Progression **levels**: L0 easiest add (sums ≤5) MC grid → L3 light multiply + ×0/×1 |

After the on-ramp, subject packs cover math, reading/language, science, social studies/geography, health, computer basics, arts, music, PE/safety, world-language intros, and civics/economics for ages 5–8 starters and bands **8–10, 10–13, 13–15, 15–18**. See [quizgate.app/curricula](https://quizgate.app/curricula) and [`curricula/catalog.json`](../curricula/catalog.json).

**Start younger kids on first-touch or early-ready**; move to **first-access** (then mix basic-math) once they can sit with choice + pad without mashing. Do not silently flip existing device active packs. **Levels** gate depth (default **0**); age tiers remain optional. Sequence asks always show a blank (“what comes next?”)—never an opaque filled list + “Is this correct?”. Agents must keep revalidating this on **random** presentation paths and on the public catalog ([quizgate.app/curricula](https://quizgate.app/curricula)); see **Ask clarity** in [`AGENTS.md`](../AGENTS.md) and the checklist in [`CURRICULUM.md`](CURRICULUM.md).

### Anti-outcome: rush / mash-to-unlock
A day with **high asked**, **~chance-level rights**, **choice-only** (or almost no `equation`), many **fast** latencies, and/or frequent **consoling** unlocks usually means the child is pressing every tile until the three-wrong consoling path opens — not learning. Prefer packs and formats that require composing an answer on the pad, teach format literacy first, and review day-batch **latency bands** + `by_format` remotely. On-device `events.jsonl` already has `latency_ms`; uploads use bands only.

**Detect mash on MC / grid.** Anti-mash hides multiple-choice tiles for `wrongChoiceLockMs` (product default **1600** ms) and shows “Oops. That’s not the right answer.” True/false marks the tap and moves on with no wait. Look at **`wrong_taps` vs `missed`**: one wrong tap per missed ask is a single error; **many wrong taps per missed ask** (this tablet’s choice format recently sat near **1.8**) means the learner kept tapping after the first miss. Pair that with consoling unlocks and fast retries on the same ask.

**When mash is clear, a later lock raise is possible.** Raising `wrongChoiceLockMs` above the 1600 ms default can wait until more days are observed — not the same day as a product-default change. Review it with Parent Admin knobs that also shape rushing: **`hint_mode`**, **mix**, and **level** (pack `maxWrong` still caps consoling). Parents confirm those changes in Parent Admin / on the tablet; agents must not silently rewrite a live device’s tip, prefs, or curriculum. Before changing `wrongChoiceLockMs` or other standing knobs, check whether a lock/default change already landed the same day, check pending admin jobs / tip vs device prefs, and do not stack a second duration change. Incremental: one knob, then wait. Parent Admin can set a tip **`wrongChoiceLockMs`** override (clamp 200–10000) without rebuilding the pack. Details: [`CURRICULUM.md`](CURRICULUM.md).

**When first-try accuracy is low, simplify the mix.** If accuracy sits below the level-up gate (under **75%**, or the learner is clearly struggling), keep one active pack plus at most the standing `basic-math` mix. Do **not** add variety packs. Mixed templates hide where the learner is weak, so you cannot tell what to change or when to bump. Check current mix, tip, and pending jobs before adding packs. One standing change at a time when possible.

**Level-up bar (default):** at least **75%** correct among answered questions, at least **5** correct, and **not more skips than answered** (`skipped ≤ right + wrong`). Admin may override per device (including an optional skip-%-of-asked cap). SI uses these as soft gates (may exception with a reason). See [`CURRICULUM.md`](CURRICULUM.md).

## Learning objectives (first-access)
1. **Sit and think** — use choice / true-false / pad without rushing every button.
2. **What comes next** — forward number/letter sequences first (L0–L1); reverse sequences (e.g. D, C, B, _) from **L2+**.
3. **Pad literacy** — enter the answer on the shared digit/letter pad (up to three tries per ask; outcome-only stats).
4. **Chaos readiness (L3)** — still find the answer when the pad is shuffled / non-adjacent before moving to basic-math.

## Learning objectives (early-ready)
1. **Count 1–3** — how many dots / which digit.
2. **Opposites & silly facts** — cold/hot, yes/no world knowledge without reading long text.
3. **More/less & numerals** — compare small digits; find a named number.
4. **Optional self reads** — local-only name/place when Parents filled them in.

## Learning objectives (first-touch)
1. **Match-same** — tap the picture that matches the prompt.
2. **Colors & shapes** — large picture tiles, spoken stem.
3. **Animals & size** — cat/dog/bird/fish; big vs little.
4. **Count 1–3** — picture dots, not a digit pad.

## Learning objectives (basic-math v9)
By working through scheduled Hard quizzes and optional practice, a child practices:

1. **Easiest addition (level 0)** — sums ≤5 (addends 1–4), **4-option multiple-choice grid only** (no keypad / T/F yet); progressive idle hints while she has no rights yet today. Tuned so first contact is more often solved correctly.
2. **Addition within 10 (level 1)** — larger addends including former under-8 sums 6–7; equation / T/F / choice allowed; more easy subtracts (`n−1`, `n−2`) enter.
3. **Subtraction within 10** — take-away within the same range (expands at level 2).
4. **Zero identity + doubles (level 2)** — `n + 0` / `0 + n`; doubles and near-doubles as tagged skills; remaining subtraction.
5. **Light multiplication within 10 (level 3)** — early facts plus **×0 / ×1** identity.
6. **Multiple representations** — from level 1 up, the same fact can appear as equation blank, true/false, or multiple choice.

Colors / shapes / match live in **first-touch** (picture tiles), not inside basic-math. Broader grade-band math continues in the `math-*` subject packs.

## How a session teaches
- **Hard lock (scheduled):** one correct answer unlocks (round size 1). The goal is a short, successful practice burst — not a multi-question jail.
- **Practice / widget:** unlocked; success can offer another question or **Earn more time**.
- **Skip:** allowed; logged; the picker soft-biases toward easier formats after skips so frustration does not trap the child.
- **Consoling unlock:** after repeated misses, the session ends kindly rather than trapping the child forever.
- **Parents:** Accessibility confine applies only during an active Hard session; Home/Back do not bypass that session, but practice and Setup remain free.

## Time-earn and mastery (not speed-grinding)
Minutes in the jar **add free time on top of** the normal schedule window (default about **40±10 minutes**). They never shrink that window.

| Design choice | Why |
|---------------|-----|
| Correct answers earn; skips earn 0 | Rewards engagement with the fact, not avoidance |
| Latency bands (fast / thinking / slow) with a **floor** for slow-but-correct | Faster recall can earn more, but a tired correct answer still counts — no punishment spiral |
| Session cap (default **120 minutes**, admin-tunable) | Prevents grinding endless quizzes for unbounded free time |
| Earn UI only when remaining schedule time is under the cap | Earning matters before the next lock; no bait when it cannot help |
| Ask another / Earn more time only in user-opened practice | Hard lock stays a short duty: success message, then auto-exit |

Details: [`docs/TIME_EARN.md`](TIME_EARN.md).

## Curriculum quality and guardrails
Packs are **signed / versioned** content, not an open generative feed on the child’s device. SI (batch tooling) may suggest curation; **parents decide** what runs. The ladder aims at obvious school topics and standardized-test domains; it is still preliminary AI-generated and in testing. Expansion toward many languages and subjects stays under human guardrails so material remains age-fit — not controversial topics out of context. Other products can teach a topic in depth; the lock only checks recall.

Mission and nonprofit intent: [https://quizgate.app/mission](https://quizgate.app/mission).

## Evidence and feedback
- Local on-device stats (asked / right / wrong / skipped) help families see progress.
- Optional anonymous diagnostics stay opt-in / off by default in current builds (see privacy policy).
- Parents and teachers: [https://quizgate.app/support](https://quizgate.app/support) · GitHub issues on the public repo.

## Related docs
- [`docs/CURRICULUM.md`](CURRICULUM.md) — pack format, sync, SI batch  
- [`docs/TIME_EARN.md`](TIME_EARN.md) — earn bands and caps  
- [`docs/501C3_PLAN.md`](501C3_PLAN.md) — umbrella nonprofit roadmap; status incubating
