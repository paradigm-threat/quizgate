package net.clevertree.quizgate;

import android.content.Context;

import net.clevertree.quizgate.core.Catalog;
import net.clevertree.quizgate.core.CatalogMix;
import net.clevertree.quizgate.core.CurriculumPack;
import net.clevertree.quizgate.core.CurriculumApproval;
import net.clevertree.quizgate.core.LocalProfile;

import java.util.ArrayList;
import java.util.List;

public final class CatalogLoader {
    static final class Selection {
        final CurriculumPack pack;
        final Catalog catalog;
        final boolean preview;

        Selection(CurriculumPack pack, Catalog catalog, boolean preview) {
            this.pack = pack;
            this.catalog = catalog;
            this.preview = preview;
        }
    }

    private static Selection cached;
    private static String cacheKey;

    private CatalogLoader() {}

    public static synchronized void clearCache() {
        cached = null;
        cacheKey = null;
    }

    static synchronized Selection select(Context context, boolean scheduled) {
        AppPrefs prefs = new AppPrefs(context);
        boolean preview = CurriculumAccess.preview(context, scheduled);
        String key = scheduled + "|" + preview + "|" + cacheKeyFor(prefs);
        if (key.equals(cacheKey)) return cached;
        String tier = prefs.getActiveTier();
        LocalProfile local = prefs.localProfile();
        CurriculumPack active = load(context, prefs.getActiveCurriculumId(), preview);
        Catalog primary = active == null ? null : local.materialize(
                eligible(context, active, tier, prefs.getPackCurriculumLevel(active.id), scheduled, preview));
        if (primary == null) {
            for (String id : CurriculumAccess.approvals(context).keySet()) {
                CurriculumPack candidate = load(context, id, false);
                if (candidate == null) continue;
                Catalog fallback = local.materialize(eligible(context, candidate, "all",
                        prefs.getPackCurriculumLevel(id), scheduled, false));
                if (fallback != null) {
                    active = candidate;
                    primary = fallback;
                    break;
                }
            }
        }
        if (primary == null) {
            cached = null;
            cacheKey = key;
            return null;
        }

        List<Catalog> packs = new ArrayList<>();
        List<String> loadedMixIds = new ArrayList<>();
        packs.add(primary);
        for (String id : prefs.getMixCurriculumIds()) {
            if (active.id.equals(id)) continue;
            CurriculumPack mix = load(context, id, preview);
            if (mix == null) continue;
            Catalog eligible = local.materialize(
                    eligible(context, mix, tier, prefs.getPackCurriculumLevel(id), scheduled, preview));
            if (eligible == null) continue;
            packs.add(eligible);
            loadedMixIds.add(id);
        }
        int[] weights = CatalogMix.weightsFor(loadedMixIds, prefs.getMixWeights());
        Catalog catalog = CatalogMix.mergeActiveWithMixPct(packs, prefs.getMixAskPct(), weights);
        cached = new Selection(active, catalog, preview);
        cacheKey = key;
        logMixComposition(prefs, packs.size(), catalog);
        return cached;
    }

    static List<CurriculumPack> available(Context context) {
        if (CurriculumAccess.preview(context, false)) return CurriculumStore.listInstalledAndBundled(context);
        List<CurriculumPack> packs = new ArrayList<>();
        for (String id : CurriculumAccess.approvals(context).keySet()) {
            CurriculumPack pack = load(context, id, false);
            if (pack != null && (eligible(context, pack, "all", Integer.MAX_VALUE, false, false) != null
                    || eligible(context, pack, "all", Integer.MAX_VALUE, true, false) != null)) packs.add(pack);
        }
        packs.sort((a, b) -> Integer.compare(a.difficultyRank, b.difficultyRank));
        return packs;
    }

    private static CurriculumPack load(Context context, String id, boolean preview) {
        if (preview) return CurriculumStore.loadById(context, id);
        return CurriculumAccess.approvals(context).containsKey(id) ? CurriculumStore.loadBundled(context, id) : null;
    }

    private static Catalog eligible(Context context, CurriculumPack pack, String tier, int level,
                                    boolean scheduled, boolean preview) {
        if (preview) return pack.catalogFiltered(tier, level);
        CurriculumApproval approval = CurriculumAccess.approvals(context).get(pack.id);
        if (approval == null || !pack.contentSha256.equals(approval.contentSha)) return null;
        return approval.eligibleQuestions(pack, CurriculumStore.bundledContentSha(context, pack.id),
                tier, level, scheduled);
    }

    /** Log how many access vs math asks landed in the merged pool (logcat). */
    private static void logMixComposition(AppPrefs prefs, int packCount, Catalog catalog) {
        if (catalog == null) return;
        int fa = 0;
        int math = 0;
        int other = 0;
        for (net.clevertree.quizgate.core.Question q : catalog.all()) {
            String pack = net.clevertree.quizgate.core.CurriculumIds.fromQuestionId(q.id);
            if (net.clevertree.quizgate.core.CurriculumIds.FIRST_ACCESS.equals(pack)
                    || "access".equals(q.type)) {
                fa++;
            } else if (net.clevertree.quizgate.core.CurriculumIds.isMathQuestionId(q.id)
                    || "math".equals(q.type)) {
                math++;
            } else {
                other++;
            }
        }
        android.util.Log.i("QuizGate", "catalog_mix active=" + prefs.getActiveCurriculumId()
                + " mix=" + prefs.getMixCurriculumIdsCsv()
                + " mixPct=" + prefs.getMixAskPct()
                + " packs=" + packCount
                + " asks=" + catalog.size()
                + " access=" + fa
                + " math=" + math
                + " other=" + other);
    }

    private static String cacheKeyFor(AppPrefs prefs) {
        StringBuilder sb = new StringBuilder();
        sb.append(prefs.getActiveCurriculumId()).append('|')
                .append(prefs.getActiveTier()).append('|')
                .append("L").append(prefs.getCurriculumLevel()).append('|')
                .append("mix=").append(prefs.getMixCurriculumIdsCsv()).append('|')
                .append("mixPct=").append(prefs.getMixAskPct()).append('|')
                .append("mixW=").append(prefs.getMixWeightsCsv()).append('|')
                .append("local=").append(prefs.localProfile().fingerprint());
        for (String mixId : prefs.getMixCurriculumIds()) {
            if (mixId.equals(prefs.getActiveCurriculumId())) continue;
            sb.append('|').append(mixId).append("=L")
                    .append(prefs.getPackCurriculumLevel(mixId));
        }
        return sb.toString();
    }
}
