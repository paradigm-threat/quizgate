import net.clevertree.quizgate.core.LockLaunchPolicy;

/** Lock launches always win over practice; Hard asks stay held. */
public class LockLaunchPolicyTest {
    public static void main(String[] args) {
        Assert.isTrue(LockLaunchPolicy.isPlayTrigger("play"), "play trigger");
        Assert.isTrue(!LockLaunchPolicy.isPlayTrigger("interval"), "interval is lock");
        Assert.isTrue(LockLaunchPolicy.isLockTrigger(null), "null → lock");
        Assert.isTrue(LockLaunchPolicy.isLockTrigger(""), "empty → lock");
        Assert.isTrue(LockLaunchPolicy.isLockTrigger("interval"), "interval lock");
        Assert.isTrue(LockLaunchPolicy.isLockTrigger("wake"), "wake lock");
        Assert.isTrue(LockLaunchPolicy.isLockTrigger("adb_force"), "adb lock");
        Assert.isTrue(!LockLaunchPolicy.isLockTrigger("play"), "play is not lock");

        Assert.isTrue(LockLaunchPolicy.shouldHoldUnfinishedAsk(
                false, true, false, "interval", false),
                "Hard mid-ask held across reintercept");
        Assert.isTrue(LockLaunchPolicy.shouldHoldUnfinishedAsk(
                true, true, false, "play", false),
                "practice mid-ask held across play relaunch");
        Assert.isTrue(!LockLaunchPolicy.shouldHoldUnfinishedAsk(
                true, true, false, "interval", false),
                "lock does not hold a practice ask");
        Assert.isTrue(!LockLaunchPolicy.shouldHoldUnfinishedAsk(
                false, true, false, "adb_force", true),
                "adb force may replace a lock ask");
        Assert.isTrue(!LockLaunchPolicy.shouldHoldUnfinishedAsk(
                false, false, false, "interval", false),
                "ended session is not held");
        Assert.isTrue(!LockLaunchPolicy.shouldHoldUnfinishedAsk(
                false, true, true, "interval", false),
                "finishing activity does not hold");

        Assert.isTrue(LockLaunchPolicy.shouldTakeOverForLock("interval", true, false),
                "lock takes over practice");
        Assert.isTrue(LockLaunchPolicy.shouldTakeOverForLock("wake", true, false),
                "wake takes over practice");
        Assert.isTrue(!LockLaunchPolicy.shouldTakeOverForLock("interval", false, false),
                "Hard session is not a practice takeover");
        Assert.isTrue(!LockLaunchPolicy.shouldTakeOverForLock("play", true, false),
                "play does not take over play");
        Assert.isTrue(!LockLaunchPolicy.shouldTakeOverForLock("interval", true, true),
                "finishing practice is not taken over in place");

        Assert.isTrue(LockLaunchPolicy.shouldDropHeldPracticeAsk("interval", true),
                "lock drops held practice");
        Assert.isTrue(!LockLaunchPolicy.shouldDropHeldPracticeAsk("interval", false),
                "lock keeps held Hard ask");
        Assert.isTrue(!LockLaunchPolicy.shouldDropHeldPracticeAsk("play", true),
                "play keeps held practice");

        System.out.println("LockLaunchPolicyTest OK");
    }
}
