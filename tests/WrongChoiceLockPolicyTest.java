import net.clevertree.quizgate.core.WrongChoiceLockPolicy;

import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

public class WrongChoiceLockPolicyTest {
    public static void main(String[] args) {
        Assert.eq(1600L, WrongChoiceLockPolicy.DEFAULT_LOCK_MS, "default 1.6s");
        Assert.eq(1600L, WrongChoiceLockPolicy.LOCK_MS, "LOCK_MS alias");
        Assert.eq(180L, WrongChoiceLockPolicy.PULSE_IN_MS, "pulse in");
        Assert.eq(1420L, WrongChoiceLockPolicy.pulseHoldMs(), "pulse hold default");
        Assert.eq(820L, WrongChoiceLockPolicy.pulseHoldMs(1000L), "pulse hold 1s");

        Assert.eq(1600L, WrongChoiceLockPolicy.clampMs(0L), "0 → default");
        Assert.eq(1600L, WrongChoiceLockPolicy.clampMs(-5L), "neg → default");
        Assert.eq(200L, WrongChoiceLockPolicy.clampMs(50L), "below min");
        Assert.eq(10_000L, WrongChoiceLockPolicy.clampMs(99_000L), "above max");
        Assert.eq(1600L, WrongChoiceLockPolicy.clampMs(1600L), "exact default");
        Assert.eq(2500L, WrongChoiceLockPolicy.clampMs(2500L), "custom 2.5s still valid");

        Assert.isTrue(WrongChoiceLockPolicy.isLocked(0L), "locked at start");
        Assert.isTrue(WrongChoiceLockPolicy.isLocked(1599L), "locked just before end");
        Assert.isTrue(!WrongChoiceLockPolicy.isLocked(1600L), "unlocked at end");
        Assert.isTrue(WrongChoiceLockPolicy.isLocked(999L, 1000L), "custom lock");
        Assert.isTrue(!WrongChoiceLockPolicy.isLocked(1000L, 1000L), "custom unlocked");
        Assert.isTrue(!WrongChoiceLockPolicy.isLocked(-1L), "negative not locked");

        List<String> all = Arrays.asList("A", "B", "C", "D");
        Set<String> grey = new LinkedHashSet<>(Collections.singletonList("B"));

        Set<String> during = WrongChoiceLockPolicy.disabledDuringLock(all);
        Assert.eq(4, during.size(), "all disabled during lock");
        Assert.isTrue(during.contains("A") && during.contains("D"), "includes remaining");

        Assert.isTrue(!WrongChoiceLockPolicy.shouldReenable("B", grey), "wrong stays grey");
        Assert.isTrue(WrongChoiceLockPolicy.shouldReenable("A", grey), "other re-enables");
        Assert.isTrue(!WrongChoiceLockPolicy.shouldReenable("b", grey), "case-insensitive grey");

        List<String> again = WrongChoiceLockPolicy.reenableTokens(all, grey);
        Assert.eq(3, again.size(), "three remain");
        Assert.eq("A", again.get(0), "order preserved A");
        Assert.eq("C", again.get(1), "order preserved C");
        Assert.eq("D", again.get(2), "order preserved D");

        // Mash model: second tap while locked is always rejected.
        Assert.isTrue(WrongChoiceLockPolicy.rejectTap(0L, "A", grey), "reject A during lock");
        Assert.isTrue(WrongChoiceLockPolicy.rejectTap(800L, 1600L, "C", grey), "reject C during 1.6s");
        Assert.isTrue(WrongChoiceLockPolicy.rejectTap(500L, "B", grey), "reject grey during lock");
        // After lock: only non-grey accepted.
        Assert.isTrue(!WrongChoiceLockPolicy.rejectTap(1600L, "A", grey), "accept A after lock");
        Assert.isTrue(WrongChoiceLockPolicy.rejectTap(1600L, "B", grey), "reject grey after lock");
        Assert.isTrue(!WrongChoiceLockPolicy.rejectTap(2000L, "D", grey), "accept D after lock");

        // Multiple greys (child tried two wrongs).
        Set<String> two = new LinkedHashSet<>(Arrays.asList("B", "C"));
        List<String> left = WrongChoiceLockPolicy.reenableTokens(all, two);
        Assert.eq(2, left.size(), "two remain after two wrongs");
        Assert.eq("A", left.get(0), "A left");
        Assert.eq("D", left.get(1), "D left");

        Assert.eq("Oops. That’s not the right answer.",
                WrongChoiceLockPolicy.WRONG_CHOICE_COPY, "mc oops copy");
        Assert.isTrue(WrongChoiceLockPolicy.hideChoicesOnWrong(true), "hide MC choices");
        Assert.isTrue(!WrongChoiceLockPolicy.hideChoicesOnWrong(false), "no hide for non-MC");
        Assert.isTrue(WrongChoiceLockPolicy.retriesSameAskOnWrong(true, false),
                "MC retries same ask");
        Assert.isTrue(!WrongChoiceLockPolicy.retriesSameAskOnWrong(false, true),
                "T/F does not retry");
        Assert.isTrue(!WrongChoiceLockPolicy.retriesSameAskOnWrong(false, false),
                "fill-in does not retry");
        Assert.isTrue(WrongChoiceLockPolicy.usesWrongChoiceWait(true, false),
                "MC uses wait");
        Assert.isTrue(!WrongChoiceLockPolicy.usesWrongChoiceWait(false, true),
                "T/F skips wait");
        Assert.isTrue(!WrongChoiceLockPolicy.usesWrongChoiceWait(false, false),
                "fill-in skips MC hide wait");

        System.out.println("WrongChoiceLockPolicyTest OK");
    }
}
