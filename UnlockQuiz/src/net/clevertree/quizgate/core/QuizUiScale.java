package net.clevertree.quizgate.core;

/**
 * Resolution-aware quiz chrome sizing with a hard fit guarantee: estimated
 * chrome height must stay inside the usable viewport (screen minus stats
 * reserve). Control scale (digit pad / tiles) stays mild; question text can
 * grow up to {@link #TEXT_MULT}× relative to controls, then shrinks if needed
 * so nothing clips. Never grow into clipping. Interactive controls stay at or
 * above {@link #MIN_TOUCH_DP} on supported viewports.
 */
public final class QuizUiScale {

    public static final float REF_SHORTEST_DP = 360f;
    /** Prefer not to go below this when the viewport still has room. */
    public static final float SOFT_MIN_SCALE = 0.72f;
    /** Absolute floor for extreme short screens (fit still wins above this). */
    public static final float HARD_MIN_SCALE = 0.45f;
    /** Alias used by older call sites; equals {@link #SOFT_MIN_SCALE}. */
    public static final float MIN_SCALE = SOFT_MIN_SCALE;
    /** Soft desire cap — never chase large empty space if it risks overflow. */
    public static final float MAX_SCALE = 1.12f;
    /**
     * Question / prompt text target vs control scale (header, spoken, symbolic,
     * digit answer, Yes/No labels). Digit-pad key glyphs stay at
     * control scale. Fit may shrink text below this so chrome never clips.
     */
    public static final float TEXT_MULT = 2f;
    /** Side inset so keys never kiss the screen edge (visible + tappable). */
    public static final float MIN_COLUMN_FRACTION = 0.88f;
    public static final float MAX_COLUMN_FRACTION = 0.92f;
    /** Headroom under stats / system edges; fit always wins over enlarge. */
    public static final float FIT_SLACK = 0.98f;
    /** Minimum tappable control height (dp) after scale. */
    public static final float MIN_TOUCH_DP = 40f;
    /** Usable height (dp) at/above which fit+clickable are both required. */
    public static final float SUPPORTED_USABLE_DP = 300f;

    /** Base control heights (dp) before scale — must match QuizActivity builders. */
    public static final int BASE_KEY_DP = 60;
    public static final int BASE_KEY_COMPACT_DP = 48;
    /** Legacy; Skip control removed — carousel arrows are overlays, not column chrome. */
    public static final int BASE_SKIP_DP = 0;
    public static final int BASE_CHOICE_DP = 68;
    public static final int BASE_CHOICE_COMPACT_DP = 56;
    /** Cap for 2×2 MC grid tiles (dp before scale) — avoids half-width blow-up on tablets. */
    public static final int BASE_GRID_TILE_DP = 112;
    /** Compact must stay ≤ digit-pad chrome so scaleToFit does not shrink under touch floor. */
    public static final int BASE_GRID_TILE_COMPACT_DP = 80;
    public static final int BASE_TF_DP = 96;
    public static final int BASE_TF_COMPACT_DP = 72;

    /** Control scale (pad/tiles) + text scale (prompts) that fit the viewport. */
    public static final class Scales {
        public final float control;
        public final float text;

        public Scales(float control, float text) {
            this.control = control;
            this.text = text;
        }
    }

    private QuizUiScale() {}

    public static float densityOrOne(float density) {
        return density > 0.01f ? density : 1f;
    }

    /** Landscape or short portrait → compact chrome (leaner text, shorter keys). */
    public static boolean useCompactChrome(int widthPx, int heightPx, float density) {
        float d = densityOrOne(density);
        return widthPx > heightPx || (heightPx / d) < 640f;
    }

    /**
     * Desired scale from shortest side (mild). Prefer
     * {@link #scaleToFit} so content never clips.
     */
    public static float scaleFor(int widthPx, int heightPx, float density) {
        float d = densityOrOne(density);
        float wDp = widthPx / d;
        float hDp = heightPx / d;
        float shortest = Math.min(wDp, hDp);
        if (shortest <= 0f) return 1f;
        float raw = shortest / REF_SHORTEST_DP;
        // Map 360→1.0, 800→~1.12 capped — no more 1.85× blow-ups.
        float mild = 1f + (raw - 1f) * 0.25f;
        return clamp(mild, 1f, MAX_SCALE);
    }

    /**
     * Control scale that fits 1× question text + pad/tiles (legacy single-scale
     * path). Digit pad stays on this scale so key size does not jump when prompt
     * text is boosted.
     */
    public static float scaleToFit(int widthPx, int heightPx, float density,
                                   int statsReservePx) {
        return scalesToFit(widthPx, heightPx, density, statsReservePx).control;
    }

