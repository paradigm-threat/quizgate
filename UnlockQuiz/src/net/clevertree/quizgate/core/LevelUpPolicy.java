package net.clevertree.quizgate.core;

/**
 * Soft gates for advancing a curriculum <em>level</em> (not pack id).
 * Repo defaults; admin may override via profile settings. SI should adhere to
 * these thresholds but may withhold or advance with a documented exception.
 *
 * <ul>
 *   <li>{@link #DEFAULT_MIN_ACCURACY_PCT} — accuracy, per question when the day carries
 *       {@code first_try}/{@code missed} counters:
 *       {@code firstTry / (firstTry + missed)} (retries on one ask count once, not per tap).
 *       Legacy days without those counters fall back to {@code right / (right+wrong)} taps.</li>
 *   <li>{@link #DEFAULT_MIN_CORRECT} — absolute floor of correct answers</li>
 *   <li>Skips (default) — {@code skipped <= right + wrong} (more skips than
 *       answered → not ready). Admin may set {@code level_up_max_skip_pct}
 *       to use skipped/asked % instead.</li>
 * </ul>
 */
public final class LevelUpPolicy {
    public static final int DEFAULT_MIN_ACCURACY_PCT = 75;
    public static final int DEFAULT_MIN_CORRECT = 5;
    /**
     * Sentinel: use default skip rule {@code skipped <= right + wrong}.
     * Non-negative values mean max skipped/asked percent (admin override).
     */
    public static final int DEFAULT_MAX_SKIP_PCT = -1;

    /** Accuracy basis ids (mirrored in {@code levelUpPolicy.mjs}). */
    public static final String BASIS_QUESTION = "first_try_per_question";
    public static final String BASIS_TAPS = "right_over_taps";

    public static final int MIN_ACCURACY_PCT = 1;
    public static final int MAX_ACCURACY_PCT = 100;
    public static final int MIN_CORRECT = 1;
    public static final int MAX_CORRECT = 10_000;
    public static final int MIN_SKIP_PCT = 0;
    public static final int MAX_SKIP_PCT = 100;

    private LevelUpPolicy() {}

    public static int parseMinAccuracyPct(int raw) {
        if (raw < MIN_ACCURACY_PCT || raw > MAX_ACCURACY_PCT) return DEFAULT_MIN_ACCURACY_PCT;
        return raw;
    }

    public static int parseMinCorrect(int raw) {
        if (raw < MIN_CORRECT || raw > MAX_CORRECT) return DEFAULT_MIN_CORRECT;
        return raw;
    }

    /**
     * {@code < 0} keeps the default answered-comparison skip rule.
     * {@code 0..100} is an admin override: max skipped/asked percent.
     */
    public static int parseMaxSkipPct(int raw) {
        if (raw < 0) return DEFAULT_MAX_SKIP_PCT;
        if (raw > MAX_SKIP_PCT) return DEFAULT_MAX_SKIP_PCT;
        return raw;
    }

    /**
     * @param asked   day (or window) questions shown
     * @param right   correct answers
     * @param wrong   incorrect answers
     * @param skipped skips in the same window
     * @param maxSkipPct {@link #DEFAULT_MAX_SKIP_PCT} (−1) = skipped ≤ right+wrong;
     *                   else max skipped/asked %
     */
    public static Eligibility evaluate(
            int asked, int right, int wrong, int skipped,
            int minAccuracyPct, int minCorrect, int maxSkipPct) {
        return evaluate(asked, right, wrong, skipped, 0, 0, minAccuracyPct, minCorrect, maxSkipPct);
    }

