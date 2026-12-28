package net.clevertree.quizgate;

import android.app.Application;
import android.util.Log;

import net.clevertree.quizgate.core.BuildFingerprint;

/**
 * Process-wide diagnostics: uncaught exception breadcrumbs with stable logcat tag
 * {@link BuildFingerprint#DIAG_LOG_TAG} for Play Console / logcat correlation.
 * Does not clear stats on upgrade.
 */
public class QuizGateApp extends Application {
    @Override public void onCreate() {
        super.onCreate();
        final Thread.UncaughtExceptionHandler prior = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, throwable) -> {
            try {
                Diag.nonFatal(QuizGateApp.this, "uncaught", throwable);
                Diag.logcatSnapshot(QuizGateApp.this);
                Log.e(BuildFingerprint.DIAG_LOG_TAG, "uncaught in " + thread.getName(), throwable);
            } catch (Throwable ignored) {
            }
            if (prior != null) prior.uncaughtException(thread, throwable);
            else System.exit(2);
        });
        // Resolve Auto/Performance/Slim once per process start (no polling).
        try {
            PerformanceMode.reevaluate(this, "app_start");
        } catch (Exception e) {
            Log.w(BuildFingerprint.DIAG_LOG_TAG, "perf reevaluate on start", e);
        }
        // Power-cycle lock must work even when Accessibility is off / unbound.
        try {
            ScreenLockGate.register(this);
        } catch (Exception e) {
            Log.w(BuildFingerprint.DIAG_LOG_TAG, "screen_lock register on start", e);
        }
        // Heal a silent dead schedule: pause if Accessibility is off, re-arm if it is on.
        try {
            A11yArm.registerSettingsWatch(this);
            A11yArm.restoreAfterProcessStart(this);
        } catch (Exception e) {
            Log.w(BuildFingerprint.DIAG_LOG_TAG, "a11y arm reconcile on start", e);
        }
        // Stuck pending Hard (overnight / battery death): resume quiz or stale-clear.
        try {
            ScreenLockGate.reconcilePendingLock(this, "app_start");
        } catch (Exception e) {
            Log.w(BuildFingerprint.DIAG_LOG_TAG, "pending lock reconcile on start", e);
        }
        // Slim: skip process-start snapshot I/O; uncaught handler still snapshots.
        if (!PerformanceMode.isSlim(this)) {
            Diag.logcatSnapshot(this);
        }
    }
}
