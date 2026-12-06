package net.clevertree.quizgate.core;

/**
 * Commit rules for the interactive ask carousel: finger-follow drag settles
 * only past mid-page (or a decisive fling toward that neighbor).
 */
public final class AskPagerPolicy {
    /** Fraction of page width that must be covered to commit on release. */
    public static final float COMMIT_FRACTION = 0.5f;

    /** Min |velocity| (px/s) to treat a release as a committing fling. */
    public static final float FLING_COMMIT_PX_PER_S = 900f;

    private AskPagerPolicy() {}

    /**
     * @param dragOffsetPx translation of the current page (negative = toward next / left)
     * @param pageWidthPx pager width in px
     * @param velocityXPxPerS release velocity; 0 if unknown
     * @param towardNext true when evaluating a forward (next) commit
     */
    public static boolean shouldCommit(float dragOffsetPx, int pageWidthPx,
                                       float velocityXPxPerS, boolean towardNext) {
        if (pageWidthPx <= 0) return false;
        float signed = towardNext ? -dragOffsetPx : dragOffsetPx;
        if (signed <= 0f) return false;
        if (signed >= pageWidthPx * COMMIT_FRACTION) return true;
        float vel = towardNext ? -velocityXPxPerS : velocityXPxPerS;
        return vel >= FLING_COMMIT_PX_PER_S;
    }
}
