import net.clevertree.quizgate.core.AutoLevelUp;
import net.clevertree.quizgate.core.LevelUpPolicy;

public class AutoLevelUpTest {
    public static void main(String[] args) {
        Assert.eq(0, AutoLevelUp.maybeBump(0, false, 10, 10, 0, 0, 75, 5, -1),
                "disabled → no bump");
        Assert.eq(0, AutoLevelUp.maybeBump(0, true, 4, 4, 0, 0, 75, 5, -1),
                "too few correct → no bump");
        Assert.eq(1, AutoLevelUp.maybeBump(0, true, 8, 6, 2, 1, 75, 5, -1),
                "gates clear → L1");
        Assert.eq(3, AutoLevelUp.maybeBump(3, true, 20, 20, 0, 0, 75, 5, -1),
                "at max → stay");
        Assert.eq(2, AutoLevelUp.maybeBump(1, true, 10, 8, 2, 0,
                        LevelUpPolicy.DEFAULT_MIN_ACCURACY_PCT,
                        LevelUpPolicy.DEFAULT_MIN_CORRECT,
                        LevelUpPolicy.DEFAULT_MAX_SKIP_PCT),
                "L1→L2");
        // Per-question basis: 12 solved, 9 first try, 3 retried (7 wrong taps) → bump at 75%.
        Assert.eq(1, AutoLevelUp.maybeBump(0, true, 12, 12, 7, 0, 9, 3, 75, 5, -1),
                "retries count once per ask → L1");
        Assert.eq(0, AutoLevelUp.maybeBump(0, true, 12, 12, 7, 0, 75, 5, -1),
                "same day on legacy per-tap basis stays L0");
        Assert.isTrue(AutoLevelUp.alreadyBumpedToday("2026-12-20", "2026-12-20"), "same day blocks");
        Assert.isTrue(!AutoLevelUp.alreadyBumpedToday("2026-12-19", "2026-12-20"), "new day allows");
        Assert.isTrue(!AutoLevelUp.alreadyBumpedToday("", "2026-12-20"), "never bumped allows");
        System.out.println("AutoLevelUpTest OK");
    }
}
