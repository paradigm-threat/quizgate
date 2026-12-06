# QuizGate — shared parent content deck

Use the same four labels everywhere: **Share anonymous progress**, **Device UUID**, **Parent email**, **Parent Admin**. All sample copy is proposed, not a statement of verified production behavior. Use sentence case, plain words, and neutral progress language.

## Setup home and health

| Context | Copy |
|---|---|
| Intro | Set up learning, screen time, and device protection. Correct answers earn screen time. You're in control. |
| Armed | Hard lock is armed. Next lock window: {local time}. |
| Not armed | Hard lock is not armed. Review the required permissions to get ready. |
| Accessibility missing | Hard lock is blocked. Turn Accessibility back on for QuizGate before arming. |
| Recovery action | Open Accessibility settings |
| After returning | Open QuizGate once and check that Accessibility is on. |
| Pending quiz | A quiz is waiting. Open it when you are ready to leave Parents. |
| Pending action | Open pending quiz |
| Samsung note | Never Force stop QuizGate. On some Samsung One UI versions, this can interrupt or clear Accessibility. |

## Learning and time

- **Active curriculum:** Choose the questions your child practices.
- **Level:** Choose the difficulty that fits their learning today.
- **Mix packs:** Add practice from other selected topics.
- **Mix questions:** Choose the share of questions from your selected mix packs.
- **Auto level-up:** Let QuizGate increase difficulty when its learning rules are met.
- **Hints:** Allow hints when supported by the curriculum.
- **Browse example questions:** quizgate.app/curricula.
- **Quiz interval:** Time between scheduled quiz windows, in minutes.
- **Quiet hours:** Choose when scheduled quiz prompts should pause. Explain exact behavior before saving; validate against actual rules.
- **Time-earn cap:** Maximum screen time that can be earned in the stated period. Show the actual cap period and supported range.
- **Save:** Save learning / Save schedule.
- **Success:** Changes saved on this device.
- **Failure:** We could not save your changes. Check the highlighted fields and try again.

## Remote and privacy: on both surfaces

**Share anonymous progress** — Off by default. Choose to share daily quiz totals and limited device settings with Parent Admin. QuizGate still works locally without web access.

**Parent email** — Optional for sharing. Required to sign in to Parent Admin. Use the same email on the web.

**Device UUID** — A private code for this device (a capability token, not a Google account). Keep it private. Copy it and use it with your saved Parent email to sign in. Do not put either credential in the URL.

**What anonymized data is shared**
- Device UUID, a private device identifier.
- A protected verification value made from your registered email (peppered hash), if configured.
- Daily totals: right, wrong and skipped questions.
- Curriculum settings.
- Coarse device model or family only.
- Schedule flags, not a detailed activity trail.

**Never shared as progress data:** names, contacts, location, Wi-Fi network names (SSIDs), or question text. Browser nickname stays in that browser. These limited identifiers are pseudonymous, not a promise of absolute anonymity. Your email is used to deliver the sign-in code; verify email-processing, retention and delivery details before making more specific privacy promises. Health and sync indicators should use only the minimal fields required; confirm these are included in the final sharing contract.

**Web readiness checklist:** Sharing enabled; Parent email saved; Device UUID available to copy. When ready, Open Parent Admin on the web (admin.quizgate.app). If sharing is off or an email is missing, explain how to complete that step; never imply that the web can activate sharing.

| State | Copy |
|---|---|
| Email invalid | Enter an email like parent@example.com. |
| Saving | Saving remote settings… |
| Saved | Remote settings saved. |
| Save failed | Your changes were not confirmed. Check your connection and try again. |
| Copy success | Device UUID copied. Keep it private. |
| Disable review | Turn off sharing? New progress will stay on this device. Your local learning and schedule settings will not change. |

Before release, verify how disabling sharing revokes web sessions, queued changes and retained reports; disclose actual behavior and any deletion controls. Do not equate disabling with deleting prior records.

## Permissions

Present in this proposed order, with Ready / Required / Review / Not needed / Unavailable states. Block arming only for actual required grants. Accessibility must be required for Hard locks.

- **Exact alarms:** Schedule quiz windows at the intended time.
- **Notifications:** Show reminders and protection status.
- **Battery:** Reduce interruptions from battery restrictions.
- **Accessibility (required):** Lets QuizGate enforce Hard locks.
- **Overlay:** Display QuizGate over another app when needed.
- **Full-screen intent:** Show urgent lock prompts when supported.
- **Usage access:** Help identify app use for lock rules.

Open native Android Settings when the parent taps a grant row. Recheck on return. Avoid implying that all permissions are supported on all versions. If a grant is missing, explain the effect and the next step.

## Samsung Galaxy Tab A9+ (SM-X210)

- **Open QuizGate in the morning:** If the battery died overnight, power on the tablet and open QuizGate once.
- **Charge overnight when possible:** Use a suitable charger and keep the tablet ventilated.
- **Never Force stop QuizGate:** Samsung One UI can interrupt or clear the Accessibility service. Never present Force stop as routine troubleshooting.
- **Keep Accessibility on:** If it's off, open Android Accessibility settings, enable the QuizGate service, return to QuizGate and verify the status before arming.

## Web sign-in

**QuizGate** — Learning first. Screen time with purpose.

Check daily learning progress for your tablet. QuizGate is free, and you choose what to share.

1. Open QuizGate on your tablet. Go to Parents / Setup → Remote & privacy.
2. Enable Share anonymous progress and save your Parent email.
3. Copy Device UUID. Enter it here with the same Parent email.

**Sign in to your tablet** — Device UUID / Parent email / Send email code.

**Generic challenge:** If the details can be verified, we'll send a one-time code. Check your email. Never confirm whether a device or email is registered.

**Error:** We could not verify this sign-in. Check the details on your tablet and try again.

**OTP:** Verify your email / One-time code / Verify and continue / Resend code / Change UUID or email. Use a generic response and rate limiting for both recognized and unrecognized pairs.

## Web dashboard and optional overrides

- Waiting for first sync: Open QuizGate on the tablet and allow it to sync. Progress will appear when it arrives.
- Stale status: Last reported {time}. We cannot tell if Hard lock is active now. Check the tablet.
- Zero activity: The tablet reported zero questions for this period.
- Nickname (this browser): Choose a name to recognize your device. It stays in this browser.
- Device family: Detected / Selected / Unknown. Change the family to see relevant care tips; this does not change the tablet model.
- Optional settings overrides: Leave fields blank to keep tablet/device defaults. Review only the fields you want to change.
- Queued: Waiting for the tablet. Changes are not applied yet.
- Applied: Tablet confirmed the change at {time}.
- Not applied: Review local settings and try again if needed.
- Raw JSON (advanced): Technical details for this device; sensitive values are hidden. Keep collapsed and read-only.

## Review before release

Verify actual permission order and required grants, Samsung recovery behavior across One UI versions, supported curriculum/schedule values, cap period, status freshness, privacy data contract, email flow, session revocation, override conflicts, accessibility testing, and the exact definitions/time zone of rollups. Do not ship illustrative settings as defaults.
