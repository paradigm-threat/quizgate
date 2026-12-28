package net.clevertree.quizgate;

import android.app.AlarmManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Android sends this broadcast on grant. Revocation stops the process instead. */
public final class ExactAlarmAccessReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (intent == null || !AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED
                .equals(intent.getAction())) {
            return;
        }
        if (ScheduleAuth.canScheduleExactAlarms(context.getSystemService(AlarmManager.class))) {
            AlarmScheduler.restoreArmedWindows(context, "exact_alarm_granted");
        }
    }
}
