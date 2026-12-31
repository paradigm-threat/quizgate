import net.clevertree.quizgate.core.JarSchedulePolicy;

/** Jar minutes extend the already-armed next interval alarm. */
public class JarSchedulePolicyTest {
    public static void main(String[] args) {
        testJarBonusMs();
        testExtendNextAlarm();
        testMinutesFromBonus();
        System.out.println("JarSchedulePolicyTest OK");
    }

    private static void testJarBonusMs() {
        Assert.eq(0L, JarSchedulePolicy.bonusMsFromMinutes(0), "empty jar");
        Assert.eq(5L * 60_000L, JarSchedulePolicy.bonusMsFromMinutes(5), "5 min");
        Assert.eq(JarSchedulePolicy.JAR_BONUS_CAP_MS,
                JarSchedulePolicy.bonusMsFromMinutes(9999), "cap 3h");
    }

    private static void testExtendNextAlarm() {
        long now = 1_000_000L;
        long next = now + 40L * 60_000L;
        Assert.eq(next + 5L * 60_000L,
                JarSchedulePolicy.extendNextAlarm(next, now, 5L * 60_000L),
                "extend future");
        Assert.eq(0L, JarSchedulePolicy.extendNextAlarm(now - 1, now, 60_000L),
                "past alarm cannot extend");
        Assert.eq(0L, JarSchedulePolicy.extendNextAlarm(0L, now, 60_000L),
                "no alarm");
        Assert.eq(next, JarSchedulePolicy.extendNextAlarm(next, now, 0L),
                "zero bonus leaves next");
    }

    private static void testMinutesFromBonus() {
        Assert.eq(0, JarSchedulePolicy.minutesFromBonusMs(0), "0");
        Assert.eq(5, JarSchedulePolicy.minutesFromBonusMs(5L * 60_000L), "5");
        Assert.eq(0, JarSchedulePolicy.minutesFromBonusMs(59_999L), "floor");
    }
}
