package net.clevertree.quizgate.core;

import java.util.ArrayList;
import java.util.List;

/**
 * Merge multiple pack catalogs with controlled per-pack pick weight
 * (so a larger intro catalog does not drown a smaller math pack, and mix
 * share can be tuned below 50%).
 */
public final class CatalogMix {
    /** Baseline total weight used when equalizing a single pack's items. */
    static final int PACK_WEIGHT_TOTAL = 10_000;

    private CatalogMix() {}

    /** Each pack gets the same total pick weight (~equal chance between packs). */
    public static Catalog mergeEqualPackWeight(List<Catalog> packs) {
        if (packs == null || packs.isEmpty()) {
            throw new IllegalArgumentException("empty pack list");
        }
        int[] shares = new int[packs.size()];
        for (int i = 0; i < shares.length; i++) shares[i] = 1;
        return mergeWithPackShares(packs, shares);
    }

    /**
     * Merge packs using relative {@code shares} (e.g. active=90, mix=10).
     * Shares are normalized; zeros are treated as 1 when every share is 0.
     */
    public static Catalog mergeWithPackShares(List<Catalog> packs, int[] shares) {
        if (packs == null || packs.isEmpty()) {
            throw new IllegalArgumentException("empty pack list");
        }
        if (packs.size() == 1) return packs.get(0);
        if (shares == null || shares.length != packs.size()) {
            throw new IllegalArgumentException("shares length must match packs");
        }
        long shareSum = 0L;
        for (int s : shares) shareSum += Math.max(0, s);
        if (shareSum <= 0L) {
            return mergeEqualPackWeight(packs);
        }
        // Keep total mass proportional to equal-merge (n * PACK_WEIGHT_TOTAL).
        long pool = (long) PACK_WEIGHT_TOTAL * (long) packs.size();
        List<Question> out = new ArrayList<>();
        for (int i = 0; i < packs.size(); i++) {
            Catalog pack = packs.get(i);
            if (pack == null || pack.size() == 0) continue;
            int target = (int) Math.round(pool * (double) Math.max(0, shares[i]) / (double) shareSum);
            if (target < pack.size()) target = pack.size(); // at least 1 per item
            out.addAll(equalize(pack.all(), target));
        }
        if (out.isEmpty()) {
            throw new IllegalArgumentException("all packs empty");
        }
        return new Catalog(out);
    }

    /**
     * Active pack first, remaining are mix packs. {@code mixAskPct} is the
     * combined percent for all mix packs (1–99); active gets the rest.
     */
    public static Catalog mergeActiveWithMixPct(List<Catalog> packs, int mixAskPct) {
        if (packs == null || packs.isEmpty()) {
            throw new IllegalArgumentException("empty pack list");
        }
        if (packs.size() == 1) return packs.get(0);
        int mixPct = clampMixAskPct(mixAskPct);
        int activePct = 100 - mixPct;
        int mixCount = packs.size() - 1;
        int[] shares = new int[packs.size()];
        shares[0] = activePct;
        int base = mixPct / mixCount;
        int rem = mixPct % mixCount;
        for (int i = 1; i < packs.size(); i++) {
            shares[i] = base + ((i - 1) < rem ? 1 : 0);
            if (shares[i] < 1) shares[i] = 1;
        }
        return mergeWithPackShares(packs, shares);
    }

    public static int clampMixAskPct(int pct) {
        if (pct < 1 || pct > 99) return 50;
        return pct;
    }

    static List<Question> equalize(List<Question> questions) {
        return equalize(questions, PACK_WEIGHT_TOTAL);
    }

    static List<Question> equalize(List<Question> questions, int targetTotal) {
        long sum = 0L;
        for (Question q : questions) sum += q.weight;
        if (sum <= 0L) sum = questions.size();
        int target = Math.max(questions.size(), targetTotal);
        List<Question> out = new ArrayList<>(questions.size());
        for (Question q : questions) {
            int w = (int) Math.round(q.weight * (double) target / (double) sum);
            if (w < 1) w = 1;
            out.add(withWeight(q, w));
        }
        return out;
    }

    static Question withWeight(Question q, int weight) {
        return new Question(q.id, q.type, q.spoken, q.symbolic, q.choices, q.correct,
                q.labels, weight, q.formats, q.requires, q.promptMedia, q.choiceMedia);
    }
}
