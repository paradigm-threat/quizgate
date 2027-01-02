package net.clevertree.quizgate.core;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * After a wrong multiple-choice answer, the choice grid hides for
 * {@link #DEFAULT_LOCK_MS} while the quiz shows the oops line, then the
 * remaining (still-available) choices return. The wrong choice stays grey.
 * Access-pad keys still use the same lock between tries.
 * True/false does not hide, lock, or retry the same ask.
 *
 * Duration comes from a tip {@code wrongChoiceLockMs} override when set,
 * otherwise curriculum.json {@code wrongChoiceLockMs} (default
 * {@link #DEFAULT_LOCK_MS}).
 */
public final class WrongChoiceLockPolicy {
    /** Default when the pack omits {@code wrongChoiceLockMs}. */
    public static final long DEFAULT_LOCK_MS = 1_600L;
    /** Alias for callers/tests that still reference {@code LOCK_MS}. */
    public static final long LOCK_MS = DEFAULT_LOCK_MS;

    public static final long MIN_LOCK_MS = 200L;
    public static final long MAX_LOCK_MS = 10_000L;

    /** First pulse phase: remaining buttons dip. */
    public static final long PULSE_IN_MS = 180L;

    /** Copy shown while multiple-choice tiles are hidden after a wrong tap. */
    public static final String WRONG_CHOICE_COPY = "Oops. That’s not the right answer.";

    /**
     * Hide the multiple-choice grid (and show {@link #WRONG_CHOICE_COPY}) for
     * the lock window. True/false and fill-in pads do not use this screen.
     */
    public static boolean hideChoicesOnWrong(boolean choiceFormat) {
        return choiceFormat;
    }

    /**
     * Stay on the same ask after a wrong answer. Multiple-choice retries;
     * true/false marks the tap and moves on (or unlocks when correct).
     */
    public static boolean retriesSameAskOnWrong(boolean choiceFormat, boolean trueFalse) {
        return choiceFormat && !trueFalse;
    }

    /** True/false never uses the mash lock or the hide-and-wait screen. */
    public static boolean usesWrongChoiceWait(boolean choiceFormat, boolean trueFalse) {
        return hideChoicesOnWrong(choiceFormat) && !trueFalse;
    }

    private WrongChoiceLockPolicy() {}

    /** Clamp pack/admin values; non-positive → default. */
    public static long clampMs(long rawMs) {
        if (rawMs <= 0L) return DEFAULT_LOCK_MS;
        if (rawMs < MIN_LOCK_MS) return MIN_LOCK_MS;
        if (rawMs > MAX_LOCK_MS) return MAX_LOCK_MS;
        return rawMs;
    }

    /** True while {@code elapsedMs} is still inside the post-wrong lock. */
    public static boolean isLocked(long elapsedMs) {
        return isLocked(elapsedMs, DEFAULT_LOCK_MS);
    }

    public static boolean isLocked(long elapsedMs, long lockMs) {
        long lock = clampMs(lockMs);
        return elapsedMs >= 0L && elapsedMs < lock;
    }

    public static long pulseHoldMs() {
        return pulseHoldMs(DEFAULT_LOCK_MS);
    }

    public static long pulseHoldMs(long lockMs) {
        return Math.max(0L, clampMs(lockMs) - PULSE_IN_MS);
    }

    /**
     * After the lock window, only tokens that were not permanently greyed may
     * accept another tap. Wrong tokens stay disabled for the rest of the ask.
     */
    public static boolean shouldReenable(String token, Collection<String> permanentlyDisabled) {
        if (token == null || token.isEmpty()) return false;
        if (permanentlyDisabled == null || permanentlyDisabled.isEmpty()) return true;
        String norm = normalize(token);
        for (String d : permanentlyDisabled) {
            if (d == null) continue;
            if (token.equals(d) || norm.equals(normalize(d))) return false;
        }
        return true;
    }

    /**
     * Tokens that may be tapped again once {@link #isLocked} is false.
     * Order follows {@code allTokens}.
     */
    public static List<String> reenableTokens(Collection<String> allTokens,
                                              Collection<String> permanentlyDisabled) {
        List<String> out = new ArrayList<>();
        if (allTokens == null) return out;
        for (String t : allTokens) {
            if (shouldReenable(t, permanentlyDisabled)) out.add(t);
        }
        return out;
    }

    /**
     * After a wrong tap, every listed control is disabled for the lock window.
     * Used by device smoke to assert mash cannot score a second answer early.
     */
    public static Set<String> disabledDuringLock(Collection<String> allTokens) {
        LinkedHashSet<String> out = new LinkedHashSet<>();
        if (allTokens == null) return out;
        for (String t : allTokens) {
            if (t != null && !t.isEmpty()) out.add(t);
        }
        return out;
    }

    /**
     * True when a second answer must be ignored (lock still active or token
     * already greyed). Models the QuizActivity gate for mash prevention.
     */
    public static boolean rejectTap(long elapsedMsSinceWrong, String token,
                                    Collection<String> permanentlyDisabled) {
        return rejectTap(elapsedMsSinceWrong, DEFAULT_LOCK_MS, token, permanentlyDisabled);
    }

    public static boolean rejectTap(long elapsedMsSinceWrong, long lockMs, String token,
                                    Collection<String> permanentlyDisabled) {
        if (isLocked(elapsedMsSinceWrong, lockMs)) return true;
        return !shouldReenable(token, permanentlyDisabled);
    }

    private static String normalize(String s) {
        return s.trim().toUpperCase(Locale.US);
    }
}
