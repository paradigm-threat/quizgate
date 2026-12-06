# Accessibility & visual contrast

QuizGate must stay readable for kids and parents in **light and dark** OS themes.
Invisible Home/Back, pale Skip, or light-on-white Setup rows are product bugs.

## What we automate (CI)

| Gate | Like (web) | What it catches |
|------|------------|-----------------|
| `tests/UiContrastTest.java` | **axe / ally** color rules | WCAG AA contrast for named text/control pairs in `values/` + `values-night/` |
| `QuizUiScaleTest` | layout overflow | Controls clipped / un-tappable |
| `ScreenLockPolicyTest` | behavior | Sleep/wake without forced wake |

Run with the rest of the suite:

```bash
./scripts/run_regression.sh
```

Add new kid-facing color pairs to `UiContrastCatalog.requiredPairs()` when you
introduce chrome. Surfaces used in drawables must be `@color/surface_*` so the
catalog and XML cannot drift.

## What to run on a device (manual)

Google’s **Accessibility Scanner** (Play Store) is the closest Android analog to
browser axe DevTools. After UI changes:

1. Install Accessibility Scanner.
2. Open QuizGate quiz + Parents (Setup) in **light** and **dark** OS themes.
3. Scan — fix any contrast / touch-target findings on Skip, digit keys, stats, Setup rows.

Espresso `AccessibilityChecks` / Compose accessibility validators are the
instrumented equivalent; this repo’s APK build is intentionally lightweight, so
the JVM contrast catalog is the CI stand-in.

## Theme rules

- App follows **OS night mode** (`values` / `values-night`).
- Light: `windowLightNavigationBar` + darker `system_bar` so OEM nav icons stay visible.
- Dark: light icons on near-black bars; Setup/stats cards use dark surfaces (never white rows with light text).
- Never hardcode `#FFFFFF` labels on cream fills — use `@color/header` / `@color/on_accent`.

## Never force-stop QuizGate

`adb shell am force-stop net.clevertree.quizgate` (and Settings → Force stop)
clears `ENABLED_ACCESSIBILITY_SERVICES` on Samsung One UI. That disarms Hard
locks until Accessibility is turned back on. **Agents must never force-stop**
this package — see `AGENTS.md`.

Use `adb install -r`, `am start` / `am start -W`, or navigate away (Setup /
Home) instead. Do not “refresh” the process with force-stop.

Legacy scripts that still force-stop (e.g. older `e2e_phone.sh` paths) **must**
call `SERIAL=<id> ./scripts/ensure_a11y.sh` (or `enable_a11y`) immediately after
and confirm the service is bound before leaving the device. New scripts must
not add force-stop.
