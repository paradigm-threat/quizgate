# Secondary content and legacy cleanup

These are compact reference pages, not competing marketing stories. Keep the existing routes if useful, or redirect mission/pedagogy to the relevant home sections after verifying inbound links. Privacy and the curricula browser should stay addressable. Do not change admin.quizgate.app.

## `/mission` — proposed replacement

**Title:** Our mission | QuizGate

# Free learning tools for families

QuizGate is a Clevertree LLC project built around a simple idea: learning should be part of a child's everyday screen-time routine, and parents should remain in control.

The Android app is free forever, without ads or in-app purchases. QuizGate provides the quiz lock, signed curriculum packs and an optional MCP connection. Families can choose and operate their own AI agents; they do not need to buy an AI service from QuizGate.

## A future nonprofit

Clevertree LLC operates QuizGate now. The goal is one umbrella nonprofit, working name Clevertree Foundation, that can later steward QuizGate and related public-benefit projects. That is a future goal, not a claim that QuizGate is currently a recognized nonprofit or tax-exempt charity. Contributions to the LLC are not offered as tax-deductible charitable gifts.

## What we want to sustain

Our priorities are maintaining the free Android app, supporting curriculum quality, and maintaining the infrastructure that makes optional progress sync and parent-owned AI connections possible.

**Links:** Back to QuizGate (`/`), Explore the learning approach (`/pedagogy`), Share feedback (`/support`).

Editorial note: do not promise tax deductibility, a donation mechanism, foundation formation dates or funded AI access. Replace old metered-provider and hosted educational AI fundraising language. Verify the current legal entity and any real fundraising mechanism before enabling it.

## `/pedagogy` — proposed replacement

**Title:** How QuizGate teaches | QuizGate

# Practice earns screen time

QuizGate turns a child's Android screen-time routine into an opportunity to practice. The Hard quiz lock uses Android Accessibility to gate screen time behind a quiz session.

## Start with the right curriculum

Signed curriculum packs organize learning by age band and question format. Parents can review the available curricula and decide which practice belongs on their child's device.

## Repeat, review and adapt

The child practices and earns time. Parents can review learning progress and adjust the curriculum. With optional progress sync, a compatible agent under the parent's own AI account can help review readiness and curate future practice. Scheduled daily reviews and short parent reports are being tested.

The parent remains responsible for every decision and can override curation on the tablet or in Parent Admin.

**Links:** Browse curricula and questions (`/curricula`), Back to QuizGate (`/`), Parent Admin (`https://admin.quizgate.app/`).

Editorial note: never hardcode curriculum version numbers, question counts, age ranges or claims of demonstrated outcomes without a verified source. Preserve accurate existing explanations of age bands, formats and quiz behavior if they are still current.

## `/privacy` — public-facing summary and legal edit map

**Title:** Privacy | QuizGate

**Suggested introductory summary (not a substitute for the legal policy):**

QuizGate is local-first. The Android quiz lock can be used without connecting an AI agent. Optional pack downloads and optional Share anonymous progress are separate from the basic quiz-lock experience. Progress sharing uses a Device UUID and anonymized quiz rollups at api.quizgate.app for curriculum / lock review only — not Android device remote control. If you connect your own AI agent through the MCP endpoint, your chosen AI provider may process the information that you authorize it to access under that provider's own terms and settings. Treat the UUID as a secret. The Android app has no ads or in-app purchases.

**Required edits to the existing legal text (verify with the actual implementation before publishing):**

- Replace legacy hosted batch-job language with accurate descriptions of current processing. Do not imply that all hosted processing has been removed unless verified.
- Distinguish local quiz activity, curriculum downloads, optional anonymous/pseudonymous progress sync, the MCP endpoint and the parent's external AI provider. A UUID is not by itself proof of legal anonymization.
- Describe actual fields, purposes, access controls, retention, deletion/revocation and third-party disclosures, including child-data obligations, using verified facts. Do not invent any of them.
- Preserve accurate existing policy language and existing contact details. Set the revision date only when the legal update is approved.
- Avoid broad assurances such as "no data leaves your tablet," "100% private," or "your AI provider never trains on your data."

The source legal policy was not supplied. This is an editorial patch and summary, not a complete legally reviewed replacement.

## `/support` — proposed replacement introduction

**Title:** Support & feedback | QuizGate

# Help us make QuizGate better

Have a question about the Android quiz lock, a curriculum pack or connecting your own AI agent? We'd like to hear about your experience.

When reporting a problem, describe what you expected and what happened. Do not share a child's identifying information, progress records or capability token in public feedback.

**Links:** View source on GitHub (`https://github.com/paradigm-threat/quizgate`), Parent Admin (`https://admin.quizgate.app/`), Privacy (`/privacy`).

Keep the existing verified feedback route or contact method. The supplied support inventory ends mid-sentence ("feedback, not tax"), so do not infer additional support services, donation options or tax details. No donation CTA is proposed.

## Curricula browser

Leave existing functionality and actual URL unchanged. Link to it once in the learning section and in the footer. Suggested page heading if copy is being refreshed: **Browse curricula and questions**. Avoid static version labels unless derived from current pack metadata.
