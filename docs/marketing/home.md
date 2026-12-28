# Homepage copy v2 — proposed, not signed off

The HTML is the layout reference. Section IDs below are implementation notes. URL placeholders are unresolved.

---

<!-- header -->

[QuizGate](#top) · [Your SI](#your-si) · [Get started](#get-started) · [Learning](#learning) · [Privacy](#privacy) · [Why SI](#why-si)

---

<!-- hero -->

Parent-owned AI/SI · QuizGate MCP

# Their screen time. Your AI/SI. Your call.

**Run your own curation agent for your child's learning.** Connect your chosen AI/SI agent to QuizGate's MCP endpoint to chat about progress, readiness and curriculum whenever you like — or do the daily curation yourself.

Or schedule daily curation and short parent reports (in testing). The free Android Hard quiz lock makes practice earn screen time. You own the account (or the habit) and keep every decision. The endpoint agent is up to you.

[Get Android app →](#get-started)

Forever-free Android app · No ads · No in-app purchases

Concept diagram · not app screenshots

---

<!-- trust strip -->

Your AI/SI — or you · Local-first by default · Override anytime

---

<!-- your-si (alias: your-ai) -->

01 / Your AI/SI, your account

## Two ways to guide learning.

QuizGate supplies the lock, signed curricula and Model Context Protocol (MCP) endpoint. You choose and run the agent under your own account — not a Clevertree-hosted tutor. SI is our shorter label for AI/SI; the endpoint agent is still yours.

On demand

### Ask whenever you want.

Talk with your SI about the child's progress, readiness and what to practice next.

“What is going well, and what should we practice next?”

Scheduled · in testing

### Make the daily review a routine.

On a compatible agent, schedule daily curriculum curation and a short parent brief. Review its decisions and change them whenever you need to — or run that review yourself.

“Each morning, review progress, curate the next practice and give me a short brief.”

You talk to **your** bot — Grok, ChatGPT or another AI/SI agent you already use — not a Clevertree tutor. Or skip the bot and curate as a parent. QuizGate stays free. Many consumer bots now offer free tiers with daily limits; a typical QuizGate curation chat usually fits those limits, so a totally free setup is available today. Paid plans are optional. Remote MCP, Bearer auth and scheduling still vary by provider and plan.

---

<!-- get-started -->

02 / Get started

## From tablet to your own bot.

Stop whenever you want. The website is optional — the tablet lock works alone. Connecting an agent is mostly: paste instructions, then paste the email 2FA code when asked.

1. ### Install QuizGate

   Install the free Android app on your child's tablet and set up the Hard quiz lock.

   [Get Android app →](https://github.com/paradigm-threat/quizgate/releases)
2. ### Share anonymous progress (optional)

   On the tablet, turn on **Share anonymous progress**, save your parent email and copy the Device UUID. That UUID only unlocks anonymized quiz stats and curriculum / lock settings — not remote control of the Android device.
3. ### Parent Admin (optional)

   Skip unless you want the web charts or overrides. Daily learning and an optional AI agent do not require hanging out on the website.
4. ### Drop instructions into your agent (optional)

   Add the MCP endpoint, paste the standing instructions, and give the agent your Device UUID + parent email. When the email 2FA code arrives, paste that code back into the chat — that’s it. Prefer the agent’s vault if it offers one.

   [Connect your bot →](#connect)
5. ### Ask your favorite bot (optional)

   From here you chat with **your** bot — Grok Bot, ChatGPT or another agent you choose — not QuizGate support. Ask it about progress, curate curriculum, or schedule a daily review (for example around 13:00 UTC). QuizGate does not run that conversation. Many bots are free within daily limits that this light curation use usually stays under, so the whole path can stay $0.

   Your bot · scheduled curation in testing

Connection details

## Connect your bot.

In a compatible AI agent you control: add this MCP URL, paste standing instructions, then answer with the email 2FA code when the agent asks.

MCP endpoint

`https://api.quizgate.app/mcp` **Copy URL**

---

**What you give the agent**

1. MCP URL (above)  
2. Standing instructions (from the QuizGate docs)  
3. Device UUID + parent email  
4. The email 2FA code when asked — then you’re done

Treat UUID, email codes and any session token as secrets. Prefer a vault/secret field over pasting tokens into a public chat or screenshot. Setup varies by agent.

---

**Curriculum and lock only.** When used, the agent sees Device UUID–scoped anonymized progress for curriculum / Hard lock settings — not Android device remote control.

**You're in control.** Override on the tablet anytime; Parent Admin is optional.

[Open Parent Admin ↗](https://admin.quizgate.app/)

---

<!-- learning -->

03 / The learning loop

## Practice first. Screen time follows.

The Hard quiz lock uses Android Accessibility to make learning part of earning screen time. Signed curriculum packs support the practice; parents decide what belongs on the tablet.

01 / PRACTICE

### Complete a quiz

Work through a Hard quiz session.

02 / EARN

### Earn screen time

Learning becomes part of the screen-time routine.

03 / ADJUST

### Review and curate

You or your chosen agent can review progress and guide future practice. You keep the final decision.

[Browse curricula & questions →](/curricula) · [Learning approach →](/pedagogy)

---

<!-- daily-brief -->

04 / A daily brief

## A little context for your morning.

Your agent can help turn available progress into a short review and a proposed next step. Daily curation and reporting are in testing.

You choose the schedule, agent and report format. The brief is an example, not actual child data or a guaranteed report schema.

Illustrative only · sample parent brief

### Today's learning review

---

**Progress:** Reviewed the available practice history.

**Next practice:** Suggested revisiting topics that need more practice.

**Your decision:** Keep or change the proposed curriculum.

---

Example text only. Not a live report or screenshot.

---

<!-- privacy -->

05 / Privacy by choice

## Your data. Your choice to share.

The quiz lock is local-first. Your own AI connection is optional, and you control the account that processes the information you authorize.

[Read the privacy policy →](/privacy)

### Local by default

Keep using the quiz lock without enabling progress sharing or connecting an AI agent.

### Minimized progress sharing

Optional sync uses a UUID capability token. It grants access, so protect it as a secret. A UUID does not guarantee anonymity.

### Your provider, your settings

Your AI provider has its own terms, data handling and account controls. Check them before connecting.

---

<!-- free -->

06 / Forever free

## Free for families.

The Android app is free forever, with no ads or in-app purchases. Optional external AI subscriptions are separate.

QuizGate is a Clevertree LLC project. The goal is one umbrella nonprofit that can later steward QuizGate and related public-benefit projects. That nonprofit is not formed, and QuizGate is not a recognized charity.

[Read our mission →](/mission)

The Android app

$0 / forever

✓ No ads  
✓ No in-app purchases  
✓ No required AI subscription

External AI costs are separate.

---

<!-- faq -->

07 / Questions

## Frequently asked questions.

How do I connect MCP?

Install QuizGate and turn on **Share anonymous progress** if you want cloud stats. Parent Admin is optional. To connect an agent: add https://api.quizgate.app/mcp, paste the standing instructions, give Device UUID + parent email, then paste the email 2FA code when the agent asks — that’s usually all. See [connection details](#connect). Exact setup varies by agent.

Is this remote control of the tablet?

No. QuizGate does not remotely control the Android device, screen, files or other apps. Share anonymous progress only sends a Device UUID–scoped anonymized stats feed so Parent Admin (and an optional agent you connect) can review learning and adjust curriculum / Hard lock settings. That is not MDM, screen sharing or device remote management.

What is a Bearer?

Your job is usually: paste instructions, then paste the email 2FA code when asked. If the agent stores a session token afterward, keep it in a vault — not in a public chat. The Device UUID scopes anonymized stats and curriculum settings; it is not a device-control credential.

What if I do nothing after installing?

The quiz lock works locally without enabling progress sharing or connecting an AI/SI account. You can set up the optional connection later if you choose — or never connect a bot and curate yourself.

What does the daily brief look like?

That brief comes from **your** bot (for example Grok or ChatGPT), or from you if you curate by hand — not from QuizGate staff. It might summarize available progress, suggest the next practice and flag a decision for you. See the [illustrative brief](#daily-brief) above. Exact format depends on your agent and instructions; scheduled curation is in testing.

Do I need an AI/SI subscription?

No. QuizGate’s Android app is free forever and does not sell AI/SI. Optional curation uses **your** favorite bot — or you. Many consumer bots offer free tiers with daily limits; light QuizGate curation usually fits those limits, so a totally free experience is available. Paid plans are optional; MCP and scheduling support still vary by provider.

Can I use Grok or ChatGPT?

Yes — those are examples of **your** AI/SI bots to try, not a Clevertree service. Confirm remote MCP, authentication and scheduling on your plan. Free tiers are often enough for this use; we do not guarantee every plan.

Can I change what the SI decides?

Yes. Parents keep the decisions and can override curation on the tablet or in Parent Admin.

Which devices are supported?

QuizGate is Android-first. This setup is for a child's Android tablet; no iOS support is promised.

Why say AI/SI — and prefer SI?

We introduce the idea as **AI/SI**, then prefer **SI** when a shorter term helps. See [Why we say SI](#why-si).

---

<!-- why-si -->

08 / Why we say SI

## AI/SI — then SI for short.

We write **AI/SI** so both common labels are visible. When we need the shorter term, we prefer **SI** (superintelligence / system intelligence) over AI alone — it names the class of technology more clearly than a catch-all “AI.”

### Clearer technology label

AI is a broad marketing umbrella. SI points at capable, goal-directed systems that can plan and act — which is closer to what parents actually plug into an MCP endpoint.

### The endpoint agent is up to you

For QuizGate, it does not matter whether that agent is SI, ordinary AI, or straight-up human intelligence — for example a parent who does the daily curation by hand. We make the lock, curricula and MCP possible. Who sits at the end of that pipe is your choice.

QuizGate does not require a Clevertree-hosted tutor or any particular intelligence. Connect Grok, ChatGPT, another SI, or skip the bot and curate yourself.

---

<!-- div -->

## Start with the tablet.

Connect your own AI/SI — or curate yourself — when you're ready.

[Get Android app →](#get-started)

---

<!-- footer -->

[QuizGate](#top)

By Clevertree LLC. Built for families.

[Privacy](/privacy) · [Curricula](/curricula) · [Mission](/mission) · [Pedagogy](/pedagogy) · [Support](/support) · [GitHub source](https://github.com/paradigm-threat/quizgate)