    /**
     * Dual scale: controls (pad) keep today's fit; question text targets
     * {@link #TEXT_MULT}× that size, then caps to remaining viewport height so
     * nothing clips.
     */
    public static Scales scalesToFit(int widthPx, int heightPx, float density,
                                     int statsReservePx) {
        boolean compact = useCompactChrome(widthPx, heightPx, density);
        float desire = scaleFor(widthPx, heightPx, density);
        float d = densityOrOne(density);
        float usablePx = Math.max(1f, heightPx - Math.max(0, statsReservePx));
        float usableDp = usablePx / d;
        float control = fitControlScale(desire, usableDp, compact);
        // At least TEXT_MULT× when the viewport allows; otherwise grow to fill
        // remaining height (tablet max-out) without exceeding the fit budget.
        float textFloor = control * TEXT_MULT;
        float text = fitTextScale(control, /* desire fill */ 8f, usableDp, compact);
        if (text < textFloor && fitsDual(control, textFloor, usableDp, compact)) {
            text = textFloor;
        }
        return new Scales(control, text);
    }

    private static float fitControlScale(float desire, float usableDp, boolean compact) {
        if (fitsUsableHeightLegacy(desire, usableDp, compact)) {
            return desire;
        }
        float lo = HARD_MIN_SCALE;
        float hi = desire;
        float best = HARD_MIN_SCALE;
        for (int i = 0; i < 28; i++) {
            float mid = (lo + hi) * 0.5f;
            if (estimateWorstChromeDpLegacy(mid, compact) <= usableDp * FIT_SLACK) {
                best = mid;
                lo = mid;
            } else {
                hi = mid;
            }
        }
        if (best < SOFT_MIN_SCALE
                && fitsUsableHeightLegacy(SOFT_MIN_SCALE, usableDp, compact)) {
            best = SOFT_MIN_SCALE;
        }
        if (!fitsUsableHeightLegacy(best, usableDp, compact)) {
            float chrome1 = estimateWorstChromeDpLegacy(1f, compact);
            if (chrome1 > 0.01f) {
                best = (usableDp * FIT_SLACK) / Math.max(chrome1, 0.01f);
            }
        }
        return clamp(best, 0.01f, MAX_SCALE);
    }

    /**
     * Largest text scale ≤ desire that still fits with controls fixed at
     * {@code controlScale}.
     */
    private static float fitTextScale(float controlScale, float textDesire,
                                      float usableDp, boolean compact) {
        float desire = Math.max(0.01f, textDesire);
        if (fitsDual(controlScale, desire, usableDp, compact)) {
            return desire;
        }
        float lo = HARD_MIN_SCALE;
        float hi = desire;
        float best = Math.min(desire, controlScale);
        for (int i = 0; i < 28; i++) {
            float mid = (lo + hi) * 0.5f;
            if (fitsDual(controlScale, mid, usableDp, compact)) {
                best = mid;
                lo = mid;
            } else {
                hi = mid;
            }
        }
        if (!fitsDual(controlScale, best, usableDp, compact)) {
            float controlChrome = estimateControlChromeDp(controlScale, compact);
            // Pad-path digit answer scales with text; include it in the unit text stack.
            float text1 = estimatePromptLinesDp(1f, compact) + (compact ? 34f : 48f);
            float budget = usableDp * FIT_SLACK - controlChrome;
            if (text1 > 0.01f && budget > 0f) {
                best = budget / text1;
            } else {
                best = HARD_MIN_SCALE;
            }
        }
        return clamp(best, 0.01f, desire);
    }

    private static boolean fitsDual(float controlScale, float textScale,
                                    float usableDp, boolean compact) {
        if (usableDp <= 0f) return false;
        return estimateWorstChromeDp(controlScale, textScale, compact)
                <= usableDp * FIT_SLACK;
    }

    /** Portrait (roomy) worst-case chrome at a single shared scale (1× text). */
    public static float estimateWorstChromeDp(float scale) {
        return estimateWorstChromeDpLegacy(scale, false);
    }

    /**
     * Approximate vertical budget (dp) for the tallest ask path at one shared
     * scale (controls + 1× text). Used for control fit / legacy callers.
     */
    public static float estimateWorstChromeDp(float scale, boolean compact) {
        return estimateWorstChromeDpLegacy(scale, compact);
    }

    /** Dual-scale worst-case chrome (text prompts + control pad/tiles). */
    public static float estimateWorstChromeDp(float controlScale, float textScale,
                                              boolean compact) {
        float digit = estimateDigitPadChromeDp(controlScale, textScale, compact);
        float grid = estimateChoiceGridChromeDp(controlScale, textScale, compact);
        float tf = estimateTrueFalseChromeDp(controlScale, textScale, compact);
        return Math.max(digit, Math.max(grid, tf));
    }

