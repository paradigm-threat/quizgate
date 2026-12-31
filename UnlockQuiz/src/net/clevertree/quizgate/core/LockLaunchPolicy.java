package net.clevertree.quizgate.core;

/**
 * Lock vs practice launch rules (no Android framework).
 *
 * <p>A lock trigger always opens a Hard ask, including when practice is on
 * screen. An unfinished Hard ask stays held across rotation / reintercept.
 * Ask-another chrome is practice-only.
 */
public final class LockLaunchPolicy {
    public static final String TRIGGER_PLAY = "play";

    private LockLaunchPolicy() {}

    public static boolean isPlayTrigger(String trigger) {
        return TRIGGER_PLAY.equals(trigger);
    }

    /** Null / empty / any non-play trigger is a lock launch. */
    public static boolean isLockTrigger(String trigger) {
        return !isPlayTrigger(trigger);
    }

    /**
     * Keep the current unanswered ask.
     * Practice yields to a lock launch. Adb force may replace even a lock ask.
     */
    public static boolean shouldHoldUnfinishedAsk(
            boolean currentPlayMode,
            boolean sessionUnended,
            boolean finishing,
            String incomingTrigger,
            boolean adbForce) {
        if (finishing || !sessionUnended || adbForce) return false;
        if (isLockTrigger(incomingTrigger) && currentPlayMode) return false;
        return true;
    }

    /**
     * Incoming lock must replace leftover practice or play-choice chrome
     * instead of returning because a transition overlay is up.
     */
    public static boolean shouldTakeOverForLock(
            String incomingTrigger,
            boolean currentPlayMode,
            boolean finishing) {
        if (finishing) return false;
        return isLockTrigger(incomingTrigger) && currentPlayMode;
    }

    /** Cold lock launch must not restore a leftover practice hold. */
    public static boolean shouldDropHeldPracticeAsk(String incomingTrigger, boolean heldPlay) {
        return isLockTrigger(incomingTrigger) && heldPlay;
    }
}
