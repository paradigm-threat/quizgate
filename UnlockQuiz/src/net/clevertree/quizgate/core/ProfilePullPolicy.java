package net.clevertree.quizgate.core;

import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/**
 * Cadence and deferral rules for tip {@code profile.json} pulls.
 * Curriculum-affecting keys must not apply while an ask is held.
 */
public final class ProfilePullPolicy {
    /** Minimum gap between successful profile pull attempts. */
    public static final long MIN_GAP_MS = 60_000L;

    /**
     * Settings keys that change ask pool / level — defer while {@code hasHeldAsk}.
     * Top-level {@code curriculum_id} is also deferred (handled by callers).
     */
    private static final Set<String> CURRICULUM_SETTINGS_KEYS;
    static {
        Set<String> s = new HashSet<>();
        s.add("curriculum_level");
        s.add("mix_curriculum_ids");
        s.add("mix_ask_pct");
        s.add("mix_weights");
        s.add("pack_levels");
        s.add("auto_level_up");
        s.add("level_up_min_accuracy_pct");
        s.add("level_up_min_correct");
        s.add("level_up_max_skip_pct");
        CURRICULUM_SETTINGS_KEYS = Collections.unmodifiableSet(s);
    }

    private ProfilePullPolicy() {}

    public static boolean shouldAttempt(long nowMs, long lastPullAtMs) {
        return shouldAttempt(nowMs, lastPullAtMs, MIN_GAP_MS);
    }

    public static boolean shouldAttempt(long nowMs, long lastPullAtMs, long minGapMs) {
        if (lastPullAtMs <= 0L) return true;
        long gap = Math.max(0L, minGapMs);
        return nowMs - lastPullAtMs >= gap;
    }

    /**
     * Skip applying when tip {@code updated_at_ms} is not newer than last seen.
     * {@code responseUpdatedAtMs <= 0} means unknown — never skip on that alone.
     */
    public static boolean shouldSkipUnchanged(long responseUpdatedAtMs, long lastSeenUpdatedAtMs) {
        if (responseUpdatedAtMs <= 0L) return false;
        if (lastSeenUpdatedAtMs <= 0L) return false;
        return responseUpdatedAtMs <= lastSeenUpdatedAtMs;
    }

    public static boolean isCurriculumSettingsKey(String key) {
        return key != null && CURRICULUM_SETTINGS_KEYS.contains(key);
    }

    public static Set<String> curriculumSettingsKeys() {
        return CURRICULUM_SETTINGS_KEYS;
    }
}
