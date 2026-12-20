package net.clevertree.quizgate;

import android.content.Context;

import net.clevertree.quizgate.core.Catalog;
import net.clevertree.quizgate.core.CatalogMix;
import net.clevertree.quizgate.core.CurriculumPack;
import net.clevertree.quizgate.core.LocalProfile;

import java.util.ArrayList;
import java.util.List;

public final class CatalogLoader {
    private static Catalog cached;
    private static String cacheKey;

    private CatalogLoader() {}

    public static synchronized void clearCache() {
        cached = null;
        cacheKey = null;
    }

    public static synchronized Catalog get(Context ctx) {
        AppPrefs prefs = new AppPrefs(ctx);
        String key = cacheKeyFor(prefs);
        if (cached != null && key.equals(cacheKey)) return cached;
        CurriculumPack active = CurriculumStore.getActive(ctx);
        String tier = prefs.getActiveTier();
        List<Catalog> packs = new ArrayList<>();
        packs.add(active.catalogFiltered(tier, prefs.getPackCurriculumLevel(active.id)));
        List<String> loadedMixIds = new ArrayList<>();
        for (String mixId : prefs.getMixCurriculumIds()) {
            if (mixId.equals(active.id)) continue;
            CurriculumPack mix = CurriculumStore.loadById(ctx, mixId);
            if (mix == null) continue;
            packs.add(mix.catalogFiltered(tier, prefs.getPackCurriculumLevel(mixId)));
            loadedMixIds.add(mixId);
        }
        if (packs.size() == 1) {
            cached = packs.get(0);
        } else {
            cached = CatalogMix.mergeActiveWithMixPct(packs, prefs.getMixAskPct(),
                    CatalogMix.weightsFor(loadedMixIds, prefs.getMixWeights()));
        }
        // Gate + resolve local-only learner tokens (name / place). Unset → drop ask.
        LocalProfile local = prefs.localProfile();
        cached = local.materialize(cached);
        cacheKey = key;
        logMixComposition(prefs, packs.size(), cached);
        return cached;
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
