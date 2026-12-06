package net.clevertree.quizgate.core;

/**
 * Pure policy for screen-off → pending lock → wake quiz (no Android framework).
 * Interval schedule runs only while the device is already interactive.
 *
 * <p>Invariant: never stack Hard lock sessions while the screen stays on after
 * unlock (grace blocks reintercept). Intentional power-off ends grace and always
 * pends a lock — wake must open Hard quiz.
 */
public final class ScreenLockPolicy {
    /**
     * Post-unlock window where wake/reintercept must not open a new Hard quiz
     * <em>while the screen stays on</em>. Cleared on screen-off so power-cycle
     * always locks on the next wake.
     */
    public static final long UNLOCK_GRACE_MS = 120_000L;

    /**
     * Pending / held Hard older than this (or past the stats day barrier) is
     * cleared so a dead overnight quiz cannot leave {@code next_alarm_at=0}
     * forever. Prefer re-showing the quiz while still fresh.
     */
    public static final long PENDING_STALE_MS = 3L * 60L * 60L * 1000L;

    private ScreenLockPolicy() {}

    /** Armed devices always pend a lock when the screen turns off (even in grace). */
    public static boolean shouldPendOnScreenOff(boolean armed) {
        return armed;
    }

    /**
     * Screen-off ends unlock grace: the child (or parent) deliberately powered
     * down — next interactive wake should lock, not stay in the free window.
     */
    public static boolean shouldClearGraceOnScreenOff(boolean armed) {
        return armed;
    }

    /**
     * Wake with a pending lock opens Hard quiz unless a Hard session is already
     * active (bring-to-front path) or unlock grace is still active (screen never
     * fully powered off after unlock).
     */
    public static boolean shouldLaunchOnWake(boolean armed, boolean pending, boolean hardSessionActive) {
        return shouldLaunchOnWake(armed, pending, hardSessionActive, false);
    }

    public static boolean shouldLaunchOnWake(boolean armed, boolean pending,
                                            boolean hardSessionActive, boolean inUnlockGrace) {
        return armed && pending && !hardSessionActive && !inUnlockGrace;
    }

    /** Interval/morning alarms only while armed, interactive, and not pending. */
    public static boolean shouldArmSchedule(boolean armed, boolean interactive, boolean pending) {
        return armed && interactive && !pending;
    }

    /**
     * When wake skips launching a quiz, restore the interactive schedule if screen-off
     * may have cancelled alarms (unlock grace, or no pending lock).
     * Do not re-arm while a real pending wake-lock is waiting outside grace.
     */
    public static boolean shouldRearmScheduleOnWakeSkip(boolean inUnlockGrace, boolean pending) {
        return inUnlockGrace || !pending;
    }

    /** Alarm fire while screen off: skip launch, keep pending, cancel wake chain. */
    public static boolean shouldSkipFireWhileOff(boolean interactive) {
        return !interactive;
    }

    /**
     * Accessibility / onStop reintercept must never run while the display is off —
     * bringing the quiz forward would turn the screen back on. Confine only while
     * the device is already interactive, a Hard session is active, and unlock
     * grace has ended.
     */
    public static boolean shouldReintercept(boolean hardSessionActive, boolean interactive,
                                            boolean inUnlockGrace) {
        return hardSessionActive && interactive && !inUnlockGrace;
    }

    /**
     * Wake with an existing Hard session still latched: bring that quiz forward
     * (screen is already on from the user). Do not start a second session.
     */
    public static boolean shouldBringHardOnWake(boolean armed, boolean pending,
                                                boolean hardSessionActive, boolean inUnlockGrace) {
        return armed && pending && hardSessionActive && !inUnlockGrace;
    }

    /** True when {@code nowMs} is still inside the post-unlock grace window. */
    public static boolean inUnlockGrace(long nowMs, long graceUntilMs) {
        return graceUntilMs > 0L && nowMs < graceUntilMs;
    }

    /** Lock/wake/interval sessions unlock on one correct answer (never multi-jail rounds). */
    public static int lockRoundSize() {
        return 1;
    }

    /**
     * Interactive entry (app start / a11y back / Setup / boot) should re-present
     * a waiting Hard quiz — not only try to arm (arm no-ops while pending).
     */
    public static boolean shouldResumePendingHard(boolean armed, boolean pending,
                                                  boolean interactive, boolean inUnlockGrace) {
        return armed && pending && interactive && !inUnlockGrace;
    }

    /**
     * True when a pending lock is too old to keep blocking the schedule.
     *
     * @param pendingAtMs when pending was set ({@code 0} = unknown legacy → treat stale)
     * @param sameStatsDay false when pendingAt and now fall on different stats days
     */
    public static boolean isPendingStale(boolean pending, long pendingAtMs, long nowMs,
                                         boolean sameStatsDay) {
        if (!pending) return false;
        if (pendingAtMs <= 0L) return true; // legacy / missing stamp — heal stuck schedules
        if (!sameStatsDay) return true;
        return nowMs - pendingAtMs >= PENDING_STALE_MS;
    }

    /** Stale pending should clear + re-arm, not relaunch an hours-old held ask. */
    public static boolean shouldClearStalePending(boolean armed, boolean pending,
                                                 long pendingAtMs, long nowMs,
                                                 boolean sameStatsDay) {
        return armed && isPendingStale(pending, pendingAtMs, nowMs, sameStatsDay);
    }

    /**
     * Pending with no hard session and no held ask — nothing left to resume.
     * Typical after Parents {@code clearSessionQuiet}: keep pending only when a
     * held ask can still be opened; otherwise clear so the schedule can re-arm.
     */
    public static boolean shouldClearOrphanPending(boolean armed, boolean pending,
                                                   boolean hardSessionActive,
                                                   boolean hasHeldAsk) {
        return armed && pending && !hardSessionActive && !hasHeldAsk;
    }
}
