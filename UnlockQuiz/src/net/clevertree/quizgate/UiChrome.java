package net.clevertree.quizgate;

import android.app.Activity;
import android.os.Build;
import android.view.View;
import android.view.WindowInsets;
import android.window.OnBackInvokedDispatcher;

/**
 * targetSdk 35+ draws edge-to-edge; targetSdk 36 enables predictive Back by default.
 * Pad system bars on parent screens, and route Back through the activity handler
 * so Hard lock can keep ignoring Back.
 */
public final class UiChrome {
    private UiChrome() {}

    public static void padSystemBars(Activity activity) {
        if (activity == null) return;
        final View content = activity.findViewById(android.R.id.content);
        if (content == null) return;
        content.setOnApplyWindowInsetsListener((v, insets) -> {
            int l;
            int t;
            int r;
            int b;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                l = bars.left;
                t = bars.top;
                r = bars.right;
                b = bars.bottom;
            } else {
                l = insets.getSystemWindowInsetLeft();
                t = insets.getSystemWindowInsetTop();
                r = insets.getSystemWindowInsetRight();
                b = insets.getSystemWindowInsetBottom();
            }
            v.setPadding(l, t, r, b);
            return insets;
        });
        content.requestApplyInsets();
    }

    public static void routeBack(Activity activity, Runnable handler) {
        if (activity == null || handler == null) return;
        if (Build.VERSION.SDK_INT >= 33) {
            activity.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, handler::run);
        }
    }
}
