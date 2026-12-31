package net.clevertree.quizgate.core;

/** An attributable approval for a single immutable pack and an explicit range of questions. */
public final class CurriculumApproval {
    public final String id;
    public final int version;
    public final String contentSha;
    public final String tier;
    public final int maxLevel;
    public final boolean practice;
    public final boolean scheduledUnlock;

    public CurriculumApproval(String id, int version, String contentSha, String tier, int maxLevel,
                              boolean practice, boolean scheduledUnlock) {
        this.id = id;
        this.version = version;
        this.contentSha = contentSha;
        this.tier = tier;
        this.maxLevel = maxLevel;
        this.practice = practice;
        this.scheduledUnlock = scheduledUnlock;
    }

    public Catalog eligibleQuestions(CurriculumPack pack, String actualSha, String preferredTier,
                                     int preferredLevel, boolean scheduled) {
        if (pack == null || !id.equals(pack.id) || version != pack.version
                || !contentSha.matches("[0-9a-f]{64}") || !contentSha.equals(actualSha)
                || maxLevel < 0 || (scheduled ? !scheduledUnlock : !practice)) return null;
        String selectedTier = "all".equals(tier) ? preferredTier : tier;
        if (!"all".equals(selectedTier) && pack.tiers.stream().noneMatch(t -> t.id.equals(selectedTier))) {
            return null;
        }
        return pack.catalogFiltered(selectedTier, Math.min(maxLevel, preferredLevel));
    }
}
