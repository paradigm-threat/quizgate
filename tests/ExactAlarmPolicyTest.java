import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

import net.clevertree.quizgate.core.ExactAlarmPolicy;
import net.clevertree.quizgate.core.ExactAlarmPolicy.Mode;

public class ExactAlarmPolicyTest {
    public static void main(String[] args) {
        deniedSkipsExactApis();
        grantSchedulesExactAgain();
        revocationRacingPlacementUsesInexact();
        alternateExactApiWhenAlarmClockUnavailable();
        recoversWithoutMovingFutureInterval();
        System.out.println("ExactAlarmPolicyTest OK");
    }

    private static void deniedSkipsExactApis() {
        List<Mode> attempts = new ArrayList<>();
        Mode mode = schedule(attempts, new AtomicBoolean(false));
        check(mode == Mode.INEXACT && attempts.equals(List.of(Mode.INEXACT)),
                "Denied access must go directly to inexact scheduling");
    }

    private static void grantSchedulesExactAgain() {
        List<Mode> attempts = new ArrayList<>();
        AtomicBoolean access = new AtomicBoolean(false);
        check(schedule(attempts, access) == Mode.INEXACT, "Initially denied");
        access.set(true);
        check(schedule(attempts, access) == Mode.ALARM_CLOCK, "Grant restores precise scheduling");
        check(attempts.equals(List.of(Mode.INEXACT, Mode.ALARM_CLOCK)), "One placement per state");
    }

    private static void revocationRacingPlacementUsesInexact() {
        AtomicBoolean access = new AtomicBoolean(true);
        List<Mode> attempts = new ArrayList<>();
        Mode mode = ExactAlarmPolicy.schedule(access::get, () -> {
            attempts.add(Mode.ALARM_CLOCK);
            access.set(false);
            throw new SecurityException("Revoked while scheduling");
        }, () -> attempts.add(Mode.EXACT), () -> attempts.add(Mode.INEXACT));
        check(mode == Mode.INEXACT && attempts.equals(List.of(Mode.ALARM_CLOCK, Mode.INEXACT)),
                "A revoked grant must skip the second exact API and fall back once");
    }

    private static void alternateExactApiWhenAlarmClockUnavailable() {
        List<Mode> attempts = new ArrayList<>();
        Mode mode = ExactAlarmPolicy.schedule(() -> true, () -> {
            attempts.add(Mode.ALARM_CLOCK);
            throw new IllegalStateException("Alarm clock placement unavailable");
        }, () -> attempts.add(Mode.EXACT), () -> attempts.add(Mode.INEXACT));
        check(mode == Mode.EXACT && attempts.equals(List.of(Mode.ALARM_CLOCK, Mode.EXACT)),
                "Use the ordinary exact API if access remains granted");
    }

    private static void recoversWithoutMovingFutureInterval() {
        long now = System.currentTimeMillis();
        long future = now + 60_000L;
        long resampled = now + 120_000L;
        check(ExactAlarmPolicy.intervalToRestore(now, future, () -> {
            throw new AssertionError("Do not redraw an existing future interval");
        }) == future, "Keep the original deadline, including earned time");
        check(ExactAlarmPolicy.intervalToRestore(now, now - 1L, () -> resampled) == resampled,
                "An expired deadline gets a fresh window");
    }

    private static Mode schedule(List<Mode> attempts, AtomicBoolean access) {
        return ExactAlarmPolicy.schedule(access::get, () -> attempts.add(Mode.ALARM_CLOCK),
                () -> attempts.add(Mode.EXACT), () -> attempts.add(Mode.INEXACT));
    }

    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
