package net.clevertree.quizgate.telemetry;

import android.content.Context;
import android.util.Log;

import net.clevertree.quizgate.AppPrefs;
import net.clevertree.quizgate.core.AnonUserId;
import net.clevertree.quizgate.core.BuildFingerprint;
import net.clevertree.quizgate.core.ProfilePullPolicy;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Pulls tip {@code profile.json} from Intake for admin standing settings.
 * Curriculum-affecting keys are deferred while an ask is held so the active
 * question cannot swap mid-session.
 */
public final class RemoteSettingsPull {
    private static final AtomicBoolean PULL_RUNNING = new AtomicBoolean(false);

    private RemoteSettingsPull() {}

    /** Legacy entry — same as {@link #maybePull(Context, String)} with reason {@code legacy}. */
    public static boolean maybePull(Context ctx) {
        return maybePull(ctx, "legacy");
    }

    /**
     * Fire-and-forget pull on a background thread (UI-safe).
     * Still applies deferred pending first when the ask is not held.
     */
    public static void maybePullAsync(Context ctx, String reason) {
        if (ctx == null) return;
        final Context app = ctx.getApplicationContext();
        applyPendingIfSafe(app);
        if (!PULL_RUNNING.compareAndSet(false, true)) {
            Log.i(BuildFingerprint.DIAG_LOG_TAG, "profile_pull_busy reason=" + reason);
            return;
        }
        new Thread(() -> {
            try {
                maybePull(app, reason);
            } finally {
                PULL_RUNNING.set(false);
            }
        }, "qg-profile-pull").start();
    }

