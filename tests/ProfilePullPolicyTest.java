import net.clevertree.quizgate.core.ProfilePullPolicy;

public class ProfilePullPolicyTest {
    public static void main(String[] args) {
        assertGap();
        assertSkipUnchanged();
        assertCurriculumKeys();
        System.out.println("ProfilePullPolicyTest OK");
    }

    private static void assertGap() {
        Assert.isTrue(ProfilePullPolicy.shouldAttempt(1000L, 0L), "never pulled");
        Assert.isTrue(ProfilePullPolicy.shouldAttempt(70_000L, 1_000L), "past 60s");
        Assert.isTrue(!ProfilePullPolicy.shouldAttempt(30_000L, 1_000L), "inside 60s");
        Assert.isTrue(ProfilePullPolicy.shouldAttempt(5_000L, 1_000L, 1_000L), "custom gap ok");
        Assert.isTrue(!ProfilePullPolicy.shouldAttempt(1_500L, 1_000L, 1_000L), "custom gap block");
    }

    private static void assertSkipUnchanged() {
        Assert.isTrue(!ProfilePullPolicy.shouldSkipUnchanged(0L, 100L), "unknown response");
        Assert.isTrue(!ProfilePullPolicy.shouldSkipUnchanged(100L, 0L), "never seen");
        Assert.isTrue(ProfilePullPolicy.shouldSkipUnchanged(100L, 100L), "same stamp");
        Assert.isTrue(ProfilePullPolicy.shouldSkipUnchanged(90L, 100L), "older stamp");
        Assert.isTrue(!ProfilePullPolicy.shouldSkipUnchanged(110L, 100L), "newer stamp");
    }

    private static void assertCurriculumKeys() {
        Assert.isTrue(ProfilePullPolicy.isCurriculumSettingsKey("curriculum_level"), "level");
        Assert.isTrue(ProfilePullPolicy.isCurriculumSettingsKey("mix_curriculum_ids"), "mix ids");
        Assert.isTrue(ProfilePullPolicy.isCurriculumSettingsKey("mix_ask_pct"), "mix pct");
        Assert.isTrue(ProfilePullPolicy.isCurriculumSettingsKey("mix_weights"), "mix weights");
        Assert.isTrue(ProfilePullPolicy.isCurriculumSettingsKey("pack_levels"), "pack levels");
        Assert.isTrue(ProfilePullPolicy.isCurriculumSettingsKey("auto_level_up"), "auto");
        Assert.isTrue(ProfilePullPolicy.isCurriculumSettingsKey("level_up_min_correct"), "gate");
        Assert.isTrue(!ProfilePullPolicy.isCurriculumSettingsKey("interval_ms"), "interval immediate");
        Assert.isTrue(!ProfilePullPolicy.isCurriculumSettingsKey("hint_mode"), "hint immediate");
        Assert.isTrue(!ProfilePullPolicy.isCurriculumSettingsKey(null), "null");
        Assert.isTrue(ProfilePullPolicy.curriculumSettingsKeys().contains("pack_levels"),
                "set contains pack_levels");
    }
}