    /**
     * Per-question basis when {@code firstTry + missed > 0}; otherwise per-tap legacy basis.
     *
     * @param firstTry questions solved on the first tap
     * @param missed   questions that needed at least one wrong tap
     */
    public static Eligibility evaluate(
            int asked, int right, int wrong, int skipped, int firstTry, int missed,
            int minAccuracyPct, int minCorrect, int maxSkipPct) {
        int minAcc = parseMinAccuracyPct(minAccuracyPct);
        int minR = parseMinCorrect(minCorrect);
        int maxSkip = parseMaxSkipPct(maxSkipPct);
        int a = Math.max(0, asked);
        int r = Math.max(0, right);
        int w = Math.max(0, wrong);
        int s = Math.max(0, skipped);
        int ft = Math.max(0, firstTry);
        int miss = Math.max(0, missed);
        boolean perQuestion = ft + miss > 0;
        // Per question: asks that received at least one tap. Legacy: right + wrong taps.
        int answered = perQuestion ? ft + miss : r + w;
        int accuracyPct = perQuestion
                ? (int) Math.round(100.0 * ft / (double) (ft + miss))
                : (answered > 0 ? (int) Math.round(100.0 * r / (double) answered) : 0);
        int skipPct = a > 0 ? (int) Math.round(100.0 * s / (double) a) : 0;

        boolean enoughCorrect = r >= minR;
        boolean accurateEnough = answered > 0 && accuracyPct >= minAcc;
        boolean skipsOk;
        if (maxSkip < 0) {
            // Default: more skips than answered (right+wrong) → block level-up.
            skipsOk = (answered + s) > 0 && s <= answered;
        } else {
            skipsOk = a > 0 && skipPct <= maxSkip;
        }
        boolean eligible = enoughCorrect && accurateEnough && skipsOk;

        return new Eligibility(eligible, enoughCorrect, accurateEnough, skipsOk,
                a, r, w, s, accuracyPct, skipPct, minAcc, minR, maxSkip,
                ft, miss, perQuestion ? BASIS_QUESTION : BASIS_TAPS);
    }

    public static final class Eligibility {
        public final boolean eligible;
        public final boolean enoughCorrect;
        public final boolean accurateEnough;
        public final boolean skipsOk;
        public final int asked;
        public final int right;
        public final int wrong;
        public final int skipped;
        public final int accuracyPct;
        public final int skipPct;
        public final int minAccuracyPct;
        public final int minCorrect;
        /** −1 = default skipped≤right+wrong rule; else max skip % of asked. */
        public final int maxSkipPct;
        public final int firstTry;
        public final int missed;
        /** {@link #BASIS_QUESTION} or {@link #BASIS_TAPS}. */
        public final String accuracyBasis;

        public Eligibility(boolean eligible, boolean enoughCorrect, boolean accurateEnough,
                           boolean skipsOk, int asked, int right, int wrong, int skipped,
                           int accuracyPct, int skipPct, int minAccuracyPct, int minCorrect,
                           int maxSkipPct) {
            this(eligible, enoughCorrect, accurateEnough, skipsOk, asked, right, wrong, skipped,
                    accuracyPct, skipPct, minAccuracyPct, minCorrect, maxSkipPct,
                    0, 0, BASIS_TAPS);
        }

        public Eligibility(boolean eligible, boolean enoughCorrect, boolean accurateEnough,
                           boolean skipsOk, int asked, int right, int wrong, int skipped,
                           int accuracyPct, int skipPct, int minAccuracyPct, int minCorrect,
                           int maxSkipPct, int firstTry, int missed, String accuracyBasis) {
            this.eligible = eligible;
            this.enoughCorrect = enoughCorrect;
            this.accurateEnough = accurateEnough;
            this.skipsOk = skipsOk;
            this.asked = asked;
            this.right = right;
            this.wrong = wrong;
            this.skipped = skipped;
            this.accuracyPct = accuracyPct;
            this.skipPct = skipPct;
            this.minAccuracyPct = minAccuracyPct;
            this.minCorrect = minCorrect;
            this.maxSkipPct = maxSkipPct;
            this.firstTry = firstTry;
            this.missed = missed;
            this.accuracyBasis = accuracyBasis;
        }
    }
}
