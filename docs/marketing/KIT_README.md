# QuizGate public marketing redesign kit

**Creative direction:** Their screen time. Your AI. Your call.

This kit was created exclusively from the supplied brief. No live site browsing, network assets, current-provider verification or Parent Admin redesign was performed. The HTML/CSS is a lightweight reference template, not a framework or a replacement for existing app functionality.

## Start here

1. Open `preview/desktop-hero.png` and `preview/desktop-full.png`. Review `preview/mobile-full.png` and `preview/tablet-full.png` for responsive behavior.
2. Read `copy/home.md` for the copy and `copy/positioning.md` for claim boundaries.
3. Use `design/guide.md`, `design/tokens.css` and `design/tokens.json` to implement the layout and palette in your existing site. The logo is a proposed visual direction, not a claim about the current logo.
4. Copy the content and styles from `template/index.html` and `template/style.css` if useful. To preview locally, keep folder structure intact and open `template/index.html` in a browser. No build, JS or dependencies are required.
5. Resolve the three destination placeholders below before deployment. Publish OG art at `/assets/og-social.png`, and adjust stylesheet and asset URLs to your final public layout.

## Files

- `assets/`: original concept illustration, proposed logo/wordmark, favicon, Open Graph image; editable SVGs and PNG exports.
- `copy/`: full home copy, positioning, secondary page replacements/legal edit guidance, SEO metadata.
- `design/`: style guide and reusable tokens.
- `template/`: semantic single-page HTML/CSS reference, robots.txt and sitemap.xml draft.
- `preview/`: rendered full-page PNGs plus hero views. These are marketing mockups, not screenshots of the real site or Android app.

## Destination resolution (launch blockers)

| Marker | Resolve from existing site/repo |
|---|---|
| `__ANDROID_INSTALL_URL__` | Actual Android installation or release URL; no Play Store availability assumed |
| `__GITHUB_URL__` | Actual QuizGate source repository |
| `__CURRICULA_URL__` | Existing curricula browser path |

Parent Admin uses the known URL `https://admin.quizgate.app/` and remains untouched. Existing `/privacy`, `/mission`, `/pedagogy`, and `/support` links are preserved. Verify their availability; add the real curricula URL to sitemap.xml after resolution.

## IA and migration

Public home `/` is one coherent scroll: hero → #how → #your-ai → #learning → #privacy → #free → FAQ → #get-started. Use ordinary anchor links; no client-side router is necessary. Keep `/privacy` and the curricula browser as deep routes. Keep mission/pedagogy/support as short references if needed, otherwise consider redirecting consolidated routes to the equivalent home section after link and index review. Do not put hashes or redirects in the sitemap. Existing anchor inventory should be checked for inbound links; preserve useful legacy anchors as aliases or update inbound links. Drop the competing top-level Choice, Similar tools, SI essay, Brand and Source nav items; source remains a footer link. Do not modify admin routes, UI, auth, flows or charts.

## Before publishing

- Confirm the actual installation, repository and curricula URLs; replace all placeholders.
- Confirm pricing/testing language against the actual current setup; do not imply any named provider/plan supports MCP plus schedules without testing. Keep $8/month as a test setup, not a QuizGate charge or a universal provider price.
- Verify actual public privacy disclosures and legal status; do not replace the policy wholesale from this brief. The `/support` description was truncated in the supplied inventory, so retain verified support contacts and policy details.
- Confirm brand mark choice; the custom mark is optional and does not alter the app's existing identity.
- Verify canonical URL, OG asset path, sitemap, robots, deep-route status, historical anchor links, and responsive behavior. Preserve real legal text and curriculum browser functionality.
- Run full accessibility, keyboard, screen-reader and zoom testing; the kit targets WCAG AA but is not a formal certification.
- Make no changes to admin.quizgate.app.

## SEO notes

The HTML has a single H1, descriptive H2s, semantic landmarks, crawlable links, canonical URL, description and Open Graph/Twitter card metadata. The site is static and indexable without client JavaScript. Only index actual public canonical pages. The sitemap draft contains known paths from the brief, not guessed paths or the separate Admin host. No fabricated ratings, testimonials, app-store badges or structured-data claims.

## Integration status (repo)

- Android install: `https://github.com/paradigm-threat/quizgate/releases`
- GitHub source: `https://github.com/paradigm-threat/quizgate`
- MCP Bearer: Parent Admin session token after OTP + Keep signed in — **not** the Device UUID.
- Public home integrated under `site/index.html` + `site/css/marketing.css`.