    private static float estimateWorstChromeDpLegacy(float scale, boolean compact) {
        return estimateWorstChromeDp(scale, scale, compact);
    }

    /**
     * Prompt lines only (header + spoken + symbolic + gaps).
     * Digit-answer is pad-path only.
     */
    public static float estimatePromptLinesDp(float textScale, boolean compact) {
        float s = Math.max(0.01f, textScale);
        if (compact) {
            return 20f * s + 22f * s + 24f * s + 10f * s;
        }
        return 32f * s + 36f * s + 44f * s + 24f * s;
    }

    /**
     * Tallest control-only stack (pad / 2×2 grid / T/F) at control scale.
     */
    public static float estimateControlChromeDp(float controlScale, boolean compact) {
        float s = Math.max(0.01f, controlScale);
        float skip = BASE_SKIP_DP * s;
        float digit;
        float grid;
        float tf;
        if (compact) {
            float keyH = BASE_KEY_COMPACT_DP * s;
            float keyMargin = 1f * s;
            digit = 4f * (keyH + 2f * keyMargin);
            float tile = BASE_GRID_TILE_COMPACT_DP * s;
            float tileGap = 6f * s;
            grid = 2f * (tile + 2f * tileGap) + 28f * s;
            tf = BASE_TF_COMPACT_DP * s;
        } else {
            float keyH = BASE_KEY_DP * s;
            float keyMargin = 4f * s;
            digit = 4f * (keyH + 2f * keyMargin);
            float tile = BASE_GRID_TILE_DP * s;
            float tileGap = 8f * s;
            grid = 2f * (tile + 2f * tileGap) + 28f * s;
            tf = BASE_TF_DP * s;
        }
        return Math.max(digit, Math.max(grid, tf)) + skip;
    }

    /** Digit-pad path: prompts + digit answer + 4-row pad + skip. */
    public static float estimateDigitPadChromeDp(float scale, boolean compact) {
        return estimateDigitPadChromeDp(scale, scale, compact);
    }

    public static float estimateDigitPadChromeDp(float controlScale, float textScale,
                                                 boolean compact) {
        float c = Math.max(0.01f, controlScale);
        float t = Math.max(0.01f, textScale);
        float digitAns = (compact ? 34f : 48f) * t;
        float keyH = (compact ? BASE_KEY_COMPACT_DP : BASE_KEY_DP) * c;
        float keyMargin = (compact ? 1f : 4f) * c;
        float pad = 4f * (keyH + 2f * keyMargin);
        float skip = BASE_SKIP_DP * c;
        // Compact single-scale total used gaps=6; promptLines uses 10 → adj -4.
        float gapAdj = compact ? -4f * Math.min(c, t) : 8f * Math.min(c, t);
        return estimatePromptLinesDp(textScale, compact) + digitAns + pad + skip + gapAdj;
    }

    /** L0 2×2 MC grid: prompts + two tile rows (+ hint blocks) + skip. */
    public static float estimateChoiceGridChromeDp(float scale, boolean compact) {
        return estimateChoiceGridChromeDp(scale, scale, compact);
    }

    public static float estimateChoiceGridChromeDp(float controlScale, float textScale,
                                                   boolean compact) {
        float c = Math.max(0.01f, controlScale);
        float tile = (compact ? BASE_GRID_TILE_COMPACT_DP : BASE_GRID_TILE_DP) * c;
        float tileGap = (compact ? 6f : 8f) * c;
        float grid = 2f * (tile + 2f * tileGap);
        float blocks = 28f * c;
        float skip = BASE_SKIP_DP * c;
        return estimatePromptLinesDp(textScale, compact) + grid + blocks + skip;
    }

    public static float estimateTrueFalseChromeDp(float scale, boolean compact) {
        return estimateTrueFalseChromeDp(scale, scale, compact);
    }

    public static float estimateTrueFalseChromeDp(float controlScale, float textScale,
                                                  boolean compact) {
        float c = Math.max(0.01f, controlScale);
        float t = Math.max(0.01f, textScale);
        float tf = (compact ? BASE_TF_COMPACT_DP : BASE_TF_DP) * c;
        float skip = BASE_SKIP_DP * c;
        float gapAdj = compact ? 0f : 4f * Math.min(c, t);
        return estimatePromptLinesDp(textScale, compact) + tf + skip + gapAdj;
    }

    public static boolean fitsUsableHeight(float scale, float usableHeightDp) {
        return fitsUsableHeight(scale, usableHeightDp, false);
    }

    public static boolean fitsUsableHeight(float scale, float usableHeightDp,
                                          boolean compact) {
        return fitsUsableHeightLegacy(scale, usableHeightDp, compact);
    }

