# QuizGate visual system — public site only

## Direction: calm authority

A warm off-white canvas, dark ink, evergreen actions and quiet mint surfaces make the product feel like a family utility rather than an AI startup. The dark green AI section is the narrative centerpiece after the hero. The artwork shows where the agent runs instead of suggesting a hosted tutor.

## Palette

| Token | Value | Role |
|---|---|---|
| Paper | #F7F6EF | Main background |
| Ink | #132D32 | Headlines and primary text |
| Muted | #496367 | Supporting text |
| Accent | #08665A | Buttons, links, emphasis |
| Accent hover | #064D44 | Interactive hover |
| Mint | #DDF0E5 | Light trust and CTA surfaces |
| White | #FFFFFF | Content cards |
| Line | #CEDBD4 | Decorative borders |
| Dark | #103D39 | Parent-owned AI section |
| On dark | #F5FAF5 | Dark section headline |
| On dark muted | #D0E8DE | Dark section body |
| Focus | #B34623 | Focus outline on light surfaces |

Use the semantic tokens in tokens.css / tokens.json. Line color is decorative, not the only indicator of actionable controls. No gradients or AI sparkles. Use simple line icons, one stroke weight, rounded joins. The proposed mark combines a gate and check; use existing QuizGate brand artwork instead if it is authoritative. No external assets or font downloads are needed.

## Type and space

System UI sans-serif, bold compact headings, 17px body and 1.6 line-height. Hero 43–62px desktop, 43–64px mobile. H2 31–48px; H3 22px. Use 12px labels and 13–15px supporting copy. Keep copy widths around 55–75 characters where possible. Spacing scale: 4, 8, 12, 16, 24, 32, 48, 64, 80, 112px. Max content width 1160px, gutters 20–72px, section padding 60–112px, radius 8–26px.

## Layout and components

- Header: logo at left, four anchor links, Parent Admin external link at right; on small screens place navigation in a second row. No JS menu required.
- Hero: split copy/illustration; single-column mobile; primary install CTA and secondary anchor CTA.
- Trust strip: three short claims; stack on mobile.
- Setup: three cards in desktop row, vertically stacked on mobile.
- AI modes: two dark cards with contrasting example blocks; stack on mobile.
- Learning: two-column content and simple conceptual loop; stack on mobile.
- Privacy: light mint background and three short principles, no technical essay.
- Free: compact price card with explicit external AI cost caveat; mission link.
- FAQ: native details/summary; keyboard-operable and no JS.
- Closing: install CTA, Admin and source links; footer with deep pages.

## Accessibility intent

Keep actual text as HTML rather than embedded in decorative imagery. The concept diagram has descriptive alternative text and duplicates key facts already in the hero. Use semantic landmarks and one H1. Maintain WCAG AA contrast targets (4.5:1 for normal text, 3:1 for large text and necessary visual control boundaries). Keep links distinguishable by underline or context; do not rely on color alone. Give controls visible focus, 48px primary buttons, and sufficient spacing. Keep mobile controls reachable without hover. Respect reduced-motion settings. Test with keyboard, screen readers, zoom and user-selected text sizes before deployment.
