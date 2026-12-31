package net.clevertree.quizgate;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;

import net.clevertree.quizgate.core.DiagnosticsStore;

import java.util.TimeZone;

/**
 * AlarmManager target activity. System-sent activity PendingIntents from
 * {@code setAlarmClock} are BAL-allowed; a same-UID {@code PendingIntent.send()}
 * from a receiver is not (Android 15+). This trampoline runs privileged, then
 * starts {@link QuizActivity} while it holds a visible window.
 */
public class AlarmGateActivity extends Activity {
    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        OverlayGate.apply(this);

        Intent in = getIntent();
        String action = in != null ? in.getAction() : null;
        String trigger;
        if (AlarmReceiver.ACTION_MORNING.equals(action)) trigger = "morning";
        else if (AlarmReceiver.ACTION_DEBUG_FIRE.equals(action)) trigger = "adb_force";
        else trigger = "interval";

        long now = System.currentTimeMillis();
        AppPrefs prefs = new AppPrefs(this);
        Log.i(AlarmScheduler.TAG, "alarm gate trigger=" + trigger + " action=" + action);

        if (net.clevertree.quizgate.core.ScreenLockPolicy.shouldSkipFireWhileOff(
                ScreenLockGate.isInteractive(this))) {
            prefs.setPendingScreenLock(true);
            AlarmScheduler.cancelAllAlarms(this);
            Diag.schedule(this, new DiagnosticsStore.ScheduleEvent(
                    now, TimeZone.getDefault(), DiagnosticsStore.KIND_SKIP_FIRE, trigger,
                    "lock", 0L, prefs.getIntervalMs(), prefs.getJitterMs(),
                    null, "screen_off"));
            Log.i(AlarmScheduler.TAG, "alarm gate skip_fire screen_off trigger=" + trigger);
            finish();
            return;
        }

        if (AlarmReceiver.ACTION_MORNING.equals(action)) {
            net.clevertree.quizgate.core.Scheduler sched = AlarmScheduler.scheduler(this);
            if (!sched.needsMorningGate(now, prefs.lastClearedDay())) {
                Log.i(AlarmScheduler.TAG, "morning already cleared today, skip quiz");
                long nextMorning = sched.nextMorningAlarm(now);
                AlarmScheduler.scheduleMorning(this, nextMorning);
                Diag.schedule(this, new DiagnosticsStore.ScheduleEvent(
                        now, TimeZone.getDefault(), DiagnosticsStore.KIND_SKIP_FIRE, trigger,
                        "lock", nextMorning, prefs.getIntervalMs(), prefs.getJitterMs(),
                        null, "morning_already_cleared"));
                finish();
                return;
            }
        }

        Diag.schedule(this, new DiagnosticsStore.ScheduleEvent(
                now, TimeZone.getDefault(), DiagnosticsStore.KIND_ALARM_FIRED, trigger,
                "lock", prefs.nextAlarmAt(), prefs.getIntervalMs(), prefs.getJitterMs(),
                null, "path=alarm_gate"));
        if (!AlarmReceiver.ACTION_MORNING.equals(action)) {
            AlarmScheduler.scheduleAfterFire(this);
        } else {
            prefs.setLastFiredAt(now);
            net.clevertree.quizgate.core.Scheduler sched = AlarmScheduler.scheduler(this);
            AlarmScheduler.scheduleMorning(this, sched.nextMorningAlarm(now));
        }
        if (CatalogLoader.select(this, true) == null) {
            finish();
            return;
        }
        ForegroundApp.captureNow(this);
        final String trig = trigger;
        final AppPrefs p = prefs;
        Runnable launchQuiz = () -> {
            HardGate.startSession(AlarmGateActivity.this);
            Intent quiz = QuizLaunch.quizIntent(AlarmGateActivity.this, trig);
            String path = "path=alarm_gate_hard";
            Diag.schedule(AlarmGateActivity.this, new DiagnosticsStore.ScheduleEvent(
                    System.currentTimeMillis(), TimeZone.getDefault(),
                    DiagnosticsStore.KIND_LAUNCH_ATTEMPT, trig, "lock",
                    p.nextAlarmAt(), p.getIntervalMs(), p.getJitterMs(),
                    null, path));
            try {
                startActivity(quiz);
                Diag.schedule(AlarmGateActivity.this, new DiagnosticsStore.ScheduleEvent(
                        System.currentTimeMillis(), TimeZone.getDefault(),
                        DiagnosticsStore.KIND_LAUNCH_ATTEMPT, trig, "lock",
                        p.nextAlarmAt(), p.getIntervalMs(), p.getJitterMs(),
                        null, path));
                Log.i(AlarmScheduler.TAG, "alarm gate started QuizActivity trigger=" + trig);
                finish();
                return;
            } catch (Exception e) {
                Log.e(AlarmScheduler.TAG, "alarm gate startActivity failed — QuizLaunch", e);
            }
            // Overlay/FSI/FGS reinforce when BAL blocked trampoline→quiz (still Hard session).
            QuizLaunch.fromAlarm(AlarmGateActivity.this, trig);
            finish();
        };
        try {
            new MediaGate().pauseThenSettle(this, launchQuiz);
        } catch (Exception e) {
            Log.e(AlarmScheduler.TAG, "pre-quiz media pause", e);
            Diag.nonFatal(this, "media_pause", e);
            launchQuiz.run();
        }
    }
}