    /**
     * Synchronous profile GET (call from a background thread when possible).
     * @return true if a network pull completed and something was applied or staged
     */
    public static boolean maybePull(Context ctx, String reason) {
        if (ctx == null) return false;
        Context app = ctx.getApplicationContext();
        AppPrefs prefs = new AppPrefs(app);
        if (!BuildFingerprint.uploadAllowed(prefs.isRemoteUploadEnabled())) return false;
        long now = System.currentTimeMillis();
        if (!ProfilePullPolicy.shouldAttempt(now, prefs.getLastRemoteProfileAt())) {
            Log.i(BuildFingerprint.DIAG_LOG_TAG, "profile_pull_throttled reason=" + reason);
            applyPendingIfSafe(app);
            return false;
        }
        String uuid = AnonUserId.getOrCreate(app);
        try {
            URL url = new URL(ApiConfig.userProfileUrl(uuid));
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            try {
                conn.setConnectTimeout(12_000);
                conn.setReadTimeout(20_000);
                conn.setRequestMethod("GET");
                if (FamilyPairing.isPaired(app)) {
                    conn.setInstanceFollowRedirects(false);
                    conn.setRequestProperty("Authorization", "Bearer " + FamilyPairing.credential(app));
                }
                conn.setRequestProperty("Accept", "application/json");
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    Log.w(BuildFingerprint.DIAG_LOG_TAG, "profile_pull status=" + code
                            + " reason=" + reason);
                    return false;
                }
                StringBuilder sb = new StringBuilder();
                BufferedReader br = new BufferedReader(
                        new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8));
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
                br.close();
                JSONObject profile = new JSONObject(sb.toString());
                long tipUpdated = profile.optLong("updated_at_ms", 0L);
                prefs.setLastRemoteProfileAt(now);
                if (ProfilePullPolicy.shouldSkipUnchanged(
                        tipUpdated, prefs.getLastRemoteProfileUpdatedAt())) {
                    Log.i(BuildFingerprint.DIAG_LOG_TAG, "profile_pull_unchanged reason="
                            + reason + " updated_at=" + tipUpdated);
                    applyPendingIfSafe(app);
                    return false;
                }
                if (tipUpdated > 0L) {
                    prefs.setLastRemoteProfileUpdatedAt(tipUpdated);
                }
                boolean held = prefs.hasHeldAsk();
                applyProfile(app, profile, held);
                Log.i(BuildFingerprint.DIAG_LOG_TAG, "profile_pull_ok reason=" + reason
                        + " held=" + held + " curriculum=" + prefs.getActiveCurriculumId());
                return true;
            } finally {
                conn.disconnect();
            }
        } catch (Throwable t) {
            Log.w(BuildFingerprint.DIAG_LOG_TAG, "profile_pull_failed reason=" + reason
                    + ": " + t.getMessage());
            return false;
        }
    }

    /**
     * Apply deferred curriculum slice when no ask is held.
     * @return true if pending was applied
     */
    public static boolean applyPendingIfSafe(Context ctx) {
        if (ctx == null) return false;
        AppPrefs prefs = new AppPrefs(ctx.getApplicationContext());
        if (prefs.hasHeldAsk()) return false;
        String raw = prefs.getPendingProfileJson();
        if (raw == null || raw.trim().isEmpty()) return false;
        try {
            JSONObject pending = new JSONObject(raw);
            applyCurriculumSlice(prefs, pending);
            prefs.clearPendingProfileJson();
            Log.i(BuildFingerprint.DIAG_LOG_TAG, "profile_pending_applied curriculum="
                    + prefs.getActiveCurriculumId());
            return true;
        } catch (Throwable t) {
            Log.w(BuildFingerprint.DIAG_LOG_TAG, "profile_pending_failed: " + t.getMessage());
            prefs.clearPendingProfileJson();
            return false;
        }
    }

    /**
     * @param deferCurriculum when true, curriculum keys go to pending; immediate keys apply now
     */
    static void applyProfile(Context ctx, JSONObject profile, boolean deferCurriculum) {
        if (profile == null) return;
        AppPrefs prefs = new AppPrefs(ctx);
        JSONObject settings = profile.optJSONObject("settings");
        applyImmediateSettings(prefs, settings);
        if (deferCurriculum) {
            try {
                JSONObject pending = buildDeferredSlice(profile, settings);
                if (pending != null && pending.length() > 0) {
                    prefs.setPendingProfileJson(pending.toString());
                }
            } catch (Throwable t) {
                Log.w(BuildFingerprint.DIAG_LOG_TAG, "profile_defer_failed: " + t.getMessage());
            }
        } else {
            prefs.clearPendingProfileJson();
            applyCurriculumSlice(prefs, profile);
        }
    }

    /** Full apply (tests / no hold). */
    static void applyProfile(Context ctx, JSONObject profile) {
        applyProfile(ctx, profile, false);
    }

    private static JSONObject buildDeferredSlice(JSONObject profile, JSONObject settings)
            throws Exception {
        JSONObject pending = new JSONObject();
        String curriculum = profile.optString("curriculum_id", null);
        if (curriculum != null && !curriculum.isEmpty()) {
            pending.put("curriculum_id", curriculum);
        }
        if (settings != null) {
            JSONObject deferredSettings = new JSONObject();
            Iterator<String> keys = settings.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                if (ProfilePullPolicy.isCurriculumSettingsKey(key)) {
                    deferredSettings.put(key, settings.get(key));
                }
            }
            if (deferredSettings.length() > 0) {
                pending.put("settings", deferredSettings);
            }
        }
        return pending;
    }

    private static void applyCurriculumSlice(AppPrefs prefs, JSONObject slice) {
        if (slice == null) return;
        String curriculum = slice.optString("curriculum_id", null);
        if (curriculum != null && !curriculum.isEmpty()) {
            prefs.setActiveCurriculumId(curriculum);
        }
        JSONObject settings = slice.optJSONObject("settings");
        if (settings == null) return;
        if (settings.has("curriculum_level")) {
            prefs.setCurriculumLevel(settings.optInt("curriculum_level",
                    prefs.getCurriculumLevel()));
        }
        if (settings.has("mix_curriculum_ids")) {
            prefs.setMixCurriculumIds(settings.optString("mix_curriculum_ids",
                    prefs.getMixCurriculumIdsCsv()));
        }
        if (settings.has("mix_weights")) {
            prefs.setMixWeights(settings.optString("mix_weights", prefs.getMixWeightsCsv()));
        }
        if (settings.has("mix_ask_pct")) {
            prefs.setMixAskPct(settings.optInt("mix_ask_pct", prefs.getMixAskPct()));
        }
        if (settings.has("auto_level_up")) {
            prefs.setAutoLevelUpEnabled(settings.optBoolean("auto_level_up",
                    prefs.isAutoLevelUpEnabled()));
        }
        JSONObject packLevels = settings.optJSONObject("pack_levels");
        if (packLevels != null) {
            Iterator<String> keys = packLevels.keys();
            while (keys.hasNext()) {
                String packId = keys.next();
                if (packId == null || packId.isEmpty()) continue;
                prefs.setPackCurriculumLevel(packId,
                        packLevels.optInt(packId, prefs.getPackCurriculumLevel(packId)));
            }
        }
        if (settings.has("level_up_min_accuracy_pct")) {
            prefs.setLevelUpMinAccuracyPct(settings.optInt("level_up_min_accuracy_pct",
                    prefs.getLevelUpMinAccuracyPct()));
        }
        if (settings.has("level_up_min_correct")) {
            prefs.setLevelUpMinCorrect(settings.optInt("level_up_min_correct",
                    prefs.getLevelUpMinCorrect()));
        }
        if (settings.has("level_up_max_skip_pct")) {
            prefs.setLevelUpMaxSkipPct(settings.optInt("level_up_max_skip_pct",
                    prefs.getLevelUpMaxSkipPct()));
        }
    }

    private static void applyImmediateSettings(AppPrefs prefs, JSONObject settings) {
        if (settings == null) return;
        if (settings.has("interval_ms")) {
            prefs.setIntervalMs(settings.optLong("interval_ms", prefs.getIntervalMs()));
        }
        if (settings.has("jitter_ms")) {
            prefs.setJitterMs(settings.optLong("jitter_ms", prefs.getJitterMs()));
        }
        String perf = settings.optString("performance_preference", null);
        if (perf != null && !perf.isEmpty()) {
            prefs.setPerformanceMode(perf);
        }
        if (settings.has("time_earn_cap_minutes")) {
            prefs.setTimeEarnCapMinutes(settings.optInt("time_earn_cap_minutes",
                    prefs.getTimeEarnCapMinutes()));
        }
        if (settings.has("stats_day_barrier_hour")) {
            prefs.setStatsDayBarrierHour(settings.optInt("stats_day_barrier_hour",
                    prefs.getStatsDayBarrierHour()));
        }
        if (settings.has("hint_mode")) {
            prefs.setHintMode(settings.optString("hint_mode", prefs.getHintMode()));
        }
        if (settings.has("hint_delay_ms")) {
            prefs.setHintDelayMs(settings.optInt("hint_delay_ms", prefs.getHintDelayMs()));
        }
        if (settings.has("hint_pulse_ms")) {
            prefs.setHintPulseMs(settings.optInt("hint_pulse_ms", prefs.getHintPulseMs()));
        }
        if (settings.has("hint_period_ms")) {
            prefs.setHintPeriodMs(settings.optInt("hint_period_ms", prefs.getHintPeriodMs()));
        }
        if (settings.has("hint_strong_after_ms")) {
            prefs.setHintStrongAfterMs(settings.optInt("hint_strong_after_ms",
                    prefs.getHintStrongAfterMs()));
        }
        if (settings.has("hint_blocks_after_ms")) {
            prefs.setHintBlocksAfterMs(settings.optInt("hint_blocks_after_ms",
                    prefs.getHintBlocksAfterMs()));
        }
        if (settings.has("hint_blocks_enabled")) {
            prefs.setHintBlocksEnabled(settings.optBoolean("hint_blocks_enabled",
                    prefs.isHintBlocksEnabled()));
        }
        if (settings.has("wrongChoiceLockMs")) {
            prefs.setWrongChoiceLockMsOverride(settings.optInt("wrongChoiceLockMs",
                    prefs.getWrongChoiceLockMsOverride()));
        } else {
            // Tip omitted the override — fall back to pack / product default.
            prefs.setWrongChoiceLockMsOverride(0);
        }
    }
}
