package net.clevertree.quizgate.core;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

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
        return mergeActiveWithMixPct(packs, mixAskPct, null);
    }

    /**
     * Like {@link #mergeActiveWithMixPct(List, int)} with optional relative
     * {@code mixWeights} (one per mix pack, in pack order after the active pack).
     * The combined mix share stays {@code mixAskPct}; weights only split it.
     * {@code null} / wrong length / all non-positive → equal split.
     */
    public static Catalog mergeActiveWithMixPct(List<Catalog> packs, int mixAskPct,
                                                int[] mixWeights) {
        if (packs == null || packs.isEmpty()) {
            throw new IllegalArgumentException("empty pack list");
        }
        if (packs.size() == 1) return packs.get(0);
        int mixPct = clampMixAskPct(mixAskPct);
        int activePct = 100 - mixPct;
        int mixCount = packs.size() - 1;
        int[] w = new int[mixCount];
        long wSum = 0L;
        boolean usable = mixWeights != null && mixWeights.length == mixCount;
        for (int i = 0; i < mixCount; i++) {
            w[i] = usable ? Math.max(0, mixWeights[i]) : 1;
            wSum += w[i];
        }
        if (wSum <= 0L) {
            for (int i = 0; i < mixCount; i++) w[i] = 1;
            wSum = mixCount;
        }
        // Scale so ratios are exact in integer shares: active = activePct * wSum,
        // mix i = mixPct * w[i].
        int[] shares = new int[packs.size()];
        shares[0] = (int) (activePct * wSum);
        for (int i = 1; i < packs.size(); i++) {
            shares[i] = mixPct * w[i - 1];
            if (w[i - 1] > 0 && shares[i] < 1) shares[i] = 1;
        }
        return mergeWithPackShares(packs, shares);
    }

    /** Max relative weight accepted for one mix pack. */
    public static final int MAX_MIX_WEIGHT = 100;

    /**
     * Parse {@code pack:weight,pack:weight}. Weights clamp to 1–{@value #MAX_MIX_WEIGHT};
     * malformed entries are dropped. Empty / null → empty map (equal split).
     */
    public static Map<String, Integer> parseMixWeights(String csv) {
        Map<String, Integer> out = new LinkedHashMap<>();
        if (csv == null || csv.trim().isEmpty()) return out;
        for (String part : csv.split(",")) {
            int c = part.indexOf(':');
            if (c <= 0) continue;
            String id = part.substring(0, c).trim();
            if (id.isEmpty()) continue;
            int n;
            try {
                n = Integer.parseInt(part.substring(c + 1).trim());
            } catch (NumberFormatException e) {
                continue;
            }
            if (n < 1) n = 1;
            if (n > MAX_MIX_WEIGHT) n = MAX_MIX_WEIGHT;
            out.put(id, n);
        }
        return out;
    }

    /** Canonical CSV (parse order) for prefs / cache keys. */
    public static String normalizeMixWeights(String csv) {
        Map<String, Integer> m = parseMixWeights(csv);
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, Integer> e : m.entrySet()) {
            if (sb.length() > 0) sb.append(',');
            sb.append(e.getKey()).append(':').append(e.getValue());
        }
        return sb.toString();
    }

    /**
     * Weights in the same order as {@code mixIds}; ids missing from the map get 1.
     * Returns {@code null} when the map is empty (equal split).
     */
    public static int[] weightsFor(List<String> mixIds, Map<String, Integer> weights) {
        if (mixIds == null || mixIds.isEmpty() || weights == null || weights.isEmpty()) return null;
        int[] out = new int[mixIds.size()];
        for (int i = 0; i < out.length; i++) {
            Integer w = weights.get(mixIds.get(i));
            out[i] = w == null ? 1 : w;
        }
        return out;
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
                q.labels, weight, q.formats, q.requires, q.promptMedia, q.choiceMedia, q.template);
    }
}
