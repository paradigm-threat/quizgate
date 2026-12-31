import net.clevertree.quizgate.core.GatePolicy;
import net.clevertree.quizgate.core.GatePolicy.CriticalGap;

/**
 * JVM unit tests for Hard-only gate policy (no Android framework).
 */
public class GatePolicyTest {
    public static void main(String[] args) {
        Assert.eq(GatePolicy.HARD, GatePolicy.DEFAULT, "default is hard");
        Assert.eq(GatePolicy.HARD, GatePolicy.normalize(null), "null → hard");
        Assert.eq(GatePolicy.HARD, GatePolicy.normalize(""), "empty → hard");
        Assert.eq(GatePolicy.HARD, GatePolicy.normalize("HARD"), "HARD → hard");
        Assert.eq(GatePolicy.HARD, GatePolicy.normalize("weird"), "unknown → hard");
        Assert.eq(GatePolicy.HARD, GatePolicy.normalize("soft"), "soft migrates → hard");
        Assert.eq(GatePolicy.HARD, GatePolicy.normalize("SOFT"), "SOFT migrates → hard");

        Assert.isTrue(GatePolicy.isHard(null), "null isHard");
        Assert.isTrue(GatePolicy.isHard("hard"), "hard isHard");
        Assert.isTrue(GatePolicy.isHard("soft"), "legacy soft still isHard");
        Assert.isTrue(!GatePolicy.isSoft("soft"), "isSoft always false");
        Assert.isTrue(!GatePolicy.isSoft("hard"), "hard !isSoft");

        Assert.isTrue(!GatePolicy.isOverlayCritical(false), "overlay never critical");
        Assert.isTrue(!GatePolicy.isOverlayCritical(true), "overlay never critical (hard)");
        Assert.isTrue(GatePolicy.isAccessibilityCritical(true), "a11y always critical");
        Assert.isTrue(GatePolicy.isAccessibilityCritical(false), "a11y critical even if flag false");

        Assert.eq(CriticalGap.ACCESSIBILITY, GatePolicy.firstCriticalGap(true, true, false),
                "Accessibility is required for Hard locks");
        Assert.eq(CriticalGap.NONE, GatePolicy.firstCriticalGap(true, true, true),
                "notification access and Accessibility are enough to arm");
        Assert.eq(CriticalGap.NOTIFICATIONS, GatePolicy.firstCriticalGap(false, true, true),
                "missing notification permission is critical");
        Assert.eq(CriticalGap.NOTIFICATIONS, GatePolicy.firstCriticalGap(true, false, true),
                "demoted quiz notification channel is critical");
        System.out.println("GatePolicyTest OK");
    }
}
