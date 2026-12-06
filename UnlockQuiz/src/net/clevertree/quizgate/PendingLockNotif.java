package net.clevertree.quizgate;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.util.Log;

/**
 * Ongoing (non-alarm) cue while a Hard quiz is waiting after screen-off.
 * FSI is cancelled on power-off; this keeps the stuck state visible.
 */
public final class PendingLockNotif {
    public static final String CHANNEL = "quizgate_pending_lock";
    public static final int NOTIF_ID = 78;

    private PendingLockNotif() {}

    public static void show(Context ctx) {
        if (ctx == null) return;
        Context app = ctx.getApplicationContext();
        try {
            ensureChannel(app);
            Intent open = QuizLaunch.quizIntent(app, "wake");
            open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
            PendingIntent pi = PendingIntent.getActivity(app, NOTIF_ID, open,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            String text = app.getString(R.string.pending_lock_text);
            Notification.Builder b = new Notification.Builder(app, CHANNEL)
                    .setContentTitle(app.getString(R.string.pending_lock_title))
                    .setContentText(text)
                    .setStyle(new Notification.BigTextStyle().bigText(text))
                    .setSmallIcon(R.drawable.ic_stat_quizgate)
                    .setContentIntent(pi)
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .setAutoCancel(false)
                    .setCategory(Notification.CATEGORY_STATUS)
                    .setVisibility(Notification.VISIBILITY_PUBLIC);
            NotificationManager nm = app.getSystemService(NotificationManager.class);
            if (nm != null) nm.notify(NOTIF_ID, b.build());
        } catch (Exception e) {
            Log.w(AlarmScheduler.TAG, "pending lock notif failed", e);
        }
    }

    public static void clear(Context ctx) {
        if (ctx == null) return;
        try {
            NotificationManager nm = ctx.getApplicationContext()
                    .getSystemService(NotificationManager.class);
            if (nm != null) nm.cancel(NOTIF_ID);
        } catch (Exception e) {
            Log.w(AlarmScheduler.TAG, "clear pending lock notif", e);
        }
    }

    private static void ensureChannel(Context app) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = app.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL,
                app.getString(R.string.pending_lock_channel),
                NotificationManager.IMPORTANCE_LOW);
        ch.setSound(null, null);
        ch.enableVibration(false);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
    }
}
