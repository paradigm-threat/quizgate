# Homepage copy v2 — proposed, not signed off

The HTML is the layout reference. Section IDs below are implementation notes. URL placeholders are unresolved.

---

<!-- header -->

[QuizGate](#top) · [Your AI](#your-ai) · [Get started](#get-started) · [Learning](#learning) · [Privacy](#privacy)

---

<!-- hero -->

Parent-owned AI · QuizGate MCP

# Their screen time. Your AI. Your call.

**Run your own curation bot for your child's learning.** Connect your chosen AI agent to QuizGate's MCP endpoint to chat about progress, readiness and curriculum whenever you like.

Or schedule daily curation and short parent reports (in testing). The free Android Hard quiz lock makes practice earn screen time. You own the AI account and keep every decision.

[Get Android app →](#get-started)

Forever-free Android app · No ads · No in-app purchases

Concept diagram · not app screenshots

---

<!-- trust strip -->

Your AI subscription · Local-first by default · Override anytime

---

<!-- your-ai -->

01 / Your AI, your account

## Two ways to guide learning.

QuizGate supplies the lock, signed curricula and Model Context Protocol (MCP) endpoint. You choose and run the agent under your own account, not a Clevertree-hosted tutor.

On demand

### Ask whenever you want.

Talk with your agent about the child's progress, readiness and what to practice next.

“What is going well, and what should we practice next?”

Scheduled · in testing

### Make the daily review a routine.

On a compatible agent, schedule daily curriculum curation and a short parent brief. Review its decisions and change them whenever you need to.

“Each morning, review progress, curate the next practice and give me a short brief.”

Bring your own subscription. An approximately $8/month consumer AI setup is an example being tested, not a QuizGate fee or a guaranteed provider price. Grok, ChatGPT and other MCP agents are examples to evaluate; remote MCP, Bearer authentication and scheduling support vary by plan and provider. A parent or authorized volunteer may curate one device or many with one compatible account, subject to family authorization and provider limits.

---

<!-- get-started -->

02 / Get started

## From tablet to your own bot.

Five steps to connect. Prefer to keep the quiz lock local? Stop after installing and setting it up.

1. ### Install QuizGate

   Install the free Android app on your child's tablet and set up the Hard quiz lock.

   [Get Android app →](https://github.com/paradigm-threat/quizgate/releases)
2. ### Enable sharing

   On the tablet, enable remote management, save your parent email and copy the Device UUID. Keep the UUID secret — you need it to sign in to Parent Admin.
3. ### Sign in to Parent Admin

   Open [admin.quizgate.app](https://admin.quizgate.app/), sign in with Device UUID + parent email + the email code, then choose “Keep me signed in on this secure computer” on your trusted device.
4. ### Add MCP to your agent

   Use the endpoint and Bearer authentication in your agent's connection settings. The Bearer is your Parent Admin session token — not the Device UUID. Store it in the agent's vault if supported.

   [Connect your bot →](#connect)
5. ### Chat or schedule

   Ask about learning anytime, or try a daily curation and brief schedule around 13:00 UTC (morning in many North American time zones). Choose the time that suits your family.

   Scheduled · in testing

Connection details

## Connect your bot.

In a compatible AI agent you control, add a remote MCP connection with Bearer authentication.

MCP endpoint

`https://api.quizgate.app/mcp` **Copy URL**

---

**Authentication: Bearer**

Parent Admin session token → Bearer credential  
After OTP sign-in with “Keep me signed in”  
Vault or secret storage preferred

The Bearer is the Parent Admin session token — not the Device UUID. Treat it as a secret. Never paste it into a chat prompt, public report or screenshot.

Use the agent's credential field, not this website. Connection settings and support vary. Do not include “Bearer” twice if your agent adds it automatically. Rotate by signing out of Parent Admin, signing in again, and updating the connector.

---

**You're in control.** Review or override curation in Parent Admin or on the tablet.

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

QuizGate is a Clevertree LLC project. A future QuizGate Educational Foundation and nonprofit status are goals, not current status.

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

Install QuizGate, enable remote management with your parent email, copy the Device UUID and sign in to Parent Admin (UUID + email + code, with Keep signed in). In a compatible agent, add https://api.quizgate.app/mcp and configure Bearer authentication with your Parent Admin session token — not the Device UUID — in its secure credential field or vault. See [connection details](#connect). Exact setup varies by agent.

What is a Bearer?

Bearer authentication uses a secret credential to authorize access. For QuizGate MCP, use the Parent Admin session token you get after OTP sign-in with “Keep me signed in.” The Device UUID is for signing in and scoping tools to your tablet — it is not the Bearer. Anyone with an accepted session token may access authorized device data. Keep it in a vault where supported, not in a chat prompt or shared document.

What if I do nothing after installing?

The quiz lock works locally without enabling progress sharing or connecting an AI account. You can set up the optional connection later if you choose.

What does the daily brief look like?

It might summarize available progress, suggest the next practice and flag a decision for you. See the [illustrative brief](#daily-brief) above. The exact report depends on your agent and instructions; scheduled curation and reporting are in testing.

Do I need an AI subscription?

No. QuizGate's Android app is free forever. A compatible AI account is needed only for the optional agent connection; provider charges and plan capabilities vary.

Can I use Grok or ChatGPT?

They are examples of consumer AI agents to evaluate, not a compatibility guarantee. Confirm remote MCP, Bearer authentication and scheduling support on your particular plan before subscribing.

Can I change what the AI decides?

Yes. Parents keep the decisions and can override curation on the tablet or in Parent Admin.

Which devices are supported?

QuizGate is Android-first. This setup is for a child's Android tablet; no iOS support is promised.

---

<!-- div -->

## Start with the tablet.

Connect your own bot when you're ready.

[Get Android app →](#get-started)

---

<!-- footer -->

[QuizGate](#top)

By Clevertree LLC. Built for families.

[Privacy](/privacy) · [Curricula](/curricula) · [Mission](/mission) · [Pedagogy](/pedagogy) · [Support](/support) · [GitHub source](https://github.com/paradigm-threat/quizgate)
