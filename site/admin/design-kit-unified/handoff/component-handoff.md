# QuizGate — shared component handoff

Use the same semantic variables, type roles and state vocabulary on Android and web. The PDF contains the visual examples; this inventory adds implementation-independent behavior notes. This is not production code or an implementation contract.

| Component | Shared variants / intent | Android Material divergence | Web divergence |
|---|---|---|---|
| Primary button | Default, pressed, disabled with reason, saving | Filled Material button, 48 dp target | Native button, keyboard focus, 44 px target |
| Secondary / text action | Cancel, retry, copy, open | Material outlined/text buttons, native intents | Outlined button or semantic navigation link |
| Text field | Empty, filled, focused, invalid, read-only | Material text field, email IME, native keyboard | Persistent labels, paste, input autocomplete appropriate to field |
| Switch | Off, on, pending, unavailable | Native switch; entire labeled row opens consent review | Not needed for web remote enrollment; tablet only |
| Section navigation | Summary, selected, blocked, changed | List-detail on expanded width; stack navigation on phone | Page hierarchy and disclosure sections |
| Status | On/off, armed/blocked, recent/stale/unknown, linked | Local live grant state when available | Last-reported only with timestamp; explicit unknown |
| Grant checklist | Ready, required, review, unavailable, not needed | Native Settings handoff and re-check on resume | Read-only device care; no grant changes |
| Choice controls | Single-select, multiple-select, selected, disabled | Material radio/checkbox and native time picker | Semantic radio/checkbox/select; no invented values |
| KPI card | Value, period, definition, unavailable | Not required on Setup home | Four cards; 2x2 or stacked on mobile |
| Chart frame | Data, zero, missing, loading, error | Not required on Setup | Stacked bars, accessible daily table, range and units |
| Care tip | Informational, caution, actionable | Lightweight contextual note and direct grant action | Device family-specific care panel, selector and local nickname |
| Disclosure | Collapsed, expanded | Material list row / expandable panel | Native disclosure button with aria-expanded and focus preservation |
| Feedback | Saving, success, retry, invalid | Snackbar for copy, inline failure for form; system accessibility announcements | Inline status + live region, error summary where needed |
| Consent review | Off/on, confirmation, disable review | Explicit local consent, no prechecked boxes | Educational copy and read-only consent status only |
| OTP field | Empty, invalid, pending, expired | Not used in tablet Setup | Single field, paste, OTP autofill where supported; generic failure |
| Override review | Empty/no change, queued, applied, not applied | Show actual local state; conflict handling must be validated | Review diff only; never assume queued equals applied |
| Advanced preferences | Collapsed, Auto / Performance / Slim | Local native radio group | Raw JSON collapsed, scoped, masked and read-only |

## Responsive constraints
- Compact Android phone: 16 dp gutters, one-column scrolling, 48 dp minimum touch targets; primary action near bottom, respect system bars and keyboard insets.
- Medium 600–839 dp: one column with comfortable max width; optional two-column card summaries if content remains readable.
- Expanded Android 840 dp and above: section rail plus detail pane; preserve navigation and focus during rotation.
- Web: 1200 px max content width, 32 px desktop / 16 px mobile gutters; 12-column desktop grid; chart 8 columns and care 4; narrow screens stack chart then care. At 320 px and 200% zoom, no horizontal page overflow.
- Use three motion treatments only: press feedback (120 ms), disclosure (180 ms), chart update (180 ms). Reduce or remove movement when requested by platform.
- Typography: preserve Noto Serif Display + Lato from v1; Fraunces and Atkinson Hyperlegible are alternative brand-compatible choices, not a new brand. Body 16 px/sp, small 14, labels 14 bold; Android text follows system font scaling. Display headings may be used on screen titles; controls use body type.

## Suggested Figma pages
00 Read me and product boundaries; 01 Foundations and variables; 02 Shared components (semantic variants plus Android/Web collections); 03 Tablet Setup (phone, medium, expanded, permissions and remote state flows); 04 Web Admin (desktop/mobile gate, OTP, dashboard, disclosure and states); 05 Journey and content; 06 Review and accessibility checks. Use variant properties Platform, State, Size, and Content where appropriate. Keep the example data marked as illustrative. No editable Figma file is included in this ZIP.