    /** Dual-scale fit check (prompt text + controls). */
    public static boolean fitsUsableHeight(float controlScale, float textScale,
                                           float usableHeightDp, boolean compact) {
        return fitsDual(controlScale, textScale, usableHeightDp, compact);
    }

    private static boolean fitsUsableHeightLegacy(float scale, float usableHeightDp,
                                                  boolean compact) {
        if (usableHeightDp <= 0f) return false;
        return estimateWorstChromeDpLegacy(scale, compact) <= usableHeightDp * FIT_SLACK;
    }

    /** Control height in dp after scale (pre-density). */
    public static float controlHeightDp(int baseDp, float scale) {
        return baseDp * Math.max(0.01f, scale);
    }

    /**
     * True when digit keys, row-choice, 2×2 grid tiles, and T/F controls
     * all meet {@link #MIN_TOUCH_DP} at this scale.
     */
    public static boolean controlsFullyClickable(float scale, boolean compact) {
        float key = controlHeightDp(compact ? BASE_KEY_COMPACT_DP : BASE_KEY_DP, scale);
        float choice = controlHeightDp(
                compact ? BASE_CHOICE_COMPACT_DP : BASE_CHOICE_DP, scale);
        float grid = controlHeightDp(
                compact ? BASE_GRID_TILE_COMPACT_DP : BASE_GRID_TILE_DP, scale);
        float tf = controlHeightDp(compact ? BASE_TF_COMPACT_DP : BASE_TF_DP, scale);
        return key >= MIN_TOUCH_DP - 0.01f
                && choice >= MIN_TOUCH_DP - 0.01f
                && grid >= MIN_TOUCH_DP - 0.01f
                && tf >= MIN_TOUCH_DP - 0.01f;
    }

    /**
     * Pixel size for one 2×2 grid tile: capped base, never wider than half the
     * choice column (minus gap), never below {@link #MIN_TOUCH_DP} when possible.
     */
    public static int gridTilePx(int columnWidthPx, float scale, float density,
                                 boolean compact) {
        float d = densityOrOne(density);
        int base = scaledDp(compact ? BASE_GRID_TILE_COMPACT_DP : BASE_GRID_TILE_DP,
                scale, d);
        int gap = scaledDp(compact ? 6 : 8, scale, d);
        int half = Math.max(1, columnWidthPx / 2 - gap);
        int tile = Math.min(base, half);
        int minPx = Math.round(MIN_TOUCH_DP * d);
        if (tile < minPx && half >= minPx) tile = minPx;
        return Math.max(1, tile);
    }

    /**
     * Supported viewport: enough usable height that fit and clickable are both
     * required. Tiny / exotic sizes must still fit (no clip) but may dip under
     * the soft touch floor.
     */
    public static boolean isSupportedViewport(float usableHeightDp) {
        return usableHeightDp >= SUPPORTED_USABLE_DP;
    }

    public static float columnWidthFraction(float scale) {
        float s = clamp(scale, 0.01f, MAX_SCALE);
        float t = (s - HARD_MIN_SCALE) / (MAX_SCALE - HARD_MIN_SCALE);
        if (t < 0f) t = 0f;
        if (t > 1f) t = 1f;
        return MIN_COLUMN_FRACTION + t * (MAX_COLUMN_FRACTION - MIN_COLUMN_FRACTION);
    }

    public static int columnWidthPx(int screenWidthPx, float scale) {
        if (screenWidthPx <= 0) return 0;
        float frac = columnWidthFraction(scale);
        return Math.max(1, Math.round(screenWidthPx * frac));
    }

    public static float sp(float baseSp, float scale) {
        return baseSp * Math.max(0.01f, scale);
    }

    /**
     * Approximate horizontal fit without Android Paint (JVM-safe): assume ~0.6em
     * average glyph width. Callers with a real Paint may tighten further.
     */
    public static float spFitWidthApprox(float desiredSp, int maxWidthPx,
                                         float density, int charCount) {
        float sp = Math.max(8f, desiredSp);
        if (maxWidthPx <= 0 || charCount <= 0) return sp;
        float d = densityOrOne(density);
        float approxPx = charCount * sp * d * 0.62f;
        if (approxPx <= maxWidthPx) return sp;
        float fitted = maxWidthPx / (charCount * d * 0.62f);
        return clamp(fitted, 8f, sp);
    }

    public static int scaledDp(int baseDp, float scale, float density) {
        float d = densityOrOne(density);
        float s = Math.max(0.01f, scale);
        return Math.max(1, Math.round(baseDp * s * d));
    }

    public static float clamp(float v, float min, float max) {
        return Math.max(min, Math.min(max, v));
    }
}
