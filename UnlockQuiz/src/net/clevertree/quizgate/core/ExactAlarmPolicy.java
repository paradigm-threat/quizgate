package net.clevertree.quizgate.core;

import java.util.function.BooleanSupplier;
import java.util.function.LongSupplier;

/** Selects alarm placement without depending on Android services. */
public final class ExactAlarmPolicy {
    public enum Mode { ALARM_CLOCK, EXACT, INEXACT }

    private ExactAlarmPolicy() {}

    public static Mode schedule(BooleanSupplier canScheduleExact, Runnable alarmClock,
                                Runnable exact, Runnable inexact) {
        if (canScheduleExact.getAsBoolean()) {
            if (tryExact(alarmClock)) return Mode.ALARM_CLOCK;
            if (canScheduleExact.getAsBoolean() && tryExact(exact)) return Mode.EXACT;
        }
        inexact.run();
        return Mode.INEXACT;
    }

    private static boolean tryExact(Runnable operation) {
        try {
            operation.run();
            return true;
        } catch (SecurityException | IllegalStateException e) {
            // Access can change after the check, or an exact method can be unavailable.
            return false;
        }
    }

    public static long intervalToRestore(long now, long configuredAt, LongSupplier next) {
        return configuredAt > now ? configuredAt : next.getAsLong();
    }
}
