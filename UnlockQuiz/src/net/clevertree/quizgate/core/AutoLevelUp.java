package net.clevertree.quizgate.core;

/**
 * Device-side auto advance of {@code curriculum_level} when today's stats
 * clear {@link LevelUpPolicy} soft gates. Caps at {@link #MAX_LEVEL}.
 */
public final class AutoLevelUp {
    /** first-access / basic-math both top out at L3 in shipped packs. */
    public static final int MAX_LEVEL = 3;

    private AutoLevelUp() {}

    /**
     * @return new level if bumped, or {@code currentLevel} if unchanged
     */
    public static int maybeBump(int currentLevel, boolean enabled,
                                int asked, int right, int wrong, int skipped,
                                int minAccuracyPct, int minCorrect, int maxSkipPct) {
        if (!enabled) return currentLevel;
        int cur = Math.max(0, currentLevel);
        if (cur >= MAX_LEVEL) return cur;
        LevelUpPolicy.Eligibility e = LevelUpPolicy.evaluate(
                asked, right, wrong, skipped, minAccuracyPct, minCorrect, maxSkipPct);
        if (!e.eligible) return cur;
        return cur + 1;
    }
}
